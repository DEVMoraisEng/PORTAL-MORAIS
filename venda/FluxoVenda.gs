/* ---- 29/10/2026: "Alterar fluxo" da venda do condomínio (pedido do diretor; spec 16 em CONTRATOS DE VENDA/DOCUMENTACAO) ----
 * A linha da BANCO DE DADOS VENDAS CONDOMÍNIO ganha a coluna "FLUXO PERSONALIZADO" (texto): a lista livre de
 * pagamentos (FluxoLivre.serializar). Vazia = vale o fluxo do simulador (as gavetas de sempre, que nunca são apagadas).
 * Regras do dono: qualquer pessoa com acesso a Vendas altera; só salva com a soma batendo AO CENTAVO com o valor da casa;
 * motivo obrigatório (e um segundo motivo quando o valor da casa muda). Quem, quando, motivo e o fluxo de antes ficam no
 * histórico (Propriedade FLUXO_HIST_<página>).
 * Etapa 1 (este arquivo): tela, gravação e histórico. Etapa 2: o contrato lê a lista (ContratoVenda.gruposFluxo).
 * Até a etapa 3 o robô do Mais Controle para quando a venda tem fluxo alterado. */
var FLUXO_SINAL_AUT = "SINAL MÍNIMO AUTORIZADO";
var FLUXO_COL = "FLUXO PERSONALIZADO", FLUXO_HIST = "FLUXO_HIST_", FLUXO_HIST_MAX = 8500;
/* dono 29/10: mudar o VALOR DA CASA só Julio Cesar e João Vitor — os logins do portal ficam na Propriedade
   FLUXO_PRECO_USUARIOS (separados por vírgula). Vazia = ninguém muda o valor da casa. */
function fluxoPodePreco_(sess) {
  var u = String((sess && sess.u) || "").trim().toLowerCase();
  return !!u && String(prop_("FLUXO_PRECO_USUARIOS") || "").toLowerCase().split(/[\s,;]+/).indexOf(u) >= 0;
}

/* 01/11/2026 (H6): os nomes de quem muda o valor da casa saem da MESMA Propriedade (login "ana.teste" -> "Ana Teste"),
   para a tela dizer quem procurar sem ter nome nenhum escrito no código. */
function fluxoNomesPreco_() {
  return String(prop_("FLUXO_PRECO_USUARIOS") || "").split(/[\s,;]+/).filter(function (u) { return u; }).map(function (u) {
    return u.split(/[._-]+/).filter(function (x) { return x; }).map(function (x) { return x.charAt(0).toUpperCase() + x.slice(1).toLowerCase(); }).join(" ");
  });
}

/* 30/10 (arquivo 17, item 1): desconto "isentar a comissão" = venda direta, comissão zero. O modelo do advogado ainda
   não tem o texto "sem comissão" (4.1.2 e item 5) — até ele ter, a Propriedade FLUXO_ISENCAO_LIBERADA fica vazia e a
   isenção não salva. Ligar ("1") só depois do modelo com os blocos {{#SEM_COMISSAO}}/{{#COM_COMISSAO}} e do robô do
   Mais Controle lendo "semComissao" (a geração do contrato também confere o bloco no modelo, GerarContrato.gs). */
function fluxoIsencaoLiberada_() { return String(prop_("FLUXO_ISENCAO_LIBERADA") || "").trim() === "1"; }
/* a comissão de hoje (a da linha, ou pela regra do prazo; com o fluxo alterado, sobre o valor dele) e o % da regra */
function fluxoComissao_(pg, pers) {
  try {
    var cond = ctrDadosCondominio_(ctrPorChave_(pg.properties)).condominio;
    cond.valorParaEntrada = ctrValorParaEntrada_(cond.idProposta);
    var co = ContratoVenda.montarCondominio(cond);
    if (pers) co.livre = pers;
    var va = ContratoVenda.valoresCondominio(co);
    return { valor: pers && pers.semComissao ? 0 : (va.comissao || 0), pct: va.pctRegra };
  } catch (e) { ctrErro_("fluxoComissao", e); return { valor: 0, pct: null }; }
}

