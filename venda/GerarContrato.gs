/* GerarContrato — gera o contrato de compra e venda da casa (entrega 2).
 * Arquivo do projeto PORTAL-VENDA (depois de RegrasVenda, ContratoVenda e PortalVenda).
 * Fluxo: lê a casa + a obra + os 3 cadastros no Notion, monta os dados
 * (ContratoVenda), confere o obrigatório, copia o modelo (Google Doc) para a
 * pasta provisória, preenche marcadores e blocos, exporta PDF e APAGA a cópia (finally).
 * Entrega 9 (pré-contrato): gerarPreContrato grava o PDF com o que o app preencheu
 * GRIFADO na pasta provisória (Propriedade PRECONTRATO_<pageId> guarda o carimbo);
 * aprovarPreContrato (o "Conferi") só gera o contrato final, sem grifo, em CONTRATO
 * GERADO se os dados ainda dão o mesmo carimbo do pré-contrato.
 * Propriedades do script: DB_VENDEDORES, DB_LOTEAMENTOS, DB_CORRETORES,
 * MODELO_PRONTO_ID, MODELO_CONSTRUCAO_ID, MODELO_CONDOMINIO_ID, PASTA_PROVISORIA_ID,
 * DB_VENDAS_COND (venda do condomínio), CIDADE_ASSINATURA (opcional).
 * Serviços: DocumentApp, DriveApp e Drive API avançada (v3).
 * Condomínio: a casa com "CONDOMÍNIO - VENDA ID" preenchido lê também a linha da
 * BANCO DE DADOS VENDAS CONDOMÍNIO (fluxo de pagamento, fiadores, unidade, corretor)
 * e usa o modelo MODELO_CONDOMINIO_ID. O vendedor vem como nas outras casas (obra em
 * DOCUMENTOS pelo ENDEREÇO da casa -> PROPRIETARIO DOCUMENTO -> VENDEDORES); o
 * empreendimento vem de LOTEAMENTOS pelo ENDEREÇO da casa (nome do condomínio), não pelo SETOR.
 * Log só com ação, pageId abreviado, tempos e contagens — nunca valores. */

function ctrTxt_(v) { return v === null || v === undefined ? "" : String(v); }
function ctrNum_(v) { return typeof v === "number" && isFinite(v) ? v : null; }
function ctrLog_(msg) { console.log("PORTAL-VENDA " + msg); }
function ctrErro_(msg, e) { console.error("PORTAL-VENDA " + msg + ": " + String((e && e.message) || e).slice(0, 120)); }

/* Valor "solto" de uma propriedade do Notion (qualquer tipo que as colunas do contrato usam). */
function ctrValor_(pr) {
  if (!pr) return null;
  switch (pr.type) {
    case "title": case "rich_text": case "number": case "select": case "email": case "phone_number": case "files":
      return valorProp_(pr);
    case "multi_select": return (pr.multi_select || []).map(function (o) { return o.name; }).join(", ");
    case "date": return pr.date ? pr.date.start : null;
    case "checkbox": return pr.checkbox ? "SIM" : "NÃO";
    case "relation": return (pr.relation || []).map(function (r) { return r.id; });
    case "formula":
      var f = pr.formula || {};
      if (f.type === "date") return f.date ? f.date.start : null;
      return f[f.type] === undefined ? null : f[f.type];
    case "rollup":
      var ro = pr.rollup || {};
      if (ro.type === "array") return (ro.array || []).map(ctrValor_).filter(function (x) { return x !== null && x !== ""; }).join(", ");
      if (ro.type === "date") return ro.date ? ro.date.start : null;
      return ro[ro.type] === undefined ? null : ro[ro.type];
    default: return null;
  }
}

/* Propriedades de uma página indexadas por RegrasVenda.chave (tolerante a acento/caixa/espaço). */
function ctrPorChave_(props) {
  var m = {};
  for (var n in props) m[RegrasVenda.chave(n)] = props[n];
  return m;
}
function ctrCampo_(porChave, nome) { return ctrValor_(porChave[RegrasVenda.chave(nome)]); }
function ctrTitulo_(props) {
  for (var n in props) if (props[n] && props[n].type === "title") return ctrTxt_(ctrValor_(props[n]));
  return "";
}

/* Página da casa na VENDAS ou, desde a entrega 7, a própria linha da BANCO DE DADOS VENDAS
 * CONDOMÍNIO (DB_VENDAS_COND) — essa vira a "página de venda virtual" do CondominioVenda:
 * mesmas colunas que a VENDAS teria, e o retorno gravado nas colunas da própria linha. */
/* 01/11 (plano 23 A): a trava do envelope assinado (assTravaAssinado_) lê a página antes da ação; a ação reaproveita essa
   leitura UMA vez (nada grava entre as duas). O PortalVenda zera a sobra ao fim de cada pedido. */
var ctrPaginaEmprestada_ = null;
function ctrLerPaginaVenda_(pageId, info) {
  var em = ctrPaginaEmprestada_;
  if (em && em.id === pageId) { ctrPaginaEmprestada_ = null; if (info) info.base = em.base; return em.pg; }
  var pg = notion_("GET", "/pages/" + pageId, null);
  var dbAtual = vendaBaseDaPagina_(pg);
  if (info) info.base = dbAtual;
  if (dbAtual === "VENDAS") return pg;
  if (dbAtual === "CONDOMINIO")
    return CondominioVenda.paginaVirtual(pg, pageId, ContratoVenda.TIPOS, [ContratoVenda.COL.CONTRATO_GERADO], CTR_GARANTIR_COND);
  throw new Error("PAGINA_DE_OUTRA_BASE");
}
/* "VENDAS", "CONDOMINIO" ou "" (outra base). */
function vendaBaseDaPagina_(pg) {
  var limpo = function (s) { return String(s || "").replace(/-/g, "").toLowerCase(); };
  var dbAtual = limpo(pg && pg.parent && pg.parent.database_id);
  if (dbAtual && dbAtual === limpo(prop_("DB_VENDAS"))) return "VENDAS";
  var cond = limpo(prop_("DB_VENDAS_COND"));
  if (cond && dbAtual === cond) return "CONDOMINIO";
  return "";
}

function ctrLinhasBase_(dbId, filtro) {
  var linhas = [], cursor = null, voltas = 0;
  do {
    var corpo = { page_size: 100 };
    if (filtro) corpo.filter = filtro;
    if (cursor) corpo.start_cursor = cursor;
    var r = notion_("POST", "/databases/" + dbId + "/query", corpo);
    (r.results || []).forEach(function (l) {
      var pr = l.properties || {};
      /* id da linha e da base, fora do for-in (entrega 12: o formulário grava na linha achada) */
      try { Object.defineProperty(pr, "__id", { value: String(l.id || ""), enumerable: false });
            Object.defineProperty(pr, "__db", { value: String(dbId), enumerable: false }); } catch (e) {}
      linhas.push(pr);
    });
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor && ++voltas < 10);
  if (cursor) ctrLog_("contrato: base " + dbId + " atingiu o limite de " + linhas.length + " linhas"); /* o resto ficou sem ler */
  return linhas;
}
/* Casa a linha do cadastro pelo TÍTULO, com RegrasVenda.chave dos dois lados.
 * Devolve a linha, null (nenhuma) ou { duplicado: true } (mais de um título casa). */
function ctrAcharLinha_(linhas, nome) {
  var k = RegrasVenda.chave(nome), achada = null;
  if (!k) return null;
  for (var i = 0; i < linhas.length; i++) {
    if (RegrasVenda.chave(ctrTitulo_(linhas[i])) !== k) continue;
    if (achada) return { duplicado: true };
    achada = { titulo: ctrTitulo_(linhas[i]), c: ctrPorChave_(linhas[i]), props: linhas[i], id: linhas[i].__id || "" };
  }
  return achada;
}

/* 27/11/2026: a base CORRETORES – CONTRATO ganha a coluna APELIDO (texto; lista separada por vírgula ou ";") com os nomes
 * como aparecem na VENDAS (coluna CORRETOR ou IMOBILIÁRIA: "IVAN", "IVAN IMÓVEIS"), enquanto o título da linha é o nome
 * completo / razão social que vai no contrato. Ordem: 1º o TÍTULO igual (ctrAcharLinha_, como sempre — título exato ganha
 * do apelido); se nenhum, as linhas cujo APELIDO tem o nome (item a item, RegrasVenda.chave). 2 ou mais = { duplicado: true }.
 * Base sem a coluna APELIDO (ou com ela vazia) = exatamente o comportamento de antes. */
function ctrAcharCorretor_(linhas, nome) {
  var r = ctrAcharLinha_(linhas, nome);
  if (r) return r;
  var k = RegrasVenda.chave(nome), achada = null;
  if (!k) return null;
  for (var i = 0; i < linhas.length; i++) {
    var lista = ContratoVenda.apelidos(ctrTxt_(ctrCampo_(ctrPorChave_(linhas[i]), "APELIDO")));
    if (lista.indexOf(k) < 0) continue;
    if (achada) return { duplicado: true };
    achada = { titulo: ctrTitulo_(linhas[i]), c: ctrPorChave_(linhas[i]), props: linhas[i], id: linhas[i].__id || "" };
  }
  return achada;
}

/* Endereço comparável: chave do RegrasVenda sem zero à esquerda nos números ("TB 6 QD 40" = "TB 06 QD 40"). */
function ctrChaveEndereco_(s) { return RegrasVenda.chave(s).replace(/\b0+(\d)/g, "$1"); }

/* Página apontada pela OBRA-AUTO: { pg } (pg = null sem relação ou se a leitura falhou). */
function ctrLerObraAuto_(rels) {
  if (!rels || !rels.length) return { pg: null };
  try { return { pg: notion_("GET", "/pages/" + rels[0], null) }; }
  catch (e) { ctrErro_("contrato: relacao da obra ilegivel", e); return { pg: null }; }
}

/* "A conta bancária vem sempre da obra" (regra do dono, 08/10/2026): na produção a OBRA-AUTO aponta para a
   (EMP) Projeto 2.0, cuja coluna CONTA é uma relação com a CONTAS BANCÁRIAS. Id da 1ª conta relacionada, ou ""
   (sem coluna CONTA do tipo relação — no teste a OBRA-AUTO aponta para DOCUMENTOS — ou relação vazia). */
function ctrContaDaObra_(pg) {
  var props = (pg && pg.properties) || {};
  for (var n in props) {
    var p = props[n];
    if (RegrasVenda.chave(n) !== RegrasVenda.chave("CONTA") || !p) continue;
    if (p.type === "relation" && p.relation && p.relation.length) return String(p.relation[0].id || "");
    /* na produção (08/10) a CONTA da (EMP) Projeto 2.0 é SELEÇÃO com o nome da conta: acha a linha da
       CONTAS BANCÁRIAS (Propriedade DB_CONTAS_BANCARIAS) pelo título ou pela coluna "Nome na obra" */
    if (p.type === "select" && p.select && p.select.name) return ctrContaPorNome_(p.select.name);
  }
  return "";
}
/* 27/11/2026 (Juliana, TB 21 QD 51 LT 26 Casa 01): a CONTA da obra estava "DÚVIDA" — o contrato caía no banco do
   vendedor enquanto o Mais Controle lançava na conta padrão da obra no ERP (defaultAccount). Sem conta da obra
   no Notion, vale a conta que o robô do Mais Controle escreveu na prévia ("Conta da obra: X" em MC - SITUAÇÃO), achada
   pelo nome na CONTAS BANCÁRIAS. Id da linha ou "". */
function ctrContaPadrao_(obraPg, vendaPorChave) {
  var id = ctrContaDaObra_(obraPg);
  if (id) return id;
  var nome = ContratoVenda.contaDaObraNoMC(ctrTxt_(ctrCampo_(vendaPorChave || {}, "MC - SITUAÇÃO")));
  return nome ? ctrContaPorNome_(nome) : "";
}
function ctrContaPorNome_(nome) {
  var db = prop_("DB_CONTAS_BANCARIAS"), k = RegrasVenda.chave(nome);
  if (!db || !k) return "";
  try {
    var achadas = [], cursor = null, voltas = 0;
    do {
      var corpo = { page_size: 100 };
      if (cursor) corpo.start_cursor = cursor;
      var r = notion_("POST", "/databases/" + db + "/query", corpo);
      (r.results || []).forEach(function (l) {
        var c = ctrPorChave_(l.properties || {});
        if (RegrasVenda.chave(ctrTitulo_(l.properties || {})) === k || RegrasVenda.chave(ctrTxt_(ctrCampo_(c, "Nome na obra"))) === k)
          achadas.push(String(l.id || ""));
      });
      cursor = r.has_more ? r.next_cursor : null;
    } while (cursor && ++voltas < 10);
    if (achadas.length !== 1) { ctrLog_("contrato: conta da obra pelo nome: " + achadas.length + " linhas"); return ""; }
    return achadas[0];
  } catch (e) { ctrErro_("contrato: conta da obra pelo nome", e); return ""; }
}
/* Dados de depósito da linha da CONTAS BANCÁRIAS: { banco, agencia, conta, pix } ou null (ilegível).
   Banco sai como está ("756" ou "756 - Sicoob"; sem tabela de nomes). Log só com id, nunca valor. */
function ctrDepositoDaLinha_(props) {
  var c = ctrPorChave_(props || {});
  function t(nome) { return ctrTxt_(ctrCampo_(c, nome)).trim(); }
  return { banco: t("Banco"), agencia: t("Agência"), conta: t("Número"), pix: t("CHAVE PIX") };
}
function ctrDadosDaConta_(contaId) {
  try {
    return ctrDepositoDaLinha_(notion_("GET", "/pages/" + contaId, null).properties);
  } catch (e) { ctrErro_("contrato: conta da obra " + String(contaId).slice(0, 8) + " ilegivel", e); return null; }
}

/* Propriedades da linha de DOCUMENTOS (a obra) da casa, null (não achou) ou { ambigua: true } (endereço repetido).
   OBRA-AUTO: se aponta para DOCUMENTOS, vale direto; se aponta para outra base (na produção é o (EMP) Projeto 2.0),
   o título da página relacionada entra como segundo endereço para achar a linha de DOCUMENTOS.
   `lida` (opcional) = ctrLerObraAuto_(rels) já feito por quem chama — evita um segundo GET da mesma página. */
function ctrObraProps_(rels, endereco, lida) {
  var db = prop_("DB_DOCUMENTOS"), dbLimpo = db.replace(/-/g, ""), outroEndereco = "";
  var pg = (lida || ctrLerObraAuto_(rels)).pg;
  if (pg) {
    if (String((pg.parent && pg.parent.database_id) || "").replace(/-/g, "") === dbLimpo) return pg.properties || {};
    outroEndereco = ctrTitulo_(pg.properties || {});
  }
  if (!RegrasVenda.chave(endereco) && !RegrasVenda.chave(outroEndereco)) return null;
  var linhas = [];
  try { linhas = ctrLinhasBase_(db, { property: "ENDEREÇO", title: { equals: endereco } }); }
  catch (e) { ctrErro_("contrato: filtro por endereco falhou", e); }
  if (!linhas.length) linhas = ctrLinhasBase_(db, null);
  var tentativas = [endereco, outroEndereco];
  for (var t = 0; t < tentativas.length; t++) {
    var k = ctrChaveEndereco_(tentativas[t]);
    if (!k) continue;
    var achadas = linhas.filter(function (l) { return ctrChaveEndereco_(ctrTitulo_(l)) === k; });
    if (achadas.length > 1) return { ambigua: true };
    if (achadas.length) return achadas[0];
    if (t === 0 && outroEndereco && linhas.length < 2) linhas = ctrLinhasBase_(db, null);   // o filtro exato só trouxe a casa
  }
  return null;
}

/* Linha de cadastro pelo título OU por uma coluna (ex.: SETOR na DISPONIBILIDADES POR SETOR, cujo título é
   OBSERVAÇÃO). Lê uma ou mais bases (ids separados por vírgula na Propriedade). */
function ctrLinhasDasBases_(ids) {
  var linhas = [];
  String(ids || "").split(",").forEach(function (id) { id = id.trim(); if (id) linhas = linhas.concat(ctrLinhasBase_(id)); });
  return linhas;
}
function ctrAcharLinhaPor_(linhas, nome, coluna) {
  var k = RegrasVenda.chave(nome), achada = null;
  if (!k) return null;
  for (var i = 0; i < linhas.length; i++) {
    var c = ctrPorChave_(linhas[i]);
    var bate = RegrasVenda.chave(ctrTitulo_(linhas[i])) === k || (coluna && RegrasVenda.chave(ctrTxt_(ctrCampo_(c, coluna))) === k);
    if (!bate) continue;
    if (achada) return { duplicado: true };
    achada = { titulo: ctrTitulo_(linhas[i]), c: c, props: linhas[i], id: linhas[i].__id || "" };
  }
  return achada;
}

/* ---- condomínio ---- */
var CTR_REGEX_ID_COND = /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i;
/* Linha da BANCO DE DADOS VENDAS CONDOMÍNIO apontada pela casa: { c } (propriedades por chave) ou { erro } legível. */
function ctrLerCondominio_(idCond) {
  var db = prop_("DB_VENDAS_COND");
  if (!db) return { erro: "Condomínio: Propriedade DB_VENDAS_COND não configurada" };
  if (!CTR_REGEX_ID_COND.test(idCond)) return { erro: "Condomínio: CONDOMÍNIO - VENDA ID inválido na casa" };
  var pg;
  try { pg = notion_("GET", "/pages/" + idCond, null); }
  catch (e) {
    ctrErro_("contrato: pagina do condominio ilegivel", e);
    return { erro: "Condomínio: a linha da venda do condomínio (CONDOMÍNIO - VENDA ID) não foi encontrada" };
  }
  var pai = String((pg.parent && pg.parent.database_id) || "").replace(/-/g, "").toLowerCase();
  if (pai !== db.replace(/-/g, "").toLowerCase())
    return { erro: "Condomínio: CONDOMÍNIO - VENDA ID aponta para uma página que não é da BANCO DE DADOS VENDAS CONDOMÍNIO" };
  return { c: ctrPorChave_(pg.properties || {}) };
}
/* Fluxo, fiadores, unidade e corretor da linha do condomínio (nomes de coluna comparados normalizados). */
/* 27/10: VALOR PARA ENTRADA da proposta (o simulador abate o sinal com ele, na ordem ato → 30 → 60 → 90).
   Sem proposta legível: null (o contrato diz "por PIX"). */
