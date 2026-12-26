/* ============ ORÇADO × REALIZADO · aba GESTÃO DE CUSTOS (24/12/2026) ============
   Pedido do dono: "aquela automação do orçado e realizado... só apresenta os insumos. Tem custo que não é
   um insumo em si, ele só é apropriado... o orçado e realizado fica incompleto. Quero que fique realmente
   completo, com todas as etapas" + "melhore a parte de análise, porque tá bem cruzona".

   O QUE É: a mesma conta da aba "Gestão de custos" do Mais Controle (Obras > Gestão), obra por obra e etapa
   por etapa: Custo Orçado, Custo Realizado, Saldo, % e Evolução Física, abertos em mão de obra, material,
   equipamento e outros, mais a linha "Custos sem apropriação".
   DE ONDE VEM: dist/analise/analise_custos.json, publicado pelo robô do OR-ADO-REALIZADO (src/custos.py) na
   mesma rodada dos insumos. Só totais por etapa e por obra: nenhum dado de cliente.
   25/12/2026 (dono): "acho que você pode juntar tudo numa aba só" e "não queria ver pelo tipo mão de obra, material,
   equipamento; queria ver as subetapas, e dentro delas os insumos ou composições estourados, e dentro da composição os
   insumos dela". Então: (1) "Todos os Insumos" deixou de ser aba e virou o botão "Por insumo" daqui; (2) a etapa abre em
   subetapa > composição > insumo. A conta do orçamento por dentro está em custos-arvore.js (leia lá o porquê de o
   realizado da subetapa ser distribuído: o Mais Controle só registra gasto por etapa).
   COMO ENTRA NA TELA: este arquivo cria a aba e a seção sozinho (o analise.html só o carrega) e embrulha o
   trocarTab() de lá. As outras abas continuam iguais: elas são o relatório de INSUMOS. */
