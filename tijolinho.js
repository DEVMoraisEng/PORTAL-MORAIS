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
 *   - Tem rosto (avatar) e CONVERSA POR VOZ: microfone aberto, responde falando e aceita ser interrompido.
 *   - Só aparece para quem o servidor liberar (chave "tijolinho": teste = ADM e MASTER).
 * ============================================================================================ */
(function () {
  "use strict";
  if (window.__tijolinho) return; window.__tijolinho = true;
  var NOME = "Tijolinho", K_CONV = "morais_tj_conversa_v1", K_LIG = "morais_tj_ligado_v1", K_VOZ = "morais_tj_voz_v1", K_ABERTO = "morais_tj_aberto_v1";
  var MAX_VOLTAS = 8, MAX_RES = 14000;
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

  /* ------------------------------ leituras (com cópia de 3 min) ------------------------------ */
  var _c = {};
  function guardado(ch, fn) { var x = _c[ch]; if (x && Date.now() - x.t < 180000) return x.p; var p = fn(); _c[ch] = { t: Date.now(), p: p }; p.catch(function () { delete _c[ch]; }); return p; }
  function lerVendas() { return guardado("v", async function () { var d = await api("/api/vendas/dados"); if (!d || d.ok !== true) throw new Error((d && d.erro) || "SEM_DADOS"); return d.vendas.map(function (x) { return { id: x.id, c: x.valores || {} }; }); }); }
  function lerDocs() { return guardado("d", async function () { var d = await api("/api/base/documentos"); if (!d || d.ok !== true) throw new Error((d && d.erro) || "SEM_DADOS"); return { esquema: d.esquema || {}, lista: d.paginas.map(function (x) { return { id: x.id, c: x.props || {} }; }) }; }); }
  function lerEsqVendas() { return guardado("ev", async function () { var d = await api("/api/base/vendas"); return (d && d.esquema) || {}; }); }
  function titulo(pl, c) {
    var t = pl === "vendas" ? [val(c, "REF"), val(c, "ENDEREÇO"), val(c, "CASA") && "casa " + val(c, "CASA"), val(c, "SETOR"), val(c, "CIDADE")]
      : [val(c, "REF."), val(c, "ENDEREÇO"), val(c, "SETOR"), val(c, "CIDADE")];
    return t.filter(Boolean).join(" · ");
  }
  var GENERICAS = { LOTE: 1, LT: 1, QUADRA: 1, QD: 1, CASA: 1, RUA: 1, R: 1, AV: 1, AVENIDA: 1, DA: 1, DE: 1, DO: 1, DOS: 1, DAS: 1, O: 1, A: 1, NO: 1, NA: 1, SETOR: 1, OBRA: 1, REF: 1, N: 1 };

  /* ------------------------------ ferramentas ------------------------------ */
  var F = {};
  F.buscar_lote = async function (p) {
    var termos = norm(p.termo).split(" ").filter(function (t) { return t && !GENERICAS[t]; });
    if (!termos.length) return { erro: "Diga a referência, a quadra e o lote, ou o endereço." };
    var fontes = [], avisos = [];
    try { fontes.push(["vendas", await lerVendas()]); } catch (x) { avisos.push("vendas: " + x.message); }
    try { fontes.push(["documentos", (await lerDocs()).lista]); } catch (x) { avisos.push("documentos: " + x.message); }
    if (!fontes.length) return { erro: avisos.join("; ") };
    var achados = [];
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
    return { achados: lista, bateu_tudo: melhor === termos.length, total_parecidos: achados.length, aviso: avisos.join("; ") || undefined };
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
    var alvo = norm(p.obra).split(" ").filter(function (t) { return t && !GENERICAS[t]; });
    var rb = await fetch(RAIZ + "dist/analise/analise_obras.json?v=" + Math.floor(Date.now() / 3600000));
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
      var rc = await fetch(RAIZ + "dist/analise/analise_custos.json?v=" + Math.floor(Date.now() / 3600000));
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
      var re = await fetch(RAIZ + "dist/analise/analise_etapas.json?v=" + Math.floor(Date.now() / 3600000));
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
    var s = sessao(), t = String((s && s.tipo) || "").toUpperCase();
    if (t !== "ADM" && t !== "MASTER") return { erro: "SEM_PERMISSAO" };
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
  F.propor_baixa = async function (p) {
    var s = sessao(); if (String((s && s.tipo) || "").toUpperCase() === "TESTES") return { erro: "Perfil TESTES só consulta." };
    var esq, reg;
    if (p.planilha === "vendas") { esq = await lerEsqVendas(); reg = (await lerVendas()).filter(function (x) { return x.id === p.id; })[0]; }
    else { var d = await lerDocs(); esq = d.esquema; reg = d.lista.filter(function (x) { return x.id === p.id; })[0]; }
    if (!reg) return { erro: "Não achei esse id. Use buscar_lote." };
    var col = achaCol(esq, p.coluna);
    if (!col) return { erro: "Essa coluna não existe na planilha de " + p.planilha + ".", parecidas: Object.keys(esq).filter(function (k) { var a = norm(p.coluna).split(" "); return a.some(function (t) { return t.length > 3 && norm(k).indexOf(t) >= 0; }); }).slice(0, 8) };
    var def = esq[col] || {}, tipo = def.tipo, bruto = String(p.valor == null ? "" : p.valor).trim(), valor;
    if (tipo === "checkbox") { if (!/^(sim|s|true|1|x|ok|marcar|n[aã]o|n|false|0|desmarcar)$/i.test(bruto)) return { erro: "Para caixa de marcar use SIM ou NÃO." }; valor = /^(sim|s|true|1|x|ok|marcar)$/i.test(bruto); }
    else if (tipo === "number") { valor = Number(bruto.replace(/\./g, "").replace(",", ".").replace(/[^0-9.-]/g, "")); if (!isFinite(valor)) return { erro: "Número inválido." }; }
    else if (tipo === "date") { var m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(bruto); valor = m ? m[3] + "-" + m[2] + "-" + m[1] : bruto; if (valor && !/^\d{4}-\d{2}-\d{2}$/.test(valor)) return { erro: "Data no formato AAAA-MM-DD." }; }
    else if (tipo === "select" || tipo === "status") { var op = (def.opcoes || []).filter(function (o) { return norm(o) === norm(bruto); })[0]; if (bruto && !op) return { erro: "Opção que não existe nessa coluna.", opcoes: (def.opcoes || []).slice(0, 30) }; valor = op || ""; }
    else if (tipo === "rich_text" || tipo === "url" || tipo === "phone_number" || tipo === "email") valor = bruto;
    else return { erro: "Esse tipo de coluna (" + tipo + ") o Tijolinho ainda não altera. Abra a planilha para editar." };
    var atual = simples(reg.c[achaCol(reg.c, col) || col]);
    cartaoBaixa({ planilha: p.planilha, id: reg.id, titulo: titulo(p.planilha, reg.c), coluna: col, tipo: tipo, valor: valor, mostra: tipo === "checkbox" ? (valor ? "SIM" : "NÃO") : String(valor), atual: atual === "" ? "(vazio)" : String(atual) });
    return { cartao_na_tela: true, aviso: "Nada foi gravado. A pessoa precisa clicar em Confirmar no cartão." };
  };
  F.abrir_tela = async function (p) { bolha("link", p.tela, { motivo: p.motivo || "" }); return { botao_na_tela: true }; };

  /* ------------------------------ conversa ------------------------------ */
  /* A IA confere se a conversa que volta é a mesma em que ela pensou: se algo antes de um "pensamento" mudou, ela recusa.
     Então: nunca mexer no que já foi; e quando for preciso cortar o começo (conversa longa), tirar os pensamentos. */
  function semPensar(lista) {
    return lista.map(function (m) { return Array.isArray(m.content) && m.role === "assistant" ? { role: m.role, content: m.content.filter(function (b) { return b.type !== "thinking" && b.type !== "redacted_thinking"; }) } : m; });
  }
  function aparar() {
    if (API.length <= 40) return;
    var a = API.slice(-24); while (a.length && (a[0].role !== "user" || typeof a[0].content !== "string")) a.shift();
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
    var ctl = new AbortController(), t = setTimeout(function () { ctl.abort(); }, 150000);
    try {
      var r = await fetch("/api/acao/tijolinho", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tok() }, body: JSON.stringify({ action: "tijolinho", inicio: INICIO, mensagens: API }), signal: ctl.signal });
      var j = null; try { j = await r.json(); } catch (x) {}
      if (!j) return { ok: false, erro: "HTTP_" + r.status };
      return j;
    } catch (x) { return { ok: false, erro: x.name === "AbortError" ? "DEMOROU" : "SEM_INTERNET" }; } finally { clearTimeout(t); }
  }
  var ROTULO = { buscar_lote: "procurando o lote", ver_lote: "lendo o histórico", orcado_realizado: "vendo o orçado x realizado", buscar_processo: "procurando nos processos", ler_processo: "lendo o manual", mostrar_trecho: "buscando o trecho", situacao_robos: "conferindo os robôs", propor_baixa: "preparando a baixa", abrir_tela: "preparando o atalho" };
  async function enviar(texto) {
    texto = String(texto || "").trim(); if (!texto || ocupado) return;
    ocupado = true; pararFala(); estado("pensando");
    /* conversa longa: guarda só o fim, sempre começando numa fala da pessoa (nunca num resultado de ferramenta solto) */
    if (!API.length || !INICIO || Date.now() - INICIO > 12 * 3600e3) { API = []; INICIO = Date.now(); }   /* conversa nova (ou de ontem): começa do zero */
    aparar();
    var ini = API.length, repetiu = false;
    bolha("eu", texto); API.push({ role: "user", content: inteiro(limpar(texto).slice(0, 4000)) + (CONVERSA ? "\n\n(Estamos em conversa por voz: responda curto, em fala natural, sem listas, tabelas nem símbolos, com valores arredondados. Ofereça detalhar se fizer sentido.)" : "") });
    var falaFinal = "";
    try {
      for (var volta = 0; volta < MAX_VOLTAS; volta++) {
        status(volta ? "pensando…" : "pensando…");
        var r = await pedir();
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
        var res = [];
        for (var u of usos) {
          status((ROTULO[u.name] || "trabalhando") + "…");
          var o;
          try { o = F[u.name] ? await F[u.name](u.input || {}) : { erro: "ferramenta desconhecida" }; }
          catch (x) { o = { erro: /SEM_PERMISSAO/.test(x.message) ? "SEM_PERMISSAO" : String(x.message || x).slice(0, 200) }; }
          res.push({ type: "tool_result", tool_use_id: u.id, content: saida(o) });
        }
        API.push({ role: "user", content: res });
        if (volta === MAX_VOLTAS - 1) bolha("erro", "Parei por aqui para não ficar rodando sem fim. Diga como quer continuar.");
      }
    } finally {
      ocupado = false; status(""); salvar(); CV.ultimo = Date.now();
      if (falaFinal && vozLigada()) falar(falaFinal);
      if (!FALA.ativa) estado(CONVERSA ? "ouvindo" : "parado");
    }
  }

  /* ------------------------------ avatar ------------------------------ */
  /* 24/12/2026 (dono: "cria um avatar para ele"): um tijolinho de capacete, desenhado aqui mesmo (sem imagem
     externa). Ele muda conforme o momento: parado (pisca), ouvindo (anel), pensando (balança) e falando (boca). */
  var ESTADO = "parado", FRASE = { parado: "", ouvindo: "Estou ouvindo. Pode falar.", pensando: "Pensando…", falando: "Falando… pode me interromper." };
  function avatar(tam) {
    return '<span class="tj-av" data-e="' + ESTADO + '" style="width:' + tam + 'px;height:' + tam + 'px" aria-hidden="true"><svg viewBox="0 0 64 64" width="100%" height="100%">' +
      '<ellipse cx="32" cy="59.5" rx="17" ry="2.4" fill="rgba(0,0,0,.2)"/>' +
      '<rect x="9" y="24" width="46" height="32" rx="7" fill="#C9603A" stroke="#8E3D22" stroke-width="2"/>' +
      '<path d="M11 46.5h42M23 46.5v8.5M41 46.5v8.5" stroke="#E7936D" stroke-width="1.5" stroke-linecap="round" opacity=".75"/>' +
      '<path d="M13 25c0-11 8.5-18 19-18s19 7 19 18z" fill="#F4B92A" stroke="#B9831A" stroke-width="2" stroke-linejoin="round"/>' +
      '<path d="M32 8.5v11" stroke="#B9831A" stroke-width="2" stroke-linecap="round"/>' +
      '<rect x="7.5" y="22.5" width="49" height="5.5" rx="2.75" fill="#F7C748" stroke="#B9831A" stroke-width="2"/>' +
      '<g class="tj-olhos"><ellipse cx="24" cy="37" rx="4.3" ry="4.9" fill="#fff"/><ellipse cx="40" cy="37" rx="4.3" ry="4.9" fill="#fff"/>' +
      '<circle class="tj-pu" cx="24.7" cy="37.7" r="2.2" fill="#1e3f58"/><circle class="tj-pu" cx="40.7" cy="37.7" r="2.2" fill="#1e3f58"/></g>' +
      '<circle cx="16.5" cy="44" r="2.3" fill="#F3AD92" opacity=".85"/><circle cx="47.5" cy="44" r="2.3" fill="#F3AD92" opacity=".85"/>' +
      '<path class="tj-sor" d="M26.5 45.5q5.5 5 11 0" fill="none" stroke="#5a2412" stroke-width="2.2" stroke-linecap="round"/>' +
      '<ellipse class="tj-boca" cx="32" cy="47" rx="4.4" ry="3.3" fill="#5a2412"/></svg></span>';
  }
  function legenda(t) { var g = document.getElementById("tj-leg"); if (g) g.textContent = t || FRASE[ESTADO] || ""; }
  function estado(s) {
    ESTADO = s; var l = document.querySelectorAll(".tj-av");
    for (var i = 0; i < l.length; i++) l[i].setAttribute("data-e", s);
    legenda("");
  }

  /* ------------------------------ voz ------------------------------ */
  function vozLigada() { if (CONVERSA) return true; try { return localStorage.getItem(K_VOZ) === "1"; } catch (x) { return false; } }
  /* FALA guarda o que ele está dizendo agora: serve para o rosto (boca mexendo) e para a conversa saber separar a
     voz da pessoa do eco da própria voz dele saindo na caixa de som. */
  var FALA = { ativa: false, palavras: null, fim: 0, n: 0 };
  function pararFala() {
    FALA.n++; var estava = FALA.ativa; FALA.ativa = false;
    try { window.speechSynthesis && window.speechSynthesis.cancel(); } catch (x) {}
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
  function textoFalado(t) {
    return String(t).replace(/```[\s\S]*?```/g, " ").replace(/\[([^\]]+)\]\([^)]*\)/g, "$1").replace(/https?:\/\/\S+/g, " ")
      .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, "").replace(/[*_#`>|]/g, "")
      .replace(/^\s*[-•–]\s+/gm, "").replace(/R\$\s*/g, "R$ ")
      .replace(/(R\$ \d{1,3}(?:\.\d{3})+),\d{2}\b/g, "$1")                                   /* 404.154,38 → sem os centavos */
      .replace(/\b[oO]r[çc]ado\s*[x×]\s*[rR]ealizado\b/g, "orçado e realizado").replace(/(\d)\s*[x×]\s*(\d)/g, "$1 por $2")
      .replace(/\bQD\.?\s*(?=\d)/g, "quadra ").replace(/\bLT\.?\s*(?=\d)/g, "lote ").replace(/\bn[ºo°]\s*(?=\d)/gi, "número ")
      .replace(/m²/g, " metros quadrados").replace(/\bp\.\s*ex\./gi, "por exemplo").replace(/\betc\./gi, "etcétera")
      .replace(/\s*[—–]\s*/g, ", ").replace(/\s*\(([^)]{1,60})\)/g, ", $1,").replace(/\s*\/\s*/g, " ou ")
      .replace(/\s*\n+\s*/g, ". ").replace(/\.\s*\./g, ".").replace(/:\s*\./g, ":").replace(/,\s*([.,;:!?])/g, "$1").replace(/\s{2,}/g, " ").trim().slice(0, 3000);
  }
  function palavras(t) { var o = {}; norm(t).split(" ").forEach(function (w) { if (w) o[w] = 1; }); return o; }
  function falar(t) {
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
    var meu = ++FALA.n; FALA.ativa = true; FALA.palavras = palavras(txt); estado("falando");
    var acabou = function () { if (meu !== FALA.n) return; FALA.ativa = false; FALA.fim = Date.now(); estado(CONVERSA ? "ouvindo" : "parado"); };
    partes.forEach(function (p, i) {
      var u = new SpeechSynthesisUtterance(p.trim()); u.lang = (v && v.lang) || "pt-BR"; u.rate = natural ? 1.03 : 1; u.pitch = 1; u.volume = 1;
      if (v) u.voice = v;
      if (i === partes.length - 1) { u.onend = acabou; u.onerror = acabou; }
      window.speechSynthesis.speak(u);
    });
  }
  function ouvir() {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition, bt = document.getElementById("tj-mic");
    if (CONVERSA) { conversa(false); return; }
    if (!R) { bolha("erro", "Este navegador não entende voz. Use o Chrome ou o Edge, ou digite."); return; }
    if (falando) { try { falando.stop(); } catch (x) {} return; }
    var r = new R(); r.lang = "pt-BR"; r.interimResults = true; r.continuous = false; falando = r;
    var cx = document.getElementById("tj-tx"), fim = "";
    bt.classList.add("on"); pararFala(); estado("ouvindo");
    r.onresult = function (ev) { var t = ""; for (var i = 0; i < ev.results.length; i++) { t += ev.results[i][0].transcript; if (ev.results[i].isFinal) fim = t; } cx.value = t; };
    r.onerror = function (ev) { if (ev.error === "not-allowed" || ev.error === "service-not-allowed") bolha("erro", "O navegador bloqueou o microfone. Libere o microfone para o portal no cadeado ao lado do endereço."); };
    r.onend = function () { falando = null; bt.classList.remove("on"); if (!ocupado && !CONVERSA) estado("parado"); var t = (fim || cx.value).trim(); if (t) { cx.value = ""; enviar(t); } };
    try { r.start(); } catch (x) { falando = null; bt.classList.remove("on"); estado("parado"); }
  }

  /* ------------------------------ conversa por voz ------------------------------ */
  /* 24/12/2026 (dono: "se eu ligar o modo de conversa quero que seja dinâmico, podendo interromper ele e sem
     precisar ficar clicando para falar"). Com a conversa ligada o microfone fica aberto: a pessoa fala, ele
     espera uma pausa curta, responde em voz alta e volta a ouvir sozinho. Falou por cima → ele se cala e ouve.
     COMO ELE SABE QUE É A PESSOA E NÃO O ECO: o microfone também escuta a caixa de som. Tudo o que for ouvido
     enquanto ele fala é comparado com o texto que ele está dizendo; só palavra que NÃO está nesse texto conta
     como interrupção (ou "pare", "espera", "chega", "Tijolinho"). Com fone de ouvido não há eco e fica perfeito.
     O microfone fecha sozinho: ao encerrar, ao fechar o painel, ao sair da aba ou após 3 minutos de silêncio. */
  var CONVERSA = false, REC = null, CV = { buf: "", t: null, ultimo: 0, vigia: null, erro: 0 };
  var PARE = { PARA: 1, PARE: 1, PERA: 1, ESPERA: 1, ESPERE: 1, CHEGA: 1, SILENCIO: 1, TIJOLINHO: 1, CALMA: 1 };
  var TCHAU = { "ENCERRAR CONVERSA": 1, "ENCERRA CONVERSA": 1, "ENCERRAR A CONVERSA": 1, "FIM DA CONVERSA": 1, "TCHAU TIJOLINHO": 1, "PODE ENCERRAR": 1 };
  function soComando(t) { var w = norm(t).split(" ").filter(Boolean); return !w.length || w.every(function (x) { return PARE[x] || x.length < 3; }); }
  function interrompe(t) {
    var w = norm(t).split(" ").filter(Boolean), dito = FALA.palavras || {};
    var fora = w.filter(function (x) { return x.length >= 3 && !dito[x]; });
    return fora.some(function (x) { return PARE[x]; }) || (fora.length >= 2 && fora.length >= w.length * 0.4);
  }
  function cvMandar() {
    var t = CV.buf.trim(); CV.buf = "";
    t = t.replace(/^(?:(?:para|pare|pera|espera|espere|chega|calma|tijolinho)[\s,.!]+)+/i, "").trim();   /* "espera, quero saber…" → "quero saber…" */
    if (!t || !CONVERSA || ocupado) return;
    if (TCHAU[norm(t)]) { conversa(false); return; }
    var oi = document.getElementById("tj-oi"); if (oi) oi.remove();
    enviar(t);
  }
  function cvResultado(ev) {
    for (var i = ev.resultIndex; i < ev.results.length; i++) {
      var r = ev.results[i], t = String(r[0].transcript || "").trim(); if (!t) continue;
      if (ocupado) continue;                                               /* pensando: ainda não escuta */
      if (FALA.ativa || Date.now() - FALA.fim < 900) {
        if (!interrompe(t)) continue;                                      /* é o eco da voz dele */
        pararFala(); FALA.fim = 0; FALA.palavras = null;                   /* a pessoa falou por cima: cala e ouve */
      }
      CV.ultimo = Date.now(); legenda(soComando(t) ? "" : "“" + t + "”");
      clearTimeout(CV.t);
      if (r.isFinal) { if (!soComando(t)) CV.buf += (CV.buf ? " " : "") + t; CV.t = setTimeout(cvMandar, 900); }
    }
  }
  function cvLigarRec() {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition; if (!R || !CONVERSA || REC) return;
    var r = new R(); r.lang = "pt-BR"; r.interimResults = true; r.continuous = true; REC = r;
    r.onresult = cvResultado;
    r.onerror = function (ev) {
      if (ev.error === "not-allowed" || ev.error === "service-not-allowed") { bolha("erro", "O navegador bloqueou o microfone. Libere o microfone para o portal no cadeado ao lado do endereço."); conversa(false); }
      else if (ev.error !== "no-speech" && ev.error !== "aborted") CV.erro++;
    };
    r.onend = function () {                                                /* o navegador encerra a escuta de tempos em tempos: religa */
      if (REC !== r) return; REC = null; if (!CONVERSA) return;
      if (CV.erro > 5) { bolha("erro", "O reconhecimento de voz parou de responder. Ligue a conversa de novo."); conversa(false); return; }
      setTimeout(cvLigarRec, 250);
    };
    try { r.start(); } catch (x) { REC = null; }
  }
  function conversa(on) {
    var R = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (on && !R) { bolha("erro", "Este navegador não tem conversa por voz. Use o Chrome ou o Edge."); return; }
    if (!!on === CONVERSA) return;
    CONVERSA = !!on; CV.buf = ""; CV.erro = 0; CV.ultimo = Date.now(); clearTimeout(CV.t); clearInterval(CV.vigia);
    var p = document.getElementById("tj-pn"), b = document.getElementById("tj-cv");
    if (p) p.classList.toggle("cv", CONVERSA);
    if (b) { b.classList.toggle("on", CONVERSA); b.setAttribute("aria-pressed", CONVERSA ? "true" : "false"); }
    if (CONVERSA) {
      if (falando) { try { falando.stop(); } catch (x) {} }
      if (!ocupado && !FALA.ativa) estado("ouvindo");
      cvLigarRec();
      CV.vigia = setInterval(function () {
        if (!ocupado && !FALA.ativa && Date.now() - Math.max(CV.ultimo, FALA.fim) > 180000) { conversa(false); bolha("feito", "Conversa por voz encerrada: 3 minutos sem ninguém falar.", { efemero: true }); }
      }, 15000);
    } else {
      var r = REC; REC = null; if (r) { try { r.abort(); } catch (x) {} }
      pararFala(); if (!ocupado) estado("parado");
    }
    var c = document.getElementById("tj-msgs"); if (c) c.scrollTop = c.scrollHeight;
  }
  document.addEventListener("visibilitychange", function () { if (document.hidden && CONVERSA) conversa(false); });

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
    else if (v.t === "feito") { d.className = "tj-b tj-ok"; d.textContent = v.x; }
    return d;
  }
  function bolha(t, x, o) {
    var v = { t: t, x: x, o: o || null, efemero: !!(o && o.efemero) }; VISTA.push(v);
    var c = document.getElementById("tj-msgs"); if (c) { c.appendChild(desenhar(v)); c.scrollTop = c.scrollHeight; }
  }
  function status(t) { var s = document.getElementById("tj-st"); if (s) { s.textContent = t; s.style.display = t ? "block" : "none"; var c = document.getElementById("tj-msgs"); if (c) c.scrollTop = c.scrollHeight; } var b = document.getElementById("tj-env"); if (b) b.disabled = !!t; if (t && CONVERSA) legenda(t); }
  function cartaoBaixa(b) {
    var c = document.getElementById("tj-msgs"); if (!c) return;
    var d = document.createElement("div"); d.className = "tj-b tj-cd";
    d.innerHTML = "<b>Confirmar alteração?</b><div class='tj-cl'><span>Planilha</span>" + e(b.planilha === "vendas" ? "Vendas" : "Documentos") + "</div><div class='tj-cl'><span>Lote</span>" + e(b.titulo) + "</div><div class='tj-cl'><span>Coluna</span>" + e(b.coluna) +
      "</div><div class='tj-cl'><span>Hoje está</span>" + e(b.atual) + "</div><div class='tj-cl'><span>Vai ficar</span><b>" + e(b.mostra === "" ? "(vazio)" : b.mostra) + "</b></div><div class='tj-ca'><button type='button' class='tj-bt p'>Confirmar</button><button type='button' class='tj-bt'>Cancelar</button></div>";
    var bs = d.querySelectorAll("button"), feito = false;
    bs[1].addEventListener("click", function () { if (feito) return; feito = true; d.querySelector(".tj-ca").innerHTML = "<i>Cancelado. Nada foi alterado.</i>"; });
    bs[0].addEventListener("click", async function () {
      if (feito) return; feito = true; d.querySelector(".tj-ca").innerHTML = "<i>Gravando…</i>";
      var r; try {
        var pl = { action: b.planilha === "vendas" ? "updateVenda" : "docUpdate", pageId: b.id, prop: b.coluna, tipo: b.tipo, valor: b.valor };
        r = typeof escrever === "function" ? await escrever(pl, "Tijolinho: " + b.coluna) : await chamar(pl, 60000);
      } catch (x) { r = { ok: false, erro: String(x.message || x) }; }
      if (r && r.ok) { d.querySelector(".tj-ca").innerHTML = "<i>✓ Gravado" + (r.pendente || r.offline ? " (vai subir quando a internet voltar)" : "") + ".</i>"; delete _c.v; delete _c.d; VISTA.push({ t: "feito", x: "✓ " + b.coluna + " = " + b.mostra + " em " + b.titulo }); salvar(); }
      else d.querySelector(".tj-ca").innerHTML = "<i class='tj-x'>Não gravou: " + e(String((r && r.erro) || "erro").slice(0, 120)) + "</i>";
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
      ".tj-cd{align-self:stretch;max-width:100%;background:var(--sup,#fff);border:2px solid #2a9d5c}.tj-cl{display:flex;gap:8px;margin-top:5px;font-size:14px}.tj-cl span{flex:0 0 82px;color:var(--text3,#5a8099);font-size:12.5px;padding-top:1px}.tj-ca{display:flex;gap:8px;margin-top:10px;flex-wrap:wrap}.tj-x{color:#c0392b}" +
      ".tj-bt{min-height:44px;padding:9px 16px;border-radius:10px;border:1px solid var(--border,#b8d0da);background:var(--sup,#fff);color:var(--text,#1a3347);font:600 14.5px Inter,system-ui,sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;margin-top:6px}.tj-bt.p{background:#2a9d5c;border-color:#2a9d5c;color:#fff;flex:1}.tj-ca .tj-bt{margin-top:0}" +
      "#tj-st{display:none;padding:4px 14px;font-size:13px;color:var(--text3,#5a8099);background:var(--bg2,#F5F9FA)}" +
      ".tj-sug{display:flex;gap:6px;flex-wrap:wrap;margin-top:4px}.tj-sug button{min-height:40px;padding:7px 12px;border-radius:999px;border:1px solid var(--border,#b8d0da);background:var(--sup,#fff);color:var(--text,#1a3347);font:500 13.5px Inter,system-ui,sans-serif;cursor:pointer;text-align:left}" +
      ".tj-pe{display:flex;gap:6px;align-items:flex-end;padding:8px;border-top:1px solid var(--border2,#d0e4ec);background:var(--sup,#fff)}#tj-tx{flex:1;min-width:0;min-height:44px;max-height:120px;resize:none;border:1px solid var(--border,#b8d0da);border-radius:12px;padding:10px 12px;font:16px Inter,system-ui,sans-serif;background:var(--bg2,#F5F9FA);color:var(--text,#1a3347)}" +
      ".tj-pe .tj-ic{color:#295778;background:var(--bg3,#dceaef);flex:0 0 44px}.tj-pe .tj-ic.on{background:#c0392b;color:#fff;animation:tjp 1s infinite}#tj-env{background:#295778;color:#fff}#tj-env:disabled{opacity:.5}@keyframes tjp{50%{opacity:.55}}" +
      ".tj-av{display:inline-block;flex:0 0 auto;line-height:0;position:relative}.tj-av svg{display:block;overflow:visible}" +
      ".tj-olhos,.tj-boca,.tj-pu{transform-box:fill-box;transform-origin:center}.tj-olhos{animation:tjpisca 4.6s infinite}.tj-boca{display:none}" +
      ".tj-av[data-e=falando] .tj-boca{display:block;animation:tjfala .32s infinite alternate ease-in-out}.tj-av[data-e=falando] .tj-sor{display:none}" +
      ".tj-av[data-e=pensando] .tj-pu{transform:translate(0,-1.6px)}.tj-av[data-e=pensando] svg{animation:tjpensa 1.3s infinite ease-in-out}" +
      ".tj-av[data-e=ouvindo]:after{content:'';position:absolute;inset:-5%;border-radius:50%;border:3px solid #8FDCD2;animation:tjouve 1.5s infinite ease-out;pointer-events:none}" +
      "@keyframes tjpisca{0%,93%,100%{transform:scaleY(1)}96%{transform:scaleY(.08)}}@keyframes tjfala{from{transform:scaleY(.2)}to{transform:scaleY(1.15)}}" +
      "@keyframes tjpensa{50%{transform:translateY(-3%) rotate(-4deg)}}@keyframes tjouve{from{transform:scale(.86);opacity:.95}to{transform:scale(1.22);opacity:0}}" +
      "#tj-pal{display:none;flex-direction:column;align-items:center;gap:6px;padding:16px 12px 10px;background:linear-gradient(#295778,#1e3f58);color:#fff;text-align:center}#tj-pn.cv #tj-pal{display:flex}" +
      "#tj-leg{min-height:40px;max-height:60px;overflow:hidden;font-size:14.5px;line-height:1.35;max-width:100%;overflow-wrap:anywhere}#tj-pal .tj-bt{margin-top:0;background:transparent;color:#fff;border-color:rgba(255,255,255,.55)}" +
      "#tj-pal small{font-size:11.5px;opacity:.8}@media(max-height:560px){#tj-pal .tj-av{width:64px!important;height:64px!important}#tj-pal small{display:none}}" +
      "@media(prefers-reduced-motion:reduce){.tj-av svg,.tj-av svg *,.tj-av:after{animation:none!important}}" +
      "@media(max-width:480px){#tj-pn{right:0;bottom:0;width:100vw;height:100dvh;border-radius:0;border:0}}@media print{#tj-fab,#tj-pn{display:none!important}}";
    document.head.appendChild(s);
  }
  function abrir(on) {
    var p = document.getElementById("tj-pn"), f = document.getElementById("tj-fab"); if (!p) return;
    p.classList.toggle("on", on); f.style.display = on ? "none" : "flex";
    try { sessionStorage.setItem(K_ABERTO, on ? "1" : "0"); } catch (x) {}
    if (on) { var c = document.getElementById("tj-msgs"); c.scrollTop = c.scrollHeight; if (window.innerWidth > 700) document.getElementById("tj-tx").focus(); } else { conversa(false); pararFala(); }
  }
  function boasVindas() {
    var c = document.getElementById("tj-msgs"), d = document.createElement("div"); d.className = "tj-b tj-tj"; d.id = "tj-oi";
    d.innerHTML = "Oi! Eu sou o <b>" + NOME + "</b>. Pergunte por texto, pelo microfone, ou toque em 🎧 para <b>conversar por voz</b> sem clicar. Por exemplo:<div class='tj-sug'></div>";
    ["Qual a situação do lote … ?", "Como está o orçado x realizado da obra … ?", "Como faço para … ? (manuais dos Processos)", "Algum robô falhou hoje?"].forEach(function (t) {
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
    p.innerHTML = '<div class="tj-cab">' + avatar(36) + '<b>' + NOME + '<small>assistente do portal · em teste</small></b>' +
      '<button type="button" class="tj-ic" id="tj-cv" title="Conversa por voz: fale sem clicar e interrompa quando quiser" aria-label="Conversa por voz" aria-pressed="false">🎧</button>' +
      '<button type="button" class="tj-ic" id="tj-voz" title="Ler as respostas em voz alta" aria-label="Ler as respostas em voz alta">🔊</button>' +
      '<button type="button" class="tj-ic" id="tj-novo" title="Nova conversa" aria-label="Nova conversa">🗑</button>' +
      '<button type="button" class="tj-ic" id="tj-fx" title="Fechar" aria-label="Fechar">✕</button></div>' +
      '<div id="tj-pal">' + avatar(92) + '<div id="tj-leg" aria-live="polite"></div><button type="button" class="tj-bt" id="tj-cvx">Encerrar conversa</button><small>Microfone aberto. Fale por cima para interromper. Com fone fica melhor.</small></div>' +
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
    vz.addEventListener("click", function () { var on = !vozLigada(); try { localStorage.setItem(K_VOZ, on ? "1" : "0"); } catch (x) {} vz.classList.toggle("on", on); if (!on && !CONVERSA) pararFala(); });
    document.getElementById("tj-mic").addEventListener("click", ouvir);
    document.getElementById("tj-cv").addEventListener("click", function () { conversa(!CONVERSA); });
    document.getElementById("tj-cvx").addEventListener("click", function () { conversa(false); });
    var tx = document.getElementById("tj-tx");
    function mandar() { var t = tx.value; if (!t.trim() || ocupado) return; tx.value = ""; tx.style.height = ""; var oi = document.getElementById("tj-oi"); if (oi) oi.remove(); enviar(t); }
    document.getElementById("tj-env").addEventListener("click", mandar);
    tx.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && !ev.shiftKey && !ev.isComposing) { ev.preventDefault(); mandar(); } if (ev.key === "Escape") abrir(false); });
    tx.addEventListener("input", function () { tx.style.height = ""; tx.style.height = Math.min(120, tx.scrollHeight) + "px"; });
    try { if (sessionStorage.getItem(K_ABERTO) === "1" && window.innerWidth > 700) abrir(true); } catch (x) {}
  }
  async function liberado() {
    try { var g = JSON.parse(sessionStorage.getItem(K_LIG) || "null"); if (g && Date.now() - g.em < 600000) return g.on; } catch (x) {}
    var on = false;
    try { var r = await fetch("/api/acoes/ligadas", { headers: { "X-Sessao": tok() }, cache: "no-store" }); if (r.ok) { var j = await r.json(); on = !!(j && j.ok && (j.acoes || []).indexOf("tijolinho") >= 0); } else return false; } catch (x) { return false; }
    try { sessionStorage.setItem(K_LIG, JSON.stringify({ em: Date.now(), on: on })); } catch (x) {}
    return on;
  }
  function iniciar() {
    if (typeof sessao !== "function" || typeof chamar !== "function" || !tok()) return;
    if (window.top !== window.self) return;                       // não aparece dentro de quadro embutido
    liberado().then(function (on) { if (on) montar(); });
  }
  window.tijolinhoAbrir = function () { abrir(true); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(iniciar, 900); }); else setTimeout(iniciar, 900);
})();