function ctrValorParaEntrada_(idProposta) {
  if (!/^[0-9a-f-]{32,36}$/i.test(String(idProposta || ""))) return null;
  try {
    var pp = notion_("GET", "/pages/" + idProposta, null);
    var x = pp && pp.properties ? ctrCampo_(ctrPorChave_(pp.properties), "VALOR PARA ENTRADA") : null;
    return x === null || x === undefined ? null : ctrNum_(x);
  } catch (e) { ctrErro_("valor para entrada da proposta", e); return null; }
}
function ctrDadosCondominio_(c) {
  function k(nome) { return ctrCampo_(c, nome); }
  function n(nome) { return ctrNum_(k(nome)); }
  function t(nome) { var x = k(nome); return x === null || x === undefined ? "" : ctrTxt_(x).trim(); }
  function fiador(i) {
    return { nome: t("FIADOR " + i), cpf: RegrasVenda.cpfDoNotion(t("CPF FIADOR " + i)), rg: t("RG FIADOR " + i), nacionalidade: t("NACIONALIDADE FIADOR " + i),
             endereco: t("ENDERECO FIADOR " + i), numero: t("NUMERO FIADOR " + i), complemento: t("COMPLEMENTO FIADOR " + i),
             setor: t("SETOR FIADOR " + i),
             cidade: t("CIDADE FIADOR " + i), cep: t("CEP FIADOR " + i), email: t("EMAIL FIADOR " + i),
             /* 30/10/2026 (Súmula 332): estado civil e cônjuge do fiador — gravados pelo SIMULADOR (proposta e link da venda) */
             estadoCivil: t("ESTADO CIVIL FIADOR " + i), conjugeNome: t("CONJUGE FIADOR " + i),
             conjugeCpf: RegrasVenda.cpfDoNotion(t("CPF CONJUGE FIADOR " + i)), conjugeEmail: t("EMAIL CONJUGE FIADOR " + i) };
  }
  /* 07/11/2026: o formulário do corretor põe o cônjuge do comprador casado como OUTRO comprador (bloco "… COMPRADOR 2",
     e-mail em EMAIL COMPRADOR 2) e não preenche EMAIL CONJUGE DO COMPRADOR 1. Sendo a mesma pessoa (CPF ou nome), vale
     o e-mail dela; a coluna própria, quando preenchida, vale primeiro. */
  function emailConjuge2() {
    var direto = t("EMAIL CONJUGE DO COMPRADOR 1");
    if (direto) return direto;
    var so = function (s) { return String(s || "").replace(/\D/g, ""); };
    var cpfCj = so(t("CPF CONJUGE DO COMPRADOR 1")), cpf3 = so(t("CPF COMPRADOR 2"));
    var nomeCj = RegrasVenda.chave(t("CONJUGE DO COMPRADOR 1")), nome3 = RegrasVenda.chave(t("COMPRADOR 2"));
    var mesma = (cpfCj && cpfCj === cpf3) || (!!nomeCj && nomeCj === nome3);
    return mesma ? t("EMAIL COMPRADOR 2") : "";
  }
  return {
    condominio: {
      nome: t("CONDOMÍNIO"), unidade: t("UNIDADE"), areaPrivativa: n("CONTRATO - ÁREA PRIVATIVA (M²)"), fracaoIdeal: t("CONTRATO - FRAÇÃO IDEAL"),
      fluxo: {
        assinatura: t("DATA DE ASSINATURA DO CONTRATO"), diaPagamento: n("DIA PAGAMENTO PARCELAS"), entrega: t("DATA DA ENTREGA"),
        valorVenda: n("VALOR DE VENDA"), sinalAto: n("VALOR SINAL ATO"),
        sinal30: n("VALOR SINAL 30 DIAS"), data30: t("DATA SINAL 30 DIAS"),
        sinal60: n("VALOR SINAL 60 DIAS"), data60: t("DATA SINAL 60 DIAS"),
        sinal90: n("VALOR SINAL 90 DIAS"), data90: t("DATA SINAL 90 DIAS"),
        pre1N: n("Nº PARCELAS 1º PARTE PRÉ CHAVES"), pre1Valor: n("VALOR 1º PARTE PRÉ CHAVES"), pre1Data: t("DATA 1º PARTE PRÉ CHAVES"),
        pre2N: n("Nº PARCELAS 2º PARTE PRÉ CHAVES"), pre2Valor: n("VALOR 2º PARTE PRÉ CHAVES"), pre2Data: t("DATA 2º PARTE PRÉ CHAVES"),
        balao1Valor: n("VALOR 1º BALÃO"), balao1Data: t("DATA 1º BALÃO (12/27)"),
        balao2Valor: n("VALOR BALÃO ENTREGA DE CHAVES"), balao2Data: t("DATA 2º BALÃO (25º PARCELA)"),
        posN: n("Nº PARCELAS PÓS CHAVES"), posValor: n("VALOR PÓS CHAVES"), posData: t("DATA PÓS CHAVES"),
        prazoEntrada: n("PRAZO ENTRADA"),   /* 28/10: a comissão sai do prazo (24x 5%, 36x 4,75%, 48x 4,5%) */
        credito: n("VALOR DO CRÉDITO"), fgts: n("VALOR DO FGTS"), subsidio: n("SUBISÍDIO")
      },
      fiadores: [fiador(1), fiador(2)],
      /* 31/10/2026 (dono): cônjuge do comprador assina (colunas da proposta) — ContratoVenda.conjugeDoComprador */
      conjugeComprador: { estadoCivil: t("ESTADO CIVIL"), nome: t("CONJUGE"), cpf: RegrasVenda.cpfDoNotion(t("CPF CONJUGE")), email: t("EMAIL CONJUGE"), regime: t("REGIME") || t("REGIME DE BENS") },
      /* 07/11/2026 (dono): cônjuge do 2º comprador = bloco "… COMPRADOR 1" do condomínio; só vale com 2º comprador */
      conjugeComprador2: { estadoCivil: t("ESTADO CIVIL COMPRADOR 1"), nome: t("CONJUGE DO COMPRADOR 1"),
                           cpf: RegrasVenda.cpfDoNotion(t("CPF CONJUGE DO COMPRADOR 1")), email: emailConjuge2(),
                           regime: t("REGIME DE BENS COMPRADOR 1") },
      /* 29/10: "Alterar fluxo" (FluxoVenda.gs) — a lista livre; vazia = fluxo do simulador */
      fluxoPersonalizado: t("FLUXO PERSONALIZADO"),
      /* quadro-resumo (21/10): a comissão gravada pelo simulador; vazia, o contrato calcula pela regra */
      comissao: n("COMISSÃO"),
      /* 27/10: termo de pré-reserva ASSINADO = o valor dele já foi pago e é abatido do sinal (dono) */
      /* 27/10 (dono): sinal "por PIX ou abatimento" — o abatimento é o VALOR PARA ENTRADA da proposta (ctrFontes_) */
      idProposta: t("ID PROPOSTA"),
      preReserva: { assinado: t("PRÉ-RESERVA - SITUAÇÃO").toUpperCase() === "ASSINADO",
                    /* 31/10: o valor é da venda (coluna), não mais da Propriedade PRE_RESERVA_VALOR */
                    valor: n("PRÉ-RESERVA - VALOR"), dataPagamento: t("PRÉ-RESERVA - DATA PAGAMENTO") }
    },
    /* o imóvel do condomínio mora na linha do condomínio; a casa só completa o que faltar */
    imovel: { MATRICULA_INDIVIDUAL: t("CONTRATO - MATRÍCULA INDIVIDUAL"), CRI: t("CONTRATO - CRI DA MATRÍCULA"),
              ALVARA_NUMERO: t("CONTRATO - ALVARÁ Nº"), ALVARA_DATA: t("CONTRATO - ALVARÁ DATA"),
              PRAZO_CONCLUSAO: t("CONTRATO - PRAZO DE CONCLUSÃO DAS OBRAS"), CONDICOES_ESPECIAIS: t("CONTRATO - CONDIÇÕES ESPECIAIS") },
    corretor: { nome: t("CORRETOR"), creci: t("CRECI"), cpfCnpj: t("CPF CORRETOR"), email: t("EMAIL CORRETOR"),
                telefone: t("CELULAR CORRETOR") }
  };
}

/* Colunas da VENDAS que o contrato exige além das do dossiê. */
var CTR_COLUNAS_VENDA = ["VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)", "COMISSÃO", "VALOR NA MÃO", "CORRETOR", "SETOR", "OBRA-AUTO"];
/* as mesmas, na página virtual do condomínio: entram vazias quando a linha não tem (o condomínio
   não usa SETOR nem OBRA-AUTO; o valor e o corretor vêm de VALOR DE VENDA e CORRETOR da linha) */
var CTR_GARANTIR_COND = { "VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)": "number", "COMISSÃO": "number", "VALOR NA MÃO": "number",
                          "CORRETOR": "rich_text", "SETOR": "rich_text", "OBRA-AUTO": "relation" };

/* 09/11/2026 (diretor): exceção POR VENDA (não por unidade: num distrato a unidade revendida volta à regra) — a Propriedade
   UM_FIADOR_VENDAS lista os ids das páginas da BANCO DE DADOS VENDAS CONDOMÍNIO (com ou sem hífen, separados por vírgula
   ou espaço) em que o termo de confissão sai com um fiador só. Vazia = ninguém. */
function ctrUmFiador_(pageId) {
  var alvo = String(pageId || "").replace(/-/g, "").toLowerCase();
  if (!alvo) return false;
  return String(prop_("UM_FIADOR_VENDAS") || "").split(/[\s,;]+/).some(function (x) { return x.replace(/-/g, "").toLowerCase() === alvo; });
}
/* 15/12/2026 (diretor): exceção POR VENDA, no mesmo molde — a Propriedade SEM_CONJUGE_VENDAS lista os ids das páginas da venda
   em que o comprador 1 é casado mas assina sozinho (o cônjuge não é qualificado nem assina). Vazia = ninguém. */
function ctrSemConjuge_(pageId) {
  var alvo = String(pageId || "").replace(/-/g, "").toLowerCase();
  if (!alvo) return false;
  return String(prop_("SEM_CONJUGE_VENDAS") || "").split(/[\s,;]+/).some(function (x) { return x.replace(/-/g, "").toLowerCase() === alvo; });
}
/* opts.pre (03/12/2026): pré-contrato da casa de rua — corretor com cadastro duplicado não segura (corretorDuplicado) */
function ctrFontes_(col, pageId, opts) {
  var C = RegrasVenda.COL, CV = ContratoVenda.COL;
  var pg = ctrLerPaginaVenda_(pageId), v = ctrPorChave_(pg.properties);
  var faltando = [];
  Object.keys(ContratoVenda.TIPOS).concat(CTR_COLUNAS_VENDA).forEach(function (nome) {
    if (!v[RegrasVenda.chave(nome)]) faltando.push(nome);
  });
  if (faltando.length) throw new Error("COLUNA_FALTANDO: " + faltando.join(", "));
  var errado = [];
  Object.keys(ContratoVenda.TIPOS).forEach(function (nome) {
    if (v[RegrasVenda.chave(nome)].type !== ContratoVenda.TIPOS[nome]) errado.push(nome);
  });
  if (errado.length) throw new Error("TIPO_DE_COLUNA_ERRADO: " + errado.join(", "));

  /* pelo nome normalizado: na página virtual do condomínio os nomes não têm o espaço sobrando da VENDAS */
  function dos(canon) { return ctrTxt_(ctrValor_(v[RegrasVenda.chave(col.mapa[canon])])); }
  function cv(nome) { return ctrCampo_(v, nome); }
  function nomeReal(canon) {
    for (var n in pg.properties) if (RegrasVenda.chave(n) === RegrasVenda.chave(canon)) return n;
    return canon;
  }
  var venda = {
    CLIENTES: dos(C.CLIENTES), CPF: RegrasVenda.cpfDoNotion(dos(C.CPF1)), ENDERECO: ctrTitulo_(pg.properties),
    COMPRADOR1: { nacionalidade: dos(C.C1_NAC), estadoCivil: dos(C.C1_ESTCIV), profissao: dos(C.C1_PROF),
                  documento: dos(C.C1_DOC), endereco: dos(C.C1_END), email: ctrTxt_(cv("Email")),
                  telefone: ctrTxt_(cv("Nº Whatsapp")) /* só o contrato do condomínio usa */ },
    COMPRADOR2: { nome: dos(C.C2_NOME), cpf: RegrasVenda.cpfDoNotion(dos(C.C2_CPF)), nacionalidade: dos(C.C2_NAC), estadoCivil: dos(C.C2_ESTCIV),
                  profissao: dos(C.C2_PROF), documento: dos(C.C2_DOC), endereco: dos(C.C2_END), email: dos(C.C2_EMAIL),
                  telefone: ctrTxt_(cv(C.C2_TEL)) },
    ALVARA_NUMERO: cv(CV.ALVARA_NUMERO), ALVARA_DATA: cv(CV.ALVARA_DATA), HABITESE_NUMERO: cv(CV.HABITESE_NUMERO),
    /* entrega 14: opcionais (cv: coluna que não existe = vazio); preenchidas, valem antes da obra e do setor */
    HABITESE_DATA: cv(CV.HABITESE_DATA), DENOMINACAO_LOTEAMENTO: ctrTxt_(cv(CV.DENOMINACAO_LOTEAMENTO)),
    TIPO_CASA: ctrTxt_(cv(RegrasVenda.COL.TIPO_CASA)),   /* CASA PRONTA / CASA EM CONSTRUÇÃO escolhem o modelo */
    MATRICULA_INDIVIDUAL: cv(CV.MATRICULA_INDIVIDUAL), CRI: cv(CV.CRI), AREA: ctrNum_(cv(CV.AREA)),
    CONFRONTACOES: cv(CV.CONFRONTACOES),
    SINAL_VALOR: ctrNum_(cv(CV.SINAL_VALOR)), SINAL_DATA: cv(CV.SINAL_DATA),
    ENTRADA_VALOR: ctrNum_(cv(CV.ENTRADA_VALOR)), ENTRADA_VENCIMENTO: cv(CV.ENTRADA_VENCIMENTO),
    INTERMEDIARIA_VALOR: ctrNum_(cv(CV.INTERMEDIARIA_VALOR)), INTERMEDIARIA_VENCIMENTO: cv(CV.INTERMEDIARIA_VENCIMENTO),
    FORMA_PAGAMENTO: cv(CV.FORMA_PAGAMENTO), COMISSAO_FORMA: cv(CV.COMISSAO_FORMA),
    COMISSAO_VENCIMENTO: cv(CV.COMISSAO_VENCIMENTO), COMISSAO_PAGA_POR: cv(CV.COMISSAO_PAGA_POR),
    SINAL_INTERMEDIACAO: ctrNum_(cv(CV.SINAL_INTERMEDIACAO)),   /* 27/11/2026: opcional; coluna ausente = vazio */
    PRAZO_CONCLUSAO: cv(CV.PRAZO_CONCLUSAO), CONDICOES_ESPECIAIS: cv(CV.CONDICOES_ESPECIAIS),
    VALOR_CONTRATO: ctrNum_(cv("VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)")), COMISSAO: ctrNum_(cv("COMISSÃO")),
    /* 27/11/2026 (Juliana): o intermediador do contrato pode ser o corretor, a imobiliária ou a imobiliária com o
       corretor (ctrIntermediador_) — CORRETOR aqui é o NOME do cadastro que vai no contrato */
    VALOR_NA_MAO: ctrNum_(cv("VALOR NA MÃO")), CORRETOR: ctrIntermediador_(pageId, v).nome,
    SETOR: ctrTxt_(cv("SETOR"))   /* 19/11/2026 (dono): SETOR é o bairro — vai no endereço do item 3 a) */
  };
  var setor = ctrTxt_(cv("SETOR"));

  /* venda do condomínio: a casa aponta para a linha da BANCO DE DADOS VENDAS CONDOMÍNIO */
  var idCond = ctrTxt_(cv(CondominioVenda.COLUNA_ID)).trim(), cond = null;
  if (idCond) {
    /* tela de venda do condomínio: a página já é a linha do condomínio (não lê de novo) */
    var lido = pg.propsCondominio ? { c: ctrPorChave_(pg.propsCondominio) } : ctrLerCondominio_(idCond);
    if (lido.erro) return { condominioErro: lido.erro };
    cond = ctrDadosCondominio_(lido.c);
    cond.condominio.valorParaEntrada = ctrValorParaEntrada_(cond.condominio.idProposta);
    for (var campo in cond.imovel) if (cond.imovel[campo]) venda[campo] = cond.imovel[campo];
  }

  /* a obra: relação OBRA-AUTO se aponta para DOCUMENTOS; senão, pelo ENDEREÇO (título) */
  var obraAuto = ctrLerObraAuto_(cv("OBRA-AUTO"));
  var props = ctrObraProps_(cv("OBRA-AUTO"), venda.ENDERECO, obraAuto);
  /* 28/10: o condomínio não precisa de linha na DOCUMENTOS (criar uma "obra" lá dispara os alertas de
     documentos): do cadastro da obra o contrato do condomínio só usa a vendedora, que vem da Propriedade
     CONDOMINIO_VENDEDOR (o nome como está em VENDEDORES – CONTRATO). */
  if (!props && cond && String(prop_("CONDOMINIO_VENDEDOR") || "").trim()) {
    props = {};
    props["PROPRIETARIO DOCUMENTO"] = { type: "rich_text", rich_text: [{ plain_text: String(prop_("CONDOMINIO_VENDEDOR")).trim() }] };
  }
  if (!props) return { obraNaoEncontrada: true };
  if (props.ambigua === true) return { obraAmbigua: true };
  var op = ctrPorChave_(props);
  var obra = { obraFinalizada: ctrTxt_(ctrCampo_(op, "OBRA FINALIZADA?")), proprietario: ctrTxt_(ctrCampo_(op, "PROPRIETARIO DOCUMENTO")),
               cpfCnpj: ctrTxt_(ctrCampo_(op, "CPF/CNPJ")), dataHabitese: ctrTxt_(ctrCampo_(op, "DATA HABITE-SE")),
               cidade: ctrTxt_(ctrCampo_(op, "CIDADE")) };

  /* os três cadastros */
  var lv = ctrAcharLinha_(ctrLinhasBase_(prop_("DB_VENDEDORES")), obra.proprietario);
  /* condomínio: o empreendimento é a linha de LOTEAMENTOS com o nome do condomínio (= ENDEREÇO da casa) */
  /* produção: DB_LOTEAMENTOS = "DISPONIBILIDADES POR SETOR,Empreendimentos" (uma linha por SETOR; o condomínio pelo nome) */
  var ll = ctrAcharLinhaPor_(ctrLinhasDasBases_(prop_("DB_LOTEAMENTOS")), cond ? venda.ENDERECO : setor, "SETOR");
  var lc = ctrAcharCorretor_(ctrLinhasBase_(prop_("DB_CORRETORES")), venda.CORRETOR);
  var duplicados = [];
  if (lv && lv.duplicado) duplicados.push("Vendedor: cadastro duplicado em VENDEDORES – CONTRATO");
  /* 05/11/2026 (dono): casa de rua não usa mais o cadastro de loteamento — só o condomínio ainda lê a linha */
  if (cond && ll && ll.duplicado) duplicados.push("Loteamento: cadastro duplicado em LOTEAMENTOS – CONTRATO");
  var corretorDuplicado = false;
  if (lc && lc.duplicado && opts && opts.pre && !cond) { corretorDuplicado = true; lc = null; }
  if (lc && lc.duplicado) duplicados.push("Corretor: cadastro duplicado em CORRETORES – CONTRATO");
  if (duplicados.length) return { duplicados: duplicados };
  function t(l, nome) { return ctrTxt_(ctrCampo_(l.c, nome)); }
  var vendedorCad = lv ? {
    /* produção: o vendedor é a linha da PROPRIETARIOS_PAI (sem coluna TIPO): 14 dígitos = PJ, 11 = PF */
    tipo: t(lv, "TIPO") || ({ 14: "PJ", 11: "PF" })[t(lv, "CPF/CNPJ").replace(/\D/g, "").length] || "", nome: lv.titulo, cpfCnpj: t(lv, "CPF/CNPJ"), endereco: t(lv, "ENDEREÇO / SEDE"),
    representanteNome: t(lv, "REPRESENTANTE NOME"), representanteCpf: t(lv, "REPRESENTANTE CPF"),
    representanteRg: t(lv, "REPRESENTANTE RG"), representanteNacionalidade: t(lv, "REPRESENTANTE NACIONALIDADE"),
    representanteEstadoCivil: t(lv, "REPRESENTANTE ESTADO CIVIL"),
    nacionalidade: t(lv, "NACIONALIDADE"), estadoCivil: t(lv, "ESTADO CIVIL"), profissao: t(lv, "PROFISSÃO"), rg: t(lv, "RG"),
    banco: t(lv, "BANCO"), agencia: t(lv, "AGÊNCIA"), operacao: t(lv, "OPERAÇÃO"), conta: t(lv, "CONTA"), pix: t(lv, "PIX"),
    email: t(lv, "E-MAIL"), representanteEmail: t(lv, "REPRESENTANTE E-MAIL") /* só a assinatura usa */
  } : null;
  /* 05/11/2026 (dono): "o cadastro do vendedor SEMPRE tem que vir preenchido automático, o único dado manual é os dados
     bancários". Casa de rua: o vendedor é a linha do cadastro completada pela matrícula da casa (IA), pela obra em
     DOCUMENTOS, pelo cliente da obra no Mais Controle e, na PJ sem representante, pela Propriedade
     REPRESENTANTE_PJ_PADRAO (ContratoVenda.comporVendedor). O condomínio segue só com o cadastro. */
  var vendedor = vendedorCad, vendAuto = null;
  if (!cond) {
    vendAuto = ContratoVenda.comporVendedor({ cadastro: vendedorCad, matricula: ctrVendedorDaVenda_(cv, RegrasVenda.COL_VENDEDOR_MAT),
      obra: obra, mc: ctrVendedorDaVenda_(cv, RegrasVenda.COL_VENDEDOR_MC),
      representantePadrao: ContratoVenda.representantePadrao(prop_("REPRESENTANTE_PJ_PADRAO")) });
    vendedor = vendAuto.vendedor;
    if (vendAuto.descartadas.length) ctrLog_("contrato: vendedor — " + vendAuto.descartadas.join(", ") + " de outra pessoa, não usado");
  }
  /* entrega 12: a "Conta de recebimento" escolhida (ou digitada) para ESTA venda vale antes de tudo.
     Conta escolhida que sumiu da CONTAS BANCÁRIAS vira falta — nunca troca sozinha por outra conta. */
  /* 27/10 (dono): no condomínio a conta é sempre a mesma e já está escrita no modelo (item 4.5) — escolha não vale */
  var contaErro = "", escolha = vendedor && !cond ? ctrLerContaReceb_(pageId) : null, usouEscolha = false;
  if (escolha) {
    var de = escolha.contaId ? ctrDadosDaConta_(escolha.contaId) : escolha.digitada;
    if (de && (de.banco || de.conta || de.pix)) {   /* 23/11/2026: só a chave Pix também vale */
      vendedor.banco = de.banco; vendedor.agencia = de.agencia; vendedor.operacao = ctrTxt_(de.operacao); vendedor.conta = de.conta; vendedor.pix = de.pix;
      usouEscolha = true;
    } else contaErro = "Conta de recebimento: a conta escolhida não foi encontrada ou está sem banco e número — escolha de novo";
  }
  /* conta de depósito: a da obra (CONTA da (EMP) Projeto 2.0 -> CONTAS BANCÁRIAS) vale antes da linha do vendedor,
     desde que traga ao menos banco ou número; sem ela, fica a do cadastro do vendedor, como antes */
  var contaId = vendedor && !escolha ? ctrContaPadrao_(obraAuto.pg, v) : "";
  if (contaId) {
    var dc = ctrDadosDaConta_(contaId);
    if (dc && (dc.banco || dc.conta)) {
      vendedor.banco = dc.banco; vendedor.agencia = dc.agencia; vendedor.operacao = ""; vendedor.conta = dc.conta; vendedor.pix = dc.pix;
    } else ctrLog_("contrato: conta da obra " + contaId.slice(0, 8) + " sem banco nem numero; ficou a do vendedor");
  }
  /* 05/11/2026 (dono): na CASA DE RUA o loteamento vem só da própria casa — denominação, matrícula-mãe e cartório lidos
     pela IA da matrícula (colunas CONTRATO - … DO LOTEAMENTO) e o município da CIDADE da obra; os prazos de posse e
     chaves são fixos do modelo (ContratoVenda). O cadastro por SETOR não serve: um setor tem vários condomínios e
     matrículas-mãe (47 contratos assinados: 25 condomínios, 20 matrículas-mãe). Ninguém digita loteamento no contrato. */
  var loteamento = !cond ? {
    denominacao: "", municipioUf: obra.cidade ? obra.cidade + "/GO" : "",
    matricula: ctrTxt_(cv("CONTRATO - MATRÍCULA DO LOTEAMENTO")), cartorio: ctrTxt_(cv("CONTRATO - CARTÓRIO DO LOTEAMENTO")),
    prazoPosseDias: "", prazoChavesDias: ""
  } : ll ? {
    /* município: a coluna do cadastro; sem ela, a CIDADE da obra (DOCUMENTOS) + /GO */
    /* registro do loteamento: o da CASA (lido da certidão) vale antes do cadastro do setor */
    denominacao: t(ll, "DENOMINAÇÃO"), municipioUf: t(ll, "MUNICÍPIO/UF") || (obra.cidade ? obra.cidade + "/GO" : ""),
    matricula: ctrTxt_(cv("CONTRATO - MATRÍCULA DO LOTEAMENTO")) || t(ll, "MATRÍCULA DO LOTEAMENTO"),
    cartorio: ctrTxt_(cv("CONTRATO - CARTÓRIO DO LOTEAMENTO")) || t(ll, "CARTÓRIO"), prazoPosseDias: t(ll, "PRAZO POSSE (DIAS)"), prazoChavesDias: t(ll, "PRAZO CHAVES (DIAS ÚTEIS)")
  } : null;
  var corretor = lc ? {
    nome: lc.titulo, creci: t(lc, "CRECI"), cpfCnpj: t(lc, "CPF/CNPJ"), nacionalidade: t(lc, "NACIONALIDADE"),
    endereco: t(lc, "ENDEREÇO PROFISSIONAL"), email: t(lc, "E-MAIL"),
    /* 05/11/2026 (dono): pagamento da comissão (casa de rua) — ContratoVenda monta o {{COMISSAO_FORMA}}; coluna que a base
       não tem sai vazia (nada trava) */
    pix: t(lc, "CHAVE PIX"), banco: t(lc, "BANCO"), agencia: t(lc, "AGÊNCIA"), conta: t(lc, "CONTA"), titular: t(lc, "TITULAR DA CONTA")
  } : null;
  /* 27/11/2026: imobiliária + corretor — o corretor (pessoa) vai junto, com CRECI/CPF do cadastro dele se existir */
  var interm = !cond ? ctrIntermediador_(pageId, v) : null;
  if (corretor && interm && interm.modo === "AMBOS" && interm.pessoa) {
    var lp = ctrAcharCorretor_(ctrLinhasBase_(prop_("DB_CORRETORES")), interm.pessoa);
    corretor.pessoa = { nome: lp && !lp.duplicado ? lp.titulo : interm.pessoa,
                        creci: lp && !lp.duplicado ? t(lp, "CRECI") : "", cpfCnpj: lp && !lp.duplicado ? t(lp, "CPF/CNPJ") : "" };
  }
  /* condomínio: o corretor da linha do condomínio vale; CORRETORES – CONTRATO só completa o que faltar */
  if (cond && cond.corretor.nome) {
    var kc = cond.corretor, base = corretor || {};
    corretor = { nome: kc.nome, creci: kc.creci || base.creci || "", cpfCnpj: kc.cpfCnpj || base.cpfCnpj || "",
                 nacionalidade: base.nacionalidade || "", endereco: base.endereco || "", email: kc.email || base.email || "",
                 telefone: kc.telefone || "" };
  }

  /* 09/11/2026 (diretor): venda liberada com UM fiador só — Propriedade UM_FIADOR_VENDAS (ids das páginas da venda) */
  if (cond && cond.condominio && ctrUmFiador_(pageId)) cond.condominio.umFiador = true;
  /* 15/12/2026 (diretor): comprador 1 casado assinando sozinho — Propriedade SEM_CONJUGE_VENDAS */
  if (cond && cond.condominio && ctrSemConjuge_(pageId)) cond.condominio.semConjuge = true;
  return {
    fontes: { venda: venda, obra: obra, vendedor: vendedor, loteamento: loteamento, corretor: corretor,
              condominio: cond ? cond.condominio : null,
              hojeISO: hoje_("yyyy-MM-dd"), cidadeAssinatura: prop_("CIDADE_ASSINATURA") || "Goiânia",
              /* condomínio, item 4.2.1 g): vazio = "boleto bancário ou PIX" */
              meioPagamento: prop_("MEIO_PAGAMENTO_CONDOMINIO") || "" },
    pg: pg, endereco: venda.ENDERECO, casa: ctrTxt_(cv("CASA")), colGerado: nomeReal(CV.CONTRATO_GERADO),
    contaErro: contaErro, usouEscolha: usouEscolha, corretorDuplicado: corretorDuplicado,
    /* 05/11/2026: o que o vendedor automático pode gravar no cadastro (só campo vazio; ctrGravarVendedorAuto_) */
    vendedorAuto: vendAuto ? { completar: vendAuto.completar, linha: lv || null, titulo: obra.proprietario } : null,
    /* entrega 12: onde o formulário grava (linhas achadas) e com que nome/chave cria a que falta */
    alvos: { vendedor: lv || null, corretor: lc || null, loteamento: ll || null, nomeVendedor: obra.proprietario,
             nomeCorretor: venda.CORRETOR || (cond ? cond.corretor.nome : ""), chaveLoteamento: cond ? venda.ENDERECO : setor }
  };
}