function fluxoColunaReal_(pg) {
  var k = RegrasVenda.chave(FLUXO_COL);
  for (var n in pg.properties) if (RegrasVenda.chave(n) === k) return n;
  return null;
}
function fluxoTextoDaLinha_(pg) {
  var real = fluxoColunaReal_(pg);
  return real ? ctrTxt_(ctrValor_(pg.properties[real])).trim() : "";
}
function fluxoHist_(pageId) {
  try { var h = JSON.parse(prop_(FLUXO_HIST + ctrIdLimpo_(pageId)) || "[]"); return Array.isArray(h) ? h : []; }
  catch (e) { return []; }
}
/* O que impede alterar agora: "" | código de erro. */
function fluxoTrava_(pg) {
  var v = ctrPorChave_(pg.properties);
  if (ctrTxt_(ctrCampo_(v, "MC - VENDA ID")).trim()) return "FLUXO_VENDA_LANCADA";
  var sit = ctrTxt_(ctrCampo_(v, "ASSINATURA - SITUAÇÃO")).trim().toUpperCase();
  if (sit === "ASSINADO") return "FLUXO_CONTRATO_ASSINADO";
  var env = ctrTxt_(ctrCampo_(v, "ASSINATURA - ENVELOPE ID")).trim();
  if (!ClicksignVenda.podeEnviar(env, sit)) return "FLUXO_ASSINATURA_ABERTA";   /* envelope aberto: cancele antes */
  return "";
}

/* Leve, vai no contratoEstado (sem GET a mais): a tela só precisa saber se mostra o botão e se já foi alterado. */
function fluxoEstado_(pageId, pg) {
  var real = fluxoColunaReal_(pg), hist = fluxoHist_(pageId), ult = hist.length ? hist[hist.length - 1] : {};
  return { coluna: !!real, alterado: !!FluxoLivre.ler(fluxoTextoDaLinha_(pg)), trava: fluxoTrava_(pg),
           por: ctrTxt_(ult.por), em: ctrTxt_(ult.em), alteracoes: hist.length };
}

/* Ação "fluxoEditar": abre o editor — o fluxo atual (personalizado ou o do simulador), o da proposta, a entrega
   e o histórico (sem os fluxos antigos inteiros). */
function fluxoEditar_(col, sess, p) {
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base !== "CONDOMINIO") return { ok: false, erro: "SO_CONDOMINIO" };
  if (!fluxoColunaReal_(pg)) return { ok: false, erro: "COLUNA_FALTANDO", coluna: FLUXO_COL };
  var padrao = fluxoPadrao_(pg), pers = FluxoLivre.ler(fluxoTextoDaLinha_(pg));
  var atual = pers ? { valor: pers.valor, entrega: padrao.entrega, linhas: pers.linhas } : padrao;
  if (pers && pers.semComissao) atual.semComissao = true;
  if (pers && pers.sinalExcecao) atual.sinalExcecao = pers.sinalExcecao;   /* 27/11 (dono) */
  if (pers && pers.fgtsNoSinal) atual.fgtsNoSinal = true;   /* 09/12/2026: "Usar FGTS para abater sinal" marcado nesta venda */
  var pode = fluxoPodePreco_(sess);
  return { ok: true, atual: atual, padrao: padrao, alterado: !!pers, trava: fluxoTrava_(pg), podePreco: pode, quemMudaPreco: fluxoNomesPreco_(),
           /* 30/10: desconto (só quem muda o valor da casa) — a comissão de hoje e se a isenção já vale */
           desconto: pode ? { comissao: fluxoComissao_(pg, pers), isencaoLiberada: fluxoIsencaoLiberada_() } : null,
           historico: fluxoHist_(p.pageId).map(function (h) {
             return { por: ctrTxt_(h.por), em: ctrTxt_(h.em), motivo: ctrTxt_(h.motivo), motivoPreco: ctrTxt_(h.motivoPreco),
                      valor: h.valor, voltou: !!h.voltou, desconto: ctrTxt_(h.desconto) };
           }) };
}
/* O fluxo do simulador como lista (com o excedente do VALOR PARA ENTRADA, como o contrato faz). */
function fluxoPadrao_(pg) {
  var cond = ctrDadosCondominio_(ctrPorChave_(pg.properties)).condominio;
  cond.valorParaEntrada = ctrValorParaEntrada_(cond.idProposta);
  /* 31/10: a pré-reserva paga entra como 1ª parcela do sinal (abatida dele), como no contrato */
  var padrao = FluxoLivre.doPadrao(cond.fluxo, ContratoVenda.excedenteSinal(cond), ContratoVenda.preReservaPaga(cond));
  /* 14/11/2026 (dono): exceção por venda — a coluna SINAL MÍNIMO AUTORIZADO (número) troca o mínimo calculado do sinal.
     Vazia ou sem a coluna = a regra de sempre (FluxoLivre.sinalMinimoCasa). */
  var aut = ctrNum_(ctrCampo_(ctrPorChave_(pg.properties), FLUXO_SINAL_AUT));
  if (aut && aut > 0) padrao.sinalMinimo = aut;
  return padrao;
}

