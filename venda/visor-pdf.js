/* 22/12 (dono, no iPhone): "quando abro o fluxo em pdf, nao tem como eu sair depois" + "nao tem como exportar".
   No app instalado na tela inicial, window.open em branco cobre o portal sem botão de fechar. Aqui o documento abre
   POR CIMA da própria tela, com Voltar, e o PDF já sai gerado para compartilhar/salvar. */
(function (raiz) {
  "use strict";
  var LIB = "https://cdnjs.cloudflare.com/ajax/libs/html2pdf.js/0.10.1/html2pdf.bundle.min.js", LARG = 794;
  function abrir(html, nome) {
    nome = String(nome || "Fluxo").replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim().replace(/\.pdf$/i, "") + ".pdf";
    var d = document, velho = d.getElementById("visor-pdf"); if (velho) velho.fechar();
    var v = d.createElement("div"); v.id = "visor-pdf"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true"); v.setAttribute("aria-label", nome);
    v.style.cssText = "position:fixed;inset:0;z-index:100000;display:flex;flex-direction:column;background:#e8eef1";
    var bt = "min-height:44px;padding:8px 10px;border-radius:8px;border:0;font:700 14px system-ui,sans-serif;cursor:pointer;";
    v.innerHTML = '<div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;background:#1e3f58;padding:calc(env(safe-area-inset-top,0px) + 8px) 10px 8px">' +
      '<button type="button" data-v="voltar" style="' + bt + 'background:#fff;color:#1e3f58">← Voltar</button><span style="flex:1"></span>' +
      '<button type="button" data-v="exportar" disabled style="' + bt + 'background:#4cd964;color:#0c3f22">Gerando o PDF…</button>' +
      '<button type="button" data-v="imprimir" style="' + bt + 'background:#fff;color:#1e3f58">Imprimir</button></div>' +
      '<div data-v="rolo" style="flex:1;overflow:auto;-webkit-overflow-scrolling:touch;padding:8px 8px calc(env(safe-area-inset-bottom,0px) + 8px)">' +
      '<div data-v="folha" style="margin:0 auto;overflow:hidden;background:#fff"><iframe title="Documento" style="display:block;border:0;width:' + LARG + 'px;transform-origin:0 0;background:#fff"></iframe></div></div>';
    var q = function (n) { return v.querySelector('[data-v="' + n + '"]'); }, f = v.querySelector("iframe"), rolo = q("rolo"), folha = q("folha"), ex = q("exportar"), blob = null;
    var antes = d.body.style.overflow;
    function ajustar() {
      var doc = f.contentDocument; if (!doc || !doc.body) return;
      var s = Math.min(1, (rolo.clientWidth - 16) / LARG);
      f.style.height = "0px"; var h = doc.documentElement.scrollHeight;
      f.style.height = h + "px"; f.style.transform = "scale(" + s + ")";
      folha.style.width = LARG * s + "px"; folha.style.height = h * s + "px";
    }
    function tecla(e) { if (e.key === "Escape") v.fechar(); }
    v.fechar = function () { v.remove(); d.body.style.overflow = antes; raiz.removeEventListener("resize", ajustar); d.removeEventListener("keydown", tecla); };
    function semPdf() { ex.textContent = "PDF indisponível, use Imprimir"; }
    function gerar() {
      var w = f.contentWindow, doc = f.contentDocument, s = doc.createElement("script");
      s.src = LIB; s.onerror = semPdf;
      s.onload = function () {
        // as opções precisam ser objetos DA JANELA do documento (a lib confere "é Array" e recusa os daqui)
        var op = w.JSON.parse(JSON.stringify({ margin: [8, 0, 10, 0], filename: nome, image: { type: "jpeg", quality: 0.96 },
          html2canvas: { scale: 2, logging: false, useCORS: true, backgroundColor: "#ffffff" }, jsPDF: { unit: "mm", format: "a4", orientation: "portrait" },
          pagebreak: { mode: ["css", "legacy"], avoid: ["tr"] } }));
        w.html2pdf().set(op).from(doc.body).outputPdf("blob")
          .then(function (b) { blob = b; ex.disabled = false; ex.textContent = "Compartilhar PDF"; }, semPdf);
      };
      doc.head.appendChild(s);
    }
    ex.onclick = function () {
      if (!blob) return;
      var arq = new File([blob], nome, { type: "application/pdf" });
      function baixar() {
        var a = d.createElement("a"); a.href = URL.createObjectURL(arq); a.download = nome; d.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(a.href); }, 60000);
      }
      if (raiz.matchMedia("(pointer:coarse)").matches && navigator.canShare && navigator.canShare({ files: [arq] }))
        navigator.share({ files: [arq] }).catch(function (x) { if (!x || x.name !== "AbortError") baixar(); });
      else baixar();
    };
    q("voltar").onclick = function () { v.fechar(); };
    q("imprimir").onclick = function () { try { f.contentWindow.focus(); f.contentWindow.print(); } catch (e) { /* segue pelo PDF */ } };
    f.onload = function () { if (!f.srcdoc) return; ajustar(); gerar(); };
    d.body.appendChild(v); d.body.style.overflow = "hidden";
    f.srcdoc = html;
    raiz.addEventListener("resize", ajustar); d.addEventListener("keydown", tecla);
  }
  raiz.VisorPDF = { abrir: abrir };
})(window);
