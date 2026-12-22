/* Documentos da proposta lidos no RESERVAR (22/12/2026, Morais). Depois do Reservar, o portal lê cada documento e mostra
   no cartão da proposta o que falta e o que diverge. Só avisa: não impede a reserva nem atrapalha o termo e o Pix.
   Servidor: PORTAL-API /api/venda/docsReserva* (worker/src/venda/docs_reserva.js). Sem a ação ligada, não aparece nada. */
(function (raiz) {
  "use strict";
  var estados = {};   /* pid -> { carregando, rodando, dados, erro } */
  function e(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function desligado() { return /[?&]teste=1\b/.test(location.search) || location.hostname !== "portal.moraisengenhariaeconstrucao.com"; }

  async function chamarVenda(acao, corpo, tempo) {
    var s = typeof raiz.sessao === "function" ? raiz.sessao() : null, ac = new AbortController();
    var t = setTimeout(function () { ac.abort(); }, tempo || 30000);
    try {
      var r = await fetch("/api/venda/" + acao, { method: "POST", cache: "no-store", signal: ac.signal,
        headers: { "Content-Type": "application/json", "X-Sessao": (s && s.token) || "" }, body: JSON.stringify(corpo) });
      return await r.json();
    } catch (x) { return { ok: false, erro: "SEM_CONEXAO" }; } finally { clearTimeout(t); }
  }

  function estilo() {
    if (document.getElementById("docs-res-css")) return;
    var st = document.createElement("style"); st.id = "docs-res-css";
    st.textContent = ".docs-res{margin-top:10px;border:1px solid var(--borda,#c9d3da);border-radius:8px;padding:10px 12px;font-size:13px;overflow-wrap:anywhere}" +
      ".docs-res ul{margin:6px 0 0;padding-left:18px}.docs-res li{margin:3px 0}.docs-res .ruim{color:var(--vermelho,#b42318)}" +
      ".docs-res .bom{color:var(--verde,#1d7a46)}.docs-res .bt{margin-top:8px}@media (max-width:700px){.docs-res .bt{min-height:44px}}";
    document.head.appendChild(st);
  }

  function html(pid) {
    var s = estados[pid]; if (!s || !s.dados && !s.rodando && !s.erro) return "";
    var d = s.dados, h = "<b>Documentos da proposta</b>";
    if (s.erro) h += '<div class="ruim">' + e(s.erro) + "</div>";
    if (d && d.feito) {
      var lidos = d.itens.filter(function (i) { return i.lido; }).length;
      h += s.rodando ? "<div>Lendo " + lidos + " de " + d.itens.length + "…</div>" : '<div style="color:var(--text3,#667)">Lidos em ' + e(d.em) + "</div>";
      var faltas = (d.faltas || []).map(function (f) { return '<li class="ruim">Falta: ' + e(f) + "</li>"; });
      var probs = [], certos = [];
      d.itens.forEach(function (i) {
        if (!i.lido) { if (!s.rodando) probs.push('<li class="ruim">' + e(i.rotulo) + ": não foi lido.</li>"); return; }
        var p = (i.divergencias || []).concat(i.erro ? [i.erro] : []);
        if (p.length) probs.push('<li class="ruim"><b>' + e(i.rotulo) + "</b>: " + p.map(e).join(" ") + "</li>"); else certos.push(i.rotulo);
      });
      if (faltas.length || probs.length) h += "<ul>" + faltas.join("") + probs.join("") + "</ul>";
      else if (!s.rodando) h += '<div class="bom">✓ Nada faltando e nenhuma divergência.</div>';
      if (certos.length) h += '<div class="bom" style="margin-top:6px">✓ Conferem: ' + certos.map(e).join(", ") + "</div>";
    } else if (s.rodando) h += "<div>Vendo o que há anexado…</div>";
    if (!s.rodando) h += '<button type="button" class="bt" data-docs-res="' + e(pid) + '">Ler documentos de novo</button>';
    return h;
  }
  function pintar(pid) {
    var c = document.getElementById("prop-docs");
    if (!c || c.dataset.pid !== pid) return;
    var h = html(pid); c.innerHTML = h; c.hidden = !h;
  }

  async function iniciar(pid) {
    if (desligado() || (estados[pid] && estados[pid].rodando)) return;
    estilo();
    var s = estados[pid] = { rodando: true, dados: null, erro: "" }; pintar(pid);
    var r = await chamarVenda("docsReservaPlano", { pageId: pid }, 45000);
    if (r && r.usarAntigo) { delete estados[pid]; return pintar(pid); }
    if (!r || !r.ok) { s.rodando = false; s.erro = "Não consegui ler os documentos agora."; return pintar(pid); }
    s.dados = r; pintar(pid);
    var fila = r.itens.slice();
    async function uma() {
      var i;
      while ((i = fila.shift())) {
        var x = await chamarVenda("docsReservaLer", { pageId: pid, id: i.id }, 120000);
        i.lido = true; i.divergencias = (x && x.divergencias) || []; i.erro = x && x.ok ? x.erro : "Não consegui ler. Abra o arquivo e confira.";
        pintar(pid);
      }
    }
    await Promise.all([uma(), uma(), uma()]);
    s.rodando = false; pintar(pid);
  }

  async function carregar(pid) {
    var r = await chamarVenda("docsReservaEstado", { pageId: pid }, 20000);
    if (estados[pid] && estados[pid].rodando) return;
    if (r && r.ok && r.feito) estados[pid] = { dados: r, erro: "" }; else delete estados[pid];
    pintar(pid);
  }

  /* bloco do cartão da proposta: o que já se sabe aparece na hora e o guardado no servidor é relido */
  function bloco(p) {
    if (desligado() || !p || !p.id) return "";
    estilo();
    var res = String(p.status || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase() === "RESERVADA";
    if (res && !(estados[p.id] && estados[p.id].rodando)) setTimeout(function () { carregar(p.id); }, 0);
    var h = html(p.id);
    return '<div class="docs-res" id="prop-docs" data-pid="' + e(p.id) + '"' + (h ? "" : " hidden") + ">" + h + "</div>";
  }

  document.addEventListener("click", function (ev) {
    var b = ev.target.closest && ev.target.closest("[data-docs-res]");
    if (b) iniciar(b.getAttribute("data-docs-res"));
  });
  raiz.DocsReservaUI = { bloco: bloco, iniciar: iniciar };
})(window);