/* Ação "salvarFluxo": p.fluxo = { valor, linhas } | p.voltar = true (volta ao fluxo do simulador); p.motivo;
   p.motivoPreco (obrigatório se o valor da casa mudou). */
function salvarFluxo_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8);
  var motivo = String(p.motivo || "").replace(/\s+/g, " ").trim(), motivoPreco = String(p.motivoPreco || "").replace(/\s+/g, " ").trim();
  if (!motivo || motivo.length > FluxoLivre.MAX_MOTIVO) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Motivo da alteração (de 1 a " + FluxoLivre.MAX_MOTIVO + " caracteres)"] };
  if (motivoPreco.length > FluxoLivre.MAX_MOTIVO) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Motivo da mudança no valor da casa (até " + FluxoLivre.MAX_MOTIVO + " caracteres)"] };
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base !== "CONDOMINIO") return { ok: false, erro: "SO_CONDOMINIO" };
  var real = fluxoColunaReal_(pg);
  if (!real) return { ok: false, erro: "COLUNA_FALTANDO", coluna: FLUXO_COL };
  var trava = fluxoTrava_(pg);
  if (trava) return { ok: false, erro: trava };
  var padrao = fluxoPadrao_(pg), antes = FluxoLivre.ler(fluxoTextoDaLinha_(pg));
  var texto = "", valor = padrao.valor;
  if (!p.voltar) {
    var f = FluxoLivre.normalizar(p.fluxo);
    f.entrega = padrao.entrega;                       /* a entrega das chaves é a da linha, não a da tela */
    f.hoje = (typeof HOJE_VENDA_TESTE_ === "string" ? HOJE_VENDA_TESTE_ : Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd"));   /* 07/11 (dono): nada vence no passado */
    var r = FluxoLivre.validar(f, padrao, antes);   /* 03/11: permuta antiga (só descrição) já gravada continua valendo */
    if (!r.ok) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: r.erros.slice(0, 6) };
    var mudouPreco = Math.round(f.valor * 100) !== Math.round(padrao.valor * 100);
    if (mudouPreco && !fluxoPodePreco_(sess)) return { ok: false, erro: "FLUXO_PRECO_SEM_PERMISSAO" };
    if (mudouPreco && !motivoPreco)
      return { ok: false, erro: "CAMPOS_INVALIDOS", erros: ["Motivo da mudança no valor da casa (" + FluxoLivre.moeda(padrao.valor) + " → " + FluxoLivre.moeda(f.valor) + ")"] };
    /* 30/10: isenção da comissão — só quem muda o valor da casa, e só depois do modelo do contrato pronto */
    if (f.semComissao && !fluxoPodePreco_(sess)) return { ok: false, erro: "FLUXO_PRECO_SEM_PERMISSAO" };
    /* 27/11/2026 (dono): exceção do sinal nova ou trocada — só quem muda o valor da casa */
    if (f.sinalExcecao && !(antes && antes.sinalExcecao === f.sinalExcecao) && !fluxoPodePreco_(sess)) return { ok: false, erro: "FLUXO_PRECO_SEM_PERMISSAO" };
    if (f.semComissao && !(antes && antes.semComissao) && !fluxoIsencaoLiberada_()) return { ok: false, erro: "FLUXO_ISENCAO_AGUARDANDO_MODELO" };
    texto = FluxoLivre.serializar(f);
    valor = f.valor;
  } else if (!antes) {
    return { ok: false, erro: "FLUXO_JA_E_O_DA_PROPOSTA" };
  }
  var props = {};
  props[real] = { rich_text: fluxoPedacos_(texto) };
  notion_("PATCH", "/pages/" + p.pageId, { properties: props });
  /* histórico: o fluxo de ANTES (vazio = o do simulador); passou do tamanho, some o mais antigo depois do 1º */
  var hist = fluxoHist_(p.pageId), item = { por: ctrTxt_(sess && sess.u), em: new Date().toISOString(), motivo: motivo, valor: valor,
                                             antes: antes ? FluxoLivre.serializar(FluxoLivre.semDadosDoBem(antes)) : "" };   /* 03/11: sem CPF/RENAVAM/chassi */
  if (motivoPreco && !p.voltar) item.motivoPreco = motivoPreco;
  var desc = String(p.desconto || "").replace(/\s+/g, " ").trim().slice(0, 200);   /* 30/10: resumo do desconto dado na tela */
  if (desc && !p.voltar) item.desconto = desc;
  if (texto && FluxoLivre.ler(texto).semComissao) item.semComissao = true;
  if (texto && FluxoLivre.ler(texto).sinalExcecao) item.sinalExcecao = FluxoLivre.ler(texto).sinalExcecao;
  if (p.voltar) item.voltou = true;
  hist.push(item);
  while (hist.length > 2 && JSON.stringify(hist).length > FLUXO_HIST_MAX) hist.splice(1, 1);
  /* 03/11: ainda grande (fluxos com permuta): as entradas perdem o "antes", da mais antiga para a mais nova; em último
     caso some a mais antiga — setProperty estoura acima de ~9 KB e o fluxo já foi gravado no Notion */
  for (var ih = 0; ih < hist.length && JSON.stringify(hist).length > FLUXO_HIST_MAX; ih++) if (hist[ih].antes) hist[ih].antes = "";
  while (hist.length > 1 && JSON.stringify(hist).length > FLUXO_HIST_MAX) hist.shift();
  PropertiesService.getScriptProperties().setProperty(FLUXO_HIST + ctrIdLimpo_(p.pageId), JSON.stringify(hist));
  ctrLog_("salvarFluxo " + pid + " por " + (item.por || "?") + (p.voltar ? ": voltou ao fluxo da proposta" : ": " + FluxoLivre.ler(texto).linhas.length + " linhas"));
  return { ok: true, fluxo: fluxoEstado_(p.pageId, { properties: Object.assign({}, pg.properties, (function () {
    var o = {}; o[real] = { type: "rich_text", rich_text: props[real].rich_text.map(function (t) { return { plain_text: t.text.content }; }) }; return o; })()) }) };
}
/* 08/11/2026 (dono): resposta "a reserva já foi paga" ao gerar o contrato. Grava valor e data (salvarPagamentoPreReserva_,
   com as mesmas validações e o histórico) e, se a venda tem fluxo alterado, põe a reserva dentro dele (FluxoLivre.reservaNoFluxo),
   pelo mesmo caminho do Salvar do fluxo: mesmas travas e mesmo histórico. Sem fluxo alterado o abatimento já é automático.
   O que ainda vai ser pago segue a data do fluxo: data anterior a hoje não salva o fluxo (a reserva fica gravada e a tela
   manda abrir o Alterar fluxo). */