/* 05/11/2026: { nome, cpfCnpj, nacionalidade, estadoCivil, profissao, rg, endereco, email } das colunas VENDEDOR - … (lidas da
   matrícula) ou VENDEDOR MC - … (cliente da obra no Mais Controle) da página da venda; coluna que não existe = vazio. */
function ctrVendedorDaVenda_(cv, cols) {
  var o = {}, mapa = { NOME: "nome", CPF_CNPJ: "cpfCnpj", NACIONALIDADE: "nacionalidade", ESTADO_CIVIL: "estadoCivil",
                       PROFISSAO: "profissao", RG: "rg", ENDERECO: "endereco", EMAIL: "email" };
  for (var k in cols) if (mapa[k]) o[mapa[k]] = ctrTxt_(cv(cols[k])).trim();
  return o;
}
/* 05/11/2026 (dono): grava no cadastro do vendedor o que o vendedor automático trouxe e a linha não tem — SÓ campo vazio,
   nunca sobrescreve; sem linha, cria uma com o título = PROPRIETARIO DOCUMENTO da obra (é por ele que o contrato acha).
   Só colunas que a base tem e que o portal grava. O representante padrão não vai (a Propriedade continua valendo).
   Erro aqui nunca derruba a geração. Log só com contagens. */
function ctrGravarVendedorAuto_(va, pid, rot) {
  if (!va || !va.completar || !Object.keys(va.completar).length) return;
  try {
    var linha = va.linha && va.linha.id ? va.linha : null, tipos, titulo = "";
    var db = String(prop_("DB_VENDEDORES") || "").split(",")[0].trim();
    if (linha) tipos = ctrTiposDaLinha_(linha.props);
    else {
      if (!ctrTxt_(va.titulo).trim() || !db) return;
      var b = ctrTiposDaBase_(db);
      tipos = b.tipos; titulo = b.titulo;
      if (!titulo) return;
    }
    var props = {}, n = 0;
    for (var coluna in va.completar) {
      var t = tipos[RegrasVenda.chave(coluna)];
      if (!t || !CTR_TIPOS_GRAVAVEIS[t.tipo]) continue;
      if (linha && !RegrasVenda.vazio(ctrTxt_(ctrValor_(linha.props[t.real])).trim())) continue;   /* nunca sobrescreve */
      var pv = ctrValorCadastro_(t.tipo, va.completar[coluna]);
      if (!pv) continue;
      props[t.real] = pv; n++;
    }
    if (!n) return;
    if (linha) notion_("PATCH", "/pages/" + linha.id, { properties: props });
    else {
      props[titulo] = ctrValorCadastro_("title", ctrTxt_(va.titulo).trim());
      notion_("POST", "/pages", { parent: { database_id: db }, properties: props });
    }
    ctrLog_(rot + " " + pid + " vendedor: cadastro completado com " + n + " campo(s)" + (linha ? "" : " (linha nova)"));
  } catch (e) { ctrErro_(rot + " " + pid + " vendedor automatico", e); }
}