(function () {
  "use strict";
  if (window.__custosAba) return; window.__custosAba = 1;

  var ARQ = "dist/analise/analise_custos.json";
  var D = null, POR_ID = {}, INS = {}, carregando = null, ABERTA = "", ORD = { col: "saldo", dir: 1 }, FILTRO = "", BUSCA = "", EXP = {}, VER = "obras", SO_EST = false, ARV = null;

  var brl = function (v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); };
  var brl0 = function (v) { return (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL", maximumFractionDigits: 0 }); };
  var e = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var pct = function (real, orc) { return orc > 0 ? real / orc * 100 : (real > 0 ? Infinity : 0); };
  var pctTxt = function (p) { return p === Infinity ? "sem orçado" : (Number(p) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%"; };
  var el = function (id) { return document.getElementById(id); };

  /* ------------------------------ estilo ------------------------------ */
  function estilo() {
    if (el("cg-css")) return;
    var s = document.createElement("style"); s.id = "cg-css";
    s.textContent = [
      ".tab .cg-novo{display:inline-block;margin-left:6px;font-size:9px;font-weight:800;letter-spacing:.4px;padding:2px 6px;border-radius:20px;background:var(--azul-esc);color:#fff;vertical-align:middle}",
      ":is(#tab-custos,#tab-obra) .cg-nota{font-size:13px;color:var(--text3);margin:-4px 0 16px;line-height:1.5}",
      ":is(#tab-custos,#tab-obra) .cg-kpis2{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:13px;margin:-8px 0 22px}",
      ":is(#tab-custos,#tab-obra) .cg-mini{min-width:0;background:var(--sup);border:1px solid var(--border2);border-radius:12px;padding:12px 14px}",
      ":is(#tab-custos,#tab-obra) .cg-mini .lab{font-size:10px;letter-spacing:.4px;text-transform:uppercase;color:var(--text3);font-weight:700}",
      ":is(#tab-custos,#tab-obra) .cg-mini .v{font-size:17px;font-weight:800;color:var(--azul-esc);margin-top:5px;overflow-wrap:anywhere}",
      ":is(#tab-custos,#tab-obra) .cg-mini .s{font-size:11px;color:var(--text4);margin-top:3px}",
      ":is(#tab-custos,#tab-obra) .cg-bar{position:relative;height:9px;border-radius:9px;background:rgba(90,128,153,.22);overflow:hidden;min-width:70px}",
      ":is(#tab-custos,#tab-obra) .cg-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:9px;background:var(--verde-esc)}",
      ":is(#tab-custos,#tab-obra) .cg-bar i.at{background:var(--laranja)}:is(#tab-custos,#tab-obra) .cg-bar i.es{background:var(--vermelho)}",
      ":is(#tab-custos,#tab-obra) .cg-bar b{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--azul-esc)}",
      ":is(#tab-custos,#tab-obra) .cg-pc{display:flex;align-items:center;gap:8px;justify-content:flex-end}:is(#tab-custos,#tab-obra) .cg-pc span{min-width:52px;text-align:right;font-variant-numeric:tabular-nums}",
      ":is(#tab-custos,#tab-obra) .cg-filtros{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:14px}",
      ":is(#tab-custos,#tab-obra) .cg-filtros .fcampo{min-width:200px;flex:1 1 220px}:is(#tab-custos,#tab-obra) .cg-filtros input,:is(#tab-custos,#tab-obra) .cg-filtros select{font-size:16px;min-height:44px}",
      ":is(#tab-custos,#tab-obra) tr.cg-l{cursor:pointer}:is(#tab-custos,#tab-obra) tr.cg-l:hover td{background:var(--bg3)}",
      ":is(#tab-custos,#tab-obra) tr.cg-sub td{background:var(--bg3);font-size:12px;color:var(--text3)}:is(#tab-custos,#tab-obra) tr.cg-sub td:first-child{padding-left:38px}",
      ":is(#tab-custos,#tab-obra) tr.cg-fora td{font-style:italic}:is(#tab-custos,#tab-obra) tr.cg-tot td{font-weight:800;border-top:2px solid var(--border)}",
      ":is(#tab-custos,#tab-obra) td.cg-neg{color:var(--vermelho);font-weight:700}:is(#tab-custos,#tab-obra) td.cg-pos{color:var(--verde-esc);font-weight:600}",
      ":is(#tab-custos,#tab-obra) .cg-seta{display:inline-block;width:18px;color:var(--text3);font-size:11px}",
      ":is(#tab-custos,#tab-obra) .cg-tag{display:inline-block;font-size:10px;font-weight:800;padding:2px 7px;border-radius:20px;margin-left:6px;vertical-align:middle;white-space:nowrap}",
      ":is(#tab-custos,#tab-obra) .cg-tag.v{background:rgba(192,57,43,.14);color:var(--vermelho)}:is(#tab-custos,#tab-obra) .cg-tag.l{background:rgba(212,106,26,.16);color:var(--laranja)}:is(#tab-custos,#tab-obra) .cg-tag.c{background:rgba(90,128,153,.18);color:var(--text3)}",
      ":is(#tab-custos,#tab-obra) .cg-volta{min-height:44px;padding:0 16px;border-radius:9px;border:2px solid var(--border);background:var(--sup);color:var(--azul-esc);font-weight:800;font-size:13px;cursor:pointer}",
      ":is(#tab-custos,#tab-obra) .cg-volta:hover{border-color:var(--azul)}",
      ":is(#tab-custos,#tab-obra) .cg-avisos{display:grid;gap:8px;margin:0 0 18px}",
      ":is(#tab-custos,#tab-obra) .cg-aviso{border-left:4px solid var(--laranja);background:var(--sup);border-radius:8px;padding:10px 14px;font-size:13px;line-height:1.45;border-top:1px solid var(--border2);border-right:1px solid var(--border2);border-bottom:1px solid var(--border2)}",
      ":is(#tab-custos,#tab-obra) .cg-aviso.v{border-left-color:var(--vermelho)}:is(#tab-custos,#tab-obra) .cg-aviso.ok{border-left-color:var(--verde-esc)}",
      ":is(#tab-custos,#tab-obra) .cg-cab{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-bottom:14px}:is(#tab-custos,#tab-obra) .cg-cab h3{margin:0;font-size:20px;color:var(--azul-esc);flex:1 1 240px;overflow-wrap:anywhere}",
      ":is(#tab-custos,#tab-obra) .cg-seg{display:inline-flex;gap:4px;padding:4px;border-radius:12px;background:var(--bg3);border:1px solid var(--border2);margin:0 0 16px;max-width:100%}",
      ":is(#tab-custos,#tab-obra) .cg-seg button{min-height:44px;padding:0 18px;border:0;border-radius:9px;background:transparent;color:var(--text2,var(--text3));font-weight:800;font-size:14px;cursor:pointer}:is(#tab-custos,#tab-obra) .cg-seg button.on{background:var(--azul-esc);color:#fff}",
      /* 25/12/2026 (dono: "melhora as separações, fica tudo muito embolado"): cada nível com fundo, linha-guia e etiqueta próprios */
      "#cg-tet.tbl-wrap{max-height:78vh}#cg-tet table{border-collapse:separate;border-spacing:0}",
      "#cg-tet tbody td{border-left:0;border-right:0;border-top:0;border-bottom:1px solid var(--border2);padding-top:11px;padding-bottom:11px;vertical-align:middle;background:var(--sup)}",
      "#cg-tet td.cg-nome{position:relative;white-space:normal;min-width:300px;max-width:560px;font-size:13px}",
      "#cg-tet .cg-li{display:flex;align-items:flex-start;gap:10px}#cg-tet .cg-li>div{min-width:0;flex:1 1 auto;line-height:1.4;overflow-wrap:anywhere}",
      "#cg-tet .cg-seta{flex:0 0 22px;width:22px;height:22px;line-height:22px;text-align:center;border-radius:6px;font-size:10px}#cg-tet .cg-seta.b{background:rgba(90,128,153,.24);color:var(--text)}#cg-tet .cg-nm{margin-right:8px}#cg-tet .cg-tag{margin-left:0}",
      "html[data-tema=escuro] #cg-tet td.cg-neg{color:#ff8b7e}html[data-tema=escuro] #cg-tet td.cg-pos{color:#55d392}html[data-tema=escuro] #cg-tet .cg-tag.v{background:rgba(255,120,105,.2);color:#ffa59b}html[data-tema=escuro] #cg-tet .cg-t.S{color:#6db7ee}html[data-tema=escuro] #cg-tet .cg-t.C{color:#c79bea}html[data-tema=escuro] #cg-tet tbody td{border-bottom-color:rgba(150,185,210,.2)}html[data-tema=escuro] #cg-tet .cg-bar i:not(.es):not(.at){background:#35b877}html[data-tema=escuro] #cg-tet tr.cg-e.ab td{border-bottom-color:#4b93bd}html[data-tema=escuro] #cg-tet tr.cg-e.ab td:first-child{box-shadow:inset 5px 0 0 #4b93bd}",
      "#cg-tet .cg-q{display:block;font-size:12px;color:var(--text3);font-weight:400;margin-top:3px}",
      "#cg-tet .cg-t{display:block;width:max-content;font-size:10px;font-weight:800;letter-spacing:.5px;text-transform:uppercase;margin-bottom:2px}",
      "#cg-tet .cg-t.S{color:#2f80c2}#cg-tet .cg-t.C{color:#9a62c9}#cg-tet .cg-t.I{color:var(--text3)}",
      "#cg-tet .cg-g{position:absolute;top:0;bottom:-1px;width:2px;background:rgba(90,128,153,.4)}#cg-tet .cg-g.S{background:#2f80c2}#cg-tet .cg-g.C{background:#9a62c9}",
      "#cg-tet tr.cg-e td{border-top:8px solid var(--bg);padding-top:14px;padding-bottom:14px;font-size:14.5px;font-weight:700}#cg-tet tr.cg-e td.cg-nome{font-size:15px}",
      "#cg-tet tr.cg-e.ab td{background:linear-gradient(rgba(58,124,165,.22),rgba(58,124,165,.22)),var(--sup);border-bottom:2px solid var(--azul)}#cg-tet tr.cg-e.ab td:first-child{box-shadow:inset 5px 0 0 var(--azul)}",
      "#cg-tet tr.cg-n1 td{font-size:13.5px;background:linear-gradient(rgba(90,128,153,.13),rgba(90,128,153,.13)),var(--sup)}#cg-tet tr.cg-n2 td{font-size:13px;background:linear-gradient(rgba(90,128,153,.06),rgba(90,128,153,.06)),var(--sup)}#cg-tet tr.cg-n3 td{font-size:12.5px}",
      "#cg-tet tr.cg-n1.ab .cg-nm{font-weight:700}#cg-tet tr.cg-l:hover td{background:linear-gradient(rgba(58,124,165,.3),rgba(58,124,165,.3)),var(--sup)}",
      "#cg-tet mark{background:#ffd54a;color:#1a2b38;border-radius:3px;padding:0 1px}:is(#tab-custos,#tab-obra) .cg-bq{display:flex;flex-wrap:wrap;gap:12px 22px;align-items:flex-end;margin-bottom:14px}:is(#tab-custos,#tab-obra) .cg-bq .fcampo{flex:1 1 260px;max-width:460px;min-width:0}:is(#tab-custos,#tab-obra) .cg-bq input[type=search]{width:100%;font-size:16px;min-height:44px}#cg-ach{font-size:13px;color:var(--text3);min-height:44px;display:inline-flex;align-items:center}",
      "#cg-tet tr.cg-tot td{border-top:3px solid var(--azul);font-size:15px}",
      ":is(#tab-custos,#tab-obra) .cg-so{display:inline-flex;align-items:center;gap:8px;min-height:44px;font-size:14px;font-weight:700;color:var(--azul-esc);cursor:pointer}:is(#tab-custos,#tab-obra) .cg-so input{width:20px;height:20px}",
      ":is(#tab-custos,#tab-obra) .cg-leg{font-size:11px;color:var(--text3);margin-top:10px;line-height:1.5}",
      "html[data-tema=escuro] :is(#tab-custos,#tab-obra) td.cg-neg{color:#ff8b7e}html[data-tema=escuro] :is(#tab-custos,#tab-obra) td.cg-pos{color:#55d392}html[data-tema=escuro] :is(#tab-custos,#tab-obra) .cg-cab h3{color:#8fd8d2}html[data-tema=escuro] :is(#tab-custos,#tab-obra) .cg-so{color:#8fd8d2}html[data-tema=escuro] :is(#tab-custos,#tab-obra) .cg-tag.v{background:rgba(255,120,105,.2);color:#ffa59b}html[data-tema=escuro] :is(#tab-custos,#tab-obra) .cg-tag.l{color:#ffb27a}#tab-obra .filtros .bt{min-height:44px}",
      /* 25/12/2026 (dono: "põe as divisórias naquele verde do site, talvez um pouco mais claro/opaco") */
      "#cg-tet{--cg-dv:rgba(42,157,92,.38);--cg-dg:rgba(42,157,92,.55);--cg-df:#2a9d5c}html[data-tema=escuro] #cg-tet{--cg-dv:rgba(125,226,154,.34);--cg-dg:rgba(125,226,154,.55);--cg-df:#6fd08c}",
      "#cg-tet tbody tr td,html[data-tema=escuro] #cg-tet tbody tr td{border-bottom-color:var(--cg-dv)}#cg-tet .cg-g,#cg-tet .cg-g.S,#cg-tet .cg-g.C{width:0;background:none;border-left:2px solid var(--cg-dg)}",
      "#cg-tet tbody tr.cg-e.ab td,html[data-tema=escuro] #cg-tet tbody tr.cg-e.ab td{border-bottom-color:var(--cg-df)}#cg-tet tbody tr.cg-e.ab td:first-child,html[data-tema=escuro] #cg-tet tbody tr.cg-e.ab td:first-child{box-shadow:inset 5px 0 0 var(--cg-df)}#cg-tet tbody tr.cg-tot td{border-top-color:var(--cg-df)}",
      "@media(max-width:900px){:is(#tab-custos,#tab-obra) .cg-kpis2{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      "@media(max-width:520px){:is(#tab-custos,#tab-obra) .cg-kpis2{grid-template-columns:1fr}:is(#tab-custos,#tab-obra) .cg-volta{width:100%}}"
    ].join("\n");
    document.head.appendChild(s);
  }

  /* ------------------------------ dados ------------------------------ */
  function obraCalc(o) {
    var c = D.cols, iT = c.indexOf("orc_total"), iR = c.indexOf("real_total"), iE = c.indexOf("evolucao");
    var acima = 0, foraOrc = 0, frente = 0, temEvol = false;
    o.etapas.forEach(function (t) {
      var orc = t[iT], real = t[iR], ev = t[iE];
      if (ev > 0) temEvol = true;
      if (o.sem_real_etapas) return;          /* o robô não conseguiu o realizado por etapa desta obra: só o total vale */
      if (orc > 0 && real > orc + 0.5) acima++;
      if (!(orc > 0) && real > 0.5) foraOrc++;
      if (ev > 0 && ev < 100 && orc > 0 && real / orc * 100 - ev >= 20) frente++;
    });
    o._saldo = (o.orcado || 0) - (o.realizado || 0);
    o._pct = pct(o.realizado || 0, o.orcado || 0);
    o._acima = acima; o._foraOrc = foraOrc; o._frente = frente; o._temEvol = temEvol;
    o._sem = o.sem_apropriacao ? (o.sem_apropriacao.total || 0) : 0;
    var ins = INS[o.obra_id];
    o._ins = ins ? (Number(ins.total_realizado) || 0) : null;
    o._foraIns = o._ins === null ? null : (o.realizado || 0) - o._ins;
    return o;
  }
  function carregar() {
    if (D) return Promise.resolve(D);
    if (carregando) return carregando;
    var hora = new Date().toISOString().slice(0, 13);
    carregando = (window.arquivoAnalise ? window.arquivoAnalise("analise_custos.json") : fetch(ARQ + "?h=" + hora, { cache: "no-cache" })).then(function (r) {
      if (!r.ok) throw new Error("HTTP " + r.status);
      return r.json();
    }).then(function (j) {
      if (!j || j.ok === false || !Array.isArray(j.obras) || !Array.isArray(j.cols)) throw new Error("formato");
      D = j; INS = {};
      try { (typeof OBRAS !== "undefined" && Array.isArray(OBRAS) ? OBRAS : []).forEach(function (x) { if (x && x.obra_id) INS[x.obra_id] = x; }); } catch (x) {}
      D.obras.forEach(function (o) { POR_ID[o.obra_id || o.obra_nome] = obraCalc(o); });
      return D;
    }).catch(function (err) { carregando = null; throw err; });
    return carregando;
  }

  /* ------------------------------ pedaços de tela ------------------------------ */
  function barra(p, evol) {
    var w = p === Infinity ? 100 : Math.max(0, Math.min(100, p)), cls = p > 100.05 ? "es" : (p >= 90 ? "at" : "");
    var marca = evol > 0 ? '<b style="left:' + Math.min(100, evol) + '%" title="Evolução física: ' + pctTxt(evol) + '"></b>' : "";
    return '<div class="cg-pc"><span>' + pctTxt(p) + '</span><div class="cg-bar" style="flex:0 0 90px"><i class="' + cls + '" style="width:' + w + '%"></i>' + marca + "</div></div>";
  }
  function saldoTd(v, negrito) {
    var t = (v < 0 ? "− " : "") + brl(Math.abs(v));
    return '<td class="num ' + (v < -0.005 ? "cg-neg" : (v > 0.005 ? "cg-pos" : "")) + '">' + (negrito ? "<b>" + t + "</b>" : t) + "</td>";
  }
  function kpi(lab, val, sub, cls, hero) {
    return '<div class="kpi' + (hero ? " hero" : "") + '"><div class="lab">' + lab + '</div><div class="val ' + (cls || "") + '">' + val + "</div>" + (sub ? '<div class="sub">' + sub + "</div>" : "") + "</div>";
  }
  function mini(lab, v, s) { return '<div class="cg-mini"><div class="lab">' + lab + '</div><div class="v">' + v + '</div><div class="s">' + (s || "") + "</div></div>"; }

  /* 25/12: Por obra | Por insumo, no alto da aba */
  function seletor() {
    return '<div class="cg-seg" role="group" aria-label="Como ver os custos"><button type="button" data-cgver="obras" class="' + (VER === "obras" ? "on" : "") + '">Por obra e etapa</button><button type="button" data-cgver="insumos" class="' + (VER === "insumos" ? "on" : "") + '">Por insumo</button></div>';
  }
  function mostrarInsumos(on) {
    var s = el("tab-insumos"), vb = el("visao-bar"); if (!s) return;
    s.classList.toggle("hide", !on); el("cg-corpo").classList.toggle("hide", on); el("cg-topo").innerHTML = ABERTA && !on ? "" : seletor();
    if (vb) vb.style.display = on ? "" : "none";
    if (on && typeof carregarInsumos === "function") carregarInsumos();
  }

  /* ------------------------------ visão de todas as obras ------------------------------ */
  var COLS = [["obra_nome", "Obra", 0], ["orcado", "Custo orçado", 1], ["realizado", "Custo realizado", 1], ["_saldo", "Saldo", 1], ["_pct", "% realizado", 1], ["evolucao", "Evolução física", 1], ["_foraIns", "Fora dos insumos", 1], ["_sem", "Sem apropriação", 1]];
  function filtradas() {
    var b = BUSCA.trim().toLowerCase();
    var l = D.obras.filter(function (o) {
      if (b && String(o.obra_nome || "").toLowerCase().indexOf(b) < 0) return false;
      if (FILTRO === "acima") return o._saldo < -0.5;
      if (FILTRO === "quase") return o._saldo >= -0.5 && o._pct >= 90 && o._pct !== Infinity;
      if (FILTRO === "sem") return Math.abs(o._sem) > 0.5;
      if (FILTRO === "fora") return o._foraOrc > 0;
      if (FILTRO === "frente") return o._frente > 0;
      if (FILTRO === "etapas") return o._acima > 0;
      return true;
    });
    var c = ORD.col, d = ORD.dir;
    l.sort(function (x, y) {
      var a = x[c], bb = y[c];
      if (c === "obra_nome") return d * String(a || "").localeCompare(String(bb || ""), "pt-BR", { numeric: true });
      a = a === null || a === undefined ? -Infinity : a; bb = bb === null || bb === undefined ? -Infinity : bb;
      return d * ((a > bb) - (a < bb));
    });
    return l;
  }
  function tabelaObras() {
    var l = filtradas();
    if (!l.length) return '<div class="vazio">Nenhuma obra com esse filtro.</div>';
    var h = "<table><thead><tr>" + COLS.map(function (c) {
      var on = ORD.col === c[0];
      return '<th class="' + (c[2] ? "col-num " : "") + (on ? (ORD.dir > 0 ? "sortA" : "sortD") : "") + '" data-cgord="' + c[0] + '" style="cursor:pointer">' + c[1] + ' <span class="arr">' + (on ? (ORD.dir > 0 ? "▲" : "▼") : "↕") + "</span></th>";
    }).join("") + "</tr></thead><tbody>";
    var t = { o: 0, r: 0, s: 0, f: 0, temF: false };
    l.forEach(function (o) {
      t.o += o.orcado || 0; t.r += o.realizado || 0; t.s += o._sem || 0; if (o._foraIns !== null) { t.f += o._foraIns; t.temF = true; }
      var tags = (o._saldo < -0.5 ? '<span class="cg-tag v">acima do orçado</span>' : "") + (o._acima ? '<span class="cg-tag l">' + o._acima + (o._acima > 1 ? " etapas estouradas" : " etapa estourada") + "</span>" : "") + (o._foraOrc ? '<span class="cg-tag c">custo fora do orçamento</span>' : "");
      h += '<tr class="cg-l" data-cgobra="' + e(o.obra_id || o.obra_nome) + '" title="Abrir as etapas desta obra"><td class="insumo"><b>' + e(o.obra_nome) + "</b>" + tags + '</td><td class="num">' + brl(o.orcado) + '</td><td class="num">' + brl(o.realizado) + "</td>" + saldoTd(o._saldo) +
        '<td class="num">' + barra(o._pct, o.evolucao) + '</td><td class="num">' + (o._temEvol ? pctTxt(o.evolucao) : '<span style="color:var(--text4)">—</span>') + '</td><td class="num">' + (o._foraIns === null ? "—" : brl(o._foraIns)) + '</td><td class="num">' + (Math.abs(o._sem) > 0.5 ? brl(o._sem) : "—") + "</td></tr>";
    });
    h += '<tr class="cg-tot"><td>Total (' + l.length + (l.length === 1 ? " obra" : " obras") + ')</td><td class="num">' + brl(t.o) + '</td><td class="num">' + brl(t.r) + "</td>" + saldoTd(t.o - t.r, true) + '<td class="num">' + barra(pct(t.r, t.o), 0) + '</td><td></td><td class="num">' + (t.temF ? brl(t.f) : "—") + '</td><td class="num">' + brl(t.s) + "</td></tr>";
    return h + "</tbody></table>";
  }
  function pintarGeral() {
    var o = D.obras, tot = { orc: 0, real: 0, sem: 0, nSem: 0, acima: 0, ins: 0, temIns: false, pago: 0, etapasAcima: 0, estoque: 0 };
    o.forEach(function (x) {
      tot.orc += x.orcado || 0; tot.real += x.realizado || 0; tot.pago += x.pago || 0; tot.estoque += x.estoque || 0;
      if (Math.abs(x._sem) > 0.5) { tot.sem += x._sem; tot.nSem++; }
      if (x._saldo < -0.5) tot.acima++;
      tot.etapasAcima += x._acima;
      if (x._ins !== null) { tot.ins += x._ins; tot.temIns = true; }
    });
    var saldo = tot.orc - tot.real, fora = tot.real - tot.ins;
    var data = D.data_extracao ? String(D.data_extracao).split("-").reverse().join("/") : "";
    var h = '<div class="sec"><span class="cond">Custo completo das obras</span></div>' +
      '<p class="cg-nota">É a conta da aba <b>Gestão de custos</b> do Mais Controle, obra por obra e etapa por etapa. Entra <b>todo custo apropriado</b>, não só a compra de insumo: taxas, documentação, mão de obra empreitada, equipamento e o que foi lançado sem etapa. ' + (data ? "Dados de " + data + "." : "") + "</p>" +
      '<div class="kpis">' +
      kpi("Obras", o.length, tot.acima + (tot.acima === 1 ? " acima do orçado" : " acima do orçado"), "", true) +
      kpi("Custo orçado", brl0(tot.orc), "") +
      kpi("Custo realizado", brl0(tot.real), pctTxt(pct(tot.real, tot.orc)) + " do orçado") +
      kpi("Saldo", (saldo < 0 ? "− " : "") + brl0(Math.abs(saldo)), saldo < 0 ? "gastou além do orçado" : "ainda dentro do orçado", saldo < 0 ? "vermelho" : "verde") +
      "</div>" +
      '<div class="cg-kpis2">' +
      mini("Fora do relatório de insumos", tot.temIns ? brl0(fora) : "—", tot.temIns ? "custo que não é compra de insumo (" + pctTxt(pct(fora, tot.real)) + " do realizado)" : "abra a Visão Geral uma vez para comparar") +
      mini("Custos sem apropriação", brl0(tot.sem), tot.nSem + (tot.nSem === 1 ? " obra tem" : " obras têm") + " custo lançado sem etapa") +
      mini("Etapas acima do orçado", String(tot.etapasAcima), "somando todas as obras") +
      mini("Já pago", brl0(tot.pago), tot.real ? pctTxt(pct(tot.pago, tot.real)) + " do realizado" + (tot.estoque > 0.5 ? " · estoque parado " + brl0(tot.estoque) : "") : "") +
      "</div>" +
      '<div class="sec"><span class="cond">Obra por obra</span></div><div class="card">' +
      '<p class="desc">Clique numa obra para abrir as etapas, as subetapas, as composições e os insumos. A barra é o quanto do orçado já foi gasto; o risco azul é a evolução física, quando ela está preenchida no Mais Controle. Clique no título de uma coluna para ordenar.</p>' +
      '<div class="cg-filtros"><div class="fcampo"><label for="cg-busca">Buscar obra</label><input id="cg-busca" type="search" placeholder="Quadra, lote, setor…" value="' + e(BUSCA) + '" autocomplete="off"></div>' +
      '<div class="fcampo"><label for="cg-filtro">Mostrar</label><select id="cg-filtro">' +
      [["", "Todas as obras"], ["acima", "Acima do orçado"], ["quase", "Perto do limite (90% ou mais)"], ["etapas", "Com etapa estourada"], ["sem", "Com custo sem apropriação"], ["fora", "Com custo em etapa fora do orçamento"], ["frente", "Custo à frente da evolução física"]].map(function (x) { return '<option value="' + x[0] + '"' + (FILTRO === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") +
      "</select></div></div>" +
      '<div class="tbl-wrap alta" id="cg-tobras">' + tabelaObras() + "</div>" +
      '<p class="cg-leg"><b>Fora dos insumos</b>: realizado completo menos o realizado do relatório de insumos (o que a visão antiga deixava de fora). <b>Sem apropriação</b>: custo lançado na obra sem etapa; vale apropriar no Mais Controle para a etapa certa.</p></div>';
    el("cg-corpo").innerHTML = h;
  }

  /* ------------------------------ grupo de obras ------------------------------
     25/12/2026 (dono, na aba Por Obra / Grupo: "permita visualizar conforme a gestão ou por insumos"). As obras marcadas
     viram uma obra só: etapa, subetapa, composição e insumo somados. Etapa casa pelo NOME (o número muda de obra para obra). */
  var GRUPO = null, NAO_ACHOU = [], MODO_G = "gestao", K_G = "orc_grupo_ver";
  try { if (localStorage.getItem(K_G) === "insumos") MODO_G = "insumos"; } catch (x) {}
  function daTela() { return GRUPO || POR_ID[ABERTA]; }
  function juntarNos(listas) {
    var g = {}, ord = [];
    listas.forEach(function (x) { (x.l || []).forEach(function (n) {
      var k = n.tipo + "|" + (n.tipo === "S" ? "" : n.codigo + "|" + n.un + "|") + ARV.norm(n.nome), a = g[k];
      if (!a) { a = g[k] = { tipo: n.tipo, nome: n.nome, un: n.un, codigo: n.codigo, indice: n.indice, orc: 0, qtd: 0, real: 0, qreal: 0, subs: [] }; ord.push(a); }
      if (a.indice !== n.indice) a.indice = "";
      a.orc += n.orc; a.qtd += n.qtd; if (!x.sr) { a.real += n.real; a.qreal += n.qreal; } a.subs.push({ l: n.filhos, sr: x.sr });
    }); });
    ord.forEach(function (a) { a.filhos = juntarNos(a.subs); delete a.subs; });
    return ord;
  }
  function juntarObras(l) {
    var c = D.cols, ix = {}, g = {}, ord = [], nm = function (s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim(); };
    c.forEach(function (n, i) { ix[n] = i; });
    var soma = function (f) { return l.reduce(function (s, o) { return s + (Number(f(o)) || 0); }, 0); };
    l.forEach(function (o) {
      var T = ARV ? ARV.obra(o.obra_id) : null, sr = !!o.sem_real_etapas;
      o.etapas.forEach(function (t, n) {
        var k = nm(t[ix.nome]), a = g[k], E = T ? T.etapas[n] : null;
        if (!a) { a = g[k] = { t: c.map(function (x) { return x === "indice" || x === "nome" ? t[ix[x]] : 0; }), pos: parseFloat(t[ix.indice]) || 999, ev: 0, es: [] }; ord.push(a); }
        if (String(a.t[ix.indice]) !== String(t[ix.indice])) a.t[ix.indice] = "";
        a.pos = Math.min(a.pos, parseFloat(t[ix.indice]) || 999);
        c.forEach(function (x, i) { if (x !== "indice" && x !== "nome" && x !== "evolucao" && !(sr && x.indexOf("real_") === 0)) a.t[i] += Number(t[i]) || 0; });
        a.ev += (Number(t[ix.evolucao]) || 0) * (Number(t[ix.orc_total]) || 0);
        if (E) a.es.push({ E: E, sr: sr });
      });
    });
    ord.sort(function (a, b) { return a.pos - b.pos; });
    ord.forEach(function (a) { a.t[ix.evolucao] = a.t[ix.orc_total] > 0 ? a.ev / a.t[ix.orc_total] : 0; });
    var orc = soma(function (o) { return o.orcado; });
    var r = { grupo: l, obra_id: "grupo", obra_nome: l.length + " obras somadas", etapas: ord.map(function (a) { return a.t; }), orcado: orc, realizado: soma(function (o) { return o.realizado; }),
      pago: soma(function (o) { return o.pago; }), estoque: soma(function (o) { return o.estoque; }), sem_apropriacao: { total: soma(function (o) { return o._sem; }) },
      evolucao: orc > 0 ? soma(function (o) { return (o.evolucao || 0) * (o.orcado || 0); }) / orc : 0, sem_real_etapas: l.every(function (o) { return o.sem_real_etapas; }),
      semEtapa: l.filter(function (o) { return o.sem_real_etapas; }).map(function (o) { return o.obra_nome; }) };
    if (ARV) {
      r.arvore = { etapas: ord.map(function (a) {
        return { tipo: "E", nome: a.t[ix.nome], orc: a.t[ix.orc_total], real: a.t[ix.real_total], det: a.es.some(function (x) { return x.E.det; }),
          filhos: juntarNos(a.es.map(function (x) { return { l: x.E.filhos, sr: x.sr }; })),
          fora: juntarNos(a.es.filter(function (x) { return !x.sr; }).map(function (x) { return { l: x.E.fora, sr: false }; })).sort(function (x, y) { return y.real - x.real; }),
          resto: a.es.reduce(function (s, x) { return s + (x.sr ? 0 : x.E.resto || 0); }, 0) };
      }) };
      var I = ARV.dados().insumos; r.insumosGrupo = [];
      l.forEach(function (o) { if (!o.sem_real_etapas) (I[o.obra_id] || []).forEach(function (x) { r.insumosGrupo.push(Object.assign({}, x, { etapa: "" })); }); });
    }
    obraCalc(r);
    if (l.every(function (o) { return o._ins !== null; })) { r._ins = soma(function (o) { return o._ins; }); r._foraIns = r.realizado - r._ins; }
    return r;
  }
  function obrasDoGrupo(o) {
    return '<div class="sec"><span class="cond">Obras do grupo</span></div><div class="card"><p class="desc">Clique numa obra para abrir só ela na Gestão de Custos.</p><div class="tbl-wrap alta"><table><thead><tr><th>Obra</th><th class="col-num">Custo orçado</th><th class="col-num">Custo realizado</th><th class="col-num">Saldo</th><th class="col-num">% custo realizado</th></tr></thead><tbody>' +
      o.grupo.slice().sort(function (a, b) { return a._saldo - b._saldo; }).map(function (x) { return '<tr class="cg-l" data-cgobra="' + e(x.obra_id || x.obra_nome) + '"><td class="insumo"><b>' + e(x.obra_nome) + "</b>" + (x._acima ? '<span class="cg-tag l">' + x._acima + (x._acima > 1 ? " etapas estouradas" : " etapa estourada") + "</span>" : "") + '</td><td class="num">' + brl(x.orcado) + '</td><td class="num">' + brl(x.realizado) + "</td>" + saldoTd(x._saldo) + '<td class="num">' + barra(x._pct, 0) + "</td></tr>"; }).join("") + "</tbody></table></div></div>";
  }
  function escolherModo() {
    var s = el("cg-gsel"), g = MODO_G === "gestao", r = el("resultado-obra"), v = el("visao-bar"), noObra = !el("tab-obra").classList.contains("hide");
    if (s) s.innerHTML = '<div class="cg-seg" role="group" aria-label="Como ver as obras marcadas"><button type="button" data-cggr="gestao" aria-pressed="' + g + '" class="' + (g ? "on" : "") + '">Por gestão de custos</button><button type="button" data-cggr="insumos" aria-pressed="' + !g + '" class="' + (g ? "" : "on") + '">Por insumos</button></div><p class="cg-nota" style="margin:0 0 14px">' + (g ? "Tudo o que foi gasto nas obras marcadas, etapa por etapa, abrindo até o insumo." : "Só a compra de insumos das obras marcadas, com quantidade e preço.") + "</p>";
    if (noObra && v) v.style.display = g ? "none" : "";
    el("cg-grupo").classList.toggle("hide", !g); if (g && r) r.classList.add("hide");
  }
  function pintarGrupo(ids, mesma) {
    var h = el("cg-grupo"); el("cg-corpo").innerHTML = "";
    h.innerHTML = '<div class="vazio"><span class="load"></span> Somando as obras…</div>';
    return carregar().then(function () { return ARV || !window.custosArvore ? null : window.custosArvore.carregar().then(function () { ARV = window.custosArvore; }).catch(function () { ARV = false; }); }).then(function () {
      if (MODO_G !== "gestao" || el("tab-obra").classList.contains("hide")) return;
      var l = ids.map(function (i) { return POR_ID[i]; }).filter(Boolean);
      NAO_ACHOU = ids.filter(function (i) { return !POR_ID[i]; }).map(function (i) { var o = (typeof OBRAS !== "undefined" && OBRAS || []).filter(function (x) { return x.obra_id === i; })[0]; return o ? o.obra_nome : i; });
      if (!l.length) { h.innerHTML = '<div class="vazio">Estas obras não estão na Gestão de custos publicada. Veja em “Por insumos”.</div>'; return; }
      GRUPO = l.length === 1 ? l[0] : juntarObras(l); pintarObra(GRUPO, mesma);
    }).catch(function () { h.innerHTML = '<div class="vazio">A gestão de custos não abriu agora. Recarregue a página ou veja “Por insumos”.</div>'; });
  }

  /* ------------------------------ uma obra ------------------------------ */
  function pintarObra(o, mesma) {
    var c = D.cols, ix = {}; c.forEach(function (n, i) { ix[n] = i; });
    var avisos = [];
    if (o._saldo < -0.5) avisos.push(["v", "<b>" + (o.grupo ? "Grupo" : "Obra") + " acima do orçado em " + brl(-o._saldo) + "</b> (" + pctTxt(o._pct) + " do orçado)."]);
    else if (o._pct >= 90 && o._pct !== Infinity) avisos.push(["", "<b>Perto do limite:</b> " + pctTxt(o._pct) + " do orçado já foi gasto. Saldo de " + brl(o._saldo) + "."]);
    var SE = !!o.sem_real_etapas;
    if (SE) avisos.push(["", "<b>Realizado por etapa indisponível nesta rodada.</b> O Mais Controle não respondeu a consulta por etapa desta obra; o total da obra e a divisão por tipo de custo estão completos. O robô tenta de novo na próxima rodada."]);
    var est = SE ? [] : o.etapas.filter(function (t) { return t[ix.orc_total] > 0 && t[ix.real_total] > t[ix.orc_total] + 0.5; }).sort(function (a, b) { return (b[ix.real_total] - b[ix.orc_total]) - (a[ix.real_total] - a[ix.orc_total]); });
    if (est.length) avisos.push(["v", "<b>" + est.length + (est.length === 1 ? " etapa estourou" : " etapas estouraram") + " o orçado.</b> As maiores: " + est.slice(0, 3).map(function (t) { return e(t[ix.nome]) + " (+" + brl(t[ix.real_total] - t[ix.orc_total]) + ")"; }).join("; ") + "."]);
    var fo = SE ? [] : o.etapas.filter(function (t) { return !(t[ix.orc_total] > 0) && t[ix.real_total] > 0.5; });
    if (fo.length) avisos.push(["", "<b>Custo em etapa sem orçamento:</b> " + fo.map(function (t) { return e(t[ix.nome]) + " (" + brl(t[ix.real_total]) + ")"; }).join("; ") + ". Confira se o lançamento foi para a etapa certa."]);
    if (Math.abs(o._sem) > 0.5) avisos.push(["", "<b>" + brl(o._sem) + " sem apropriação:</b> custo lançado na obra sem etapa. Enquanto não for apropriado no Mais Controle, ele não aparece em nenhuma etapa."]);
    var fr = SE ? [] : o.etapas.filter(function (t) { var ev = t[ix.evolucao], orc = t[ix.orc_total]; return ev > 0 && ev < 100 && orc > 0 && t[ix.real_total] / orc * 100 - ev >= 20; });
    if (fr.length) avisos.push(["", "<b>Custo andando na frente da obra:</b> " + fr.slice(0, 3).map(function (t) { return e(t[ix.nome]) + " (" + pctTxt(t[ix.real_total] / t[ix.orc_total] * 100) + " do custo com " + pctTxt(t[ix.evolucao]) + " de execução)"; }).join("; ") + "."]);
    if (o._foraIns !== null && o._foraIns > 0.5) avisos.push(["ok", "<b>" + brl(o._foraIns) + " não é compra de insumo</b> (" + pctTxt(pct(o._foraIns, o.realizado)) + " do realizado): taxas, documentação, mão de obra empreitada e outros."]);
    if (!avisos.length) avisos.push(["ok", "Nenhum alerta: " + (o.grupo ? "o grupo" : "a obra") + " está dentro do orçado em todas as etapas."]);

    if (o.grupo && o.semEtapa.length && !SE) avisos.push(["", "<b>Realizado por etapa indisponível em " + o.semEtapa.map(e).join(", ") + ".</b> Entra no total, mas não no realizado de cada etapa."]);
    if (NAO_ACHOU.length && GRUPO) avisos.push(["", "<b>Fora desta soma:</b> " + NAO_ACHOU.map(e).join(", ") + " não está na Gestão de custos publicada."]);
    var h = '<div class="cg-cab">' + (GRUPO ? "" : '<button class="cg-volta" type="button" id="cg-voltar">← Todas as obras</button>') + "<h3>" + e(o.obra_nome) + "</h3></div>" +
      '<div class="kpis">' + kpi("Custo orçado", brl0(o.orcado), o.etapas.length + " etapas", "", true) + kpi("Custo realizado", brl0(o.realizado), pctTxt(o._pct) + " do orçado") +
      kpi("Saldo", (o._saldo < 0 ? "− " : "") + brl0(Math.abs(o._saldo)), o._saldo < 0 ? "acima do orçado" : "ainda disponível", o._saldo < 0 ? "vermelho" : "verde") +
      kpi("Evolução física", o._temEvol ? pctTxt(o.evolucao) : "—", o._temEvol ? "média das etapas pelo peso do orçado" : "não preenchida no Mais Controle") + "</div>" +
      '<div class="cg-avisos">' + avisos.map(function (a) { return '<div class="cg-aviso ' + a[0] + '">' + a[1] + "</div>"; }).join("") + "</div>" +
      (o.grupo ? obrasDoGrupo(o) : "") +
      '<div class="sec"><span class="cond">Etapa por etapa</span></div><div class="card"><p class="desc">Clique numa etapa para abrir as <b>subetapas</b>; na subetapa, para ver as <b>composições e insumos</b>; na composição, para ver os <b>insumos dela</b>. O que passou do orçado fica marcado.</p>' +
      '<div class="cg-bq"><div class="fcampo"><label for="cg-qi">Pesquisar ' + (o.grupo ? "neste grupo" : "nesta obra") + '</label><input id="cg-qi" type="search" placeholder="Etapa, subetapa, composição ou insumo…" value="' + e(QI) + '" autocomplete="off"></div>' +
      '<label class="cg-so"><input type="checkbox" id="cg-so"' + (SO_EST ? " checked" : "") + '> Mostrar só o que estourou</label><span id="cg-ach" aria-live="polite"></span></div>' +
      '<div class="tbl-wrap alta" id="cg-tet">' + tabelaEtapas(o) + "</div>" +
      '<p class="cg-leg"><b>Como o realizado chega na subetapa:</b> o Mais Controle só registra o gasto por <b>etapa</b>. O portal pega o que foi gasto de cada insumo na etapa e divide entre as subetapas onde ele foi orçado, na proporção do orçado de cada uma.' + (o.grupo ? " No grupo, as etapas são somadas pelo nome; o que está marcado passou do orçado na soma das obras." : "") + ' O total da etapa é exato; o da subetapa e o da composição são essa distribuição.</p></div>' +
      insumosDaObra(o) +
      '<div class="card"><p class="cg-leg">' + ((o.pago || 0) > 0 ? "Já pago: <b>" + brl(o.pago) + "</b> (" + pctTxt(pct(o.pago, o.realizado)) + " do realizado); a pagar: <b>" + brl(Math.max(0, (o.realizado || 0) - (o.pago || 0))) + "</b>. " : "") + (o._ins !== null ? "Realizado só de insumos: <b>" + brl(o._ins) + "</b>." : "") + "</p></div>";
    el(GRUPO ? "cg-grupo" : "cg-corpo").innerHTML = h;
    if (!ARV && window.custosArvore) window.custosArvore.carregar().then(function () { ARV = window.custosArvore; if (daTela() === o) repintarEtapas(o); }).catch(function () { ARV = false; repintarEtapas(o); });
    if (!mesma) try { el(GRUPO ? "cg-grupo" : "tab-custos").scrollIntoView({ block: "start" }); } catch (x) {}
  }
  function repintarEtapas(o) {
    var t = el("cg-tet"), i = el("cg-ins"); if (!t) return;
    var x = t.scrollLeft, y = t.scrollTop; t.innerHTML = tabelaEtapas(o); t.scrollLeft = x; t.scrollTop = QI ? 0 : y;
    var ac = el("cg-ach"); if (ac) ac.textContent = QI && ACH ? ACH + (ACH > 1 ? " itens encontrados" : " item encontrado") : "";
    if (i) i.outerHTML = insumosDaObra(o);
  }
  /* 25/12/2026 (dono: "habilita pesquisar"): busca por etapa, subetapa, composição ou insumo dentro da obra.
     Casa pelo começo das palavras, sem acento: "cimento" não traz "fibrocimento". */
  var QI = "", ACH = 0;
  function semAc(s) { return Array.from(String(s || "")).map(function (c) { var x = c.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase(); return x.length === c.length ? x : c; }).join(""); }
  function termos() { return semAc(QI).split(/\s+/).filter(Boolean); }
  function acharEm(s, t) { var i = -1; while ((i = s.indexOf(t, i + 1)) >= 0) { if (i === 0 || !/[a-z0-9]/.test(s.charAt(i - 1))) return i; } return -1; }
  function casa(nome, indice) { var T = termos(), s = semAc((indice ? indice + " " : "") + nome); return T.length > 0 && T.every(function (x) { return acharEm(s, x) >= 0; }); }
  function temCasa(n) { return casa(n.nome, n.indice) || n.filhos.some(temCasa); }
  function marcar(nome) {
    var s = semAc(nome), m = []; termos().forEach(function (x) { var i = acharEm(s, x); if (i >= 0) m.push([i, i + x.length]); });
    m.sort(function (a, b) { return a[0] - b[0]; });
    var o = "", k = 0; m.forEach(function (x) { if (x[1] <= k) return; var a = Math.max(x[0], k); o += e(nome.slice(k, a)) + "<mark>" + e(nome.slice(a, x[1])) + "</mark>"; k = x[1]; });
    return o + e(nome.slice(k));
  }
  function aberto(ch, auto) { return EXP[ch] === undefined ? !!auto : !!EXP[ch]; }
  var TIPO_NO = { S: "subetapa", C: "composição", I: "insumo" };
  function num(v) { return (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: 2 }); }
  /* "50 kg" é o tamanho do saco: "17,45 x 50 kg" */
  function qtdUn(v, un) { return num(v) + (/^\d/.test(un || "") ? " × " : " ") + e(un); }
  /* célula do nome: linhas-guia dos níveis de cima, seta e texto alinhados */
  function celNome(nivel, guias, seta, dentro) {
    var g = guias.map(function (t, i) { return '<span class="cg-g ' + t + '" style="left:' + (24 + i * 28) + 'px"></span>'; }).join("");
    return '<td class="insumo cg-nome" style="padding-left:' + (14 + nivel * 28) + 'px">' + g + '<div class="cg-li"><span class="cg-seta' + (seta ? " b" : "") + '">' + seta + "</span><div>" + dentro + "</div></div></td>";
  }
  function linhaNo(n, ch, nivel, SE, guias, paiCasa) {
    var A = window.custosArvore, est = !SE && A.estourou(n), abre = n.filhos.length > 0, eu = !!QI && casa(n.nome, n.indice), desc = !!QI && n.filhos.some(temCasa), ab = aberto(ch, QI ? desc : (SO_EST && nivel < 2)), h = "";
    if (QI && !eu && !desc && !paiCasa) return "";
    if (SO_EST && !est && !(n.filhos.length && (A.contar(n, "I") || A.contar(n, "C") || A.contar(n, "S")))) return "";
    if (eu) ACH++;
    var tag = est ? '<span class="cg-tag v">' + (n.orc > 0 ? "estourou" : "sem orçamento") + "</span>" : "";
    var q = n.tipo !== "S" && (n.qtd || n.qreal) ? '<span class="cg-q">' + (n.qtd ? "orçado " + qtdUn(n.qtd, n.un) : "não orçado") + (n.tipo === "I" ? " · realizado " + qtdUn(n.qreal, n.un) : "") + "</span>" : "";
    var traco = '<td class="num" style="color:var(--text4)">—</td>';
    h = '<tr class="cg-n' + Math.min(3, nivel) + (abre ? " cg-l" : "") + (abre && ab ? " ab" : "") + '"' + (abre ? ' data-cgno="' + ch + '"' : "") + ">" +
      celNome(nivel, guias, abre ? (ab ? "▼" : "▶") : "", '<span class="cg-t ' + n.tipo + '">' + TIPO_NO[n.tipo] + '</span><span class="cg-nm">' + (n.indice ? "<b>" + e(n.indice) + "</b> · " : "") + marcar(n.nome) + "</span>" + tag + q) + '<td class="num">' + brl(n.orc) + "</td>" +
      (SE ? traco + traco + traco : '<td class="num">' + brl(n.real) + "</td>" + saldoTd(n.orc - n.real) + '<td class="num">' + barra(pct(n.real, n.orc), 0) + "</td>") + "<td></td></tr>";
    if (ab) n.filhos.forEach(function (f, i) { h += linhaNo(f, ch + "-" + i, nivel + 1, SE, guias.concat(n.tipo), eu || paiCasa); });
    return h;
  }
  function tabelaEtapas(o) {
    var c = D.cols, ix = {}; c.forEach(function (n, i) { ix[n] = i; });
    var SE = !!o.sem_real_etapas, traco = '<td class="num" style="color:var(--text4)">—</td>', T = o.arvore || (ARV ? ARV.obra(o.obra_id) : null);
    var h = '<table><thead><tr><th>Item</th><th class="col-num">Custo orçado</th><th class="col-num">Custo realizado</th><th class="col-num">Saldo</th><th class="col-num">% custo realizado</th><th class="col-num">Evolução física</th></tr></thead><tbody>';
    ACH = 0;
    o.etapas.forEach(function (t, n) {
      var orc = t[ix.orc_total], real = t[ix.real_total], E = T ? T.etapas[n] : null, est = !SE && real > orc + 0.5 && real > 0.5;
      var dentro = E && !SE ? [[ARV.contar(E, "S"), "subetapa", "subetapas"], [ARV.contar(E, "C"), "composição", "composições"], [ARV.contar(E, "I"), "insumo", "insumos"]].filter(function (x) { return x[0]; }) : [];
      var fora = E && !SE ? E.fora.reduce(function (s, f) { return s + f.real; }, 0) : 0;
      if (SO_EST && !est && !dentro.length && fora < 0.5) return;
      var abre = !E || E.filhos.length || E.fora.length, eu = !!QI && casa(t[ix.nome], t[ix.indice]), desc = !!QI && !!E && (E.filhos.some(temCasa) || (!SE && E.fora.some(temCasa))), ab = aberto(n, desc);
      if (QI && !eu && !desc) return;
      if (eu) ACH++;
      var tag = est ? (orc > 0 ? '<span class="cg-tag v">estourou</span>' : '<span class="cg-tag c">sem orçamento</span>') : "";
      var sub = dentro.length ? '<span class="cg-q">dentro dela: ' + dentro.map(function (x) { return x[0] + " " + (x[0] > 1 ? x[2] : x[1]); }).join(", ") + (dentro.reduce(function (s, x) { return s + x[0]; }, 0) > 1 ? " estourados" : " com estouro") + "</span>" : "";
      h += '<tr class="cg-e' + (abre ? " cg-l" : "") + (ab ? " ab" : "") + '" data-cgno="' + n + '">' + celNome(0, [], abre ? (ab ? "▼" : "▶") : "", '<span class="cg-nm">' + (t[ix.indice] ? e(t[ix.indice]) + " · " : "") + marcar(t[ix.nome] || "") + "</span>" + tag + sub) + '<td class="num">' + brl(orc) + "</td>" + (SE ? traco + traco + traco : '<td class="num">' + brl(real) + "</td>" + saldoTd(orc - real) + '<td class="num">' + barra(pct(real, orc), t[ix.evolucao]) + "</td>") + '<td class="num">' + (o._temEvol ? pctTxt(t[ix.evolucao]) : "—") + "</td></tr>";
      if (!ab) return;
      if (!E) { h += '<tr class="cg-n1"><td colspan="6">' + (ARV === false ? "O orçamento por dentro não abriu agora. Recarregue a página." : '<span class="load"></span> Abrindo o orçamento…') + "</td></tr>"; return; }
      if (!E.det && E.filhos.length) h += '<tr class="cg-n1"><td colspan="6">As subetapas desta etapa ainda não foram lidas do Mais Controle; por enquanto, os insumos dela:</td></tr>';
      E.filhos.forEach(function (f, i) { h += linhaNo(f, n + "-" + i, 1, SE, ["E"], eu); });
      if (!SE && E.fora.length && (!QI || eu || E.fora.some(temCasa))) {
        var ck = n + "-f", af = aberto(ck, QI ? E.fora.some(temCasa) : SO_EST);
        h += '<tr class="cg-n1 cg-l' + (af ? " ab" : "") + '" data-cgno="' + ck + '">' + celNome(1, ["E"], af ? "▼" : "▶", '<span class="cg-nm">Comprado sem estar no orçamento desta etapa</span>' + '<span class="cg-tag v">' + E.fora.length + (E.fora.length > 1 ? " insumos" : " insumo") + "</span>") + '<td class="num">—</td><td class="num">' + brl(fora) + "</td>" + saldoTd(-fora) + "<td></td><td></td></tr>";
        if (af) E.fora.forEach(function (f, i) { h += linhaNo(f, ck + "-" + i, 2, SE, ["E", "F"], eu); });
      }
      if (!SE && !QI && Math.abs(E.resto) > 0.5) h += '<tr class="cg-n1 cg-fora">' + celNome(1, ["E"], "", 'Gasto da etapa que não é insumo<span class="cg-q">serviço, taxa ou lançamento sem insumo no Mais Controle</span>') + '<td class="num">—</td><td class="num">' + brl(E.resto) + "</td>" + saldoTd(-E.resto) + "<td></td><td></td></tr>";
    });
    if (QI) return h + (h.slice(-7) === "<tbody>" ? '<tr><td colspan="6">Nada com “' + e(QI) + '” ' + (o.grupo ? "neste grupo" : "nesta obra") + (SO_EST ? " entre o que estourou" : "") + ".</td></tr>" : "") + "</tbody></table>";
    if (SO_EST && h.slice(-7) === "<tbody>") h += '<tr><td colspan="6">Nada estourou ' + (o.grupo ? "neste grupo" : "nesta obra") + '.</td></tr>';
    if (Math.abs(o._sem) > 0.5) h += '<tr class="cg-fora"><td class="insumo"><span class="cg-seta"></span>Custos sem apropriação</td><td class="num">—</td><td class="num">' + brl(o._sem) + "</td>" + saldoTd(-o._sem) + '<td class="num">' + pctTxt(pct(o._sem, o.realizado)) + ' do realizado</td><td></td></tr>';
    if ((o.estoque || 0) > 0.5) h += '<tr class="cg-fora"><td class="insumo"><span class="cg-seta"></span>Estoque disponível (comprado e ainda não usado)</td><td class="num">—</td><td class="num">' + brl(o.estoque) + '</td><td></td><td></td><td></td></tr>';
    h += '<tr class="cg-tot"><td>Total</td><td class="num">' + brl(o.orcado) + '</td><td class="num">' + brl(o.realizado) + "</td>" + saldoTd(o._saldo, true) + '<td class="num">' + barra(o._pct, o.evolucao) + '</td><td class="num">' + (o._temEvol ? pctTxt(o.evolucao) : "—") + "</td></tr></tbody></table>";
    return h;
  }
  /* os insumos da obra que mais passaram do orçado, somando as etapas */
  function insumosDaObra(o) {
    var A = ARV ? ARV.dados() : null, l = o.insumosGrupo || (A ? A.insumos[o.obra_id] : null);
    if (!l || o.sem_real_etapas) return '<div id="cg-ins"></div>';
    var g = {};
    l.forEach(function (x) { var k = x.nome + "|" + x.un, a = g[k] || (g[k] = { nome: x.nome, un: x.un, qo: 0, qr: 0, orc: 0, real: 0, et: {} }); a.qo += x.qo; a.qr += x.qr; a.orc += x.orc; a.real += x.real; if (x.real > x.orc + 0.5) a.et[(x.etapa ? x.etapa + " " : "") + x.etapaNome] = 1; });
    var est = Object.keys(g).map(function (k) { return g[k]; }).filter(function (x) { return x.real > x.orc + 0.5; }).sort(function (a, b) { return (b.real - b.orc) - (a.real - a.orc); });
    var h = '<div id="cg-ins"><div class="sec"><span class="cond">Insumos estourados ' + (o.grupo ? "deste grupo" : "desta obra") + '</span></div><div class="card">';
    if (!est.length) return h + '<p class="desc">Nenhum insumo passou do orçado.</p></div></div>';
    h += '<p class="desc">' + est.length + (est.length > 1 ? " insumos passaram" : " insumo passou") + " do orçado, somando todas as etapas (+" + brl(est.reduce(function (s, x) { return s + x.real - x.orc; }, 0)) + ")." + (est.length > 40 ? " Mostrando os 40 maiores." : "") + '</p><div class="tbl-wrap alta"><table><thead><tr><th>Insumo</th><th class="col-num">Qtd orçada</th><th class="col-num">Qtd realizada</th><th class="col-num">Orçado</th><th class="col-num">Realizado</th><th class="col-num">Passou</th><th>Etapas</th></tr></thead><tbody>';
    est.slice(0, 40).forEach(function (x) { h += '<tr><td class="insumo">' + e(x.nome) + (x.orc > 0 ? "" : '<span class="cg-tag c">sem orçamento</span>') + '</td><td class="num">' + num(x.qo) + " " + e(x.un) + '</td><td class="num">' + num(x.qr) + " " + e(x.un) + '</td><td class="num">' + brl(x.orc) + '</td><td class="num">' + brl(x.real) + '</td><td class="num cg-neg">+' + brl(x.real - x.orc) + '</td><td style="font-size:12px;color:var(--text3)">' + e(Object.keys(x.et).join("; ")) + "</td></tr>"; });
    return h + "</tbody></table></div></div></div>";
  }

  function pintar() {
    var c = el("cg-corpo"); if (!c) return;
    if (!D) {
      c.innerHTML = '<div class="vazio"><span class="load"></span> Carregando a gestão de custos…</div>';
      carregar().then(pintar).catch(function () {
        c.innerHTML = '<div class="vazio"><b>A gestão de custos ainda não foi publicada.</b><br>O robô do Orçado × Realizado grava este arquivo na próxima rodada (todo dia de manhã). As outras abas, só de insumos, continuam funcionando.</div>';
      });
      return;
    }
    var o = ABERTA ? POR_ID[ABERTA] : null;
    if (!o) ABERTA = "";
    mostrarInsumos(!o && VER === "insumos");
    if (o) pintarObra(o); else if (VER !== "insumos") pintarGeral();
  }

  /* ------------------------------ montagem e eventos ------------------------------ */
  function montar() {
    var tabs = document.querySelector("#conteudo .tabs"), ref = el("tab-principal");
    if (!tabs || !ref || el("tab-custos")) return false;
    estilo();
    var bt = document.createElement("button");
    bt.className = "tab"; bt.dataset.tab = "custos"; bt.type = "button";
    bt.innerHTML = 'Gestão de Custos';
    bt.addEventListener("click", function () { window.trocarTab("custos"); });
    var seg = tabs.querySelector('.tab[data-tab="obra"]');
    tabs.insertBefore(bt, seg || null);
    var sec = document.createElement("section");
    sec.id = "tab-custos"; sec.className = "hide"; sec.innerHTML = '<div id="cg-topo"></div><div id="cg-corpo"></div>';
    ref.parentNode.insertBefore(sec, ref.nextSibling);
    var ti = el("tab-insumos"), fi = el("filtro-status-insumo");
    if (ti) sec.appendChild(ti);                       /* a antiga aba "Todos os Insumos" mora aqui dentro */
    if (fi) fi.value = "estouro";                      /* abre já nos estourados; "Todos" continua na lista */

    var antigo = window.trocarTab;
    window.trocarTab = function (nome) {
      if (nome === "insumos") { VER = "insumos"; ABERTA = ""; nome = "custos"; }      /* endereço antigo */
      var meu = nome === "custos", vb = el("visao-bar");
      if (vb) vb.style.display = meu ? "none" : "";
      if (!meu) {
        sec.classList.add("hide"); bt.classList.remove("on"); var rv = antigo.call(this, nome);
        if (nome === "obra") { escolherModo(); if (MODO_G === "gestao" && ANTES && !GRUPO) { EXP = {}; QI = ""; pintarGrupo(ANTES, true); } }
        return rv;
      }
      if (GRUPO) { GRUPO = null; EXP = {}; QI = ""; gr.innerHTML = ""; }
      document.querySelectorAll("#conteudo .tab").forEach(function (t) { t.classList.toggle("on", t.dataset.tab === "custos"); });
      ["principal", "obra", "insumos", "historico", "curva"].forEach(function (n) { var s = el("tab-" + n); if (s) s.classList.add("hide"); });
      sec.classList.remove("hide");
      try { history.replaceState(null, "", "#custos"); } catch (x) {}
      pintar();
    };

    var to = el("tab-obra"), gs = document.createElement("div"), gr = document.createElement("div"), ANTES = null;
    gs.id = "cg-gsel"; gr.id = "cg-grupo"; to.insertBefore(gs, to.firstChild); to.appendChild(gr);
    var analisar = window.analisarSelecao;
    window.analisarSelecao = function () {
      if (MODO_G !== "gestao") { el("cg-grupo").innerHTML = ""; GRUPO = null; ANTES = _sel.size ? Array.from(_sel) : null; return analisar.apply(this, arguments); }
      if (!_sel.size) { alert("Marque ao menos uma obra."); return; }
      ANTES = Array.from(_sel); EXP = {}; QI = ""; return pintarGrupo(ANTES);
    };
    to.addEventListener("click", function (ev) {
      var b = ev.target.closest && ev.target.closest("[data-cggr]"); if (!b || b.dataset.cggr === MODO_G) return;
      MODO_G = b.dataset.cggr; try { localStorage.setItem(K_G, MODO_G); } catch (x) {}
      escolherModo(); if (ANTES && _sel.size) window.analisarSelecao();
    });
    escolherModo();
    function cliques(ev) {
      var t = ev.target;
      var th = t.closest && t.closest("[data-cgord]");
      if (th) { var col = th.dataset.cgord; if (ORD.col === col) ORD.dir *= -1; else ORD = { col: col, dir: col === "obra_nome" || col === "_saldo" ? 1 : -1 }; el("cg-tobras").innerHTML = tabelaObras(); return; }
      var tv = t.closest && t.closest("[data-cgver]");
      if (tv) { VER = tv.dataset.cgver; pintar(); return; }
      var tr = t.closest && t.closest("[data-cgobra]");
      if (tr) { if (GRUPO) { window.analiseCustosAbrir(tr.dataset.cgobra); return; } ABERTA = tr.dataset.cgobra; EXP = {}; QI = ""; pintar(); return; }
      var te = t.closest && t.closest("[data-cgno]");
      if (te) { var n = te.dataset.cgno; EXP[n] = !te.classList.contains("ab"); repintarEtapas(daTela()); return; }
      if (t.id === "cg-voltar") { ABERTA = ""; QI = ""; pintar(); }
    }
    function digitou(ev) { if (ev.target.id === "cg-qi") { QI = ev.target.value.trim(); EXP = {}; repintarEtapas(daTela()); return; } if (ev.target.id === "cg-busca") { BUSCA = ev.target.value; el("cg-tobras").innerHTML = tabelaObras(); } }
    function mudou(ev) { if (ev.target.id === "cg-so") { SO_EST = ev.target.checked; EXP = {}; if (SO_EST) daTela().etapas.forEach(function (t, i) { EXP[i] = true; }); repintarEtapas(daTela()); return; } if (ev.target.id === "cg-filtro") { FILTRO = ev.target.value; el("cg-tobras").innerHTML = tabelaObras(); } }
    [sec, gr].forEach(function (x) { x.addEventListener("click", cliques); x.addEventListener("input", digitou); x.addEventListener("change", mudou); });

    /* aviso na Visão Geral: aqueles números são só dos insumos */
    var k = el("kpis");
    if (k && !el("cg-dica")) {
      var d = document.createElement("p");
      d.id = "cg-dica"; d.style.cssText = "font-size:12px;color:var(--text3);margin:-12px 0 20px";
      d.innerHTML = 'Estes totais são só do <b>relatório de insumos</b>. O custo completo de cada obra, com o que não é insumo, está na aba <a href="#custos" id="cg-ir" style="color:var(--azul);font-weight:800">Gestão de Custos</a>.';
      k.parentNode.insertBefore(d, k.nextSibling);
      d.addEventListener("click", function (ev) { if (ev.target.id === "cg-ir") { ev.preventDefault(); window.trocarTab("custos"); } });
    }
    if (location.hash === "#custos" || location.hash === "#insumos") window.trocarTab(location.hash.slice(1));
    return true;
  }
  /* abre direto numa obra (o Tijolinho e outras telas usam): analiseCustosAbrir("nome ou id") */
  window.custosVendoInsumos = function () { return VER === "insumos" && !ABERTA; };
  window.analiseCustosAbrir = function (quem) {
    if (!el("tab-custos") && !montar()) return;
    carregar().then(function () {
      var q = String(quem || "").toLowerCase(), o = D.obras.filter(function (x) { return x.obra_id === quem || String(x.obra_nome || "").toLowerCase() === q; })[0] || D.obras.filter(function (x) { return q && String(x.obra_nome || "").toLowerCase().indexOf(q) >= 0; })[0];
      ABERTA = o ? (o.obra_id || o.obra_nome) : ""; EXP = {}; QI = ""; VER = "obras"; window.trocarTab("custos");
    }).catch(function () { window.trocarTab("custos"); });
  };

  function tentar(n) {
    var c = el("conteudo");
    if (c && !c.classList.contains("hide") && typeof window.trocarTab === "function") { montar(); return; }
    if (n < 40) setTimeout(function () { tentar(n + 1); }, 250);      /* sem acesso ANÁLISES: o conteúdo nunca aparece e a aba também não */
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { tentar(0); }); else tentar(0);
})();