function confirmarReservaPaga_(col, sess, p) {
  var rp = salvarPagamentoPreReserva_(col, sess, { pageId: p.pageId, valor: p.valor, data: p.data });
  if (!rp.ok) return rp;
  var pg = ctrLerPaginaVenda_(p.pageId), pers = FluxoLivre.ler(fluxoTextoDaLinha_(pg));
  if (!pers) return rp;
  var hoje = (typeof HOJE_VENDA_TESTE_ === "string" ? HOJE_VENDA_TESTE_ : Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd"));
  var ajuste = FluxoLivre.reservaNoFluxo(pers, { valor: rp.valor, data: rp.dataPagamento }, { assinatura: fluxoPadrao_(pg).assinatura, hoje: hoje });
  if (ajuste.erro) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: [ajuste.erro] };
  if (!ajuste.mudou.length) return rp;
  var novo = JSON.parse(FluxoLivre.serializar(pers));
  novo.linhas = ajuste.linhas;
  var r = salvarFluxo_(col, sess, { pageId: p.pageId, fluxo: novo, motivo: "Reserva paga: " + ajuste.mudou.join("; ") });
  if (!r.ok) { r.reservaGravada = { valor: rp.valor, dataPagamento: rp.dataPagamento, dataLimite: rp.dataLimite, dataLimiteDigitada: rp.dataLimiteDigitada, historico: rp.historico }; return r; }
  rp.fluxo = r.fluxo;
  rp.fluxoMudou = ajuste.mudou;
  return rp;
}
/* 26/11/2026 (financeiro): "gerei a reserva mas o cliente não pagou" — o ✕ da linha "Reserva (paga)" no Alterar fluxo.
   Apaga a DATA PAGAMENTO da reserva (o valor fica, como no cancelamento do termo) com uma linha no histórico; sem data a
   reserva deixa de contar como paga (ContratoVenda.preReservaPaga) e o fluxo da proposta volta com o sinal inteiro. Se a
   venda tem fluxo alterado, tira a linha da reserva dele e o valor volta para a 1ª parcela do sinal (FluxoLivre.reservaNoFluxo
   com valor 0), pelo mesmo caminho do Salvar: mesmas travas e mesmo histórico. Termo ASSINADO não deixa: aí a reserva foi paga. */