/* ---- Docs ---- */
function ctrApagarParagrafo_(p) {
  try { p.removeFromParent(); } catch (e) { p.setText(""); } /* último parágrafo do corpo não sai */
}
function aplicarBlocos_(body, blocos) {
  var pars = body.getParagraphs();
  for (var i = 0; i < pars.length; i++) {
    var m = /^\{\{#([A-Z0-9_]+)\}\}$/.exec(String(pars[i].getText()).trim());
    if (!m) continue;
    var fim = -1, alvo = "{{/" + m[1] + "}}";
    for (var j = i + 1; j < pars.length; j++) {
      if (String(pars[j].getText()).trim() === alvo) { fim = j; break; }
    }
    if (fim < 0) { ctrLog_("contrato: bloco sem fechamento (" + m[1] + ")"); continue; }
    var manter = !!blocos && blocos[m[1]] === true; /* chave desconhecida conta como falsa */
    for (var k = i; k <= fim; k++) if (k === i || k === fim || !manter) ctrApagarParagrafo_(pars[k]);
    if (!manter) i = fim; /* o miolo já saiu; um bloco aninhado dentro dele não conta */
  }
}
/* chaves duplas no valor digitado não podem virar marcador falso nem injetar outra chave.
   O substituto do replaceText do Docs entra LITERAL (provado no contrato da casa 13, 07/10/2026:
   o escape "\\$" saiu impresso como "R\\$ 305.000,00") — então nada de escapar $ ou barra. */
function ctrValorSeguro_(v) {
  return ctrTxt_(v).replace(/\{\{|\}\}/g, "");
}
/* Pré-contrato (entrega 9): o que o app preencheu sai grifado em amarelo; o que saiu em branco
   ("____"), em vermelho claro. No contrato final o fundo do valor é apagado (null) — o modelo antigo
   tinha os marcadores realçados em amarelo e o valor herdaria esse realce. */
var CTR_GRIFO = "#FFF59D", CTR_GRIFO_BRANCO = "#FFCDD2";
function ctrGrifar_(txt, ini, valor, grifar) {
  if (!valor.length || ini < 0) return;
  txt.setBackgroundColor(ini, ini + valor.length - 1, grifar ? CTR_GRIFO : null);
  if (!grifar) return;
  var branco = ContratoVenda.EM_BRANCO || "____";
  for (var k = valor.indexOf(branco); k >= 0; k = valor.indexOf(branco, k + branco.length))
    txt.setBackgroundColor(ini + k, ini + k + branco.length - 1, CTR_GRIFO_BRANCO);
}
/* Cada marcador é localizado com findText e trocado no lugar (insere o valor, apaga o marcador):
   o valor entra LITERAL (nada de escapar $ ou barra) e dá para grifar exatamente o trecho inserido.
   Vários marcadores no mesmo parágrafo e cabeçalho/rodapé (sec = corpo, cabeçalho ou rodapé) funcionam igual. */
function aplicarMarcadores_(sec, marcadores, grifar) {
  var paragrafos = ContratoVenda.MARCADORES_PARAGRAFOS || [];
  for (var chave in marcadores) {
    var v = ctrTxt_(marcadores[chave]);
    if (paragrafos.indexOf(chave) >= 0) v = v.replace(/\n/g, " "); /* fora de parágrafo próprio: uma linha só */
    v = ctrValorSeguro_(v); /* sem chaves: o valor nunca recria o marcador, e o laço termina */
    var padrao = "\\{\\{" + chave + "\\}\\}", r, voltas = 0;
    while ((r = sec.findText(padrao)) && voltas++ < 2000) {
      var t = r.getElement().asText(), ini = r.getStartOffset(), fim = r.getEndOffsetInclusive();
      if (v.length) {
        t.insertText(ini, v);                          /* insere antes e apaga depois: o elemento nunca fica vazio */
        t.deleteText(ini + v.length, fim + v.length);
        ctrGrifar_(t, ini, v, !!grifar);
      } else {
        t.deleteText(ini, fim);
      }
    }
  }
}
/* Marcador vazio com rótulo (ContratoVenda.TRECHOS_SE_VAZIO): sai o rótulo junto com o marcador
   ("Conta 1234-5 – PIX: {{PIX}} - Titularidade" -> "Conta 1234-5 - Titularidade"), nunca um "PIX:" em branco. */
function ctrTirarTrechosVazios_(sec, marcadores) {
  var trechos = ContratoVenda.TRECHOS_SE_VAZIO || {};
  /* 23/11/2026 (dono): conta só com a chave Pix — sai "Banco: – Agência: – (Operação: –) Conta – " de uma vez */
  if (ContratoVenda.TRECHO_SO_PIX && ContratoVenda.contaSoPix && ("PIX" in marcadores) &&
      ContratoVenda.contaSoPix({ banco: marcadores.BANCO, agencia: marcadores.AGENCIA, conta: marcadores.CONTA, pix: marcadores.PIX })) {
    var rp, vp = 0;
    while ((rp = sec.findText(ContratoVenda.TRECHO_SO_PIX)) && vp++ < 50)
      rp.getElement().asText().deleteText(rp.getStartOffset(), rp.getEndOffsetInclusive());
  }
  /* 27/11/2026: o modelo diz "CPF nº {{CORRETOR_DOC}}" — corretor empresa (imobiliária) saía "CPF nº 61.423.023/0001-01" */
  if (ContratoVenda.TRECHO_CPF_CORRETOR && ContratoVenda.ehCnpj && ContratoVenda.ehCnpj(String(marcadores.CORRETOR_DOC || "").split(",")[0]) /* AMBOS: o corretor vem depois da vírgula */) {
    var rc, vc = 0;
    while ((rc = sec.findText(ContratoVenda.TRECHO_CPF_CORRETOR)) && vc++ < 50) {
      var tx = rc.getElement().asText(), ini = rc.getStartOffset();
      tx.deleteText(ini, ini + 2);   /* "CPF" */
      tx.insertText(ini, "CNPJ");
    }
  }
  for (var chave in trechos) {
    if (!(chave in marcadores) || ctrTxt_(marcadores[chave]).trim()) continue;
    var padrao = trechos[chave] + "\\{\\{" + chave + "\\}\\}", r, voltas = 0;
    while ((r = sec.findText(padrao)) && voltas++ < 50)
      r.getElement().asText().deleteText(r.getStartOffset(), r.getEndOffsetInclusive());
  }
}
/* Entrega 14: parágrafo que é só rótulo + marcador vazio (ContratoVenda.PARAGRAFOS_SE_VAZIO) sai inteiro e as
   alíneas seguintes sobem uma letra ("d) Corretor" -> "c) Corretor"). Troca só a letra (insere e apaga no lugar),
   para manter a formatação do modelo. */
function ctrParagrafosVazios_(body, marcadores) {
  if (!ContratoVenda.planoParagrafosVazios) return;
  var pars = body.getParagraphs(), textos = pars.map(function (p) { return String(p.getText()); });
  var plano = ContratoVenda.planoParagrafosVazios(textos, marcadores);
  plano.trocar.forEach(function (t) {
    var m = new RegExp(t.de).exec(textos[t.i]);
    if (!m) return;
    var pos = m[1].length, letra = t.texto.charAt(pos);
    if (!letra || letra === textos[t.i].charAt(pos)) return;
    var tx = pars[t.i].editAsText();
    tx.insertText(pos, letra);
    /* 19/11/2026 (dono): a letra nova herdava o negrito do vizinho ("c)" em negrito no item 5); fica com o da letra antiga */
    if (typeof tx.isBold === "function") tx.setBold(pos, pos, tx.isBold(pos + 1) === true);
    tx.deleteText(pos + 1, pos + 1);
  });
  plano.apagar.slice().sort(function (a, b) { return b - a; }).forEach(function (i) { ctrApagarParagrafo_(pars[i]); });
}
/* Marcador de várias linhas (ContratoVenda.MARCADORES_PARAGRAFOS) sozinho num parágrafo: vira um
   parágrafo por linha, cópias do parágrafo do modelo (mesma formatação), com o começo da linha em
   negrito quando ContratoVenda.negritoDaLinha pede (cabeçalho dos incisos do 6.1, "FIADOR n:").
   No pré-contrato cada linha gerada sai grifada. */
function ctrExpandirParagrafos_(body, marcadores, grifar) {
  var nomes = ContratoVenda.MARCADORES_PARAGRAFOS || [];
  var pars = body.getParagraphs();
  for (var i = 0; i < pars.length; i++) {
    var m = /^\{\{([A-Z0-9_]+)\}\}$/.exec(String(pars[i].getText()).trim());
    /* sem o valor (ex.: bloco de assinaturas que falhou ao montar) o marcador fica e a geração para no "marcador sobrando" */
    if (!m || nomes.indexOf(m[1]) < 0 || !(m[1] in marcadores)) continue;
    var re = "\\{\\{" + m[1] + "\\}\\}";
    var linhas = ctrTxt_(marcadores[m[1]]).split("\n");
    var p = pars[i], pai = p.getParent(), pos = pai.getChildIndex(p), molde = p.copy();
    ctrLinhaGerada_(p, re, ctrValorSeguro_(linhas[0]), grifar);
    for (var j = 1; j < linhas.length; j++)
      ctrLinhaGerada_(pai.insertParagraph(pos + j, molde.copy()), re, ctrValorSeguro_(linhas[j]), grifar);
  }
}
function ctrLinhaGerada_(p, re, linha, grifar) {
  var antes = String(p.getText()).search(new RegExp(re));
  p.replaceText(re, linha);
  ctrNegrito_(p, linha);
  if (linha.length && antes >= 0) ctrGrifar_(p.editAsText(), antes, linha, !!grifar);
}
function ctrNegrito_(p, linha) {
  var n = Math.min(ContratoVenda.negritoDaLinha(linha), ctrTxt_(p.getText()).length);
  if (n > 0) p.editAsText().setBold(0, n - 1, true);
}
/* Nomes (só nomes) dos marcadores que sobraram no texto; [] se está limpo. */
function ctrMarcadoresNoTexto_(t) {
  t = String(t);
  if (t.indexOf("{{") < 0 && t.indexOf("}}") < 0) return [];
  var nomes = [], re = /\{\{[#\/]?([A-Za-z0-9_]+)\}\}/g, m;
  while ((m = re.exec(t)) !== null) if (nomes.indexOf(m[1]) < 0) nomes.push(m[1]);
  return nomes.length ? nomes : ["{{ }}"];
}
/* Corpo, cabeçalho e rodapé (os dois últimos podem não existir). */
function ctrSecoes_(doc) {
  var s = [doc.getBody()];
  [doc.getHeader(), doc.getFooter()].forEach(function (x) { if (x) s.push(x); });
  return s;
}
function ctrMarcadoresSobrando_(doc) {
  var nomes = [];
  ctrSecoes_(doc).forEach(function (sec) {
    ctrMarcadoresNoTexto_(sec.getText()).forEach(function (n) { if (nomes.indexOf(n) < 0) nomes.push(n); });
  });
  return nomes;
}
function apagarCopia_(id) {
  try {
    Drive.Files.remove(id, { supportsAllDrives: true });
  } catch (e) {
    ctrErro_("contrato: copia nao apagada", e);
    try {
      DriveApp.getFileById(id).setTrashed(true);
      ctrLog_("contrato: copia foi para a lixeira");
    } catch (_) {}
  }
}

/* ---- carimbo dos dados ----
 * 8 hex do SHA-256 do que define o conteúdo e quem assina (compradores, vendedor e representante,
 * corretor, loteamento, imóvel, valores). Vai no nome do PDF ("… [#abcd1234].pdf"); o envio para
 * assinatura recalcula e recusa (CONTRATO_DESATUALIZADO) se os dados mudaram depois de gerar.
 * Fica fora o que muda sozinho (data de hoje, cidade da assinatura). */
function ctrCarimbo_(d, assinaturas) {
  var base = { modelo: d.modelo, comprador1: d.comprador1, comprador2: d.comprador2, vendedor: d.vendedor,
               nomeProprietario: d.nomeProprietario, corretor: d.corretor, corretorNaVenda: d.corretorNaVenda,
               loteamento: d.loteamento, imovel: d.imovel, negociacao: d.negociacao, comissao: d.comissao };
  if (d.condominio) base.condominio = d.condominio; /* fluxo, fiadores, unidade (só no condomínio: os carimbos antigos não mudam) */
  if (d.tipoCasa) base.tipoCasa = d.tipoCasa;       /* entrega 14: só com CASA PRONTA/EM CONSTRUÇÃO (os carimbos antigos não mudam) */
  if (assinaturas) base.assinaturas = assinaturas;  /* 01/11 (plano 23 B, correção 1): só com o modelo migrado */
  var b = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify(base), Utilities.Charset.UTF_8);
  var h = "";
  for (var i = 0; i < 4; i++) h += ("0" + (b[i] & 255).toString(16)).slice(-2);
  return h;
}
/* 01/11 (plano 23 B, correção 1): o que o bloco de assinaturas escreve e o carimbo de hoje não cobre — as testemunhas */
function ctrAssinCarimbo_(d, pageId) {
  var t = ClicksignVenda.testemunhasDaVenda(d, assConfig_(pageId)) || [];
  return { testemunhas: t.map(function (x) { return [ctrTxt_(x && x.nome), ctrTxt_(x && x.cpf)]; }) };
}
/* Carimbo do nome do PDF confere com os dados de agora: o do modelo antigo ou o do migrado (com as testemunhas). */
function ctrCarimboConfere_(h, d, pageId) {
  return !!h && (h === ctrCarimbo_(d) || h === ctrCarimbo_(d, ctrAssinCarimbo_(d, pageId)));
}
/* Modelo do Google Docs: { migrado (tem {{ASSINATURAS_...}}), texto }; ilegível = não migrado (a geração diz o resto). */
function ctrLerModelo_(id) {
  if (!id) return { migrado: false, texto: "" };
  try {
    var t = String(DocumentApp.openById(id).getBody().getText());
    return { migrado: /\{\{ASSINATURAS_[A-Z]+\}\}/.test(t), texto: t };
  } catch (e) { return { migrado: false, texto: "" }; }
}
/* CNPJ (14 dígitos) escrito no texto, com ou sem pontuação; vendedor sem CNPJ não é conferido. */
function ctrCnpjNoTexto_(doc, texto) {
  var dg = ctrTxt_(doc).replace(/\D/g, "");
  if (dg.length !== 14) return true;
  return new RegExp(dg.split("").join("[^0-9]{0,2}")).test(String(texto));
}
/* Carimbo do nome do PDF; "" quando não tem (PDF gerado antes do carimbo existir). */
function ctrCarimboDoNome_(nome) {
  var m = /\[#([0-9a-f]{8})\]\.pdf$/i.exec(String(nome || ""));
  return m ? m[1].toLowerCase() : "";
}

/* ---- ações ---- */
function ctrArquivoGerado_(pg) {
  var v = ctrPorChave_(pg.properties), pr = v[RegrasVenda.chave(ContratoVenda.COL.CONTRATO_GERADO)];
  if (!pr) throw new Error("COLUNA_FALTANDO: " + ContratoVenda.COL.CONTRATO_GERADO);
  var lista = ctrValor_(pr) || [];
  if (!lista.length) return null;
  var f = lista[lista.length - 1];
  return { nome: ctrTxt_(f.name), url: f.type === "external" ? ((f.external || {}).url || "") : ((f.file || {}).url || "") };
}
/* ---- pré-contrato (entrega 9) ----
 * Propriedade PRECONTRATO_<pageId> (JSON): { hash, nome, url, arquivoId, em, por, conferidoEm, conferidoPor }.
 * hash = o mesmo carimbo do nome do PDF (ctrCarimbo_). Fica só nas Propriedades do script — nunca no log. */
function ctrChavePre_(pageId) { return "PRECONTRATO_" + String(pageId || "").replace(/-/g, "").toLowerCase(); }
function ctrLerPre_(pageId) {
  var s = prop_(ctrChavePre_(pageId));
  if (!s) return null;
  try { var o = JSON.parse(s); return o && o.hash ? o : null; } catch (e) { return null; }
}
function ctrGravarPre_(pageId, o) {
  PropertiesService.getScriptProperties().setProperty(ctrChavePre_(pageId), JSON.stringify(o));
}

/* "Visualizar pré-contrato": quem está logado no portal (com acesso a Vendas) recebe o PDF pelo próprio
 * PORTAL-VENDA, que roda com a conta dona do Drive — a pasta provisória não precisa ser compartilhada
 * e o PDF (com CPF, endereço, valores) não fica com link público. */
var PRE_MAX_BYTES = 15 * 1024 * 1024;
function verPreContrato_(col, p) {
  ctrLerPaginaVenda_(p.pageId);   // mesma checagem de base das outras ações
  var pre = ctrLerPre_(p.pageId);
  if (!pre || !pre.arquivoId) return { ok: false, erro: "PRECONTRATO_FALTANDO" };
  var arq = DriveApp.getFileById(pre.arquivoId);
  if (arq.getSize && arq.getSize() > PRE_MAX_BYTES) return { ok: false, erro: "PRECONTRATO_GRANDE" };
  return { ok: true, nome: ctrTxt_(pre.nome), base64: Utilities.base64Encode(arq.getBlob().getBytes()) };
}

function contratoEstado_(col, p) {
  var info = {}, pgE = ctrLerPaginaVenda_(p.pageId, info), a = ctrArquivoGerado_(pgE), pre = ctrLerPre_(p.pageId);
  /* PRE: há pré-contrato ainda não conferido (mesmo que exista um contrato final antigo) */
  var etapa = pre && !pre.conferidoEm ? "PRE" : a ? "FINAL" : "NENHUM";
  var r = { ok: true, gerado: !!a, etapa: etapa, pre: null };
  /* entrega 10: lista de testemunhas (só id e nome) e a escolha desta venda */
  var dTest = null;   /* dados do contrato, quando já lidos: o tipo do vendedor decide o par padrão das testemunhas */
  if (a) { r.nome = a.nome; r.url = a.url; }
  /* 03/11: fluxo ou condições especiais gravados depois do contrato final — a tela trava o Enviar (AssinaturaVenda.gs) */
  if (a && typeof assContratoDesatualizado_ === "function") {
    try { r.envioDesatualizado = assContratoDesatualizado_(p.pageId); } catch (e) { ctrErro_("contratoEstado desatualizado", e); }
  }
  /* entrega 12: lista de contas (só id e título), a escolha desta venda e a da obra */
  if (info.base === "CONDOMINIO") {
    r.conta = { fixa: ctrContaFixaCondominio_() };
    try { var cf = cfdEstado_(pgE); if (cf) r.confissao = cf; } catch (e) { ctrErro_("contratoEstado confissao", e); }
    try { r.condicoes = condEspEstado_(p.pageId, pgE); } catch (e) { ctrErro_("contratoEstado condicoes", e); }
    try { r.fluxo = fluxoEstado_(p.pageId, pgE); } catch (e) { ctrErro_("contratoEstado fluxo", e); }
    /* 18/11/2026 (troca de fiadores): "Já assinado" (Propriedade ASS_HIST_) e o envelope de termos — sem chamar a Clicksign */
    try { var tf = trocaEstadoTela_(pgE, p.pageId, info.base); if (tf) r.troca = tf; } catch (e) { ctrErro_("contratoEstado troca", e); }
    /* 31/10/2026 (dono): o quadro "Link para completar" só aparece quando falta algo obrigatório que o cliente/corretor
       completa — as mesmas faltas do gerador (ctrDadosAtuais_), só dos compradores, cônjuges e fiadores. Com o
       contrato final gerado não falta nada (não relê os cadastros). */
    if (etapa !== "FINAL") {
      try {
        var xf = ctrDadosAtuais_(col, p, String(p.pageId).slice(0, 8), "contratoEstado faltas");
        var todasFaltas = (xf.resp && xf.resp.faltas) || [];
        r.faltasCliente = todasFaltas.filter(function (t) { return /^(Comprador|Fiador|C[ôo]njuge)/i.test(String(t)); });
        /* 01/11/2026 (H5): com os dados fechando, o par padrão das testemunhas segue o tipo do vendedor (SPE ou PF) */
        if (xf.d) dTest = xf.d;
        /* 01/11/2026 (teste e2e): bloco Fiadores / cônjuge do comprador para corrigir na hora (Conferencia.gs fiaEstado_) */
        try { var fb = fiaEstado_(pgE, todasFaltas); if (fb) r.fiadores = fb; } catch (e2) { ctrErro_("contratoEstado fiadores", e2); }
      } catch (e) { ctrErro_("contratoEstado faltas", e); }
    } else {
      r.faltasCliente = [];
      /* 01/11/2026 (revisão final, I1): e-mail de fiador/cônjuge que o envio barraria — o bloco abre também no FINAL */
      try { var fbF = fiaEstadoFinal_(col, p, pgE); if (fbF) r.fiadores = fbF; } catch (e3) { ctrErro_("contratoEstado fiadores final", e3); }
    }
  }
  else {
    try { r.conta = contaRecebEstado_(p.pageId); } catch (e) { ctrErro_("contratoEstado conta", e); }
    /* 05/11/2026 (dono): casa de rua — bloco "Pagamento da comissão" (paga por COMPRADOR + dados do corretor), sempre */
    try { var cc = ctrComissaoCorretorEstado_(pgE); if (cc) r.comissaoCorretor = cc; } catch (e) { ctrErro_("contratoEstado comissao", e); }
    try { r.intermediador = ctrIntermediadorEstado_(p.pageId, pgE); } catch (e) { ctrErro_("contratoEstado intermediador", e); }
    /* 23/11/2026 (Gustavo): casa de rua — o Gerar pré-contrato pergunta CASA PRONTA × CASA EM CONSTRUÇÃO (o tipo escolhe o
       modelo); vai o tipo gravado hoje para a pergunta mostrar qual está valendo */
    r.casaDeRua = true;
    try { r.tipoCasa = ctrTxt_(ctrCampo_(ctrPorChave_(pgE.properties), RegrasVenda.COL.TIPO_CASA)); } catch (e) { r.tipoCasa = ""; ctrErro_("contratoEstado tipo", e); }
  }
  /* entrega 10 + rodada 1 (H5): lista de testemunhas (só id e nome), a escolha desta venda e o par padrão pelo tipo do vendedor
     (casa de rua e contrato final também: lê os cadastros só aqui, e só quando há lista para mostrar) */
  if (typeof assConfig_ === "function") {
    try {
      var cfgT = assConfig_(p.pageId), tel = ClicksignVenda.testemunhasParaTela(cfgT);
      if (tel.opcoes.length >= 2) {
        if (!dTest) dTest = ctrDadosDoVendedor_(col, p);
        if (dTest) tel = ClicksignVenda.testemunhasParaTela(cfgT, dTest);
        r.testemunhas = tel;
      }
    } catch (e) { ctrErro_("contratoEstado testemunhas", e); }
  }
  /* 30/10: histórico do contrato (quem fez o quê) — LogContrato.gs */
  try { var hist = logContratoLer_(pgE); if (hist) r.historico = hist.slice(0, 300); } catch (e) { ctrErro_("contratoEstado historico", e); }
  if (pre) {
    r.pre = { nome: ctrTxt_(pre.nome), url: ctrTxt_(pre.url), em: ctrTxt_(pre.em), conferido: !!pre.conferidoEm };
    if (etapa === "PRE") {
      var sit = ctrPreSituacao_(col, p, pre);
      r.pre.desatualizado = sit.velho;
      if (sit.pendentes.length) r.pre.pendentes = sit.pendentes;   /* 03/12: o que falta só para o contrato final */
    }
  }
  return r;
}
/* Os dados do contrato só para saber o tipo do vendedor (testemunhas da tela); null se os cadastros não fecham. */
function ctrDadosDoVendedor_(col, p) {
  try {
    if (!prop_("DB_VENDEDORES") || !prop_("DB_LOTEAMENTOS") || !prop_("DB_CORRETORES") || !prop_("DB_DOCUMENTOS")) return null;
    var f = ctrFontes_(col, p.pageId);
    if (f.obraAmbigua || f.duplicados || f.condominioErro || f.obraNaoEncontrada) return null;
    return ContratoVenda.montarDadosContrato(f.fontes);
  } catch (e) { return null; }
}
/* true quando os dados de agora não dão o mesmo carimbo do pré-contrato (ou nem fecham mais). */
function ctrPreDesatualizado_(col, p, pre) { return ctrPreSituacao_(col, p, pre).velho; }
/* { velho, pendentes } — pendentes: faltas que o pré-contrato deixou em branco e o contrato final cobra (03/12/2026) */
function ctrPreSituacao_(col, p, pre) {
  try {
    var x = ctrDadosAtuais_(col, p, String(p.pageId).slice(0, 8), "contratoEstado", { pre: true });
    return x.resp ? { velho: true, pendentes: [] } : { velho: !ctrCarimboConfere_(pre.hash, x.d, p.pageId), pendentes: x.pendentes || [] };
  } catch (e) {
    ctrErro_("contratoEstado " + String(p.pageId).slice(0, 8) + " carimbo", e);
    return { velho: true, pendentes: [] };
  }
}

/* Lê as fontes e monta os dados: { f, d } ou { resp } (a resposta de erro pronta). */
/* opts.gravarVendedor (só o pré-contrato): grava no cadastro o que o vendedor automático completou (ctrGravarVendedorAuto_) */
/* opts.pre (03/12/2026, Gustavo): casa de rua — corretor e conta incompletos não seguram o pré-contrato; voltam em `pendentes` */
function ctrDadosAtuais_(col, p, pid, rot, opts) {
  if (!prop_("DB_VENDEDORES") || !prop_("DB_LOTEAMENTOS") || !prop_("DB_CORRETORES") || !prop_("DB_DOCUMENTOS")) return { resp: { ok: false, erro: "CADASTRO_NAO_CONFIGURADO" } };
  var f = ctrFontes_(col, p.pageId, opts);
  if (f.obraAmbigua) {
    ctrLog_(rot + " " + pid + " obra ambigua");
    return { resp: { ok: false, erro: "FALTAM_DADOS", faltas: ["Vendedor: obra ambígua em DOCUMENTOS (endereço repetido)"] } };
  }
  if (f.duplicados) {
    ctrLog_(rot + " " + pid + " cadastro duplicado " + f.duplicados.length);
    return { resp: { ok: false, erro: "FALTAM_DADOS", faltas: f.duplicados } };
  }
  if (f.condominioErro) {
    ctrLog_(rot + " " + pid + " condominio ilegivel");
    return { resp: { ok: false, erro: "FALTAM_DADOS", faltas: [f.condominioErro] } };
  }
  if (f.obraNaoEncontrada) {
    ctrLog_(rot + " " + pid + " obra nao encontrada");
    return { resp: { ok: false, erro: "FALTAM_DADOS", faltas: ["Vendedor: obra da casa não encontrada em DOCUMENTOS (endereço)"] } };
  }
  if (opts && opts.gravarVendedor) ctrGravarVendedorAuto_(f.vendedorAuto, pid, rot);
  var d = ContratoVenda.montarDadosContrato(f.fontes);
  d.hoje = (typeof HOJE_VENDA_TESTE_ === "string" ? HOJE_VENDA_TESTE_ : Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd"));   /* 07/11 (dono): contrato não sai com vencimento no passado */
  var faltas = ContratoVenda.faltasContrato(d);
  if (f.contaErro) faltas.push(f.contaErro);
  if (f.corretorDuplicado) faltas = faltas.filter(function (x) { return !/^Corretor: /.test(x); }).concat(["Corretor: cadastro duplicado em CORRETORES – CONTRATO"]);
  /* 28/10: termos de confissão ligados = os fiadores (nome e CPF) entram nas faltas do contrato do condomínio */
  if (d.condominio && cfdLigado_()) faltas = faltas.concat(ConfissaoVenda.faltas(d));
  /* 01/11: nome com número e e-mail repetido (comprador, cônjuge, fiador) aparecem já aqui, não só no envio da assinatura */
  var cfgNomes = assConfig_(p.pageId);
  cfgNomes.comFiadores = ConfissaoVenda.fiadoresAssinam(d, cfdLigado_());   /* a mesma regra do envio */
  faltas = faltas.concat(ClicksignVenda.faltasDeNomeEEmail(d, cfgNomes));
  if (opts && opts.pre && faltas.length) {
    var sep = ContratoVenda.separarFaltasDoPre(faltas, d);
    if (!sep.travam.length) {
      ctrLog_(rot + " " + pid + " pendentes para o final " + sep.pendentes.length);
      return { f: f, d: d, pendentes: sep.pendentes };
    }
  }
  if (faltas.length) {
    ctrLog_(rot + " " + pid + " faltas " + faltas.length);
    /* entrega 12: o formulário da tela (só nomes de campo) */
    var campos = ContratoVenda.camposAbertos(faltas, { modelo: d.modelo, chaveLoteamento: f.alvos ? f.alvos.chaveLoteamento : "" });
    return { resp: { ok: false, erro: "FALTAM_DADOS", faltas: faltas, campos: campos }, d: d };   /* d: o tipo do vendedor serve às testemunhas da tela */
  }
  return { f: f, d: d };
}

/* Tudo o que vem antes de mexer no Drive: dados, faltas, Drive API, modelo, pasta, marcadores. */
function ctrPreparar_(col, p, pid, rot, opts) {
  var x = ctrDadosAtuais_(col, p, pid, rot, opts);
  if (x.resp) return x;
  var f = x.f, d = x.d;
  if (typeof Drive === "undefined" || !Drive || !Drive.Files || !Drive.Files.remove) {
    ctrLog_(rot + " " + pid + " Drive API desligada");
    return { resp: { ok: false, erro: "DRIVE_API_DESLIGADA" } }; /* sem ela a cópia com dado pessoal ficaria na lixeira */
  }
  var modeloId = prop_(d.modelo === "CONDOMINIO" ? "MODELO_CONDOMINIO_ID" : d.modelo === "PRONTO" ? "MODELO_PRONTO_ID" : "MODELO_CONSTRUCAO_ID"), pastaId = prop_("PASTA_PROVISORIA_ID");
  if (!modeloId || !pastaId) return { resp: { ok: false, erro: "MODELO_NAO_CONFIGURADO" } };
  var modelo, pasta, marcadores, blocos;
  try { modelo = DriveApp.getFileById(modeloId); pasta = DriveApp.getFolderById(pastaId); }
  catch (e) { ctrErro_(rot + " " + pid + " modelo inacessivel", e); return { resp: { ok: false, erro: "MODELO_NAO_CONFIGURADO" } }; }
  try {
    marcadores = ContratoVenda.marcadores(d); blocos = ContratoVenda.blocos(d);
    if (x.pendentes && x.pendentes.length) ContratoVenda.brancosDoPre(marcadores, d, f.contaErro);   /* só no pré-contrato */
  }
  catch (e) { ctrErro_(rot + " " + pid + " montagem falhou", e); return { resp: { ok: false, erro: "CONTRATO_FALHOU" } }; }
  /* 01/11 (plano 23 B): blocos de assinatura com uma linha por pessoa — só aparecem no modelo migrado (cópia feita por
     migrarModelosAssinaturasAplicar); o modelo antigo não tem os marcadores e sai como sempre. Erro aqui não derruba o
     modelo antigo; no migrado o marcador sobra e a geração para (MODELO_COM_MARCADOR_SOBRANDO). */
  try { marcadores.ASSINATURAS_QUADRO = marcadores.ASSINATURAS_FINAL = ClicksignVenda.blocoAssinaturas(d, assConfig_(p.pageId), "CONTRATO"); }
  catch (e) { ctrErro_(rot + " " + pid + " bloco de assinaturas", e); }
  /* correção 1: modelo migrado (o do contrato ou um dos termos desta venda) — as testemunhas entram no carimbo, porque
     saem escritas no PDF; e o CNPJ do vendedor do cadastro tem de estar no texto do modelo do condomínio */
  var info = ctrLerModelo_(modeloId), migrado = info.migrado;
  if (info.migrado && d.condominio && !ctrCnpjNoTexto_(d.vendedor && d.vendedor.cpfCnpj, info.texto)) {
    ctrLog_(rot + " " + pid + " CNPJ do vendedor fora do modelo");
    return { resp: { ok: false, erro: "MODELO_CNPJ_VENDEDOR_DIFERENTE" } };
  }
  if (!migrado && d.condominio && cfdLigado_())
    migrado = ConfissaoVenda.quais(d).some(function (t) { return ctrLerModelo_(prop_(ConfissaoVenda.MODELO[t])).migrado; });
  var hash = ctrCarimbo_(d, migrado ? ctrAssinCarimbo_(d, p.pageId) : null);
  var endereco = String(f.endereco).replace(/[\\\/:*?"<>|]/g, "-");
  var resto = endereco + (f.casa ? " - CASA " + f.casa : "") + " - " + hoje_("dd-MM-yyyy") + " [#" + hash + "].pdf";
  /* 01/11 (plano 23 A): a cópia do Docs leva o nome final — o título do PDF vem dela */
  var titulo = ClicksignVenda.tituloDocumento("CONTRATO - ", f.endereco, f.casa, d.comprador1 && d.comprador1.nome);
  return { f: f, d: d, modelo: modelo, pasta: pasta, marcadores: marcadores, blocos: blocos, hash: hash, resto: resto, titulo: titulo, pendentes: x.pendentes || [] };
}

/* Copia o modelo, preenche (grifar = pré-contrato), confere e exporta o PDF: { pdf } ou { resp }.
   A cópia com dado pessoal é apagada sempre (finally). 01/11/2026 (plano 23 A, dono: "pq veio com nome de provisorio"):
   a cópia se chama prep.titulo (ClicksignVenda.tituloDocumento) — o PDF exportado herda esse nome como título. */
/* tira o fundo (grifo) de todo texto da seção; nunca derruba a geração */
function ctrSemGrifo_(sec) {
  try {
    if (!sec || typeof sec.findElement !== "function") return;
    var r = null;
    while ((r = sec.findElement(DocumentApp.ElementType.TEXT, r))) {
      var t = r.getElement().asText(), n = t.getText().length;
      if (n) t.setBackgroundColor(0, n - 1, null);
    }
  } catch (e) { ctrLog_("contrato: não consegui tirar o grifo do modelo (" + String(e && e.message || e).slice(0, 80) + ")"); }
}
function ctrGerarPdf_(prep, pid, rot, grifar) {
  var copia = null;
  try {
    copia = prep.modelo.makeCopy(ctrTxt_(prep.titulo).trim() || ("documento " + pid), prep.pasta);
    var doc = DocumentApp.openById(copia.getId());
    /* 19/11/2026 (dono): o modelo traz amarelo no texto fixo ("nº", "m²"); tira tudo ANTES de preencher, e o
       pré-contrato grifa só o que o app preencheu (o final continua sem grifo nenhum) */
    ctrSecoes_(doc).forEach(ctrSemGrifo_);
    /* 30/10: venda direta (desconto "isentar a comissão" no Alterar fluxo) só sai com o modelo que já tem o bloco
       {{#SEM_COMISSAO}} — sem ele o contrato sairia com o item 5 do corretor e a comissão na conta */
    if (prep.blocos && prep.blocos.SEM_COMISSAO && doc.getBody().getText().indexOf("{{#SEM_COMISSAO}}") < 0) {
      ctrLog_(rot + " " + pid + " venda sem comissão e o modelo não tem o bloco SEM_COMISSAO");
      doc.saveAndClose();
      return { resp: { ok: false, erro: "MODELO_SEM_BLOCO_SEM_COMISSAO" } };
    }
    aplicarBlocos_(doc.getBody(), prep.blocos);
    ctrParagrafosVazios_(doc.getBody(), prep.marcadores);
    ctrExpandirParagrafos_(doc.getBody(), prep.marcadores, grifar);
    ctrSecoes_(doc).forEach(function (sec) {
      ctrTirarTrechosVazios_(sec, prep.marcadores);
      aplicarMarcadores_(sec, prep.marcadores, grifar);
      /* 05/11/2026 (dono, "no contrato final ainda ficaram algumas marcações"): o modelo traz o amarelo também no
         texto fixo em volta do marcador ("nº {{ALVARA_NUMERO}}", "{{AREA}} m²", "Cartório") — o final sai sem grifo nenhum */
      if (!grifar) ctrSemGrifo_(sec);
    });
    var sobrando = ctrMarcadoresSobrando_(doc);
    if (sobrando.length) {
      ctrLog_(rot + " " + pid + " marcador sobrando: " + sobrando.join(", "));
      doc.saveAndClose();
      return { resp: { ok: false, erro: "MODELO_COM_MARCADOR_SOBRANDO", marcadores: sobrando } };
    }
    doc.saveAndClose();
    return { pdf: DriveApp.getFileById(copia.getId()).getAs("application/pdf") };
  } catch (e) {
    ctrErro_(rot + " " + pid + " falhou", e);
    return { resp: { ok: false, erro: "CONTRATO_FALHOU" } };
  } finally {
    if (copia) apagarCopia_(copia.getId());
  }
}

/* Pré-contrato: o mesmo documento, com o que o app preencheu grifado. PDF na pasta provisória
   (PASTA_PROVISORIA_ID), NÃO em CONTRATO GERADO. O pré-contrato anterior desta página é apagado. */
function gerarPreContrato_(col, sess, p) {
  var t0 = Date.now(), pid = String(p.pageId).slice(0, 8), rot = "gerarPreContrato";
  var prep = ctrPreparar_(col, p, pid, rot, { gravarVendedor: true, pre: true });
  if (prep.resp) return prep.resp;
  prep.titulo = ClicksignVenda.tituloDocumento("PRÉ-CONTRATO - ", prep.f.endereco, prep.f.casa, prep.d.comprador1 && prep.d.comprador1.nome);
  var g = ctrGerarPdf_(prep, pid, rot, true);
  if (g.resp) return g.resp;
  var nome = "PRÉ-CONTRATO - " + prep.resto, arq;
  try { arq = prep.pasta.createFile(g.pdf.setName(nome)); }
  catch (e) { ctrErro_(rot + " " + pid + " pdf na pasta", e); return { ok: false, erro: "CONTRATO_FALHOU" }; }
  var antigo = ctrLerPre_(p.pageId), url = ctrTxt_(arq.getUrl());
  ctrGravarPre_(p.pageId, { hash: prep.hash, nome: nome, url: url, arquivoId: arq.getId(), em: new Date().toISOString(),
                            por: ctrTxt_(sess && sess.u) });
  if (antigo && antigo.arquivoId && antigo.arquivoId !== arq.getId()) apagarCopia_(antigo.arquivoId);
  var avisos = ContratoVenda.avisosContrato(prep.d);
  /* 28/10: conferência dos documentos — só avisa (não trava) */
  if (prep.d.condominio) { var av = confAviso_(p.pageId, ctrCarimbo_(prep.d)); if (av) avisos.push(av); }   /* a conferência guarda o carimbo dos dados */
  /* 29/10: condições especiais desta venda — quem aprova vê antes de gerar o final */
  if (prep.d.condominio && prep.d.imovel && ctrTxt_(prep.d.imovel.condicoesEspeciais).trim())
    avisos.push("Condições especiais: este contrato tem texto próprio no item 16 do quadro-resumo — confira antes de aprovar");
  ctrLog_(rot + " " + pid + " ok " + (Date.now() - t0) + "ms" + (avisos.length ? "; em branco " + avisos.length : ""));
  var rp = { ok: true, nome: nome, url: url };
  if (avisos.length) rp.avisos = avisos;
  if (prep.pendentes.length) rp.pendentes = prep.pendentes;
  return rp;
}

/* "Conferi, está tudo certo — gerar contrato": só gera o contrato FINAL (sem grifos, em CONTRATO
   GERADO) se há pré-contrato e os dados de agora dão o MESMO carimbo dele. A ação antiga
   "gerarContrato" cai aqui também: não existe mais gerar o final direto. */
function aprovarPreContrato_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8);
  try { return aprovarPreContratoMiolo_(col, sess, p, pid); }
  catch (e) {
    /* 01/11: nenhuma exceção vira ERRO_INTERNO aqui. Console: só o id abreviado da página e a mensagem (sem dado pessoal) */
    var m = String((e && e.message) || e);
    console.error("PORTAL-VENDA aprovarPreContrato falhou: " + pid + " " + m.slice(0, 120));
    if (/^NOTION_OCUPADO/.test(m)) return { ok: false, erro: "NOTION_OCUPADO" };
    if (ERROS_CONHECIDOS.test(m)) throw e;
    return { ok: false, erro: "PRECONTRATO_REFAZER" };
  }
}
function aprovarPreContratoMiolo_(col, sess, p, pid) {
  var t0 = Date.now(), rot = "aprovarPreContrato";
  /* primeiro os dados (coluna, base, faltas valem como no pré-contrato), depois o pré-contrato */
  var prep = ctrPreparar_(col, p, pid, rot);
  if (prep.resp) return prep.resp;
  /* 01/11: envelope já com os signatários (ou prestes a ir): trocar o contrato e os termos agora desencontraria o que se assina */
  if (cfdEnvelopeComSignatarios_(prep.f.pg, p.pageId)) {
    ctrLog_(rot + " " + pid + " envelope com signatarios");
    return { ok: false, erro: "CONTRATO_EM_ASSINATURA" };
  }
  var pre = ctrLerPre_(p.pageId);
  if (!pre) { ctrLog_(rot + " " + pid + " sem pre-contrato"); return { ok: false, erro: "PRECONTRATO_FALTANDO" }; }
  if (prep.hash !== pre.hash) {
    ctrLog_(rot + " " + pid + " dados mudaram depois do pre-contrato");
    return { ok: false, erro: "PRECONTRATO_DESATUALIZADO" };
  }
  /* 28/10: os termos de confissão saem ANTES do contrato e com o mesmo carimbo (se falharem, nada do final muda) */
  var termos = [];
  if (prep.d.condominio && cfdLigado_()) {
    var tc = cfdGerarTermos_(prep, p, pid, rot);
    if (tc.resp) return tc.resp;
    termos = tc.nomes;
  }
  var g = ctrGerarPdf_(prep, pid, rot, false);
  if (g.resp) return g.resp;
  var nomePdf = "CONTRATO - " + prep.resto;
  try {
    anexarArquivo_(p.pageId, prep.f.colGerado, { nome: nomePdf, mime: "application/pdf", base64: Utilities.base64Encode(g.pdf.getBytes()) }, true);
  } catch (e) {
    ctrErro_(rot + " " + pid + " falhou", e);
    return { ok: false, erro: "CONTRATO_FALHOU" };
  }
  /* 19/11/2026: REGRAS-TRAVADAS (11/11) — gerar o contrato NÃO mexe em RESERVADA/DATA DA RESERVA/CONTRATO - GERADO EM
     (a régua do contrato de 48 h foi removida do mapa da casa de rua; RESERVADA só pela marcação no portal, 24 h) */
  pre.conferidoEm = new Date().toISOString();
  pre.conferidoPor = ctrTxt_(sess && sess.u);
  try { ctrGravarPre_(p.pageId, pre); } catch (e) { ctrErro_(rot + " " + pid + " registro da conferencia", e); }

  var url = "";
  try { var a = ctrArquivoGerado_(ctrLerPaginaVenda_(p.pageId)); if (a) url = a.url; } catch (e) { ctrErro_(rot + " " + pid + " url", e); }
  var avisos = ContratoVenda.avisosContrato(prep.d);
  ctrLog_(rot + " " + pid + " ok " + (Date.now() - t0) + "ms" + (avisos.length ? "; em branco " + avisos.length : ""));
  var r = avisos.length ? { ok: true, nome: nomePdf, url: url, avisos: avisos } : { ok: true, nome: nomePdf, url: url };
  if (termos.length) r.termos = termos;
  return r;
}

/* ---- entrega 12: conta de recebimento por venda ----
 * Propriedade CONTA_RECEB_<pageId> (JSON): { contaId } (linha da CONTAS BANCÁRIAS) ou
 * { banco, agencia, conta, pix } (digitada; fica só aqui, não vai para o Notion). Sem a Propriedade,
 * vale a conta da obra (ctrContaDaObra_) e, sem ela, a do cadastro do vendedor. Nunca no log. */
var CTR_CONTA_RECEB = "CONTA_RECEB_";
function ctrIdLimpo_(id) { return String(id || "").replace(/-/g, "").toLowerCase(); }
function ctrChaveContaReceb_(pageId) { return CTR_CONTA_RECEB + ctrIdLimpo_(pageId); }
/* { contaId } | { digitada: {banco, agencia, conta, pix} } | null */
function ctrLerContaReceb_(pageId) {
  var s = prop_(ctrChaveContaReceb_(pageId));
  if (!s) return null;
  var o;
  try { o = JSON.parse(s); } catch (e) { return null; }
  if (!o || typeof o !== "object") return null;
  if (o.contaId && CTR_REGEX_ID_COND.test(String(o.contaId))) return { contaId: String(o.contaId) };
  if (o.banco || o.conta || o.pix) {   /* 23/11/2026: conta só com a chave Pix */
    var dig ={ banco: ctrTxt_(o.banco), agencia: ctrTxt_(o.agencia), conta: ctrTxt_(o.conta), pix: ctrTxt_(o.pix) };
    if (ctrTxt_(o.operacao)) dig.operacao = ctrTxt_(o.operacao);   // entrega 14: só quando foi digitada
    return { digitada: dig };
  }
  return null;
}
/* Contas da CONTAS BANCÁRIAS para a lista da tela: [{ id, nome[, falta] }] — só o título e, na conta que não serve ao
   contrato, os NOMES dos campos que faltam (03/12/2026: 58 das 80 contas da produção estavam incompletas). */
function ctrListaContas_() {
  var db = prop_("DB_CONTAS_BANCARIAS"), lista = [];
  if (!db) return lista;
  var cursor = null, voltas = 0;
  do {
    var corpo = { page_size: 100 };
    if (cursor) corpo.start_cursor = cursor;
    var r = notion_("POST", "/databases/" + db + "/query", corpo);
    (r.results || []).forEach(function (l) {
      var nome = ctrTitulo_(l.properties || {}).trim();
      if (!nome || !l.id) return;
      var item = { id: ctrIdLimpo_(l.id), nome: nome }, falta = ContratoVenda.faltaNaConta(ctrDepositoDaLinha_(l.properties));
      if (falta.length) item.falta = falta;
      lista.push(item);
    });
    cursor = r.has_more ? r.next_cursor : null;
  } while (cursor && ++voltas < 10);
  lista.sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); });
  return lista;
}
/* Estado do campo "Conta de recebimento": { opcoes, escolhida: {id} | {banco, agencia, conta, pix} | null, padrao: id da obra | "" }.
   Só títulos de conta e dados bancários (vão no contrato) — nenhum CPF nem e-mail. */
function contaRecebEstado_(pageId) {
  var opcoes = [];
  try { opcoes = ctrListaContas_(); } catch (e) { ctrErro_("conta: lista ilegivel", e); }
  var padrao = "";
  try {
    var v = ctrPorChave_(ctrLerPaginaVenda_(pageId).properties || {});
    padrao = ctrIdLimpo_(ctrContaPadrao_(ctrLerObraAuto_(ctrCampo_(v, "OBRA-AUTO")).pg, v));
  } catch (e) { ctrErro_("conta: conta da obra", e); }
  var esc = ctrLerContaReceb_(pageId), escolhida = null;
  if (esc && esc.contaId) escolhida = { id: ctrIdLimpo_(esc.contaId) };
  else if (esc) escolhida = esc.digitada;
  return { opcoes: opcoes, escolhida: escolhida, padrao: padrao };
}
/* Confere a conta vinda da tela SEM gravar: { ok, valor (o JSON a gravar) | null (= voltar ao padrão) } ou { ok:false, erro, erros? }. */
function ctrConferirContaReceb_(c, opts) {
  if (c === null || c === undefined || (typeof c === "object" && !Array.isArray(c) && !Object.keys(c).length)) return { ok: true, valor: null };
  if (typeof c !== "object" || Array.isArray(c)) return { ok: false, erro: "CONTA_INVALIDA" };
  if ("id" in c) {
    var id = String(c.id || "").trim();
    if (!id) return { ok: true, valor: null };
    if (!CTR_REGEX_ID_COND.test(id)) return { ok: false, erro: "CONTA_INVALIDA" };
    var db = prop_("DB_CONTAS_BANCARIAS");
    if (!db) return { ok: false, erro: "CONTA_INVALIDA" };
    var pg;
    try { pg = notion_("GET", "/pages/" + id, null); } catch (e) { ctrErro_("conta: escolhida ilegivel", e); return { ok: false, erro: "CONTA_INVALIDA" }; }
    if (ctrIdLimpo_(pg.parent && pg.parent.database_id) !== ctrIdLimpo_(db)) return { ok: false, erro: "CONTA_INVALIDA" };
    /* 03/12/2026 (Juliana): conta sem banco/agência/número era "salva" e o contrato recusava depois, sem dizer que o problema
       era a conta escolhida. Agora recusa na hora e diz o que falta; a tela abre as caixas para digitar. */
    var falta = ContratoVenda.faltaNaConta(ctrDepositoDaLinha_(pg.properties));
    if (falta.length) return { ok: false, erro: "CONTA_SEM_DADOS", falta: falta };
    return { ok: true, valor: { contaId: ctrIdLimpo_(id) } };
  }
  var v = ContratoVenda.validarContaDigitada(c, opts);
  if (!v.ok) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: v.erros };
  return { ok: true, valor: v.conta };
}
function ctrGravarContaReceb_(pageId, valor) {
  var ps = PropertiesService.getScriptProperties(), k = ctrChaveContaReceb_(pageId);
  if (valor === null) ps.deleteProperty(k);
  else ps.setProperty(k, JSON.stringify(valor));
}
/* Ação "escolherContaRecebimento": p.conta = { id } | { banco, agencia, conta, pix } | {} (volta ao padrão). */
/* 27/10 (dono): a conta do condomínio é fixa — o texto do item 4.5 do próprio modelo (nada de dado
   bancário no repositório). Sem o modelo legível, uma frase genérica. */
function ctrContaFixaCondominio_() {
  var padrao = "a conta fixa do condomínio, escrita no item 4.5 do contrato";
  try {
    var id = prop_("MODELO_CONDOMINIO_ID");
    if (!id) return padrao;
    var ps = DocumentApp.openById(id).getBody().getParagraphs();
    for (var i = 0; i < ps.length; i++) {
      var s = ctrTxt_(ps[i].getText()).trim();
      if (/^4\.5\.?\s*Dados banc/i.test(s)) return s.replace(/^4\.5\.?\s*/, "");
    }
  } catch (e) { ctrErro_("conta fixa do condominio", e); }
  return padrao;
}

function escolherContaRecebimento_(col, sess, p) {
  var info = {};
  ctrLerPaginaVenda_(p.pageId, info);   // mesma checagem de base das outras ações
  if (info.base === "CONDOMINIO") return { ok: false, erro: "CONTA_FIXA_CONDOMINIO" };
  var c = ctrConferirContaReceb_(p.conta);
  if (!c.ok) return c;   /* { ok:false, erro[, erros | falta] } */
  ctrGravarContaReceb_(p.pageId, c.valor);
  ctrLog_("escolherContaRecebimento " + String(p.pageId).slice(0, 8) + (c.valor === null ? " padrao" : c.valor.contaId ? " lista" : " digitada"));
  var r = { ok: true, conta: contaRecebEstado_(p.pageId) };
  var pre = ctrLerPre_(p.pageId);
  if (pre && !pre.conferidoEm) r.desatualizado = ctrPreDesatualizado_(col, p, pre);
  return r;
}

/* ---- 27/11/2026 (Juliana): quem vai como corretor no contrato da casa de rua ----
 * "Quando o corretor é de imobiliária, eles gostam que coloquem a imobiliária como corretor, às vezes a imobiliária +
 * o corretor." Propriedade CORRETOR_MODO_<pageId> = "IMOBILIARIA" | "AMBOS"; sem ela (ou sem IMOBILIÁRIA na venda) vale
 * o CORRETOR, como sempre. O nome devolvido é o do cadastro em CORRETORES – CONTRATO: a IMOBILIÁRIA da venda é uma lista
 * curta ("EXEMPLO IMOVEIS") e o cadastro costuma ter a razão social ("EXEMPLO IMOVEIS LTDA") — vale o título igual, o APELIDO (27/11: coluna APELIDO) ou, sem eles, o
 * ÚNICO título que começa pelo nome da imobiliária. AMBOS: a imobiliária é a parte; o corretor (pessoa) vai junto no
 * texto. { modo, nome, pessoa, corretor, imobiliaria } */
var CTR_CORRETOR_MODO = "CORRETOR_MODO_";
function ctrIntermediador_(pageId, vPorChave) {
  var corretor = ctrTxt_(ctrCampo_(vPorChave || {}, "CORRETOR")).trim();
  var imob = ctrTxt_(ctrCampo_(vPorChave || {}, "IMOBILIÁRIA")).trim();
  var modo = String(prop_(CTR_CORRETOR_MODO + ctrIdLimpo_(pageId)) || "");
  if ((modo !== "IMOBILIARIA" && modo !== "AMBOS") || !imob || ctrEhMercado_(imob)) modo = "CORRETOR";
  var r = { modo: modo, nome: corretor, pessoa: "", corretor: corretor, imobiliaria: imob };
  if (modo === "CORRETOR") return r;
  r.nome = ctrNomeImobiliaria_(imob);
  if (modo === "AMBOS" && RegrasVenda.chave(corretor) !== RegrasVenda.chave(r.nome)) r.pessoa = corretor;
  return r;
}
/* 08/12/2026: a linha a que o nome da IMOBILIÁRIA da venda se resolve — título igual, depois APELIDO (se único), depois o
 * ÚNICO título que começa pelo nome. { id, titulo } ou null. É a MESMA regra do contrato e da comissão (ctrNomeImobiliaria_). */
function ctrAcharImobiliaria_(linhas, imob) {
  var k = RegrasVenda.chave(imob);
  if (!k) return null;
  var titulos = linhas.map(function (l) { return ctrTitulo_(l); }), i;
  for (i = 0; i < titulos.length; i++) if (RegrasVenda.chave(titulos[i]) === k) return { id: String(linhas[i].__id || ""), titulo: titulos[i] };
  /* 27/11/2026: o APELIDO ("IVAN IMÓVEIS") vale antes da regra "único título que começa pelo nome" */
  var ap = ctrAcharCorretor_(linhas, imob);
  if (ap && !ap.duplicado && ap.titulo) return { id: String(ap.id || ""), titulo: ap.titulo };
  var achadas = [];
  for (i = 0; i < titulos.length; i++) if (RegrasVenda.chave(titulos[i]).indexOf(k + " ") === 0) achadas.push({ id: String(linhas[i].__id || ""), titulo: titulos[i] });
  return achadas.length === 1 ? achadas[0] : null;
}
function ctrNomeImobiliaria_(imob) {
  var db = prop_("DB_CORRETORES");
  if (!db || !RegrasVenda.chave(imob)) return imob;
  try {
    var a = ctrAcharImobiliaria_(ctrLinhasBase_(db), imob);
    return a ? a.titulo : imob;
  } catch (e) { ctrErro_("contrato: imobiliaria pelo nome", e); return imob; }
}

/* 08/12/2026 (Gustavo): base de corretores — TIPO (CORRETOR/IMOBILIÁRIA), SITUAÇÃO (IMOBILIÁRIA/MERCADO) e
 * IMOBILIÁRIA ATUAL (relação com a própria base). Sem histórico de datas: a venda guarda a IMOBILIÁRIA que valeu nela
 * e NUNCA é deduzida da IMOBILIÁRIA ATUAL do corretor (que só sugere, para venda ainda sem imobiliária). */
function ctrEhMercado_(imob) { return RegrasVenda.chave(imob) === "MERCADO"; }
function ctrTipoLinha_(c) {
  var t = RegrasVenda.chave(ctrTxt_(ctrCampo_(c, "TIPO")));
  if (t === "IMOBILIARIA" || t === "CORRETOR") return t;
  var n = ctrTxt_(ctrCampo_(c, "CPF/CNPJ")).replace(/\D/g, "").length;
  return n === 14 ? "IMOBILIARIA" : n === 11 ? "CORRETOR" : "";
}
function ctrImobiliariasDaBase_(linhas) {
  return linhas.filter(function (l) { return ctrTipoLinha_(ctrPorChave_(l)) === "IMOBILIARIA"; })
    .map(function (l) { return { id: String(l.__id || ""), nome: ctrTitulo_(l) }; })
    .sort(function (a, b) { return a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0; });
}
/* ctrCampo_ devolve a relação como lista de ids (strings); aceita também itens {id} */
function ctrRelacaoId_(c, col) {
  var v = ctrCampo_(c, col);
  var lista = v && v.relation ? v.relation : Array.isArray(v) ? v : [];
  var p = lista.length ? lista[0] : "";
  return String((p && p.id) || (typeof p === "string" ? p : ""));
}

function ctrIntermediadorEstado_(pageId, pg) {
  var x = ctrIntermediador_(pageId, ctrPorChave_(pg.properties));
  var gravado = String(prop_(CTR_CORRETOR_MODO + ctrIdLimpo_(pageId)) || "");
  var r = { modo: x.modo, escolhido: gravado || "CORRETOR", corretor: x.corretor, imobiliaria: x.imobiliaria, nome: x.nome, pessoa: x.pessoa,
            mercado: ctrEhMercado_(x.imobiliaria), imobiliariaId: "", situacao: "", imobiliariaAtual: null, imobiliarias: [], sugerida: null, duplicado: false };
  if (!prop_("DB_CORRETORES")) return r;
  try {
    var linhas = ctrLinhasBase_(prop_("DB_CORRETORES"));
    r.imobiliarias = ctrImobiliariasDaBase_(linhas);
    /* 08/12/2026: a linha que a IMOBILIÁRIA da venda resolve (a mesma regra do contrato) — a tela marca a opção por este id */
    if (x.imobiliaria && !r.mercado) { var ai = ctrAcharImobiliaria_(linhas, x.imobiliaria); r.imobiliariaId = ai ? ai.id : ""; }
    var lc = ctrAcharCorretor_(linhas, x.corretor);
    if (lc && lc.duplicado) { r.duplicado = true; return r; }
    if (!lc) return r;
    r.situacao = RegrasVenda.chave(ctrTxt_(ctrCampo_(lc.c, "SITUAÇÃO")));
    var idAtual = ctrRelacaoId_(lc.c, "IMOBILIÁRIA ATUAL");
    var atual = r.imobiliarias.filter(function (i) { return i.id === idAtual; })[0] || null;
    r.imobiliariaAtual = atual;
    if (!x.imobiliaria) r.sugerida = r.situacao === "MERCADO" ? { id: "MERCADO", nome: "Mercado" } : atual;
  } catch (e) { ctrErro_("contrato: imobiliarias da base", e); }
  return r;
}
/* Ação "escolherCorretorContrato": p.modo = "CORRETOR" | "IMOBILIARIA" | "AMBOS". Só casa de rua. */
function escolherCorretorContrato_(col, sess, p) {
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base === "CONDOMINIO") return { ok: false, erro: "SO_CASA_DE_RUA" };
  var modo = String(p.modo || "");
  if (["CORRETOR", "IMOBILIARIA", "AMBOS"].indexOf(modo) < 0) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Corretor no contrato: escolha uma opção"] };
  if (modo !== "CORRETOR" && !ctrTxt_(ctrCampo_(ctrPorChave_(pg.properties), "IMOBILIÁRIA")).trim())
    return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["A venda não tem IMOBILIÁRIA — preencha a imobiliária na venda antes"] };
  if (modo !== "CORRETOR" && ctrEhMercado_(ctrTxt_(ctrCampo_(ctrPorChave_(pg.properties), "IMOBILIÁRIA"))))
    return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Corretor de Mercado (sem imobiliária): no contrato vai só o corretor"] };
  var ps = PropertiesService.getScriptProperties(), k = CTR_CORRETOR_MODO + ctrIdLimpo_(p.pageId);
  if (modo === "CORRETOR") ps.deleteProperty(k); else ps.setProperty(k, modo);
  ctrLog_("escolherCorretorContrato " + String(p.pageId).slice(0, 8) + " " + modo);
  var r = { ok: true, intermediador: ctrIntermediadorEstado_(p.pageId, pg) };
  try { r.comissaoCorretor = ctrComissaoCorretorEstado_(pg); } catch (e) { ctrErro_("escolherCorretorContrato comissao", e); }
  var pre = ctrLerPre_(p.pageId);
  if (pre && !pre.conferidoEm) r.desatualizado = ctrPreDesatualizado_(col, p, pre);
  return r;
}

