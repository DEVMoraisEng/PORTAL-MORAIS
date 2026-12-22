/* metas-calc.js · PORTAL-MORAIS — 11/12/2026 (etapa 1) · 18/12/2026 (etapa 2: projetos) · 22/12/2026 (etapa 3)
 * ---------------------------------------------------------------------------
 * As CONTAS do Book de Metas, iguais às fórmulas do Excel da consultoria
 * (abas PLANEJAMENTO, RESULTADOS, BOOK DE METAS e VISÃO GERAL), e a LEITURA do
 * arquivo .xlsm (pela biblioteca SheetJS, carregada só na hora de importar).
 * Sem nada de tela aqui: a página metas-projetos.html chama estas funções.
 * Regras escritas em CONTEXTOS/METAS E PROJETOS ANUAIS/04-regras-de-calculo.md.
 */
(function (G) {
  "use strict";
  const MESES = ["JAN","FEV","MAR","ABR","MAI","JUN","JUL","AGO","SET","OUT","NOV","DEZ"];
  const num = v => (typeof v === "number" && isFinite(v)) ? v : null;

  /* Acumulado de JAN até o mês (1..12) pela regra da meta — PLANEJAMENTO!U, RESULTADOS!V,
     BOOK DE METAS!AB/AC. Devolve null quando não há número nenhum na faixa. */
  function acumular(serie, ateMes, regra) {
    const faixa = (serie || []).slice(0, ateMes).map(num).filter(v => v !== null);
    if (!faixa.length) return null;
    if (regra === "Soma") return faixa.reduce((a, b) => a + b, 0);
    if (regra === "Média") return faixa.reduce((a, b) => a + b, 0) / faixa.length;
    if (regra === "Último valor") {
      const s = (serie || []).slice(0, ateMes);
      for (let i = s.length - 1; i >= 0; i--) if (num(s[i]) !== null) return s[i];
    }
    return null;
  }

  /* Atingimento — BOOK DE METAS!AD/AE. Sem teto (passa de 100%). */
  function atingimento(meta, real, polaridade) {
    if (num(meta) === null || num(real) === null || !polaridade) return null;
    const p = String(polaridade).slice(0, 5);
    if (p === "Maior") return meta === 0 ? (real >= 0 ? 1 : 0) : real / meta;
    if (p === "Menor") return real === 0 ? 1 : meta / real;
    return null;
  }

  /* Pesos de uma pessoa: os do Book; se NENHUMA meta ativa tiver peso, peso igual
     (decidido em 11/12/26: "dividir igual" até a consultoria mandar). Se só algumas
     tiverem, vale o que está escrito e o resto conta 0 (igual ao Excel). */
  function pesosDe(metasDaPessoa) {
    const ativas = metasDaPessoa.filter(m => m.status !== "Inativo");
    const algum = ativas.some(m => num(m.peso) !== null);
    const out = {};
    ativas.forEach(m => { out[m.id] = algum ? (num(m.peso) || 0) : 1 / ativas.length; });
    return { pesos: out, provisorio: !algum && ativas.length > 0, soma: Object.values(out).reduce((a, b) => a + b, 0) };
  }

  /* Uma meta num mês: o que aparece no painel BOOK DE METAS. */
  function resumoMeta(meta, plano, real, mes) {
    const metaMes = num((plano || [])[mes - 1]);
    const realMes = num((real || [])[mes - 1]);
    const metaAcum = acumular(plano, mes, meta.acumulacao);
    const realAcum = acumular(real, mes, meta.acumulacao);
    const atMes = atingimento(metaMes, realMes, meta.polaridade);
    const atAcum = atingimento(metaAcum, realAcum, meta.polaridade);
    let situacao;
    if (metaAcum === null) situacao = "SEM_PLANO";
    else if (realAcum === null) situacao = "PENDENTE";
    else situacao = atAcum >= 1 ? "ATINGIDA" : "ABAIXO";
    return { metaMes, realMes, metaAcum, realAcum, atMes, atAcum, situacao };
  }

  /* Uma pessoa num mês: VISÃO GERAL (ponderado só quando TODAS as metas têm atingimento). */
  function resumoPessoa(metasDaPessoa, valores, mes) {
    const { pesos, provisorio, soma } = pesosDe(metasDaPessoa);
    const ativas = metasDaPessoa.filter(m => m.status !== "Inativo");
    let pondMes = 0, pondAcum = 0, completoMes = true, completoAcum = true, atingidas = 0, abaixo = 0;
    const linhas = ativas.map(m => {
      const v = valores[m.id] || {};
      const r = resumoMeta(m, v.plano, v.real, mes);
      if (r.atMes === null) completoMes = false; else pondMes += pesos[m.id] * r.atMes;
      if (r.atAcum === null) completoAcum = false; else { pondAcum += pesos[m.id] * r.atAcum; if (r.atAcum >= 1) atingidas++; else abaixo++; }
      return Object.assign({ meta: m, peso: pesos[m.id] }, r);
    });
    const atMes = ativas.length && completoMes ? pondMes : null;
    const atAcum = ativas.length && completoAcum ? pondAcum : null;
    return { linhas, total: ativas.length, atMes, atAcum, atingidas, abaixo, provisorio, somaPesos: soma,
             status: atAcum === null ? "PENDENTE" : (atAcum >= 1 ? "NA_META" : "ABAIXO") };
  }

  /* PLANEJAMENTO!W e RESULTADOS!W */
  function statusPlanejamento(meta, plano) {
    const n = (plano || []).filter(v => num(v) !== null).length;
    if (n < 12) return "INCOMPLETO";
    const anual = acumular(plano, 12, meta.acumulacao);
    if (num(meta.meta_anual) === null) return "REVISAR";
    return Math.round((anual - meta.meta_anual) * 1e4) === 0 ? "OK" : "REVISAR";
  }
  function statusLancamento(real) {
    const s = real || [];
    let qtd = 0, ult = 0;
    for (let i = 0; i < 12; i++) if (num(s[i]) !== null) { qtd++; ult = i + 1; }
    if (qtd === 0) return "SEM_LANCAMENTO";
    if (qtd === 12) return "CONCLUIDO";
    return qtd === ult ? "EM_ANDAMENTO" : "REVISAR";
  }

  /* Formatação pela UNIDADE da meta (mesmas regras do TEXT() do BOOK DE METAS). */
  function fmt(v, unidade) {
    if (num(v) === null) return "—";
    const br = (x, d) => x.toLocaleString("pt-BR", { minimumFractionDigits: d, maximumFractionDigits: d });
    switch (unidade) {
      case "R$": return "R$ " + br(v, 2);
      case "%": return br(v * 100, 1) + "%";
      case "Quantidade": return br(v, 0);
      case "Dias": return br(v, 1) + " dias";
      case "Horas": return br(v, 1) + " h";
      default: return br(v, Number.isInteger(v) ? 0 : 2);
    }
  }
  const pct = v => num(v) === null ? "—" : (v * 100).toLocaleString("pt-BR", { maximumFractionDigits: 1 }) + "%";

  /* ========================== LEITURA DO EXCEL ==========================
   * Recebe o workbook do SheetJS (XLSX.read). Lê só células de ENTRADA (as
   * fórmulas do arquivo nem sempre vêm calculadas). Devolve os dados e uma
   * lista de avisos para mostrar antes de gravar. */
  function lerBook(wb) {
    const avisos = [], erros = [];
    const aba = nome => {
      const k = Object.keys(wb.Sheets).find(s => s.normalize("NFC").toUpperCase() === nome);
      return k ? wb.Sheets[k] : null;
    };
    const cel = (ws, ref) => { const c = ws && ws[ref]; if (!c) return null; return c.v === undefined ? null : c.v; };
    const txt = v => v === null || v === undefined ? null : (String(v).trim() || null);
    const ymd = v => {
      if (v instanceof Date && !isNaN(v)) return v.getFullYear() + "-" + String(v.getMonth() + 1).padStart(2, "0") + "-" + String(v.getDate()).padStart(2, "0");
      if (typeof v === "number") { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10); }
      return null;
    };

    for (const n of ["CONFIGURAÇÕES", "CADASTROS", "CADASTRO DE METAS", "PLANEJAMENTO", "RESULTADOS"]) {
      if (!aba(n)) erros.push("Falta a aba " + n + " — este arquivo não parece um Book de Metas.");
    }
    if (erros.length) return { ok: false, erros, avisos };

    const C = aba("CONFIGURAÇÕES");
    const configuracoes = {
      razao_social: txt(cel(C, "E8")), nome: txt(cel(C, "E9")), cnpj: txt(cel(C, "E10")), ano: cel(C, "E11"),
      versao: txt(cel(C, "E14")), criado: ymd(cel(C, "E15")), atualizado: ymd(cel(C, "E16")),
      elaborado_por: txt(cel(C, "E17")), responsavel_interno: txt(cel(C, "E20")),
      cargo_responsavel: txt(cel(C, "E21")), email_responsavel: txt(cel(C, "E22")), status_ciclo: txt(cel(C, "E23"))
    };
    const ano = parseInt(configuracoes.ano, 10);
    if (!ano) { erros.push("O ANO DE REFERÊNCIA (aba CONFIGURAÇÕES, E11) está vazio."); return { ok: false, erros, avisos }; }
    configuracoes.ano = ano;
    if (/^\[.*\]$/.test(configuracoes.responsavel_interno || "")) configuracoes.responsavel_interno = null;
    if (/^\[.*\]$/.test(configuracoes.cargo_responsavel || "")) configuracoes.cargo_responsavel = null;
    if (/^\[.*\]$/.test(configuracoes.email_responsavel || "")) configuracoes.email_responsavel = null;

    const K = aba("CADASTROS"), areas = [], responsaveis = [];
    for (let r = 9; r <= 108; r++) {
      const area = txt(cel(K, "C" + r));
      if (area) areas.push({ id: txt(cel(K, "B" + r)), area, status: txt(cel(K, "D" + r)) || "Ativo", ordem: cel(K, "E" + r) });
      const nome = txt(cel(K, "H" + r));
      if (nome) responsaveis.push({ id: txt(cel(K, "G" + r)), nome, cargo: txt(cel(K, "I" + r)), area: txt(cel(K, "J" + r)),
                                    email: txt(cel(K, "K" + r)), status: txt(cel(K, "L" + r)) || "Ativo", ordem: cel(K, "M" + r) });
    }

    const M = aba("CADASTRO DE METAS"), metas = [], vistos = {};
    for (let r = 9; r <= 563; r++) {
      const indicador = txt(cel(M, "E" + r));
      const id = txt(cel(M, "B" + r));
      if (!indicador && !id) continue;
      if (!id || !indicador) { avisos.push("Linha " + r + " do CADASTRO DE METAS está incompleta (sem ID ou sem indicador) e ficou de fora."); continue; }
      if (vistos[id]) { avisos.push("ID " + id + " repetido no CADASTRO DE METAS (linha " + r + ") — ficou só o primeiro."); continue; }
      vistos[id] = 1;
      const proj = indicador.match(/\b(P\d{2})\b/);
      metas.push({
        id, area: txt(cel(M, "C" + r)), responsavel: txt(cel(M, "D" + r)), indicador, criterio: txt(cel(M, "F" + r)),
        unidade: txt(cel(M, "G" + r)), polaridade: txt(cel(M, "H" + r)), acumulacao: txt(cel(M, "I" + r)),
        meta_anual: num(cel(M, "J" + r)), peso: num(cel(M, "K" + r)), status: txt(cel(M, "L" + r)) || "Ativo",
        ordem: num(cel(M, "M" + r)) || metas.length + 1,
        projeto: proj ? proj[1] : null, so_minhas: !!(proj && /sob sua responsabilidade/i.test(indicador)), linha_excel: r
      });
    }

    const serie = nomeAba => {
      const ws = aba(nomeAba), out = {};
      for (let r = 9; r <= 563; r++) {
        const id = txt(cel(ws, "B" + r)); if (!id) continue;
        const v = []; let algum = false;
        for (let c = 0; c < 12; c++) { const x = num(cel(ws, String.fromCharCode(73 + c) + r)); v.push(x); if (x !== null) algum = true; }  // I..T
        if (out[id]) { if (algum) avisos.push("ID " + id + " aparece duas vezes na aba " + nomeAba + " — valeu a primeira linha."); continue; }
        out[id] = v;
      }
      return out;
    };
    const plano = serie("PLANEJAMENTO"), real = serie("RESULTADOS");

    /* avisos de conteúdo (os mesmos furos do 06-problemas-nas-planilhas.md) */
    const ativas = metas.filter(m => m.status !== "Inativo");
    const nomesResp = new Set(responsaveis.map(r => r.nome));
    const semResp = [...new Set(ativas.filter(m => !nomesResp.has(m.responsavel)).map(m => m.responsavel || "(vazio)"))];
    if (semResp.length) avisos.push("Responsáveis nas metas que não estão nos CADASTROS: " + semResp.join(", ") + ".");
    if (ativas.length && ativas.every(m => m.peso === null)) avisos.push("Nenhuma meta tem PESO. O portal vai usar peso igual entre as metas de cada pessoa (provisório) até alguém preencher.");
    else {
      const porPessoa = {};
      ativas.forEach(m => { (porPessoa[m.responsavel] = porPessoa[m.responsavel] || []).push(m); });
      const ruins = Object.keys(porPessoa).filter(p => porPessoa[p].some(m => m.peso !== null) && Math.abs(porPessoa[p].reduce((a, m) => a + (m.peso || 0), 0) - 1) > 1e-4);
      if (ruins.length) avisos.push("Pesos que não somam 100%: " + ruins.join(", ") + ".");
    }
    const semAnual = ativas.filter(m => m.meta_anual === null).map(m => m.id);
    if (semAnual.length) avisos.push("Metas sem META ANUAL: " + semAnual.join(", ") + ".");
    const comPlano = ativas.filter(m => (plano[m.id] || []).some(v => v !== null)).length;
    if (!comPlano) avisos.push("O PLANEJAMENTO mensal está vazio: sem meta do mês, o avanço aparece como \"sem planejamento\".");
    else if (comPlano < ativas.length) avisos.push((ativas.length - comPlano) + " metas sem planejamento mensal.");
    const foraPlano = ativas.filter(m => !plano[m.id]).map(m => m.id);
    if (foraPlano.length && foraPlano.length < ativas.length) avisos.push("Metas que nem aparecem na aba PLANEJAMENTO: " + foraPlano.join(", ") + ".");
    const lista = (v, l) => v && l.indexOf(v) < 0;
    const fora = ativas.filter(m => lista(m.unidade, ["R$","%","Quantidade","Dias","Horas","Pontos","Índice"]) || lista(m.polaridade, ["Maior ou igual é melhor","Menor ou igual é melhor"]) || lista(m.acumulacao, ["Soma","Média","Último valor"])).map(m => m.id);
    if (fora.length) avisos.push("Unidade, polaridade ou acumulação fora da lista do Book em: " + fora.join(", ") + ".");

    return { ok: true, erros, avisos, dados: { configuracoes, areas, responsaveis, metas, plano, real } };
  }

  /* ======================= PROJETOS (etapa 2, 18/12/26) =======================
   * Contas do Cronograma do "Gerenciador de Projetos" (04-regras-de-calculo.md):
   * término plano = início + duração; peso = duração / soma das durações;
   * evolução = % × peso. Datas sempre "AAAA-MM-DD" (texto compara certo). */
  function somaDias(ymd, dias) {
    if (!ymd || num(dias) === null) return null;
    const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + Math.round(dias));
    return d.toISOString().slice(0, 10);
  }
  function fimDoMes(ano, mes) { return new Date(Date.UTC(ano, mes, 0)).toISOString().slice(0, 10); }
  const pctDe = a => { const p = num(a.pct === null || a.pct === undefined ? null : Number(a.pct)); return p === null ? 0 : p; };
  const durDe = a => { const d = num(a.duracao === null || a.duracao === undefined ? null : Number(a.duracao)); return d === null ? 0 : Math.max(0, d); };

  /* Status do Cronograma (coluna W), com "a iniciar" e "sem data" para a tela. */
  function statusAtividade(a, hoje) {
    const p = pctDe(a);
    if (p >= 1 && a.real_fim) return "CONCLUIDA";
    const comecou = p > 0 || !!a.real_inicio;              // v3: quem preencheu o início real já está em andamento, mesmo com 0%
    if (!a.plano_fim) return comecou ? "ANDAMENTO" : "SEM_DATA";
    if (a.plano_fim < hoje) return comecou ? "ATRASADA_ANDAMENTO" : "ATRASADA";
    if (comecou) return "ANDAMENTO";
    return a.plano_inicio && a.plano_inicio <= hoje ? "DEVIA_TER_INICIADO" : "A_INICIAR";
  }
  const ehAtrasada = s => s === "ATRASADA" || s === "ATRASADA_ANDAMENTO";

  /* Evolução ponderada pela duração; sem duração nenhuma, média simples. */
  function evolucao(ativs) {
    const sd = ativs.reduce((s, a) => s + durDe(a), 0);
    if (!ativs.length) return null;
    if (sd === 0) return ativs.reduce((s, a) => s + pctDe(a), 0) / ativs.length;
    return ativs.reduce((s, a) => s + pctDe(a) * durDe(a), 0) / sd;
  }
  /* "Meta" da curva do Acompanhamento: peso do que já devia ter terminado até a data. */
  function previsto(ativs, ate) {
    const sd = ativs.reduce((s, a) => s + durDe(a), 0);
    if (!ativs.length) return null;
    const dev = ativs.filter(a => a.plano_fim && a.plano_fim <= ate);
    if (sd === 0) return dev.length / ativs.length;
    return dev.reduce((s, a) => s + durDe(a), 0) / sd;
  }
  function resumoProjeto(ativs, hoje) {
    const st = ativs.map(a => statusAtividade(a, hoje));
    const datas = k => ativs.map(a => a[k]).filter(Boolean).sort();
    const ini = datas("plano_inicio"), fim = datas("plano_fim");
    const entregas = [];
    ativs.forEach((a, i) => {
      const nome = a.entrega || "(sem entrega)";
      let e = entregas.find(x => x.nome === nome);
      if (!e) { e = { nome, ativs: [], resp: [] }; entregas.push(e); }
      e.ativs.push(a);
      if (a.resp_texto && e.resp.indexOf(a.resp_texto) < 0) e.resp.push(a.resp_texto);
      e.atrasadas = (e.atrasadas || 0) + (ehAtrasada(st[i]) ? 1 : 0);
    });
    entregas.forEach(e => {
      const d = k => e.ativs.map(a => a[k]).filter(Boolean).sort();
      e.inicio = d("plano_inicio")[0] || null; const f = d("plano_fim"); e.fim = f[f.length - 1] || null;
      e.evolucao = evolucao(e.ativs); e.concluida = e.ativs.every(a => statusAtividade(a, hoje) === "CONCLUIDA");
    });
    return {
      total: ativs.length, evolucao: evolucao(ativs), previsto: previsto(ativs, hoje),
      concluidas: st.filter(s => s === "CONCLUIDA").length, atrasadas: st.filter(ehAtrasada).length,
      andamento: st.filter(s => s === "ANDAMENTO").length,
      inicio: ini[0] || null, fim: fim[fim.length - 1] || null, entregas
    };
  }

  /* Meta ligada a projeto (critério do Book): "entregas previstas até o mês,
   * concluídas e validadas no prazo / entregas previstas até o mês".
   *  - prevista até o mês = término plano até o fim do mês (no mês corrente, até hoje);
   *  - no prazo = 100% com término real até o término plano (data reprogramada
   *    e aprovada já é o novo plano);
   *  - mês sem nada previsto não lança; mês que ainda não começou não tem realizado;
   *  - a meta do mês é a META ANUAL (100%) nos meses que têm algo previsto.
   * Decidido em 18/12/26: atividade que termina depois do ano conta só quando
   * estiver prevista até o mês analisado. */
  function serieMetaProjeto(meta, ativs, ano, hoje) {
    const alvo = num(meta.meta_anual === null || meta.meta_anual === undefined ? null : Number(meta.meta_anual));
    const plano = Array(12).fill(null), real = Array(12).fill(null), det = [];
    for (let m = 1; m <= 12; m++) {
      const fim = fimDoMes(ano, m), inicio = ano + "-" + String(m).padStart(2, "0") + "-01";
      const corte = fim < hoje ? fim : hoje;
      const noMes = ativs.filter(a => a.plano_fim && a.plano_fim <= fim);
      if (noMes.length) plano[m - 1] = alvo === null ? 1 : alvo;
      if (inicio > hoje) { det.push({ mes: m, previstas: noMes.length, noPrazo: null }); continue; }
      const prev = ativs.filter(a => a.plano_fim && a.plano_fim <= corte);
      const ok = prev.filter(a => pctDe(a) >= 1 && a.real_fim && a.real_fim <= a.plano_fim).length;
      if (prev.length) real[m - 1] = ok / prev.length;
      det.push({ mes: m, previstas: prev.length, noPrazo: ok });
    }
    return { plano, real, det };
  }

  /* ===== LEITURA DO PROJETO (.xlsm "Gerenciador de Projetos") =====
   * Aba "Informações do Projeto" (textos) e "Cronograma" (linha 8 = cabeçalho;
   * K entrega, L atividade, M responsável, N início plano, P duração, R início
   * real, T término real, V %). Não usa a aba Utilitários (tabela dinâmica que
   * fica desatualizada — ver 09-melhorias-etapa2.md). */
  function lerProjeto(wb, ano, nomeArquivo) {
    const avisos = [], erros = [];
    const aba = nome => {
      const k = Object.keys(wb.Sheets).find(s => s.normalize("NFC").toUpperCase().trim() === nome);
      return k ? wb.Sheets[k] : null;
    };
    const I = aba("INFORMAÇÕES DO PROJETO"), C = aba("CRONOGRAMA");
    if (!I) erros.push("Falta a aba Informações do Projeto — este arquivo não parece um Gerenciador de Projetos.");
    if (!C) erros.push("Falta a aba Cronograma.");
    if (aba("CADASTRO DE METAS")) erros.push("Este arquivo é um Book de Metas, não um projeto. Use o botão do Book.");
    if (erros.length) return { ok: false, erros, avisos };
    const cel = (ws, ref) => { const c = ws && ws[ref]; if (!c) return null; return c.v === undefined ? null : c.v; };
    const txt = v => v === null || v === undefined ? null : (String(v).trim() || null);
    const ymd = v => {
      if (v instanceof Date && !isNaN(v)) return v.getFullYear() + "-" + String(v.getMonth() + 1).padStart(2, "0") + "-" + String(v.getDate()).padStart(2, "0");
      if (typeof v === "number" && v > 20000 && v < 80000) { const d = new Date(Math.round((v - 25569) * 86400000)); return d.toISOString().slice(0, 10); }
      return null;
    };
    const nome = txt(cel(I, "B17"));
    const cod = ((nome || "").match(/\bP\d{2}\b/) || (nomeArquivo || "").match(/\bP\d{2}\b/) || [])[0] || null;
    if (!cod) erros.push("Não achei o código do projeto (P01…P11) no NOME DO PROJETO (B17) nem no nome do arquivo.");
    const info = {
      codigo: cod, nome, objetivo: txt(cel(I, "B5")), gerente: txt(cel(I, "B8")), missao: txt(cel(I, "B11")), visao: txt(cel(I, "B14")),
      situacao_atual: txt(cel(I, "B20")), situacao_desejada: txt(cel(I, "B23"))
    };
    const atividades = [];
    let foraDasContas = [];
    for (let r = 9; r <= 3000; r++) {
      const atividade = txt(cel(C, "L" + r));
      if (!atividade || /^ATIVIDADE$/i.test(atividade)) continue;
      const pctV = num(cel(C, "V" + r));
      atividades.push({
        id: r, entrega: txt(cel(C, "K" + r)), atividade, resp_texto: txt(cel(C, "M" + r)),
        plano_inicio: ymd(cel(C, "N" + r)), duracao: num(cel(C, "P" + r)),
        real_inicio: ymd(cel(C, "R" + r)), real_fim: ymd(cel(C, "T" + r)), pct: pctV === null ? null : Math.max(0, Math.min(1, pctV))
      });
      if (r < 11) foraDasContas.push(r);
    }
    if (!atividades.length) erros.push("O Cronograma não tem nenhuma atividade (coluna L a partir da linha 9).");
    if (erros.length) return { ok: false, erros, avisos };
    atividades.forEach(a => { a.plano_fim = somaDias(a.plano_inicio, a.duracao); });

    if (foraDasContas.length) avisos.push("Linha " + foraDasContas.join(", ") + " do Cronograma fica FORA das contas do Excel (as fórmulas começam na linha 11). No portal ela conta normalmente.");
    if (!info.gerente) avisos.push("RESPONSÁVEL PELO PROJETO (Informações do Projeto) está vazio.");
    const semData = atividades.filter(a => !a.plano_inicio || a.duracao === null);
    if (semData.length) avisos.push(semData.length + " atividade(s) sem início ou duração planejados: ficam fora do calendário e das metas até alguém preencher.");
    const semResp = atividades.filter(a => !a.resp_texto);
    if (semResp.length) avisos.push(semResp.length + " atividade(s) sem RESPONSÁVEL.");
    const semEntrega = atividades.filter(a => !a.entrega);
    if (semEntrega.length) avisos.push(semEntrega.length + " atividade(s) sem ENTREGA.");
    if (ano) {
      const depois = atividades.filter(a => a.plano_fim && a.plano_fim > ano + "-12-31");
      if (depois.length) avisos.push(depois.length + " atividade(s) terminam depois de 31/12/" + ano + " (a mais distante em " + depois.map(a => a.plano_fim).sort().pop().split("-").reverse().join("/") + "). Na meta do ano elas só contam no mês em que estiverem previstas.");
    }
    const pctSemData = atividades.filter(a => (a.pct || 0) > 0 && !a.real_inicio);
    if (pctSemData.length) avisos.push(pctSemData.length + " atividade(s) com % preenchido e sem INÍCIO REAL.");
    const fimSemPct = atividades.filter(a => a.real_fim && (a.pct || 0) < 1);
    if (fimSemPct.length) avisos.push(fimSemPct.length + " atividade(s) com TÉRMINO REAL mas sem 100%.");
    const nomes = [...new Set(atividades.map(a => a.resp_texto).filter(Boolean))];
    return { ok: true, erros, avisos, dados: Object.assign(info, { atividades }), nomes };
  }

  G.MetasCalc = { MESES, acumular, atingimento, pesosDe, resumoMeta, resumoPessoa, statusPlanejamento, statusLancamento, fmt, pct, lerBook,
                  somaDias, fimDoMes, statusAtividade, ehAtrasada, evolucao, previsto, resumoProjeto, serieMetaProjeto, lerProjeto };
})(typeof window !== "undefined" ? window : globalThis);
