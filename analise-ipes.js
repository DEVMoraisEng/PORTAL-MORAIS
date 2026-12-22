/* ===== ANÁLISE · FICHA E VISITA (Reserva dos Ipês) — 22/12/2026, pedido do Felipe =====================
 * Aba "Ficha e visita" da Análise de Marketing. Lê os leads do Supabase (o mesmo link da Morais da aba
 * "Leads Ipês", guardado só neste aparelho) e mostra:
 *   1) de qual campanha/anúncio vêm os leads com FICHA preenchida e os com VISITA marcada
 *      (cruza o telefone com as planilhas de campanha — mkCampanhas);
 *   2) em que HORA (Brasília) chegam os leads, as fichas e as visitas;
 *   3) as TRANSMISSÕES (foto de 22/12) e quantos leads chegaram nas 24 h seguintes.
 * Só números agregados: nenhum nome ou telefone aparece na tela. O link da Morais nunca vai neste arquivo
 * (o repositório é público).
 * Uso: AnaliseIpes.abrir(elemento, { api, xTel, escA, aoPedirLink, chaveLink })
 * ======================================================================================================== */
(function () {
  "use strict";

  var FUSO = "America/Sao_Paulo";
  var DIAS = ["domingo", "segunda", "terça", "quarta", "quinta", "sexta", "sábado"];

  /* Foto das transmissões (Studio → Transmissões, 22/12/2026). Início = startAt (ou criação, quando não há). */
  var TRANSMISSOES = [
    { nome: "Leads pendentes (Disparo ativo)", ini: "2026-11-25T15:03:35Z", env: 68, ent: 65 },
    { nome: "Clientes disparos", ini: "2026-12-16T15:10:52Z", env: 1, ent: 1 },
    { nome: "Disparo sem identificação", ini: "2026-12-16T15:15:44Z", env: 1, ent: 1 },
    { nome: "Clientes disparos · My Broker", ini: "2026-12-16T15:18:12Z", env: 100, ent: 99 },
    { nome: "Disparo sem identificação · My Broker", ini: "2026-12-16T15:20:49Z", env: 58, ent: 47 },
    { nome: "Disparo sem identificação · Gerliane", ini: "2026-12-17T15:00:42Z", env: 59, ent: 51 },
    { nome: "Clientes disparos · Gerliane", ini: "2026-12-17T15:01:34Z", env: 100, ent: 93 },
    { nome: "Clientes disparos · Luxury", ini: "2026-12-18T13:37:54Z", env: 100, ent: 91 },
    { nome: "Disparo sem identificação · Luxury", ini: "2026-12-18T13:38:32Z", env: 58, ent: 48 }
  ];

  var fmtHora = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, hour: "2-digit", hourCycle: "h23" });
  var fmtDia = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, weekday: "long" });
  var fmtData = new Intl.DateTimeFormat("pt-BR", { timeZone: FUSO, day: "2-digit", month: "2-digit" });

  function horaBR(iso) { return parseInt(fmtHora.format(new Date(iso)), 10) % 24; }
  function diaBR(iso) { var s = fmtDia.format(new Date(iso)).toLowerCase(); for (var i = 0; i < 7; i++) if (s.indexOf(DIAS[i]) === 0) return i; return 0; }
  function pc(a, b) { return b ? Math.round(a * 1000 / b) / 10 : 0; }
  function pcT(a, b) { return pc(a, b).toLocaleString("pt-BR") + "%"; }

  /* "Renda 0 a R$ 4.000 · Vigilante" = preencheu; "não preencheu" = não */
  function fichaOk(l) { var s = String(l.dados_preenchidos || "").trim(); return !!s && !/^n[aã]o\s+preench/i.test(s); }
  /* "sábado, 19/12, às 15:00" = marcou; "não marcou" = não */
  function visitaOk(l) { var s = String(l.visita || "").trim(); return !!s && !/^n[aã]o\s+marc/i.test(s); }
  function horaVisita(l) { var m = String(l.visita || "").match(/(\d{1,2}):(\d\d)/); return m ? parseInt(m[1], 10) : null; }

  function barra(v, max, cor) {
    var w = max ? Math.max(v ? 3 : 0, Math.round(v * 100 / max)) : 0;
    return '<div style="display:flex;align-items:center;gap:6px"><div style="flex:1;background:var(--bg3);border-radius:4px;height:12px;min-width:60px">' +
      '<div style="width:' + w + '%;height:12px;border-radius:4px;background:' + cor + '"></div></div>' +
      '<b style="min-width:20px;text-align:right;font-variant-numeric:tabular-nums">' + v + '</b></div>';
  }
  function kpi(n, r, sub) {
    return '<div class="kpi"><div class="n">' + n + '</div><div class="r">' + r + '</div>' + (sub ? '<div class="p">' + sub + '</div>' : "") + '</div>';
  }

  function abrir(el, ctx) {
    var esc = ctx.escA;
    var estado = { periodo: "tudo", d: null, camp: undefined };

    function cod() { try { return localStorage.getItem(ctx.chaveLink) || ""; } catch (e) { return ""; } }

    async function carregar() {
      var c = cod();
      if (!c) {
        el.innerHTML = '<div class="painel" style="max-width:640px"><div class="tit"><span class="cond">Ficha e visita</span></div>' +
          '<p class="dica" style="margin-bottom:12px">Esta análise usa o <b>link da Morais</b> do painel de leads. Abra a aba <b>Leads Ipês</b>, cole o link ' +
          'uma vez e volte aqui.</p><button class="btn pri" type="button" id="aipes-ir">Ir para Leads Ipês</button></div>';
        el.querySelector("#aipes-ir").onclick = function () { ctx.aoPedirLink(); };
        return;
      }
      el.innerHTML = '<div class="carregando">Lendo os leads do Ipês…</div>';
      try { estado.d = await window.IpesPainel.testar(c); }
      catch (e) { el.innerHTML = '<div class="aviso erro">Não consegui ler os leads: ' + esc(e && e.message || e) + '</div>'; return; }
      estado.camp = undefined;
      desenhar();
      carregarCampanhas();
    }

    function leadsDoPeriodo() {
      var ls = (estado.d.leads || []).filter(function (l) { return !l.teste; });
      if (estado.periodo === "tudo") return ls;
      var lim = Date.now() - parseInt(estado.periodo, 10) * 86400000;
      return ls.filter(function (l) { return new Date(l.criado_em).getTime() >= lim; });
    }

    function desenhar() {
      var ls = leadsDoPeriodo();
      var fichas = ls.filter(fichaOk), visitas = ls.filter(visitaOk);
      var datas = ls.map(function (l) { return new Date(l.criado_em).getTime(); }).sort();
      var intervalo = datas.length ? fmtData.format(new Date(datas[0])) + " a " + fmtData.format(new Date(datas[datas.length - 1])) : "—";

      var h = '<div class="painel"><div class="tit"><span class="cond">Ficha e visita · Reserva dos Ipês</span><em>' + intervalo + '</em></div>' +
        '<div class="filtros" style="margin-bottom:12px"><label class="dica">Período: <select id="aipes-per" aria-label="Período">' +
        [["tudo", "Todo o período"], ["7", "Últimos 7 dias"], ["14", "Últimos 14 dias"], ["30", "Últimos 30 dias"]].map(function (o) {
          return '<option value="' + o[0] + '"' + (estado.periodo === o[0] ? " selected" : "") + '>' + o[1] + '</option>';
        }).join("") + '</select></label> <button class="lnk" type="button" id="aipes-rec">Atualizar</button></div>' +
        '<div class="kpis">' +
        kpi(ls.length, "Leads que chegaram", "no painel dos corretores") +
        kpi(fichas.length, "Ficha preenchida", pcT(fichas.length, ls.length) + " dos leads") +
        kpi(visitas.length, "Visita marcada", pcT(visitas.length, ls.length) + " dos leads") +
        kpi(ls.filter(function (l) { return fichaOk(l) && visitaOk(l); }).length, "Ficha + visita", "os dois") +
        '</div>';
      if (ls.length < 50) h += '<div class="aviso at" style="margin-top:12px">Poucos leads (' + ls.length + '): os horários abaixo mostram uma tendência, não uma conclusão. Vale reler quando passar de 50.</div>';
      h += '</div>';

      h += '<div class="painel" id="aipes-camp" style="margin-top:14px"></div>';
      h += blocoHora(ls);
      h += blocoDia(ls);
      h += blocoTransmissoes(ls);
      el.innerHTML = h;
      el.querySelector("#aipes-per").onchange = function () { estado.periodo = this.value; desenhar(); pintarCampanhas(); };
      el.querySelector("#aipes-rec").onclick = function () { carregar(); };
      pintarCampanhas();
    }

    /* ---------- horário ---------- */
    function blocoHora(ls) {
      var H = [], i;
      for (i = 0; i < 24; i++) H.push({ l: 0, f: 0, v: 0, vm: 0 });
      ls.forEach(function (l) {
        var hh = horaBR(l.criado_em); H[hh].l++; if (fichaOk(l)) H[hh].f++; if (visitaOk(l)) H[hh].v++;
        var hv = horaVisita(l); if (visitaOk(l) && hv != null && hv >= 0 && hv < 24) H[hv].vm++;
      });
      var max = 0; H.forEach(function (x) { max = Math.max(max, x.l); });
      var pico = function (k) { var b = -1, bv = 0; H.forEach(function (x, n) { if (x[k] > bv) { bv = x[k]; b = n; } }); return b < 0 ? "—" : b + "h (" + bv + ")"; };
      var faixas = [["Madrugada (0h–6h)", 0, 6], ["Manhã (6h–12h)", 6, 12], ["Tarde (12h–18h)", 12, 18], ["Noite (18h–24h)", 18, 24]].map(function (f) {
        var s = { l: 0, f: 0, v: 0 }; for (var n = f[1]; n < f[2]; n++) { s.l += H[n].l; s.f += H[n].f; s.v += H[n].v; }
        return '<tr><td class="nome">' + f[0] + '</td><td class="num">' + s.l + '</td><td class="num">' + s.f + ' <span class="muted">(' + pcT(s.f, s.l) + ')</span></td><td class="num">' + s.v + ' <span class="muted">(' + pcT(s.v, s.l) + ')</span></td></tr>';
      }).join("");
      var linhas = "";
      for (i = 0; i < 24; i++) {
        var x = H[i]; if (!x.l && !x.vm && (i < 6 || i > 22)) continue;
        linhas += '<tr><td class="num"><b>' + i + 'h</b></td><td>' + barra(x.l, max, "var(--text3)") + '</td><td>' + barra(x.f, max, "var(--azul)") + '</td><td>' + barra(x.v, max, "var(--verde)") + '</td><td class="num">' + (x.vm || "·") + '</td></tr>';
      }
      return '<div class="painel" style="margin-top:14px"><div class="tit"><span class="cond">Em que horário chegam</span><em>hora de Brasília · hora em que o lead chegou ao painel</em></div>' +
        '<p class="dica" style="margin-bottom:10px">Mais leads: <b>' + pico("l") + '</b> · mais fichas preenchidas: <b>' + pico("f") + '</b> · mais visitas marcadas: <b>' + pico("v") + '</b>.</p>' +
        '<div class="tbl-wrap"><table><thead><tr><th>Faixa</th><th>Leads</th><th>Fichas</th><th>Visitas</th></tr></thead><tbody>' + faixas + '</tbody></table></div>' +
        '<div class="tbl-wrap alta" style="margin-top:12px"><table><thead><tr><th>Hora</th><th>Leads</th><th>Fichas preenchidas</th><th>Visitas marcadas</th><th>Visitas <span class="muted">(hora combinada)</span></th></tr></thead><tbody>' + linhas + '</tbody></table></div>' +
        '<p class="dica" style="margin-top:8px">A última coluna é a hora que o cliente escolheu para a visita (não a hora em que preencheu).</p></div>';
    }

    /* ---------- dia da semana ---------- */
    function blocoDia(ls) {
      var D = []; for (var i = 0; i < 7; i++) D.push({ l: 0, f: 0, v: 0 });
      ls.forEach(function (l) { var d = diaBR(l.criado_em); D[d].l++; if (fichaOk(l)) D[d].f++; if (visitaOk(l)) D[d].v++; });
      var max = 0; D.forEach(function (x) { max = Math.max(max, x.l); });
      var linhas = [1, 2, 3, 4, 5, 6, 0].map(function (d) {
        var x = D[d]; return '<tr><td class="nome">' + DIAS[d] + '</td><td>' + barra(x.l, max, "var(--text3)") + '</td><td>' + barra(x.f, max, "var(--azul)") + '</td><td>' + barra(x.v, max, "var(--verde)") + '</td></tr>';
      }).join("");
      return '<div class="painel" style="margin-top:14px"><div class="tit"><span class="cond">Em que dia da semana</span></div>' +
        '<div class="tbl-wrap"><table><thead><tr><th>Dia</th><th>Leads</th><th>Fichas preenchidas</th><th>Visitas marcadas</th></tr></thead><tbody>' + linhas + '</tbody></table></div></div>';
    }

    /* ---------- transmissões ---------- */
    function blocoTransmissoes(ls) {
      var linhas = TRANSMISSOES.map(function (t) {
        var ini = new Date(t.ini).getTime(), fim = ini + 86400000;
        var jan = ls.filter(function (l) { var c = new Date(l.criado_em).getTime(); return c >= ini && c < fim; });
        var comF = jan.filter(fichaOk).length, comV = jan.filter(visitaOk).length;
        var antiga = ini < Date.now() - 0 && ini < new Date("2026-12-16T00:00:00Z").getTime();
        return '<tr><td class="nome">' + esc(t.nome) + '</td><td class="num">' + fmtData.format(new Date(t.ini)) + " " + horaBR(t.ini) + 'h</td><td class="num">' + t.env + '</td><td class="num">' + t.ent + ' <span class="muted">(' + pcT(t.ent, t.env) + ')</span></td>' +
          (antiga ? '<td class="num muted" colspan="3">antes do painel de leads</td>' : '<td class="num">' + jan.length + '</td><td class="num">' + comF + '</td><td class="num">' + comV + '</td>') + '</tr>';
      }).join("");
      return '<div class="painel" style="margin-top:14px"><div class="tit"><span class="cond">Transmissões</span><em>foto de 22/12/2026 (Studio → Transmissões)</em></div>' +
        '<div class="tbl-wrap alta"><table><thead><tr><th>Transmissão</th><th>Início</th><th>Enviados</th><th>Entregues</th><th>Leads nas 24 h seguintes</th><th>Com ficha</th><th>Com visita</th></tr></thead><tbody>' + linhas + '</tbody></table></div>' +
        '<p class="dica" style="margin-top:8px">As três últimas colunas contam os leads que chegaram ao painel nas 24 h depois do início de cada transmissão. É uma <b>coincidência de horário, não prova</b> de que o lead veio dela: as janelas se sobrepõem e a campanha do anúncio também traz leads no mesmo período. Esta tabela é uma foto: para atualizar, é preciso reler as Transmissões do Studio.</p></div>';
    }

    /* ---------- campanhas (cruza o telefone com as planilhas) ---------- */
    async function carregarCampanhas() {
      var C = (window.ST && window.ST.C) || null;
      if (!C) {
        var r = await Promise.race([ctx.api({ action: "mkCampanhas" }), new Promise(function (res) { setTimeout(function () { res({ ok: false, erro: "o servidor demorou demais para responder" }); }, 30000); })]);
        if (r && r.ok) C = r; else { estado.camp = { erro: (r && r.erro) || "sem resposta" }; pintarCampanhas(); return; }
      }
      var mapa = {};
      (C.abas || []).forEach(function (a) {
        (a.leads || []).forEach(function (cl) { var t = ctx.xTel(cl.tel); if (t) { var o = mapa[t]; if (!o || String(cl.t || "") > String(o.t || "")) mapa[t] = cl; } });
      });
      estado.camp = { mapa: mapa };
      pintarCampanhas();
    }

    function pintarCampanhas() {
      var box = el.querySelector("#aipes-camp"); if (!box) return;
      var tit = '<div class="tit"><span class="cond">De qual campanha vêm</span><em>cruza o telefone do lead com as planilhas de campanha</em></div>';
      if (estado.camp === undefined) { box.innerHTML = tit + '<div class="carregando">Lendo as planilhas de campanha…</div>'; return; }
      if (estado.camp.erro) {
        box.innerHTML = tit + '<div class="aviso at">Não consegui ler as planilhas de campanha agora (' + esc(estado.camp.erro) + '). Os números de horário e de transmissões abaixo não dependem disso. ' +
          '<button class="lnk" type="button" id="aipes-tc">Tentar de novo</button></div>';
        box.querySelector("#aipes-tc").onclick = function () { estado.camp = undefined; pintarCampanhas(); carregarCampanhas(); };
        return;
      }
      var ls = leadsDoPeriodo(), mapa = estado.camp.mapa, porAd = {}, porSet = {}, sem = { n: 0, f: 0, v: 0 }, casou = 0;
      ls.forEach(function (l) {
        var cl = mapa[ctx.xTel(l.cliente_telefone)], f = fichaOk(l) ? 1 : 0, v = visitaOk(l) ? 1 : 0;
        if (!cl) { sem.n++; sem.f += f; sem.v += v; return; }
        casou++;
        var a = cl.ad || "(sem nome do anúncio)", s = cl.adset || "(sem nome do conjunto)";
        (porAd[a] = porAd[a] || { n: 0, f: 0, v: 0 }); porAd[a].n++; porAd[a].f += f; porAd[a].v += v;
        (porSet[s] = porSet[s] || { n: 0, f: 0, v: 0 }); porSet[s].n++; porSet[s].f += f; porSet[s].v += v;
      });
      function tab(obj, rot) {
        var ks = Object.keys(obj).sort(function (a, b) { return obj[b].f - obj[a].f || obj[b].v - obj[a].v || obj[b].n - obj[a].n; });
        if (!ks.length) return '<p class="dica">Nenhum lead do Ipês deste período bateu com a planilha.</p>';
        return '<div class="tbl-wrap"><table><thead><tr><th>' + rot + '</th><th>Leads</th><th>Ficha preenchida</th><th>Visita marcada</th></tr></thead><tbody>' + ks.map(function (k) {
          var x = obj[k]; return '<tr><td class="nome">' + esc(k) + '</td><td class="num">' + x.n + '</td><td class="num">' + x.f + ' <span class="muted">(' + pcT(x.f, x.n) + ')</span></td><td class="num">' + x.v + ' <span class="muted">(' + pcT(x.v, x.n) + ')</span></td></tr>';
        }).join("") + '</tbody></table></div>';
      }
      box.innerHTML = tit +
        '<p class="dica" style="margin-bottom:10px">' + casou + ' de ' + ls.length + ' leads bateram com uma campanha (' + pcT(casou, ls.length) + '). ' +
        'Os outros ' + sem.n + ' (com ' + sem.f + ' fichas e ' + sem.v + ' visitas) não aparecem nas planilhas: vieram do site, da lista da imobiliária ou com número diferente.</p>' +
        '<div style="display:grid;gap:14px"><div><div class="dica" style="margin-bottom:4px"><b>Por anúncio</b></div>' + tab(porAd, "Anúncio") + '</div>' +
        '<div><div class="dica" style="margin-bottom:4px"><b>Por conjunto</b></div>' + tab(porSet, "Conjunto") + '</div></div>';
    }

    carregar();
  }

  window.AnaliseIpes = { abrir: abrir };
})();
