/* ===== ORÇAMENTO POR DENTRO: etapa > subetapa > composição > insumo (25/12/2026, pedido do dono) =====
 * "Eu queria ver dentro do orçamento as subetapas deles e quais subetapas são estouradas. E dentro das subetapas,
 *  quais insumos ou composições estão estouradas. E se for composição, dentro da composição, ver os insumos dela."
 *
 * Usado pela aba Gestão de Custos (analise-custos.js) e pelo Tijolinho (tijolinho.js). Só faz conta, não desenha nada.
 * DE ONDE VEM (tudo publicado pelo robô do OR-ADO-REALIZADO, só totais, sem dado de cliente):
 *   analise_custos.json  etapa por etapa, orçado e realizado COMPLETOS (Gestão de custos do Mais Controle)
 *   analise_etapas.json  insumo por insumo em cada etapa, orçado e realizado
 *   analise_arvore.json  o ORÇAMENTO por dentro (subetapa, composição, insumo)
 *
 * O PONTO QUE TEM DE FICAR CLARO NA TELA: o Mais Controle só registra GASTO por ETAPA (conferido nas 183 obras em
 * 25/12/2026: nenhum lançamento abaixo dela). Então o realizado da subetapa e da composição é DISTRIBUÍDO: o gasto de
 * cada insumo na etapa é dividido entre os lugares da etapa onde ele foi orçado, na proporção do orçado de cada lugar.
 * O que foi comprado sem estar no orçamento da etapa fica à parte (fora), e o gasto que não é insumo também (resto).
 */
