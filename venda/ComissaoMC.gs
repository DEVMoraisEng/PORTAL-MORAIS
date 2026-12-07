/* ComissaoMC — pedido da comissão do corretor ao robô do servidor (24/11/2026). Só condomínio.
 * Arquivo do projeto PORTAL-VENDA (ao lado de MaisControleVenda.gs).
 *
 * O robô (venda/mc/comissao.py, acao "comissao" da fila) lê e escreve a coluna "MC - COMISSÃO" da linha do condomínio.
 * Aqui só se PEDE (prévia ou lançamento) e se LÊ a coluna para a tela.
 * A coluna é a memória do que já foi lançado: as linhas "LANÇADA | …", "INCERTO | …" e "INCERTO CONFERIDO | …" NUNCA
 * se apagam (o robô soma as LANÇADA como "já lançado"; apagar permitiria pagar a comissão em dobro).
 * Formato do PROCESSANDO (1ª linha): "PROCESSANDO (prévia|lançamento) — dd/MM HH:mm [t=ms]" + " [#hash]" no lançamento
 * (o hash da prévia vista; o robô confere de novo antes de gravar). */
var MC_COL_COMISSAO = "MC - COMISSÃO";
var COM_PREFIXOS_HIST = ["LANÇADA |", "INCERTO |", "INCERTO CONFERIDO |"];
var COM_RE_PARCELAS = /^\d{1,7}(?:\.\d{1,2})?@\d{4}-\d{2}-\d{2}(?:;\d{1,7}(?:\.\d{1,2})?@\d{4}-\d{2}-\d{2}){0,5}$/;
var COM_RE_ID = /^[0-9a-fA-F-]{32,36}$/;

/* Linhas do histórico que nunca se apagam. */
function comissaoHistorico_(texto) {
  return String(texto || "").split("\n").filter(function (ln) {
    for (var i = 0; i < COM_PREFIXOS_HIST.length; i++) if (ln.indexOf(COM_PREFIXOS_HIST[i]) === 0) return true;
    return false;
  });
}

/* Soma as linhas "LANÇADA | título X | R$ 8.750,00 | …" (função pura). */
function comissaoJaLancada(texto) {
  var total = 0;
  String(texto || "").split("\n").forEach(function (ln) {
    var m = /^LANÇADA \| título (\S+) \| R\$ ([\d.]+,\d{2})/.exec(ln);
    if (m) total += Number(m[2].replace(/\./g, "").replace(",", "."));
  });
  return Math.round(total * 100) / 100;
}

/* rich_text em blocos (o Notion limita cada bloco a 2000 caracteres) */
function comissaoRich_(texto) {
  var s = String(texto || ""), out = [];
  for (var i = 0; i < s.length; i += 1900) out.push({ type: "text", text: { content: s.slice(i, i + 1900) } });
  return out;
}

function comissaoLerPagina_(pageId) {
  var pg = notion_("GET", "/pages/" + pageId, null);
  var base = vendaBaseDaPagina_(pg);
  if (!base) throw new Error("PAGINA_DE_OUTRA_BASE");
  var props = pg.properties || {};
  var c = mcColunaReal_(props, MC_COL_COMISSAO), v = mcColunaReal_(props, MC_COL_VENDA);
  return { props: props, base: base, colComissao: c && c.tipo === "rich_text" ? c.nome : "", colVenda: v && v.tipo === "rich_text" ? v.nome : "" };
}

function comissaoValor_(props, nome) {
  var c = mcColunaReal_(props, nome);
  return c ? valorProp_(props[c.nome]) : null;
}

