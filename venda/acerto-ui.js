/* Acerto da casa, no topo da aba Recebimentos (casa de rua) — pedido do dono, 22/12/2026. Etapa (a): só leitura.
 * As contas vêm prontas do servidor (PORTAL-API venda/acerto.js); aqui só a tela e o texto do "Copiar resumo".
 * venda-dossie.js chama html(estadoR, uiR) e, no botão, pede recebimentoResumo e mostra texto(...).
 * Repositório público: nenhum dado real. */
(function (raiz) {
  "use strict";
  function esc(v) { return String(v == null ? "" : v).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function moeda(n) {
    if (typeof n !== "number" || !isFinite(n)) return "—";
    return (n < 0 ? "-" : "") + "R$ " + Math.abs(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function data(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
  function linha(rot, valor, cls, nota) {
    return '<div class="ac-l' + (cls ? " " + cls : "") + '"><span>' + esc(rot) + (nota ? " <small>" + esc(nota) + "</small>" : "") +
      "</span><b>" + esc(valor) + "</b></div>";
  }
  function doErp(l, comSituacao) {
    return "<li><span>" + esc(data(l.data) || "sem data") + " · " + esc(moeda(l.valor)) + (l.favorecido ? " · " + esc(l.favorecido) : "") +
      (comSituacao ? " · " + (l.pago ? "paga" : "em aberto") : "") + (l.descricao ? " <small>" + esc(l.descricao) + "</small>" : "") + "</span></li>";
  }
  var CAMPOS = [["titular", "Titular"], ["doc", "CPF/CNPJ"], ["banco", "Banco"], ["pix", "Chave Pix"]];
  function campos(fav) {
    return CAMPOS.map(function (c) {
      return '<label class="dz-campo">' + c[1] + ' <input type="text" autocomplete="off" data-ac-fav="' + c[0] + '" value="' + esc((fav || {})[c[0]] || "") + '"></label>';
    }).join(" ");
  }

  function html(e, u) {
    u = u || {};
    var a = e && e.acerto;
    if (!a) return "";
    var mc = a.mc || {}, h = '<div class="dz-card rec-card ac-card"><div class="dz-linha rec-item"><span class="dz-rot"><b>Acerto da casa</b></span></div>';
    h += linha("Entra", moeda(a.total), "ac-t", "recebido " + moeda(a.recebido) + " · previsto " + moeda(a.previsto));
    (a.entra || []).forEach(function (l) {
      var sit = l.previsto <= 0 ? "recebido" : l.recebido > 0 ? "recebido " + moeda(l.recebido) : "previsto";
      var nota = l.id === "FINANCIAMENTO" || l.id === "FGTS" ? (a.fonteBanco ? "banco · " : "contrato de compra e venda · ") + sit : sit;
      h += linha(l.rotulo, moeda(l.valor), "ac-sub", nota);
    });
    h += linha("− Valor na mão", a.naMao === null ? "não preenchido" : moeda(a.naMao));
    h += linha("− Taxa de avaliação", moeda(a.taxa));
    h += linha("− Abatimentos", moeda(a.abatimentos));
    h += linha("− Já devolvido", a.devolvido === null ? "sem leitura" : moeda(a.devolvido));
    if (a.saldo === null) h += '<div class="dz-aviso">Sem o VALOR NA MÃO nesta casa não dá para calcular o saldo.</div>';
    else if (a.saldo < 0) h += linha("Entrou menos que o valor na mão", moeda(a.saldo), "ac-saldo ac-neg");
    else h += linha("= Saldo a devolver", moeda(a.saldo), "ac-saldo");
    h += linha("Vendedor recebe (na mão + taxa)", moeda(a.vendedorRecebe));
    if (mc.lido) {
      h += linha("A devolver (lançado em aberto)", moeda(a.aDevolver));
      if (a.faltaLancar !== null) h += linha("Falta lançar", moeda(a.faltaLancar));
      if (typeof mc.recebido === "number") h += linha("Recebido no Mais Controle nesta casa", moeda(mc.recebido));
    }
    if ((mc.devolucoes || []).length) h += '<div class="ac-tit">Devoluções no Mais Controle</div><ul class="rec-pags">' + mc.devolucoes.map(function (l) { return doErp(l, true); }).join("") + "</ul>";
    if ((mc.abatimentos || []).length) h += '<div class="ac-tit">Abatimentos pagos (IPVA, multas)</div><ul class="rec-pags">' + mc.abatimentos.map(function (l) { return doErp(l, true); }).join("") + "</ul>";
    if ((mc.semCasa || []).length) h += '<div class="dz-aviso">Sem o número da casa na descrição (não entraram na conta):</div><ul class="rec-pags">' + mc.semCasa.map(function (l) { return doErp(l, true); }).join("") + "</ul>";
    h += '<div class="dz-msg dz-nota">' + (mc.lido ? "Mais Controle lido em " + esc(mc.em) + " (atualiza toda madrugada)." +
      (mc.obraAchada ? "" : " A obra desta casa não foi achada na leitura.") : "Ainda sem a leitura do Mais Controle: o já devolvido não está na conta.") + "</div>";

    h += '<div class="ac-tit">Resumo para o WhatsApp</div><div class="dz-linha rec-form">' + campos(u.fav) +
      '<button type="button" class="bt bt-mini" data-acao="r-resumo"' + (u.ocupado ? " disabled" : "") + ">Copiar resumo</button>" +
      (u.ocupado === "RESUMO" ? " <b>montando…</b>" : "") + "</div>" +
      '<div class="dz-msg dz-nota">Favorecido da devolução: digite se quiser que saia no texto. Nada é gravado.</div>';
    if (u.resumoMsg) h += '<div class="dz-msg">' + esc(u.resumoMsg) + "</div>";
    if (u.resumo) h += '<textarea class="ac-texto" data-ac-texto readonly rows="16">' + esc(u.resumo) + "</textarea>";
    return h + "</div>";
  }

  /* r = recebimentoResumo, a = acerto, itens = itens do recebimentoEstado (datas do sinal), fav = o que foi digitado */
  function texto(r, a, itens, fav) {
    r = r || {}; fav = fav || {};
    var L = ["FINANCIAMENTO HABITACIONAL CAIXA"];
    (r.compradores || []).forEach(function (c) { L.push("Comprador: " + (c.nome || "") + (c.cpf ? " - CPF: " + c.cpf : "")); });
    var v = r.vendedor || {}, doc = String(v.doc || "");
    L.push("Vendedor: " + (v.nome || "") + (doc ? " – " + (doc.replace(/\D/g, "").length === 11 ? "CPF" : "CNPJ") + ": " + doc : ""));
    L.push("", "Endereço: " + (r.endereco || ""), "");
    if (typeof r.valorImovel === "number") L.push("Valor do imóvel " + moeda(r.valorImovel));
    (a.entra || []).forEach(function (l) {
      var t = l.rotulo + " " + moeda(l.valor);
      if (l.id === "SINAL") {
        var it = (itens || []).filter(function (x) { return x.id === "SINAL"; })[0];
        var datas = ((it && it.pagamentos) || []).map(function (p) { return data(p.data); }).filter(Boolean);
        if (datas.length) t += " - pago dia " + datas.join(" e ");
      }
      L.push(t);
    });
    L.push("Total " + moeda(a.total), "");
    var devolver = a.saldo === null ? null : Math.max(0, a.saldo);
    if (a.saldo !== null) {
      var menos = [a.vendedorRecebe].concat(((a.mc || {}).abatimentos || []).map(function (x) { return x.valor; }),
        ((a.mc || {}).devolucoes || []).filter(function (x) { return x.pago; }).map(function (x) { return x.valor; }));
      L.push("Obs: " + moeda(a.total) + menos.map(function (n) { return " – " + moeda(n); }).join("") + " = " +
        (a.saldo < 0 ? moeda(a.saldo) + " (entrou menos que o valor na mão)" : moeda(a.saldo) + " a devolver"), "");
      L.push("VENDEDOR " + moeda(a.naMao) + " + " + moeda(a.taxa).replace("R$ ", "") + " (Taxa da avaliação) = " + moeda(a.vendedorRecebe));
      L.push("CORRETOR/CLIENTE " + moeda(devolver), "");
    }
    /* 23/12 (Morais): campo do favorecido em branco não vira linha */
    [["Titular", fav.titular], ["CPF/CNPJ", fav.doc], ["Banco", fav.banco], ["Chave PIX", fav.pix]].forEach(function (c) {
      var t = String(c[1] || "").trim();
      if (t) L.push(c[0] + ": " + t);
    });
    return L.join("\n").replace(/\n+$/, "");
  }

  if (raiz.document) {
    var st = raiz.document.createElement("style");
    st.textContent = "#pn-body .rec-card.ac-card{border-left-color:var(--azul,#295778)}" +
      ".ac-l{display:flex;justify-content:space-between;gap:10px;padding:3px 0;font-size:13px}.ac-l span{min-width:0}.ac-l b{white-space:nowrap}" +
      ".ac-l small{display:block;font-weight:400;font-size:11px;color:var(--text3,#5a8099)}.ac-sub{padding-left:14px;font-size:12px}.ac-sub b{font-weight:400}" +
      ".ac-t,.ac-saldo{border-top:1px solid var(--border,#b8d0da);margin-top:4px;padding-top:6px;font-weight:700}.ac-saldo{font-size:15px}" +
      ".ac-neg{color:#c0392b}.ac-tit{margin:10px 0 4px;font-size:12px;font-weight:700;color:var(--text3,#5a8099)}" +
      ".ac-card li{overflow-wrap:anywhere}.ac-texto{width:100%;box-sizing:border-box;margin-top:6px;font:12px/1.45 inherit;font-family:inherit}" +
      "@media (max-width:600px){#pn-body .ac-texto{font-size:16px}}";
    raiz.document.head.appendChild(st);
  }
  var api = { html: html, texto: texto };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  raiz.VendaAcerto = api;
})(typeof window !== "undefined" ? window : globalThis);