function reservaNaoPaga_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8), pg = ctrLerPaginaVenda_(p.pageId), C = PreReservaVenda.COL;
  var sit = "";
  try { sit = assTexto_(pg, assColunas_(pg, assDoc_({ doc: "PRE_RESERVA" })).SITUACAO).toUpperCase(); } catch (e) { sit = ""; }
  if (sit === "ASSINADO") return { ok: false, erro: "RESERVA_TERMO_ASSINADO" };
  var antes = prPagamento_(pg), apagou = false;
  if (antes.data) {
    var props = {};
    props[prCol_(pg, C.DATA_PAGAMENTO)] = propNotion_("date", null);
    var linha = PreReservaVenda.linhaHistorico(antes, { valor: antes.valor, data: "" }, ctrTxt_(sess && sess.u), hoje_("dd/MM/yyyy HH:mm"));
    props[prCol_(pg, C.HISTORICO)] = propNotion_("rich_text",
      PreReservaVenda.juntarHistorico(prTexto_(pg, C.HISTORICO), linha.replace(/: /, ": reserva não paga; ")));
    notion_("PATCH", "/pages/" + p.pageId, { properties: props });
    apagou = true;
  }
  var out = { ok: true, pagamentoApagado: apagou };
  var pgD = apagou ? ctrLerPaginaVenda_(p.pageId) : pg, pers = FluxoLivre.ler(fluxoTextoDaLinha_(pgD));
  if (pers && pers.linhas.some(function (l) { return l.t === "prereserva"; })) {
    var hoje = (typeof HOJE_VENDA_TESTE_ === "string" ? HOJE_VENDA_TESTE_ : Utilities.formatDate(new Date(), "America/Sao_Paulo", "yyyy-MM-dd"));
    var ajuste = FluxoLivre.reservaNoFluxo(pers, { valor: 0, data: "" }, { assinatura: fluxoPadrao_(pgD).assinatura, hoje: hoje });
    if (ajuste.erro) return { ok: false, erro: "CAMPOS_INVALIDOS", erros: [ajuste.erro], pagamentoApagado: apagou };
    var novo = JSON.parse(FluxoLivre.serializar(pers));
    novo.linhas = ajuste.linhas;
    var r = salvarFluxo_(col, sess, { pageId: p.pageId, fluxo: novo, motivo: "Reserva não paga: o valor voltou para o sinal" });
    if (!r.ok) { r.pagamentoApagado = apagou; return r; }
    out.fluxo = r.fluxo;
    out.fluxoMudou = ajuste.mudou;
  }
  ctrLog_("reservaNaoPaga " + pid + (apagou ? " data apagada" : " sem data") + (out.fluxo ? ", fluxo salvo" : "") + " por " + ctrTxt_(sess && sess.u));
  return out;
}
/* rich_text do Notion: até 2000 caracteres por pedaço */
function fluxoPedacos_(s) {
  var out = [];
  for (var i = 0; i < s.length; i += 1900) out.push({ type: "text", text: { content: s.slice(i, i + 1900) } });
  return out;
}

