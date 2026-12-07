/* 30/10/2026 (pedido do dono): tudo o que se faz no contrato de uma venda fica gravado, com quem fez e quando,
 * na coluna HISTÓRICO DO CONTRATO da linha da venda — "se alguém fizer besteira, a gente sabe quem foi".
 * Funções puras (testes em venda/testes/log-contrato.test.mjs); quem grava é o LogContrato.gs.
 * Uma linha por ação, a mais nova em cima: "30/10/2026 19:21 — login — o que fez: detalhe". */
var LogContratoVenda = (function () {
  var MAX = 40000;   /* ~21 pedaços de 1.900 caracteres no Notion; passando disso caem as linhas mais antigas */
  var DETALHE_MAX = 300;

  function txt(v) { return v === null || v === undefined ? "" : String(v); }
  function curto(v, n) {
    var s = txt(v).replace(/\s+/g, " ").trim();
    return s.length > n ? s.slice(0, n - 1) + "…" : s;
  }
  function preReserva(p) { return txt(p && p.doc).toUpperCase() === "PRE_RESERVA"; }
  function termos(p) { return txt(p && p.doc).toUpperCase() === "TERMOS"; }   /* 18/11: envelope próprio dos termos de confissão */
  function doc(p) { return preReserva(p) ? "o termo de reserva" : "o contrato"; }
  function docDe(p) { return preReserva(p) ? "do termo de reserva" : termos(p) ? "dos termos de confissão" : "do contrato"; }

  /* ação -> function (p, r) { return "o que fez" }. Só ações que GRAVAM alguma coisa na venda;
     leituras (estado, ver PDF, consultar situação) não entram. */
  var ACOES = {
    salvarFluxo: function (p) {
      if (p && p.voltar) return "voltou o fluxo de pagamento ao da proposta" + (txt(p.motivo).trim() ? ": " + curto(p.motivo, DETALHE_MAX) : "");
      var s = "alterou o fluxo de pagamento: " + curto(p && p.motivo, DETALHE_MAX);
      if (txt(p && p.motivoPreco).trim()) s += " | valor da casa: " + curto(p.motivoPreco, DETALHE_MAX);
      return s;
    },
    /* 03/11: só quando o arquivo ficou guardado; nada dos dados do bem */
    lerCrlv: function (p, r) { return r && r.guardado ? "guardou o CRLV da permuta (linha " + ((Number(r.linha) || 0) + 1) + ")" : ""; },
    salvarCondicoesEspeciais: function (p) {
      var t = curto(p && p.texto, DETALHE_MAX);
      return t ? "condições especiais (item 16): " + t : "apagou as condições especiais (item 16)";
    },
    gerarPreContrato: function () { return "gerou o pré-contrato"; },
    aprovarPreContrato: function () { return "gerou o contrato final"; },
    gerarContrato: function () { return "gerou o contrato final"; },
    assinaturaEnviar: function (p) { return "enviou " + doc(p) + " para assinatura na Clicksign"; },
    assinaturaReenviar: function (p) { return "reenviou o link de assinatura " + docDe(p); },
    /* 03/11: só o papel — nunca o e-mail (o histórico fica no Notion e na tela) */
    assinaturaTrocarEmail: function (p, r) { return "trocou o e-mail " + (r && r.papel ? "de " + curto(r.papel, 40) + " " : "") + "na Clicksign " + docDe(p) + " (sem cancelar o envelope)"; },
    /* 01/11: o texto segue a resposta — Descartar rascunho que só atualizou a situação não "cancelou" nada */
    assinaturaCancelar: function (p, r) {
      if (r && r.descartou) return "descartou o rascunho do envelope " + docDe(p) + " na Clicksign";
      if (p && p.descartar === true && r && r.descartou === false)
        return "atualizou a situação (o envelope já estava com os signatários; nada foi descartado)";
      return "cancelou o envelope " + docDe(p) + " na Clicksign";
    },
    escolherTestemunhas: function () { return "escolheu as testemunhas"; },
    /* 18/11/2026 (dono): cada troca de fiadores vira uma linha — só contagem e id do envelope (sem nome) */
    trocarFiadoresGerar: function () { return "gerou os termos de confissão novos para a troca de fiadores"; },
    trocarFiadoresEnviar: function (p, r) {
      if (r && r.jaFeito) return "";
      var n = Number(r && r.cancelados) || 0;
      return "trocou os fiadores: " + (n ? n + (n === 1 ? " termo antigo cancelado" : " termos antigos cancelados") : "nenhum termo antigo em andamento") +
        ", termos novos no envelope " + curto(r && r.envelopeId, 60);
    },
    salvarCamposContrato: function (p) {
      var c = (p && p.campos) || {}, nomes = [];
      for (var g in c) {
        if (c[g] && typeof c[g] === "object" && !Array.isArray(c[g])) for (var k in c[g]) nomes.push(k);
        else nomes.push(g);
      }
      var s = "preencheu campos do contrato" + (nomes.length ? ": " + curto(nomes.join(", "), DETALHE_MAX) : "");
      return p && p.conta !== undefined && p.conta !== null ? s + (nomes.length ? " e a conta de recebimento" : " (conta de recebimento)") : s;
    },
    escolherContaRecebimento: function () { return "escolheu a conta de recebimento"; },
    escolherCorretorContrato: function (p) { return "escolheu quem vai como corretor no contrato" + (p && p.modo ? " (" + ({ CORRETOR: "o corretor", IMOBILIARIA: "a imobiliária", AMBOS: "imobiliária e corretor" }[p.modo] || p.modo) + ")" : ""); },
    /* 27/11/2026: só os nomes das colunas, nunca o nome, o CRECI ou o CPF/CNPJ lidos */
    lerCreciCorretor: function (p, r) {
      var pre = (r && r.preenchidos) || [], dv = ((r && r.divergencias) || []).map(function (x) { return x.coluna; });
      return "subiu o documento do corretor" + (pre.length ? ": preencheu " + curto(pre.join(", "), DETALHE_MAX) : "") + (dv.length ? " (diverge: " + curto(dv.join(", "), 80) + ")" : "");
    },
    mcLancar: function () { return "lançou a venda no Mais Controle"; },
    mcComissaoPix: function (p) { return "cadastrou a chave Pix do corretor" + (p && p.tipo ? " (" + String(p.tipo).slice(0, 12) + ")" : ""); },
    mcComissao: function (p) { return p && p.aplicar ? "lançou a comissão do corretor" : "pediu a prévia da comissão"; },
    gerarVendaCondominio: function () { return "gerou a venda do condomínio"; },
    salvarContaPreReserva: function () { return "gravou a conta de devolução da reserva"; },
    salvarPagamentoPreReserva: function () { return "gravou o valor e a data do pagamento da reserva"; },
    confirmarReservaPaga: function () { return "confirmou ao gerar o contrato que a reserva já foi paga"; },
    salvarConjugePreReserva: function (p) { return p && p.incluir === true ? "incluiu o cônjuge no termo de reserva" : "tirou o cônjuge do termo de reserva"; },
    gerarTermoPreReserva: function () { return "gerou o termo de reserva"; },
    conferirDocumentos: function () { return "pediu a conferência dos documentos pela IA"; },
    confirmarConferencia: function () { return "confirmou um item da conferência dos documentos"; },
    /* 01/11: bloco Fiadores — só os nomes das colunas, nunca o valor (nome/CPF) */
    salvarFiadores: function (p, r) {
      var g = (r && r.gravou) || [];
      return g.length ? "corrigiu fiadores/cônjuge: " + curto(g.join(", "), DETALHE_MAX) : "";
    },
    conjugeEhFiador2: function (p, r) { return (r && r.gravou && r.gravou.length) ? "marcou que o cônjuge do Fiador 1 é o Fiador 2" : ""; },
    conferir: function () { return "marcou o dossiê como conferido"; },
    devolver: function (p) { return "devolveu o dossiê: " + curto(p && p.motivo, DETALHE_MAX); },
    tipoCasa: function (p) { return "mudou o tipo da casa" + (txt(p && p.valor).trim() ? " para " + curto(p.valor, 40) : ""); },
    anexarDocumento: function () { return "anexou um documento"; },
    soltarDocumento: function () { return "tirou um documento"; },
    recebimentoConfirmar: function () { return "confirmou um recebimento"; },
    /* 05/11/2026: aba Recebimentos — só o item, nunca o valor */
    recebimentoRemover: function (p) { return "tirou um pagamento do recebimento" + (txt(p && p.item).trim() && !/^OUTRO:/.test(p.item) ? " (" + curto(p.item, 20) + ")" : ""); },
    recebimentoValor: function (p) { return "mudou o valor esperado de um recebimento" + (txt(p && p.item).trim() && !/^OUTRO/.test(p.item) ? " (" + curto(p.item, 20) + ")" : ""); },
    recebimentoLerContratoFin: function () { return "leu o contrato de financiamento"; },
    recebimentoMC: function () { return "pediu a conferência dos recebimentos no Mais Controle"; }
  };

  /* linha do log, ou "" quando a ação não entra no histórico ou não deu certo */
  function linha(acao, p, r, quem, quando) {
    var f = ACOES[acao];
    if (!f || !r || r.ok !== true) return "";
    var o = txt(f(p || {}, r)).replace(/\s+/g, " ").trim();
    if (!o) return "";
    return txt(quando).trim() + " — " + (curto(quem, 80) || "?") + " — " + o;
  }
  /* põe a linha nova em cima; se passar do limite, caem as mais antigas (linhas inteiras) */
  function juntar(texto, nova) {
    var l = ler(texto);
    if (txt(nova).trim()) l.unshift(txt(nova).trim());
    var s = l.join("\n");
    while (s.length > MAX && l.length > 1) { l.pop(); s = l.join("\n"); }
    return s.slice(0, MAX);
  }
  function ler(texto) {
    return txt(texto).split("\n").map(function (x) { return x.trim(); }).filter(function (x) { return x !== ""; });
  }

  var api = { ACOES: ACOES, MAX: MAX, linha: linha, juntar: juntar, ler: ler };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  return api;
})();
