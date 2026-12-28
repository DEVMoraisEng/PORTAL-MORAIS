/* ===== TIJOLINHO: relatório em PDF (28/12/2026, pedido do Felipe: "ele não gera arquivos PDF... relatórios bem
 * organizados") =====================================================================================================
 * Recebe um relatório já resolvido (títulos, números, tabelas) e devolve o PDF, montado NESTE navegador: nada é
 * enviado para fora e nada fica guardado no servidor. Quem busca os dados é o tijolinho.js, com o acesso da pessoa.
 * Bibliotecas (licença MIT, cópias exatas em lib/, não editar): jsPDF 4.2.1 e jsPDF-AutoTable 5.0.9.
 * Só é carregado quando alguém pede um relatório.
 * ================================================================================================================ */
(function () {
  "use strict";
  if (window.tjRelatorio) return;
  var BASE = (function () { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]*$/, "") : ""; })();
  var AZUL = [41, 87, 120], VERDE = [143, 220, 210], TXT = [26, 51, 71], CINZA = [90, 128, 153], CLARO = [240, 246, 248];
  var _libs = null, _logo = null;

  function script(src) { return new Promise(function (ok, er) { var s = document.createElement("script"); s.src = BASE + src; s.onload = ok; s.onerror = function () { s.remove(); er(new Error("não carregou o gerador de PDF")); }; document.head.appendChild(s); }); }
  function libs() {
    if (!_libs) _libs = script("lib/jspdf.umd.min.js?v=1").then(function () { return script("lib/jspdf.plugin.autotable.min.js?v=1"); });
    _libs.catch(function () { _libs = null; }); return _libs;
  }
  function logo() {
    if (!_logo) _logo = new Promise(function (ok) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = function () { _logo = null; ok(null); }; i.src = BASE + "img/logo.png"; });
    return _logo;
  }
  /* as letras do PDF são as padrão (cobrem todo o português); o que elas não têm vira equivalente ou sai */
  function txt(s) {
    return String(s == null ? "" : s).normalize("NFC").replace(/[→➜➡]/g, "->").replace(/≥/g, ">=").replace(/≤/g, "<=").replace(/[✓✔]/g, "OK").replace(/[−‐‑]/g, "-").replace(/[\u00a0\u2009\u202f]/g, " ")
      .replace(/\*\*/g, "").replace(/\t/g, " ").replace(/[^\n\x20-\x7e\u00a1-\u00ff–—‘’“”•…€]/g, "").replace(/ {2,}/g, " ").trim();
  }
  var DINHEIRO = /VALOR|GASTO|PRE[ÇC]O|OR[ÇC]ADO|REALIZADO|PASSOU|SALDO|ENTRADA|FINANCIADO|SUBS[IÍ]DIO|FGTS|CUSTO|PARCELA|AVALIA[ÇC]|COMISS[AÃ]O|EM ABERTO|JUROS|DESCONTO|LUCRO|VPL|RECEITA|TERRENO/i;
  var NAO_DINHEIRO = /QTD|QUANTIDADE|N[ºO°]|%|LINHAS|OBRAS COM|VEZES|DIAS/i;
  function num(n, casas) { return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: casas, maximumFractionDigits: casas === 0 ? 2 : casas }); }
  function celula(v, col) {
    if (v == null) return "";
    if (typeof v === "number") return !isFinite(v) ? "" : DINHEIRO.test(col) && !NAO_DINHEIRO.test(col) ? "R$ " + num(v, 2) : num(v, 0);
    var s = String(v), m = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}:\d{2}))?/.exec(s);
    if (m && s.length < 32) return m[3] + "/" + m[2] + "/" + m[1] + (m[4] && m[4] !== "00:00" && !/T00:00/.test(s) ? " " + m[4] : "");
    m = /^(\d{4})-(\d{2})$/.exec(s); if (m) return m[2] + "/" + m[1];
    return txt(s);
  }

  /* rel: { titulo, subtitulo, resumo, autor, paisagem, secoes: [{ titulo, texto, indicadores: [{rotulo, valor}],
            tabelas: [{ colunas, linhas, total, nota }], barras: { coluna, itens: [{nome, valor}] } }] } */
  async function montar(rel) {
    await libs();
    var im = await logo(), J = window.jspdf.jsPDF, larga = !!rel.paisagem;
    var d = new J({ orientation: larga ? "landscape" : "portrait", unit: "mm", format: "a4", compress: true, putOnlyUsedFonts: true });
    var W = d.internal.pageSize.getWidth(), A = d.internal.pageSize.getHeight(), M = 14, U = W - 2 * M, FIM = A - 16, y = 14;
    var titulo = txt(rel.titulo) || "Relatório", agora = new Date();
    d.setProperties({ title: titulo, subject: "Relatório do Portal Morais", creator: "Tijolinho, Portal Morais" });
    var cor = function (c) { d.setTextColor(c[0], c[1], c[2]); }, letra = function (t, n) { d.setFont("helvetica", n ? "bold" : "normal"); d.setFontSize(t); };
    var cabe = function (h) { if (y + h > FIM) { d.addPage(); y = 18; } };
    var paragrafo = function (t, tam, c, neg) {
      letra(tam, neg); cor(c); var passo = tam * 0.46;
      String(t).split("\n").forEach(function (p) {
        p = txt(p); if (!p) { y += passo * 0.5; return; }
        var li = /^[-•*]\s+(.*)$/.exec(p), x = M; if (li) { p = li[1]; x = M + 4; }
        d.splitTextToSize(p, U - (x - M)).forEach(function (l, i) { cabe(passo); letra(tam, neg); cor(c); if (li && !i) d.text("•", M + 0.8, y); d.text(l, x, y); y += passo; });
      });
    };

    /* capa: marca, título e de quando é */
    if (im) { try { d.addImage(im, "PNG", M, 9, 21, 21, "logo", "FAST"); } catch (x) {} }
    var x0 = im ? M + 26 : M; letra(17, true); cor(AZUL); var ti = d.splitTextToSize(titulo, W - M - x0).slice(0, 3); y = 16;
    ti.forEach(function (l) { d.text(l, x0, y); y += 7; });
    if (rel.subtitulo) { letra(10.5); cor(TXT); d.splitTextToSize(txt(rel.subtitulo), W - M - x0).slice(0, 2).forEach(function (l) { d.text(l, x0, y); y += 5; }); }
    letra(9); cor(CINZA);
    d.text("Gerado em " + agora.toLocaleDateString("pt-BR") + " às " + agora.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }) + (rel.autor ? " por " + txt(rel.autor) : ""), x0, y);
    y = Math.max(y + 4, 33); d.setDrawColor(VERDE[0], VERDE[1], VERDE[2]); d.setLineWidth(0.9); d.line(M, y, W - M, y); y += 8;
    if (rel.resumo) { paragrafo(rel.resumo, 11, TXT); y += 3; }

    (rel.secoes || []).forEach(function (s) {
      if (s.titulo) { cabe(22); y += 1; letra(13, true); cor(AZUL); d.splitTextToSize(txt(s.titulo), U).forEach(function (l) { d.text(l, M, y); y += 6; }); y += 0.5; }
      if (s.texto) { paragrafo(s.texto, 10.5, TXT); y += 2.5; }
      var ks = s.indicadores || [];
      if (ks.length) {
        var porLinha = Math.min(ks.length, larga ? 5 : 3), lg = (U - (porLinha - 1) * 4) / porLinha;
        if (ks.length === 4 && !larga) { porLinha = 2; lg = (U - 4) / 2; }
        for (var i = 0; i < ks.length; i += porLinha) {
          cabe(20);
          ks.slice(i, i + porLinha).forEach(function (k, n) {
            var x = M + n * (lg + 4); d.setFillColor(CLARO[0], CLARO[1], CLARO[2]); d.roundedRect(x, y, lg, 17, 1.6, 1.6, "F"); d.setFillColor(VERDE[0], VERDE[1], VERDE[2]); d.rect(x, y, 1.3, 17, "F");
            letra(8.5); cor(CINZA); d.text(d.splitTextToSize(txt(k.rotulo), lg - 7)[0] || "", x + 4.5, y + 5.6);
            var v = celula(k.valor, k.rotulo || ""), t = 14; letra(t, true); while (t > 8 && d.getTextWidth(v) > lg - 7) letra(--t, true); cor(TXT); d.text(v, x + 4.5, y + 13);
          });
          y += 20.5;
        }
        y += 1.5;
      }
      var b = s.barras;
      if (b && b.itens && b.itens.length > 1) {
        var its = b.itens.slice(0, 15), mx = its.reduce(function (a, z) { return Math.max(a, z.valor || 0); }, 0);
        if (mx > 0) {
          cabe(Math.min(its.length * 6.2 + 6, FIM - 20)); letra(9); var nl = Math.min(U * 0.36, its.reduce(function (a, z) { return Math.max(a, d.getTextWidth(celula(z.nome, "").slice(0, 60))); }, 0) + 3);
          its.forEach(function (z) {
            cabe(6.2); letra(9); cor(TXT); var nm = celula(z.nome, "") || "(vazio)", corte = nm; while (corte.length > 3 && d.getTextWidth(corte + "…") > nl - 2) corte = corte.slice(0, -1);
            d.text(corte === nm || d.getTextWidth(nm) <= nl - 2 ? nm : corte + "…", M, y + 3.6);
            var bl = Math.max(0.6, (U - nl - 32) * Math.max(0, z.valor || 0) / mx); d.setFillColor(AZUL[0], AZUL[1], AZUL[2]); d.rect(M + nl, y + 0.6, bl, 4.2, "F");
            cor(TXT); d.text(celula(z.valor, b.coluna || ""), M + nl + bl + 1.8, y + 3.8); y += 6.2;
          });
          if (b.itens.length > its.length) { letra(8); cor(CINZA); cabe(4); d.text("O gráfico mostra os " + its.length + " maiores; a tabela tem todos.", M, y + 3); y += 4; }
          y += 4;
        }
      }
      (s.tabelas || []).forEach(function (t) {
        var cols = t.colunas, tipos = cols.map(function (c, i) { var n = 0, o = 0; t.linhas.forEach(function (l) { if (typeof l[i] === "number") n++; else if (l[i] !== "" && l[i] != null) o++; }); return n > 0 && !o; });
        if (!t.linhas.length) { paragrafo("Nenhum registro encontrado.", 10.5, CINZA); y += 3; return; }
        var tam = cols.length > 9 ? 6.8 : cols.length > 6 ? 7.6 : 8.6, est = {}; cols.forEach(function (c, i) { if (tipos[i]) est[i] = { halign: "right" }; });
        cabe(24);
        d.autoTable({ startY: y, margin: { left: M, right: M, top: 16, bottom: 17 }, head: [cols.map(txt)], body: t.linhas.map(function (l) { return cols.map(function (c, i) { return celula(l[i], c); }); }),
          foot: t.total ? [cols.map(function (c, i) { return celula(t.total[i], c); })] : undefined, showFoot: "lastPage", rowPageBreak: "avoid", theme: "striped",
          styles: { font: "helvetica", fontSize: tam, cellPadding: { top: 1.5, bottom: 1.5, left: 1.8, right: 1.8 }, textColor: TXT, overflow: "linebreak", valign: "middle", lineColor: [208, 228, 236], lineWidth: 0.1 },
          headStyles: { fillColor: AZUL, textColor: 255, fontStyle: "bold" }, footStyles: { fillColor: [214, 236, 234], textColor: TXT, fontStyle: "bold" }, alternateRowStyles: { fillColor: CLARO }, columnStyles: est,
          didParseCell: function (h) { if (h.section !== "body" && tipos[h.column.index]) h.cell.styles.halign = "right"; } });
        y = d.lastAutoTable.finalY + 5;
        if (t.nota) { paragrafo(t.nota, 8.5, CINZA); y += 2; }
        y += 2;
      });
      y += 2;
    });

    var n = d.internal.getNumberOfPages();
    for (var p = 1; p <= n; p++) {
      d.setPage(p); letra(8); cor(CINZA); d.setDrawColor(208, 228, 236); d.setLineWidth(0.2); d.line(M, A - 12, W - M, A - 12);
      var pe = "Morais Engenharia e Construção · " + titulo; while (pe.length > 20 && d.getTextWidth(pe) > U - 30) pe = pe.slice(0, -2);
      d.text(pe, M, A - 7.5); d.text("Página " + p + " de " + n, W - M, A - 7.5, { align: "right" });
    }
    return { blob: d.output("blob"), paginas: n };
  }
  window.tjRelatorio = { montar: montar, celula: celula, texto: txt };
})();
