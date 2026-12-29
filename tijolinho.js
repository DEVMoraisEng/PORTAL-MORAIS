/* ===== TIJOLINHO: o assistente do portal (24/12/26, pedido do Felipe) =========================
 * Botão flutuante em toda tela interna. A pessoa escreve ou fala; ele responde, por texto e (se ligar) por voz.
 * COMO FUNCIONA
 *   - A conversa vai para o servidor (ação "tijolinho" do PORTAL-API), que guarda a chave do Claude, as instruções e
 *     a lista de ferramentas. Nenhuma chave fica neste arquivo (o repositório é público).
 *   - As FERRAMENTAS rodam AQUI, com a sessão de quem está logado, pelas mesmas leituras e ações das telas: por
 *     isso ele só enxerga o que a pessoa enxerga.
 *   - Ele NUNCA grava sozinho: "dar baixa" vira um cartão; só o clique em Confirmar chama updateVenda / docUpdate.
 *   - CPF, CNPJ, telefone e e-mail são tirados antes de qualquer resultado sair daqui. Senha guardada em Processos é
 *     mostrada direto na tela (mostrar_trecho) e não vai para a IA nem fica guardada na conversa.
 *   - Tem corpo (avatar com gestos) e CONVERSA POR VOZ: microfone aberto, responde falando e aceita ser interrompido.
 *   - v4: verificação geral (atividades e planilhas inteiras) e criar atividade (com cartão de confirmação).
 *   - v5 (25/12/26, dono): cada pessoa só recebe resposta do que ela tem ACESSO (ADM e MASTER recebem tudo; ver
 *     "acesso por pessoa"); consultar_planilha passou a cobrir o portal inteiro (obras, pós-obra, simulações, propostas,
 *     leads, campanhas, financeiro do Mais Controle...); custos_obras olha o orçado x realizado de todas as obras por
 *     dentro; e a voz natural vem do servidor (Azure), no lugar de Dora e Alex, que eram lentas e robóticas.
 *   - v10 (26/12/26): mais_controle_ao_vivo lê os custos de uma obra na hora, pelo robô do servidor (chave tijolinhoMc).
 *   - v12 (26/12/26): comprovante_pagamento mostra o comprovante num cartão, pelo robô do servidor (chave tijolinhoComprovante).
 *   - v13 (28/12/26, dono: "que ele escute melhor, fale melhor, entenda, pesquise melhor" e "relatório em PDF"): ouvido da
 *     Microsoft com a lista de nomes da Morais (tijolinho-ouvido.js), relatório em PDF montado aqui com os dados das bases
 *     (tijolinho-relatorio.js), pesquisa em todas as bases, nome parecido quando a escrita não bate, e datas faladas certo.
 *   - Só aparece para quem o servidor liberar (chave "tijolinho": teste = ADM e MASTER).
 * ============================================================================================ */