/* ---- 03/11/2026 (dono): "podia ser mais esperto e já adicionar campo para colocar o CRLV" ----
 * Ação "lerCrlv": p.arquivo = { nome, mime, base64 } (foto ou PDF), p.linha = índice da linha de permuta na tela.
 * Uma leitura da IA (PROVEDOR_IA, esquema "crlv"), devolve os campos já limpos (FluxoLivre.crlvDaLeitura) — NÃO grava o
 * fluxo: a tela preenche só os campos vazios e a pessoa confere e salva como sempre. O arquivo fica com a venda na
 * coluna de arquivos "PERMUTA - CRLV" da linha do condomínio, se a coluna existir (sem ela: lê e avisa que não guardou).
 * Mesmas travas do salvarFluxo (o bem só serve para salvar o fluxo). Log só com o começo do id e o resultado. */
var CRLV_COL = "PERMUTA - CRLV";
function crlvColunaReal_(pg) {
  var k = RegrasVenda.chave(CRLV_COL);
  for (var n in pg.properties) if (RegrasVenda.chave(n) === k && (pg.properties[n] || {}).type === "files") return n;
  return null;
}
function lerCrlv_(col, sess, p) {
  var pid = String(p.pageId).slice(0, 8);
  var chk = RegrasVenda.conferirArquivo(p.arquivo);
  if (!chk.ok) return { ok: false, erro: chk.erro };
  var info = {}, pg = ctrLerPaginaVenda_(p.pageId, info);
  if (info.base !== "CONDOMINIO") return { ok: false, erro: "SO_CONDOMINIO" };
  var trava = fluxoTrava_(pg);
  if (trava) { ctrLog_("lerCrlv " + pid + " recusado: " + trava); return { ok: false, erro: trava }; }
  var ia = leitorIA_();
  if (ia.erro) return { ok: false, erro: ia.erro };
  var pedido = ia.leitor.montarPedido("crlv", [p.arquivo], ia.chave, ia.modelo, "");
  if (pedido.erro) return { ok: false, erro: pedido.erro };
  var res;
  try {
    var r = UrlFetchApp.fetch(pedido.url, { method: "post", contentType: "application/json", muteHttpExceptions: true,
                                           headers: pedido.headers, payload: JSON.stringify(pedido.corpo) });
    res = ia.leitor.interpretarResposta(r.getResponseCode(), r.getContentText());
  } catch (e) { res = { ok: false, erro: "LEITURA_FALHOU" }; }
  if (!res.ok) { ctrLog_("lerCrlv " + pid + " " + ia.nome + " falhou: " + res.erro); return { ok: false, erro: res.erro }; }
  var m = FluxoLivre.crlvDaLeitura(res.leitura);
  if (!m.ok) { ctrLog_("lerCrlv " + pid + " " + ia.nome + ": " + m.erro); return { ok: false, erro: m.erro }; }
  var linha = Math.max(0, Math.min(FluxoLivre.MAX_LINHAS, parseInt(p.linha, 10) || 0));
  var ext = p.arquivo.mime === "application/pdf" ? "pdf" : p.arquivo.mime === "image/png" ? "png" : p.arquivo.mime === "image/webp" ? "webp" : "jpg";
  var real = crlvColunaReal_(pg), guardado = false, motivo = "";
  if (!real) motivo = "SEM_COLUNA";
  else {
    try { anexarArquivo_(p.pageId, real, { nome: "CRLV permuta linha " + (linha + 1) + "." + ext, mime: p.arquivo.mime, base64: p.arquivo.base64 }, false); guardado = true; }
    catch (e) { motivo = "UPLOAD_FALHOU"; ctrLog_("lerCrlv " + pid + " upload falhou: " + String(e.message || e).slice(0, 80)); }
  }
  ctrLog_("lerCrlv " + pid + " ok " + ia.nome + " tokens " + res.uso.entrada + "/" + res.uso.saida + (guardado ? " guardado" : " sem guardar (" + motivo + ")"));
  var resp = { ok: true, crlv: m.crlv, guardado: guardado, linha: linha };
  if (motivo) resp.motivo = motivo;
  return resp;
}