/* Ação "escolherImobiliariaVenda" (08/12/2026, Gustavo): p.imobiliaria = { id } | "MERCADO" | { nova: {NOME, "CPF/CNPJ", CRECI, "E-MAIL"} }.
 * Grava na VENDA (IMOBILIÁRIA: 1º apelido da linha, senão o título — vale para sempre nesta venda) e no CORRETOR
 * (SITUAÇÃO e IMOBILIÁRIA ATUAL — vale para as próximas). Corretor sem linha: cria (TIPO CORRETOR). Duplicado ou base
 * sem as colunas novas: grava só a venda e devolve avisos. Só casa de rua. */
function escolherImobiliariaVenda_(col, sess, p) {
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base === "CONDOMINIO") return { ok: false, erro: "SO_CASA_DE_RUA" };
  if (!prop_("DB_CORRETORES")) return { ok: false, erro: "CADASTRO_NAO_CONFIGURADO" };
  var esc = p.imobiliaria, avisos = [], dbc = String(prop_("DB_CORRETORES")).split(",")[0].trim();
  var bc = ctrTiposDaBase_(dbc), tipos = bc.tipos, linhas = ctrLinhasBase_(dbc);
  var mercado = esc === "MERCADO", alvo = null, nomeVenda = "";
  /* a coluna da venda se confere ANTES de criar qualquer linha (senão sobra imobiliária órfã na base) */
  var colImob = null; for (var n in pg.properties) if (RegrasVenda.chave(n) === RegrasVenda.chave("IMOBILIÁRIA")) colImob = n;
  if (!colImob) return { ok: false, erro: "COLUNA_FALTANDO", coluna: "IMOBILIÁRIA" };
  if (mercado) nomeVenda = "MERCADO";
  else if (esc && typeof esc === "object" && esc.id) {
    alvo = ctrImobiliariasDaBase_(linhas).filter(function (i) { return i.id === String(esc.id); })[0];
    if (!alvo) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária: escolha uma da lista"] };
    var lAlvo = linhas.filter(function (l) { return String(l.__id) === alvo.id; })[0];
    var apTxt = ctrTxt_(ctrCampo_(ctrPorChave_(lAlvo), "APELIDO")).split(/[;,]/)[0].trim();
    /* o contrato e a comissão acham a linha PELO NOME: só vale gravar o nome que volta a esta mesma linha */
    var cands = [apTxt, alvo.nome].filter(function (x) { return x && x.indexOf(",") < 0; });
    for (var ci = 0; ci < cands.length && !nomeVenda; ci++) {
      var rz = ctrAcharImobiliaria_(linhas, cands[ci]);
      if (rz && rz.id === alvo.id) nomeVenda = cands[ci];
    }
    if (!nomeVenda) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária: o nome \"" + (apTxt || alvo.nome) + "\" casa com outro cadastro; corrija o apelido/título"] };
  } else if (esc && typeof esc === "object" && esc.nova && typeof esc.nova === "object") {
    var nome = String(esc.nova.NOME || "").trim().toUpperCase();
    if (!nome) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária nova: nome"] };
    if (nome.indexOf(",") >= 0) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária nova: o nome não pode ter vírgula (a lista da venda não aceita) — tire a vírgula"] };
    if (ctrAcharCorretor_(linhas, nome)) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária nova: já existe no cadastro — escolha na lista"] };
    var val = ContratoVenda.validarCampos({ corretor: { "CPF/CNPJ": esc.nova["CPF/CNPJ"] || "", CRECI: esc.nova.CRECI || "", "E-MAIL": esc.nova["E-MAIL"] || "" } });
    if (!val.ok) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: val.erros };
    if (!bc.titulo) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["A base CORRETORES não tem coluna de título"] };
    var pn = {}; pn[bc.titulo] = ctrValorCadastro_("title", nome);
    var tTipo = tipos[RegrasVenda.chave("TIPO")];
    if (tTipo && tTipo.tipo === "select") pn[tTipo.real] = ctrValorCadastro_("select", "IMOBILIÁRIA");
    ["CPF/CNPJ", "CRECI", "E-MAIL"].forEach(function (k) {
      var v = String(esc.nova[k] || "").trim(), t = tipos[RegrasVenda.chave(k)];
      if (v && t && CTR_TIPOS_GRAVAVEIS[t.tipo]) { var x = ctrValorCadastro_(t.tipo, v); if (x) pn[t.real] = x; }
    });
    var criada = notion_("POST", "/pages", { parent: { database_id: dbc }, properties: pn });
    alvo = { id: String(criada.id || ""), nome: nome }; nomeVenda = nome;
  } else return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Imobiliária: escolha uma opção"] };

  /* 1) a venda */
  var pv = {}; pv[colImob] = { select: { name: nomeVenda.slice(0, 100) } };
  notion_("PATCH", "/pages/" + p.pageId, { properties: pv });
  if (mercado) PropertiesService.getScriptProperties().deleteProperty(CTR_CORRETOR_MODO + ctrIdLimpo_(p.pageId));

  /* 2) o corretor */
  var corretor = ctrTxt_(ctrCampo_(ctrPorChave_(pg.properties), "CORRETOR")).trim(), lc = ctrAcharCorretor_(linhas, corretor);
  var tSit = tipos[RegrasVenda.chave("SITUAÇÃO")], tAtual = tipos[RegrasVenda.chave("IMOBILIÁRIA ATUAL")];
  if (!tSit || !tAtual) avisos.push("O cadastro de corretores não tem as colunas SITUAÇÃO / IMOBILIÁRIA ATUAL: a imobiliária ficou só na venda.");
  else if (lc && lc.duplicado) avisos.push("Corretor com cadastro duplicado em CORRETORES – CONTRATO: a imobiliária ficou só na venda.");
  else if (corretor) {
    var pc = {};
    pc[tSit.real] = ctrValorCadastro_("select", mercado ? "MERCADO" : "IMOBILIÁRIA");
    pc[tAtual.real] = ctrValorCadastro_("relation", mercado ? "" : alvo.id);
    if (lc) notion_("PATCH", "/pages/" + lc.id, { properties: pc });
    else if (!bc.titulo) avisos.push("A base CORRETORES não tem coluna de título: o corretor não foi cadastrado.");
    else {
      pc[bc.titulo] = ctrValorCadastro_("title", corretor);
      var tTipoC = tipos[RegrasVenda.chave("TIPO")];
      if (tTipoC && tTipoC.tipo === "select") pc[tTipoC.real] = ctrValorCadastro_("select", "CORRETOR");
      notion_("POST", "/pages", { parent: { database_id: dbc }, properties: pc });
    }
  }
  ctrLog_("escolherImobiliariaVenda " + String(p.pageId).slice(0, 8) + " " + (mercado ? "MERCADO" : "ok"));
  pg = ctrLerPaginaVenda_(p.pageId, {});
  var r = { ok: true, avisos: avisos, intermediador: ctrIntermediadorEstado_(p.pageId, pg) };
  try { r.comissaoCorretor = ctrComissaoCorretorEstado_(pg); } catch (e) { ctrErro_("escolherImobiliariaVenda comissao", e); }
  var pre = ctrLerPre_(p.pageId);
  if (pre && !pre.conferidoEm) r.desatualizado = ctrPreDesatualizado_(col, p, pre);
  return r;
}

