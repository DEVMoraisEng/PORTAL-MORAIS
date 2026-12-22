/* metas-exporta.js · PORTAL-MORAIS — 22/12/2026
 * ---------------------------------------------------------------------------
 * Devolve o Excel do Book de Metas e dos projetos preenchido com o que está no portal.
 * Parte do arquivo ORIGINAL (o último que foi importado; sem ele, o modelo em branco) e troca só as células de
 * digitar, direto no XML. Fórmulas, macros, botões, listas, gráficos e formatação passam intactos: as partes do
 * arquivo que não mudam são copiadas byte a byte. Não usa biblioteca. A página carrega só na hora de exportar.
 */
(function (G) {
  "use strict";
  const enc = new TextEncoder(), dec = new TextDecoder("utf-8");

  /* ===================== ZIP ===================== */
  const TAB = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
  function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = TAB[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }
  async function passar(bytes, fluxo) { return new Uint8Array(await new Response(new Blob([bytes]).stream().pipeThrough(fluxo)).arrayBuffer()); }
  function abrirZip(buf) {
    const b = new Uint8Array(buf), v = new DataView(b.buffer, b.byteOffset, b.byteLength);
    let e = b.length - 22; while (e >= 0 && v.getUint32(e, true) !== 0x06054b50) e--;
    if (e < 0) throw new Error("ARQUIVO_INVALIDO");
    const n = v.getUint16(e + 10, true), partes = []; let p = v.getUint32(e + 16, true);
    for (let i = 0; i < n; i++) {
      if (v.getUint32(p, true) !== 0x02014b50) throw new Error("ARQUIVO_INVALIDO");
      const nl = v.getUint16(p + 28, true), xl = v.getUint16(p + 30, true), cl = v.getUint16(p + 32, true), loc = v.getUint32(p + 42, true), csize = v.getUint32(p + 20, true);
      const ini = loc + 30 + v.getUint16(loc + 26, true) + v.getUint16(loc + 28, true);
      partes.push({ nome: dec.decode(b.subarray(p + 46, p + 46 + nl)), utf: v.getUint16(p + 8, true) & 0x800, metodo: v.getUint16(p + 10, true), hora: v.getUint32(p + 12, true),
        crc: v.getUint32(p + 16, true), tam: v.getUint32(p + 24, true), dados: b.subarray(ini, ini + csize) });
      p += 46 + nl + xl + cl;
    }
    return partes;
  }
  async function lerParte(partes, nome) {
    const x = partes.find(q => q.nome === nome); if (!x) return null;
    return dec.decode(x.metodo === 0 ? x.dados : await passar(x.dados, new DecompressionStream("deflate-raw")));
  }
  async function gravarParte(partes, nome, texto) {
    const x = partes.find(q => q.nome === nome), b = enc.encode(texto);
    x.metodo = 8; x.crc = crc32(b); x.tam = b.length; x.dados = await passar(b, new CompressionStream("deflate-raw"));
  }
  function fecharZip(partes, tipo) {
    const blocos = [], centro = []; let pos = 0, tc = 0;
    for (const x of partes) {
      const nome = enc.encode(x.nome), cab = new DataView(new ArrayBuffer(30)), cen = new DataView(new ArrayBuffer(46));
      const comum = (d, o) => { d.setUint16(o, 20, true); d.setUint16(o + 2, x.utf ? 0x800 : 0, true); d.setUint16(o + 4, x.metodo, true); d.setUint32(o + 6, x.hora, true); d.setUint32(o + 10, x.crc, true); d.setUint32(o + 14, x.dados.length, true); d.setUint32(o + 18, x.tam, true); d.setUint16(o + 22, nome.length, true); };
      cab.setUint32(0, 0x04034b50, true); comum(cab, 4);
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); comum(cen, 6); cen.setUint32(42, pos, true);
      blocos.push(cab.buffer, nome, x.dados); centro.push(cen.buffer, nome); pos += 30 + nome.length + x.dados.length; tc += 46 + nome.length;
    }
    const fim = new DataView(new ArrayBuffer(22));
    fim.setUint32(0, 0x06054b50, true); fim.setUint16(8, partes.length, true); fim.setUint16(10, partes.length, true); fim.setUint32(12, tc, true); fim.setUint32(16, pos, true);
    return new Blob(blocos.concat(centro, [fim.buffer]), { type: tipo });
  }
  /* vários arquivos prontos num .zip só (já são comprimidos: entram como estão) */
  async function juntar(arquivos) {
    const partes = [];
    for (const a of arquivos) { const b = new Uint8Array(await a.blob.arrayBuffer()); partes.push({ nome: a.nome, utf: 1, metodo: 0, hora: 0x00210000, crc: crc32(b), tam: b.length, dados: b }); }
    return fecharZip(partes, "application/zip");
  }

  /* ===================== PLANILHA ===================== */
  const escX = s => String(s).replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/g, "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const desX = s => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, "\"").replace(/&apos;/g, "'").replace(/&#(x?)([0-9a-fA-F]+);/g, (_, h, n) => String.fromCodePoint(parseInt(n, h ? 16 : 10))).replace(/&amp;/g, "&");
  const nCol = c => { let n = 0; for (const x of c) n = n * 26 + x.charCodeAt(0) - 64; return n; };
  const serial = ymd => ymd ? Math.round(Date.parse(String(ymd).slice(0, 10) + "T00:00:00Z") / 86400000) + 25569 : null;
  const textos = si => { let s = ""; for (const m of si.replace(/<rPh[\s\S]*?<\/rPh>/g, "").matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)) s += desX(m[1]); return s; };

  /* Uma aba separada em linhas. ler(ref) devolve o valor; por(ref, valor) troca mantendo o estilo da célula. */
  function planilha(xml, comuns) {
    const ini = xml.indexOf("<sheetData>") + 11, fim = xml.indexOf("</sheetData>");
    if (ini < 11 || fim < 0) throw new Error("ARQUIVO_INVALIDO");
    const linhas = [], pos = {}; let p = ini;
    while (p < fim) {
      const a = xml.indexOf("<row ", p); if (a < 0 || a >= fim) break;
      const g = xml.indexOf(">", a), z = xml[g - 1] === "/" ? g + 1 : xml.indexOf("</row>", g) + 6;
      const n = +xml.slice(a, g).match(/ r="(\d+)"/)[1]; pos[n] = linhas.length; linhas.push(xml.slice(a, z)); p = z;
    }
    const S = { formulaTrocada: false, ultima: linhas.length ? Math.max(...Object.keys(pos).map(Number)) : 0 };
    function achar(ref) {
      const r = +ref.replace(/\D/g, ""), i = pos[r]; if (i === undefined) return null;
      const l = linhas[i], a = l.indexOf('<c r="' + ref + '"'); if (a < 0) return { i, a: -1 };
      const g = l.indexOf(">", a), z = l[g - 1] === "/" ? g + 1 : l.indexOf("</c>", g) + 4;
      return { i, a, z, tag: l.slice(a, g + 1), xml: l.slice(a, z) };
    }
    S.ler = ref => {
      const c = achar(ref); if (!c || c.a < 0) return null;
      const t = (c.tag.match(/ t="(\w+)"/) || [])[1];
      if (t === "inlineStr") return textos(c.xml) || null;
      const v = (c.xml.match(/<v>([\s\S]*?)<\/v>/) || [])[1]; if (v === undefined || v === "") return null;
      return t === "s" ? comuns[+v] || null : t === "str" ? desX(v) : t === "e" || t === "b" ? null : Number(v);
    };
    S.formula = ref => { const c = achar(ref); return !!(c && c.a >= 0 && c.xml.indexOf("<f") >= 0); };
    const corpoDe = v => v === null || v === undefined || v === "" ? ["", ""] : typeof v === "number" ? ["", "<v>" + v + "</v>"] : [' t="inlineStr"', '<is><t xml:space="preserve">' + escX(v) + "</t></is>"];
    function trocar(ref, attr, corpo) {
      const c = achar(ref); if (!c) throw new Error("LINHA_FALTA " + ref);
      const l = linhas[c.i];
      if (c.a >= 0) {
        const s = (c.tag.match(/ s="\d+"/) || [""])[0];
        linhas[c.i] = l.slice(0, c.a) + '<c r="' + ref + '"' + s + attr + (corpo ? ">" + corpo + "</c>" : "/>") + l.slice(c.z); return;
      }
      if (!corpo) return;                                   // a célula não existe: entra na ordem das colunas
      const col = nCol(ref.replace(/\d/g, "")), novo = '<c r="' + ref + '"' + attr + ">" + corpo + "</c>"; let onde = -1;
      for (const m of l.matchAll(/<c r="([A-Z]+)\d+"/g)) if (nCol(m[1]) > col) { onde = m.index; break; }
      if (onde < 0) { if (/\/>$/.test(l) && l.indexOf("<c ") < 0) { linhas[c.i] = l.slice(0, -2) + ">" + novo + "</row>"; return; } onde = l.lastIndexOf("</row>"); }
      linhas[c.i] = l.slice(0, onde) + novo + l.slice(onde);
    }
    S.por = (ref, v) => {
      const c = achar(ref);
      if (c && c.a >= 0 && c.xml.indexOf("<f") >= 0) {       // alguém pôs fórmula num campo de digitar
        const era = S.ler(ref), quer = v === undefined || v === "" ? null : v; if (era === quer) return;
        if (/<f[^>]* ref="[A-Z]+\d+:/.test(c.xml)) throw new Error("FORMULA_NO_CAMPO " + ref);
        S.formulaTrocada = true;
      }
      const [attr, corpo] = corpoDe(v); trocar(ref, attr, corpo);
    };
    /* resultado guardado de uma célula de fórmula (o Excel refaz a conta ao abrir; isto é para a visualização protegida) */
    S.resultado = (ref, v, seVazia) => {
      const c = achar(ref); if (!c) return;
      const f = c.a >= 0 ? (c.xml.match(/<f(?:\s[^>]*)?\/>|<f(?:\s[^>]*)?>[\s\S]*?<\/f>/) || [])[0] : null;
      if (!f && (!seVazia || S.ler(ref) !== null)) return;
      const nada = v === null || v === ""; trocar(ref, nada ? ' t="str"' : "", (f || "<f>" + escX(seVazia) + "</f>") + (nada ? "<v></v>" : "<v>" + v + "</v>"));
    };
    S.xml = () => xml.slice(0, ini) + linhas.join("") + xml.slice(fim);
    return S;
  }

  async function abrir(buf) {
    if (typeof CompressionStream === "undefined" || typeof DecompressionStream === "undefined") throw new Error("NAVEGADOR_ANTIGO");
    const partes = abrirZip(buf), wb = await lerParte(partes, "xl/workbook.xml"), rel = await lerParte(partes, "xl/_rels/workbook.xml.rels"), ss = await lerParte(partes, "xl/sharedStrings.xml");
    if (!wb || !rel) throw new Error("ARQUIVO_INVALIDO");
    const comuns = ss ? [...ss.matchAll(/<si>([\s\S]*?)<\/si>|<si\/>/g)].map(m => textos(m[1] || "")) : [], alvo = {}, abas = {}, abertas = {};
    for (const m of rel.matchAll(/<Relationship\s[^>]*>/g)) alvo[m[0].match(/ Id="([^"]+)"/)[1]] = m[0].match(/ Target="([^"]+)"/)[1];
    for (const m of wb.matchAll(/<sheet\s[^>]*>/g)) { const t = alvo[m[0].match(/ r:id="([^"]+)"/)[1]]; abas[desX(m[0].match(/ name="([^"]+)"/)[1]).normalize("NFC").toUpperCase().trim()] = t[0] === "/" ? t.slice(1) : "xl/" + t; }
    return {
      async aba(nome) { if (!abas[nome]) throw new Error("ABA_FALTA " + nome); return abertas[nome] || (abertas[nome] = planilha(await lerParte(partes, abas[nome]), comuns)); },
      async salvar() {
        let solta = false;
        for (const n of Object.keys(abertas)) { await gravarParte(partes, abas[n], abertas[n].xml()); solta = solta || abertas[n].formulaTrocada; }
        let w = wb;                                          // o Excel refaz todas as contas ao abrir
        if (/<calcPr[^>]*>/.test(w)) w = w.replace(/<calcPr[^>]*>/, x => x.replace(/ fullCalcOnLoad="\d"/, "").replace("<calcPr", '<calcPr fullCalcOnLoad="1"'));
        else w = w.replace("</workbook>", '<calcPr fullCalcOnLoad="1"/></workbook>');
        if (w !== wb) await gravarParte(partes, "xl/workbook.xml", w);
        let l = partes;
        if (solta) {                                         // índice de fórmulas ficou velho: sai, e o Excel monta outro
          l = partes.filter(x => x.nome !== "xl/calcChain.xml");
          await gravarParte(l, "xl/_rels/workbook.xml.rels", rel.replace(/<Relationship\s[^>]*calcChain[^>]*>/g, ""));
          await gravarParte(l, "[Content_Types].xml", (await lerParte(l, "[Content_Types].xml")).replace(/<Override\s[^>]*calcChain[^>]*>/g, ""));
        }
        return fecharZip(l, "application/vnd.ms-excel.sheet.macroEnabled.12");
      }
    };
  }

  const n0 = v => v === null || v === undefined || v === "" || !isFinite(Number(v)) ? null : Number(v);
  const t0 = v => v === null || v === undefined || String(v).trim() === "" ? null : String(v);

  /* ===================== BOOK DE METAS =====================
   * d: { ciclo, areas, responsaveis, metas, vals:{ id:{ plano:[12], real:[12] } } } — vals são os números da tela,
   * já com as metas que andam pelo cronograma e as que vêm do portal. */
  async function book(buf, d) {
    const A = await abrir(buf), C = await A.aba("CONFIGURAÇÕES"), K = await A.aba("CADASTROS"), M = await A.aba("CADASTRO DE METAS"), P = await A.aba("PLANEJAMENTO"), R = await A.aba("RESULTADOS"), c = d.ciclo;
    const cfg = { E8: t0(c.razao_social), E9: t0(c.empresa), E10: t0(c.cnpj), E11: n0(c.ano), E14: t0(c.versao), E15: serial(c.data_criacao), E16: serial(c.data_atualizacao), E17: t0(c.elaborado_por),
      E20: t0(c.responsavel_interno), E21: t0(c.cargo_responsavel), E22: t0(c.email_responsavel), E23: t0(c.status_ciclo) };
    for (const ref of Object.keys(cfg)) if (cfg[ref] !== null || !/^\[.*\]$/.test(String(C.ler(ref) || ""))) C.por(ref, cfg[ref]);
    /* cada registro volta para a linha do seu ID; os novos ocupam as primeiras linhas livres; quem saiu do portal sai da planilha */
    function tabela(S, de, ate, colId, colNome, itens, campos, fixo) {
      const linha = {}, livres = [], usada = {};
      for (let r = de; r <= ate; r++) { const id = t0(S.ler(colId + r)); if (id && linha[id] === undefined) linha[id] = r; }
      for (const x of itens) if (linha[x.id] !== undefined) usada[linha[x.id]] = 1;
      for (let r = de; r <= ate; r++) if (!usada[r] && !t0(S.ler(colNome + r))) livres.push(r);
      const onde = {};
      for (const x of itens) { let r = linha[x.id]; if (r === undefined) { r = livres.shift(); if (r === undefined) throw new Error("NAO_COUBE"); S.por(colId + r, x.id); usada[r] = 1; } onde[x.id] = r; }
      for (let r = de; r <= ate; r++) if (!usada[r] && t0(S.ler(colNome + r))) { for (const k of Object.keys(campos)) S.por(k + r, null); if (!fixo) S.por(colId + r, null); }
      for (const x of itens) for (const k of Object.keys(campos)) S.por(k + onde[x.id], campos[k](x));
    }
    tabela(K, 9, 108, "B", "C", d.areas, { C: x => t0(x.area), D: x => t0(x.status), E: x => n0(x.ordem) });
    tabela(K, 9, 108, "G", "H", d.responsaveis, { H: x => t0(x.nome), I: x => t0(x.cargo), J: x => t0(x.area), K: x => t0(x.email), L: x => t0(x.status), M: x => n0(x.ordem) });
    tabela(M, 9, 563, "B", "E", d.metas, { C: x => t0(x.area), D: x => t0(x.responsavel), E: x => t0(x.indicador), F: x => t0(x.criterio), G: x => t0(x.unidade), H: x => t0(x.polaridade), I: x => t0(x.acumulacao),
      J: x => n0(x.meta_anual), K: x => n0(x.peso), L: x => t0(x.status), M: x => n0(x.ordem) });
    const meses = q => { const o = {}; for (let i = 0; i < 12; i++) o[String.fromCharCode(73 + i)] = x => n0(((d.vals[x.id] || {})[q] || [])[i]); return o; };
    tabela(P, 9, 563, "B", "B", d.metas, meses("plano")); tabela(R, 9, 563, "B", "B", d.metas, meses("real"));
    return A.salvar();
  }

  /* ===================== PROJETO =====================
   * d: { projeto, atividades, hoje }. O número da atividade no portal é a linha dela no Cronograma. */
  async function projeto(buf, d) {
    const A = await abrir(buf), I = await A.aba("INFORMAÇÕES DO PROJETO"), C = await A.aba("CRONOGRAMA"), p = d.projeto;
    const info = { B17: p.nome, B5: p.objetivo, B8: p.gerente, B11: p.missao, B14: p.visao, B20: p.situacao_atual, B23: p.situacao_desejada };
    for (const ref of Object.keys(info)) I.por(ref, t0(info[ref]));
    const linhasEnt = []; for (let r = 33; r <= I.ultima && I.formula("D" + r); r++) linhasEnt.push(r);
    const ent = [...new Set(d.atividades.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.id - b.id).map(a => t0(a.entrega)).filter(Boolean))], antes = linhasEnt.map(r => t0(I.ler("B" + r))).filter(Boolean);
    const lista = antes.filter(x => ent.indexOf(x) >= 0).concat(ent.filter(x => antes.indexOf(x) < 0));
    if (lista.join("|") !== antes.join("|")) linhasEnt.forEach((r, i) => I.por("B" + r, lista[i] || null));
    const CAMPOS = ["K", "L", "M", "N", "P", "R", "T", "V"], ehAtiv = r => { const v = t0(C.ler("L" + r)); return v && !/^ATIVIDADE$/i.test(v.trim()); }, tinha = [];
    let ult = 10; for (let r = 11; r <= C.ultima; r++) if (C.formula("Q" + r) || ehAtiv(r)) ult = r;      // até onde vão as contas da planilha
    for (let r = 9; r <= C.ultima; r++) if (ehAtiv(r)) tinha.push(r);
    const ordem = d.atividades.slice().sort((a, b) => (a.ordem || 0) - (b.ordem || 0) || a.id - b.id), dono = {}, novas = [];
    for (const a of ordem) if (tinha.indexOf(a.id) >= 0 && !dono[a.id]) dono[a.id] = a; else novas.push(a);
    const base = Math.max(10, ...Object.keys(dono).map(Number)), vagas = [];
    for (let r = base + 1; r <= ult; r++) if (!dono[r]) vagas.push(r);
    for (let r = 11; r <= base; r++) if (!dono[r]) vagas.push(r);
    for (const a of novas) { const r = vagas.shift(); if (r === undefined) throw new Error("NAO_COUBE"); dono[r] = a; }
    for (const r of tinha) if (!dono[r]) { for (const k of CAMPOS) C.por(k + r, null); C.resultado("Q" + r, null); C.resultado("W" + r, null); }
    for (const k of Object.keys(dono)) {
      const r = +k, a = dono[k], ini = serial(a.plano_inicio), fim = serial(a.plano_fim), pct = n0(a.pct), rf = serial(a.real_fim); let dur = n0(a.duracao);
      if (ini !== null && fim !== null) dur = fim - ini;
      const v = { K: t0(a.entrega), L: t0(a.atividade), M: t0(String(a.resp_texto || "").replace(/\s*\[RP\d+\]/g, "")), N: ini, P: dur, R: serial(a.real_inicio), T: rf, V: pct };
      for (const c of CAMPOS) C.por(c + r, v[c]);
      const q = ini !== null && dur !== null ? ini + dur : null, h = serial(d.hoje), w = q === null ? null : pct === 1 && rf ? 2 : !pct && q < h ? 0 : pct < 1 && q < h ? 1 : null;
      C.resultado("Q" + r, q, q === null ? null : `IF(OR(N${r}="",P${r}=""),"",N${r}+P${r})`);
      C.resultado("W" + r, w, q === null ? null : `IF(OR(L${r}="",Q${r}=""),"",IF(AND(V${r}=1,T${r}>0),2,IF(AND(V${r}=0,Q${r}<TODAY()),0,IF(AND(V${r}<1,Q${r}<TODAY()),1,""))))`);
    }
    return A.salvar();
  }

  G.MetasExporta = { book, projeto, juntar };
})(typeof window !== "undefined" ? window : globalThis);
