/* Alerta de Mais Controle fora de sincronia com o portal (pedido do diretor, 23/12/2026; PORTAL-API 0291,
   worker/src/reprogramar, ação "sincronia"). "Não é pra acontecer, mas se acontecer, tem que avisar pra não gerar boleto
   errado." Casas Condomínio: faixa acima da lista, selo na coluna MC e aviso no alto do cartão da unidade.
   'alerta' (vermelho) = não gerar boleto; 'conferir' (amarelo) = olhar antes. Se a conferência falhar, a faixa diz isso:
   silêncio nunca vale como "está certo".
   SincroniaUI.carregar(redesenhar, forcar) · .selo(pageId) · .faixa(el, linhas, unidadeDe) · .cartao(el, pageId) */
(function (raiz) {
  "use strict";
  var ESTILO = ".sinc{border-radius:10px;padding:10px 12px;margin:8px 0;font-size:13px;line-height:1.45;border:1.5px solid;min-width:0;overflow-wrap:anywhere}" +
    ".sinc.alerta{background:#FBE1E1;border-color:#C0392B;color:#7d1f1f}.sinc.conferir{background:#FEF5E7;border-color:#D4901C;color:#7a4d0b}" +
    ".sinc b{font-weight:800}.sinc ul{margin:4px 0 0;padding-left:18px}" +
    ".sinc button{font:inherit;font-weight:800;color:inherit;background:transparent;border:1px solid currentColor;border-radius:6px;padding:2px 8px;margin:0 6px 0 0;cursor:pointer}" +
    ".sinc li{margin:4px 0}" +
    ".sinc-mk{display:inline-block;font-size:11px;font-weight:800;border-radius:20px;padding:3px 9px;white-space:nowrap;cursor:pointer;border:0;font-family:inherit}" +
    ".sinc-mk.alerta{background:#C0392B;color:#fff}.sinc-mk.conferir{background:#FDEBC8;color:#7a4d0b}" +
    "@media (max-width:700px){.sinc button,.sinc-mk{min-height:44px;min-width:44px}}";
  var st = { vendas: null, erro: false, lido: 0, lendo: false };
  function e(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function chave(x) { return String(x || "").replace(/-/g, "").toLowerCase(); }
  function estilo() { if (document.getElementById("sinc-css")) return; var s = document.createElement("style"); s.id = "sinc-css"; s.textContent = ESTILO; document.head.appendChild(s); }
  function sessao() { try { return (typeof S !== "undefined" && S && S.token) || ""; } catch (x) { return ""; } }
  async function pedir() {
    var ctl = typeof AbortController === "function" ? new AbortController() : null, tm = ctl ? setTimeout(function () { ctl.abort(); }, 45000) : null;
    try {
      var r = await fetch("/api/reprogramar/sincronia", { method: "POST", cache: "no-store", signal: ctl ? ctl.signal : undefined,
        headers: { "X-Sessao": sessao(), "content-type": "application/json" }, body: "{}" });
      var o = await r.json().catch(function () { return null; });
      return o || { ok: false, erro: "REDE" };
    } catch (x) { return { ok: false, erro: "REDE" }; } finally { if (tm) clearTimeout(tm); }
  }
  async function carregar(redesenhar, forcar) {
    if (st.lendo || (!forcar && st.lido && Date.now() - st.lido < 60000)) return;
    st.lendo = true;
    try {
      var r = await pedir();
      // sem permissão de VENDAS ou servidor sem a função: não há o que mostrar
      if (r && (r.erro === "SEM_PERMISSAO" || r.erro === "NAO_ENCONTRADO" || r.erro === "AREA_DESLIGADA")) return;
      st.erro = !(r && r.ok);
      if (!st.erro) st.vendas = r.vendas || {};
      st.lido = Date.now(); estilo(); if (redesenhar) redesenhar();
    } finally { st.lendo = false; }
  }
  function de(pid) { return (st.vendas && st.vendas[chave(pid)]) || null; }
  function selo(pid) {
    var v = de(pid); if (!v) return "";
    var t = v.motivos.map(function (m) { return m.texto; }).join(" · ");
    return '<button type="button" class="sinc-mk ' + e(v.nivel) + '" data-sinc="' + e(pid) + '" title="' + e(t) + '">' + (v.nivel === "alerta" ? "⚠ NÃO GERAR BOLETO" : "⚠ CONFERIR") + "</button>";
  }
  // a faixa acima da lista: uma linha por unidade, as vermelhas primeiro
  function faixa(el, linhas, unidadeDe) {
    if (!el) return;
    estilo();
    if (st.erro) { el.innerHTML = '<div class="sinc conferir" role="alert"><b>Não consegui conferir o Mais Controle agora.</b> Antes de gerar boleto, confira as parcelas. Toque em Atualizar para tentar de novo.</div>'; return; }
    var com = (linhas || []).map(function (l) { return { id: l.id, un: unidadeDe(l), v: de(l.id) }; }).filter(function (x) { return x.v; })
      .sort(function (a, b) { return (a.v.nivel === "alerta" ? 0 : 1) - (b.v.nivel === "alerta" ? 0 : 1); });
    function bloco(nivel, titulo) {
      var l = com.filter(function (x) { return x.v.nivel === nivel; });
      if (!l.length) return "";
      return '<div class="sinc ' + nivel + '" role="alert"><b>' + titulo + "</b><ul>" + l.map(function (x) {
        return '<li><button type="button" data-sinc="' + e(x.id) + '">Unidade ' + e(x.un) + "</button>" + e(x.v.motivos.map(function (m) { return m.texto; }).join(". ")) + "</li>";
      }).join("") + "</ul></div>";
    }
    el.innerHTML = bloco("alerta", "⚠ Mais Controle diferente do portal: não gere boleto destas unidades") + bloco("conferir", "⚠ Conferir o Mais Controle antes de gerar boleto");
  }
  function cartao(el, pid) {
    if (!el) return;
    estilo();
    var v = de(pid);
    el.innerHTML = !v ? "" : '<div class="sinc ' + e(v.nivel) + '" role="alert"><b>' + (v.nivel === "alerta" ? "⚠ Não gere boleto desta unidade" : "⚠ Confira antes de gerar boleto") + "</b><ul>" +
      v.motivos.map(function (m) { return "<li>" + e(m.texto) + "</li>"; }).join("") + "</ul>" + (v.lido ? "Lido do Mais Controle em " + e(v.lido.slice(8, 10) + "/" + v.lido.slice(5, 7) + " às " + v.lido.slice(11, 16)) + "." : "") + "</div>";
  }
  raiz.SincroniaUI = { carregar: carregar, selo: selo, faixa: faixa, cartao: cartao };
})(window);