/* ---- entrega 12: formulário dos cadastros ----
 * Grava na linha do cadastro só as colunas enviadas (lista branca do ContratoVenda.CAMPOS_CADASTRO) e só
 * colunas que existem; cria a linha do corretor (título = CORRETOR da venda) ou do loteamento (SETOR ou nome do
 * condomínio) que falta. 05/11/2026 (dono): cria também a do vendedor (título = PROPRIETARIO DOCUMENTO da obra) — antes
 * "nunca cria vendedor". Depois gera o pré-contrato como a ação gerarPreContrato. */
var CTR_TIPOS_GRAVAVEIS = { rich_text: 1, number: 1, email: 1, select: 1, phone_number: 1, relation: 1 };
function ctrValorCadastro_(tipo, v) {
  var s = String(v);
  switch (tipo) {
    case "rich_text": return { rich_text: [{ type: "text", text: { content: s.slice(0, 1900) } }] };
    case "title": return { title: [{ type: "text", text: { content: s.slice(0, 1900) } }] };
    case "number": return /^-?\d+(?:[.,]\d+)?$/.test(s) ? { number: Number(s.replace(",", ".")) } : null;
    case "email": return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s) ? { email: s } : null;
    case "select": return s.indexOf(",") < 0 ? { select: { name: s.slice(0, 100) } } : null;
    case "phone_number": return { phone_number: s };
    case "relation": return s ? { relation: [{ id: s }] } : { relation: [] };
    default: return null;
  }
}
/* Propriedades a gravar de um grupo; problemas vão para `erros` (só nomes de campo).
   tipos = { chave da coluna: { real, tipo } } (da própria linha ou do esquema da base). */
function ctrPropsCadastro_(grupo, valores, tipos, erros) {
  var props = {}, NOME = { vendedor: "Vendedor", corretor: "Corretor", loteamento: "Loteamento", corretorPessoa: "Corretor que vai junto" }[grupo];
  Object.keys(valores).forEach(function (coluna) {
    var def = null;
    (ContratoVenda.CAMPOS_CADASTRO[grupo] || []).forEach(function (d) { if (d.coluna === coluna) def = d; });
    var nome = NOME + " — " + (def ? def.rotulo : coluna), t = tipos[RegrasVenda.chave(coluna)];
    if (!t) { erros.push(nome + ": a base não tem essa coluna"); return; }
    if (!CTR_TIPOS_GRAVAVEIS[t.tipo]) { erros.push(nome + ": coluna de tipo que o portal não grava (" + t.tipo + ")"); return; }
    var pv = ctrValorCadastro_(t.tipo, valores[coluna]);
    if (!pv) { erros.push(nome + ": valor não cabe no tipo da coluna (" + t.tipo + ")"); return; }
    props[t.real] = pv;
  });
  return props;
}
/* 08/12/2026: troca o título da linha do cadastro de corretores e guarda os nomes antigos no APELIDO (sem repetir).
   Sem a coluna APELIDO não troca: a venda deixaria de achar a linha. */
