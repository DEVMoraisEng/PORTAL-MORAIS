/* metas-calc.js · PORTAL-MORAIS — 11/12/2026 (etapa 1 de Metas e Projetos Anuais)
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

  G.MetasCalc = { MESES, acumular, atingimento, pesosDe, resumoMeta, resumoPessoa, statusPlanejamento, statusLancamento, fmt, pct, lerBook };
})(typeof window !== "undefined" ? window : globalThis);
