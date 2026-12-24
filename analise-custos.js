/* ============ ORÇADO × REALIZADO · aba GESTÃO DE CUSTOS (24/12/2026) ============
   Pedido do dono: "aquela automação do orçado e realizado... só apresenta os insumos. Tem custo que não é
   um insumo em si, ele só é apropriado... o orçado e realizado fica incompleto. Quero que fique realmente
   completo, com todas as etapas" + "melhore a parte de análise, porque tá bem cruzona".

   O QUE É: a mesma conta da aba "Gestão de custos" do Mais Controle (Obras > Gestão), obra por obra e etapa
   por etapa: Custo Orçado, Custo Realizado, Saldo, % e Evolução Física, abertos em mão de obra, material,
   equipamento e outros, mais a linha "Custos sem apropriação".
   DE ONDE VEM: dist/analise/analise_custos.json, publicado pelo robô do OR-ADO-REALIZADO (src/custos.py) na
   mesma rodada dos insumos. Só totais por etapa e por obra: nenhum dado de cliente.
   COMO ENTRA NA TELA: este arquivo cria a aba e a seção sozinho (o analise.html só o carrega) e embrulha o
   trocarTab() de lá. As outras abas continuam iguais: elas são o relatório de INSUMOS. */
(function () {
  "use strict";
  if (window.__custosAba) return; window.__custosAba = 1;

  var ARQ = "dist/analise/analise_custos.json";
  var TIPOS = ["Mão de obra", "Material", "Equipamento", "Outros"];
  var D = null, POR_ID = {}, INS = {}, carregando = null, ABERTA = "", ORD = { col: "saldo", dir: 1 }, FILTRO = "", BUSCA = "", EXP = {};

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
      "#tab-custos .cg-nota{font-size:13px;color:var(--text3);margin:-4px 0 16px;line-height:1.5}",
      "#tab-custos .cg-kpis2{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:13px;margin:-8px 0 22px}",
      "#tab-custos .cg-mini{min-width:0;background:var(--sup);border:1px solid var(--border2);border-radius:12px;padding:12px 14px}",
      "#tab-custos .cg-mini .lab{font-size:10px;letter-spacing:.4px;text-transform:uppercase;color:var(--text3);font-weight:700}",
      "#tab-custos .cg-mini .v{font-size:17px;font-weight:800;color:var(--azul-esc);margin-top:5px;overflow-wrap:anywhere}",
      "#tab-custos .cg-mini .s{font-size:11px;color:var(--text4);margin-top:3px}",
      "#tab-custos .cg-bar{position:relative;height:9px;border-radius:9px;background:rgba(90,128,153,.22);overflow:hidden;min-width:70px}",
      "#tab-custos .cg-bar i{position:absolute;left:0;top:0;bottom:0;border-radius:9px;background:var(--verde-esc)}",
      "#tab-custos .cg-bar i.at{background:var(--laranja)}#tab-custos .cg-bar i.es{background:var(--vermelho)}",
      "#tab-custos .cg-bar b{position:absolute;top:-2px;bottom:-2px;width:2px;background:var(--azul-esc)}",
      "#tab-custos .cg-pc{display:flex;align-items:center;gap:8px;justify-content:flex-end}#tab-custos .cg-pc span{min-width:52px;text-align:right;font-variant-numeric:tabular-nums}",
      "#tab-custos .cg-filtros{display:flex;flex-wrap:wrap;gap:12px;align-items:flex-end;margin-bottom:14px}",
      "#tab-custos .cg-filtros .fcampo{min-width:200px;flex:1 1 220px}#tab-custos .cg-filtros input,#tab-custos .cg-filtros select{font-size:16px;min-height:44px}",
      "#tab-custos tr.cg-l{cursor:pointer}#tab-custos tr.cg-l:hover td{background:var(--bg3)}",
      "#tab-custos tr.cg-sub td{background:var(--bg3);font-size:12px;color:var(--text3)}#tab-custos tr.cg-sub td:first-child{padding-left:38px}",
      "#tab-custos tr.cg-fora td{font-style:italic}#tab-custos tr.cg-tot td{font-weight:800;border-top:2px solid var(--border)}",
      "#tab-custos td.cg-neg{color:var(--vermelho);font-weight:700}#tab-custos td.cg-pos{color:var(--verde-esc);font-weight:600}",
      "#tab-custos .cg-seta{display:inline-block;width:18px;color:var(--text3);font-size:11px}",
      "#tab-custos .cg-tag{display:inline-block;font-size:10px;font-weight:800;padding:2px 7px;border-radius:20px;margin-left:6px;vertical-align:middle;white-space:nowrap}",
      "#tab-custos .cg-tag.v{background:rgba(192,57,43,.14);color:var(--vermelho)}#tab-custos .cg-tag.l{background:rgba(212,106,26,.16);color:var(--laranja)}#tab-custos .cg-tag.c{background:rgba(90,128,153,.18);color:var(--text3)}",
      "#tab-custos .cg-volta{min-height:44px;padding:0 16px;border-radius:9px;border:2px solid var(--border);background:var(--sup);color:var(--azul-esc);font-weight:800;font-size:13px;cursor:pointer}",
      "#tab-custos .cg-volta:hover{border-color:var(--azul)}",
      "#tab-custos .cg-avisos{display:grid;gap:8px;margin:0 0 18px}",
      "#tab-custos .cg-aviso{border-left:4px solid var(--laranja);background:var(--sup);border-radius:8px;padding:10px 14px;font-size:13px;line-height:1.45;border-top:1px solid var(--border2);border-right:1px solid var(--border2);border-bottom:1px solid var(--border2)}",
      "#tab-custos .cg-aviso.v{border-left-color:var(--vermelho)}#tab-custos .cg-aviso.ok{border-left-color:var(--verde-esc)}",
      "#tab-custos .cg-cab{display:flex;flex-wrap:wrap;gap:12px;align-items:center;margin-bottom:14px}#tab-custos .cg-cab h3{margin:0;font-size:20px;color:var(--azul-esc);flex:1 1 240px;overflow-wrap:anywhere}",
      "#tab-custos .cg-leg{font-size:11px;color:var(--text3);margin-top:10px;line-height:1.5}",
      "@media(max-width:900px){#tab-custos .cg-kpis2{grid-template-columns:repeat(2,minmax(0,1fr))}}",
      "@media(max-width:520px){#tab-custos .cg-kpis2{grid-template-columns:1fr}#tab-custos .cg-volta{width:100%}}"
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
    carregando = fetch(ARQ + "?h=" + hora, { cache: "no-cache" }).then(function (r) {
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

  function tiposTabela(orc, real) {
    var h = '<div class="tbl-wrap"><table><thead><tr><th>Tipo de custo</th><th class="col-num">Orçado</th><th class="col-num">Realizado</th><th class="col-num">Saldo</th><th class="col-num">% realizado</th><th class="col-num">Peso no realizado</th></tr></thead><tbody>';
    var tr = real.reduce(function (a, b) { return a + (b || 0); }, 0), to = orc.reduce(function (a, b) { return a + (b || 0); }, 0);
    TIPOS.forEach(function (n, i) {
      var o = orc[i] || 0, r = real[i] || 0;
      h += "<tr><td><b>" + n + '</b></td><td class="num">' + brl(o) + '</td><td class="num">' + brl(r) + "</td>" + saldoTd(o - r) + '<td class="num">' + barra(pct(r, o), 0) + '</td><td class="num">' + (tr ? (r / tr * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%" : "—") + "</td></tr>";
    });
    h += '<tr class="cg-tot"><td>Total</td><td class="num">' + brl(to) + '</td><td class="num">' + brl(tr) + "</td>" + saldoTd(to - tr, true) + '<td class="num">' + barra(pct(tr, to), 0) + '</td><td class="num">100%</td></tr>';
    return h + "</tbody></table></div>";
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
    var o = D.obras, tot = { orc: 0, real: 0, sem: 0, nSem: 0, acima: 0, ins: 0, temIns: false, orcT: [0, 0, 0, 0], realT: [0, 0, 0, 0], pago: 0, etapasAcima: 0, estoque: 0 };
    o.forEach(function (x) {
      tot.orc += x.orcado || 0; tot.real += x.realizado || 0; tot.pago += x.pago || 0; tot.estoque += x.estoque || 0;
      if (Math.abs(x._sem) > 0.5) { tot.sem += x._sem; tot.nSem++; }
      if (x._saldo < -0.5) tot.acima++;
      tot.etapasAcima += x._acima;
      if (x._ins !== null) { tot.ins += x._ins; tot.temIns = true; }
      for (var i = 0; i < 4; i++) { tot.orcT[i] += (x.orc_tipos || [])[i] || 0; tot.realT[i] += (x.real_tipos || [])[i] || 0; }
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
      mini("Fora do relatório de insumos", tot.temIns ? brl0(fora) : "—", tot.temIns ? "custo que as outras abas não mostram (" + pctTxt(pct(fora, tot.real)) + " do realizado)" : "abra a Visão Geral uma vez para comparar") +
      mini("Custos sem apropriação", brl0(tot.sem), tot.nSem + (tot.nSem === 1 ? " obra tem" : " obras têm") + " custo lançado sem etapa") +
      mini("Etapas acima do orçado", String(tot.etapasAcima), "somando todas as obras") +
      mini("Já pago", brl0(tot.pago), tot.real ? pctTxt(pct(tot.pago, tot.real)) + " do realizado" + (tot.estoque > 0.5 ? " · estoque parado " + brl0(tot.estoque) : "") : "") +
      "</div>" +
      '<div class="sec"><span class="cond">Por tipo de custo</span></div><div class="card"><p class="desc">Todas as obras somadas. Mostra onde o dinheiro está indo e qual tipo está estourando.</p>' + tiposTabela(tot.orcT, tot.realT) + "</div>" +
      '<div class="sec"><span class="cond">Obra por obra</span></div><div class="card">' +
      '<p class="desc">Clique numa obra para abrir as etapas. A barra é o quanto do orçado já foi gasto; o risco azul é a evolução física, quando ela está preenchida no Mais Controle. Clique no título de uma coluna para ordenar.</p>' +
      '<div class="cg-filtros"><div class="fcampo"><label for="cg-busca">Buscar obra</label><input id="cg-busca" type="search" placeholder="Quadra, lote, setor…" value="' + e(BUSCA) + '" autocomplete="off"></div>' +
      '<div class="fcampo"><label for="cg-filtro">Mostrar</label><select id="cg-filtro">' +
      [["", "Todas as obras"], ["acima", "Acima do orçado"], ["quase", "Perto do limite (90% ou mais)"], ["etapas", "Com etapa estourada"], ["sem", "Com custo sem apropriação"], ["fora", "Com custo em etapa fora do orçamento"], ["frente", "Custo à frente da evolução física"]].map(function (x) { return '<option value="' + x[0] + '"' + (FILTRO === x[0] ? " selected" : "") + ">" + x[1] + "</option>"; }).join("") +
      "</select></div></div>" +
      '<div class="tbl-wrap alta" id="cg-tobras">' + tabelaObras() + "</div>" +
      '<p class="cg-leg"><b>Fora dos insumos</b>: realizado completo menos o realizado do relatório de insumos (o que a visão antiga deixava de fora). <b>Sem apropriação</b>: custo lançado na obra sem etapa; vale apropriar no Mais Controle para a etapa certa.</p></div>';
    el("cg-corpo").innerHTML = h;
  }

  /* ------------------------------ uma obra ------------------------------ */
  function pintarObra(o) {
    var c = D.cols, ix = {}; c.forEach(function (n, i) { ix[n] = i; });
    var avisos = [];
    if (o._saldo < -0.5) avisos.push(["v", "<b>Obra acima do orçado em " + brl(-o._saldo) + "</b> (" + pctTxt(o._pct) + " do orçado)."]);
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
    if (o._foraIns !== null && o._foraIns > 0.5) avisos.push(["ok", "<b>" + brl(o._foraIns) + " não é compra de insumo</b> (" + pctTxt(pct(o._foraIns, o.realizado)) + " do realizado): é o que as outras abas desta tela não mostram."]);
    if (!avisos.length) avisos.push(["ok", "Nenhum alerta: a obra está dentro do orçado em todas as etapas."]);
    var traco = '<td class="num" style="color:var(--text4)">—</td>';

    var h = '<div class="cg-cab"><button class="cg-volta" type="button" id="cg-voltar">← Todas as obras</button><h3>' + e(o.obra_nome) + "</h3></div>" +
      '<div class="kpis">' + kpi("Custo orçado", brl0(o.orcado), o.etapas.length + " etapas", "", true) + kpi("Custo realizado", brl0(o.realizado), pctTxt(o._pct) + " do orçado") +
      kpi("Saldo", (o._saldo < 0 ? "− " : "") + brl0(Math.abs(o._saldo)), o._saldo < 0 ? "acima do orçado" : "ainda disponível", o._saldo < 0 ? "vermelho" : "verde") +
      kpi("Evolução física", o._temEvol ? pctTxt(o.evolucao) : "—", o._temEvol ? "média das etapas pelo peso do orçado" : "não preenchida no Mais Controle") + "</div>" +
      '<div class="cg-avisos">' + avisos.map(function (a) { return '<div class="cg-aviso ' + a[0] + '">' + a[1] + "</div>"; }).join("") + "</div>" +
      '<div class="sec"><span class="cond">Etapa por etapa</span></div><div class="card"><p class="desc">A mesma tabela da Gestão de custos do Mais Controle. Clique numa etapa para abrir em mão de obra, material, equipamento e outros.</p><div class="tbl-wrap alta"><table><thead><tr><th>Item</th><th class="col-num">Custo orçado</th><th class="col-num">Custo realizado</th><th class="col-num">Saldo</th><th class="col-num">% custo realizado</th><th class="col-num">Evolução física</th></tr></thead><tbody>';
    o.etapas.forEach(function (t, n) {
      var orc = t[ix.orc_total], real = t[ix.real_total], ab = !!EXP[n];
      var tag = (orc > 0 && real > orc + 0.5) ? '<span class="cg-tag v">estourou</span>' : (!(orc > 0) && real > 0.5 ? '<span class="cg-tag c">sem orçamento</span>' : "");
      h += '<tr class="cg-l" data-cgetapa="' + n + '"><td class="insumo"><span class="cg-seta">' + (ab ? "▼" : "▶") + "</span>" + (t[ix.indice] ? "<b>" + e(t[ix.indice]) + "</b> · " : "") + e(t[ix.nome]) + tag + '</td><td class="num">' + brl(orc) + "</td>" + (SE ? traco + traco + traco : '<td class="num">' + brl(real) + "</td>" + saldoTd(orc - real) + '<td class="num">' + barra(pct(real, orc), t[ix.evolucao]) + "</td>") + '<td class="num">' + (o._temEvol ? pctTxt(t[ix.evolucao]) : "—") + "</td></tr>";
      if (ab) ["mo", "mat", "eq", "out"].forEach(function (k, i) {
        var a = t[ix["orc_" + k]] || 0, b = t[ix["real_" + k]] || 0;
        if (!a && !b) return;
        h += '<tr class="cg-sub"><td>' + TIPOS[i] + '</td><td class="num">' + brl(a) + "</td>" + (SE ? traco + traco + traco : '<td class="num">' + brl(b) + "</td>" + saldoTd(a - b) + '<td class="num">' + pctTxt(pct(b, a)) + "</td>") + "<td></td></tr>";
      });
    });
    if (Math.abs(o._sem) > 0.5) h += '<tr class="cg-fora"><td class="insumo"><span class="cg-seta"></span>Custos sem apropriação</td><td class="num">—</td><td class="num">' + brl(o._sem) + "</td>" + saldoTd(-o._sem) + '<td class="num">' + pctTxt(pct(o._sem, o.realizado)) + ' do realizado</td><td></td></tr>';
    if ((o.estoque || 0) > 0.5) h += '<tr class="cg-fora"><td class="insumo"><span class="cg-seta"></span>Estoque disponível (comprado e ainda não usado)</td><td class="num">—</td><td class="num">' + brl(o.estoque) + '</td><td></td><td></td><td></td></tr>';
    h += '<tr class="cg-tot"><td>Total</td><td class="num">' + brl(o.orcado) + '</td><td class="num">' + brl(o.realizado) + "</td>" + saldoTd(o._saldo, true) + '<td class="num">' + barra(o._pct, o.evolucao) + '</td><td class="num">' + (o._temEvol ? pctTxt(o.evolucao) : "—") + "</td></tr></tbody></table></div></div>" +
      '<div class="sec"><span class="cond">Por tipo de custo</span></div><div class="card">' + tiposTabela(o.orc_tipos || [], o.real_tipos || []) +
      '<p class="cg-leg">' + ((o.pago || 0) > 0 ? "Já pago: <b>" + brl(o.pago) + "</b> (" + pctTxt(pct(o.pago, o.realizado)) + " do realizado); a pagar: <b>" + brl(Math.max(0, (o.realizado || 0) - (o.pago || 0))) + "</b>. " : "") + (o._ins !== null ? "Realizado só de insumos (outras abas): <b>" + brl(o._ins) + "</b>." : "") + "</p></div>";
    el("cg-corpo").innerHTML = h;
    try { el("tab-custos").scrollIntoView({ block: "start" }); } catch (x) {}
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
    if (o) pintarObra(o); else { ABERTA = ""; pintarGeral(); }
  }

  /* ------------------------------ montagem e eventos ------------------------------ */
  function montar() {
    var tabs = document.querySelector("#conteudo .tabs"), ref = el("tab-principal");
    if (!tabs || !ref || el("tab-custos")) return false;
    estilo();
    var bt = document.createElement("button");
    bt.className = "tab"; bt.dataset.tab = "custos"; bt.type = "button";
    bt.innerHTML = 'Gestão de Custos <span class="cg-novo">COMPLETO</span>';
    bt.addEventListener("click", function () { window.trocarTab("custos"); });
    var seg = tabs.querySelector('.tab[data-tab="obra"]');
    tabs.insertBefore(bt, seg || null);
    var sec = document.createElement("section");
    sec.id = "tab-custos"; sec.className = "hide"; sec.innerHTML = '<div id="cg-corpo"></div>';
    ref.parentNode.insertBefore(sec, ref.nextSibling);

    var antigo = window.trocarTab;
    window.trocarTab = function (nome) {
      var meu = nome === "custos", vb = el("visao-bar");
      if (vb) vb.style.display = meu ? "none" : "";
      if (!meu) { sec.classList.add("hide"); bt.classList.remove("on"); return antigo.apply(this, arguments); }
      document.querySelectorAll("#conteudo .tab").forEach(function (t) { t.classList.toggle("on", t.dataset.tab === "custos"); });
      ["principal", "obra", "insumos", "historico", "curva"].forEach(function (n) { var s = el("tab-" + n); if (s) s.classList.add("hide"); });
      sec.classList.remove("hide");
      try { history.replaceState(null, "", "#custos"); } catch (x) {}
      pintar();
    };

    sec.addEventListener("click", function (ev) {
      var t = ev.target;
      var th = t.closest && t.closest("[data-cgord]");
      if (th) { var col = th.dataset.cgord; if (ORD.col === col) ORD.dir *= -1; else ORD = { col: col, dir: col === "obra_nome" || col === "_saldo" ? 1 : -1 }; el("cg-tobras").innerHTML = tabelaObras(); return; }
      var tr = t.closest && t.closest("[data-cgobra]");
      if (tr) { ABERTA = tr.dataset.cgobra; EXP = {}; pintar(); return; }
      var te = t.closest && t.closest("[data-cgetapa]");
      if (te) { var n = te.dataset.cgetapa; EXP[n] = !EXP[n]; var y = window.scrollY; pintarObra(POR_ID[ABERTA]); window.scrollTo(0, y); return; }
      if (t.id === "cg-voltar") { ABERTA = ""; pintar(); }
    });
    sec.addEventListener("input", function (ev) { if (ev.target.id === "cg-busca") { BUSCA = ev.target.value; el("cg-tobras").innerHTML = tabelaObras(); } });
    sec.addEventListener("change", function (ev) { if (ev.target.id === "cg-filtro") { FILTRO = ev.target.value; el("cg-tobras").innerHTML = tabelaObras(); } });

    /* aviso na Visão Geral: aqueles números são só dos insumos */
    var k = el("kpis");
    if (k && !el("cg-dica")) {
      var d = document.createElement("p");
      d.id = "cg-dica"; d.style.cssText = "font-size:12px;color:var(--text3);margin:-12px 0 20px";
      d.innerHTML = 'Estes totais são só do <b>relatório de insumos</b>. O custo completo de cada obra, com o que não é insumo, está na aba <a href="#custos" id="cg-ir" style="color:var(--azul);font-weight:800">Gestão de Custos</a>.';
      k.parentNode.insertBefore(d, k.nextSibling);
      d.addEventListener("click", function (ev) { if (ev.target.id === "cg-ir") { ev.preventDefault(); window.trocarTab("custos"); } });
    }
    if (location.hash === "#custos") window.trocarTab("custos");
    return true;
  }
  /* abre direto numa obra (o Tijolinho e outras telas usam): analiseCustosAbrir("nome ou id") */
  window.analiseCustosAbrir = function (quem) {
    if (!el("tab-custos") && !montar()) return;
    carregar().then(function () {
      var q = String(quem || "").toLowerCase(), o = D.obras.filter(function (x) { return x.obra_id === quem || String(x.obra_nome || "").toLowerCase() === q; })[0] || D.obras.filter(function (x) { return q && String(x.obra_nome || "").toLowerCase().indexOf(q) >= 0; })[0];
      ABERTA = o ? (o.obra_id || o.obra_nome) : ""; EXP = {}; window.trocarTab("custos");
    }).catch(function () { window.trocarTab("custos"); });
  };

  function tentar(n) {
    var c = el("conteudo");
    if (c && !c.classList.contains("hide") && typeof window.trocarTab === "function") { montar(); return; }
    if (n < 40) setTimeout(function () { tentar(n + 1); }, 250);      /* sem acesso ANÁLISES: o conteúdo nunca aparece e a aba também não */
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { tentar(0); }); else tentar(0);
})();
