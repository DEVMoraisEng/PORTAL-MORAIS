/* Alerta do HyperFlow (24/12/2026, pedido do Felipe). Banner vermelho no topo da Análise de Marketing (data-canal="ipes") e do
   Pós-obra (data-canal="posobra"). Pergunta ao servidor a cada minuto (ação hfAlertaLer); sem alerta, não aparece nada.
   Uso, no fim do <body> da página:  <script src="hf-alerta.js?v=1" data-canal="ipes" defer></script>
   Depende do chamar() do app.js (o mesmo das outras ações). Não tem chave nem dado de cliente. */
(function () {
  "use strict";
  var tag = document.currentScript;
  var CANAL = (tag && tag.getAttribute("data-canal")) || "";
  if (CANAL !== "ipes" && CANAL !== "posobra") return;
  var INTERVALO = 60 * 1000, ESCONDER_MIN = 15;
  var raiz = null, timer = null, ultimo = "";

  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function estilo() {
    if (document.getElementById("hf-alerta-css")) return;
    var s = document.createElement("style"); s.id = "hf-alerta-css";
    s.textContent =
      "#hf-alerta{position:sticky;top:0;z-index:2147483000;background:#b00020;color:#fff;border-bottom:4px solid #ffdd00;box-shadow:0 4px 18px rgba(0,0,0,.45);font:15px/1.45 system-ui,Segoe UI,Arial,sans-serif;padding:14px 18px}" +
      "#hf-alerta .hf-in{max-width:1200px;margin:0 auto;display:flex;gap:14px;align-items:flex-start;flex-wrap:wrap}" +
      "#hf-alerta .hf-ico{font-size:34px;line-height:1;animation:hfpulso 1.1s ease-in-out infinite}" +
      "#hf-alerta .hf-txt{flex:1 1 380px;min-width:0}" +
      "#hf-alerta h2{margin:0 0 4px;font-size:19px;letter-spacing:.2px;color:#fff}" +
      "#hf-alerta .hf-item{margin:0 0 10px}" +
      "#hf-alerta .hf-item p{margin:2px 0}" +
      "#hf-alerta .hf-fazer{background:rgba(0,0,0,.22);border-radius:8px;padding:8px 10px;margin-top:6px}" +
      "#hf-alerta .hf-bt{display:flex;flex-direction:column;gap:8px;min-width:190px}" +
      "#hf-alerta button{cursor:pointer;border:0;border-radius:8px;padding:10px 14px;font:700 14px system-ui,Segoe UI,Arial,sans-serif}" +
      "#hf-alerta .hf-copiar{background:#ffdd00;color:#3a0000}" +
      "#hf-alerta .hf-copiar:hover{background:#fff176}" +
      "#hf-alerta .hf-esc{background:rgba(255,255,255,.16);color:#fff;font-weight:600}" +
      "#hf-alerta details{margin-top:8px;font-size:13px;opacity:.95}" +
      "#hf-alerta summary{cursor:pointer}" +
      "@keyframes hfpulso{0%,100%{transform:scale(1)}50%{transform:scale(1.18)}}" +
      "@media (prefers-reduced-motion:reduce){#hf-alerta .hf-ico{animation:none}}";
    document.head.appendChild(s);
  }
  function chave() { return "hfAlertaEscondido:" + CANAL; }
  function escondido() { try { var t = Number(sessionStorage.getItem(chave()) || 0); return t > Date.now(); } catch (e) { return false; } }
  function copiar(texto, botao) {
    function ok() { botao.textContent = "✔ Copiado! Cole na conversa com o Claude"; setTimeout(function () { botao.textContent = "Copiar para enviar"; }, 4000); }
    function velho() {
      var t = document.createElement("textarea"); t.value = texto; t.style.cssText = "position:fixed;left:-9999px;top:0"; document.body.appendChild(t);
      t.select(); try { document.execCommand("copy"); ok(); } catch (e) { window.prompt("Copie o texto (Ctrl+C) e envie:", texto); } document.body.removeChild(t);
    }
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(texto).then(ok, velho); else velho();
  }
  function hora(iso) { var d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
  function desenhar(r) {
    var alertas = (r && r.alertas) || [];
    if (!alertas.length) { if (raiz) { raiz.remove(); raiz = null; } ultimo = ""; return; }
    var assinatura = JSON.stringify(alertas.map(function (a) { return [a.regra, a.quantos, a.minutos]; })) + escondido();
    if (escondido()) { if (raiz) { raiz.remove(); raiz = null; } ultimo = assinatura; return; }
    if (assinatura === ultimo && raiz) return;
    ultimo = assinatura; estilo();
    if (!raiz) { raiz = document.createElement("div"); raiz.id = "hf-alerta"; raiz.setAttribute("role", "alert"); raiz.setAttribute("aria-live", "assertive"); document.body.insertBefore(raiz, document.body.firstChild); }
    var itens = alertas.map(function (a) {
      return '<div class="hf-item"><h2>' + esc(a.titulo) + "</h2><p>" + esc(a.explicacao) + '</p><p class="hf-fazer"><b>O que fazer agora:</b> ' + esc(a.fazer) + "</p></div>";
    }).join("");
    var hist = (r.historico || []).map(function (h) { return "<li>" + esc(hora(h.desde)) + " até " + esc(hora(h.fechado_em)) + " · " + esc(h.regra) + "</li>"; }).join("");
    raiz.innerHTML = '<div class="hf-in"><div class="hf-ico" aria-hidden="true">⚠️</div><div class="hf-txt">' + itens +
      (hist ? "<details><summary>Alertas anteriores</summary><ul>" + hist + "</ul></details>" : "") + "</div>" +
      '<div class="hf-bt"><button class="hf-copiar" type="button">Copiar para enviar</button>' +
      '<button class="hf-esc" type="button" title="Esconde por ' + ESCONDER_MIN + ' min; se o problema continuar, volta">Esconder por ' + ESCONDER_MIN + " min</button></div></div>";
    raiz.querySelector(".hf-copiar").onclick = function () { copiar(r.relatorio || alertas.map(function (a) { return a.titulo + "\n" + a.explicacao; }).join("\n\n"), this); };
    raiz.querySelector(".hf-esc").onclick = function () { try { sessionStorage.setItem(chave(), String(Date.now() + ESCONDER_MIN * 60000)); } catch (e) { /* segue */ } desenhar(r); };
  }
  function consultar() {
    if (document.hidden || typeof window.chamar !== "function") return;
    if (typeof PUB !== "undefined" && PUB) return; /* link público da Análise de Marketing: sem login, sem alerta */
    var p; try { p = window.chamar({ action: "hfAlertaLer", canal: CANAL }, 20000, false); } catch (e) { return; }
    Promise.resolve(p).then(function (r) { if (r && r.ok) desenhar(r); }, function () { /* sem rede: não pisca nada */ });
  }
  function iniciar() {
    consultar(); timer = setInterval(consultar, INTERVALO);
    document.addEventListener("visibilitychange", function () { if (!document.hidden) consultar(); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(iniciar, 2500); }); else setTimeout(iniciar, 2500);
  window.hfAlertaAgora = consultar; /* para testar no console: hfAlertaAgora() */
})();