function ctrRenomearCorretor_(props, tipos, novoNome, antigos, apelidoAtual, erros) {
  var tit = null, ta = tipos[RegrasVenda.chave(CRECI_APELIDO_COL)];
  for (var k in tipos) if (tipos[k].tipo === "title") tit = tipos[k].real;
  if (!tit) { erros.push("Corretor — Nome: a base CORRETORES não tem coluna de título"); return; }
  if (!ta || ta.tipo !== "rich_text") { erros.push("Corretor — Nome: a base CORRETORES precisa da coluna APELIDO para trocar o nome"); return; }
  var lista = String(apelidoAtual || "").trim(), tem = ContratoVenda.apelidos(lista), kNovo = RegrasVenda.chave(novoNome);
  (antigos || []).forEach(function (n) {
    n = String(n || "").trim(); var k = RegrasVenda.chave(n);
    if (!k || k === kNovo || tem.indexOf(k) >= 0) return;
    lista = lista ? lista + "; " + n : n; tem.push(k);
  });
  props[tit] = ctrValorCadastro_("title", novoNome.toUpperCase());
  if (lista !== String(apelidoAtual || "").trim()) props[ta.real] = ctrValorCadastro_("rich_text", lista);
}
function ctrTiposDaLinha_(props) {
  var t = {};
  for (var n in props) if (props[n] && props[n].type) t[RegrasVenda.chave(n)] = { real: n, tipo: props[n].type };
  return t;
}
function ctrTiposDaBase_(dbId) {
  var db = notion_("GET", "/databases/" + dbId, null), t = {}, titulo = "";
  for (var n in (db.properties || {})) {
    var pr = db.properties[n];
    t[RegrasVenda.chave(n)] = { real: n, tipo: pr.type };
    if (pr.type === "title") titulo = n;
  }
  return { tipos: t, titulo: titulo };
}

/* ---- 29/10/2026: CONDIÇÕES ESPECIAIS desta venda (item 16 do quadro-resumo do condomínio) ----
 * Texto livre por venda na coluna "CONTRATO - CONDIÇÕES ESPECIAIS" da linha do condomínio; vazio = "Não há.".
 * Quem gravou e quando ficam na Propriedade CONDESP_<página>. Mudar o texto muda o carimbo: o pré-contrato
 * gerado antes fica desatualizado e é preciso gerar de novo. */
/* 23/11/2026: até 10.000 caracteres (a condição especial da unidade 30 passou de 6 mil). O Notion aceita no máximo
   2.000 por pedaço de texto: grava em pedaços de 1.900 (ctrRichTextLongo_), e a leitura junta todos (valorProp_). */
var CONDESP_COL = "CONTRATO - CONDIÇÕES ESPECIAIS", CONDESP_MAX = 10000;
function ctrRichTextLongo_(texto) {
  var s = String(texto || ""), out = [];
  for (var i = 0; i < s.length; i += 1900) out.push({ type: "text", text: { content: s.slice(i, i + 1900) } });
  return { rich_text: out };
}
function condEspEstado_(pageId, pg) {
  var texto = ctrTxt_(ctrCampo_(ctrPorChave_(pg.properties), CONDESP_COL)).trim(), meta = {};
  try { meta = JSON.parse(prop_("CONDESP_" + pageId) || "{}") || {}; } catch (e) { meta = {}; }
  var tem = !!ctrPorChave_(pg.properties)[RegrasVenda.chave(CONDESP_COL)];
  return { coluna: tem, texto: texto, por: ctrTxt_(meta.por), em: ctrTxt_(meta.em), max: CONDESP_MAX };
}
function salvarCondicoesEspeciais_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8);
  if (typeof p.texto !== "string") return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Texto das condições especiais"] };
  var texto = p.texto.replace(/\r/g, "").trim();
  if (texto.length > CONDESP_MAX) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Condições especiais: até " + CONDESP_MAX + " caracteres"] };
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base !== "CONDOMINIO") return { ok: false, erro: "SO_CONDOMINIO" };
  var real = null;
  for (var n in pg.properties) if (RegrasVenda.chave(n) === RegrasVenda.chave(CONDESP_COL)) real = n;
  if (!real) return { ok: false, erro: "COLUNA_FALTANDO", coluna: CONDESP_COL };
  var props = {};
  props[real] = ctrRichTextLongo_(texto);
  notion_("PATCH", "/pages/" + p.pageId, { properties: props });
  var meta = { por: ctrTxt_(sess && sess.u), em: new Date().toISOString() };
  PropertiesService.getScriptProperties().setProperty("CONDESP_" + p.pageId, JSON.stringify(meta));
  ctrLog_("salvarCondicoesEspeciais " + pid + " por " + (meta.por || "?") + ": " + (texto ? texto.length + " caracteres" : "vazio"));
  return { ok: true, condicoes: { coluna: true, texto: texto, por: meta.por, em: meta.em, max: CONDESP_MAX } };
}

/* 29/10: "Redigir com IA" — a pessoa escreve o pedido em linguagem comum, a OpenAI devolve a redação do item 16
   com base no texto do modelo do condomínio (MODELO_CONDOMINIO_ID). NÃO grava: a tela põe o texto no campo e a
   pessoa lê, ajusta e clica em Salvar. Números de cláusula citados que não existem no modelo voltam como aviso. */
function redigirCondicoesEspeciais_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8), pedidoTxt = String(p.pedido || "").trim();
  if (!pedidoTxt || pedidoTxt.length > 1000) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Pedido para a IA: de 1 a 1000 caracteres"] };
  var ia = leitorIA_();
  if (ia.erro) return { ok: false, erro: ia.erro };
  if (ia.nome !== "openai") return { ok: false, erro: "IA_SO_OPENAI" };
  var idModelo = prop_("MODELO_CONDOMINIO_ID");
  if (!idModelo) return { ok: false, erro: "MODELO_NAO_CONFIGURADO" };
  var textoModelo;
  try { textoModelo = DocumentApp.openById(idModelo).getBody().getText(); }
  catch (e) { ctrErro_("redigirCondicoesEspeciais " + pid + " modelo", e); return { ok: false, erro: "MODELO_ILEGIVEL" }; }
  var pedido = OpenAILeitor.montarPedidoClausula(pedidoTxt, textoModelo, String(p.atual || "").slice(0, CONDESP_MAX), ia.chave, ia.modelo);
  if (pedido.erro) return { ok: false, erro: pedido.erro };
  var res;
  try {
    var r = UrlFetchApp.fetch(pedido.url, { method: "post", contentType: "application/json", muteHttpExceptions: true,
                                           headers: pedido.headers, payload: JSON.stringify(pedido.corpo) });
    res = OpenAILeitor.interpretarResposta(r.getResponseCode(), r.getContentText());
  } catch (e) { res = { ok: false, erro: "LEITURA_FALHOU" }; }
  if (!res.ok) return { ok: false, erro: res.erro };
  var L = res.leitura || {}, redacao = ctrTxt_(L.redacao).trim().slice(0, CONDESP_MAX);
  var inexistentes = OpenAILeitor.clausulasInexistentes(L.clausulas_citadas, textoModelo);
  ctrLog_("redigirCondicoesEspeciais " + pid + " por " + ctrTxt_(sess && sess.u) + " tokens " + res.uso.entrada + "/" + res.uso.saida +
          (inexistentes.length ? "; citou inexistente " + inexistentes.join(",") : ""));
  return { ok: true, redacao: redacao, observacao: ctrTxt_(L.observacao).trim(), inexistentes: inexistentes };
}

/* Ação "salvarCamposContrato": p.campos = { vendedor: {COLUNA: valor}, corretor: {...}, loteamento: {...} },
   p.conta (opcional) = a mesma da escolherContaRecebimento. Confere tudo antes de gravar qualquer coisa. */
/* ---- 05/11/2026 (dono): pagamento da comissão do corretor (casa de rua) ----
 * O corretor da venda (coluna CORRETOR) e a linha dele em CORRETORES – CONTRATO: { pagaPor, corretor, temCadastro,
 * campos: [{coluna, rotulo, valor, existe}], colunasFaltando, forma, formaLegada } (ContratoVenda.estadoComissaoCorretor).
 * null = cadastro não configurado. duplicado = { duplicado: true }. */
function ctrComissaoCorretorEstado_(pg) {
  if (!prop_("DB_CORRETORES")) return null;
  var v = ctrPorChave_(pg.properties), interm = ctrIntermediador_(pg.id, v), nome = interm.nome;   /* 27/11: corretor ou imobiliária */
  var formaAntiga = ctrTxt_(ctrCampo_(v, ContratoVenda.COL.COMISSAO_FORMA));
  /* 19/11/2026 (dono): pagaPor é da própria venda (seletor no Gerar pré-contrato); o e-mail do corretor
     continua sendo a coluna E-MAIL do cadastro em CORRETORES – CONTRATO (CRECI/CPF/CNPJ/E-MAIL, "Faltam dados") */
  var pagaPor = ctrTxt_(ctrCampo_(v, ContratoVenda.COL.COMISSAO_PAGA_POR));
  if (!nome) return ContratoVenda.estadoComissaoCorretor("", null, null, formaAntiga, pagaPor);
  var linhasC = ctrLinhasBase_(prop_("DB_CORRETORES")), lc = ctrAcharCorretor_(linhasC, nome);
  if (lc && lc.duplicado) return { pagaPor: pagaPor === "VENDEDOR" ? "VENDEDOR" : "COMPRADOR", corretor: nome, duplicado: true,
                                   campos: [], colunasFaltando: [], forma: "" };
  var linha = null, colunas, falta = ContratoVenda.faltaNoCorretor(null);
  if (lc) {
    linha = {};
    falta = ContratoVenda.faltaNoCorretor({ creci: ctrTxt_(ctrCampo_(lc.c, "CRECI")), cpfCnpj: ctrTxt_(ctrCampo_(lc.c, "CPF/CNPJ")), email: ctrTxt_(ctrCampo_(lc.c, "E-MAIL")) });
    ContratoVenda.CAMPOS_PAGAMENTO_CORRETOR.forEach(function (c) { linha[c.coluna] = ctrTxt_(ctrCampo_(lc.c, c.coluna)); });
    colunas = Object.keys(lc.props || {});
  } else {
    var dbc = String(prop_("DB_CORRETORES")).split(",")[0].trim();
    try { colunas = Object.keys(ctrTiposDaBase_(dbc).tipos); } catch (e) { colunas = null; }
    /* ctrTiposDaBase_ devolve as chaves já normalizadas — a comparação é pela mesma chave */
  }
  var est = ContratoVenda.estadoComissaoCorretor(lc ? lc.titulo : nome, linha, colunas, formaAntiga, pagaPor);
  est.faltaDados = falta;   /* 03/12/2026: as caixas CRECI, CPF/CNPJ e e-mail já abertas no bloco do corretor (só as vazias) */
  /* 08/12/2026 (Gustavo: "SEMPRE que selecionar o corretor ou imobiliária ou corretor/imobiliária, traz os campos de dados
     que irão para contrato (cpf e/ou cnpj; email) para ela confirmar e/ou preencher"): o que está no cadastro de quem vai
     no contrato, preenchido ou não. Com "a imobiliária e o corretor", também o CRECI/CPF do corretor que vai junto. */
  est.modo = interm.modo;
  est.dados = { "CRECI": lc ? ctrTxt_(ctrCampo_(lc.c, "CRECI")) : "", "CPF/CNPJ": lc ? ctrTxt_(ctrCampo_(lc.c, "CPF/CNPJ")) : "",
                "E-MAIL": lc ? ctrTxt_(ctrCampo_(lc.c, "E-MAIL")) : "" };
  if (interm.modo === "AMBOS" && interm.pessoa) {
    var lp = ctrAcharCorretor_(linhasC, interm.pessoa), okP = lp && !lp.duplicado;
    est.pessoa = { nome: okP ? lp.titulo : interm.pessoa, temCadastro: !!okP, duplicado: !!(lp && lp.duplicado),
                   creci: okP ? ctrTxt_(ctrCampo_(lp.c, "CRECI")) : "", cpfCnpj: okP ? ctrTxt_(ctrCampo_(lp.c, "CPF/CNPJ")) : "" };
  }
  return est;
}
/* "Salvar no cadastro do corretor" (p.soSalvar): grava só o grupo corretor, só as colunas de pagamento, na linha do corretor
 * da venda (cria a linha com o nome da venda se não existir). Não gera pré-contrato. Coluna que a base não tem:
 * COLUNA_FALTANDO com os nomes — nada é gravado e o contrato não é afetado. */
function salvarPagamentoCorretor_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8), rot = "salvarPagamentoCorretor";
  var campos = p.campos && typeof p.campos === "object" && !Array.isArray(p.campos) ? p.campos : {};
  var grupos = Object.keys(campos);
  if (grupos.length !== 1 || grupos[0] !== "corretor" || (p.conta !== undefined && p.conta !== null))
    return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Só os dados de pagamento do corretor"] };
  var permitidas = ContratoVenda.CAMPOS_PAGAMENTO_CORRETOR.map(function (c) { return c.coluna; });
  var fora = Object.keys(campos.corretor || {}).filter(function (c) { return permitidas.indexOf(c) < 0; });
  if (fora.length) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Corretor: campo não permitido aqui"] };
  var val = ContratoVenda.validarCampos(campos);
  if (!val.ok) { ctrLog_(rot + " " + pid + " invalidos " + val.erros.length); return { ok: false, erro: "CAMPOS_INVALIDOS", erros: val.erros }; }
  if (!prop_("DB_CORRETORES")) return { ok: false, erro: "CADASTRO_NAO_CONFIGURADO" };
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base === "CONDOMINIO") return { ok: false, erro: "SO_CASA_DE_RUA" };
  var nome = ctrIntermediador_(p.pageId, ctrPorChave_(pg.properties)).nome;   /* 27/11: corretor ou imobiliária */
  if (!nome) return { ok: false, erro: "CORRETOR_NA_VENDA_FALTANDO" };
  var lc = ctrAcharCorretor_(ctrLinhasBase_(prop_("DB_CORRETORES")), nome);
  if (lc && lc.duplicado) return { ok: false, erro: "FALTAM_DADOS", faltas: ["Corretor: cadastro duplicado em CORRETORES – CONTRATO"] };
  var erros = [], faltando = [], V = val.valores.corretor, dbc = "", props, tipos, titulo = "";
  if (lc && lc.id) tipos = ctrTiposDaLinha_(lc.props);
  else { dbc = String(prop_("DB_CORRETORES")).split(",")[0].trim(); var bc = ctrTiposDaBase_(dbc); tipos = bc.tipos; titulo = bc.titulo; }
  Object.keys(V).forEach(function (c) { if (!tipos[RegrasVenda.chave(c)]) faltando.push(c); });
  if (faltando.length) {
    ctrLog_(rot + " " + pid + " colunas faltando " + faltando.length);
    return { ok: false, erro: "COLUNA_FALTANDO: " + faltando.join(", "), colunas: faltando };
  }
  props = ctrPropsCadastro_("corretor", V, tipos, erros);
  if (!lc) { if (!titulo) erros.push("Corretor: a base CORRETORES não tem coluna de título"); else props[titulo] = ctrValorCadastro_("title", nome); }
  if (erros.length) { ctrLog_(rot + " " + pid + " colunas " + erros.length); return { ok: false, erro: "CAMPOS_INVALIDOS", erros: erros }; }
  try {
    if (lc) notion_("PATCH", "/pages/" + lc.id, { properties: props });
    else notion_("POST", "/pages", { parent: { database_id: dbc }, properties: props });
  } catch (e) {
    ctrErro_(rot + " " + pid + " gravar", e);
    return { ok: false, erro: "GRAVACAO_FALHOU", salvos: [] };
  }
  ctrLog_(rot + " " + pid + " salvos " + Object.keys(V).length + (lc ? "" : " (com linha nova)"));
  var r = { ok: true, salvos: ["corretor"] };
  try { r.comissaoCorretor = ctrComissaoCorretorEstado_(ctrLerPaginaVenda_(p.pageId)); } catch (e) { ctrErro_(rot + " estado", e); }
  return r;
}

/* Ação "salvarComissaoRua" (19/11/2026, dono): o seletor "Comissão paga por" (Comprador/Vendedor) volta à tela
 * de Gerar pré-contrato da casa de rua — grava direto na venda (CONTRATO - COMISSÃO PAGA POR). p = { pageId, pagaPor }.
 * O e-mail do corretor NÃO passa por aqui: é a coluna E-MAIL do cadastro em CORRETORES – CONTRATO, editada pelo
 * formulário "Faltam dados" (salvarCamposContrato) do mesmo jeito que CRECI e CPF/CNPJ já eram. */
function salvarComissaoRua_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8), rot = "salvarComissaoRua";
  if (p.pagaPor !== "COMPRADOR" && p.pagaPor !== "VENDEDOR")
    return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Comissão paga por: Comprador ou Vendedor"] };
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base === "CONDOMINIO") return { ok: false, erro: "SO_CASA_DE_RUA" };
  var real = null;
  for (var n in pg.properties) if (RegrasVenda.chave(n) === RegrasVenda.chave(ContratoVenda.COL.COMISSAO_PAGA_POR)) real = n;
  if (!real) return { ok: false, erro: "COLUNA_FALTANDO: " + ContratoVenda.COL.COMISSAO_PAGA_POR };
  var props = {};
  props[real] = propNotion_("select", p.pagaPor);
  try { notion_("PATCH", "/pages/" + p.pageId, { properties: props }); }
  catch (e) { ctrErro_(rot + " " + pid + " gravar", e); return { ok: false, erro: "GRAVACAO_FALHOU", salvos: [] }; }
  ctrLog_(rot + " " + pid + " pagaPor=" + p.pagaPor);
  var r = { ok: true, salvos: ["pagaPor"] };
  try { r.comissaoCorretor = ctrComissaoCorretorEstado_(ctrLerPaginaVenda_(p.pageId)); } catch (e) { ctrErro_(rot + " estado", e); }
  return r;
}

/* ---- 27/11/2026: "Subir CRECI do corretor" (casa de rua) ----
 * Ação "lerCreciCorretor": p = { pageId (da venda), arquivo (base64), mime, nomeArquivo } (ou p.arquivo = { nome, mime, base64 }).
 * A IA (PROVEDOR_IA, esquema "creci") lê o documento; o que ela leu só entra depois de conferido por regra
 * (ContratoVenda.creciDaLeitura: CPF/CNPJ com dígito verificador, CRECI só dígito/ponto/hífen/letra) — campo que não passa é
 * descartado e reportado. A linha é a do corretor que vai no contrato (ctrIntermediador_: corretor ou imobiliária, achada
 * pelo título ou pelo APELIDO); sem linha, cria com título = nome lido e APELIDO = o nome da venda. Só campo VAZIO é
 * gravado (ContratoVenda.planoCreci); campo preenchido e diferente vira divergência e nunca é sobrescrito. O arquivo é
 * ACRESCENTADO na coluna de arquivos "CRECI - DOCUMENTO" (anexos antigos ficam); sem a coluna lê, preenche e avisa.
 * O log só tem colunas e tokens — nunca nome, CRECI ou CPF/CNPJ. */