(function () {
  "use strict";
  if (window.__tijolinho) return; window.__tijolinho = true;
  var NOME = "Tijolinho", K_CONV = "morais_tj_conversa_v1", K_LIG = "morais_tj_ligado_v1", K_VOZ = "morais_tj_voz_v1", K_ABERTO = "morais_tj_aberto_v1";
  var MAX_VOLTAS = 14, MAX_RES = 14000;
  var API = [], VISTA = [], INICIO = 0, ocupado = false, falando = null, RAIZ = (function () {
    var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]*$/, "") : "";
  })();

  /* ------------------------------ utilidades ------------------------------ */
  function e(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function norm(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\b0+(\d)/g, "$1").trim(); }
  /* tira dado pessoal de qualquer texto que vá para a IA */
  function limpar(s) {
    return String(s == null ? "" : s)
      .replace(/(^|[^0-9A-Za-z])\d{2}\.?\d{3}\.?\d{3}\/?\d{4}-?\d{2}(?![0-9A-Za-z])/g, "$1[CNPJ]")
      .replace(/(^|[^0-9A-Za-z])\d{3}\.?\d{3}\.?\d{3}-?\d{2}(?![0-9A-Za-z])/g, "$1[CPF]")
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, "[e-mail]")
      .replace(/(^|[^0-9A-Za-z.,])(?:\+?55\s?)?\(?\d{2}\)?[\s.-]?9?\d{4}[\s.-]?\d{4}(?![0-9A-Za-z])/g, "$1[telefone]");
  }
  var COL_FORA = /CPF|CNPJ|\bRG\b|E-?MAIL|WHATS|TELEFONE|CELULAR|SENHA|PIX|NASCIMENTO|ESTADO CIVIL|PROFISS|RENDA|\bCLIENTES?\b|PROPRIET|COMPRADOR/i;
  function simples(v) {
    if (v == null) return "";
    if (typeof v === "boolean") return v ? "SIM" : "NÃO";
    if (typeof v === "number") return v;
    if (typeof v === "string") return v.trim();
    if (Array.isArray(v)) return v.map(simples).filter(function (x) { return x !== ""; }).join(", ");
    if (typeof v === "object") {
      if ("start" in v) return v.start || "";
      if ("nome" in v) return (v.url ? "(arquivo) " : "") + (v.nome || "");
      if ("name" in v) return v.name || "";
    }
    return "";
  }
  function achaCol(obj, nome) { var a = norm(nome), k = Object.keys(obj || {}); for (var i = 0; i < k.length; i++) if (norm(k[i]) === a) return k[i]; return null; }
  function val(obj, nome) { var k = achaCol(obj, nome); return k ? simples(obj[k]) : ""; }
  /* metade de emoji solta (texto cortado no meio) faz a IA recusar o pedido: tira */
  function inteiro(s) { return String(s).replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/g, "").replace(/(^|[^\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "$1"); }
  function saida(o) { var s = limpar(typeof o === "string" ? o : JSON.stringify(o)); return inteiro(s.length > MAX_RES ? s.slice(0, MAX_RES) + " …[cortado]" : s); }
  function tok() { var s = typeof sessao === "function" ? sessao() : null; return s && s.token; }
  async function api(url) {
    var r = await fetch(url, { headers: { "X-Sessao": tok() }, cache: "no-store", credentials: "same-origin" });
    if (r.status === 401 || r.status === 403) throw new Error("SEM_PERMISSAO");
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r.json();
  }

  /* ------------------------------ acesso por pessoa ------------------------------
     25/12/2026 (dono): "o tijolinho deve responder para as pessoas só coisas que elas têm acesso, só deve responder
     tudo para MASTER e ADM". Toda leitura abaixo passa por exige(). O acesso é relido do cadastro (ação me), não do
     login guardado, então tirar um acesso em Logins vale na hora (no máximo 10 min). O servidor também só oferece à IA
     as ferramentas de cada pessoa e continua conferindo as ações dele. */
  var _eu = null;
  async function quemSou() {
    if (_eu && Date.now() - _eu.em < 600000) return _eu;
    var s = (typeof sessao === "function" && sessao()) || {};
    try { var r = await chamar({ action: "me" }, 20000); if (r && r.ok && r.sessao && r.sessao.tipo) s = r.sessao; } catch (x) {}
    _eu = { em: Date.now(), tipo: String(s.tipo || "").toUpperCase(), acessos: (Array.isArray(s.acessos) ? s.acessos : []).map(norm) };
    return _eu;
  }
  async function pode(chaves) { if (!chaves || !chaves.length) return true; var q = await quemSou(); return q.tipo === "ADM" || q.tipo === "MASTER" || chaves.some(function (c) { return q.acessos.indexOf(norm(c)) >= 0; }); }
  /* 26/12/2026: custos pelo depósito privado (o servidor confere o acesso ANÁLISES); o arquivo antigo do site fica de reserva até sair */
  async function arqAnalise(nome) {
    try { var j = await chamar({ action: "analiseArquivo", arquivo: nome }, 30000); if (j && j.ok && j.url) { var rp = await fetch(j.url); if (rp.ok) return rp; } } catch (x) {}
    return fetch(RAIZ + "dist/analise/" + nome + "?v=" + Math.floor(Date.now() / 3600000));
  }
  async function exige(chaves) { if (!(await pode(chaves))) throw new Error("SEM_PERMISSAO"); }

  /* ------------------------------ leituras (com cópia de 3 min) ------------------------------ */
  var _c = {};
  function guardado(ch, fn) { var x = _c[ch]; if (x && Date.now() - x.t < 180000) return x.p; var p = fn(); _c[ch] = { t: Date.now(), p: p }; p.catch(function () { delete _c[ch]; }); return p; }
  async function lerVendas() { await exige(["VENDAS"]); return guardado("v", async function () { var d = await api("/api/vendas/dados"); if (!d || d.ok !== true) throw new Error((d && d.erro) || "SEM_DADOS"); return d.vendas.map(function (x) { return { id: x.id, c: x.valores || {} }; }); }); }
  async function lerDocs() { await exige(["DOCUMENTOS"]); return guardado("d", async function () { var d = await api("/api/base/documentos"); if (!d || d.ok !== true) throw new Error((d && d.erro) || "SEM_DADOS"); return { esquema: d.esquema || {}, lista: d.paginas.map(function (x) { return { id: x.id, c: x.props || {} }; }) }; }); }
  function lerEsqVendas() { return guardado("ev", async function () { var d = await api("/api/base/vendas"); return (d && d.esquema) || {}; }); }
  function titulo(pl, c) {
    var t = pl === "vendas" ? [val(c, "REF"), val(c, "ENDEREÇO"), val(c, "CASA") && "casa " + val(c, "CASA"), val(c, "SETOR"), val(c, "CIDADE")]
      : [val(c, "REF."), val(c, "ENDEREÇO"), val(c, "SETOR"), val(c, "CIDADE")];
    return t.filter(Boolean).join(" · ");
  }
  var GENERICAS = { LOTE: 1, LT: 1, QUADRA: 1, QD: 1, CASA: 1, RUA: 1, R: 1, AV: 1, AVENIDA: 1, DA: 1, DE: 1, DO: 1, DOS: 1, DAS: 1, O: 1, A: 1, NO: 1, NA: 1, SETOR: 1, OBRA: 1, REF: 1, N: 1 };

  /* ------------------------------ nomes parecidos ------------------------------
     28/12/2026: "Saneágo", "Ben Hur" e "Benur", "Lykeios" e "Liqueios". som() reduz a palavra ao jeito que ela SOA em
     português; parecida() aceita uma ou duas letras de diferença. */
  function som(t) {
    return norm(String(t == null ? "" : t).replace(/ç/gi, "ss")).split(" ").map(som1).join("").replace(/([A-Z])\1+/g, "$1");
  }
  function som1(p) {
    return p.replace(/PH/g, "F").replace(/[CS]H/g, "X").replace(/LH/g, "LI").replace(/NH/g, "NI").replace(/QU(?=[EI])/g, "K").replace(/GU(?=[EI])/g, "G2").replace(/G(?=[EI])/g, "J").replace(/G2/g, "G")
      .replace(/SC(?=[EI])/g, "S").replace(/C(?=[EIY])/g, "S").replace(/[CQ]/g, "K").replace(/Z/g, "S").replace(/Y/g, "I").replace(/W/g, "V").replace(/H/g, "").replace(/L(?=[^AEIOU]|$)/g, "U").replace(/M(?=[^AEIOU]|$)/g, "N").replace(/([A-Z])\1+/g, "$1");
  }
  function maisParecidos(t, lista, n) {
    var a = norm(t), sa = som(t), o = []; if (a.length < 4 || /^\d+$/.test(a)) return o;
    lista.forEach(function (w) { var b = norm(w); if (b === a) return; var p = som(w) === sa ? 3 : b.split(" ").some(function (x) { return x.length > 3 && som(x) === sa; }) ? 2 : b.split(" ").some(function (x) { return x.length > 3 && x[0] === a[0] && parecida(x, a); }) ? 1 : 0; if (p) o.push([p, w]); });
    return o.sort(function (x, y) { return y[0] - x[0]; }).slice(0, n || 6).map(function (x) { return x[1]; });
  }

  /* ------------------------------ ferramentas ------------------------------ */
  var F = {};
  F.buscar_lote = async function (p) {
    var termos = norm(p.termo).split(" ").filter(function (t) { return t && !GENERICAS[t]; });
    if (!termos.length) return { erro: "Diga a referência, a quadra e o lote, ou o endereço." };
    var fontes = [], avisos = [];
    try { fontes.push(["vendas", await lerVendas()]); } catch (x) { avisos.push("vendas: " + x.message); }
    try { fontes.push(["documentos", (await lerDocs()).lista]); } catch (x) { avisos.push("documentos: " + x.message); }
    if (!fontes.length) return { erro: avisos.every(function (a) { return /SEM_PERMISSAO/.test(a); }) ? "SEM_PERMISSAO" : avisos.join("; ") };
    var achados = [], vistas = {}, trocou = [];
    var CAMPOS = ["REF", "REF.", "ENDEREÇO", "CASA", "SETOR", "CIDADE", "OBRA-AUTO", "CASA-AUTO", "SETOR-AUTO"];
    fontes.forEach(function (f) { f[1].forEach(function (r) { norm(CAMPOS.map(function (n) { return val(r.c, n); }).join(" ")).split(" ").forEach(function (w) { if (w.length > 3) vistas[w] = 1; }); }); });
    termos = termos.map(function (t) {   /* palavra que não existe em lugar nenhum: usa a que soa igual, e conta que trocou */
      if (t.length < 4 || /\d/.test(t) || vistas[t]) return t; var pr = maisParecidos(t, Object.keys(vistas), 1)[0]; if (pr) { trocou.push(t + " → " + pr); return pr; } return t;
    });
    fontes.forEach(function (f) {
      f[1].forEach(function (r) {
        var alvo = " " + norm(["REF", "REF.", "ENDEREÇO", "CASA", "SETOR", "CIDADE", "OBRA-AUTO", "CASA-AUTO", "SETOR-AUTO", "TIPO DE CASA"].map(function (n) { return val(r.c, n); }).join(" ")) + " ";
        var n = 0; termos.forEach(function (t) { if (alvo.indexOf(" " + t + " ") >= 0) n++; });
        if (n) achados.push({ planilha: f[0], id: r.id, titulo: titulo(f[0], r.c), situacao: val(r.c, "SITUAÇÃO") || val(r.c, "MC - SITUAÇÃO") || "", pontos: n });
      });
    });
    achados.sort(function (a, b) { return b.pontos - a.pontos; });
    var melhor = achados.length ? achados[0].pontos : 0;
    var lista = achados.filter(function (a) { return a.pontos === melhor; }).slice(0, 10).map(function (a) { return { planilha: a.planilha, id: a.id, titulo: a.titulo, situacao: a.situacao }; });
    return { achados: lista, bateu_tudo: melhor === termos.length, total_parecidos: achados.length, entendi_como: trocou.length ? trocou.join("; ") : undefined, aviso: avisos.join("; ") || undefined };
  };
  F.ver_lote = async function (p) {
    var lista = p.planilha === "vendas" ? await lerVendas() : (await lerDocs()).lista;
    var r = lista.filter(function (x) { return x.id === p.id; })[0];
    if (!r) return { erro: "Não achei esse id na planilha de " + p.planilha + ". Use buscar_lote de novo." };
    var cols = {};
    Object.keys(r.c).forEach(function (k) { if (COL_FORA.test(k)) return; var v = simples(r.c[k]); if (v !== "" && String(v).length < 600) cols[k.trim()] = v; });
    var out = { planilha: p.planilha, id: r.id, titulo: titulo(p.planilha, r.c), colunas: cols };
    var acao = p.planilha === "vendas" ? "atividades" : "docAtividades";
    try {
      var at = await guardado(acao, function () { return chamar({ action: acao }, 40000); });
      var idn = String(r.id).replace(/-/g, "");
      out.atividades = ((at && at.atividades) || []).filter(function (a) { return String(a.obraId || "").replace(/-/g, "") === idn; })
        .map(function (a) { return { nome: a.nome, tipo: a.tipo, responsavel: a.responsavel, inicio: a.dataInicial, prazo: a.dataFinal, situacao: a.coluna, criada: a.criado }; }).slice(0, 40);
    } catch (x) { out.atividades_erro = x.message; }
    if (p.planilha === "vendas") {
      try {
        var cm = await chamar({ action: "comentarios", pageId: r.id }, 40000);
        out.comentarios = ((cm && cm.comentarios) || []).slice(-30).map(function (c) { return { quando: c.data || c.criado || c.em || c.quando, quem: c.autor || c.quem || c.usuario || c.nome, texto: String(c.texto || c.text || c.conteudo || "").slice(0, 500) }; });
      } catch (x) { out.comentarios_erro = x.message; }
    }
    return out;
  };
  F.orcado_realizado = async function (p) {
    await exige(["ANÁLISES"]);
    var alvo = norm(p.obra).split(" ").filter(function (t) { return t && !GENERICAS[t]; });
    var rb = await arqAnalise("analise_obras.json");
    if (!rb.ok) return { erro: "O arquivo do orçado x realizado não abriu (HTTP " + rb.status + ")." };
    var jo = await rb.json(), cand = (jo.obras || []).map(function (o) {
      var n = " " + norm(o.obra_nome) + " ", k = 0; alvo.forEach(function (t) { if (n.indexOf(" " + t + " ") >= 0) k++; }); return { o: o, k: k };
    }).filter(function (x) { return x.k; }).sort(function (a, b) { return b.k - a.k; });
    if (!cand.length) return { erro: "Não achei obra com esse nome no orçado x realizado.", dica: "Os nomes lá são como 'RB 24 QD 06 LT 26' (rua, quadra e lote)." };
    if (cand.length > 1 && cand[0].k === cand[1].k && cand[0].k < alvo.length) return { varias: cand.slice(0, 8).map(function (x) { return x.o.obra_nome; }), aviso: "Mais de uma obra parecida; pergunte qual." };
    var o = cand[0].o, out = { obra: o.obra_nome, atualizado_em: jo.updated_at, total_orcado: o.total_orcado, total_realizado: o.total_realizado, diferenca: o.diferenca, diferenca_pct: o.diferenca_pct, itens: o.itens, itens_acima_do_orcado: o.itens_acima,
      observacao: "Vem da aba de insumos do Mais Controle: custo apropriado que não é compra de insumo ainda pode faltar." };
    /* 24/12/2026: o custo COMPLETO (aba Gestão de custos do Mais Controle), quando o robô já publicou */
    try {
      var rc = await arqAnalise("analise_custos.json");
      if (rc.ok) {
        var jc = await rc.json(), oc = (jc.obras || []).filter(function (x) { return x.obra_id === o.obra_id; })[0], cx = {};
        (jc.cols || []).forEach(function (c, i) { cx[c] = i; });
        if (oc) {
          out.custo_completo = { fonte: "Gestão de custos do Mais Controle (todo custo apropriado, não só insumo)", orcado: oc.orcado, realizado: oc.realizado, saldo: Math.round((oc.orcado - oc.realizado) * 100) / 100,
            pct_realizado: oc.orcado > 0 ? Math.round(oc.realizado / oc.orcado * 1000) / 10 : null, evolucao_fisica_pct: oc.evolucao, pago: oc.pago, estoque: oc.estoque,
            sem_apropriacao: oc.sem_apropriacao ? oc.sem_apropriacao.total : 0, tipos: ["mão de obra", "material", "equipamento", "outros"], orcado_por_tipo: oc.orc_tipos, realizado_por_tipo: oc.real_tipos,
            etapas: (oc.etapas || []).map(function (t) { return { etapa: (t[cx.indice] + " " + t[cx.nome]).trim(), orcado: t[cx.orc_total], realizado: t[cx.real_total], saldo: Math.round((t[cx.orc_total] - t[cx.real_total]) * 100) / 100, evolucao_fisica_pct: t[cx.evolucao] }; }) };
          out.observacao = "Use 'custo_completo' como o orçado x realizado da obra (é a Gestão de custos do Mais Controle). Os totais de fora e as etapas de insumos abaixo são só a parte de compra de insumos; a diferença entre os dois é custo que não é insumo.";
        }
      }
    } catch (x) {}
    try {
      var re = await arqAnalise("analise_etapas.json");
      if (re.ok) {
        var je = await re.json(), ix = {}; (je.cols || []).forEach(function (c, i) { ix[c] = i; });
        var io = -1; (je.obras || []).forEach(function (x, i) { if (x[0] === o.obra_id) io = i; });
        if (io >= 0 && ix.obra != null && ix.etapa != null) {
          var et = {}, itens = [];
          je.linhas.forEach(function (l) {
            if (l[ix.obra] !== io) return;
            var en = (je.etapas[l[ix.etapa]] || ["", "?"]), ch = en[0] + " " + en[1], a = et[ch] || (et[ch] = { etapa: ch.trim(), orcado: 0, realizado: 0 });
            var orc = Number(l[ix.ct_orcado]) || 0, rea = Number(l[ix.ct_realizado]) || 0; a.orcado += orc; a.realizado += rea;
            itens.push({ insumo: l[ix.insumo], etapa: en[1], orcado: orc, realizado: rea, dif: rea - orc });
          });
          var r2 = function (n) { return Math.round(n * 100) / 100; };
          out.por_etapa = Object.keys(et).map(function (k) { var a = et[k]; return { etapa: a.etapa, orcado: r2(a.orcado), realizado: r2(a.realizado), saldo: r2(a.orcado - a.realizado) }; })
            .sort(function (a, b) { return parseFloat(a.etapa) - parseFloat(b.etapa); }).slice(0, 40);
          itens.sort(function (a, b) { return b.dif - a.dif; });
          out.maiores_estouros = itens.slice(0, 6).filter(function (x) { return x.dif > 0; }).map(function (x) { return { insumo: x.insumo, etapa: x.etapa, orcado: r2(x.orcado), realizado: r2(x.realizado) }; });
          out.maiores_sobras = itens.slice(-4).filter(function (x) { return x.dif < 0 && x.realizado > 0; }).map(function (x) { return { insumo: x.insumo, etapa: x.etapa, orcado: r2(x.orcado), realizado: r2(x.realizado) }; });
        }
      }
    } catch (x) { out.etapas_erro = x.message; }
    return out;
  };
  function lerProcs(base) { return guardado("p" + base, function () { return chamar({ action: "procLista", base: base }, 40000); }); }
  F.buscar_processo = async function (p) {
    var termos = norm(p.termo).split(" ").filter(function (t) { return t.length > 1 && !GENERICAS[t] && t !== "COMO" && t !== "FAZER" && t !== "PROCESSO" && t !== "MANUAL"; }), out = [], erros = [];
    for (var b of ["proc", "arq"]) {
      try {
        var r = await lerProcs(b);
        if (!r || !r.ok) { erros.push(b + ": " + ((r && r.erro) || "sem resposta")); continue; }
        (r.processos || []).forEach(function (x) {
          var alvo = " " + norm(x.titulo + " " + (x.categorias || []).join(" ")) + " ", n = 0;
          termos.forEach(function (t) { if (alvo.indexOf(t) >= 0) n++; });
          if (n || !termos.length) out.push({ base: b, id: x.id, titulo: x.titulo, categorias: x.categorias, situacao: x.status, pontos: n });
        });
      } catch (x) { erros.push(b + ": " + x.message); }
    }
    out.sort(function (a, b) { return b.pontos - a.pontos; });
    return { achados: out.slice(0, 12).map(function (x) { delete x.pontos; return x; }), total: out.length, aviso: erros.join("; ") || undefined };
  };
  function textoDe(no, acc) {
    if (no == null) return acc;
    if (typeof no === "string") { if (no.trim() && !/^[0-9a-f-]{32,36}$/.test(no) && !/^https?:\/\/\S+$/.test(no)) acc.push(no.trim()); return acc; }
    if (Array.isArray(no)) { no.forEach(function (x) { textoDe(x, acc); }); return acc; }
    if (typeof no === "object") Object.keys(no).forEach(function (k) { if (/^(id|tipo|type|cor|color|url|href|icone|icon|lidoEm|editado|criado|largura|alinh)/i.test(k)) return; textoDe(no[k], acc); });
    return acc;
  }
  async function conteudoProc(base, id) {
    var r = await chamar({ action: "procLote", base: base, ids: [id] }, 60000);
    if (!r || !r.ok) throw new Error((r && r.erro) || "sem resposta");
    var c = (r.conteudos || {})[id];
    if (c == null) throw new Error("Processo vazio ou sem acesso.");
    return textoDe(c, []);
  }
  var RE_SEGREDO = /senha|password|\bpin\b|token|chave de acesso|c[oó]digo de acesso/i;
  F.ler_processo = async function (p) {
    var linhas = await conteudoProc(p.base, p.id), escondidas = 0;
    var txt = linhas.map(function (l, i) {
      if (RE_SEGREDO.test(l) || (i > 0 && RE_SEGREDO.test(linhas[i - 1]) && l.length < 60 && !/\s.*\s.*\s/.test(l))) { escondidas++; return "[linha com senha escondida: use mostrar_trecho para mostrar à pessoa]"; }
      return l;
    }).join("\n");
    return { texto: txt.slice(0, 11000), cortado: txt.length > 11000 || undefined, linhas_escondidas: escondidas || undefined };
  };
  F.mostrar_trecho = async function (p) {
    var linhas = await conteudoProc(p.base, p.id), al = norm(p.palavra), achou = [];
    linhas.forEach(function (l, i) { if (norm(l).indexOf(al) >= 0) for (var j = Math.max(0, i - 1); j <= Math.min(linhas.length - 1, i + 3); j++) if (achou.indexOf(j) < 0) achou.push(j); });
    if (!achou.length) return { mostrado: false, aviso: "Não achei essa palavra no processo." };
    achou.sort(function (a, b) { return a - b; });
    bolha("trecho", achou.slice(0, 24).map(function (i) { return linhas[i]; }).join("\n"), { efemero: true });
    return { mostrado: true, aviso: "O trecho está na tela da pessoa. Você não recebeu o conteúdo; não tente repetir." };
  };
  F.situacao_robos = async function () {
    await exige(["TI"]);
    if (typeof window.robosProblemas !== "function") {
      window.__raSoConta = true;
      await new Promise(function (ok, er) { var sc = document.createElement("script"); sc.src = RAIZ + "robos-alerta.js?v=2"; sc.onload = ok; sc.onerror = function () { er(new Error("não carregou o leitor dos robôs")); }; document.head.appendChild(sc); });
    }
    var b = await chamar({ action: "escritorioBoot" }, 45000);
    if (!b || !b.ok || !b.url) return { erro: (b && b.erro) || "O Escritório de Robôs não respondeu." };
    var D = await (await fetch(b.url, { cache: "no-store" })).json(), srv = null;
    try { var rs = await fetch("/api/acao/simsServidores", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tok() }, body: JSON.stringify({ action: "simsServidores" }) }); if (rs.ok) srv = await rs.json(); } catch (x) {}
    var L = window.robosProblemas(D, srv, Date.now());
    return { servidor_atualizado_em: D.gerado, com_falha: L.length, falhas: L.map(function (x) { return { robo: x.robo, quando: x.quando, o_que: x.oque, motivo: x.motivo, fazer: x.fazer }; }) };
  };
  /* 29/12/2026 (Júlio: "marcou SIM no habite-se e não preencheu a data"): coluna SIM/NÃO que tem uma data só dela.
     O cartão traz as duas juntas. Só entram pares sem dúvida; coluna sem data própria continua como antes. */
  var DATA_DA = {
    documentos: { "AGENDOU HABITE-SE?": "DATA HABITE-SE", "APROVOU HABITE-SE?": "DATA DE APROVAÇÃO DO HABITE-SE", "USO DO SOLO SOLICITADO": "DATA DE SOLICITAÇÃO USO DO SOLO",
      "USO DO SOLO EMITIDO E ARMAZENADO": "DATA DE EMISSÃO DO USO DO SOLO", "TAXAS ENTRADA ALVARÁ EMITIDAS E PAGAS?": "DATA DE ENTRADA DE ALVARA", "PROJETO APROVADO E ALVARA EMITIDO E ARMAZENADO?": "DATA DE APROVAÇÃO DO PROJETO",
      "RET ARMAZENADO": "DATA DE FINALIZAÇÃO DO RET", "FOI DATA A ENTRADA NO RET? (OBRAS CNPJ)": "DATA DE ENTRADA DO RET", "INCORPORAÇÃO FINALIZOU (OBRAS CNPJ)?": "DATA DE FINALIZAÇÃO DA INCORPORAÇÃO",
      "FOI DADO ENTRADA NA INCORPORAÇÃO? (OBRAS CNPJ)": "DATA DE ENTRADA NA INCORPORAÇÃO", "SAIRAM AS CERTIDOES DE MATRICULA?": "DATA DE EMISSÃO DAS CERTIDÕES", "OBRA INCIADA": "DATA DE INÍCIO DA OBRA", "OBRA FINALIZADA?": "DATA DE TÉRMINO DE OBRA" },
    vendas: { "PAGOU GCAP?": "DATA PAGOU GCAP", "GEROU E ARMAZENOU GCAP?": "DATA GEROU GCAP", "AGENDOU PRE VISTORIA?": "DATA DA PRÉ-VISTORIA", "TEM PROTOCOLO DE TRANS. ÁGUA": "DATA PROTOCOLO DE TRANS. ÁGUA",
      "TEM PROTOCOLO DE TRANS. ENERGIA": "DATA PROTOCOLO DE TRANS. ENERGIA", "ENTREGOU A CASA E PEGOU TERMO DE ENTREGA?": "DATA DA ENTREGA", "CONFERIU NA SEMANA (TRANSFERÊNCIA)": "DATA DA CONFERÊNCIA (TRANSFERÊNCIA)" }
  };
  /* devolve AAAA-MM-DD, "" (vazio) ou null (não é uma data que exista) */
  function diaIso(x) {
    var s = String(x == null ? "" : x).trim(); if (!s) return "";
    var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s); if (m) s = m[3] + "-" + m[2] + "-" + m[1];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    var d = new Date(s + "T12:00:00Z"); return !isNaN(d) && d.toISOString().slice(0, 10) === s ? s : null;
  }
  function colunaDaData(planilha, esq, col) {
    var m = DATA_DA[planilha] || {}, k = achaCol(m, col), c = k ? achaCol(esq, m[k]) : null;
    return c && (esq[c] || {}).tipo === "date" ? c : null;
  }
  F.propor_baixa = async function (p) {
    var s = sessao(); if (String((s && s.tipo) || "").toUpperCase() === "TESTES") return { erro: "Perfil TESTES só consulta." };
    var esq, reg, base;
    if (p.planilha === "vendas") { esq = await lerEsqVendas(); base = await lerVendas(); }
    else { var d = await lerDocs(); esq = d.esquema; base = d.lista; }
    /* 29/12 (Felipe: "se eu falar várias obras de uma vez"): ids = a mesma alteração em vários registros, num cartão só */
    var ids = [p.id].concat(Array.isArray(p.ids) ? p.ids : []).filter(function (x, i, l) { return x && l.indexOf(x) === i; });
    if (ids.length > 30) return { erro: "São até 30 registros por cartão. Faça em partes." };
    var regs = ids.map(function (i) { return base.filter(function (x) { return x.id === i; })[0]; }), faltou = ids.filter(function (i, k) { return !regs[k]; });
    if (!regs.length || faltou.length) return { erro: "Não achei estes ids: " + faltou.join(", ") + ". Use buscar_lote." };
    reg = regs[0];
    var col = achaCol(esq, p.coluna);
    if (!col) return { erro: "Essa coluna não existe na planilha de " + p.planilha + ".", parecidas: Object.keys(esq).filter(function (k) { var a = norm(p.coluna).split(" "); return a.some(function (t) { return t.length > 3 && norm(k).indexOf(t) >= 0; }); }).slice(0, 8) };
    var def = esq[col] || {}, tipo = def.tipo, bruto = String(p.valor == null ? "" : p.valor).trim(), valor;
    if (tipo === "checkbox") { if (!/^(sim|s|true|1|x|ok|marcar|n[aã]o|n|false|0|desmarcar)$/i.test(bruto)) return { erro: "Para caixa de marcar use SIM ou NÃO." }; valor = /^(sim|s|true|1|x|ok|marcar)$/i.test(bruto); }
    else if (tipo === "number") { valor = Number(bruto.replace(/\./g, "").replace(",", ".").replace(/[^0-9.-]/g, "")); if (!isFinite(valor)) return { erro: "Número inválido." }; }
    else if (tipo === "date") { var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(bruto); valor = m ? m[3] + "-" + m[2] + "-" + m[1] : bruto; if (valor && !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return { erro: "Data no formato AAAA-MM-DD." }; }
    else if (tipo === "select" || tipo === "status") { var op = (def.opcoes || []).filter(function (o) { return norm(o) === norm(bruto); })[0]; if (bruto && !op) return { erro: "Opção que não existe nessa coluna.", opcoes: (def.opcoes || []).slice(0, 30) }; valor = op || ""; }
    else if (tipo === "rich_text" || tipo === "url" || tipo === "phone_number" || tipo === "email") valor = bruto;
    else return { erro: "Esse tipo de coluna (" + tipo + ") o Tijolinho ainda não altera. Abra a planilha para editar." };
    var mostra = tipo === "checkbox" ? (valor ? "SIM" : "NÃO") : String(valor);
    var cData = norm(mostra) === "SIM" ? colunaDaData(p.planilha, esq, col) : null, dt = null;
    var itens = regs.map(function (r) {
      var a = simples(r.c[achaCol(r.c, col) || col]);
      return { id: r.id, titulo: titulo(p.planilha, r.c), atual: a === "" ? "(vazio)" : String(a), data: cData ? diaIso(String(val(r.c, cData)).slice(0, 10)) || "" : "" };
    });
    if (cData) {
      var dita = diaIso(p.data); if (dita === null) return { erro: "A data precisa ser um dia que exista, no formato AAAA-MM-DD." };
      var iguais = itens.every(function (x) { return x.data === itens[0].data; });
      dt = { coluna: cData, valor: dita || (iguais ? itens[0].data : "") };
    }
    cartaoBaixa({ planilha: p.planilha, itens: itens, coluna: col, tipo: tipo, valor: valor, mostra: mostra, data: dt });
    return { cartao_na_tela: true, registros_no_cartao: itens.length, aviso: "Nada foi gravado. A pessoa precisa clicar em Confirmar no cartão." + (itens.length > 1 ? " Um clique só vale para todos do cartão." : ""),
      data_junto: !dt ? undefined : dt.valor ? "O mesmo cartão grava " + dt.coluna + " = " + dt.valor + (itens.length > 1 ? " em todos" : "") + ". Não faça outro cartão para a data." : "FALTA A DATA: o cartão tem o campo " + dt.coluna + " vazio. Pergunte a data à pessoa, ou diga para preencher no cartão antes de confirmar." };
  };
  F.abrir_tela = async function (p) { bolha("link", p.tela, { motivo: p.motivo || "" }); return { botao_na_tela: true }; };

  /* ---- 24/12/2026 (dono: "se eu solicitar todas em atraso ou uma verificação geral ele também consiga fazer,
     não só lote por lote" e "ele consegue criar novas atividades?"): três ferramentas que olham TUDO de uma vez.
     Usam as mesmas leituras das telas (Atividades, Vendas, Documentos, Ligações), com a sessão de quem pergunta. ---- */
  function hojeIso() { var d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); }
  function dias(a, b) { return Math.round((Date.parse(b + "T12:00:00") - Date.parse(a + "T12:00:00")) / 86400000); }
  function nomesDe(l) { return (Array.isArray(l) ? l : []).map(function (u) { return typeof u === "string" ? u : (u && (u.nome || u.name)) || ""; }).filter(Boolean); }
  function lerAtv(acao) { return guardado("a_" + acao, async function () { var r = await chamar({ action: acao }, 60000); if (!r || r.ok !== true) throw new Error((r && r.erro) || "SEM_RESPOSTA"); return r; }); }
  var FIM_ATV = "FINALIZADO";
  F.listar_atividades = async function (p, rel) {
    if (p.escopo === "ligacoes") await exige(["LIGAÇÕES"]);
    var esc = p.escopo || "minhas", sit = p.situacao || "atrasadas", hoje = hojeIso(), bruto = [];
    if (esc === "equipe") bruto = ((await lerAtv("atvEquipe")).atividades || []).map(function (a) { return { titulo: a.titulo, tipo: a.tipo, status: a.status, prazo: a.fim, inicio: a.ini, concl: a.concl, resp: nomesDe(a.resp), origem: "Atividades" }; });
    else if (esc === "outras_abas") bruto = ((await lerAtv("atvOutras")).itens || []).map(function (a) { return { titulo: a.titulo, tipo: a.tipo, status: a.status, prazo: a.fim, resp: nomesDe(a.resp), origem: a.origem || "outra aba" }; });
    else if (esc === "ligacoes") bruto = ((await lerAtv("ligAtividades")).atividades || []).map(function (a) { return { titulo: a.nome, tipo: "Ligação de água/energia", status: "", prazo: a.dataFinal, inicio: a.dataInicial, resp: [], origem: "Ligações" }; });
    else bruto = ((await lerAtv("atvMinhas")).atividades || []).map(function (a) { return { titulo: a.titulo, tipo: a.tipo, status: a.status, prazo: a.fim, inicio: a.ini, concl: a.concl, resp: nomesDe(a.resp), solic: nomesDe(a.solic), origem: "Atividades" }; });
    var aberta = function (a) { return norm(a.status) !== FIM_ATV; }, atras = function (a) { return aberta(a) && a.prazo && String(a.prazo).slice(0, 10) < hoje; };
    var tot = { todas: bruto.length, abertas: bruto.filter(aberta).length, atrasadas: bruto.filter(atras).length, vencem_hoje: bruto.filter(function (a) { return aberta(a) && String(a.prazo || "").slice(0, 10) === hoje; }).length };
    var l = bruto.filter(function (a) {
      if (sit === "atrasadas") return atras(a);
      if (sit === "abertas") return aberta(a);
      if (sit === "vencem_hoje") return aberta(a) && String(a.prazo || "").slice(0, 10) === hoje;
      if (sit === "finalizadas") return !aberta(a);
      return true;
    });
    if (p.responsavel) { var nr = norm(p.responsavel); l = l.filter(function (a) { return a.resp.some(function (n) { return norm(n).indexOf(nr) >= 0; }); }); }
    if (p.texto) { var nt = norm(p.texto).split(" ").filter(Boolean); l = l.filter(function (a) { var al = norm(a.titulo + " " + a.tipo + " " + a.origem); return nt.every(function (t) { return al.indexOf(t) >= 0; }); }); }
    var porResp = {}, porTipo = {};
    l.forEach(function (a) { (a.resp.length ? a.resp : ["(sem responsável)"]).forEach(function (n) { porResp[n] = (porResp[n] || 0) + 1; }); var t = a.tipo || a.origem || "(sem tipo)"; porTipo[t] = (porTipo[t] || 0) + 1; });
    l.sort(function (a, b) { return String(a.prazo || "9999").localeCompare(String(b.prazo || "9999")); });
    return { escopo: esc, situacao: sit, hoje: hoje, totais_do_escopo: tot, achadas: l.length, por_responsavel: porResp, por_tipo: porTipo,
      lista: l.slice(0, rel ? MAX_REL : 60).map(function (a) { var pz = String(a.prazo || "").slice(0, 10); return { titulo: a.titulo, tipo: a.tipo || undefined, origem: a.origem, responsaveis: a.resp.join(", ") || undefined, prazo: pz || undefined, dias_de_atraso: pz && pz < hoje && aberta(a) ? dias(pz, hoje) : undefined, situacao: a.status || undefined }; }),
      cortado: l.length > 60 && !rel ? "Há mais " + (l.length - 60) + "; os números de cima contam todas." : undefined };
  };
  /* ---- 25/12/2026 (dono: "o tijolinho tem que responder sobre as vendas, sobre os leads, sobre tudo que tem no portal").
     Cada fonte diz o ACESSO que ela pede, como ler e o que serve de título. Nome, telefone, e-mail, CPF e renda de
     cliente e de lead NÃO entram (nem viram coluna), e COL_FORA barra o que escapar. ---- */
  async function acao(p, campo) { var r = await chamar(p, 60000); if (!r || r.ok === false) throw new Error((r && r.erro) || "SEM_RESPOSTA"); return campo ? r[campo] || [] : r; }
  function sn(v) { return v ? "SIM" : "NÃO"; }
  function linhasDe(lista, mapa, tit) { return (lista || []).map(function (x) { var c = {}; Object.keys(mapa).forEach(function (k) { var m = mapa[k], v = typeof m === "function" ? m(x) : x[m]; if (v !== null && v !== undefined && v !== "") c[k] = v; }); return { c: c, t: tit(x) }; }); }
  function atrasoLig(c) {
    var m = []; ["ALERTA VER. LIGAÇÃO", "ALERTA VER. SOLICITAÇÃO"].forEach(function (n) { var v = String(val(c, n)); if (/ATRASAD/i.test(v)) m.push(n.replace("ALERTA VER. ", "").toLowerCase() + ": " + v); });
    c["EM ATRASO?"] = m.length ? "SIM" : "NÃO"; if (m.length) c["MOTIVO DO ATRASO"] = m.join("; ");
    return c;
  }
  /* 28/12/2026 (dono: "todas as contas de água em atraso"): a mesma regra da aba Controle de contas vencidas (UC preenchida,
     casa ligada e VENCIMENTO passado), mais a situação da conta que o robô de água e energia publicou. */
  function isoDe(v) { var m = /^(\d{4}-\d{2}-\d{2})/.exec(String(v)); if (m) return m[1]; m = /^(\d{2})\/(\d{2})\/(\d{4})/.exec(String(v)); return m ? m[3] + "-" + m[2] + "-" + m[1] : ""; }
  var ST_CONTA = { ok: "EM DIA", alerta: "ALERTA", aguardando: "AGUARDANDO FATURA" };
  function lerContasRobo() { return guardado("agcontas", async function () { try { var r = await fetch(RAIZ + "dist/agua_contas.json?v=" + Math.floor(Date.now() / 600000), { cache: "no-cache" }); return r.ok ? (await r.json()).contas || {} : {}; } catch (x) { return {}; } }); }
  function contaLig(c, robo) {
    var conc = String(val(c, "CONCESSIONÁRIA")), hoje = hojeIso(), venc = isoDe(val(c, "VENCIMENTO")), st = norm(val(c, "STATUS"));
    if (conc) c["SERVIÇO"] = /EQUATORIAL|ENEL|CELG|ENERGIA/i.test(conc) ? "ENERGIA" : /SANE|[AÁ]GUA|DEMAE|SAAE/i.test(conc) ? "ÁGUA" : "OUTRO";
    var vale = st !== "NAO LIGADO" && st !== "TRANSFERIDO" && val(c, "UC PREENCHIDA") === "SIM" && String(val(c, "UC")) !== "", vc = vale && venc && venc < hoje;
    c["CONTA VENCIDA?"] = sn(vc); if (vc) c["DIAS VENCIDA"] = dias(venc, hoje);
    var x = robo[String(val(c, "UC")).replace(/\D/g, "").replace(/^0+/, "")];
    if (x) { c["SITUAÇÃO DA CONTA"] = ST_CONTA[x.st] || x.st; if (x.ref) c["ÚLTIMA REFERÊNCIA"] = x.ref; var h = (x.hist || [])[0]; if (h) c["ÚLTIMO REGISTRO DO ROBÔ"] = dataBr(h.q) + ": " + h.t; }
    return c;
  }
  /* 28/12/2026: a ação "ligacoes" era do Apps Script (desligado em 25/12) e respondia NAO_ENCONTRADO; agora lê do banco, como a aba Ligações */
  async function lerLigBanco() { var d = await api("/api/base/ligacoes"); if (!d || d.ok !== true) throw new Error((d && d.erro) || "SEM_DADOS"); return ligacoesDoBanco(d).ligacoes.map(function (x) { return { id: x.id, valores: x.v }; }); }
  function lerObrasArq() { return guardado("obrasarq", async function () { var r = await fetch(RAIZ + "dist/obras.json?v=" + Math.floor(Date.now() / 600000), { cache: "no-cache" }); if (!r.ok) throw new Error("HTTP " + r.status); return r.json(); }); }
  function lerCamp() { return guardado("camp", function () { return acao({ action: "mkCampanhas" }); }); }
  function lerPos() { return guardado("pos", function () { return acao({ action: "posObraBoot" }); }); }
  function lerFin() { return guardado("fin", async function () { var b = await acao({ action: "afBoot" }); if (!b.url) throw new Error("O financeiro ainda não foi publicado."); var r = await fetch(b.url, { cache: "no-store" }); if (!r.ok) throw new Error("HTTP " + r.status); return { d: await r.json(), boot: b }; }); }
  var FIN = ["FINANCEIRO", "GFINANCEIRO"];
  var FONTES = {
    vendas: { acesso: ["VENDAS"], ler: async function () { return (await lerVendas()).map(function (r) { return { id: r.id, c: r.c, t: titulo("vendas", r.c) }; }); } },
    documentos: { acesso: ["DOCUMENTOS"], ler: async function () { return (await lerDocs()).lista.map(function (r) { return { id: r.id, c: r.c, t: titulo("documentos", r.c) }; }); } },
    ligacoes: { acesso: ["LIGAÇÕES"], obs: "EM ATRASO? e MOTIVO DO ATRASO: ligação ou solicitação atrasada (alertas da aba Ligações). CONTA VENCIDA? e DIAS VENCIDA: conta com VENCIMENTO passado, pela regra da aba Controle de contas. SITUAÇÃO DA CONTA, ÚLTIMA REFERÊNCIA e ÚLTIMO REGISTRO DO ROBÔ: o que o robô de água e energia viu. SERVIÇO: ÁGUA ou ENERGIA.", ler: async function () {
      var robo = await lerContasRobo(); return (await lerLigBanco()).map(function (x) { var c = contaLig(atrasoLig(Object.assign({}, x.valores || {})), robo); return { c: c, t: ["OBRA", "REF", "ENDEREÇO", "CONCESSIONÁRIA", "UC"].map(function (n) { return val(c, n); }).filter(Boolean).slice(0, 3).join(" · ") }; }); } },
    obras: { acesso: ["OBRAS"], ler: async function () { return linhasDe((await lerObrasArq()).obras, { "OBRA": "titulo", "SETOR": "setor", "CIDADE": "cidade", "RESPONSÁVEL": "resp", "RESPONSÁVEL TÉCNICO": "rt", "STATUS": "status", "LIBERADA": "liberar", "DATA DA LIBERAÇÃO": "data_liberacao", "PROJETO FINALIZADO": "projeto_finalizado", "ORÇAMENTO FINALIZADO": "orcamento_finalizado", "PROJETO APROVADO": "projeto_aprovado", "DATA INICIAL": "data_inicial", "DATA PREVISTA": "data_prevista", "DATA CONCLUSÃO": "data_conclusao", "CONTROLE DE PRAZO": "controle_prazo", "EM ATRASO?": function (x) { return sn(/EM ATRASO/i.test(x.controle_prazo || "")); }, "Nº DE CASAS": "n_casas", "COTA": "cota", "ÁREA DO LOTE": "area_lote", "NO MAIS CONTROLE": function (x) { return sn(x.em_mc); } }, function (x) { return x.titulo; }); } },
    atividades_obras: { acesso: ["OBRAS"], ler: async function () { var j = await lerObrasArq(), n = {}; (j.obras || []).forEach(function (o) { n[o.id] = o.titulo; }); var h = hojeIso(); return linhasDe(j.atividades, { "ATIVIDADE": "titulo", "TIPO": "tipo", "STATUS": "status", "RESPONSÁVEL": function (x) { return (x.resp || []).join(", "); }, "INÍCIO": "data_inicio", "PRAZO": "data_final", "CONCLUSÃO": "data_conclusao", "OBRA": function (x) { return n[x.obra_id]; }, "EM ATRASO?": function (x) { return sn(!x.data_conclusao && norm(x.status) !== FIM_ATV && x.data_final && String(x.data_final).slice(0, 10) < h); } }, function (x) { return (n[x.obra_id] ? n[x.obra_id] + " · " : "") + x.titulo; }); } },
    pos_obra: { acesso: ["PÓS OBRA"], ler: async function () { return linhasDe((await lerPos()).obras, { "ENDEREÇO": "endereco", "CASA": "casa", "CIDADE": "cidade", "SETOR": "setor", "SERVIÇOS": "servicos", "SERVIÇOS ABERTOS": "servicosAbertos", "SERVIÇOS INCOMPLETOS": "servicosIncompletos", "STATUS": "status", "DATA DA ASSINATURA": "dataAssinatura" }, function (x) { return x.endereco || x.titulo; }); } },
    pos_obra_servicos: { acesso: ["PÓS OBRA"], ler: async function () { var j = await lerPos(), n = {}; (j.obras || []).forEach(function (o) { n[o.id] = o.endereco; }); return linhasDe(j.marcacoes, { "SERVIÇO": "nome", "ANDAMENTO": "andamento", "RESPONSÁVEL": "responsavel", "MATERIAL": "statusMaterial", "COLUNA": "coluna", "DATA": "data", "ENDEREÇO": function (x) { return n[x.obraId]; } }, function (x) { return (n[x.obraId] ? n[x.obraId] + " · " : "") + x.nome; }); } },
    simulacoes: { acesso: ["SIMULAÇÕES"], ler: async function () { return linhasDe(await acao({ action: "simsLista" }, "simulacoes"), { "DATA": function (x) { return x.dataSimulacao || String(x.criadoEm || "").slice(0, 10); }, "STATUS": "status", "CORRETOR": "corretor", "IMOBILIÁRIA": "imobiliaria", "UNIDADE": "unidade", "TIPO": "tipo", "VALOR DE VENDA": "valorVenda", "AVALIAÇÃO": "avaliacao", "FINANCIADO": "financiado", "SUBSÍDIO": "subsidio", "FGTS": "fgts", "ENTRADA": "entrada", "PARCELA": "parcela", "CONTATO": "contato", "UNIDADE RESERVADA": function (x) { return sn(x.unidadeReservada); } }, function (x) { return "Simulação " + (x.unidade || "") + " · " + (x.corretor || ""); }); } },
    propostas: { acesso: ["SIMULAÇÕES"], ler: async function () { return linhasDe(await acao({ action: "simsPropostas" }, "propostas"), { "PROPOSTA": function (x) { return x.unidade; }, "STATUS": "status", "DATA": function (x) { return String(x.criadoEm || "").slice(0, 10); }, "DATA RESERVA": "dataReserva", "DATA ACEITE": "dataAceite", "DATA NEGADA": "dataNegada", "DATA VENDIDA": "dataVendida", "UNIDADE": "unidade", "TIPO": "tipo", "PREÇO": "preco", "CORRETOR": "vendedor", "IMOBILIÁRIA": "imobiliaria", "CRÉDITO APROVADO": "creditoAprovado", "FINANCIADO": "valorFinanciado", "FGTS": "fgts", "SUBSÍDIO": "subsidio", "ENTRADA": "valorEntrada", "COMISSÃO": "comissaoValor", "CORRESPONDENTE": "correspondente", "STATUS INTERNO": "statusInterno", "COMPLETA": function (x) { return sn(x.pendencias && x.pendencias.completa); } }, function (x) { return "Unidade " + (x.unidade || "?") + " · " + (x.status || ""); }); } },
    unidades_ipes: { acesso: ["SIMULAÇÕES"], ler: async function () { return linhasDe(await acao({ action: "simsUnidades" }, "unidades"), { "UNIDADE": "unidade", "TIPO": "tipo", "VALOR DE VENDA": "valorVenda", "AVALIAÇÃO": "avaliacao", "DISPONÍVEL": function (x) { return sn(x.disponivel); }, "RESERVADA": function (x) { return sn(x.reservado); }, "VENDIDA": function (x) { return sn(x.vendido); }, "DECORADA": function (x) { return sn(x.decorado); }, "SITUAÇÃO": function (x) { return x.vendido ? "VENDIDA" : x.reservado ? "RESERVADA" : x.disponivel ? "DISPONÍVEL" : "OUTRA"; }, "STATUS INTERNO": "statusInterno" }, function (x) { return "Unidade " + x.unidade; }); } },
    leads: { acesso: ["ANÁLISE DE MARKETING"], obs: "Leads recebidos no atendimento (site, WhatsApp).", ler: async function () { return linhasDe(await acao({ action: "mkLeads" }, "itens"), { "DATA": "t", "TIPO": "tipo", "ORIGEM": "origem", "CONSULTA": "cons", "ENVIADO": function (x) { return sn(x.enviado); }, "ENVIADO PARA": "destino", "ENVIADO EM": "enviadoEm", "ENVIADO POR": "enviadoPor" }, function (x) { return "Lead " + String(x.t || "").slice(0, 10) + " · " + (x.origem || x.tipo || ""); }); } },
    leads_campanha: { acesso: ["ANÁLISE DE MARKETING"], obs: "Leads dos anúncios da Meta.", ler: async function () { var j = await lerCamp(), l = []; (j.abas || []).forEach(function (a) { (a.leads || []).forEach(function (x) { l.push(Object.assign({ lista: a.nome }, x)); }); }); return linhasDe(l, { "LISTA": "lista", "DATA": "t", "ANÚNCIO": "ad", "CONJUNTO": "adset", "CAMPANHA": "camp", "FORMULÁRIO": "form", "STATUS": "st", "PLATAFORMA": "plat", "CLASSIFICAÇÃO": "cls", "ETAPA": "etapa", "FONTE": "fonte", "CADASTRO COMPLETO": function (x) { return sn(x.completo); }, "ATENDIDO": function (x) { return sn(x.atend); }, "RETORNOS": "ret" }, function (x) { return "Lead " + String(x.t || "").slice(0, 10) + " · " + (x.camp || x.lista); }); } },
    campanhas: { acesso: ["ANÁLISE DE MARKETING"], obs: "Uma linha por anúncio e por dia (Meta).", ler: async function () { var m = (await lerCamp()).meta || {}, ads = m.ads || {}; return linhasDe(m.dias, { "DATA": "d", "CAMPANHA": function (x) { return (m.camps || {})[x.c] || x.c; }, "CONJUNTO": function (x) { return (m.sets || {})[x.s] || x.s; }, "ANÚNCIO": function (x) { return (ads[x.a] || {}).n || x.a; }, "GASTO": "g", "IMPRESSÕES": "i", "CLIQUES": "k", "LEADS": "l" }, function (x) { return ((ads[x.a] || {}).n || "Anúncio") + " · " + x.d; }); } },
    pagamentos: { acesso: FIN, obs: "Todos os lançamentos pagos do Mais Controle (cópia diária).", ler: async function () {
      var d = (await lerFin()).d, c = d.cols, k = d.dict, l = [];
      for (var i = 0; i < c.id.length; i++) l.push({ c: { "PAGO EM": c.dp[i], "VENCIMENTO": c.dv[i], "COMPETÊNCIA": c.dc[i], "VALOR": c.v[i], "VALOR PAGO": c.vp[i], "JUROS E MULTA": c.jm[i], "DESCONTO": c.de[i], "FORNECEDOR": k.f[c.f[i]], "CATEGORIA": k.cat[c.c[i]], "GRUPO": k.g[c.g[i]], "PLANO DE CONTAS": k.plano[c.p[i]], "OBRA OU CENTRO DE CUSTO": k.cc[c.cc[i]], "CONTA": k.cb[c.cb[i]], "FORMA DE PAGAMENTO": k.fp[c.fp[i]], "RESPONSÁVEL DA OBRA": k.ro[c.ro[i]], "CLASSIFICAÇÃO": k.st[c.st[i]], "ORDEM DE COMPRA": c.oc[i], "DESCRIÇÃO": c.d[i] }, t: (k.f[c.f[i]] || "") + " · " + (k.cc[c.cc[i]] || "") });
      return l; } },
    contas_a_pagar: { acesso: FIN, obs: "Parcelas em aberto no Mais Controle.", ler: async function () { var d = (await lerFin()).d, h = hojeIso(); return linhasDe(d.pagar, { "OBRA OU CENTRO DE CUSTO": "0", "FORNECEDOR": "1", "CATEGORIA": "2", "VENCIMENTO": "3", "VALOR": "4", "EM ABERTO": "5", "DESCRIÇÃO": "6", "EM ATRASO?": function (x) { return sn(x[3] && x[3] < h); } }, function (x) { return x[1] + " · " + x[0]; }); } },
    contas_a_receber: { acesso: FIN, obs: "Parcelas a receber no Mais Controle, sem o nome de quem paga.", ler: async function () { var d = (await lerFin()).d, h = hojeIso(); return linhasDe(d.receber, { "OBRA OU CENTRO DE CUSTO": "0", "CATEGORIA": "2", "VENCIMENTO": "3", "VALOR": "4", "EM ABERTO": "5", "EM ATRASO?": function (x) { return sn(x[3] && x[3] < h); } }, function (x) { return x[0] + " · " + x[2]; }); } },
    custo_m2: { acesso: FIN, obs: "Custo por metro quadrado de cada obra.", ler: async function () { return linhasDe((await lerFin()).d.m2, { "OBRA": "0", "ÁREA M2": "2", "CUSTO": "3", "CUSTO POR M2": "4", "SITUAÇÃO": "5", "RESPONSÁVEL": "6" }, function (x) { return x[0]; }); } },
    validacoes_financeiro: { acesso: FIN, obs: "Correções pedidas na análise financeira.", ler: async function () { return linhasDe((await lerFin()).boot.validacoes, { "TIPO": "tipo", "STATUS": "status", "MOTIVO": "motivo", "CATEGORIA ATUAL": "categoria_atual", "CATEGORIA SUGERIDA": "categoria_sugerida", "SITUAÇÃO": "situacao", "OBRA OU CENTRO DE CUSTO": "centro_de_custo", "FORNECEDOR": "fornecedor", "VALOR": "valor", "DATA DE PAGAMENTO": "data_pagamento" }, function (x) { return x.fornecedor + " · " + x.categoria_atual; }); } },
    metas: { acesso: null, obs: "Metas anuais de casas.", ler: async function () { var d = await api("/api/base/metas"); return (d.paginas || []).map(function (x) { return { c: x.props || {}, t: "Metas " + val(x.props || {}, "ANO") }; }); } }
  };
  function numero(v) { if (typeof v === "number") return isFinite(v) ? v : null; var s = String(v == null ? "" : v).replace(/R\$|\s|%/g, ""); if (!s || !/^-?[\d.,]+$/.test(s)) return null; if (/,\d{1,4}$/.test(s)) s = s.replace(/\./g, "").replace(",", "."); else if (/^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, ""); var n = Number(s); return isFinite(n) ? n : null; }
  function r2(n) { return Math.round(n * 100) / 100; }
  F.consultar_planilha = async function (p, rel) {
    var pl = p.planilha, fonte = Object.prototype.hasOwnProperty.call(FONTES, pl) ? FONTES[pl] : null;
    if (!fonte) return { erro: "Fonte desconhecida.", fontes: Object.keys(FONTES) };
    await exige(fonte.acesso);
    var lista = await guardado("f_" + pl, fonte.ler);
    var nomesCol = {}; lista.forEach(function (r) { Object.keys(r.c).forEach(function (k) { if (!COL_FORA.test(k)) nomesCol[k.trim()] = 1; }); });
    var todas = Object.keys(nomesCol), hoje = hojeIso(), filtros = Array.isArray(p.filtros) ? p.filtros.slice(0, 8) : [], somar = (Array.isArray(p.somar) ? p.somar : p.somar ? [p.somar] : []).slice(0, 4);
    var acha = function (n) { var a = norm(n); return todas.filter(function (k) { return norm(k) === a; })[0] || null; };
    if (!rel && !filtros.length && !p.agrupar_por && !(p.colunas || []).length && !somar.length && !p.ordenar_por) {
      var ex = {}; todas.slice(0, 160).forEach(function (k) { var u = {}, n = 0; for (var i = 0; i < lista.length && n < 13; i++) { var v = val(lista[i].c, k); if (v !== "" && !u[v]) { u[v] = 1; n++; } } if (n && n < 13 && Object.keys(u).join("").length < 160) ex[k] = Object.keys(u); });
      return { planilha: pl, o_que_e: fonte.obs, linhas_no_total: lista.length, colunas_que_existem: todas.slice(0, 160), valores_que_aparecem: ex, dica: "Chame de novo com filtros, agrupar_por e/ou somar usando estes nomes de coluna." };
    }
    var ruins = [];
    filtros.forEach(function (f) { if (!acha(f.coluna)) ruins.push(f.coluna); });
    somar.concat([p.agrupar_por, p.ordenar_por]).forEach(function (n) { if (n && !acha(n)) ruins.push(n); });
    if (rel) (p.colunas || []).forEach(function (n) { if (norm(n) !== "REGISTRO" && !acha(n)) ruins.push(n); });
    if (ruins.length) return { erro: "Coluna que não existe: " + ruins.join(", "), colunas_que_existem: todas.slice(0, 160) };
    var passa = function (r) {
      return filtros.every(function (f) {
        var v = val(r.c, acha(f.coluna)), s = String(v), alvo = String(f.valor == null ? "" : f.valor), c = f.condicao || "contem";
        if (/^hoje$/i.test(alvo)) alvo = hoje;
        if (c === "vazio") return s === "";
        if (c === "preenchido") return s !== "";
        if (c === "sim") return s === "SIM";
        if (c === "nao") return s === "NÃO" || s === "";
        if (c === "igual") return alvo.split("|").some(function (x) { return norm(s) === norm(x); });
        if (c === "diferente") return norm(s) !== norm(alvo);
        if (c === "antes_de") return s !== "" && s.slice(0, 10) < alvo;
        if (c === "depois_de") return s !== "" && s.slice(0, 10) > alvo;
        if (c === "maior_que" || c === "menor_que") { var a = numero(v), b = numero(alvo); return a !== null && b !== null && (c === "maior_que" ? a > b : a < b); }
        return alvo.split("|").some(function (x, i, t) { return (norm(x) || t.length < 2) && norm(s).indexOf(norm(x)) >= 0; });
      });
    };
    var conta = function (l) { var o = {}; somar.forEach(function (n) { var k = acha(n), ns = l.map(function (r) { return numero(val(r.c, k)); }).filter(function (x) { return x !== null; }), t = ns.reduce(function (a, b) { return a + b; }, 0); o[k] = { soma: r2(t), media: ns.length ? r2(t / ns.length) : null, menor: ns.length ? r2(ns.reduce(function (a, b) { return Math.min(a, b); })) : null, maior: ns.length ? r2(ns.reduce(function (a, b) { return Math.max(a, b); })) : null, linhas_com_valor: ns.length }; }); return o; };
    var l = lista.filter(passa), out = { planilha: pl, o_que_e: fonte.obs, hoje: hoje, linhas_no_total: lista.length, achadas: l.length };
    if (somar.length) out.contas = conta(l);
    if (!l.length) {   /* nada achado: pode ser só a escrita (ou o microfone). Mostra o que existe de parecido */
      filtros.forEach(function (f) { if ((f.condicao || "contem") !== "contem" && f.condicao !== "igual") return; var k = acha(f.coluna), u = {}; lista.forEach(function (r) { var v = String(val(r.c, k)); if (v && v.length < 90) u[v] = 1; }); var vs = Object.keys(u).slice(0, 4000), pr = [];
        String(f.valor || "").split(/[|\s]+/).forEach(function (w) { maisParecidos(w, vs, 5).forEach(function (x) { if (pr.indexOf(x) < 0) pr.push(x); }); }); if (pr.length) (out.parecidos || (out.parecidos = {}))[k] = pr.slice(0, 8); });
    }
    if (p.agrupar_por) {
      var g = {}, cg = acha(p.agrupar_por); l.forEach(function (r) { var v = String(val(r.c, cg)) || "(vazio)"; if (p.por_mes && /^\d{4}-\d{2}/.test(v)) v = v.slice(0, 7); (g[v] || (g[v] = [])).push(r); });
      var gs = Object.keys(g).map(function (k) { var o = { valor: k.slice(0, 80), quantidade: g[k].length }; if (somar.length) { var ct = conta(g[k]); Object.keys(ct).forEach(function (n) { o["soma " + n] = ct[n].soma; o["média " + n] = ct[n].media; }); } return o; });
      var ch = somar.length ? "soma " + acha(somar[0]) : "quantidade"; gs.sort(p.por_mes ? function (a, b) { return a.valor < b.valor ? -1 : 1; } : function (a, b) { return b[ch] - a[ch]; });
      out.total_de_grupos = gs.length; out.grupos = rel ? gs.slice(0, 500) : p.por_mes ? gs.slice(-36) : gs.slice(0, 40);
    }
    if (p.ordenar_por) { var ko = acha(p.ordenar_por), sg = p.ordem === "crescente" ? 1 : -1; l = l.slice().sort(function (a, b) { var x = val(a.c, ko), y = val(b.c, ko), nx = numero(x), ny = numero(y); if (x === "" || y === "") return x === y ? 0 : x === "" ? 1 : -1; return sg * (nx !== null && ny !== null ? nx - ny : String(x).localeCompare(String(y), "pt-BR", { numeric: true })); }); }
    if (rel) { out._l = l; out._acha = acha; return out; }
    var cols = (p.colunas || []).map(acha).filter(Boolean).slice(0, 8); filtros.map(function (f) { return f.coluna; }).concat(somar, p.ordenar_por || []).forEach(function (n) { var k = acha(n); if (k && cols.indexOf(k) < 0 && cols.length < 11) cols.push(k); });
    var lim = Math.max(0, Math.min(50, p.limite === 0 ? 0 : parseInt(p.limite, 10) || (p.agrupar_por ? 8 : 30)));
    out.linhas = l.slice(0, lim).map(function (r) { var o = { titulo: r.t, id: r.id }; cols.forEach(function (k) { var v = val(r.c, k); if (v !== "") o[k] = typeof v === "number" ? v : String(v).slice(0, 200); }); return o; });
    if (l.length > lim) out.cortado = "Mostrando " + lim + " de " + l.length + "; os números e as contas valem para todas.";
    return out;
  };

  /* ---- 28/12/2026 (dono: "pesquise melhor"): uma busca só em todas as bases que a pessoa pode ver ---- */
  var _ix = {};
  function comPrazo(p, ms) { return Promise.race([p, new Promise(function (_, er) { setTimeout(function () { er(new Error("DEMOROU")); }, ms); })]); }
  F.pesquisar_portal = async function (p) {
    var ts = norm(p.termo).split(" ").filter(function (t) { return t && !(GENERICAS[t] && !/\d/.test(t)); }).slice(0, 6); if (!ts.length) return { erro: "Diga o que procurar." };
    var ks = []; for (var k of Object.keys(FONTES)) if (await pode(FONTES[k].acesso)) ks.push(k);
    var fora = [], achou = [], sons = {};
    await Promise.all(ks.map(async function (k) {
      try {
        var l = await comPrazo(guardado("f_" + k, FONTES[k].ler), 40000), ix = _ix[k];
        if (!ix || ix.l !== l) { var ws = {}; ix = _ix[k] = { l: l, t: l.map(function (r) { var t = norm(r.t + " " + Object.keys(r.c).filter(function (c) { return !COL_FORA.test(c); }).map(function (c) { return String(simples(r.c[c])).slice(0, 300); }).join(" ")); t.split(" ").forEach(function (w) { if (w.length > 3 && !/^\d+$/.test(w)) ws[w] = 1; }); return " " + t + " "; }), w: Object.keys(ws) }; }
        var usa = ts.map(function (t) { if (/\d/.test(t) || t.length < 4 || ix.t.some(function (x) { return x.indexOf(" " + t) >= 0; })) return [t]; var pr = maisParecidos(t, ix.w, 3); if (pr.length) sons[t] = (sons[t] || []).concat(pr); return pr.length ? pr : [t]; });
        var pts = []; ix.t.forEach(function (x, i) { var n = usa.filter(function (op) { return op.some(function (t) { return x.indexOf(" " + t + (/^\d+$/.test(t) ? " " : "")) >= 0; }); }).length; if (n) pts.push([n, i]); });
        if (!pts.length) return; pts.sort(function (a, b) { return b[0] - a[0]; }); var mx = pts[0][0], bons = pts.filter(function (x) { return x[0] === mx; });
        achou.push({ base: k, palavras_que_bateram: mx + " de " + ts.length, linhas: bons.length, melhores: bons.slice(0, 6).map(function (x) { var r = l[x[1]], o = { titulo: r.t, id: r.id }, n = 0; Object.keys(r.c).forEach(function (c) { if (n >= 5 || COL_FORA.test(c)) return; var v = String(val(r.c, c)), nv = " " + norm(v); if (v && v.length < 200 && usa.some(function (op) { return op.some(function (t) { return nv.indexOf(" " + t) >= 0; }); })) { o[c] = v; n++; } }); return o; }), _n: mx });
      } catch (x) { fora.push(k + ": " + (x.message || x)); }
    }));
    var top = achou.reduce(function (a, x) { return Math.max(a, x._n); }, 0); achou = achou.filter(function (x) { return x._n === top; }).sort(function (a, b) { return a.linhas - b.linhas; }); achou.forEach(function (x) { delete x._n; });
    Object.keys(sons).forEach(function (t) { sons[t] = sons[t].filter(function (x, i, l) { return l.indexOf(x) === i; }).slice(0, 5); });
    return { procurei: ts.join(" "), bases_olhadas: ks.length, achados: achou, li_como_parecido: Object.keys(sons).length ? sons : undefined, nao_consegui_ler: fora.length ? fora : undefined };
  };
  F.aprender_palavra = async function (p) {
    var a = String(p.ouvido || "").trim().slice(0, 60), b = String(p.certo || "").trim().slice(0, 60); if (norm(a).length < 4 || !norm(b) || norm(a) === norm(b) && a === b) return { erro: "Preciso da palavra ouvida (4 letras ou mais) e da certa." };
    var l = aprendidas().filter(function (x) { return norm(x[0]) !== norm(a); }); l.unshift([a, b]); try { localStorage.setItem(K_APR, JSON.stringify(l.slice(0, 80))); } catch (x) { return { erro: "O navegador não deixou guardar." }; }
    return { ok: true, guardado: a + " → " + b, onde: "neste navegador" };
  };

  /* ---- 28/12/2026 (dono: "gera um relatório para mim em PDF de todas as contas de água em atraso, ou de como foram os
     leads da semana"): a IA descreve as seções; as linhas e as somas saem daqui, direto das bases, com o acesso da pessoa.
     Nada sai do navegador: o PDF fica na memória da aba até a pessoa abrir, baixar ou compartilhar. ---- */
  var MAX_REL = 3000, PDFS = {}, _rj = null;
  function carregarJs(nome, teste) { return new Promise(function (ok, er) { if (teste()) { ok(); return; } var sc = document.createElement("script"); sc.src = RAIZ + nome; sc.onload = function () { teste() ? ok() : er(new Error("não carregou " + nome)); }; sc.onerror = function () { sc.remove(); er(new Error("não carregou " + nome)); }; document.head.appendChild(sc); }); }
  function celRel(v, col, pl) { return typeof v === "number" ? v : pl === "ligacoes" || /\bUC\b|MATR[IÍ]CULA/i.test(col) ? String(v) : limpar(v); }   /* UC tem 11 números e não é CPF */
  async function secaoConsulta(q, graf) {
    var r = await F.consultar_planilha(q, true); if (r.erro) return r;
    var pl = q.planilha, som_ = (Array.isArray(q.somar) ? q.somar : q.somar ? [q.somar] : []).slice(0, 4).map(r._acha), tt = function (k) { return r.contas && r.contas[k] ? r.contas[k].soma : ""; };
    if (q.agrupar_por) {
      var cg = r._acha(q.agrupar_por), gs = r.grupos, lim = parseInt(q.limite, 10); if (lim > 0) gs = gs.slice(0, lim);
      var cs = [q.por_mes ? "MÊS (" + cg + ")" : cg, "QUANTIDADE"]; som_.forEach(function (k) { cs.push("SOMA " + k, "MÉDIA " + k); });
      var tb = { colunas: cs, linhas: gs.map(function (g) { var l = [celRel(g.valor, cg, pl), g.quantidade]; som_.forEach(function (k) { l.push(g["soma " + k], g["média " + k] == null ? "" : g["média " + k]); }); return l; }), total: ["Total", r.achadas].concat(som_.reduce(function (a, k) { return a.concat([tt(k), ""]); }, [])) };
      if (r.total_de_grupos > gs.length) tb.nota = "Mostrando " + gs.length + " de " + r.total_de_grupos + " grupos; o total conta todos.";
      return { tabela: tb, n: r.achadas, grupos: gs.length, contas: r.contas, barras: graf === false ? null : { coluna: som_.length ? som_[0] : "QUANTIDADE", itens: gs.map(function (g) { return { nome: celRel(g.valor, cg, pl), valor: som_.length ? g["soma " + som_[0]] : g.quantidade }; }) } };
    }
    var ks = (q.colunas || []).map(function (n) { return norm(n) === "REGISTRO" ? "REGISTRO" : r._acha(n); }).slice(0, 10);
    if (!ks.length) { ks = ["REGISTRO"]; (q.filtros || []).map(function (f) { return f.coluna; }).concat(som_, q.ordenar_por || []).forEach(function (n) { var k = r._acha(n); if (k && ks.indexOf(k) < 0 && ks.length < 9) ks.push(k); }); }
    som_.forEach(function (k) { if (ks.indexOf(k) < 0) ks.push(k); });
    var mx = Math.max(1, Math.min(MAX_REL, parseInt(q.limite, 10) || MAX_REL)), ls = r._l.slice(0, mx);
    var t2 = { colunas: ks, linhas: ls.map(function (x) { return ks.map(function (k) { return k === "REGISTRO" ? celRel(x.t, k, pl) : celRel(val(x.c, k), k, pl); }); }), nota: (ls.length < r.achadas ? "Mostrando " + ls.length + " de " + r.achadas + " registros" : r.achadas + (r.achadas === 1 ? " registro" : " registros")) + "." };
    if (som_.length) { t2.total = ks.map(function (k, i) { return som_.indexOf(k) >= 0 ? tt(k) : i === 0 ? "Total" : ""; }); if (ls.length < r.achadas) t2.nota += " O total conta todos."; }
    return { tabela: t2, n: r.achadas, contas: r.contas };
  }
  async function montarRelatorio(p) {
    var secs = Array.isArray(p.secoes) ? p.secoes.slice(0, 12) : [], feitas = [], volta = [], larga = !!p.paisagem; if (!secs.length) return { erro: "Diga as seções do relatório." };
    for (var i = 0; i < secs.length; i++) {
      var q = secs[i] || {}, o = { titulo: limpar(q.titulo || ""), texto: limpar(q.texto || ""), indicadores: (Array.isArray(q.indicadores) ? q.indicadores : []).slice(0, 8).map(function (k) { return { rotulo: limpar(k.rotulo), valor: limpar(k.valor) }; }), tabelas: [] }, v = { secao: o.titulo || i + 1 }, r = null, nome = "Seção " + (i + 1) + (q.titulo ? " (" + q.titulo + ")" : "") + ": ";
      if (q.consulta) { r = await secaoConsulta(q.consulta, q.grafico); if (r.erro) { r.erro = nome + r.erro; return r; } o.tabelas.push(r.tabela); o.barras = r.barras; v.registros = r.n; if (r.grupos) v.grupos = r.grupos; if (r.contas) v.somas = r.contas; }
      if (q.custos) {
        r = await F.custos_obras(q.custos, true); if (r.erro) { r.erro = nome + r.erro; return r; } var nv = r.nivel, ins = nv === "insumo", cb = ["OBRA"].concat(nv === "obra" ? [] : ["ITEM"], nv === "subetapa" || nv === "composicao" ? ["ETAPA"] : [], ins ? ["UN", "QTD ORÇADA", "QTD REALIZADA"] : [], ["ORÇADO", "REALIZADO", "PASSOU", "% DO ORÇADO"]);
        o.tabelas.push({ colunas: cb, linhas: r.lista.map(function (x) { return cb.map(function (c) { var m = { "OBRA": x.obra, "ITEM": x.item, "ETAPA": x.etapa, "UN": x.un, "QTD ORÇADA": x.qtd_orcada, "QTD REALIZADA": x.qtd_realizada, "ORÇADO": x.orcado, "REALIZADO": x.realizado, "PASSOU": x.passou, "% DO ORÇADO": x.pct == null ? "sem orçamento" : x.pct + "%" }[c]; return m == null ? "" : m; }); }), nota: [r.cortado, "Dados do Mais Controle" + (r.dados_de ? " de " + dataBr(r.dados_de) : "") + ".", r.observacao].filter(Boolean).join(" ") }); v.registros = r.lista.length;
      }
      if (q.atividades) {
        r = await F.listar_atividades(q.atividades, true); if (r.erro) { r.erro = nome + r.erro; return r; }
        o.tabelas.push({ colunas: ["ATIVIDADE", "TIPO", "RESPONSÁVEL", "PRAZO", "DIAS DE ATRASO", "SITUAÇÃO"], linhas: r.lista.map(function (x) { return [limpar(x.titulo || ""), x.tipo || x.origem || "", x.responsaveis || "", x.prazo || "", x.dias_de_atraso == null ? "" : x.dias_de_atraso, x.situacao || ""]; }), nota: r.achadas + (r.achadas === 1 ? " atividade." : " atividades.") }); v.registros = r.achadas;
      }
      if (q.tabela && Array.isArray(q.tabela.colunas)) { o.tabelas.push({ colunas: q.tabela.colunas.slice(0, 10).map(limpar), linhas: (q.tabela.linhas || []).slice(0, 60).map(function (l) { return (Array.isArray(l) ? l : [l]).map(limpar); }) }); v.registros = (q.tabela.linhas || []).length; }
      if (o.tabelas.some(function (t) { return t.colunas.length > 6; })) larga = true;
      feitas.push(o); volta.push(v);
    }
    if (!_rj) { _rj = carregarJs("tijolinho-relatorio.js?v=1", function () { return !!window.tjRelatorio; }); _rj.catch(function () { _rj = null; }); } await _rj;
    var s = (typeof sessao === "function" && sessao()) || {}, tit = limpar(p.titulo || "Relatório").slice(0, 140), pdf = await window.tjRelatorio.montar({ titulo: tit, subtitulo: limpar(p.subtitulo || ""), resumo: limpar(p.resumo || ""), autor: String(s.nome || s.usuario || s.user || s.u || ""), paisagem: larga, secoes: feitas });
    return { pdf: pdf, titulo: tit, volta: volta };
  }
  function guardarPdf(r) { var id = "r" + Date.now() + Math.floor(Math.random() * 1000), arq = norm(r.titulo).toLowerCase().replace(/ /g, "-").slice(0, 60) || "relatorio"; PDFS[id] = { blob: r.pdf.blob, url: URL.createObjectURL(r.pdf.blob), nome: arq + "-" + hojeIso() + ".pdf", paginas: r.pdf.paginas }; return id; }
  F.gerar_relatorio = async function (p) {
    var r = await montarRelatorio(p); if (r.erro) return r;
    bolha("relatorio", r.titulo, { id: guardarPdf(r), spec: p });
    return { ok: true, onde: "O cartão do PDF já está na tela, com Abrir, Baixar e Compartilhar.", paginas: r.pdf.paginas, conferencia: r.volta };
  };
  function cartaoRelatorio(d, v) {
    var o = v.o || {}, x = PDFS[o.id]; d.className = "tj-b tj-cd tj-pdf";
    d.innerHTML = "<b>📄 " + e(v.x) + "</b><small></small><div class='tj-ca'></div>"; var sm = d.querySelector("small"), ca = d.querySelector(".tj-ca");
    if (!x) {   /* mudou de tela: o arquivo saiu da memória, mas a receita ficou */
      sm.textContent = "O arquivo saiu da memória ao trocar de tela."; var b = document.createElement("button"); b.type = "button"; b.className = "tj-bt p"; b.textContent = "Montar de novo com os dados de agora"; ca.appendChild(b);
      b.addEventListener("click", async function () { b.disabled = true; b.textContent = "Montando…"; try { var r = await montarRelatorio(o.spec || {}); if (r.erro) throw new Error(r.erro); o.id = guardarPdf(r); cartaoRelatorio(d, v); } catch (er) { b.disabled = false; b.textContent = "Montar de novo com os dados de agora"; sm.textContent = "Não consegui montar: " + String(er.message || er).slice(0, 120); } }); return;
    }
    sm.textContent = "PDF · " + x.paginas + (x.paginas === 1 ? " página" : " páginas") + " · " + Math.max(1, Math.round(x.blob.size / 1024)) + " KB";
    ca.innerHTML = '<a class="tj-bt p" target="_blank" rel="noopener">Abrir</a><a class="tj-bt">Baixar</a>'; var as = ca.querySelectorAll("a"); as[0].href = x.url; as[1].href = x.url; as[1].download = x.nome;
    try { var fl = new File([x.blob], x.nome, { type: "application/pdf" }); if (navigator.canShare && navigator.canShare({ files: [fl] })) { var c = document.createElement("button"); c.type = "button"; c.className = "tj-bt"; c.textContent = "Compartilhar"; c.addEventListener("click", function () { navigator.share({ files: [fl], title: v.x }).catch(function () {}); }); ca.appendChild(c); } } catch (z) {}
  }

  /* ---- 25/12/2026 (dono): "qual é a média de cimento gasto em todas as obras... quais obras estão com tal etapa, ou tal
     insumo, ou tal subetapa estourado, relatório completo". Usa custos-arvore.js, o mesmo da aba Gestão de Custos. ---- */
  async function arvoreCustos() {
    if (!window.custosArvore) await new Promise(function (ok, er) { var sc = document.createElement("script"); sc.src = RAIZ + "custos-arvore.js?v=2"; sc.onload = ok; sc.onerror = function () { er(new Error("não carregou o leitor de custos")); }; document.head.appendChild(sc); });
    await window.custosArvore.carregar(); return window.custosArvore;
  }
  F.custos_obras = async function (p, rel) {
    await exige(["ANÁLISES"]);
    var A = await arvoreCustos(), D = A.dados(), nivel = /^(obra|etapa|subetapa|composicao|insumo)$/.test(p.nivel) ? p.nivel : "obra", so = p.situacao !== "todos";
    /* começo de palavra ("cimento" não é "fibrocimento"); número é o número inteiro, com ou sem zero na frente */
    var lz = function (t) { return norm(t).replace(/(^|\D)0+(?=\d)/g, "$1"); }, tk = function (t) { return lz(t).split(" ").filter(Boolean); }, bate = function (nome, ts) { var n = " " + lz(nome) + " "; return ts.every(function (t) { return n.indexOf(" " + t + (/^\d+$/.test(t) ? " " : "")) >= 0; }); };
    var tx = tk(p.texto), te = tk(p.etapa), to = tk(p.obra).filter(function (t) { return !GENERICAS[t]; }), itens = [], semArv = 0;
    var obras = D.custos.obras.filter(function (o) { return !to.length || bate(o.obra_nome, to); });
    if (!obras.length) return { erro: "Não achei obra com esse nome.", dica: "Os nomes são como 'RB 24 QD 06 LT 26'." };
    obras.forEach(function (o) {
      if (nivel === "obra") { itens.push({ obra: o.obra_nome, nome: o.obra_nome, orc: o.orcado || 0, real: o.realizado || 0 }); return; }
      if (nivel === "insumo") {
        var g = {}; (D.insumos[o.obra_id] || []).forEach(function (x) { if (te.length && !bate(x.etapa + " " + x.etapaNome, te)) return; var k = x.nome + "|" + x.un, a = g[k] || (g[k] = { obra: o.obra_nome, nome: x.nome, un: x.un, orc: 0, real: 0, qo: 0, qr: 0 }); a.orc += x.orc; a.real += x.real; a.qo += x.qo; a.qr += x.qr; });
        Object.keys(g).forEach(function (k) { itens.push(g[k]); }); return;
      }
      if (o.sem_real_etapas) return;
      var T = A.obra(o.obra_id); if (!T) return; if (!T.detalhado) semArv++;
      T.etapas.forEach(function (E) {
        if (te.length && !bate(E.indice + " " + E.nome, te)) return;
        if (nivel === "etapa") { itens.push({ obra: o.obra_nome, nome: (E.indice + " " + E.nome).trim(), chave: E.nome, orc: E.orc, real: E.real }); return; }
        var quer = nivel === "subetapa" ? "S" : "C";
        (function anda(n) { n.filhos.forEach(function (f) { if (f.tipo === quer) itens.push({ obra: o.obra_nome, etapa: E.nome, nome: ((f.indice || "") + " " + f.nome).trim(), chave: f.nome, un: f.un, orc: f.orc, real: f.real, qo: f.qtd }); anda(f); }); })(E);
      });
    });
    if (tx.length && nivel !== "obra") itens = itens.filter(function (x) { return bate(x.nome, tx); });
    var est = itens.filter(function (x) { return x.real > x.orc + 0.5 && x.real > 0.5; }), soma = function (l, k) { return l.reduce(function (s, x) { return s + (x[k] || 0); }, 0); };
    var comUso = {}; itens.forEach(function (x) { if (x.real > 0.5 || x.qr > 0) comUso[x.obra] = 1; }); var nUso = Object.keys(comUso).length;
    var obEst = {}; est.forEach(function (x) { var a = obEst[x.obra] || (obEst[x.obra] = { obra: x.obra, itens_estourados: 0, passou: 0 }); a.itens_estourados++; a.passou += x.real - x.orc; });
    var out = { nivel: nivel, dados_de: D.custos.data_extracao, obras_olhadas: obras.length, itens_achados: itens.length, itens_estourados: est.length, obras_com_estouro: Object.keys(obEst).length,
      total_orcado: r2(soma(itens, "orc")), total_realizado: r2(soma(itens, "real")), obras_com_gasto: nUso, media_realizado_por_obra_com_gasto: nUso ? r2(soma(itens, "real") / nUso) : 0 };
    if (nivel !== "obra") {
      var gr = {}; itens.forEach(function (x) { var k = nivel === "insumo" ? x.nome + " (" + x.un + ")" : x.chave || x.nome, a = gr[k] || (gr[k] = { item: k, orc: 0, real: 0, qo: 0, qr: 0, ob: {}, es: 0 }); a.orc += x.orc; a.real += x.real; a.qo += x.qo || 0; a.qr += x.qr || 0; if (x.real > 0.5 || x.qr > 0) a.ob[x.obra] = 1; if (x.real > x.orc + 0.5) a.es++; });
      var gl = Object.keys(gr).map(function (k) { var a = gr[k], n = Object.keys(a.ob).length, o = { item: a.item, obras_com_gasto: n, vezes_estourado: a.es, orcado: r2(a.orc), realizado: r2(a.real), media_realizado_por_obra: n ? r2(a.real / n) : 0 }; if (nivel === "insumo") { o.qtd_orcada = r2(a.qo); o.qtd_realizada = r2(a.qr); o.media_qtd_por_obra = n ? r2(a.qr / n) : 0; o.preco_medio = a.qr > 0 ? r2(a.real / a.qr) : null; } return o; });
      gl.sort(function (a, b) { return tx.length ? b.realizado - a.realizado : (b.realizado - b.orcado) - (a.realizado - a.orcado); }); out.itens_diferentes = gl.length; out.por_item = gl.slice(0, 25);
      if (nivel === "insumo" && tx.length) { var u = {}; itens.forEach(function (x) { var a = u[x.un || "?"] || (u[x.un || "?"] = { qo: 0, qr: 0, real: 0, ob: {} }); a.qo += x.qo; a.qr += x.qr; a.real += x.real; if (x.qr > 0) a.ob[x.obra] = 1; }); out.somando_tudo_por_unidade = Object.keys(u).map(function (k) { var n = Object.keys(u[k].ob).length; return { unidade: k, qtd_orcada: r2(u[k].qo), qtd_realizada: r2(u[k].qr), realizado: r2(u[k].real), obras_com_uso: n, media_qtd_por_obra: n ? r2(u[k].qr / n) : 0 }; }); }
    }
    out.obras_mais_estouradas = Object.keys(obEst).map(function (k) { var a = obEst[k]; a.passou = r2(a.passou); return a; }).sort(function (a, b) { return b.passou - a.passou; }).slice(0, 30);
    var l = (so ? est : itens).slice(), por = p.ordenar_por; l.sort(function (a, b) { return por === "realizado" ? b.real - a.real : por === "orcado" ? b.orc - a.orc : (b.real - b.orc) - (a.real - a.orc); });
    var lim = Math.max(1, Math.min(rel ? MAX_REL : 60, parseInt(p.limite, 10) || (rel ? 400 : 25)));
    out.lista = l.slice(0, lim).map(function (x) { var o = { obra: x.obra }; if (nivel !== "obra") o.item = x.nome; if (x.etapa) o.etapa = x.etapa; o.orcado = r2(x.orc); o.realizado = r2(x.real); o.passou = r2(x.real - x.orc); if (x.orc > 0) o.pct = Math.round(x.real / x.orc * 100); else o.sem_orcamento = true; if (nivel === "insumo") { o.un = x.un; o.qtd_orcada = r2(x.qo); o.qtd_realizada = r2(x.qr); } return o; });
    if (l.length > lim) out.cortado = "Mostrando " + lim + " de " + l.length + "; os totais valem para todos.";
    if (nivel === "subetapa" || nivel === "composicao") out.observacao = "O Mais Controle só registra o gasto por etapa. O realizado de subetapa e composição é a distribuição do gasto de cada insumo da etapa, na proporção do orçado." + (semArv ? " " + semArv + " obra(s) sem orçamento detalhado ficaram de fora." : "");
    return out;
  };
  /* 25/12/2026 (dono: "consegue calcular tir, vpl, lucro líquido?"): quem calcula é a página Análise de Dados, aberta
     escondida; assim o número daqui é sempre o mesmo da tela. A IA nunca faz essa conta de cabeça. */
  function telaIndicadores() {
    return guardado("ind", async function () {
      var velha = document.getElementById("tj-ind"); if (velha) velha.remove();
      var f = document.createElement("iframe"); f.id = "tj-ind"; f.tabIndex = -1; f.setAttribute("aria-hidden", "true");
      f.style.cssText = "position:fixed;left:-4000px;top:0;width:1280px;height:800px;visibility:hidden;border:0"; f.src = RAIZ + "analise-dados.html"; document.body.appendChild(f);
      var t0 = Date.now();
      while (Date.now() - t0 < 60000) {
        await new Promise(function (r) { setTimeout(r, 400); });
        var w = f.contentWindow, r = null; if (!w || typeof w.indicadoresObras !== "function") continue;
        r = await w.indicadoresObras(); if (r) { r = JSON.parse(JSON.stringify(r)); r.w = w; return r; }
      }
      f.remove(); throw new Error("A Análise de Dados não abriu agora. Tente de novo em um minuto.");
    });
  }
  F.indicadores_obra = async function (p) {
    await exige(["ANÁLISE DE DADOS"]);
    var D = await telaIndicadores(), to = norm(p.obra).split(" ").filter(function (x) { return x && !GENERICAS[x]; }).map(function (x) { return x.replace(/^0+(?=\d)/, ""); }), n1 = function (v) { return v == null || !isFinite(v) ? null : Math.round(v * 10) / 10; };
    var l = D.obras.filter(function (o) { var n = " " + norm(o.obra).replace(/(^|\s)0+(?=\d)/g, "$1") + " "; return to.every(function (x) { return n.indexOf(" " + x + " ") >= 0; }); });
    if (to.length && !l.length) return { erro: "Não achei essa obra na Análise de Dados.", dica: "Os nomes são como 'TB 19 QD 50 LT 04'." };
    var fmt = function (o) {
      var x = { obra: o.obra, casas: o.casas, de_quem: o.morais ? "Morais" : "investidor", recebido: r2(o.recebido), custo_obra: r2(o.custo_obra), terreno: r2(o.terreno), custo_venda: r2(o.custo_venda), custo_total: r2(o.custo_total), lucro_liquido: r2(o.lucro), margem_pct: n1(o.margem), lucro_sobre_custo_pct: n1(o.roi),
        tir_anual_pct: n1(o.tir_anual), vpl: o.vpl == null ? null : r2(o.vpl), exposicao_maxima: r2(o.exposicao_maxima), parte_do_escritorio: r2(o.escritorio), lucro_depois_do_escritorio: r2(o.lucro - o.escritorio), periodo: o.primeiro_mes + " a " + o.ultimo_mes, termino: o.termino || "sem data", na_base_da_analise: o.base };
      var av = o.avisos.slice(); if (!(o.recebido > 0)) av.push("sem recebimento lançado: ainda não existe lucro, margem, TIR nem VPL; use cenario com o preço e o mês previstos"); else if (o.morais && o.tir_anual == null) av.push("TIR não calculada: o fluxo não permite ou o resultado não faria sentido"); if (!o.morais) av.push("obra de investidor: recebido = aporte dele, e a TIR não se aplica"); if (o.morais && !(o.terreno > 0)) av.push("sem compra de terreno lançada: o lucro pode estar inflado");
      if (av.length) x.avisos = av; return x;
    };
    if (p.cenario) {
      if (l.length !== 1) return { erro: "Para simular, diga uma obra só.", obras_parecidas: l.slice(0, 12).map(function (o) { return o.obra; }) };
      var lim = function (a) { return (Array.isArray(a) ? a : []).slice(0, 60).map(function (x) { return { mes: String((x && x.mes) || "").slice(0, 7), valor: Number(x && x.valor) }; }); }, rc = lim(p.cenario.receber), pg = lim(p.cenario.pagar), tx = p.cenario.taxa_mensal_pct == null ? null : Number(p.cenario.taxa_mensal_pct);
      if (rc.concat(pg).some(function (x) { return !/^20\d{2}-(0[1-9]|1[0-2])$/.test(x.mes) || !(x.valor > 0); }) || (tx != null && !(tx > -50 && tx < 100))) return { erro: "No cenário, cada linha precisa de mes AAAA-MM e valor maior que zero." };
      var s = await D.w.simularObra(l[0].obra, rc, pg, tx); if (!s) return { erro: "Não consegui simular esta obra." };
      return { simulacao: true, aviso: "É uma simulação com os valores informados, não é resultado realizado.", obra: s.obra, ja_gasto: r2(s.ja_gasto), ja_recebido: r2(s.ja_recebido), recebido_total: r2(s.recebido_total), custo_total: r2(s.custo_total), lucro_liquido: r2(s.lucro), margem_pct: n1(s.margem), lucro_sobre_custo_pct: n1(s.roi), tir_mensal_pct: s.tir_mensal == null ? null : r2(s.tir_mensal), tir_anual_pct: n1(s.tir_anual), vpl: r2(s.vpl), taxa_do_vpl: tx != null ? tx + "% ao mês, informada" : "CDI do mês + 1% ao mês (hoje " + r2(D.tma_mes_atual) + "%)", exposicao_maxima: r2(s.exposicao_maxima), periodo: s.primeiro_mes + " a " + s.ultimo_mes, dados: D.dados_de };
    }
    var todas = l.length; if (!to.length && p.situacao !== "todas") l = l.filter(function (o) { return o.base && o.recebido > 0; });
    if (p.de_quem === "morais" || p.de_quem === "investidor") l = l.filter(function (o) { return o.morais === (p.de_quem === "morais"); });
    var ch = { lucro: "lucro", margem: "margem", tir: "tir_anual", vpl: "vpl", exposicao: "exposicao_maxima", retorno: "roi" }[p.ordenar_por] || "lucro", sg = p.ordem === "crescente" ? 1 : -1;
    l.sort(function (a, b) { if (a[ch] == null) return b[ch] == null ? 0 : 1; if (b[ch] == null) return -1; return sg * (a[ch] - b[ch]); });
    var sm = function (k) { return l.reduce(function (t, o) { return t + (o[k] || 0); }, 0); }, q = Math.max(1, Math.min(40, parseInt(p.limite, 10) || 15));
    return { dados: D.dados_de, como_calcula: "Mesmas contas da página Análise de Dados: lucro = recebido − (obra + terreno + custo de venda), sem a parte do escritório; margem = lucro ÷ recebido; TIR pelo fluxo de caixa mês a mês; VPL com CDI do mês + 1% ao mês.", obras_na_conta: l.length, obras_no_portal: todas, total_recebido: r2(sm("recebido")), total_custo: r2(sm("custo_total")), total_lucro: r2(sm("lucro")), margem_media_pct: sm("recebido") > 0 ? n1(sm("lucro") / sm("recebido") * 100) : null, obras: l.slice(0, q).map(fmt), cortado: l.length > q ? "Mostrando " + q + " de " + l.length : undefined };
  };
  F.propor_atividade = async function (p) {
    var s = sessao(); if (String((s && s.tipo) || "").toUpperCase() === "TESTES") return { erro: "Perfil TESTES só consulta." };
    var b = await lerAtv("atvMinhas"), pessoas = b.pessoas || [], op = b.opcoes || {}, tit = String(p.titulo || "").trim().slice(0, 200);
    if (!tit) return { erro: "Falta dizer o que precisa ser feito (título)." };
    var nomesP = Array.isArray(p.responsaveis) ? p.responsaveis : p.responsaveis ? [p.responsaveis] : [], resp = [], duv = [];
    if (!nomesP.length) return { erro: "Falta o responsável.", pessoas: pessoas.map(function (x) { return x.nome; }) };
    nomesP.forEach(function (n) {
      var a = norm(n), ac = pessoas.filter(function (x) { return norm(x.nome) === a; });
      if (!ac.length) ac = pessoas.filter(function (x) { return (" " + norm(x.nome) + " ").indexOf(" " + a + " ") >= 0; });
      if (!ac.length && /^(EU|MIM|PARA MIM)$/.test(a) && b.me) ac = pessoas.filter(function (x) { return x.id === b.me; });
      if (ac.length === 1) { if (resp.indexOf(ac[0]) < 0) resp.push(ac[0]); } else duv.push({ pedido: n, parecidos: ac.map(function (x) { return x.nome; }) });
    });
    if (duv.length) return { erro: "Não sei quem é o responsável. Pergunte à pessoa.", duvidas: duv, pessoas: pessoas.map(function (x) { return x.nome; }) };
    var data = function (v) { v = String(v || "").trim(); var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(v); if (m) v = m[3] + "-" + m[2] + "-" + m[1]; return /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : ""; };
    var fim = data(p.prazo), ini = data(p.inicio) || hojeIso();
    if (!fim) return { erro: "Falta o prazo final, no formato AAAA-MM-DD. Pergunte à pessoa." };
    if (fim < ini) return { erro: "O prazo final está antes do início." };
    var tipo = "", pri = "Média";
    if (p.tipo) { tipo = (op.tipo || []).filter(function (t) { return norm(t) === norm(p.tipo); })[0]; if (!tipo) return { erro: "Tipo que não existe.", tipos: (op.tipo || []).slice(0, 40) }; }
    if (p.prioridade) { pri = (op.prioridade || []).filter(function (t) { return norm(t) === norm(p.prioridade); })[0]; if (!pri) return { erro: "Prioridade que não existe.", prioridades: op.prioridade }; }
    var blocos = [];
    String(p.descricao || "").split(/\n+/).map(function (x) { return x.trim(); }).filter(Boolean).slice(0, 12).forEach(function (x) { blocos.push({ tipo: "paragraph", texto: x.slice(0, 500) }); });
    (Array.isArray(p.itens) ? p.itens : []).map(function (x) { return String(x || "").trim(); }).filter(Boolean).slice(0, 30).forEach(function (x) { blocos.push({ tipo: "to_do", texto: x.slice(0, 300) }); });
    cartaoAtividade({ titulo: tit, tipo: tipo, prioridade: pri, ini: ini, fim: fim, resp: resp.map(function (x) { return x.id; }), nomes: resp.map(function (x) { return x.nome; }).join(", "), blocos: blocos });
    return { cartao_na_tela: true, aviso: "Nada foi criado. A pessoa precisa clicar em Criar no cartão." };
  };

  /* ------------------------------ Mais Controle na hora (26/12/2026) ------------------------------
     Felipe: "Pelo robô, sem senha". A tela deixa o pedido no portal e espera; quem lê é o robô do servidor, só leitura.
     Ninguém digita login de outro sistema aqui. Só aparece com a chave tijolinhoMc ligada (o servidor decide). */
  var MCV = false, MCV_ESPERA = 170000, MCV_PASSO = 4000;
  var MCV_ERRO = { FILA_CHEIA: "Já há leituras demais na fila. Tente em alguns minutos.", TETO_DO_DIA: "Chegou ao limite de leituras na hora por hoje. Use a cópia do portal.", OBRA_INVALIDA: "Falta dizer qual obra.",
    FILA_FECHADA: "A fila do robô está fechada agora.", OBRA_NAO_ACHADA: "Não achei essa obra no Mais Controle.", PORTEIRO_FORA: "O Mais Controle não está aberto no servidor do escritório.", DEMOROU: "O Mais Controle demorou demais para responder.",
    SEM_RESPOSTA: "O robô não respondeu.", PEDIDO_NAO_EXISTE: "Esse pedido não existe mais. Peça de novo.", ACAO_DESLIGADA: "A leitura na hora está desligada." };
  async function mcv(corpo) {
    var r = await fetch("/api/acao/tijolinhoMc", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tok() }, body: JSON.stringify(Object.assign({ action: "tijolinhoMc" }, corpo)) });
    var j = null; try { j = await r.json(); } catch (x) {}
    return j || { ok: false, erro: "HTTP_" + r.status };
  }
  function mcvErro(c) {
    if (c === "SEM_PERMISSAO") throw new Error(c);
    return { erro: MCV_ERRO[c] || "Não consegui ler o Mais Controle agora (" + String(c || "erro").slice(0, 40) + ").", dica: "Ofereça a cópia do dia: orcado_realizado." };
  }
  F.mais_controle_ao_vivo = async function (p) {
    await exige(["ANÁLISES"]);
    var id = Number(p.pedido) || 0, aviso = "", t0 = Date.now(), falhas = 0;
    if (!id) { var a = await mcv({ op: "pedir", obra: String(p.obra || "") }); if (!a.ok) return mcvErro(a.erro); id = a.id; aviso = a.aviso || ""; }
    for (;;) {
      var v; try { v = await mcv({ op: "ver", id: id }); falhas = v.ok ? 0 : falhas; } catch (x) { v = { ok: false, erro: "SEM_INTERNET", rede: true }; }
      if (v.ok && v.situacao === "FEITO") return v.doc && v.doc.varias ? { varias: v.doc.varias, aviso: "Mais de uma obra parecida; pergunte qual." } : Object.assign({ fonte: "Mais Controle, lido agora" }, v.doc);
      if (v.ok && v.situacao === "ERRO") return mcvErro(v.erro);
      if (!v.ok && !((v.rede || /^HTTP_5/.test(v.erro)) && ++falhas < 5)) return mcvErro(v.erro);
      if (CORTADO !== null || Date.now() - t0 > MCV_ESPERA) return { ainda_lendo: true, pedido: id, aviso: "O robô ainda está lendo" + (aviso || ".") };
      status("lendo o Mais Controle agora (" + Math.round((Date.now() - t0) / 1000) + " s)…");
      await new Promise(function (ok) { setTimeout(ok, MCV_PASSO); });
    }
  };

  /* ------------------------------ comprovante de pagamento (26/12/2026) ------------------------------
     A pessoa pede, a tela acha o pagamento na cópia do Financeiro e deixa o pedido; o robô do servidor busca o arquivo no
     Mais Controle (só leitura). O arquivo aparece num cartão, com link de 2 minutos. A IA NÃO recebe arquivo, nome nem
     link: só fica sabendo quantos apareceram. Só com a chave tijolinhoComprovante ligada (o servidor decide). */
  var CPV = false, CPV_ESPERA = 230000, CPV_PASSO = 4000;
  var CPV_ERRO = { FILA_CHEIA: "Já há buscas demais na fila. Tente em alguns minutos.", TETO_DO_DIA: "Chegou ao limite de buscas de hoje.", FILA_FECHADA: "A fila do robô está fechada agora.",
    LINK_INVALIDO: "Esse link não vale para o seu login. Peça outro ao assistente.", LINK_VENCIDO: "Esse link venceu (vale 24 horas). Peça outro ao assistente.",
    MC_SEM_BAIXA: "O pagamento está marcado como pago, mas não achei a baixa dele no Mais Controle. Abra direto no Mais Controle.",
    PORTEIRO_FORA: "O Mais Controle não está aberto no servidor do escritório.", DEMOROU: "O Mais Controle demorou demais para responder.", MC_FALHOU: "O Mais Controle não deixou ler os anexos agora. Isso não quer dizer que o comprovante não existe.",
    SEM_RESPOSTA: "O robô não respondeu.", PEDIDO_NAO_EXISTE: "Esse arquivo não está mais guardado (a cópia vale 24 horas). Peça de novo.", ACAO_DESLIGADA: "A busca de comprovante está desligada.",
    ARQUIVO_GRANDE_DEMAIS: "O arquivo passa de 15 MB: abra direto no Mais Controle.", LANCAMENTO_INVALIDO: "Não consegui identificar esse lançamento.", OBRA_NAO_ACHADA: "Não achei essa obra no Mais Controle. Confira a quadra e o lote.", ARQUIVO_SAIU: "Esse arquivo não está mais lá. Peça de novo.", DOCUMENTO_INVALIDO: "Diga a obra ou o cliente e qual documento, sem símbolos.", CLIENTE_NAO_ACHADO: "Não achei esse cliente no Mais Controle. Confira o nome.", CLIENTE_REPETIDO: "Há mais de um cadastro com esse mesmo nome no Mais Controle, e não dá para saber qual é. Abra direto lá, em Contatos › Clientes.", SEM_PERMISSAO: "Seu perfil não tem acesso a essa parte.", MODO_TESTE: "O perfil de testes não busca comprovante." };
  async function cpv(corpo) {
    var r = await fetch("/api/acao/tijolinhoComprovante", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tok() }, body: JSON.stringify(Object.assign({ action: "tijolinhoComprovante" }, corpo)) });
    var j = null; try { j = await r.json(); } catch (x) {}
    return j || { ok: false, erro: "HTTP_" + r.status };
  }
  var CPV_DE = {};   /* 28/12 (dono: "seria bom falar de qual obra é"): de qual pagamento é cada pedido; só na memória da tela */
  function cpvMsg(c) { return CPV_ERRO[c] || "Não consegui buscar o arquivo agora (" + String(c || "erro").slice(0, 40) + ")."; }
  function cpvErro(c) { if (c === "SEM_PERMISSAO") throw new Error(c); return { erro: cpvMsg(c) }; }
  function cpvPal(s) { return norm(s).toUpperCase().replace(/[^A-Z0-9]+/g, " ").replace(/\bQUADRA\b/g, "QD").replace(/\bLOTE\b/g, "LT").replace(/\b(QD|LT)(?=\d)/g, "$1 ").replace(/\b0+(?=\d)/g, "").trim(); }
  function cpvTem(texto, busca) { var t = " " + cpvPal(texto) + " "; return cpvPal(busca).replace(/\b(QD|LT) (?=\d)/g, "$1_").split(" ").every(function (w) { w = w.replace("_", " "); return !w || (/^((QD|LT) )?\d/.test(w) ? t.indexOf(" " + w + " ") >= 0 : t.indexOf(w) >= 0); }); }
  /* os pagamentos que servem para o que a pessoa disse: um por lançamento, do mais novo para o mais velho */
  function cpvAchar(d, p) {
    var c = d.cols, k = d.dict, out = {}, valor = p.valor == null || p.valor === "" ? null : numero(p.valor), alvo = Number(p.lancamento) || 0;
    for (var i = 0; i < c.id.length; i++) {
      if (!c.id[i]) continue;
      if (alvo ? Number(c.id[i]) !== alvo : false) continue;
      if (!alvo) {
        if (p.data && c.dp[i] !== p.data) continue;
        if (valor !== null && Math.abs((c.vp[i] || 0) - valor) > 0.005 && Math.abs((c.v[i] || 0) - valor) > 0.005) continue;
        if (p.obra && !cpvTem((k.cc[c.cc[i]] || "") + " " + (c.d[i] || ""), p.obra)) continue;
        if (p.fornecedor && !cpvTem(k.f[c.f[i]] || "", p.fornecedor)) continue;
        if (p.descricao && !cpvTem((c.d[i] || "") + " " + (c.nd[i] || ""), p.descricao)) continue;
      }
      var l = { lancamento: Number(c.id[i]), pago_em: c.dp[i], valor: c.vp[i], fornecedor: k.f[c.f[i]] || "", obra: k.cc[c.cc[i]] || "", descricao: String(c.d[i] || "").slice(0, 120) }, ja = out[l.lancamento];
      if (!ja || String(l.pago_em || "") > String(ja.pago_em || "")) out[l.lancamento] = l;
    }
    return Object.keys(out).map(function (x) { return out[x]; }).sort(function (a, b) { return String(b.pago_em || "").localeCompare(String(a.pago_em || "")); });
  }
  F.comprovante_pagamento = async function (p) {
    await exige(FIN);
    var id = Number(p.pedido) || 0, aviso = "", t0 = Date.now(), falhas = 0;
    if (!id) {
      if (!p.lancamento && !p.obra && !p.fornecedor && !p.descricao && !p.data && !p.valor) return { erro: "Falta dizer qual pagamento: obra, fornecedor, valor ou data." };
      var d = (await lerFin()).d, l = cpvAchar(d, p);
      if (!l.length) return { achados: 0, aviso: "Não achei esse pagamento na cópia do Financeiro, que é do fim da última madrugada: o que foi pago hoje ainda não aparece. Confira valor, data e obra com a pessoa." };
      if (l.length > 1) return { varios: l.slice(0, 8), total: l.length, aviso: "Mais de um pagamento serve; pergunte qual e chame de novo com o lancamento." };
      var it = ((d.anexos || {}).itens || {})[l[0].lancamento] || {}, mc = it.mc || {};
      if (!mc.tp && !(mc.parcelas || []).length) return { erro: "O robô dos anexos ainda não localizou esse lançamento no Mais Controle. Tente amanhã ou abra direto no Mais Controle." };
      var a = await cpv({ op: "pedir", lancamento: l[0].lancamento, tp: mc.tp || "", parcelas: (mc.parcelas || []).slice(0, 6), tudo: p.tudo === true });
      if (!a.ok) return cpvErro(a.erro); id = a.id; CPV_DE[id] = l[0]; aviso = a.aviso || "";
    }
    for (;;) {
      var v; try { v = await cpv({ op: "ver", id: id }); falhas = v.ok ? 0 : falhas; } catch (x) { v = { ok: false, erro: "SEM_INTERNET", rede: true }; }
      if (v.ok && v.situacao === "FEITO") {
        var ar = v.arquivos || [], comp = ar.filter(function (y) { return y.comprovante; }).length;
        if (!ar.length) return { mostrado: false, outros: v.outros || 0, aviso: v.outros ? "Ainda não há comprovante nesse pagamento, mas há " + v.outros + " outro(s) arquivo(s) (boleto, nota ou recibo). Ofereça mostrar: chame de novo com tudo = true." : "Ainda não há arquivo nesse pagamento no Mais Controle. O financeiro costuma anexar no dia útil seguinte ao pagamento." };
        bolha("arquivos", "", { efemero: true, id: id, arquivos: ar, de: CPV_DE[id] || null });
        return { mostrado: true, comprovantes: comp, outros_arquivos: ar.length - comp, nao_mostrados: v.outros || 0, aviso: "O cartão está na tela da pessoa. Você não recebeu o arquivo; não descreva o conteúdo." };
      }
      if (v.ok && v.situacao === "ERRO") return cpvErro(v.erro);
      if (!v.ok && !((v.rede || /^HTTP_5/.test(v.erro)) && ++falhas < 5)) return cpvErro(v.erro);
      if (CORTADO !== null || Date.now() - t0 > CPV_ESPERA) return { ainda_buscando: true, pedido: id, aviso: "O robô ainda está buscando" + (aviso || ".") };
      status("buscando o comprovante no Mais Controle (" + Math.round((Date.now() - t0) / 1000) + " s)…");
      await new Promise(function (ok) { setTimeout(ok, CPV_PASSO); });
    }
  };
  /* v16 (28/12/26, dono: "igual é os comprovantes, mas também com os documentos de obra") — documento da obra (projeto, certidão,
     escritura, ART...), lido AGORA em Orçamento > obra > Arquivos do Mais Controle. Mesma fila, mesmo cartão e mesmas travas do comprovante. */
  F.documento_obra = async function (p) {
    var id = Number(p.pedido) || 0, t0 = Date.now(), falhas = 0, aviso = "";
    if (!id) {
      var esc = [].concat(p.escolha || []).slice(0, 3);
      /* v17 (28/12/26, dono: "tem a aba clientes do mais controle") — p.cliente = documentos pessoais, de Contatos > Clientes */
      var alvo = p.cliente ? "CLIENTE " + String(p.cliente).replace(/^\s*cliente\s+/i, "") : p.obra;
      if (!alvo || (!p.documento && !esc.length)) return { erro: "Falta dizer a obra ou o cliente, e qual documento." };
      var a = await cpv({ op: "pedirDoc", obra: alvo, documento: p.documento || "", ids: esc });
      if (!a.ok) return cpvErro(a.erro); id = a.id; aviso = a.aviso || "";
    }
    for (;;) {
      var v; try { v = await cpv({ op: "ver", id: id }); falhas = v.ok ? 0 : falhas; } catch (x) { v = { ok: false, erro: "SEM_INTERNET", rede: true }; }
      if (v.ok && v.situacao === "FEITO") {
        var ar = v.arquivos || [];
        if (v.obras && v.obras.length) return { varias_obras: v.obras, total: v.total, aviso: /^CLIENTE /.test(v.obras[0]) ? "Mais de um cliente serve; pergunte qual e chame de novo com o nome completo em cliente." : "Mais de uma obra serve; pergunte qual e chame de novo com o nome completo dela." };
        if (!ar.length) return { achou: v.achou === true, obra: v.obra, opcoes: v.opcoes || [], total: v.total || 0, aviso: !(v.opcoes || []).length ? (/^CLIENTE /.test(v.obra || "") ? "Não há nenhum arquivo no cadastro desse cliente (Contatos › Clientes) no Mais Controle." : "Não há nenhum arquivo em Orçamento › Arquivos dessa obra no Mais Controle.") :
          v.achou ? "Vários arquivos servem; mostre as opções (nome, pasta, data) e pergunte qual. Depois chame com a mesma obra ou cliente e o f dela em escolha." : "Nenhum arquivo tem esse nome. Diga isso e mostre o que há lá: pode estar com outro nome." };
        bolha("arquivos", "", { efemero: true, id: id, arquivos: ar, doc: v.obra || "" });
        return { mostrado: true, obra: v.obra, arquivos: ar.map(function (y) { return y.reservado ? "documento do comprador" : y.nome; }), outros_formatos: v.outros || 0, aviso: "O cartão está na tela da pessoa. Você não recebeu o conteúdo; não descreva." };
      }
      if (v.ok && v.situacao === "ERRO") return cpvErro(v.erro);
      if (!v.ok && !((v.rede || /^HTTP_5/.test(v.erro)) && ++falhas < 5)) return cpvErro(v.erro);
      if (CORTADO !== null || Date.now() - t0 > CPV_ESPERA) return { ainda_buscando: true, pedido: id, aviso: "O robô ainda está buscando" + (aviso || ".") };
      status("buscando o documento no Mais Controle (" + Math.round((Date.now() - t0) / 1000) + " s)…");
      await new Promise(function (ok) { setTimeout(ok, CPV_PASSO); });
    }
  };
  async function docDireto(p, base) {
    if (ocupado) return; ocupado = true; base = base || p; estado("procurando"); status("procurando o documento…");
    var r, achou = false; try { r = await F.documento_obra(p); } catch (x) { r = { erro: String((x && x.message) || x) === "SEM_PERMISSAO" ? CPV_ERRO.SEM_PERMISSAO : "Não consegui procurar agora. Tente de novo em instantes." }; }
    ocupado = false; status("");
    if (r.erro) bolha("erro", r.erro, { efemero: true });
    else if (r.varias_obras) cpvEscolha(/^CLIENTE /.test(r.varias_obras[0]) ? "Mais de um cliente serve. Qual é?" : "Mais de uma obra serve. Qual é?", r.varias_obras.map(function (n) { return { x: n, p: Object.assign({}, base, { obra: n }), vai: docDireto }; }));
    else if (r.ainda_buscando) cpvEscolha("O robô ainda está buscando no Mais Controle.", [{ x: "Ver de novo", p: { pedido: r.pedido }, base: base, vai: docDireto }]);
    else if (r.mostrado) { achou = true; bolha("tj", "Pronto. Toque em **Abrir** no cartão acima.", { efemero: true }); }
    else if (r.opcoes && r.opcoes.length) cpvEscolha(r.achou ? "Achei mais de um. Qual é?" : "Não achei com esse nome. É algum destes?", r.opcoes.map(function (o) {
      return { x: [o.nome, o.pasta, o.data ? dataBr(o.data) : ""].filter(Boolean).join(" · "), p: { obra: r.obra, escolha: [o.f] }, base: base, vai: docDireto }; }));
    else bolha("tj", /^CLIENTE /.test(r.obra || "") ? "Não há nenhum arquivo no cadastro desse cliente, no Mais Controle." : "Não há nenhum arquivo dessa obra em Orçamento › Arquivos, no Mais Controle.", { efemero: true });
    if (achou) festa(); else estado("parado");
  }
  /* v15 (28/12/26, dono: "PODE SEGUIR COM O MUSE COM O LINK") — link do assistente (?tjcp=..., guardado pelo app.js antes do login):
     o pedido veio fechado no endereço e o servidor só abre para a mesma pessoa. Busca sem gastar IA. Tudo aqui é "efêmero":
     nome de fornecedor e valor não ficam guardados na conversa. */
  var K_LINK = "morais_tj_link_v1";
  function linkGuardado() { try { return sessionStorage.getItem(K_LINK) || ""; } catch (x) { return ""; } }
  function brl(n) { return (Number(n) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
  function cpvEscolha(texto, opcoes) {
    var c = document.getElementById("tj-msgs"), d = document.createElement("div"), t = document.createElement("div"); d.className = "tj-b tj-cd"; t.textContent = texto; d.appendChild(t);
    opcoes.forEach(function (o) {
      var b = document.createElement("button"); b.type = "button"; b.className = "tj-bt"; b.style.cssText = "width:100%;justify-content:flex-start;text-align:left;overflow-wrap:anywhere"; b.textContent = o.x;
      b.addEventListener("click", function () { if (ocupado) return; d.querySelectorAll("button").forEach(function (y) { y.disabled = true; y.style.opacity = y === b ? "1" : ".5"; }); (o.vai || cpvDireto)(o.p, o.base); });
      d.appendChild(b);
    });
    c.appendChild(d); c.scrollTop = c.scrollHeight;
  }
  async function cpvDireto(p, base) {
    if (ocupado) return; ocupado = true; base = base || p; estado("procurando"); status("procurando o pagamento…");
    var r, achou = false; try { r = await F.comprovante_pagamento(p); } catch (x) { var m = String((x && x.message) || x); r = { erro: m === "SEM_PERMISSAO" ? CPV_ERRO.SEM_PERMISSAO : "Não consegui procurar agora. Tente de novo em instantes." }; }
    ocupado = false; status("");
    var diz = function (x) { bolha("tj", x, { efemero: true }); };
    if (r.erro) bolha("erro", r.erro, { efemero: true });
    else if (r.achados === 0) diz("Não achei esse pagamento. O que foi pago hoje só aparece amanhã. Confira o valor, o dia e a obra e peça de novo.");
    else if (r.varios) cpvEscolha("Achei mais de um pagamento parecido. Qual é?", r.varios.map(function (v) {
      return { x: [dataBr(v.pago_em), brl(v.valor), v.fornecedor, v.obra, v.descricao].filter(Boolean).join(" · "), p: { lancamento: v.lancamento, tudo: base.tudo === true } }; }));
    else if (r.ainda_buscando) cpvEscolha("O robô ainda está buscando no Mais Controle.", [{ x: "Ver de novo", p: { pedido: r.pedido }, base: base }]);
    else if (r.mostrado) { achou = true; diz("Pronto. Toque em **Abrir** no cartão acima."); }
    else if (r.outros) cpvEscolha("Ainda não há comprovante nesse pagamento, mas há " + r.outros + " outro(s) arquivo(s), como boleto ou nota.", [{ x: "Mostrar os outros arquivos", p: Object.assign({}, base, { tudo: true }) }]);
    else diz("Ainda não há arquivo nesse pagamento. O financeiro costuma anexar no dia útil seguinte.");
    if (achou) festa(); else estado("parado");
  }
  async function abrirLink() {
    var t = linkGuardado(); if (!t) return; try { sessionStorage.removeItem(K_LINK); } catch (x) {}
    abrir(true); var oi = document.getElementById("tj-oi"); if (oi) oi.remove();
    var r; try { r = await cpv({ op: "link", t: t }); } catch (x) { r = { ok: false, erro: "SEM_INTERNET" }; }
    if (!r.ok || !r.busca) { bolha("erro", cpvMsg(r.erro), { efemero: true }); return; }
    if (r.busca.documento) { bolha("tj", "Documento pedido pelo assistente: **" + r.busca.documento + " · " + (r.busca.obra || "") + "**", { efemero: true }); docDireto({ obra: r.busca.obra, documento: r.busca.documento }); return; }
    var b = r.busca; bolha("tj", "Comprovante pedido pelo assistente: **" + [b.obra, b.fornecedor, b.descricao, b.valor ? brl(b.valor) : "", b.data ? dataBr(b.data) : ""].filter(Boolean).join(" · ") + "**", { efemero: true });
    cpvDireto(b);
  }
  function cpvCartao(d, o) {
    d.className = "tj-b tj-cd"; d.innerHTML = "<b>Arquivos do Mais Controle</b><small style='display:block;margin:2px 0 6px'>Só você vê. A cópia vale 24 horas.</small>";
    if (o.doc) { var qd = document.createElement("div"), od = document.createElement("b"); qd.style.cssText = "margin:0 0 6px;overflow-wrap:anywhere"; od.textContent = /^CLIENTE /.test(o.doc) ? "Cliente: " + o.doc.slice(8) : "Obra: " + o.doc; qd.appendChild(od); d.appendChild(qd); }
    if (o.de) {
      var q = document.createElement("div"), ob = document.createElement("b"), li2 = document.createElement("div"); q.style.cssText = "margin:0 0 6px;overflow-wrap:anywhere";
      ob.textContent = "Obra: " + (o.de.obra || "não informada"); li2.textContent = [o.de.fornecedor, brl(o.de.valor), o.de.pago_em ? "pago em " + dataBr(o.de.pago_em) : "", o.de.descricao].filter(Boolean).join(" · ");
      q.appendChild(ob); q.appendChild(li2); d.appendChild(q);
    }
    (o.arquivos || []).forEach(function (a, i) {
      var li = document.createElement("div"), nm = document.createElement("div"), b = document.createElement("button"), av = document.createElement("div");
      li.style.cssText = "padding:6px 0;border-top:1px solid rgba(128,128,128,.3)"; nm.style.cssText = "overflow-wrap:anywhere;margin-bottom:4px";
      nm.textContent = (a.comprovante ? "Comprovante: " : o.doc !== undefined ? "" : "Outro arquivo: ") + a.nome + (a.data ? ", de " + dataBr(a.data) : "") + " (" + Math.max(1, Math.round((a.bytes || 0) / 1024)) + " KB)";
      b.type = "button"; b.className = "tj-bt p"; b.textContent = "Abrir"; b.setAttribute("aria-label", "Abrir " + a.nome); av.style.color = "#c0392b"; av.setAttribute("role", "status");
      b.addEventListener("click", async function () {
        if (b.disabled) return; b.disabled = true; av.textContent = "";
        var w = window.open("about:blank", "_blank"); if (w) w.opener = null;   /* aberta no clique: depois da espera o navegador barraria */
        var r; try { r = await cpv({ op: "abrir", id: o.id, n: i + 1 }); } catch (x) { r = { ok: false, erro: "SEM_INTERNET" }; }
        b.disabled = false;
        if (r.ok && /^https:\/\//.test(r.url || "")) { if (w) w.location.replace(r.url); else av.textContent = "O navegador barrou a janela. Libere as janelas do portal e toque em Abrir de novo."; }
        else { if (w) w.close(); av.textContent = cpvMsg(r.erro); }
      });
      li.appendChild(nm); li.appendChild(b); li.appendChild(av); d.appendChild(li);
    });
  }

  /* ------------------------------ conversa ------------------------------ */
  /* A IA confere se a conversa que volta é a mesma em que ela pensou: se algo antes de um "pensamento" mudou, ela recusa.
     Então: nunca mexer no que já foi; e quando for preciso cortar o começo (conversa longa), tirar os pensamentos. */
  function semPensar(lista) {
    return lista.map(function (m) { return Array.isArray(m.content) && m.role === "assistant" ? { role: m.role, content: m.content.filter(function (b) { return b.type !== "thinking" && b.type !== "redacted_thinking"; }) } : m; });
  }
  function aparar() {
    var peso = JSON.stringify(API).length; if (API.length <= 40 && peso < 170000) return;   /* 28/12: consultas grandes também enchem a conversa */
    var a = API.slice(API.length > 40 ? -24 : 1); while (a.length > 2 && JSON.stringify(a).length > 120000) a.shift(); while (a.length && (a[0].role !== "user" || typeof a[0].content !== "string")) a.shift();
    API = semPensar(a);
  }
  function salvar() {
    try { sessionStorage.setItem(K_CONV, JSON.stringify({ inicio: INICIO, api: API, vista: VISTA.filter(function (v) { return !v.efemero; }).slice(-60) })); }
    catch (x) { try { sessionStorage.removeItem(K_CONV); } catch (y) {} }
  }
  function carregar() {
    try {
      var c = JSON.parse(sessionStorage.getItem(K_CONV) || "null");
      if (c && Array.isArray(c.api) && Array.isArray(c.vista) && c.inicio && Date.now() - c.inicio < 12 * 3600e3) { API = c.api; VISTA = c.vista; INICIO = c.inicio; }
    } catch (x) {}
  }
  var ERROS = {
    LIMITE_DO_DIA: "Você chegou ao limite de perguntas de hoje. Amanhã eu volto.", LIMITE_GERAL_DO_DIA: "A empresa chegou ao limite de uso de hoje. Amanhã eu volto.",
    IA_OCUPADA: "A IA está ocupada agora. Tente de novo em um minuto.", IA_SEM_CREDITO: "Acabou o crédito da IA deste mês. Avise o Felipe.",
    SEM_CHAVE_IA: "A chave da IA não está configurada no servidor. Avise o Felipe.", CHAVE_IA_INVALIDA: "A chave da IA foi recusada. Avise o Felipe.",
    ACAO_DESLIGADA: "O Tijolinho está desligado para o seu perfil.", NAO_AUTORIZADO: "Seu login venceu. Entre de novo no portal.", MODO_TESTE: "O perfil TESTES não usa o Tijolinho.",
    PEDIDO_RECUSADO: "Esse pedido eu não posso atender.", CONVERSA_GRANDE: "A conversa ficou grande demais. Clique em Nova conversa.", CONVERSA_INVALIDA: "A conversa se perdeu. Clique em Nova conversa."
  };
  async function pedir() {
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 150000); CTLP = ctl;
    try {
      var r = await fetch("/api/acao/tijolinho", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tok() }, body: JSON.stringify(Object.assign({ action: "tijolinho", inicio: INICIO, rel: true }, CONVERSA ? { voz: true } : {}, MCV ? { mc: true } : {}, CPV ? { cp: true, doc: true } : {}, { mensagens: API })), signal: ctl.signal });
      var j = null; try { j = await r.json(); } catch (x) {}
      if (!j) return { ok: false, erro: "HTTP_" + r.status };
      return j;
    } catch (x) { return { ok: false, erro: x.name === "AbortError" ? "DEMOROU" : "SEM_INTERNET" }; } finally { clearTimeout(t); }
  }
  var ROTULO = { buscar_lote: "procurando o lote", ver_lote: "lendo o histórico", orcado_realizado: "vendo o orçado x realizado", buscar_processo: "procurando nos processos", ler_processo: "lendo o manual", mostrar_trecho: "buscando o trecho", situacao_robos: "conferindo os robôs", propor_baixa: "preparando a baixa", abrir_tela: "preparando o atalho",
    listar_atividades: "juntando as atividades", consultar_planilha: "varrendo a planilha inteira", custos_obras: "somando os custos das obras", indicadores_obra: "calculando os indicadores da obra", propor_atividade: "montando a atividade", mais_controle_ao_vivo: "lendo o Mais Controle agora", comprovante_pagamento: "procurando o pagamento", documento_obra: "procurando o documento", pesquisar_portal: "procurando em todas as bases", gerar_relatorio: "montando o relatório em PDF", aprender_palavra: "guardando a palavra certa" };
  /* o que o boneco faz enquanto cada ferramenta roda */
  var GESTO = { propor_baixa: "executando", propor_atividade: "executando", abrir_tela: "executando", mostrar_trecho: "executando", gerar_relatorio: "executando" };
  async function enviar(texto, ditado) {
    texto = String(texto || "").trim(); if (!texto || ocupado) return;
    ocupado = true; PEND = { t: texto, d: ditado || null }; pararFala(); estado("pensando");
    /* conversa longa: guarda só o fim, sempre começando numa fala da pessoa (nunca num resultado de ferramenta solto) */
    if (!API.length || !INICIO || Date.now() - INICIO > 12 * 3600e3) { API = []; INICIO = Date.now(); }   /* conversa nova (ou de ontem): começa do zero */
    aparar();
    var ini = API.length, repetiu = false;
    bolha("eu", texto); API.push({ role: "user", content: inteiro(limpar(texto).slice(0, ditado ? 2600 : 4000)) + (ditado ? limpar(notaDitado(ditado.alt, texto)) + (ditado.antes ? "\n\n(Interrompi a pergunta anterior, que ficou sem resposta: “" + inteiro(limpar(ditado.antes).slice(0, 600)) + "”. Se esta fala corrige ou completa aquela, junte as duas; senão, responda só esta.)" : "") : "") + (CONVERSA ? "\n\n(Estamos em conversa por voz: responda curto, em fala natural, sem listas, tabelas nem símbolos, com valores arredondados. Ofereça detalhar se fizer sentido.)" : "") });
    var falaFinal = "";
    try {
      for (var volta = 0; volta < MAX_VOLTAS; volta++) {
        estado("pensando"); status("pensando…");
        var r = await pedir();
        if (CORTADO !== null) { API.length = ini; falaFinal = ""; break; }
        /* a IA achou que a conversa mudou (instruções novas depois de uma atualização, perfil alterado): repete uma vez sem os pensamentos */
        if (!r.ok && !repetiu && (r.erro === "CONVERSA_MUDOU" || r.erro === "API_INVALID_REQUEST_ERROR")) { repetiu = true; API = semPensar(API); r = await pedir(); }
        if (!r.ok) {
          bolha("erro", ERROS[r.erro] || (r.erro === "DEMOROU" ? "Demorou demais para responder. Tente de novo." : r.erro === "SEM_INTERNET" ? "Sem internet agora." : "Não consegui responder (" + String(r.erro || "erro").slice(0, 60) + ")."));
          API.length = ini;   // desfaz esta pergunta inteira: a conversa guardada nunca fica com ferramenta pela metade
          break;
        }
        API.push({ role: "assistant", content: r.content });
        var textoResp = r.content.filter(function (b) { return b.type === "text"; }).map(function (b) { return b.text; }).join("\n").trim();
        if (textoResp) { bolha("tj", textoResp); falaFinal = textoResp; }
        var usos = r.content.filter(function (b) { return b.type === "tool_use"; });
        if (r.stop_reason !== "tool_use" || !usos.length) { if (r.stop_reason === "max_tokens") bolha("erro", "A resposta ficou longa e foi cortada. Peça para continuar."); break; }
        var res = [], t0g = Date.now();
        /* 28/12: as consultas de uma mesma rodada saem juntas (antes, uma esperava a outra) */
        var u0 = usos.filter(function (u) { return u.name === "gerar_relatorio"; })[0] || usos[usos.length - 1]; estado(GESTO[u0.name] || "procurando"); status((ROTULO[u0.name] || "trabalhando") + (usos.length > 1 && u0.name !== "gerar_relatorio" ? " e mais " + (usos.length - 1) : "") + "…");
        res = await Promise.all(usos.map(async function (u) {
          var o;
          try { o = F[u.name] ? await F[u.name](u.input || {}) : { erro: "ferramenta desconhecida" }; }
          catch (x) { o = { erro: /SEM_PERMISSAO/.test(x.message) ? "SEM_PERMISSAO" : String(x.message || x).slice(0, 200) }; }
          return { type: "tool_result", tool_use_id: u.id, content: saida(o) };
        }));
        var cb = Math.floor(70000 / res.length); res.forEach(function (x) { if (x.content.length > cb) x.content = inteiro(x.content.slice(0, cb)) + " …[cortado]"; });   /* muitas consultas juntas não estouram a conversa */
        var falta = 700 - (Date.now() - t0g); if (falta > 0) await new Promise(function (ok) { setTimeout(ok, falta); });   /* dá tempo de ver o gesto */
        API.push({ role: "user", content: res });
        if (volta === MAX_VOLTAS - 1) bolha("erro", "Parei por aqui para não ficar rodando sem fim. Diga como quer continuar.");
      }
    } finally {
      ocupado = false; PEND = null; CORTADO = null; status(""); salvar(); CV.ultimo = Date.now();
      if (falaFinal && vozLigada()) falar(falaFinal);
      if (!FALA.ativa) estado(CONVERSA ? "ouvindo" : "parado");
    }
  }

  /* ------------------------------ avatar ------------------------------ */
  /* 24/12 (dono: "um avatar real mesmo, pernas, braços, e fazendo animações quando eu pedir algo, tipo
     procurando, executando"): corpo inteiro. Cada momento tem um gesto: parado (pisca e balança), ouvindo (mão no
     ouvido), pensando (mão no queixo e reticências), procurando (lupa, olhos varrendo, andando no lugar),
     executando (martelando), falando (boca e braço gesticulando) e feito (pulo de comemoração). */
  var ESTADO = "parado", FRASE = { parado: "", ouvindo: "Estou ouvindo. Pode falar.", pensando: "Pensando…", procurando: "Procurando…", executando: "Preparando…", falando: "Falando… pode me interromper.", preparando: "Preparando a voz…", feito: "Feito!" };
  function avatar(tam) {
    var pele = "#F3AD92", tij = "#C9603A", esc = "#8E3D22", braco = function (d) { return '<path d="' + d + '" fill="none" stroke="' + tij + '" stroke-width="5.2" stroke-linecap="round"/><path d="' + d + '" fill="none" stroke="' + esc + '" stroke-width="5.2" stroke-linecap="round" opacity=".18"/>'; }, mao = function (x, y) { return '<circle cx="' + x + '" cy="' + y + '" r="3.4" fill="' + pele + '" stroke="' + esc + '" stroke-width="1"/>'; };
    return '<span class="tj-av" data-e="' + ESTADO + '" style="width:' + tam + 'px;height:' + tam + 'px" aria-hidden="true"><svg viewBox="-4 -6 72 86" width="100%" height="100%">' +
      '<ellipse class="tj-so" cx="32" cy="76" rx="17" ry="2.6" fill="rgba(0,0,0,.22)"/><g class="tj-tudo">' +
      /* pernas e botas */
      '<g class="tj-p1"><rect x="21" y="55" width="6.5" height="14" rx="3" fill="' + esc + '"/><rect x="17.5" y="66.5" width="12" height="6.5" rx="3.2" fill="#3b2a22"/></g>' +
      '<g class="tj-p2"><rect x="36.5" y="55" width="6.5" height="14" rx="3" fill="' + esc + '"/><rect x="34.5" y="66.5" width="12" height="6.5" rx="3.2" fill="#3b2a22"/></g>' +
      /* braços de sempre */
      '<g class="tj-be">' + braco("M12 40q-8 3-8.5 11") + mao(3.5, 52) + '</g>' +
      '<g class="tj-bd">' + braco("M52 40q8 3 8.5 11") + mao(60.5, 52) + '</g>' +
      /* braços de cada gesto (só aparecem no momento certo) */
      '<g class="tj-x tj-x-ouve">' + braco("M52 40q10-1 7-9") + mao(58.5, 30) + '</g>' +
      '<g class="tj-x tj-x-lupa">' + braco("M52 40q8-3 9-11") + '<path d="M61 27V20" stroke="#5b4636" stroke-width="2.6" stroke-linecap="round"/><circle cx="61" cy="13" r="7" fill="rgba(143,220,210,.5)" stroke="#1e3f58" stroke-width="2.4"/><path d="M57.5 11q2-3 5-2" fill="none" stroke="#fff" stroke-width="1.4" stroke-linecap="round"/>' + mao(61, 28) + '</g>' +
      '<g class="tj-x tj-x-mart">' + braco("M52 40q8-2 9-9") + '<path d="M61 30V13" stroke="#8a6a45" stroke-width="2.8" stroke-linecap="round"/><rect x="53.5" y="7" width="15" height="7.5" rx="2" fill="#6b7780" stroke="#3d464d" stroke-width="1.2"/>' + mao(61, 30) + '</g>' +
      '<g class="tj-x tj-x-festa">' + braco("M12 38q-9-4-9-14") + mao(3, 23) + braco("M52 38q9-4 9-14") + mao(61, 23) + '</g>' +
      /* corpo: o tijolo */
      '<rect x="10" y="22" width="44" height="35" rx="7" fill="' + tij + '" stroke="' + esc + '" stroke-width="2"/>' +
      '<path d="M12 49h40M24 49v7M40 49v7" stroke="#E7936D" stroke-width="1.5" stroke-linecap="round" opacity=".75"/>' +
      /* capacete */
      '<path d="M14 23c0-10.5 8-17 18-17s18 6.5 18 17z" fill="#F4B92A" stroke="#B9831A" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M32 7.5v10.5" stroke="#B9831A" stroke-width="2" stroke-linecap="round"/>' +
      '<rect x="8.5" y="20.5" width="47" height="5.5" rx="2.75" fill="#F7C748" stroke="#B9831A" stroke-width="2"/>' +
      /* rosto */
      '<g class="tj-olhos"><ellipse cx="24" cy="35.5" rx="4.3" ry="4.9" fill="#fff"/><ellipse cx="40" cy="35.5" rx="4.3" ry="4.9" fill="#fff"/>' +
      '<g class="tj-pu"><circle cx="24.7" cy="36.2" r="2.2" fill="#1e3f58"/><circle cx="40.7" cy="36.2" r="2.2" fill="#1e3f58"/></g></g>' +
      '<circle cx="16.5" cy="42.5" r="2.3" fill="' + pele + '" opacity=".85"/><circle cx="47.5" cy="42.5" r="2.3" fill="' + pele + '" opacity=".85"/>' +
      '<path class="tj-sor" d="M26.5 43.5q5.5 5 11 0" fill="none" stroke="#5a2412" stroke-width="2.2" stroke-linecap="round"/>' +
      '<ellipse class="tj-boca" cx="32" cy="45" rx="4.4" ry="3.3" fill="#5a2412"/>' +
      /* mão no queixo (pensando) fica por cima do rosto */
      '<g class="tj-x tj-x-pensa">' + braco("M12 42q-3 11 9 9") + mao(22.5, 50.5) + '</g></g>' +
      '<g class="tj-x tj-x-pts" fill="#8FDCD2"><circle cx="52" cy="4" r="2.1"/><circle cx="59" cy="0" r="2.6"/><circle cx="66" cy="-3" r="3.1"/></g>' +
      '</svg></span>';
  }
  function legenda(t) { var g = document.getElementById("tj-leg"); if (g) g.textContent = t || FRASE[ESTADO] || ""; }
  var _festa = null;
  function estado(s) {
    if (_festa && s !== "feito") { clearTimeout(_festa); _festa = null; }
    ESTADO = s; var l = document.querySelectorAll(".tj-av");
    for (var i = 0; i < l.length; i++) l[i].setAttribute("data-e", s);
    legenda("");
  }
  /* comemora um instante e volta ao que estava fazendo */
  function festa() { estado("feito"); _festa = setTimeout(function () { _festa = null; estado(FALA.ativa ? "falando" : ocupado ? "pensando" : CONVERSA ? "ouvindo" : "parado"); }, 1800); }

  /* ------------------------------ voz ------------------------------ */
  function vozLigada() { if (CONVERSA) return true; try { return localStorage.getItem(K_VOZ) === "1"; } catch (x) { return false; } }
  /* FALA guarda o que ele está dizendo agora: serve para o rosto (boca mexendo) e para a conversa saber separar a
     voz da pessoa do eco da própria voz dele saindo na caixa de som. */
  var FALA = { ativa: false, palavras: null, fim: 0, n: 0 };
  function pararFala() {
    FALA.n++; var estava = FALA.ativa; FALA.ativa = false;
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (x) {}
    nvParar();
    if (estava && !ocupado) estado(CONVERSA ? "ouvindo" : "parado");
  }
  /* A voz é a do navegador, sem custo. Escolhe a melhor instalada: as "Natural/Online" do Edge, depois a do
     Google, depois as demais. 24/12 (dono: "menos robótica, mais fluida e humana"): velocidade normal (acelerada
     ela soa metálica), trechos maiores para a entonação não quebrar a cada frase, e o texto é arrumado para ser
     FALADO: sem centavos em valor grande, "orçado x realizado" vira "orçado e realizado", siglas por extenso. */
  var VOZ = null;
  function melhorVoz() {
    var l = (window.speechSynthesis.getVoices() || []).filter(function (x) { return /^pt/i.test(x.lang); });
    var nota = function (x) {
      var n = (x.name || "") + " " + (x.voiceURI || ""), p = /pt[-_]BR/i.test(x.lang) ? 100 : 0;
      if (/natural|neural/i.test(n)) p += 50; else if (/online/i.test(n)) p += 35; else if (/google/i.test(n)) p += 30; else if (/luciana|felipe|premium|enhanced|aprimorad/i.test(n)) p += 20;
      if (/francisca|thalita|luciana/i.test(n)) p += 5;
      return p;
    };
    l.sort(function (a, b) { return nota(b) - nota(a); });
    return l[0] || null;
  }
  try { if (window.speechSynthesis) window.speechSynthesis.onvoiceschanged = function () { VOZ = melhorVoz(); }; } catch (x) {}
  var MESES = ["", "janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
  function textoFalado(t) {
    return String(t).replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, " ")
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "").replace(/[*_#`>|]/g, "")
      .replace(/^\s*[-•–]\s+/gm, "").replace(/R\$\s*/g, "R$ ")
      .replace(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/g, function (m, d, s, a) { return MESES[+s] ? (+d === 1 ? "primeiro" : +d) + " de " + MESES[+s] + " de " + a : m; })   /* 28/12: a barra da data virava "ou" */
      .replace(/(^|[^\d\/])(\d{1,2})\/(\d{1,2})(?![\d\/])/g, function (m, x, d, s) { return MESES[+s] && +d >= 1 && +d <= 31 ? x + (+d === 1 ? "primeiro" : +d) + " de " + MESES[+s] : m; })
      .replace(/\b(\d{1,2})h(\d{2})\b/g, function (m, h, n) { return +h + (n === "00" ? " horas" : " e " + +n); })
      .replace(/\bVPL\b/g, "V P L").replace(/\bCS\.?\s*(?=\d)/g, "casa ").replace(/\bREF\.?\s*(?=\d)/g, "referência ").replace(/\bUC\b/g, "U C").replace(/\bPDF\b/g, "P D F")
      .replace(/(R\$ \d{1,3}(?:\.\d{3})+),\d{2}\b/g, "$1")                                   /* 404.154,38 → sem os centavos */
      .replace(/\b[oO]r[çc]ado\s*[x×]\s*[rR]ealizado\b/g, "orçado e realizado").replace(/(\d)\s*[x×]\s*(\d)/g, "$1 por $2")
      .replace(/\bQD\.?\s*(?=\d)/g, "quadra ").replace(/\bLT\.?\s*(?=\d)/g, "lote ").replace(/\bn[ºo°]\s*(?=\d)/gi, "número ")
      .replace(/m²/g, " metros quadrados").replace(/\bp\.\s*ex\./gi, "por exemplo").replace(/\betc\./gi, "etcétera")
      .replace(/\s*[—–]\s*/g, ", ").replace(/\s*\(([^)]{1,60})\)/g, ", $1,").replace(/\s*\/\s*/g, " ou ")
      .replace(/\s*\n+\s*/g, ". ").replace(/\.\s*\./g, ".").replace(/:\s*\./g, ":").replace(/,\s*([.,;:!?])/g, "$1").replace(/\s{2,}/g, " ").trim().slice(0, 3000);
  }
  function palavras(t) { var o = {}; norm(t).split(" ").forEach(function (w) { if (w) o[w] = 1; }); return o; }
  /* ---- 25/12/2026 (dono: "as vozes estão muito ruins, muito robóticas e demoram para sair"): Dora e Alex saíram.
     A voz natural é a neural da Microsoft (Azure), pedida ao NOSSO servidor (a chave fica lá). Ele fala a primeira frase
     assim que ela chega e vai buscando o resto enquanto fala. Sem a chave no servidor, sem cota ou sem rede, usa a voz
     do navegador (no Edge ela também é natural). O texto já sai sem CPF, telefone e e-mail. ---- */
  var K_VNOME = "morais_tj_voznome_v2", K_VNUV = "morais_tj_voznuvem_v1";
  /* as vozes gratuitas da galeria da Microsoft (speech.microsoft.com/portal/voicegallery); a lista tem par no servidor */
  var NUVEM = { macerio: "Macério", thalita: "Thalita", francisca: "Francisca", antonio: "Antônio", brenda: "Brenda", donato: "Donato", elza: "Elza", fabio: "Fábio", giovanna: "Giovanna", humberto: "Humberto", julio: "Júlio", leila: "Leila", leticia: "Letícia (criança)", manuela: "Manuela", nicolau: "Nicolau", valerio: "Valério", yara: "Yara" };
  var NV = { on: false, visto: 0, ctx: null, tocando: null, fila: {}, prox: 0, total: 0, resto: [], ctl: null, id: 0 };
  function vozNome() { var v = ""; try { v = localStorage.getItem(K_VNOME) || ""; } catch (x) {} if (v === "nav") return "nav"; return NV.on ? (NUVEM[v] ? v : "macerio") : "nav"; }
  async function pedirVoz(corpo, ctl) {
    var r = await fetch("/api/acao/tijolinho", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tok() }, body: JSON.stringify({ action: "tijolinho", falar: corpo }), signal: ctl && ctl.signal });
    return r.json();
  }
  /* 25/12/2026 (dono: "uai, cadê a voz?"): só o "ligada" fica guardado. O "desligada" ficava 10 minutos na memória da
     aba e escondia as vozes de quem já estava com o portal aberto; agora pergunta de novo ao abrir o painel e antes de falar. */
  async function verVoz() {
    if (NV.on) return;
    try { var g = JSON.parse(sessionStorage.getItem(K_VNUV) || "null"); if (g && g.on && Date.now() - g.em < 600000) { NV.on = true; listaVoz(); return; } } catch (x) {}
    if (Date.now() - NV.visto < 20000) return; NV.visto = Date.now();
    try { var j = await pedirVoz({ teste: true }); NV.on = !!(j && j.ok && j.ligada); if (NV.on) sessionStorage.setItem(K_VNUV, JSON.stringify({ em: Date.now(), on: true })); } catch (x) {}
    listaVoz(); if (NV.on) vkAviso("");
  }
  function listaVoz() {
    var s = document.getElementById("tj-vsel"); if (!s) return;
    s.innerHTML = (NV.on ? Object.keys(NUVEM).map(function (k) { return '<option value="' + k + '">' + NUVEM[k] + "</option>"; }).join("") : "") + '<option value="nav">Do navegador</option>';
    s.value = vozNome();
    if (!NV.on && !/Edg\//.test(navigator.userAgent)) vkAviso("No Edge a voz do navegador é bem mais natural que no Chrome.");
  }
  function vkAviso(t) { var a = document.getElementById("tj-vav"); if (a) a.textContent = t || ""; }
  function nvCtx() { try { if (!NV.ctx) { var C = window.AudioContext || window.webkitAudioContext; if (C) NV.ctx = new C(); } if (NV.ctx && NV.ctx.state === "suspended") NV.ctx.resume(); } catch (x) {} return NV.ctx; }
  function nvParar() { if (NV.ctl) { try { NV.ctl.abort(); } catch (x) {} NV.ctl = null; } var s = NV.tocando; NV.tocando = null; NV.fila = {}; NV.id = 0; if (s) { try { s.onended = null; s.stop(); } catch (x) {} } }
  /* primeiro pedaço curto (sai rápido); os outros maiores, porque a voz gratuita aceita poucos pedidos por minuto */
  function pedacos(txt) {
    var fr = txt.match(/[^.!?…]+[.!?…]*\s*/g) || [txt], out = [], at = "";
    fr.forEach(function (f) { var lim = out.length ? 850 : 110; if (at && (at + f).length > lim) { out.push(at.trim()); at = ""; } while (f.length > 850) { var c = f.lastIndexOf(" ", 800); if (c < 1) c = 800; out.push(f.slice(0, c)); f = f.slice(c); } at += f; });
    if (at.trim()) out.push(at.trim()); return out;
  }
  function falarNuvem(txt, voz, pronto, pulo) {
    pararFala();
    var ps = pronto || pedacos(txt), meu = ++FALA.n, ctl = new AbortController(); if (!ps.length) return;
    FALA.ativa = true; FALA.palavras = palavras(ps.join(" ")); FALA.dito = norm(ps.join(" ")); FALA.nav = null; NV.id = meu; NV.fila = {}; NV.prox = 0; NV.ctl = ctl; NV.ps = ps; NV.voz = voz; estado("preparando");
    var fim = function () { if (meu !== FALA.n) return; NV.id = 0; FALA.ativa = false; FALA.fim = Date.now(); estado(CONVERSA ? "ouvindo" : "parado"); };
    var buscar = async function (i) {
      if (i >= ps.length || meu !== FALA.n) return;
      try {
        var j = await pedirVoz({ texto: ps[i], voz: voz }, ctl); if (meu !== FALA.n) return;
        if (!j || !j.ok || !j.audio) throw new Error((j && j.erro) || "VOZ_FORA");
        var bin = atob(j.audio), u = new Uint8Array(bin.length); for (var n = 0; n < bin.length; n++) u[n] = bin.charCodeAt(n);
        NV.fila[i] = await NV.ctx.decodeAudioData(u.buffer);
      } catch (x) { if (meu !== FALA.n) return; NV.fila[i] = "erro"; if (/VOZ_SEM_COTA|CHAVE/.test(x.message)) vkAviso(/COTA/.test(x.message) ? "A cota grátis da voz natural acabou por agora. Falando pela voz do navegador." : "A chave da voz natural foi recusada. Falando pela voz do navegador."); }
      tocar();
    };
    var tocar = function () {
      if (meu !== FALA.n || NV.tocando) return;
      if (NV.prox >= ps.length) { fim(); return; }
      var b = NV.fila[NV.prox]; if (!b) return;
      if (b === "erro") { var r = ps.slice(NV.prox).join(" "); falarNav(r); return; }
      delete NV.fila[NV.prox]; NV.prox++; buscar(NV.prox + 1);
      var s = NV.ctx.createBufferSource(); s.buffer = b; s.connect(NV.ctx.destination); NV.tocando = s; estado("falando"); var de = NV.prox === 1 && pulo > 0 && pulo < b.duration ? pulo : 0; NV.ini = NV.ctx.currentTime - de;
      s.onended = function () { if (NV.tocando === s) NV.tocando = null; tocar(); }; s.start(0, de);
    };
    buscar(0); buscar(1);
  }
  /* 25/12/2026 (dono: "não interromper o que o Tijolinho está falando se mudar de aba ou entrar em nova aba"): ao ir
     para outra tela do portal na mesma aba, guarda o que falta (e o segundo em que estava) e a tela nova continua. */
  var K_CONT = "morais_tj_continua_v1", PEND = null;   /* PEND: pergunta ainda sem resposta; a tela nova refaz */
  function guardarFala() {
    try {
      var g = { em: Date.now(), cv: CONVERSA, pend: PEND };
      if (FALA.ativa && NV.id === FALA.n && NV.ps) { var i = NV.tocando ? NV.prox - 1 : NV.prox; g.ps = NV.ps.slice(i); g.voz = NV.voz; g.pulo = NV.tocando ? Math.max(0, NV.ctx.currentTime - NV.ini - 0.3) : 0; }
      else if (FALA.ativa && FALA.nav) g.ps = FALA.nav.partes.slice(FALA.nav.i);
      if ((g.ps && g.ps.length) || g.cv || g.pend) sessionStorage.setItem(K_CONT, JSON.stringify(g)); else sessionStorage.removeItem(K_CONT);
    } catch (x) {}
    pararFala();
  }
  function temContinuacao() { try { var g = JSON.parse(sessionStorage.getItem(K_CONT) || "null"); return g && Date.now() - g.em < 20000 ? g : null; } catch (x) { return null; } }
  async function continuarFala() {
    var g = temContinuacao(); try { sessionStorage.removeItem(K_CONT); } catch (x) {} if (!g) return;
    if (g.cv && document.getElementById("tj-pn").classList.contains("on")) conversa(true);
    if (g.pend) { nvCtx(); enviar(g.pend.t, g.pend.d); return; }
    if (!g.ps || !g.ps.length) return;
    var vai = function () { if (g.voz) falarNuvem("", g.voz, g.ps, g.pulo); else falarNav(g.ps.join(" ")); };
    if (!g.voz || !nvCtx()) { vai(); return; }
    /* o navegador pode exigir um toque na tela nova antes de soltar o som: aí continua no primeiro toque */
    for (var i = 0; i < 6 && NV.ctx.state !== "running"; i++) await new Promise(function (ok) { setTimeout(ok, 100); });
    if (NV.ctx.state === "running") { vai(); return; }
    var foi = false, um = function () { if (foi) return; foi = true; document.removeEventListener("pointerdown", um, true); document.removeEventListener("keydown", um, true); if (Date.now() - g.em < 60000 && !FALA.ativa && !ocupado) { nvCtx(); vai(); } };
    document.addEventListener("pointerdown", um, true); document.addEventListener("keydown", um, true);
  }
  window.addEventListener("pagehide", guardarFala);
  async function falar(t) {
    var txt = textoFalado(t); if (!txt) return;
    if (!NV.on) { var nn = FALA.n; FALA.ativa = true; await verVoz(); if (nn !== FALA.n) return; FALA.ativa = false; }
    var v = vozNome();
    if (v !== "nav" && nvCtx() && NV.ctx.decodeAudioData) { falarNuvem(txt, v); return; }
    falarNav(t);
  }
  function falarNav(t) {
    if (!window.speechSynthesis) return;
    pararFala();
    var v = VOZ || (VOZ = melhorVoz()), txt = textoFalado(t), partes = [], at = "";
    if (!txt) return;
    var nome = v ? (v.name || "") + " " + (v.voiceURI || "") : "", natural = /natural|neural|online/i.test(nome);
    /* as vozes remotas do Chrome cortam um trecho longo no meio; as do Edge e as instaladas aguentam mais */
    var lim = natural ? 280 : (v && v.localService) ? 360 : 170;
    (txt.match(/[^.!?;]+[.!?;]*\s*/g) || [txt]).forEach(function (f) {
      if ((at + f).length > lim && at) { partes.push(at); at = ""; }
      at += f;
    });
    if (at.trim()) partes.push(at);
    var meu = ++FALA.n; FALA.ativa = true; FALA.palavras = palavras(txt); FALA.dito = norm(txt); FALA.nav = { partes: partes, i: 0 }; estado("falando");
    var acabou = function () { if (meu !== FALA.n) return; FALA.ativa = false; FALA.fim = Date.now(); estado(CONVERSA ? "ouvindo" : "parado"); };
    partes.forEach(function (p, i) {
      var u = new SpeechSynthesisUtterance(p.trim()); u.lang = (v && v.lang) || "pt-BR"; u.rate = natural ? 1.03 : 1; u.pitch = 1; u.volume = 1;
      if (v) u.voice = v;
      u.onstart = function () { if (meu === FALA.n && FALA.nav) FALA.nav.i = i; };
      if (i === partes.length - 1) { u.onend = acabou; u.onerror = acabou; }
      window.speechSynthesis.speak(u);
    });
  }
  /* 25/12/2026 (dono: "ele está entendendo algumas palavras erradas quando falo"):
     1. o navegador devolve várias versões do que ouviu: fica a que tem mais palavra do portal;
     2. siglas e quadra/lote são arrumadas; 3. trecho repetido (o Android manda a frase crescendo) não entra duas vezes;
     4. a IA fica sabendo que foi ditado e recebe as outras versões, para entender pelo som e pelo assunto. */
  var TERMOS = {}; ("QUADRA LOTE LOTES CASA CASAS OBRA OBRAS TIJOLINHO EQUATORIAL SANEAGO SANESC LIGACAO LIGACOES AGUA ENERGIA ESGOTO ORCADO REALIZADO ORCAMENTO ESTOURADA ESTOURADO ESTOUROU ETAPA SUBETAPA INSUMO COMPOSICAO INFRAESTRUTURA SUPRAESTRUTURA ALVENARIA LAJE CIMENTO CONCRETO REBOCO HABITE ALVARA ESCRITURA ITBI CARTORIO CAIXA FGTS SIMULACAO SIMULACOES PROPOSTA PROPOSTAS VENDA VENDAS LEAD LEADS CORRETOR CORRETORES CAMPANHA CONDOMINIO IPES RESERVA FERROVIARIOS BURITIS IPANEMA APOLO LYKEIOS GOIANIA SENADOR CANEDO ATIVIDADE ATIVIDADES ATRASO ATRASADA ATRASADAS RESPONSAVEL PRAZO ROBO ROBOS BOLETO BOLETOS PAGAMENTO PAGAMENTOS MARGEM LUCRO TIR VPL TERRENO TB RPB RR SV QD LT MURAL PROCESSO PROCESSOS VISTORIA GARANTIA PROJETO PROJETOS").split(" ").forEach(function (w) { TERMOS[w] = 1; });
  /* ---- 28/12/2026 (dono: "às vezes ele não escuta bem algumas palavras"): os nomes DA MORAIS ----
     A lista (obras, setores, cidades, pessoas, siglas) vai junto com o som para o reconhecimento da Microsoft e também
     corrige o texto: palavra que SOA igual a um nome da lista vira o nome; só parecida vai como dica para a IA decidir. */
  var K_APR = "morais_tj_palavras_v1", K_NOMES = "morais_tj_nomes_v1", NOMES = { l: [], s: {}, w: {} }, OUV = { ok: false, em: 0 };
  function aprendidas() { try { var l = JSON.parse(localStorage.getItem(K_APR) || "[]"); return Array.isArray(l) ? l.filter(function (x) { return Array.isArray(x) && x[0] && x[1]; }) : []; } catch (x) { return []; } }
  var NOMES_FIXOS = "Tijolinho|Morais Engenharia|Equatorial|Saneago|Sanesc|Mais Controle|habite-se|alvará|ITBI|ISSQN|FGTS|Caixa Econômica|quadra|lote|casa|obra|setor|condomínio|Reserva dos Ipês|insumo|subetapa|composição|etapa|orçado|realizado|orçado e realizado|supraestrutura|infraestrutura|fundação|radier|alvenaria|reboco|contrapiso|laje|cobertura|esquadrias|louças e metais|cimento|argamassa|vergalhão|concreto usinado|impermeabilização|vistoria|pós-obra|compatibilização|estrutural|hidrossanitário|leads|campanha|corretor|imobiliária|simulação|proposta|entrada|subsídio|financiamento|margem|lucro líquido|TIR|VPL|exposição de caixa|contas a pagar|contas a receber|água|energia|ligação|em atraso|vencida|relatório em PDF|gera um relatório|Goiânia|Senador Canedo|Aparecida de Goiânia|Trindade|TB|RB|RPB|RR|SV|quadra e lote|matrícula|unidade consumidora|concessionária|boleto|comprovante|robô|atividade|dar baixa".split("|");
  function usarNomes(l) {
    NOMES = { l: l, s: {}, w: {} }; l.forEach(function (n) { var k = som(n); if (k.length >= 5) NOMES.s[k] = NOMES.s[k] && norm(NOMES.s[k]) !== norm(n) ? "?" : n; norm(n).split(" ").forEach(function (w) { NOMES.w[w] = 1; }); });
    if (window.tjOuvido) window.tjOuvido.nomes(aprendidas().map(function (x) { return x[1]; }).concat(l));
  }
  async function lerNomes() {
    if (NOMES.l.length > NOMES_FIXOS.length) return; try { var g = JSON.parse(sessionStorage.getItem(K_NOMES) || "null"); if (g && Date.now() - g.em < 3600000 && g.l.length) { usarNomes(g.l); return; } } catch (x) {}
    var l = NOMES_FIXOS.slice(), v = {}, por = function (n) { n = String(n || "").replace(/\s+/g, " ").trim(); var k = norm(n); if (k.length > 2 && !/^[\d ]+$/.test(k) && n.length <= 60 && !v[k]) { v[k] = 1; l.push(n); } }; l.forEach(function (n) { v[norm(n)] = 1; }); usarNomes(l);
    try { ((await lerAtv("atvMinhas")).pessoas || []).forEach(function (u) { var n = typeof u === "string" ? u : (u && (u.nome || u.name)) || ""; if (!/@/.test(n)) { por(n); por(n.split(" ")[0]); } }); } catch (x) {}
    try { if (await pode(["OBRAS"])) ((await lerObrasArq()).obras || []).forEach(function (o) { por(o.setor); por(o.cidade); por(String(o.titulo || "").replace(/\b(QD|QUADRA|LT|LOTE|CS|CASA|REF)\b.*$/i, "").replace(/[\s,.-]+$/, "")); }); } catch (x) {}
    usarNomes(l.slice(0, 700)); try { sessionStorage.setItem(K_NOMES, JSON.stringify({ em: Date.now(), l: l.slice(0, 700) })); } catch (x) {}
  }
  /* troca só o que soa IGUAL a um nome da lista, em até 3 palavras seguidas ("sane ago" → "Saneago") */
  function porNomes(t) {
    aprendidas().forEach(function (x) { var p = x[0].trim().split(/\s+/).map(function (w) { return w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); }).join("[\\s-]+"); try { t = t.replace(new RegExp("(^|[^\\p{L}\\d])" + p + "(?![\\p{L}\\d])", "giu"), function (m, a) { return a + x[1]; }); } catch (y) {} });
    var ps = t.split(/\s+/), out = [];
    for (var i = 0; i < ps.length;) {
      var foi = 0; for (var n = Math.min(3, ps.length - i); n > 0 && !foi; n--) {
        var pc = ps.slice(i, i + n), j = pc.join(" "), nj = norm(j); if (pc.slice(0, -1).some(function (x) { return /[.,;:!?]$/.test(x); }) || /\d/.test(j) || nj.length < 5 || (n > 1 && nj.split(" ").every(function (w) { return NOMES.w[w]; })) || (n === 1 && NOMES.w[nj])) continue;
        var k = NOMES.s[som(j)]; if (k && k !== "?" && norm(k) !== nj && Math.abs(norm(k).length - nj.length) < 4) { out.push(k + (/[.,;:!?]+$/.exec(j) || [""])[0]); foi = n; }
      }
      if (foi) i += foi; else out.push(ps[i++]);
    }
    return out.join(" ");
  }
  var COMUNS = {}; "QUANTO QUANTOS QUANTAS QUAIS QUANDO ONDE COMO PARA PORQUE AGORA HOJE ONTEM AMANHA SEMANA ESTAVA ESTAO ESTAMOS TODAS TODOS TUDO ALGUMA ALGUM MINHA MINHAS MEUS NOSSO NOSSA GERAR GERAL FAZER QUERO PRECISO PODE MOSTRA MOSTRAR ENTRE SOBRE DEPOIS ANTES AINDA MESMO OUTRA OUTRO FALTA FALTAM PRIMEIRO ULTIMO ULTIMA CONTA CONTAS VALOR TOTAL".split(" ").forEach(function (w) { COMUNS[w] = 1; });
  function dicasDeNome(t) {
    var o = [], v = {}; norm(t).split(" ").forEach(function (w) { if (w.length < 5 || /\d/.test(w) || NOMES.w[w] || NOMES.w[w.replace(/S$/, "")] || NOMES.w[w + "S"] || COMUNS[w] || v[w] || o.length > 5) return; v[w] = 1; var p = maisParecidos(w, NOMES.l, 2); if (p.length) o.push("“" + w.toLowerCase() + "” parece " + p.join(" ou ")); }); return o;
  }
  /* deixa o ouvido bom preparado (baixa a biblioteca e pega o passe) assim que o painel abre */
  async function prepararOuvido() {
    lerNomes(); if (OUV.ok || OUV.indo || Date.now() - OUV.em < 60000 || !navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) return; OUV.indo = true; OUV.em = Date.now();
    try { await carregarJs("tijolinho-ouvido.js?v=2", function () { return !!window.tjOuvido; }); if (NOMES.l.length) usarNomes(NOMES.l); OUV.ok = await window.tjOuvido.pronto(function () { return pedirServidor({ ouvir: true }); }); } catch (x) { OUV.ok = false; }
    OUV.indo = false; if (OUV.ok && CONVERSA && CV.trilha) cvOuvido();
  }
  async function pedirServidor(c) { var r = await fetch("/api/acao/tijolinho", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tok() }, body: JSON.stringify(Object.assign({ action: "tijolinho" }, c)) }); return r.json(); }
  /* quem termina em "da", "para", "quadra" ainda vai continuar: espera mais antes de mandar */
  var CONTINUA = {}; "E DE DO DA DOS DAS PARA PRA COM NO NA NOS NAS O A OS AS UM UMA QUE OU POR EM AO QUADRA LOTE OBRA SETOR ATE ENTRE SOBRE MAIS TIPO".split(" ").forEach(function (w) { CONTINUA[w] = 1; });
  function incompleta(t) { var w = norm(t).split(" "); return !!CONTINUA[w[w.length - 1]]; }
  function arrumarFala(t) {
    return porNomes(arrumarSiglas(t));
  }
  function arrumarSiglas(t) {
    return String(t || "").replace(/(^|\s)(?:t[eê]\s?b[eê]|t\s?b|tb[eê])\s?(?=\d)/gi, "$1TB ").replace(/(^|\s)(?:erre\s?p[eê]\s?b[eê]|r\s?p\s?b)\s?(?=\d)/gi, "$1RPB ").replace(/(^|\s)(?:esse\s?v[eê]|s\s?v)\s?(?=\d)/gi, "$1SV ")
      .replace(/(^|\s)(?:cuadra|quadro|quadras)\s(?=\d)/gi, "$1quadra ").replace(/(quadra\s\d+\w?,?\s(?:e\s)?)(?:note|bote|lotes|pote|lott|nota|dote)\s(?=\d)/gi, "$1lote ")
      .replace(/(^|\s)(?:habite|abite|hábito)[\s-]?se(?=\s|$|[?.,])/gi, "$1habite-se").replace(/(^|\s)(?:sane\s?ago|sanea\s?go)(?=\s|$|[?.,])/gi, "$1Saneago").replace(/\s{2,}/g, " ").trim();
  }
  /* devolve o melhor texto de um resultado e guarda os outros (para a IA) */
  function melhorOuvido(r) {
    var v = []; for (var i = 0; i < r.length; i++) { var x = arrumarFala(r[i].transcript); if (x && v.indexOf(x) < 0) v.push(x); }
    if (!v.length) return { t: "", alt: [] };
    var nota = function (x, i) { var s = -0.7 * i, vistos = {}; norm(x).split(" ").forEach(function (w) { if (TERMOS[w] && !vistos[w]) { vistos[w] = 1; s++; } }); return s; }, m = 0;
    for (var k = 1; k < v.length; k++) if (nota(v[k], k) > nota(v[m], m)) m = k;
    return { t: v[m], alt: v.filter(function (x, i) { return i !== m; }).slice(0, 3) };
  }
  function juntarFala(a, b) {
    if (!a) return b; var x = norm(a), y = norm(b); if (!y) return a;
    if (y === x || y.indexOf(x + " ") === 0) return b;                      /* a mesma frase, mais comprida */
    if (x.slice(-y.length - 1) === " " + y) return a;                       /* repetiu só o fim */
    return a + " " + b;
  }
  /* 25/12/2026 (dono: "ele está se escutando e parando"): ele disse "quer que eu ABRA algum deles", o microfone ouviu
     "eu ABRO algum deles" e contou como fala da pessoa. Agora palavra PARECIDA com o que ele está dizendo também é eco. */
  var NUMERAL = {}; "ZERO UM UMA DOIS DUAS TRES QUATRO CINCO SEIS SETE OITO NOVE DEZ ONZE DOZE TREZE QUATORZE CATORZE QUINZE DEZESSEIS DEZESSETE DEZOITO DEZENOVE VINTE TRINTA QUARENTA CINQUENTA SESSENTA SETENTA OITENTA NOVENTA CEM CENTO DUZENTOS TREZENTOS QUATROCENTOS QUINHENTOS SEISCENTOS SETECENTOS OITOCENTOS NOVECENTOS MIL MILHAO MILHOES REAIS REAL CENTAVOS VIRGULA PONTO PORCENTO".split(" ").forEach(function (w) { NUMERAL[w] = 1; });
  function ehNumero(w) { return /\d/.test(w) || NUMERAL[w] === 1; }
  function parecida(a, b) {
    if (a === b) return true; if (ehNumero(a) && ehNumero(b)) return true;
    var m = Math.min(a.length, b.length), lim = m < 4 ? 0 : m < 6 ? 1 : 2; if (!lim || Math.abs(a.length - b.length) > lim) return false;
    var p = []; for (var j = 0; j <= b.length; j++) p[j] = j;
    for (var i = 1; i <= a.length; i++) { var d = p[0]; p[0] = i; for (j = 1; j <= b.length; j++) { var x = p[j]; p[j] = Math.min(p[j] + 1, p[j - 1] + 1, d + (a[i - 1] === b[j - 1] ? 0 : 1)); d = x; } }
    return p[b.length] <= lim;
  }
  function lista(t) { return norm(t).split(" ").filter(Boolean); }
  /* quantas palavras do começo de w seguem, em ordem, o que ele disse (tolera palavra trocada ou engolida no meio) */
  function trechoEco(w, dito) {
    var melhor = 0;
    for (var s = 0; s < dito.length; s++) {
      if (!parecida(w[0], dito[s]) && !(w[1] && dito[s + 1] && parecida(w[1], dito[s + 1]))) continue;
      var j = s, certo = 0, fim = 0;
      for (var i = 0; i < w.length; i++) {
        var a = -1; for (var k = j; k < Math.min(dito.length, j + 4); k++) if (parecida(w[i], dito[k])) { a = k; break; }
        if (a >= 0) { certo++; j = a + 1; if (certo >= (i + 1) * 0.6) fim = i + 1; } else { j++; if (i + 1 - fim > 3) break; }
      }
      if (fim > melhor) melhor = fim;
    }
    return melhor;
  }
  /* quem interrompe vem com um pedaço do eco na frente ("...ligações em atraso quero só água"): tira o que é eco */
  function semEco(t, dito) {
    if (!dito) return t; var w = String(t).split(/\s+/).filter(function (x) { return norm(x); }), c = trechoEco(w.map(norm), dito.split(" "));
    return c >= 2 || c === w.length ? w.slice(c).join(" ") : t;
  }
  function notaDitado(alt, dito) {
    alt = (alt || []).filter(Boolean).slice(0, 6);
    return "\n\n(Mensagem ditada por voz: o reconhecimento pode ter trocado palavras por outras de som parecido. Entenda pelo som e pelo assunto do portal: quadra, lote, casa, siglas de setor como TB, RPB, RR e SV, etapas de obra, insumos, vendas, leads, água e energia. Se der para entender, responda direto, sem comentar a troca. Se ficar dúvida sobre qual lote, pessoa ou valor, confirme antes." + (alt.length ? " Outras versões do que foi ouvido: " + alt.map(function (x) { return "“" + x.slice(0, 200) + "”"; }).join("; ") + "." : "") + (function (d) { return d.length ? " Nomes do portal parecidos com o que foi ouvido: " + d.join("; ") + "." : ""; })(dicasDeNome(dito || "")) + ")";
  }
  function ouvir() {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition, bt = document.getElementById("tj-mic");
    if (CONVERSA) { conversa(false); return; }
    if (falando && falando.bom) { falando.fim = true; return; }
    if (!falando && !ocupado && OUV.ok) { ouvirBom(); return; }
    prepararOuvido();
    if (!R) { bolha("erro", "Este navegador não entende voz. Use o Chrome ou o Edge, ou digite."); return; }
    if (falando) { try { falando.stop(); } catch (x) {} return; }
    var r = new R(); r.lang = "pt-BR"; r.interimResults = true; r.maxAlternatives = 5; r.continuous = !/Android/i.test(navigator.userAgent); falando = r;   /* no computador espera uma pausa de verdade; antes cortava no primeiro respiro */
    var cx = document.getElementById("tj-tx"), alts = [], pausa = null;
    bt.classList.add("on"); pararFala(); estado("ouvindo");
    r.onresult = function (ev) {
      var t = ""; alts = [];
      for (var i = 0; i < ev.results.length; i++) { var o = melhorOuvido(ev.results[i]); t = juntarFala(t, o.t); if (ev.results[i].isFinal) alts = alts.concat(o.alt); }
      cx.value = t; clearTimeout(pausa); pausa = setTimeout(function () { try { r.stop(); } catch (x) {} }, 1800);
    };
    r.onerror = function (ev) { if (ev.error === "not-allowed" || ev.error === "service-not-allowed") bolha("erro", "O navegador bloqueou o microfone. Libere o microfone para o portal no cadeado ao lado do endereço."); };
    r.onend = function () { falando = null; bt.classList.remove("on"); if (!ocupado && !CONVERSA) estado("parado"); clearTimeout(pausa); var t = cx.value.trim(); if (t) { cx.value = ""; enviar(t, { alt: alts }); } };
    try { r.start(); } catch (x) { falando = null; bt.classList.remove("on"); estado("parado"); }
  }

  /* 28/12/2026: um clique, fala, e ele percebe sozinho que a pessoa acabou. No computador o navegador vai mostrando o que
     ouve; o texto que vale é o da Microsoft. No celular (e no iPhone) só o da Microsoft, porque dois usos do microfone brigam. */
  async function ouvirBom() {
    var ctl = falando = { bom: true, fim: false }, bt = document.getElementById("tj-mic"), cx = document.getElementById("tj-tx"), fala0 = cx.placeholder, T = window.tjOuvido, fluxo = null, rec = null, nav = "", alts = [];
    bt.classList.add("on"); pararFala(); estado("ouvindo"); cx.placeholder = "Ouvindo… pode falar";
    var fechar = function () { if (rec) { rec.onresult = rec.onerror = rec.onend = null; try { rec.abort(); } catch (x) {} } T.soltar(); if (fluxo) fluxo.getTracks().forEach(function (x) { x.stop(); }); bt.classList.remove("on"); };
    var acabar = function () { fechar(); cx.placeholder = fala0; if (falando === ctl) falando = null; if (!ocupado && !CONVERSA) estado("parado"); };
    try { fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true, channelCount: 1 } }); }
    catch (x) { acabar(); bolha("erro", x.name === "NotAllowedError" ? "O navegador bloqueou o microfone. Libere o microfone para o portal no cadeado ao lado do endereço." : "Não consegui abrir o microfone. Veja se ele está ligado e se outro programa não está usando.", { efemero: true }); return; }
    try { await T.ligar(fluxo); } catch (x) { acabar(); OUV.ok = false; OUV.em = Date.now(); ouvir(); return; }
    var R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (R && !CV.semTrilha && !/Android|iPhone|iPad|Mobile/i.test(navigator.userAgent)) {
      try {
        rec = new R(); rec.lang = "pt-BR"; rec.interimResults = true; rec.continuous = true; rec.maxAlternatives = 3;
        rec.onresult = function (ev) { var t = ""; alts = []; for (var i = 0; i < ev.results.length; i++) { var o = melhorOuvido(ev.results[i]); t = juntarFala(t, o.t); if (ev.results[i].isFinal) alts = alts.concat(o.alt); } nav = t; cx.value = t; };
        rec.start(fluxo.getAudioTracks()[0]);
      } catch (x) { rec = null; }
    }
    await new Promise(function (ok) { var q = setInterval(function () { var s = T.estado(); if (!s || ctl.fim || s.aberto > 58 || (s.ini ? s.calado > (incompleta(nav) ? 2.4 : 1.4) : s.aberto > 9 && !nav)) { clearInterval(q); ok(); } }, 100); });
    var est = T.estado(), pcm = est && est.ini ? T.trecho(est.ini) : null; if (!pcm && nav) pcm = T.trecho(1); fechar();
    if (!pcm && !nav) { acabar(); if (!ctl.fim) bolha("erro", "Não ouvi nada. Toque no microfone e fale mais perto dele.", { efemero: true }); return; }
    estado("pensando"); cx.placeholder = "Entendendo…"; var o = await T.transcrever(pcm, 6000), t = o && o.t ? arrumarFala(o.t) : nav; if (o && o.t) alts = (nav && norm(nav) !== norm(t) ? [nav] : []).concat(o.alt);
    acabar(); cx.value = ""; if (!t.trim()) { bolha("erro", "Não entendi. Toque no microfone e fale de novo, mais perto dele.", { efemero: true }); return; }
    var oi = document.getElementById("tj-oi"); if (oi) oi.remove(); enviar(t, { alt: alts });
  }

  /* ------------------------------ conversa por voz ------------------------------ */
  /* 24/12/2026 (dono: "se eu ligar o modo de conversa quero que seja dinâmico, podendo interromper ele e sem
     precisar ficar clicando para falar"). Com a conversa ligada o microfone fica aberto: a pessoa fala, ele
     espera uma pausa curta, responde em voz alta e volta a ouvir sozinho. Falou por cima → ele se cala e ouve.
     COMO ELE SABE QUE É A PESSOA E NÃO O ECO: o microfone também escuta a caixa de som. Tudo o que for ouvido
     enquanto ele fala é comparado com o texto que ele está dizendo; só palavra que NÃO está nesse texto conta
     como interrupção (ou "pare", "espera", "chega", "Tijolinho"). Com fone de ouvido não há eco e fica perfeito.
     O microfone fecha sozinho: ao encerrar, ao fechar o painel, enquanto a aba está escondida ou após 3 minutos de silêncio. */
  var CONVERSA = false, REC = null, CV = { buf: "", alt: [], eco: {}, visto: {}, t: null, ultimo: 0, vigia: null, erro: 0, mudo: 0 };
  var PARE = { PARA: 1, PARE: 1, PERA: 1, ESPERA: 1, ESPERE: 1, CHEGA: 1, SILENCIO: 1, TIJOLINHO: 1, CALMA: 1 };
  /* só para cortar a fala dele: "não" e "olha" sozinhas também podem ser resposta, então não entram em PARE */
  var CORTA = { NAO: 1, OLHA: 1, ESCUTA: 1, ESCUTE: 1, EI: 1, OPA: 1, PAROU: 1, QUIETO: 1, OUTRA: 1, DEIXA: 1, PERAI: 1, AGUARDA: 1 };
  var RESPOSTA = { SIM: 1, NAO: 1, PODE: 1, ISSO: 1, QUERO: 1, CLARO: 1, OK: 1, BELEZA: 1, BORA: 1, VAI: 1, TUDO: 1, OBRIGADO: 1, OBRIGADA: 1 };
  var CORTADO = null, CTLP = null;   /* CORTADO: a pessoa falou enquanto ele ainda pensava; larga a pergunta antiga */
  var TCHAU = { "ENCERRAR CONVERSA": 1, "ENCERRA CONVERSA": 1, "ENCERRAR A CONVERSA": 1, "FIM DA CONVERSA": 1, "TCHAU TIJOLINHO": 1, "PODE ENCERRAR": 1 };
  function soComando(t) { var w = norm(t).split(" ").filter(Boolean); return !w.length || w.every(function (x) { return PARE[x] || (x.length < 3 && !ehNumero(x)); }); }   /* "o 06" é resposta, não comando */
  /* a pessoa falou por cima? Conta só palavra de verdade que não se parece com nada do que ele está dizendo */
  function interrompe(t, final) {
    var w = lista(t), d = lista(FALA.dito);
    var nova = function (x) { return !d.some(function (y) { return parecida(x, y); }); };
    if (w.some(function (x) { return PARE[x] && nova(x); })) return true;
    if (w.length && w.length <= 3 && CORTA[w[0]] && nova(w[0])) return true;
    var fora = w.filter(function (x) { return x.length >= 3 && !ehNumero(x) && nova(x); }).length;
    return final ? fora >= 2 && fora >= w.length * 0.5 : fora >= 3 && fora >= w.length * 0.5;
  }
  /* todas as versões do que foi ouvido têm de ser fala da pessoa; se uma delas é o que ele disse, é eco */
  function falouPorCima(r, t) {
    if (!interrompe(semEco(t, FALA.dito), r.isFinal)) return false;
    if (lista(t).some(function (x) { return PARE[x]; })) return true;
    for (var i = 0; i < Math.min(3, r.length); i++) if (!interrompe(semEco(arrumarFala(r[i].transcript), FALA.dito), r.isFinal)) return false;
    return true;
  }
  function cvMandar() {
    if (ocupado && CORTADO !== null) { clearTimeout(CV.t); CV.t = setTimeout(cvMandar, 150); return; }   /* espera largar a pergunta antiga */
    if (!CV.buf.trim()) CV.ini = 0;
    /* 28/12: antes de mandar, o mesmo trecho passa pelo ouvido da Microsoft. Falou mais enquanto isso → descarta e refaz com tudo */
    if (OUV.ok && CV.ini && !CV.pronto && CONVERSA && !ocupado && window.tjOuvido.estado()) {
      var sq = CV.seq, eco = CV.ecoDe || ""; legenda("“" + CV.buf.trim() + "”");
      window.tjOuvido.transcrever(window.tjOuvido.trecho(CV.ini), 3000).then(function (o) { if (sq !== CV.seq || !CONVERSA) return; var x = o && o.t ? arrumarFala(eco ? semEco(o.t, eco) : o.t) : ""; CV.pronto = { t: x, alt: o ? o.alt : [] }; cvMandar(); }); return;
    }
    var bom = CV.pronto; CV.pronto = null; CV.ini = 0; CV.ecoDe = "";
    var t = CV.buf.trim(), alt = CV.alt; CV.buf = ""; CV.alt = [];
    if (bom && bom.t && t && !soComando(bom.t)) { alt = (norm(t) !== norm(bom.t) ? [t] : []).concat(bom.alt); t = bom.t; }
    t = t.replace(/^(?:(?:para|pare|pera|espera|espere|chega|calma|tijolinho)[\s,.!]+)+/i, "").trim();   /* "espera, quero saber…" → "quero saber…" */
    if (!t || !CONVERSA || ocupado) return;
    if (TCHAU[norm(t)]) { conversa(false); return; }
    var oi = document.getElementById("tj-oi"); if (oi) oi.remove();
    var antes = CV.antes; CV.antes = ""; enviar(t, { alt: alt, antes: antes });
  }
  function cvResultado(ev) {
    for (var i = ev.resultIndex; i < ev.results.length; i++) {
      var r = ev.results[i], o = melhorOuvido(r), t = o.t; if (!t) continue;
      if (ocupado) {                                                        /* pensando: se a pessoa fala de novo, larga a pergunta e ouve */
        if (!r.isFinal || norm(t).split(" ").filter(function (x) { return x.length >= 3; }).length < (soComando(t) ? 1 : 2)) continue;
        CORTADO = PEND && PEND.t; CV.antes = soComando(t) ? "" : CORTADO; if (CTLP) CTLP.abort();
        if (soComando(t)) continue;
      }
      if (FALA.ativa) {
        CV.eco[i] = FALA.dito || " ";                                       /* este trecho começou com ele falando */
        if (!falouPorCima(r, t)) continue;                                  /* é o eco da voz dele */
        pararFala(); FALA.fim = Date.now();                                 /* a pessoa falou por cima: cala e ouve */
      } else if (!CV.eco[i] && !CV.visto[i] && Date.now() - FALA.fim < 1500) {
        /* o fim da fala dele chega atrasado, num trecho novo: só é eco se for igual ao FIM do que ele disse */
        var w = lista(t), rabo = lista(FALA.dito).slice(-12);
        if (w.length && rabo.length && trechoEco(w, rabo) === w.length && !(w.length <= 3 && RESPOSTA[w[0]])) { CV.eco[i] = FALA.dito; continue; }
      }
      CV.visto[i] = 1;
      if (CV.eco[i]) {
        t = semEco(t, CV.eco[i]); var sobra = lista(t); if (!sobra.length) continue;
        var ref = lista(CV.eco[i]), novas = sobra.filter(function (x) { return x.length >= 3 && !ehNumero(x) && !ref.some(function (y) { return parecida(x, y); }); }).length;
        if (!soComando(t) && !RESPOSTA[sobra[0]] && novas < 2) continue;    /* sobrou só um caco do eco */
      }
      CV.ultimo = Date.now(); legenda(soComando(t) ? "" : "“" + (CV.buf ? CV.buf + " " : "") + t + "”");
      CV.seq = (CV.seq || 0) + 1; CV.pronto = null; if (!CV.ini && OUV.ok) { var se = window.tjOuvido.estado(); if (se) CV.ini = Math.max(1, se.pos - 35200); } if (CV.eco[i]) CV.ecoDe = CV.eco[i];   /* 2,2 s antes: o começo da fala */
      clearTimeout(CV.t);
      if (r.isFinal) { if (!soComando(t)) { CV.buf = juntarFala(CV.buf, t); CV.alt = CV.alt.concat(o.alt); } CV.t = setTimeout(cvMandar, incompleta(CV.buf) ? 2300 : OUV.ok && CV.ini ? 950 : 1300); }
      else if (CV.buf) CV.t = setTimeout(cvMandar, 5000);   /* a versão final pode não chegar */
    }
  }
  /* no computador, o microfone é aberto com o CANCELAMENTO DE ECO do navegador (ele desconta o que sai da caixa de som)
     e essa trilha limpa vai para o reconhecimento. Navegador que não aceita a trilha usa o microfone comum. No celular
     não: dois usos do microfone ao mesmo tempo brigam. */
  function cvTrilha() {
    var m = navigator.mediaDevices; if (CV.trilha !== undefined) return true;
    if (CV.semTrilha || /Android|iPhone|iPad|Mobile/i.test(navigator.userAgent) || !m || !m.getUserMedia) return true;
    if (CV.pedindo) return false; CV.pedindo = true;
    m.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }).then(function (s) {
      CV.pedindo = false; var x = s.getAudioTracks()[0];
      if (!CONVERSA || document.hidden) { x.stop(); return; }
      CV.trilha = x; cvOuvido(); x.onended = function () { if (CV.trilha === x) CV.trilha = undefined; }; cvLigarRec();
    }, function () { CV.pedindo = false; CV.semTrilha = true; cvLigarRec(); });
    return false;
  }
  function cvOuvido() { if (OUV.ok && CV.trilha) window.tjOuvido.ligar(new MediaStream([CV.trilha])).catch(function () {}); }
  function cvSoltar() { if (window.tjOuvido && !(falando && falando.bom)) window.tjOuvido.soltar(); CV.ini = 0; CV.pronto = null; var x = CV.trilha; CV.trilha = undefined; if (x) { try { x.stop(); } catch (y) {} } }
  function cvLigarRec() {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R || !CONVERSA || REC || document.hidden || !cvTrilha()) return;
    var r = new R(), trilha = CV.trilha; CV.eco = {}; CV.visto = {}; r.lang = "pt-BR"; r.interimResults = true; r.continuous = true; r.maxAlternatives = 5; REC = r;
    r.onresult = function (ev) { if (REC !== r) return; if (trilha) CV.trilhaOk = true; cvResultado(ev); };
    r.onerror = function (ev) {
      if (trilha && !CV.trilhaOk && ev.error !== "aborted" && (ev.error !== "no-speech" || ++CV.mudo > 1)) { CV.semTrilha = true; cvSoltar(); return; }   /* não aceitou a trilha: microfone comum */
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { bolha("erro", "O navegador bloqueou o microfone. Libere o microfone para o portal no cadeado ao lado do endereço."); conversa(false); }
      else if (ev.error !== "no-speech" && ev.error !== "aborted") CV.erro++;
    };
    r.onend = function () {                                                /* o navegador encerra a escuta de tempos em tempos: religa */
      if (REC !== r) return; REC = null; if (!CONVERSA) return;
      if (CV.erro > 5) { bolha("erro", "O reconhecimento de voz parou de responder. Ligue a conversa de novo."); conversa(false); return; }
      setTimeout(cvLigarRec, 250);
    };
    try { if (trilha) r.start(trilha); else r.start(); } catch (x) { REC = null; if (trilha) { CV.semTrilha = true; cvSoltar(); cvLigarRec(); } }
  }
  function conversa(on) {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (on && !R) { bolha("erro", "Este navegador não tem conversa por voz. Use o Chrome ou o Edge."); return; }
    if (!!on === CONVERSA) return;
    CONVERSA = !!on; CV.buf = ""; CV.alt = []; CV.erro = 0; CV.ultimo = Date.now(); clearTimeout(CV.t); clearInterval(CV.vigia);
    var p = document.getElementById("tj-pn"), b = document.getElementById("tj-cv");
    if (p) p.classList.toggle("cv", CONVERSA);
    if (b) { b.classList.toggle("on", CONVERSA); b.setAttribute("aria-pressed", CONVERSA ? "true" : "false"); }
    if (CONVERSA) {
      if (falando) { if (falando.bom) falando.fim = true; else try { falando.stop(); } catch (x) {} }
      prepararOuvido();
      if (!ocupado && !FALA.ativa) estado("ouvindo");
      cvLigarRec();
      CV.vigia = setInterval(function () {
        if (!ocupado && !FALA.ativa && Date.now() - Math.max(CV.ultimo, FALA.fim) > 180000) { conversa(false); bolha("feito", "Conversa por voz encerrada: 3 minutos sem ninguém falar.", { efemero: true }); }
      }, 15000);
    } else {
      var r = REC; REC = null; if (r) { try { r.abort(); } catch (x) {} }
      cvSoltar(); pararFala(); if (!ocupado) estado("parado");
    }
    var c = document.getElementById("tj-msgs"); if (c) c.scrollTop = c.scrollHeight;
  }
  /* saiu para outra aba: ele termina de falar, só o microfone fecha (não escuta o que não é com ele); voltou, ouve de novo */
  document.addEventListener("visibilitychange", function () {
    if (!CONVERSA) return;
    if (document.hidden) { var r = REC; REC = null; if (r) { try { r.abort(); } catch (x) {} } cvSoltar(); } else { CV.ultimo = Date.now(); cvLigarRec(); }
  });

  /* ------------------------------ tela ------------------------------ */
  function fmt(t) {
    var h = e(t).replace(/\*\*([^*\n]+)\*\*/g, "<b>$1</b>").replace(/`([^`\n]+)`/g, "<code>$1</code>");
    return h.split("\n").map(function (l) { var m = /^\s*(?:[-•*]|\d+[.)])\s+(.*)$/.exec(l); return m ? '<div class="tj-li">' + m[1] + "</div>" : l.replace(/^#{1,4}\s*/, ""); }).join("<br>").replace(/(<\/div>)<br>/g, "$1").replace(/(<br>){3,}/g, "<br><br>");
  }
  function desenhar(v) {
    var d = document.createElement("div");
    if (v.t === "eu") { d.className = "tj-b tj-eu"; d.textContent = v.x; }
    else if (v.t === "tj") { d.className = "tj-b tj-tj"; d.innerHTML = fmt(v.x); }
    else if (v.t === "erro") { d.className = "tj-b tj-er"; d.textContent = v.x; }
    else if (v.t === "trecho") { d.className = "tj-b tj-tr"; d.innerHTML = '<small>Trecho do processo (só você vê; não fica guardado)</small><pre></pre>'; d.querySelector("pre").textContent = v.x; }
    else if (v.t === "link") { d.className = "tj-b tj-tj"; d.innerHTML = (v.o && v.o.motivo ? e(v.o.motivo) + "<br>" : "") + '<a class="tj-bt" href="' + e(RAIZ + (/^[a-z-]+$/.test(v.x) ? v.x : "index") + ".html") + '">Abrir ' + e(v.x) + "</a>"; }
    else if (v.t === "arquivos") cpvCartao(d, v.o || {});
    else if (v.t === "relatorio") cartaoRelatorio(d, v);
    else if (v.t === "feito") { d.className = "tj-b tj-ok"; d.textContent = v.x; }
    return d;
  }
  function bolha(t, x, o) {
    var v = { t: t, x: x, o: o || null, efemero: !!(o && o.efemero) }; VISTA.push(v);
    var c = document.getElementById("tj-msgs"); if (c) { c.appendChild(desenhar(v)); c.scrollTop = c.scrollHeight; }
  }
  function status(t) { var s = document.getElementById("tj-st"); if (s) { s.textContent = t; s.style.display = t ? "block" : "none"; var c = document.getElementById("tj-msgs"); if (c) c.scrollTop = c.scrollHeight; } var b = document.getElementById("tj-env"); if (b) b.disabled = !!t; if (t && CONVERSA) legenda(t); }
  /* b.itens = [{id, titulo, atual, data}]: um lote ou vários, com a mesma coluna, o mesmo valor e a mesma data */
  function cartaoBaixa(b) {
    var c = document.getElementById("tj-msgs"); if (!c) return;
    var d = document.createElement("div"), n = b.itens.length; d.className = "tj-b tj-cd";
    d.innerHTML = "<b>Confirmar " + (n > 1 ? "em " + n + " lotes?" : "alteração?") + "</b><div class='tj-cl'><span>Planilha</span>" + e(b.planilha === "vendas" ? "Vendas" : "Documentos") + "</div>" +
      (n > 1 ? "<div class='tj-cl'><span>Lotes</span><ul class='tj-lt'>" + b.itens.map(function (x) { return "<li>" + e(x.titulo) + " <small>hoje: " + e(x.atual) + (x.data ? ", " + e(dataBr(x.data)) : "") + "</small></li>"; }).join("") + "</ul></div>" : "<div class='tj-cl'><span>Lote</span>" + e(b.itens[0].titulo) + "</div>") +
      "<div class='tj-cl'><span>Coluna</span>" + e(b.coluna) + "</div>" + (n > 1 ? "" : "<div class='tj-cl'><span>Hoje está</span>" + e(b.itens[0].atual) + "</div>") +
      "<div class='tj-cl'><span>Vai ficar</span><b>" + e(b.mostra === "" ? "(vazio)" : b.mostra) + "</b></div>" +
      (b.data ? "<label class='tj-cl tj-dt'><span>" + e(b.data.coluna) + "</span><input type='date' min='2000-01-01' max='2100-12-31' value='" + e(b.data.valor) + "'></label><div class='tj-fd' role='alert'></div>" : "") + "<div class='tj-ca'><button type='button' class='tj-bt p'>Confirmar</button><button type='button' class='tj-bt'>Cancelar</button></div>";
    var bs = d.querySelectorAll("button"), feito = false, cDt = d.querySelector(".tj-dt input"), semData = false, ca = d.querySelector(".tj-ca");
    async function gravar(id, prop, tipo, valor) {
      var pl = { action: b.planilha === "vendas" ? "updateVenda" : "docUpdate", pageId: id, prop: prop, tipo: tipo, valor: valor };
      try { return (typeof escrever === "function" ? await escrever(pl, "Tijolinho: " + prop) : await chamar(pl, 60000)) || { ok: false }; }
      catch (x) { return { ok: false, erro: String(x.message || x) }; }
    }
    bs[1].addEventListener("click", function () { if (feito) return; feito = true; if (cDt) cDt.disabled = true; ca.innerHTML = "<i>Cancelado. Nada foi alterado.</i>"; });
    bs[0].addEventListener("click", async function () {
      if (feito) return;
      var dia = cDt ? diaIso(cDt.value) || "" : "", ruins = [], fila = false;
      if (cDt && !dia && !semData && b.itens.some(function (x) { return !x.data || n === 1; })) { semData = true; d.querySelector(".tj-fd").textContent = "Falta a data. Preencha acima, ou toque em Confirmar de novo para gravar sem ela."; cDt.focus(); return; }
      feito = true; if (cDt) { cDt.disabled = true; d.querySelector(".tj-fd").textContent = ""; }
      for (var i = 0; i < n; i++) {
        var x = b.itens[i], r = { ok: true }, foiData = false;
        ca.innerHTML = "<i>Gravando" + (n > 1 ? " " + (i + 1) + " de " + n : "") + "…</i>";
        /* a data vai primeiro: se ela falhar, o SIM não entra sozinho */
        if (dia && dia !== x.data) { r = await gravar(x.id, b.data.coluna, "date", dia); foiData = !!r.ok; }
        if (r.ok && (n === 1 || x.atual !== b.mostra)) r = await gravar(x.id, b.coluna, b.tipo, b.valor);
        if (r.pendente || r.offline) fila = true;
        if (!r.ok) ruins.push((n > 1 ? x.titulo + ": " : "") + (foiData ? "a data foi gravada, mas a coluna " + b.coluna + " não: " : "não gravou: ") + String(r.erro || "erro").slice(0, 120));
      }
      var boas = n - ruins.length;
      ca.innerHTML = (boas ? "<i>✓ Gravado" + (n > 1 ? " em " + boas + " de " + n : "") + (fila ? " (vai subir quando a internet voltar)" : "") + ".</i>" : "") + ruins.map(function (t) { return "<i class='tj-x'>" + e(t.charAt(0).toUpperCase() + t.slice(1)) + "</i>"; }).join("");
      if (boas || ruins.length) { delete _c.v; delete _c.d; }
      if (boas) { VISTA.push({ t: "feito", x: "✓ " + b.coluna + " = " + b.mostra + (dia ? " e " + b.data.coluna + " = " + dataBr(dia) : "") + " em " + (n > 1 ? boas + " de " + n + " lotes" + (ruins.length ? "" : ": " + b.itens.map(function (x) { return x.titulo; }).join("; ")) : b.itens[0].titulo) }); salvar(); if (!ruins.length) festa(); }
    });
    c.appendChild(d); c.scrollTop = c.scrollHeight;
  }
  function dataBr(v) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(v || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(v || ""); }
  function cartaoAtividade(b) {
    var c = document.getElementById("tj-msgs"); if (!c) return;
    var d = document.createElement("div"); d.className = "tj-b tj-cd";
    d.innerHTML = "<b>Criar esta atividade?</b><div class='tj-cl'><span>O que fazer</span>" + e(b.titulo) + "</div><div class='tj-cl'><span>Responsável</span>" + e(b.nomes) + "</div><div class='tj-cl'><span>Prazo</span><b>" + e(dataBr(b.fim)) + "</b></div><div class='tj-cl'><span>Início</span>" + e(dataBr(b.ini)) +
      "</div><div class='tj-cl'><span>Prioridade</span>" + e(b.prioridade) + "</div>" + (b.tipo ? "<div class='tj-cl'><span>Tipo</span>" + e(b.tipo) + "</div>" : "") +
      (b.blocos.length ? "<div class='tj-cl'><span>Descrição</span><div>" + b.blocos.map(function (x) { return e((x.tipo === "to_do" ? "☐ " : "") + x.texto); }).join("<br>") + "</div></div>" : "") +
      "<div class='tj-ca'><button type='button' class='tj-bt p'>Criar</button><button type='button' class='tj-bt'>Cancelar</button></div>";
    var bs = d.querySelectorAll("button"), feito = false;
    bs[1].addEventListener("click", function () { if (feito) return; feito = true; d.querySelector(".tj-ca").innerHTML = "<i>Cancelado. Nada foi criado.</i>"; });
    bs[0].addEventListener("click", async function () {
      if (feito) return; feito = true; d.querySelector(".tj-ca").innerHTML = "<i>Criando…</i>"; estado("executando");
      var r; try {
        r = await chamar({ action: "atvCriar", titulo: b.titulo, tipo: b.tipo, prioridade: b.prioridade, ini: b.ini, fim: b.fim, resp: b.resp, obraId: "", blocos: b.blocos,
          opId: typeof novoOpId === "function" ? novoOpId() : Date.now() + "_" + Math.random().toString(36).slice(2) }, 90000, true);
      } catch (x) { r = { ok: false, erro: String(x.message || x) }; }
      if (r && r.ok) { d.querySelector(".tj-ca").innerHTML = "<i>✓ Atividade criada. Ela aparece na aba Atividades.</i>"; delete _c.a_atvMinhas; delete _c.a_atvEquipe; VISTA.push({ t: "feito", x: "✓ Atividade criada: " + b.titulo + " (" + b.nomes + ", até " + dataBr(b.fim) + ")" }); salvar(); festa(); }
      else { d.querySelector(".tj-ca").innerHTML = "<i class='tj-x'>Não criou: " + e(String((r && r.erro) || "erro").slice(0, 120)) + "</i>"; estado(CONVERSA ? "ouvindo" : "parado"); }
    });
    c.appendChild(d); c.scrollTop = c.scrollHeight;
  }
  function css() {
    var s = document.createElement("style"); s.id = "tj-css";
    s.textContent =
      "#tj-fab{position:fixed;right:14px;bottom:calc(14px + env(safe-area-inset-bottom));z-index:9970;width:58px;height:58px;border-radius:50%;border:0;background:#295778;color:#fff;padding:0;line-height:0;cursor:pointer;box-shadow:0 6px 18px rgba(0,0,0,.32);display:flex;align-items:center;justify-content:center;transition:transform .15s}" +
      "#tj-fab:hover{transform:scale(1.07)}#tj-fab:focus-visible,.tj-bt:focus-visible,.tj-ic:focus-visible{outline:3px solid #8FDCD2;outline-offset:2px}" +
      "#tj-pn{position:fixed;right:10px;bottom:calc(10px + env(safe-area-inset-bottom));z-index:9975;width:min(410px,calc(100vw - 20px));height:min(620px,calc(100dvh - 20px));background:var(--sup,#fff);color:var(--text,#1a3347);border:1px solid var(--border,#b8d0da);border-radius:16px;box-shadow:0 18px 50px rgba(0,0,0,.35);display:none;flex-direction:column;overflow:hidden;font-family:Inter,system-ui,sans-serif}" +
      "#tj-pn.on{display:flex}.tj-cab{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 14px;background:#295778;color:#fff}.tj-cab b{flex:1;font-size:16px;min-width:0}.tj-cab small{display:block;font-weight:400;font-size:11px;opacity:.85}" +
      ".tj-ic{width:44px;height:44px;border:0;border-radius:10px;background:transparent;color:#fff;font-size:18px;cursor:pointer}.tj-ic:hover{background:rgba(255,255,255,.16)}.tj-ic.on{background:#8FDCD2;color:#1e3f58}" +
      "#tj-msgs{flex:1;overflow:auto;padding:12px;display:flex;flex-direction:column;gap:8px;background:var(--bg2,#F5F9FA)}" +
      ".tj-b{max-width:92%;padding:9px 12px;border-radius:14px;font-size:14.5px;line-height:1.45;overflow-wrap:anywhere}.tj-eu{align-self:flex-end;background:#295778;color:#fff;border-bottom-right-radius:4px;white-space:pre-wrap}" +
      ".tj-tj{align-self:flex-start;background:var(--sup,#fff);border:1px solid var(--border2,#d0e4ec);border-bottom-left-radius:4px}.tj-tj code{background:rgba(127,127,127,.18);padding:0 4px;border-radius:4px}.tj-li{padding-left:14px;position:relative;margin:2px 0}.tj-li:before{content:'•';position:absolute;left:2px}" +
      ".tj-er{align-self:flex-start;background:rgba(192,57,43,.12);border:1px solid rgba(192,57,43,.4)}.tj-ok{align-self:center;font-size:13px;color:var(--text3,#5a8099)}" +
      ".tj-tr{align-self:stretch;max-width:100%;background:rgba(240,180,41,.14);border:1px dashed #c79a1e}.tj-tr pre{margin:6px 0 0;white-space:pre-wrap;font:14px ui-monospace,Consolas,monospace;overflow-wrap:anywhere;user-select:text}.tj-tr small{color:var(--text3,#5a8099)}" +
      ".tj-cd{align-self:stretch;max-width:100%;background:var(--sup,#fff);border:2px solid #2a9d5c}.tj-cl{display:flex;gap:8px;margin-top:5px;font-size:14px}.tj-cl span{flex:0 0 82px;color:var(--text3,#5a8099);font-size:12.5px;padding-top:1px}.tj-ca{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.tj-ca .tj-x{display:inline;color:#c0392b}.tj-lt{margin:0;padding:0;list-style:none;flex:1;min-width:0;max-height:170px;overflow:auto}.tj-lt li{padding:3px 0;border-bottom:1px solid var(--border2,#d0e4ec);overflow-wrap:anywhere}.tj-lt small{display:block;color:var(--text3,#5a8099);font-size:12px}.tj-dt{align-items:center}.tj-dt input{flex:1;min-width:0;min-height:44px;font:16px Inter,system-ui,sans-serif;padding:6px 10px;border:1px solid var(--border,#b8d0da);border-radius:9px;background:var(--sup,#fff);color:var(--text,#1a3347)}html[data-tema=\"escuro\"] .tj-dt input{color-scheme:dark}.tj-fd{color:#c0392b;font-size:13px;font-weight:600;margin-top:5px}html[data-tema=\"escuro\"] .tj-fd{color:#f3a29a}.tj-pdf{border-color:#295778}.tj-pdf small{display:block;margin-top:3px;color:var(--text3,#5a8099);font-size:12.5px}.tj-pdf .tj-bt{flex:1 1 90px}.tj-pdf .tj-bt.p{background:#295778;border-color:#295778}" +
      ".tj-bt{min-height:44px;padding:9px 16px;border-radius:10px;border:1px solid var(--border,#b8d0da);background:var(--sup,#fff);color:var(--text,#1a3347);font:600 14.5px Inter,system-ui,sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;margin-top:6px}.tj-bt.p{background:#2a9d5c;border-color:#2a9d5c;color:#fff;flex:1}.tj-ca .tj-bt{margin-top:0}" +
      "#tj-st{display:none;padding:4px 14px;font-size:13px;color:var(--text3,#5a8099);background:var(--bg2,#F5F9FA)}" +
      ".tj-sug{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}.tj-sug button{min-height:40px;padding:7px 12px;border-radius:999px;border:1px solid var(--border,#b8d0da);background:var(--sup,#fff);color:var(--text,#1a3347);font:500 13.5px Inter,system-ui,sans-serif;cursor:pointer;text-align:left}" +
      ".tj-pe{display:flex;gap:6px;align-items:flex-end;padding:8px;border-top:1px solid var(--border2,#d0e4ec);background:var(--sup,#fff)}#tj-tx{flex:1;min-width:0;min-height:44px;max-height:120px;resize:none;border:1px solid var(--border,#b8d0da);border-radius:12px;padding:10px 12px;font:16px Inter,system-ui,sans-serif;background:var(--bg2,#F5F9FA);color:var(--text,#1a3347)}" +
      ".tj-pe .tj-ic{color:#295778;background:var(--bg3,#dceaef);flex:0 0 44px}.tj-pe .tj-ic.on{background:#c0392b;color:#fff;animation:tjp 1s infinite}#tj-env{background:#295778;color:#fff}#tj-env:disabled{opacity:.5}@keyframes tjp{50%{opacity:.55}}" +
      ".tj-av{display:inline-block;flex:0 0 auto;line-height:0;position:relative}.tj-av svg{display:block;overflow:visible}" +
      ".tj-olhos,.tj-boca,.tj-pu{transform-box:fill-box;transform-origin:center}.tj-olhos{animation:tjpisca 4.6s infinite}.tj-boca,.tj-x{display:none}" +
      ".tj-tudo{transform-origin:32px 73px;animation:tjresp 3.2s infinite ease-in-out}.tj-be{transform-origin:12px 40px}.tj-bd,.tj-x-ouve,.tj-x-lupa,.tj-x-mart{transform-origin:52px 40px}.tj-p1{transform-origin:24px 56px}.tj-p2{transform-origin:40px 56px}" +
      ".tj-av[data-e=ouvindo] .tj-bd{display:none}.tj-av[data-e=ouvindo] .tj-x-ouve{display:block}.tj-av[data-e=ouvindo] .tj-tudo{animation:tjinclina 2.4s infinite ease-in-out}" +
      ".tj-av[data-e=ouvindo]:after{content:'';position:absolute;inset:6%;border-radius:50%;border:3px solid #8FDCD2;animation:tjouve 1.5s infinite ease-out;pointer-events:none}" +
      ".tj-av[data-e=pensando] .tj-be,.tj-av[data-e=preparando] .tj-be{display:none}.tj-av[data-e=pensando] .tj-x-pensa,.tj-av[data-e=preparando] .tj-x-pensa,.tj-av[data-e=pensando] .tj-x-pts,.tj-av[data-e=preparando] .tj-x-pts{display:block}" +
      ".tj-av[data-e=pensando] .tj-pu,.tj-av[data-e=preparando] .tj-pu{transform:translate(1px,-1.8px)}.tj-av[data-e=pensando] .tj-tudo,.tj-av[data-e=preparando] .tj-tudo{animation:tjpensa 1.6s infinite ease-in-out}" +
      ".tj-x-pts circle{animation:tjpts 1.2s infinite}.tj-x-pts circle:nth-child(2){animation-delay:.2s}.tj-x-pts circle:nth-child(3){animation-delay:.4s}" +
      ".tj-av[data-e=procurando] .tj-bd{display:none}.tj-av[data-e=procurando] .tj-x-lupa{display:block;animation:tjlupa 1.1s infinite ease-in-out}.tj-av[data-e=procurando] .tj-pu{animation:tjolha 1.1s infinite ease-in-out}" +
      ".tj-av[data-e=procurando] .tj-p1{animation:tjanda .5s infinite alternate ease-in-out}.tj-av[data-e=procurando] .tj-p2{animation:tjanda .5s infinite alternate-reverse ease-in-out}.tj-av[data-e=procurando] .tj-tudo{animation:tjpula .5s infinite alternate ease-in-out}" +
      ".tj-av[data-e=executando] .tj-bd{display:none}.tj-av[data-e=executando] .tj-x-mart{display:block;animation:tjmart .42s infinite ease-in}.tj-av[data-e=executando] .tj-tudo{animation:tjpula .42s infinite alternate ease-in-out}.tj-av[data-e=executando] .tj-pu{transform:translate(1.4px,.6px)}" +
      ".tj-av[data-e=falando] .tj-boca{display:block;animation:tjfala .32s infinite alternate ease-in-out}.tj-av[data-e=falando] .tj-sor{display:none}.tj-av[data-e=falando] .tj-be{animation:tjgesto 1.3s infinite ease-in-out}.tj-av[data-e=falando] .tj-bd{animation:tjgesto 1.7s infinite reverse ease-in-out}" +
      ".tj-av[data-e=feito] .tj-be,.tj-av[data-e=feito] .tj-bd{display:none}.tj-av[data-e=feito] .tj-x-festa{display:block}.tj-av[data-e=feito] .tj-tudo{animation:tjfesta .45s infinite alternate ease-out}.tj-av[data-e=feito] .tj-so{animation:tjsombra .45s infinite alternate ease-out;transform-box:fill-box;transform-origin:center}" +
      "@keyframes tjpisca{0%,93%,100%{transform:scaleY(1)}96%{transform:scaleY(.08)}}@keyframes tjfala{from{transform:scaleY(.2)}to{transform:scaleY(1.15)}}" +
      "@keyframes tjresp{50%{transform:scale(1.015,.985)}}@keyframes tjinclina{50%{transform:rotate(5deg)}}@keyframes tjpensa{50%{transform:translateY(-1.5px) rotate(-4deg)}}" +
      "@keyframes tjpts{0%,100%{opacity:.25}40%{opacity:1}}@keyframes tjlupa{0%,100%{transform:rotate(-16deg)}50%{transform:rotate(14deg)}}@keyframes tjolha{0%,100%{transform:translateX(-1.8px)}50%{transform:translateX(1.8px)}}" +
      "@keyframes tjanda{from{transform:rotate(-13deg)}to{transform:rotate(13deg)}}@keyframes tjpula{from{transform:translateY(0)}to{transform:translateY(-2.2px)}}@keyframes tjmart{0%{transform:rotate(-30deg)}70%{transform:rotate(22deg)}100%{transform:rotate(-30deg)}}" +
      "@keyframes tjgesto{50%{transform:rotate(-16deg)}}@keyframes tjfesta{from{transform:translateY(0)}to{transform:translateY(-9px)}}@keyframes tjsombra{to{transform:scale(.7);opacity:.6}}" +
      "@keyframes tjouve{from{transform:scale(.86);opacity:.95}to{transform:scale(1.18);opacity:0}}" +
      "#tj-pal{display:none;flex-direction:column;align-items:center;gap:6px;padding:16px 12px 10px;background:linear-gradient(#295778,#1e3f58);color:#fff;text-align:center}#tj-pn.cv #tj-pal{display:flex}" +
      "#tj-leg{min-height:40px;max-height:60px;overflow:hidden;font-size:14.5px;line-height:1.35;max-width:100%;overflow-wrap:anywhere}#tj-pal .tj-bt{margin-top:0;background:transparent;color:#fff;border-color:rgba(255,255,255,.55)}" +
      "#tj-vb{display:none;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 10px;background:var(--bg3,#dceaef);border-bottom:1px solid var(--border2,#d0e4ec);font-size:13px}#tj-pn.vz #tj-vb,#tj-pn.cv #tj-vb{display:flex}" +
      "#tj-vsel{flex:1;min-width:0;min-height:44px;font:16px Inter,system-ui,sans-serif;border:1px solid var(--border,#b8d0da);border-radius:10px;padding:6px 8px;background:var(--sup,#fff);color:var(--text,#1a3347)}#tj-vav{flex:1 1 100%;font-size:12.5px;color:var(--text3,#5a8099)}#tj-vav:empty{display:none}" +
      "#tj-pal small{font-size:11.5px;opacity:.8}@media(max-height:560px){#tj-pal .tj-av{width:64px!important;height:64px!important}#tj-pal small{display:none}#tj-pn.cv #tj-vb{display:none}}" +
      "@media(prefers-reduced-motion:reduce){.tj-av svg,.tj-av svg *,.tj-av:after{animation:none!important}}" +
      "@media(max-width:480px){#tj-pn{right:0;bottom:0;width:100vw;height:100dvh;border-radius:0;border:0}}@media print{#tj-fab,#tj-pn{display:none!important}}";
    document.head.appendChild(s);
  }
  function abrir(on) {
    var p = document.getElementById("tj-pn"), f = document.getElementById("tj-fab"); if (!p) return;
    p.classList.toggle("on", on); f.style.display = on ? "none" : "flex";
    try { sessionStorage.setItem(K_ABERTO, on ? "1" : "0"); } catch (x) {}
    if (on) { verVoz(); prepararOuvido(); var c = document.getElementById("tj-msgs"); c.scrollTop = c.scrollHeight; if (window.innerWidth > 700) document.getElementById("tj-tx").focus(); } else { conversa(false); pararFala(); }
  }
  function boasVindas() {
    var c = document.getElementById("tj-msgs"), d = document.createElement("div"); d.className = "tj-b tj-tj"; d.id = "tj-oi";
    d.innerHTML = "Oi! Eu sou o <b>" + NOME + "</b>. Pergunte por texto, pelo microfone, ou toque em 🎧 para <b>conversar por voz</b> sem clicar. Por exemplo:<div class='tj-sug'></div>";
    ["Qual a situação do lote … ?", "O que está em atraso?", "Quais obras estão com água ou energia em atraso?", "Gere um PDF das contas de água vencidas", "Gere um PDF de como foram os leads da semana", "Qual a média de cimento gasto por obra?", "Crie uma atividade para … até …", "Como está o orçado x realizado da obra … ?", "Como faço para … ? (manuais dos Processos)", "Algum robô falhou hoje?"].forEach(function (t) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = t;
      b.addEventListener("click", function () { var x = document.getElementById("tj-tx"); if (/…/.test(t)) { x.value = t.replace(/\s*\(.*\)$/, "").replace(" ?", "?"); x.focus(); var i = x.value.indexOf("…"); x.setSelectionRange(i, i + 1); } else enviar(t); });
      d.querySelector(".tj-sug").appendChild(b);
    });
    c.appendChild(d);
  }
  function montar() {
    if (document.getElementById("tj-fab")) return;
    css(); carregar();
    var f = document.createElement("button"); f.id = "tj-fab"; f.type = "button"; f.title = NOME + ": pergunte qualquer coisa do portal"; f.setAttribute("aria-label", "Abrir o " + NOME); f.innerHTML = avatar(46);
    var p = document.createElement("div"); p.id = "tj-pn"; p.setAttribute("role", "dialog"); p.setAttribute("aria-label", NOME);
    p.innerHTML = '<div class="tj-cab">' + avatar(36) + '<b>' + NOME + '<small>assistente do portal</small></b>' +
      '<button type="button" class="tj-ic" id="tj-cv" title="Conversa por voz: fale sem clicar e interrompa quando quiser" aria-label="Conversa por voz" aria-pressed="false">🎧</button>' +
      '<button type="button" class="tj-ic" id="tj-voz" title="Ler as respostas em voz alta" aria-label="Ler as respostas em voz alta">🔊</button>' +
      '<button type="button" class="tj-ic" id="tj-novo" title="Nova conversa" aria-label="Nova conversa">🗑</button>' +
      '<button type="button" class="tj-ic" id="tj-fx" title="Fechar" aria-label="Fechar">✕</button></div>' +
      '<div id="tj-pal">' + avatar(108) + '<div id="tj-leg" aria-live="polite"></div><button type="button" class="tj-bt" id="tj-cvx">Encerrar conversa</button><small>Microfone aberto. Fale por cima para interromper. Com fone fica melhor.</small></div>' +
      '<div id="tj-vb"><label for="tj-vsel">Voz</label><select id="tj-vsel"><option value="nav">Do navegador</option></select><span id="tj-vav" aria-live="polite"></span></div>' +
      '<div id="tj-msgs" aria-live="polite"></div><div id="tj-st"></div>' +
      '<div class="tj-pe"><button type="button" class="tj-ic" id="tj-mic" title="Falar" aria-label="Falar">🎤</button>' +
      '<textarea id="tj-tx" rows="1" placeholder="Pergunte ao ' + NOME + '…" aria-label="Mensagem"></textarea>' +
      '<button type="button" class="tj-ic" id="tj-env" title="Enviar" aria-label="Enviar">➤</button></div>';
    document.body.appendChild(f); document.body.appendChild(p);
    /* não ficar em cima de outro botão flutuante da tela (sino, atalhos): sobe até achar lugar livre */
    try {
      for (var i = 0; i < 4; i++) {
        var r = f.getBoundingClientRect(); f.style.visibility = "hidden";
        var el = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2), preso = false;
        f.style.visibility = "";
        for (var n = el; n && n !== document.body && n.nodeType === 1; n = n.parentElement) { var ps = getComputedStyle(n).position; if ((ps === "fixed" || ps === "sticky") && n.getBoundingClientRect().height < 200) { preso = true; break; } }
        if (!preso) break;
        f.style.bottom = "calc(" + (14 + 70 * (i + 1)) + "px + env(safe-area-inset-bottom))";
      }
    } catch (x) {}
    var c = document.getElementById("tj-msgs");
    if (VISTA.length) VISTA.forEach(function (v) { c.appendChild(desenhar(v)); }); else boasVindas();
    f.addEventListener("click", function () { abrir(true); });
    document.getElementById("tj-fx").addEventListener("click", function () { abrir(false); });
    document.getElementById("tj-novo").addEventListener("click", function () { if (ocupado) return; API = []; VISTA = []; INICIO = 0; c.innerHTML = ""; boasVindas(); salvar(); });
    var vz = document.getElementById("tj-voz"); vz.classList.toggle("on", vozLigada());
    p.classList.toggle("vz", vozLigada());
    vz.addEventListener("click", function () { var on = !vozLigada(); try { localStorage.setItem(K_VOZ, on ? "1" : "0"); } catch (x) {} vz.classList.toggle("on", on); p.classList.toggle("vz", on); if (on) nvCtx(); if (!on && !CONVERSA) pararFala(); });
    var vs = document.getElementById("tj-vsel"); listaVoz(); vkAviso(""); verVoz();
    vs.addEventListener("change", function () { try { localStorage.setItem(K_VNOME, vs.value); } catch (x) {} pararFala(); vkAviso(""); nvCtx(); falar("Oi! Agora eu falo assim."); });
    document.getElementById("tj-mic").addEventListener("click", ouvir);
    document.getElementById("tj-cv").addEventListener("click", function () { nvCtx(); conversa(!CONVERSA); });
    document.getElementById("tj-cvx").addEventListener("click", function () { conversa(false); });
    var tx = document.getElementById("tj-tx");
    function mandar() { var t = tx.value; if (!t.trim() || ocupado) return; tx.value = ""; tx.style.height = ""; var oi = document.getElementById("tj-oi"); if (oi) oi.remove(); enviar(t); }
    document.getElementById("tj-env").addEventListener("click", mandar);
    tx.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); mandar(); } if (ev.key === "Escape") abrir(false); });
    tx.addEventListener("input", function () { tx.style.height = ""; tx.style.height = Math.min(120, tx.scrollHeight) + "px"; });
    try { if (sessionStorage.getItem(K_ABERTO) === "1" && window.innerWidth > 700) abrir(true); } catch (x) {}
    continuarFala();
    abrirLink();
  }
  async function liberado() {
    if (!linkGuardado()) try { var g = JSON.parse(sessionStorage.getItem(K_LIG) || "null"); if (g && Date.now() - g.em < 600000) { MCV = g.mc === true; CPV = g.cp === true; return g.on; } } catch (x) {}
    var on = false;
    try { var r = await fetch("/api/acoes/ligadas", { headers: { "X-Sessao": tok() }, cache: "no-store" }); if (r.ok) { var j = await r.json(); on = !!(j && j.ok && (j.acoes || []).indexOf("tijolinho") >= 0); MCV = !!(j && j.ok && (j.acoes || []).indexOf("tijolinhoMc") >= 0); CPV = !!(j && j.ok && (j.acoes || []).indexOf("tijolinhoComprovante") >= 0); } else return false; } catch (x) { return false; }
    try { sessionStorage.setItem(K_LIG, JSON.stringify({ em: Date.now(), on: on, mc: MCV, cp: CPV })); } catch (x) {}
    return on;
  }
  function iniciar() {
    if (typeof sessao !== "function" || typeof chamar !== "function" || !tok()) return;
    if (window.top !== window.self) return;                       // não aparece dentro de quadro embutido
    liberado().then(function (on) { if (on) montar(); });
  }
  window.tijolinhoAbrir = function () { abrir(true); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(iniciar, temContinuacao() ? 50 : 900); }); else setTimeout(iniciar, temContinuacao() ? 50 : 900);
})();