function mcComissao_(col, sess, p) {
  var aplicar = p.aplicar === true || p.aplicar === "true";
  var papel = String(sess.t || "").toUpperCase();
  if (aplicar && papel !== "ADM" && papel !== "MASTER") return { ok: false, erro: "SEM_PERMISSAO_LANCAR" };
  var parcelas = String(p.parcelas || "");
  if (!COM_RE_PARCELAS.test(parcelas)) return { ok: false, erro: "PARCELAS_INVALIDAS" };
  var fav = String(p.favorecido || "");
  if (fav && !COM_RE_ID.test(fav)) return { ok: false, erro: "FAVORECIDO_INVALIDO" };
  if (!roboUsaFila_()) return { ok: false, erro: "MC_NAO_CONFIGURADO" };

  var lock = LockService.getScriptLock();
  if (!lock.tryLock(10000)) return { ok: false, erro: "MC_PROCESSANDO" };
  try {
    var c = comissaoLerPagina_(p.pageId), agora = Date.now();
    if (c.base !== "CONDOMINIO") return { ok: false, erro: "SO_CONDOMINIO" };
    if (!c.colComissao) return { ok: false, erro: "COLUNA_FALTANDO" };
    if (!String(valorProp_(c.props[c.colVenda]) || "").trim()) return { ok: false, erro: "SEM_VENDA_ID" };
    var atual = valorProp_(c.props[c.colComissao]) || "";
    if (mcProcessandoVivo_(atual, agora)) return { ok: false, erro: "MC_PROCESSANDO" };
    var primeira = String(atual).split("\n")[0];
    if (aplicar && !/^PR[ÉE]VIA OK/i.test(primeira)) return { ok: false, erro: "MC_SEM_PREVIA" };

    var hist = comissaoHistorico_(atual);
    var assin = (/\[#([0-9a-f]{8})\]/.exec(primeira) || [])[1] || "";
    var cab = "PROCESSANDO (" + (aplicar ? "lançamento" : "prévia") + ") — " + hoje_("dd/MM HH:mm") + " [t=" + agora + "]" +
              (aplicar && assin ? " [#" + assin + "]" : "");
    var grava = function (primeiraLinha) {
      var pr = {};
      pr[c.colComissao] = { rich_text: comissaoRich_([primeiraLinha].concat(hist).join("\n")) };
      notion_("PATCH", "/pages/" + p.pageId, { properties: pr });
    };
    grava(cab);

    var f = roboFilaPor_("mc-venda", { pageId: String(p.pageId).replace(/-/g, ""), acao: "comissao", parcelas: parcelas,
                                       favorecido: fav, aplicar: aplicar });
    if (!f.ok) {
      try { grava("ERRO: não consegui pôr o pedido na fila do servidor"); } catch (e) {}
      return { ok: false, erro: "MC_DISPARO_FALHOU" };
    }
    var aviso = roboAvisoSinal_(f.sinal, Date.now());
    if (aviso) { try { grava(cab + aviso); } catch (e) {} }
    console.log("PORTAL-VENDA mcComissao " + String(p.pageId).slice(0, 8) + (aplicar ? " aplicar" : " previa") + " (fila)");
    return { ok: true, aplicar: aplicar, semSinal: !!aviso };
  } finally {
    lock.releaseLock();
  }
}

/* Leitura para a tela: o texto da coluna e os dados da venda. */
function mcComissaoEstado_(col, p) {
  var c = comissaoLerPagina_(p.pageId);
  if (c.base !== "CONDOMINIO") return { ok: false, erro: "SO_CONDOMINIO" };
  if (!c.colComissao) return { ok: false, erro: "COLUNA_FALTANDO" };
  var texto = valorProp_(c.props[c.colComissao]) || "";
  var n = comissaoValor_(c.props, " COMISSÃO ");
  return { ok: true, texto: texto, comissao: typeof n === "number" ? n : null, jaLancado: comissaoJaLancada(texto),
           corretor: comissaoValor_(c.props, "CORRETOR") || "", imobiliaria: comissaoValor_(c.props, "IMOBILIÁRIA") || "",
           vendaId: c.colVenda ? (valorProp_(c.props[c.colVenda]) || "") : "",
           processando: mcProcessandoVivo_(texto, Date.now()) };
}

/* ---- 07/12/2026 (Gustavo): "quando o corretor não tiver cadastro, tem que abrir uma tela pra cadastrar o pix" ----
 * Ação "mcComissaoPix": p = { pageId, tipo, chave, documento }. Grava na linha do corretor da venda em
 * CORRETORES – CONTRATO (achada pelo título ou pelo APELIDO, como o contrato) a CHAVE PIX "<TIPO>: <chave>" e, se a
 * linha não tiver, o CPF/CNPJ; sem linha, cria com o nome da venda. CPF/CNPJ já preenchido e diferente NÃO é trocado
 * (DOCUMENTO_DIVERGE). Não mexe no Mais Controle: o robô (venda/mc/comissao.py) lê esta linha na prévia e, ao lançar,
 * grava a chave no cadastro do MC (ou cadastra o corretor lá). Só ADM/MASTER: a chave decide para onde vai o dinheiro.
 * Log só com tipo — nunca a chave nem o documento. */
var COM_PIX_TIPOS = ["CPF", "CNPJ", "CELULAR", "E-MAIL", "ALEATÓRIA"];

/* Função pura: { ok, chave ("<TIPO>: <chave normalizada>"), documento } ou { ok:false, erro }. */
function comissaoPixValidar(tipo, chave, documento) {
  var t = String(tipo || "").toUpperCase().trim(), s = String(chave || "").trim(), d = RegrasVenda.soDigitos(s);
  if (COM_PIX_TIPOS.indexOf(t) < 0) return { ok: false, erro: "PIX_TIPO_INVALIDO" };
  var k;
  if (t === "CPF") { if (!RegrasVenda.cpfValido(d)) return { ok: false, erro: "PIX_CPF_INVALIDO" }; k = d; }
  else if (t === "CNPJ") { if (!RegrasVenda.cnpjValido(d)) return { ok: false, erro: "PIX_CNPJ_INVALIDO" }; k = d; }
  else if (t === "CELULAR") {
    if (d.length === 13 && d.slice(0, 2) === "55") d = d.slice(2);
    if (!/^\d{2}9\d{8}$/.test(d) && !/^\d{10}$/.test(d)) return { ok: false, erro: "PIX_CELULAR_INVALIDO" };
    k = d;
  } else if (t === "E-MAIL") {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) || s.length > 77) return { ok: false, erro: "PIX_EMAIL_INVALIDO" };
    k = s.toLowerCase();
  } else {
    var h = s.toLowerCase().replace(/\s/g, "");
    if (!/^[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}$/.test(h)) return { ok: false, erro: "PIX_ALEATORIA_INVALIDA" };
    k = h;
  }
  var doc = RegrasVenda.soDigitos(documento);
  if (doc && !((doc.length === 11 && RegrasVenda.cpfValido(doc)) || (doc.length === 14 && RegrasVenda.cnpjValido(doc))))
    return { ok: false, erro: "DOCUMENTO_INVALIDO" };
  return { ok: true, chave: t + ": " + k, documento: doc };
}