var CRECI_DOC_COL = "CRECI - DOCUMENTO", CRECI_APELIDO_COL = "APELIDO";
function lerCreciCorretor_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8), rot = "lerCreciCorretor";
  var arq = p.arquivo && typeof p.arquivo === "object" ? { nome: p.arquivo.nome, mime: p.arquivo.mime, base64: p.arquivo.base64 }
                                                          : { nome: p.nomeArquivo, mime: p.mime, base64: p.arquivo };
  var chk = RegrasVenda.conferirArquivo(arq);
  if (!chk.ok) return { ok: false, erro: chk.erro };
  if (!prop_("DB_CORRETORES")) return { ok: false, erro: "CADASTRO_NAO_CONFIGURADO" };
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base === "CONDOMINIO") return { ok: false, erro: "SO_CASA_DE_RUA" };
  var interm = ctrIntermediador_(p.pageId, ctrPorChave_(pg.properties)), nome = interm.nome;   /* a linha que o contrato imprime */
  /* 08/12/2026 (Gustavo: "anexar e ler o creci pj e creci pf"): p.alvo escolhe a linha — "PARTE" (quem vai no contrato:
     a imobiliária, ou o corretor) ou "PESSOA" (o corretor que vai junto com a imobiliária). Sem alvo, como antes. */
  var alvo = p.alvo === "PESSOA" || p.alvo === "PARTE" ? p.alvo : "";
  if (alvo === "PESSOA") {
    if (interm.modo !== "AMBOS" || !interm.pessoa) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Documento do corretor (PF): escolha \"A imobiliária e o corretor\" antes"] };
    nome = interm.pessoa;
  }
  if (!nome) return { ok: false, erro: "CORRETOR_NA_VENDA_FALTANDO" };
  var linhas = ctrLinhasBase_(prop_("DB_CORRETORES"));
  var lc = ctrAcharCorretor_(linhas, nome);
  if (lc && lc.duplicado) return { ok: false, erro: "FALTAM_DADOS", faltas: ["Corretor: cadastro duplicado em CORRETORES – CONTRATO"] };
  var ia = leitorIA_();
  if (ia.erro) return { ok: false, erro: ia.erro };
  var pedido = ia.leitor.montarPedido("creci", [arq], ia.chave, ia.modelo, "");
  if (pedido.erro) return { ok: false, erro: pedido.erro };
  var res;
  try {
    var r = UrlFetchApp.fetch(pedido.url, { method: "post", contentType: "application/json", muteHttpExceptions: true,
                                           headers: pedido.headers, payload: JSON.stringify(pedido.corpo) });
    res = ia.leitor.interpretarResposta(r.getResponseCode(), r.getContentText());
  } catch (e) { res = { ok: false, erro: "LEITURA_FALHOU" }; }
  if (!res.ok) { ctrLog_(rot + " " + pid + " " + ia.nome + " falhou: " + res.erro); return { ok: false, erro: res.erro }; }
  var lido = ContratoVenda.creciDaLeitura(res.leitura);
  if (!lido.ok) { ctrLog_(rot + " " + pid + " " + ia.nome + ": " + lido.erro); return { ok: false, erro: lido.erro }; }
  /* 03/12/2026: o documento é de quem está na venda? Com "a imobiliária e o corretor", o documento da pessoa vai para a linha
     dela. Nome que não bate com ninguém: nada é gravado até a pessoa confirmar na tela (p.confirmarNome). */
  function doDocumento(alvo) { return ContratoVenda.nomeDoDocumento(alvo, lido.nome) || ContratoVenda.nomeDoDocumento(alvo, lido.fantasia); }
  if (lido.nome) {
    var bate = doDocumento(nome) || !!(lc && (doDocumento(lc.titulo) || doDocumento(ctrTxt_(ctrCampo_(lc.c, CRECI_APELIDO_COL)))));
    if (!bate && !alvo && interm.pessoa && doDocumento(interm.pessoa)) {
      nome = interm.pessoa; lc = ctrAcharCorretor_(linhas, nome); bate = true;
      if (lc && lc.duplicado) return { ok: false, erro: "FALTAM_DADOS", faltas: ["Corretor: cadastro duplicado em CORRETORES – CONTRATO"] };
    }
    if (!bate && p.confirmarNome !== true) {
      ctrLog_(rot + " " + pid + " nome do documento diferente do corretor da venda");
      return { ok: false, erro: "DOC_DE_OUTRO_NOME", lido: lido.nome, corretor: lc && lc.titulo ? lc.titulo : nome };
    }
  }

  /* sem linha pelo apelido: se o NOME lido é o título de uma linha que já existe, é ela (e o apelido da venda entra nela)
     — criar outra repetiria o título */
  var novaLinha = false, apelidoNovo = "";
  if (!lc && lido.nome) {
    var pelaLeitura = ctrAcharLinha_(linhas, lido.nome);
    if (pelaLeitura && pelaLeitura.duplicado) return { ok: false, erro: "FALTAM_DADOS", faltas: ["Corretor: cadastro duplicado em CORRETORES – CONTRATO"] };
    if (pelaLeitura) { lc = pelaLeitura; apelidoNovo = nome; }
  }
  var dbc = String(prop_("DB_CORRETORES")).split(",")[0].trim(), tipos, titulo = "";
  if (lc && lc.id) tipos = ctrTiposDaLinha_(lc.props);
  else { var bc = ctrTiposDaBase_(dbc); tipos = bc.tipos; titulo = bc.titulo; novaLinha = true; apelidoNovo = nome; }
  var atual = {};
  if (lc && lc.c) { atual.CRECI = ctrTxt_(ctrCampo_(lc.c, "CRECI")); atual["CPF/CNPJ"] = ctrTxt_(ctrCampo_(lc.c, "CPF/CNPJ")); }
  var plano = ContratoVenda.planoCreci(lido, atual);

  /* monta o que gravar, só em colunas que a base tem e de tipo que o portal grava */
  var props = {}, preenchidos = [], colunasFaltando = [], descartados = lido.descartados.slice();
  Object.keys(plano.preencher).forEach(function (c) {
    var t = tipos[RegrasVenda.chave(c)];
    if (!t || !CTR_TIPOS_GRAVAVEIS[t.tipo]) { colunasFaltando.push(c); return; }
    var pv = ctrValorCadastro_(t.tipo, plano.preencher[c]);
    if (!pv) { descartados.push(c); return; }
    props[t.real] = pv; preenchidos.push(c);
  });
  if (apelidoNovo) {
    var ta = tipos[RegrasVenda.chave(CRECI_APELIDO_COL)];
    if (!ta || ta.tipo !== "rich_text") colunasFaltando.push(CRECI_APELIDO_COL);
    else {
      var jaTem = lc && lc.c ? ctrTxt_(ctrCampo_(lc.c, CRECI_APELIDO_COL)).trim() : "";
      if (ContratoVenda.apelidos(jaTem).indexOf(RegrasVenda.chave(apelidoNovo)) < 0) {
        props[ta.real] = ctrValorCadastro_("rich_text", jaTem ? jaTem + "; " + apelidoNovo : apelidoNovo);
        preenchidos.push(CRECI_APELIDO_COL);
      }
    }
  }
  var pageCorretor = lc && lc.id ? lc.id : "";
  if (novaLinha) {
    if (!titulo) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Corretor: a base CORRETORES não tem coluna de título"] };
    props[titulo] = ctrValorCadastro_("title", lido.nome || nome);
    if (!lido.nome) descartados.push("NOME");
  }
  var salvos = Object.keys(props).length > 0;
  try {
    if (novaLinha) { var criada = notion_("POST", "/pages", { parent: { database_id: dbc }, properties: props }); pageCorretor = ctrTxt_(criada && criada.id); }
    else if (salvos) notion_("PATCH", "/pages/" + lc.id, { properties: props });
  } catch (e) {
    ctrErro_(rot + " " + pid + " gravar", e);
    return { ok: false, erro: "GRAVACAO_FALHOU", salvos: [] };
  }

  /* o arquivo: acrescenta em CRECI - DOCUMENTO (coluna files); sem a coluna, só avisa */
  var guardado = false, aviso = "", td = tipos[RegrasVenda.chave(CRECI_DOC_COL)];
  var ext = arq.mime === "application/pdf" ? "pdf" : arq.mime === "image/png" ? "png" : "jpg";
  if (!td || td.tipo !== "files") aviso = "falta a coluna " + CRECI_DOC_COL;
  else if (!pageCorretor) aviso = "UPLOAD_FALHOU";
  else {
    try { anexarArquivo_(pageCorretor, td.real, { nome: ({ CNPJ: "CARTAO CNPJ", CONTRATO_SOCIAL: "CONTRATO SOCIAL", IDENTIDADE: "IDENTIDADE" }[lido.documento] || "CRECI") + "." + ext, mime: arq.mime, base64: arq.base64 }, false); guardado = true; }
    catch (e) { aviso = "UPLOAD_FALHOU"; ctrErro_(rot + " " + pid + " upload", e); }
  }
  ctrLog_(rot + " " + pid + " ok " + ia.nome + " tokens " + res.uso.entrada + "/" + res.uso.saida + "; preencheu " + (preenchidos.join(",") || "nada") +
          (plano.divergencias.length ? "; divergiu " + plano.divergencias.map(function (d) { return d.coluna; }).join(",") : "") +
          (descartados.length ? "; descartou " + descartados.join(",") : "") + (novaLinha ? "; linha nova" : "") + (guardado ? "; guardou o arquivo" : "; sem arquivo (" + aviso + ")"));
  var resp = { ok: true, preenchidos: preenchidos, divergencias: plano.divergencias, descartados: descartados, guardado: guardado, linhaNova: novaLinha };
  if (colunasFaltando.length) resp.colunasFaltando = colunasFaltando;
  if (aviso) resp.aviso = aviso;
  /* 03/12/2026: o e-mail do documento só é SUGERIDO na caixa — é para ele que vai a assinatura, e o do cartão CNPJ costuma
     ser do contador. Quem está na tela confere e gera. */
  if (lido.email && nome === interm.nome && !(lc && lc.c && ctrTxt_(ctrCampo_(lc.c, "E-MAIL")).trim())) resp.emailSugerido = lido.email;
  try { resp.comissaoCorretor = ctrComissaoCorretorEstado_(ctrLerPaginaVenda_(p.pageId)); } catch (e) { ctrErro_(rot + " estado", e); }
  return resp;
}

function ctrEhCondominio_(pageId) { var info = {}; ctrLerPaginaVenda_(pageId, info); return info.base === "CONDOMINIO"; }
function salvarCamposContrato_(col, sess, p) {
  if (p && p.soSalvar === true) return salvarPagamentoCorretor_(col, sess, p);   /* 05/11/2026: bloco Pagamento da comissão */
  var pid = String(p.pageId).slice(0, 8), rot = "salvarCamposContrato";
  var campos = p.campos && typeof p.campos === "object" && !Array.isArray(p.campos) ? p.campos : {};
  var temCampos = Object.keys(campos).length > 0;
  var temConta = p.conta !== undefined && p.conta !== null;
  if (!temCampos && !temConta) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Nenhum campo preenchido"] };
  /* 08/12/2026 (Gustavo: "SALVAR OS DADOS PARA POSSÍVEIS PRÓXIMOS CONTRATOS"): p.soCadastro grava os dados do corretor /
     imobiliária / corretor que vai junto no cadastro (vale para todo contrato futuro com eles) sem gerar o pré-contrato */
  var soCadastro = p.soCadastro === true;
  if (soCadastro && (temConta || Object.keys(campos).some(function (g) { return g !== "corretor" && g !== "corretorPessoa"; })))
    return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Só os dados do corretor"] };
  var val = { valores: {}, total: 0 }, naoSalvos = [];
  if (temCampos) {
    val = ContratoVenda.validarCampos(campos);
    if (!val.ok && temConta && !val.total && val.erros.length === 1 && val.erros[0] === "Nenhum campo preenchido") val = { ok: true, valores: {}, total: 0 };
    /* 03/12/2026 (Gustavo): um CPF ou e-mail do corretor digitado errado não segura o pré-contrato — grava o que está certo,
       devolve o resto em naoSalvos e gera. Erro dos outros cadastros continua parando aqui. */
    if (!val.ok && !ctrEhCondominio_(p.pageId) && val.erros.length && val.erros.every(function (e) { return /^Corretor( que vai junto)? — /.test(e); })) {
      naoSalvos = val.erros; val = { ok: true, valores: val.valores, total: val.total };
    }
    if (!val.ok) { ctrLog_(rot + " " + pid + " invalidos " + val.erros.length); return { ok: false, erro: "CAMPOS_INVALIDOS", erros: val.erros }; }
  }
  var conta = temConta ? ctrConferirContaReceb_(p.conta, { parcial: true }) : null;   /* 03/12: pela metade gera; o final cobra */
  if (conta && !conta.ok) return conta;

  var salvos = [], plano = [];
  if (val.total) {
    if (!prop_("DB_VENDEDORES") || !prop_("DB_LOTEAMENTOS") || !prop_("DB_CORRETORES") || !prop_("DB_DOCUMENTOS")) return { ok: false, erro: "CADASTRO_NAO_CONFIGURADO" };
    var f = ctrFontes_(col, p.pageId, { pre: true });
    if (f.corretorDuplicado && val.valores.corretor) { delete val.valores.corretor; naoSalvos.push("Corretor — cadastro duplicado em CORRETORES – CONTRATO: deixe uma linha só"); }
    if (f.obraAmbigua || f.duplicados || f.condominioErro || f.obraNaoEncontrada) {
      var x = ctrDadosAtuais_(col, p, pid, rot);   // a mesma resposta FALTAM_DADOS da geração; nada é gravado
      return x.resp || { ok: false, erro: "FALTAM_DADOS", faltas: [] };
    }
    var A = f.alvos, erros = [], V = val.valores;
    if (V.vendedor) {
      if (A.vendedor && A.vendedor.id) {
        plano.push({ grupo: "vendedor", id: A.vendedor.id, props: ctrPropsCadastro_("vendedor", V.vendedor, ctrTiposDaLinha_(A.vendedor.props), erros) });
      } else {
        /* 05/11/2026 (dono): o cadastro do vendedor passa a ser criado — título = PROPRIETARIO DOCUMENTO da obra */
        if (!ctrTxt_(A.nomeVendedor).trim()) return { ok: false, erro: "VENDEDOR_SEM_CADASTRO" };
        var dbv = String(prop_("DB_VENDEDORES")).split(",")[0].trim(), bv = ctrTiposDaBase_(dbv);
        var pvv = ctrPropsCadastro_("vendedor", V.vendedor, bv.tipos, erros);
        if (!bv.titulo) erros.push("Vendedor: a base VENDEDORES não tem coluna de título");
        else pvv[bv.titulo] = ctrValorCadastro_("title", ctrTxt_(A.nomeVendedor).trim());
        plano.push({ grupo: "vendedor", criarEm: dbv, props: pvv });
      }
    }
    if (V.corretor) {
      /* 08/12/2026: NOME corrige o título da linha (o nome que o contrato imprime). O nome antigo e o da venda entram no
         APELIDO, para esta e as próximas vendas com o mesmo CORRETOR/IMOBILIÁRIA continuarem achando a linha. */
      var novoNome = String(V.corretor.NOME || "").trim(), Vc = Object.assign({}, V.corretor); delete Vc.NOME;
      var nomeVenda = ctrTxt_(A.nomeCorretor).trim();
      if (A.corretor && A.corretor.id) {
        var tiposC = ctrTiposDaLinha_(A.corretor.props), pcE = ctrPropsCadastro_("corretor", Vc, tiposC, erros);
        if (novoNome && RegrasVenda.chave(novoNome) !== RegrasVenda.chave(A.corretor.titulo))
          ctrRenomearCorretor_(pcE, tiposC, novoNome, [A.corretor.titulo, nomeVenda], ctrTxt_(ctrCampo_(A.corretor.c || {}, CRECI_APELIDO_COL)), erros);
        plano.push({ grupo: "corretor", id: A.corretor.id, props: pcE });
      } else {
        if (!nomeVenda) return { ok: false, erro: "CORRETOR_NA_VENDA_FALTANDO" };
        var dbc = String(prop_("DB_CORRETORES")).split(",")[0].trim(), bc = ctrTiposDaBase_(dbc);
        var pc = ctrPropsCadastro_("corretor", Vc, bc.tipos, erros);
        if (!bc.titulo) erros.push("Corretor: a base CORRETORES não tem coluna de título");
        else if (novoNome && RegrasVenda.chave(novoNome) !== RegrasVenda.chave(nomeVenda)) ctrRenomearCorretor_(pc, bc.tipos, novoNome, [nomeVenda], "", erros);
        else pc[bc.titulo] = ctrValorCadastro_("title", nomeVenda);
        /* 08/12/2026 (Gustavo): linha nova já nasce com TIPO (IMOBILIÁRIA quando a venda vai com a imobiliária; senão CORRETOR) */
        var tTipoC = bc.tipos[RegrasVenda.chave("TIPO")];
        if (tTipoC && tTipoC.tipo === "select")
          pc[tTipoC.real] = ctrValorCadastro_("select", ctrIntermediador_(p.pageId, ctrPorChave_(ctrLerPaginaVenda_(p.pageId).properties)).modo === "CORRETOR" ? "CORRETOR" : "IMOBILIÁRIA");
        plano.push({ grupo: "corretor", criarEm: dbc, props: pc });
      }
    }
    /* 08/12/2026: o corretor que vai junto com a imobiliária ("a imobiliária e o corretor") — linha DELE no cadastro */
    if (V.corretorPessoa) {
      var itP = ctrIntermediador_(p.pageId, ctrPorChave_(ctrLerPaginaVenda_(p.pageId).properties));
      if (itP.modo !== "AMBOS" || !itP.pessoa) naoSalvos.push("Corretor que vai junto — só com \"A imobiliária e o corretor\" escolhido");
      else {
        var lpP = ctrAcharCorretor_(ctrLinhasBase_(prop_("DB_CORRETORES")), itP.pessoa);
        if (lpP && lpP.duplicado) naoSalvos.push("Corretor que vai junto — cadastro duplicado em CORRETORES – CONTRATO: deixe uma linha só");
        else if (lpP && lpP.id) plano.push({ grupo: "corretorPessoa", id: lpP.id, props: ctrPropsCadastro_("corretorPessoa", V.corretorPessoa, ctrTiposDaLinha_(lpP.props), erros) });
        else {
          var dbp = String(prop_("DB_CORRETORES")).split(",")[0].trim(), bp = ctrTiposDaBase_(dbp);
          var pp = ctrPropsCadastro_("corretorPessoa", V.corretorPessoa, bp.tipos, erros);
          if (!bp.titulo) erros.push("Corretor que vai junto: a base CORRETORES não tem coluna de título");
          else pp[bp.titulo] = ctrValorCadastro_("title", itP.pessoa);
          var tTipoP = bp.tipos[RegrasVenda.chave("TIPO")];
          if (tTipoP && tTipoP.tipo === "select") pp[tTipoP.real] = ctrValorCadastro_("select", "CORRETOR");
          plano.push({ grupo: "corretorPessoa", criarEm: dbp, props: pp });
        }
      }
    }
    if (V.loteamento) {
      if (A.loteamento && A.loteamento.id) {
        plano.push({ grupo: "loteamento", id: A.loteamento.id, props: ctrPropsCadastro_("loteamento", V.loteamento, ctrTiposDaLinha_(A.loteamento.props), erros) });
      } else {
        var chave = ctrTxt_(A.chaveLoteamento).trim();
        if (!chave) return { ok: false, erro: "LOTEAMENTO_SEM_SETOR" };
        /* a 1ª base de DB_LOTEAMENTOS; o SETOR (ou o nome do condomínio) na coluna SETOR se existir, senão no título */
        var dbl = String(prop_("DB_LOTEAMENTOS")).split(",")[0].trim(), bl = ctrTiposDaBase_(dbl);
        var pl = ctrPropsCadastro_("loteamento", V.loteamento, bl.tipos, erros), cs = bl.tipos[RegrasVenda.chave("SETOR")];
        if (cs && (cs.tipo === "rich_text" || cs.tipo === "select" || cs.tipo === "title")) pl[cs.real] = ctrValorCadastro_(cs.tipo, chave);
        else if (bl.titulo) pl[bl.titulo] = ctrValorCadastro_("title", chave);
        else erros.push("Loteamento: a base LOTEAMENTOS não tem coluna de título");
        plano.push({ grupo: "loteamento", criarEm: dbl, props: pl });
      }
    }
    if (erros.length) { ctrLog_(rot + " " + pid + " colunas " + erros.length); return { ok: false, erro: "CAMPOS_INVALIDOS", erros: erros }; }
    for (var i = 0; i < plano.length; i++) {
      var it = plano[i];
      try {
        if (it.criarEm) notion_("POST", "/pages", { parent: { database_id: it.criarEm }, properties: it.props });
        else notion_("PATCH", "/pages/" + it.id, { properties: it.props });
        salvos.push(it.grupo);
      } catch (e) {
        ctrErro_(rot + " " + pid + " gravar " + it.grupo, e);
        return { ok: false, erro: "GRAVACAO_FALHOU", salvos: salvos };
      }
    }
  }
  if (conta) { ctrGravarContaReceb_(p.pageId, conta.valor); salvos.push("conta"); }
  ctrLog_(rot + " " + pid + " salvos " + salvos.join(",") + (plano.some(function (x) { return x.criarEm; }) ? " (com linha nova)" : ""));
  var r = soCadastro ? { ok: true } : gerarPreContrato_(col, sess, p);
  r.salvos = salvos;
  if (naoSalvos.length) r.naoSalvos = naoSalvos;
  if (conta) { try { r.conta = contaRecebEstado_(p.pageId); } catch (e) { ctrErro_(rot + " conta", e); } }
  /* 27/11/2026 (Juliana): o bloco "Pagamento da comissão" seguia dizendo "ainda não tem cadastro" depois de salvar —
     parecia que não tinha salvo. Volta o estado novo do corretor junto. */
  if (salvos.indexOf("corretor") >= 0 || salvos.indexOf("corretorPessoa") >= 0) { try { var ccS = ctrComissaoCorretorEstado_(ctrLerPaginaVenda_(p.pageId)); if (ccS) r.comissaoCorretor = ccS; } catch (e) { ctrErro_(rot + " comissao", e); } }
  return r;
}
