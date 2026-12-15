/* Sirene da esteira da venda na ENTRADA do portal (pedido do Morais, 15/12/2026): quando o Hudson abre a tela inicial (ou
   a Gestão de Vendas, antes de escolher a aba) e há formulário de venda fora das 24 h, o alerta aparece no topo, antes de
   tudo. Só para ele: os outros veem a sirene na aba do Gestor de Vendas (venda/esteira.js). Sem atraso, sem rede, chave
   desligada ou endereço antigo = não aparece nada. "Ver agora" leva à casa (vendas.html?esteira=<venda>). */
(function (raiz) {
  "use strict";
  var HOST = "portal.moraisengenhariaeconstrucao.com", RESPONSAVEL = "HUDSON", CADA = 5 * 60 * 1000;
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  // "Hudson.morais", "HUDSON" ou "Hudson Ferreira" -> HUDSON
  function ehResponsavel(s) {
    var p = function (x) { return String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().split(/[^A-Z]+/)[0]; };
    return !!s && (p(s.usuario) === RESPONSAVEL || p(s.nome) === RESPONSAVEL);
  }
  var LUZ = '<span class="luz" aria-hidden="true"><svg viewBox="0 0 48 48"><g class="giro"><path d="M24 3v7M7.500 9.500l5 5M40.500 9.500l-5 5M2 26h6M40 26h6" stroke="#FFD34D" stroke-width="3.500" stroke-linecap="round"/><path d="M12 36V28a12 12 0 0 1 24 0v8z" fill="#FF5A47"/></g><path d="M24 20a8 8 0 0 0-8 8v5" stroke="#fff" stroke-width="2.500" fill="none" stroke-linecap="round"/><rect x="8" y="36" width="32" height="8" rx="3" fill="#fff"/></svg></span>';
  function faixa(total, casas, link) {
    return '<div class="es-sirene es-entrada" role="alert">' + LUZ + '<div class="tx"><div class="t">' + (total === 1 ? "1 processo de venda em atraso" : total + " processos de venda em atraso") +
      '</div><div class="l">Verifique imediatamente' + (casas.length ? ": " + esc(casas.join(", ")) + (total > casas.length ? " e mais " + (total - casas.length) : "") : "") + '</div></div><a class="es-bt" href="' + esc(link) + '">Ver agora</a></div>';
  }
  var api = { ehResponsavel: ehResponsavel, faixa: faixa };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  async function pedir(token, acao, corpo) {
    var r = await fetch("/api/esteira/" + acao, { method: corpo ? "POST" : "GET", headers: Object.assign({ "X-Sessao": token }, corpo ? { "Content-Type": "application/json" } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined, cache: "no-store", credentials: "same-origin", redirect: "manual" });
    return r.json();
  }
  async function conferir() {
    var alvo = document.getElementById("es-entrada"); if (!alvo) return;
    if (location.hostname !== HOST && !raiz.ESTEIRA_TESTE) return;
    var s = typeof sessao === "function" ? sessao() : null;
    if (!s || !s.token || !ehResponsavel(s)) return;
    try {
      var r = await pedir(s.token, "lista"); if (!r || !r.ok) return;
      var l = r.processos.filter(function (p) { return p.atrasado; }).sort(function (a, b) { return Date.parse(a.venceEm) - Date.parse(b.venceEm); });
      if (!l.length) { alvo.innerHTML = ""; return; }
      var casas = (await Promise.all(l.slice(0, 3).map(function (p) { return pedir(s.token, "ver", { pageId: p.pageId }).then(function (x) { return x && x.ok ? x.casa : ""; }, function () { return ""; }); }))).filter(Boolean);
      alvo.innerHTML = faixa(l.length, casas, "vendas.html?esteira=" + (l.length === 1 ? encodeURIComponent(l[0].pageId) : "1"));
    } catch (e) { /* sem rede: tenta na próxima volta */ }
  }
  conferir();
  setInterval(function () { if (document.visibilityState === "visible") conferir(); }, CADA);
})(typeof window !== "undefined" ? window : this);