function mcComissaoPix_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8), rot = "mcComissaoPix";
  var papel = String(sess.t || "").toUpperCase();
  if (papel !== "ADM" && papel !== "MASTER") return { ok: false, erro: "SEM_PERMISSAO_PIX" };
  var v = comissaoPixValidar(p.tipo, p.chave, p.documento);
  if (!v.ok) return v;
  if (!prop_("DB_CORRETORES")) return { ok: false, erro: "CADASTRO_NAO_CONFIGURADO" };
  var c = comissaoLerPagina_(p.pageId);
  if (c.base !== "CONDOMINIO") return { ok: false, erro: "SO_CONDOMINIO" };
  var nome = String(comissaoValor_(c.props, "CORRETOR") || "").trim();
  if (!nome) return { ok: false, erro: "CORRETOR_NA_VENDA_FALTANDO" };
  var lc = ctrAcharCorretor_(ctrLinhasBase_(prop_("DB_CORRETORES")), nome);
  if (lc && lc.duplicado) return { ok: false, erro: "CORRETOR_DUPLICADO" };
  var docAtual = lc ? RegrasVenda.soDigitos(ctrTxt_(ctrCampo_(lc.c, "CPF/CNPJ"))) : "";
  if (docAtual && v.documento && docAtual !== v.documento) return { ok: false, erro: "DOCUMENTO_DIVERGE" };
  if (!docAtual && !v.documento) return { ok: false, erro: "DOCUMENTO_FALTANDO" };
  var dbc = "", tipos, titulo = "";
  if (lc && lc.id) tipos = ctrTiposDaLinha_(lc.props);
  else { dbc = String(prop_("DB_CORRETORES")).split(",")[0].trim(); var bc = ctrTiposDaBase_(dbc); tipos = bc.tipos; titulo = bc.titulo; }
  var tPix = tipos[RegrasVenda.chave("CHAVE PIX")], tDoc = tipos[RegrasVenda.chave("CPF/CNPJ")];
  if (!tPix || tPix.tipo !== "rich_text") return { ok: false, erro: "COLUNA_FALTANDO: CHAVE PIX" };
  var props = {};
  props[tPix.real] = ctrValorCadastro_("rich_text", v.chave);
  if (!docAtual) {
    if (!tDoc) return { ok: false, erro: "COLUNA_FALTANDO: CPF/CNPJ" };
    var fmt = v.documento.length === 11 ? RegrasVenda.formatarCpf(v.documento) : RegrasVenda.formatarCnpj(v.documento);
    var valDoc = ctrValorCadastro_(tDoc.tipo, tDoc.tipo === "number" ? v.documento : fmt);
    if (!valDoc) return { ok: false, erro: "COLUNA_FALTANDO: CPF/CNPJ" };
    props[tDoc.real] = valDoc;
  }
  if (!lc) { if (!titulo) return { ok: false, erro: "COLUNA_FALTANDO: título" }; props[titulo] = ctrValorCadastro_("title", nome); }
  try {
    if (lc) notion_("PATCH", "/pages/" + lc.id, { properties: props });
    else notion_("POST", "/pages", { parent: { database_id: dbc }, properties: props });
  } catch (e) {
    console.error("PORTAL-VENDA " + rot + " " + pid + " gravar: " + String((e && e.message) || e).slice(0, 120));
    return { ok: false, erro: "GRAVACAO_FALHOU" };
  }
  console.log("PORTAL-VENDA " + rot + " " + pid + " tipo " + v.chave.split(":")[0] + (lc ? "" : " (linha nova)") + (docAtual ? "" : " +documento"));
  return { ok: true, linhaNova: !lc, documentoGravado: !docAtual };
}