(function () {
  "use strict";
  if (window.custosArvore) return;
  var RAIZ = (function () { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]*$/, "") : ""; })();
  var pr = null, D = null, feitas = {};
  /* 26/12/2026: os arquivos de custo saíram do repositório público. O servidor (ação analiseArquivo) confere o acesso
     ANÁLISES e dá um link de 2 minutos do depósito privado. Se não der, tenta o arquivo antigo do site (reserva, até ele sair). */
  async function arquivo(nome) {
    try {
      if (typeof chamar === "function") {
        var j = await chamar({ action: "analiseArquivo", arquivo: nome }, 30000);
        if (j && j.ok && j.url) { var rp = await fetch(j.url); if (rp.ok) return rp; }
      }
    } catch (x) {}
    return fetch(RAIZ + "dist/analise/" + nome + "?h=" + new Date().toISOString().slice(0, 13), { cache: "no-cache" });
  }
  window.arquivoAnalise = arquivo;

  function norm(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim(); }
  function ordem(a, b) {
    var x = String(a).split("."), y = String(b).split(".");
    for (var i = 0; i < Math.max(x.length, y.length); i++) { var d = (parseInt(x[i], 10) || 0) - (parseInt(y[i], 10) || 0); if (d) return d; }
    return 0;
  }
  async function ler(nome, obrigatorio) {
    var r = await arquivo(nome);
    if (!r.ok) { if (obrigatorio) throw new Error(nome + " HTTP " + r.status); return null; }
    try { return await r.json(); } catch (x) { if (obrigatorio) throw x; return null; }
  }
  function carregar() {
    if (D) return Promise.resolve(D);
    if (pr) return pr;
    pr = Promise.all([ler("analise_custos.json", true), ler("analise_etapas.json", false), ler("analise_arvore.json", false)]).then(function (v) {
      var c = v[0], e = v[1], a = v[2];
      if (!c || !Array.isArray(c.obras) || !Array.isArray(c.cols)) throw new Error("formato");
      var d = { custos: c, cx: {}, porId: {}, insumos: {}, arv: {}, A: a, temArvore: !!(a && a.obras), atualizado: c.updated_at };
      c.cols.forEach(function (n, i) { d.cx[n] = i; });
      c.obras.forEach(function (o) { d.porId[o.obra_id] = o; });
      if (e && e.cols && e.linhas) {
        var ix = {}; e.cols.forEach(function (n, i) { ix[n] = i; });
        e.linhas.forEach(function (l) {
          var ob = e.obras[l[ix.obra]], et = e.etapas[l[ix.etapa]]; if (!ob) return;
          (d.insumos[ob[0]] || (d.insumos[ob[0]] = [])).push({ etapa: String((et && et[0]) || ""), etapaNome: (et && et[1]) || "", codigo: String(l[ix.codigo] == null ? "" : l[ix.codigo]).trim(), nome: l[ix.insumo] || "", un: l[ix.unidade] || "",
            qo: Number(l[ix.qtd_orcada]) || 0, qr: Number(l[ix.qtd_realizada]) || 0, orc: Number(l[ix.ct_orcado]) || 0, real: Number(l[ix.ct_realizado]) || 0 });
        });
      }
      if (d.temArvore) a.obras.forEach(function (o) { d.arv[o.obra_id] = o; });
      D = d; return d;
    }).catch(function (x) { pr = null; throw x; });
    return pr;
  }

  function no(tipo, nome, orc, qtd, un, codigo, indice) { return { tipo: tipo, nome: nome || "(sem nome)", orc: orc || 0, qtd: qtd || 0, un: un || "", codigo: codigo || "", indice: indice || "", real: 0, qreal: 0, filhos: [] }; }
  /* abre a composição nos insumos dela; a soma é acertada para bater com o custo que está no orçamento */
  function abrirComp(pai, ref, fundo) {
    var c = D.A.composicoes[ref]; if (!c || fundo > 6) return;
    (c[3] || []).forEach(function (x) { var i = D.A.insumos[x[0]] || ["", "", ""], q = pai.qtd * x[1]; pai.filhos.push(no("I", i[1], q * x[2], q, i[2], i[0])); });
    (c[4] || []).forEach(function (x) { var s = D.A.composicoes[x[0]] || ["", "", ""], q = pai.qtd * x[1], f = no("C", s[1], q * x[2], q, s[2], s[0]); pai.filhos.push(f); abrirComp(f, x[0], fundo + 1); });
    var soma = pai.filhos.reduce(function (t, f) { return t + f.orc; }, 0);
    if (soma > 0 && pai.orc > 0 && Math.abs(soma - pai.orc) > 0.02) { var k = pai.orc / soma; (function esc(n) { n.filhos.forEach(function (f) { f.orc *= k; esc(f); }); })(pai); }
  }
  function folhas(n, acc) { if (!n.filhos.length) acc.push(n); else n.filhos.forEach(function (f) { folhas(f, acc); }); return acc; }
  function somar(n) { if (n.filhos.length) { n.real = 0; n.filhos.forEach(function (f) { somar(f); n.real += f.real; }); } return n; }

  /* a obra inteira: [etapa com .orc/.real completos, .filhos (orçamento por dentro), .fora (comprado sem orçar), .resto] */
  function obra(id) {
    if (feitas[id]) return feitas[id];
    var o = D.porId[id]; if (!o) return null;
    var cx = D.cx, tem = !!D.arv[id], topo = {}, etapas = [];
    (o.etapas || []).forEach(function (t) {
      var n = no("E", t[cx.nome], t[cx.orc_total], 0, "", "", String(t[cx.indice] || ""));
      n.real = t[cx.real_total] || 0; n.evolucao = t[cx.evolucao] || 0; n.fora = []; n.resto = 0; n.det = false; n.linha = t;
      etapas.push(n); if (n.indice) topo[n.indice] = n;
    });
    if (tem) {
      var por = {};
      D.arv[id].linhas.slice().sort(function (a, b) { return ordem(a[0], b[0]); }).forEach(function (l) {
        var ix = String(l[0]), corte = ix.lastIndexOf(".");
        if (corte < 0 && l[1] === 0) { if (topo[ix]) por[ix] = topo[ix]; return; }
        var pai = por[corte < 0 ? "" : ix.slice(0, corte)]; if (!pai) return;
        var n;
        if (l[1] === 0) n = no("S", l[2], l[4], 0, "", "", ix);
        else if (l[1] === 1) { var c = D.A.composicoes[l[2]] || ["", "", ""]; n = no("C", c[1], l[4], l[3], c[2], c[0], ix); abrirComp(n, l[2], 0); }
        else { var i = D.A.insumos[l[2]] || ["", "", ""]; n = no("I", i[1], l[4], l[3], i[2], i[0], ix); }
        por[ix] = n; pai.filhos.push(n); pai.det = true;
      });
    }
    var linhas = D.insumos[id] || [];
    etapas.forEach(function (et) {
      var minhas = linhas.filter(function (l) { return l.etapa === et.indice; });
      if (!et.det) {                                   /* orçamento ainda não lido: mostra os insumos direto na etapa */
        et.filhos = minhas.filter(function (l) { return l.orc || l.real; }).map(function (l) { var n = no("I", l.nome, l.orc, l.qo, l.un, l.codigo); n.real = l.real; n.qreal = l.qr; return n; });
        et.resto = et.real - et.filhos.reduce(function (t, f) { return t + f.real; }, 0);
        return;
      }
      var cod = {}, nom = {};
      et.filhos.forEach(function (f) { folhas(f, []).forEach(function (x) { if (x.codigo) (cod[x.codigo] || (cod[x.codigo] = [])).push(x); (nom[norm(x.nome)] || (nom[norm(x.nome)] = [])).push(x); }); });
      var somaIns = 0;
      minhas.forEach(function (l) {
        if (!l.real && !l.qr) return;
        somaIns += l.real;
        var alvo = (l.codigo && cod[l.codigo]) || nom[norm(l.nome)];
        if (!alvo) { var n = no("I", l.nome, 0, 0, l.un, l.codigo); n.real = l.real; n.qreal = l.qr; et.fora.push(n); return; }
        var t = alvo.reduce(function (s, x) { return s + x.orc; }, 0);
        alvo.forEach(function (x) { var p = t > 0 ? x.orc / t : 1 / alvo.length; x.real += l.real * p; x.qreal += l.qr * p; });
      });
      et.filhos.forEach(somar);
      et.fora.sort(function (a, b) { return b.real - a.real; });
      et.resto = et.real - somaIns; if (et.resto < 0 && et.resto > -50) et.resto = 0;      /* arredondamento do Mais Controle */
    });
    return (feitas[id] = { obra: o, detalhado: tem, lido_em: tem ? D.arv[id].lido_em : null, etapas: etapas, semReal: !!o.sem_real_etapas });
  }
  function estourou(n) { return n.real > n.orc + 0.5 && n.real > 0.5; }
  /* quantos itens estourados há dentro (sem contar o próprio): serve para o aviso ao lado da etapa */
  /* o mesmo insumo em vários lugares da etapa conta uma vez só */
  function contar(n, tipo) { var v = {}; (function anda(x) { x.filhos.forEach(function (f) { if (f.tipo === tipo && f.orc > 0 && estourou(f)) v[f.codigo || f.indice + f.nome] = 1; anda(f); }); })(n); return Object.keys(v).length; }

  window.custosArvore = { carregar: carregar, obra: obra, estourou: estourou, contar: contar, norm: norm, dados: function () { return D; } };
})();
