/* =====================================================================================================
 * obra-orcamento.js · PORTAL-MORAIS — 16/11/2026
 * PLANILHA PRÉVIA DO ORÇAMENTO da obra (aba "3D e Orçamento" da janela da obra, obras.html).
 *
 * De onde sai cada linha:
 *   1. o MODELO (orcamento/modelo-casa-rua.json): as etapas e os itens do orçamento de casa de rua (REF 127 do
 *      Mais Controle), cada item com a sua REGRA de quantidade:
 *        revit      soma das linhas do quantitativo do Revit com o mesmo nome (× multiplicador da disciplina
 *                   × fator, arredondado); sem a linha no Revit, vale a proporção do REF e a linha fica marcada
 *        casa / lote / fixo    f × nº de casas · f por lote · quantidade fixa
 *        cada       uma linha por casa (CASA 1, CASA 2…) — bancadas, mestre, encanador
 *        padrao     padrões de energia 5 m / 7 m — do formulário de obra
 *        area_real  área construída real (averbada + pós habite-se) — INSS e ISSQN
 *        area       soma das áreas de ambientes do Revit pelo nome (grama)
 *        soma       soma de outras linhas (argamassa = pisos + revestimentos; pintura de portas = portas)
 *      cidade: itens de Goiânia trocam para o equivalente de Senador Canedo (alt.CANEDO) quando a obra é de lá;
 *      cond: "arrimo" só entra com arrimo (formulário ou tabelas do arrimo no Revit); "fossa" em Senador Canedo
 *      sempre e em Goiânia quando não tem rede de esgoto.
 *   2. o QUANTITATIVO DO REVIT (modelo3d.json publicado pelo MORAIS → Geral → Publicar 3D);
 *   3. o CATÁLOGO DO MAIS CONTROLE (robô do servidor → Supabase → Apps Script orcCatalogo): nome, unidade e custo
 *      de cada código, e a busca para trocar ou acrescentar item.
 * Tudo é editável (quantidade, trocar o código, apagar, acrescentar). "Salvar" grava a prévia da obra no
 * Supabase (orcPreviaSalvar); "Baixar planilha" sai em CSV (abre no Excel).
 * ===================================================================================================== */
(function (g) {
  "use strict";
  const ST = {};            // estado por obra (id sem traço)
  let MODELO = null, CAT = null, CAT_MAP = null, CAT_ERRO = "", CAT_LIDO = null;
  const sT = v => String(v || "").replace(/-/g, "").toLowerCase();
  const NN = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();

  /* 25/11/26 (dono: "existem itens comuns sempre… quando faltar, aviso por agrupamento, não item por item").
     Grupos que aparecem em quase todos os orçamentos de casa do Mais Controle — lidos nos orçamentos 109 a 129
     (19 orçamentos, fora os REF) em 25/11/2026. [etapa do modelo, nome do grupo, começo da descrição, em quantos dos 19].
     Se nenhuma linha da etapa começa assim com quantidade > 0, a etapa mostra "faltando: <grupo>". */
  const GRUPOS_N = 19;
  const GRUPOS = [
    ["1", "Aquisição do lote", /^AQUISICAO/, 19],
    ["2", "ART", /^ART\b/, 19], ["2", "Serviço de despachante", /^SERVICO/, 19], ["2", "Impressões / cópias de projeto", /^IMPRESSAO/, 19], ["2", "Uso do solo", /^USO\b/, 18],
    ["3", "Limpeza do terreno", /^LIMPEZA/, 19], ["3", "Locação da obra", /^LOCACAO/, 19], ["3", "Placas", /^PLACA/, 19], ["3", "Padrão de energia / hidrômetro", /^INSTALACAO/, 19],
    ["3", "Pregos", /^PREGO/, 19], ["3", "Arame", /^ARAME/, 19], ["3", "Discos de corte", /^DISCO/, 19], ["3", "Linha de pedreiro", /^LINHA/, 19], ["3", "Cadeado", /^CADEADO/, 19], ["3", "Broxa", /^BROXA/, 19],
    ["4", "Aterro", /^ATERRO/, 19], ["4", "Estacas", /^ESTACA/, 19], ["4", "Impermeabilização", /^IMPERMEABILIZA/, 19], ["4", "Laje", /^LAJE/, 19],
    ["4", "Pilares", /^PILAR/, 19], ["4", "Vigas", /^VIGAS?\b/, 19], ["4", "Vergas", /^VERGA/, 19], ["4", "Vigotas da laje", /^VIGOTA/, 19],
    ["5", "Alvenaria", /^ALVENARIA/, 19], ["5", "Reboco", /^REBOCO/, 19], ["5", "Tela", /^TELA/, 19], ["5", "Pingadeiras", /^PINGADEIRA/, 19], ["5", "Piso / calçada", /^PISO/, 19],
    ["6", "Janelas", /^JANELA/, 19], ["6", "Kits de porta", /^KIT\b/, 19],
    ["7", "Vigotas", /^VIGOTA/, 19], ["7", "Caibros", /^CAIBRO/, 19], ["7", "Calhas", /^CALHA/, 19], ["7", "Rufos", /^RUFO/, 19], ["7", "Estrutura (caixa d'água / metálica)", /^ESTRUTURA/, 19], ["7", "Instalação de telha", /^INSTALACAO/, 19],
    ["8", "Pisos", /^PISO/, 18], ["8", "Revestimentos", /^REVESTIMENTO/, 18], ["8", "Argamassa de assentamento", /^ARGAMASSA/, 18], ["8", "Rejuntes", /^REJUNTE/, 18], ["8", "Instalação de bancadas (MO)", /^INSTALACAO/, 18],
    ["9", "Bancadas", /^BANCADA/, 19], ["9", "Soleiras", /^SOLEIRA/, 19], ["9", "Peitoris", /^PEITORIL/, 19], ["9", "Chumbadores", /^CHUMBADOR/, 19], ["9", "Massa plástica", /^MASSA/, 19],
    ["10", "Gesso", /^GESSO/, 19],
    ["11", "Pintura", /^PINTURA/, 19], ["11", "Materiais de pintura", /^MATERIAIS/, 19], ["11", "Acessórios de pintura", /^ACESSORIOS/, 19], ["11", "Mão de obra de pintura", /^MAO\b/, 19],
    ["12", "Cabos", /^CABO/, 19], ["12", "Caixas", /^CAIXA/, 19], ["12", "Conjuntos (tomadas / interruptores)", /^CONJUNTO/, 19], ["12", "Eletrodutos", /^ELETRODUTO/, 19],
    ["12", "Luminárias", /^LUMINARIA/, 19], ["12", "Plafons", /^PLAFON/, 19], ["12", "Mão de obra elétrica", /^INSTALACOES/, 19],
    ["13", "Tubos", /^TUBO/, 18], ["13", "Joelhos", /^JOELHO/, 18], ["13", "Curvas", /^CURVA/, 18], ["13", "Tês", /^TEE?\b/, 18], ["13", "Luvas", /^LUVA/, 18], ["13", "Junções", /^JUNCAO/, 18],
    ["13", "Caixas (sifonada / inspeção / gordura)", /^CAIXA/, 18], ["13", "Registros", /^REGISTRO/, 18], ["13", "Torneiras", /^TORNEIRA/, 18], ["13", "Fossa", /^FOSSA/, 18], ["13", "Grelhas", /^GRELHA/, 18],
    ["13", "Tampas", /^TAMPA/, 18], ["13", "Adaptadores", /^ADAPTADOR/, 18], ["13", "Buchas", /^BUCHA/, 18], ["13", "Adesivo", /^ADESIVO/, 18], ["13", "Solução limpadora", /^SOLUCAO/, 18],
    ["13", "Fita veda-rosca", /^FITA/, 18], ["13", "Plugs", /^PLUG/, 18], ["13", "Prolongadores", /^PROLONGADOR/, 18], ["13", "Terminais de ventilação", /^TERMINAL/, 18], ["13", "Bases", /^BASE/, 18], ["13", "Acessórios hidráulicos", /^ACESSORIOS/, 18],
    ["14", "Grama", /^GRAMA/, 18], ["14", "Árvore", /^ARVORE/, 18], ["14", "Churrasqueira", /^CHURRASQUEIRA/, 18], ["14", "Contas mensais (água / energia)", /^CONTA\b/, 18], ["14", "Cópia de chaves", /^COPIA/, 18], ["14", "Limpeza final", /^LIMPEZA/, 18],
    ["15", "Areia", /^AREIA/, 19], ["15", "Brita", /^BRITA/, 19], ["15", "Tábuas", /^TABUA/, 19],
    ["16", "Empreitas (mestre / encanador)", /^EMPREITA/, 19],
    ["17", "Habite-se", /^HABITE/, 19], ["17", "INSS", /^INSS/, 19], ["17", "ISSQN", /^ISSQN/, 19], ["17", "Certidões", /^CERTIDAO/, 19], ["17", "Comissão", /^COMISSAO/, 19],
    ["17", "Seguro", /^SEGURO/, 19], ["17", "Vistoria", /^VISTORIA/, 19], ["17", "Registro", /^REGISTRO/, 19]
  ];
  /* 26/11/26 (dono): além do aviso, os itens do grupo que faltou entram ZERADOS na planilha (dá para excluir).
     Só itens que existem nos 19 orçamentos lidos — GRUPOS_ITENS[etapa|grupo] = [[descrição no MC, em quantos orçamentos]].
     Madeiramento do telhado (vigotas e caibros da cobertura) fica só no aviso. */
  const GRUPOS_SO_AVISO = new Set(["7|Vigotas", "7|Caibros"]);
  let GRUPOS_ITENS = {}, GRUPOS_ITENS_N = 8;
  /* cidade: item marcado com a OUTRA cidade sai; item sem cidade sai quando existe o mesmo item marcado com a cidade da obra.
     "CASA 1 / CASA 2" vira uma linha por casa da obra (o nome do MC com o número da casa). */
  function itensDoGrupo(its, cidade, nC) {
    const SC = /SENADOR CANEDO/, GO = /GOIANIA/, ehSC = /CANEDO/.test(NN(cidade)), ehGO = /GOIANIA/.test(NN(cidade));
    const tira = d => NN(d).replace(/\(?\s*(SENADOR CANEDO|GOIANIA)\s*\)?/g, "").replace(/[\s\-]+$/, "").trim();
    let L = its.filter(([d]) => { const n = NN(d); if (SC.test(n) && ehGO) return false; if (GO.test(n) && ehSC) return false; return true; });
    const proprios = new Set(L.filter(([d]) => (ehSC && SC.test(NN(d))) || (ehGO && GO.test(NN(d)))).map(([d]) => tira(d)));
    L = L.filter(([d]) => { const n = NN(d); return SC.test(n) || GO.test(n) || !proprios.has(tira(d)); });
    const out = [];
    L.forEach(([d, v]) => {
      if (/\bCASA [2-9]\b/.test(NN(d))) return;
      if (/\bCASA 1\b/.test(NN(d))) { for (let c = 1; c <= Math.max(nC || 1, 1); c++) out.push([d.replace(/CASA 1\b/i, "CASA " + c), v]); }
      else out.push([d, v]);
    });
    return out;
  }
  function linhasDeGrupoFaltando(L, seqIni, cidade, nC) {
    let seq = seqIni; const out = [];
    GRUPOS.forEach(([et, nome, re, n]) => {
      const k = et + "|" + nome; if (GRUPOS_SO_AVISO.has(k)) return;
      const its = itensDoGrupo(GRUPOS_ITENS[k] || [], cidade, nC); if (!its.length) return;
      if (L.some(l => String(l.etapa || l.idx || "").split(".")[0] === et && Number(l.q) > 0 && re.test(NN(l.nome)))) return;
      its.forEach(([desc, vezes]) => {
        if (L.concat(out).some(l => chave(l.nome) === chave(desc))) return;
        const c = CAT_MAP && CAT_MAP.chave[chave(desc)];
        const mod = MODELO && MODELO.itens.find(i => chave(i.nome) === chave(desc));
        out.push({ id: "g" + (++seq), etapa: mod ? paiDe(mod.idx) : et, idx: "", cod: c ? c[1] : "", cat: c ? c[0] : "", nome: c ? c[2] : desc, un: c ? c[3] : "", q: 0,
          grupoFalta: nome, origem: "Grupo «" + nome + "» faltando — item que está em " + vezes + " dos " + GRUPOS_ITENS_N + " orçamentos de casa mais recentes do MC",
          aviso: "zerado: preencha a quantidade ou exclua" + (c ? "" : " · não achei no catálogo do MC — escolha o código") });
      });
    });
    return out;
  }
  function gruposFaltando(s) {
    const out = {};
    GRUPOS.forEach(([et, nome, re, n]) => {
      const tem = (s.linhas || []).some(l => String(l.etapa || l.idx || "").split(".")[0] === et && Number(l.q) > 0 && re.test(NN(l.nome)));
      if (!tem) (out[et] = out[et] || []).push({ nome: nome, n: n });
    });
    return out;
  }
  /* os ✓ resolvido também ficam neste navegador — valem mesmo com a planilha travada (sincronizada com o MC) */
  function guardarOk(s) { try { localStorage.setItem("orc_ok_" + s.id, JSON.stringify({ r: s.resolvidos || {}, a: s.alertasOk || {}, v: s.revitVisto || "" })); } catch (e) {} }
  function lerOk(s) { try { const x = JSON.parse(localStorage.getItem("orc_ok_" + s.id) || "null"); if (x) { s.resolvidos = Object.assign({}, x.r, s.resolvidos); s.alertasOk = Object.assign({}, x.a, s.alertasOk); if (x.v && !s.revitVisto) s.revitVisto = x.v; } } catch (e) {} }
  const encK = k => encodeURIComponent(String(k)).replace(/'/g, "%27");
  const hidPorCasa = s => !!(s && (s.hidCasas || []).some(Boolean));
  const quem = () => { try { const x = g.sessao && g.sessao(); return (x && (x.nome || x.login || x.u)) || ""; } catch (e) { return ""; } };
  const escH = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  /* chave de comparação de nomes Revit × MC: sem acento, sem "PVC", sem pontuação, "3,00m" = "3m", "6.3" = "6,3" */
  function chave(s) {
    let t = NN(s).replace(/[º°]/g, "");
    t = t.replace(/(\d+)[,.](\d+)/g, (m, a, b) => { b = b.replace(/0+$/, ""); return b ? a + "_" + b : a; });
    return t.replace(/\bPVC\b/g, "").replace(/\bLONGA\b/g, "").replace(/[^A-Z0-9_]/g, "");
  }
  const moeda = v => (Number(v) || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const numBr = (v, d) => (Number(v) || 0).toLocaleString("pt-BR", { maximumFractionDigits: d == null ? 2 : d });
  function arred(q, modo) {
    q = Number(q) || 0;
    if (modo === "teto") return Math.ceil(q - 1e-9);
    if (modo === "meio") return Math.ceil(q * 2 - 1e-9) / 2;
    if (modo === "baixo") return Math.floor(q + 1e-9);
    return Math.round(q * 100) / 100;
  }

  /* ---------------- carregamentos ---------------- */
  async function carregarModelo() {
    if (MODELO) return MODELO;
    const r = await fetch("orcamento/modelo-casa-rua.json?v=8", { cache: "no-cache" });
    if (!r.ok) throw new Error("não carregou o modelo do orçamento (HTTP " + r.status + ")");
    MODELO = await r.json();
    try { const g = await fetch("orcamento/grupos-mc.json?v=1", { cache: "no-cache" }); if (g.ok) { const j = await g.json(); GRUPOS_ITENS = j.itens || {}; GRUPOS_ITENS_N = j.n || 8; } } catch (e) {}
    return MODELO;
  }
  async function carregarCatalogo(forcar) {
    if (CAT && !forcar) return CAT;
    if (!forcar) { try { const c = JSON.parse(sessionStorage.getItem("orc_catalogo_v2") || "null"); if (c && c.itens && Date.now() - c.ts < 30 * 60e3) { CAT = c.itens; CAT_LIDO = c.lido_em; indexar(); return CAT; } } catch (e) {} }
    let r; try { r = await g.chamar({ action: "orcCatalogo", forcar: !!forcar }, 60000, true); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (!r || !r.ok) { CAT_ERRO = (r && r.erro) || "erro"; return null; }
    CAT = r.itens || []; CAT_LIDO = r.lido_em || null; CAT_ERRO = ""; indexar();
    try { sessionStorage.setItem("orc_catalogo_v2", JSON.stringify({ ts: Date.now(), itens: CAT, lido_em: CAT_LIDO })); } catch (e) {}
    return CAT;
  }
  function indexar() {
    CAT_MAP = { cod: {}, chave: {} };
    (CAT || []).forEach(x => { CAT_MAP.cod[String(x[1])] = x; const k = chave(x[2]); if (!CAT_MAP.chave[k] || (!CAT_MAP.chave[k][7] && x[7])) CAT_MAP.chave[k] = x; });
  }
  const catDe = cod => CAT_MAP && CAT_MAP.cod[String(cod)];

  /* quantitativos do Revit: a lista de arquivos vem do Apps Script (ação modelo3d — já resolve o "mesmo layout");
     o modelo3d.json vem direto do link do Notion ou, se o navegador bloquear, em pedaços pelo Apps Script */
  async function carregarRevit(obraId, opts) {
    opts = opts || {};
    const r = await g.chamar({ action: "modelo3d", pageId: obraId }, 60000, true);
    if (!r || !r.ok) return { erro: r && r.erro === "SEM_COLUNA_MODELO_3D" ? "sem 3D publicado" : ("não li o 3D: " + ((r && r.erro) || "erro")) };
    /* baixa um modelo3d.json (link direto do Notion; se o navegador bloquear, em pedaços pelo Apps Script) */
    async function lerJson(pageId, a) {
      let txt = null;
      try { const f = await fetch(a.url); if (f.ok) txt = await f.text(); } catch (e) {}
      if (!txt && typeof baixar3dNovo === "function") {   /* 15/12: o Worker repassa o arquivo (PORTAL-API 0088) */
        try { const nv = await baixar3dNovo(pageId, a.nome); if (nv) txt = await nv.text(); } catch (e) { txt = null; }
        /* 18/12: o programa novo respondeu (chave ligada) e não entregou — o Apps Script não acharia outra coisa */
        if (!txt && baixar3dNovo.semAntigo) throw new Error("não baixei os quantitativos (" + (baixar3dNovo.erro || "erro") + ")");
      }
      if (!txt) {
        const partes = []; let ini = 0, total = 1;
        while (ini < total) {
          const p = await g.chamar({ action: "modelo3dParte", pageId: pageId, nome: a.nome, inicio: ini }, 120000, true);
          if (!p || !p.ok) throw new Error("não baixei os quantitativos: " + ((p && p.erro) || "erro"));
          partes.push(Uint8Array.from(atob(p.base64), c => c.charCodeAt(0))); total = p.total; ini += p.tamanho; if (!p.tamanho) break;
        }
        const tam = partes.reduce((s, u) => s + u.length, 0), u8 = new Uint8Array(tam); let k = 0; partes.forEach(u => { u8.set(u, k); k += u.length; });
        txt = new TextDecoder().decode(u8);
      }
      return JSON.parse(txt);
    }
    /* 24/11/26: o 3D é montado POR DISCIPLINA (igual ao visualizador): a disciplina publicada nesta obra vale; da obra
       de mesmo layout entra o resto, menos o que lá é "só daquela obra"; e a escolha feita em Configurar projetos
       (r.fontes: obra / vinculo / nenhum) manda. Antes, obra com só o Estrutural dela publicado perdia aqui os
       quantitativos de Arquitetura, Elétrico e Hidro da obra de mesmo layout. */
    const F = r.fontes || {}, B = r.base2 || null, eIfc = n => /\.ifc(\.txt)?$/i.test(n);
    const cod = n => { const m = String(n).toUpperCase().match(/^([A-Z]{2,4})/); return m ? m[1] : ""; };
    let j, origemDe = {}, pubHC = null;
    try {
      if (B || Object.keys(F).some(d => F[d] === "nenhum")) {
        const prop = r.proprios || r.arquivos || [], daBase = B ? (B.arquivos || []) : [], so = B ? (B.so || []).map(x => String(x).toUpperCase()) : [];
        const dP = [...new Set(prop.filter(a => eIfc(a.nome)).map(a => cod(a.nome)))].filter(Boolean);
        const dB = [...new Set(daBase.filter(a => eIfc(a.nome)).map(a => cod(a.nome)))].filter(Boolean);
        const de = {};
        [...new Set(dP.concat(dB))].forEach(d => {
          const f = F[d];
          de[d] = f === "nenhum" ? null : f === "obra" ? (dP.includes(d) ? "obra" : null) : f === "vinculo" ? (dB.includes(d) ? "base" : null)
            : dP.includes(d) ? "obra" : (dB.includes(d) && !so.includes(d) ? "base" : null);
        });
        const aP = prop.find(a => /\.json$/i.test(a.nome)), aB = daBase.find(a => /\.json$/i.test(a.nome));
        const usaP = Object.values(de).includes("obra"), usaB = Object.values(de).includes("base");
        const mP = usaP && aP ? await lerJson(obraId, aP) : null, mB = usaB && aB ? await lerJson(B.id, aB) : null;
        if (mP && mP.hid_casas) pubHC = mP.hid_casas;
        if (!mP && !mB) return { erro: "o 3D desta obra não tem os quantitativos (publique de novo pelo Revit)" };
        const disc = {};
        Object.keys(de).forEach(d => { const m = de[d] === "obra" ? mP : de[d] === "base" ? mB : null; if (m && m.disciplinas && m.disciplinas[d]) {
          disc[d] = m.disciplinas[d]; origemDe[d] = { de: de[d], titulo: de[d] === "base" ? B.titulo : r.titulo, em: dataDisc(m, d), propria: dataPropria(m, d) }; } });
        const datas = [mP && mP.atualizado_em, mB && mB.atualizado_em].filter(Boolean).sort();
        j = { obra: r.titulo, atualizado_em: datas[datas.length - 1] || "", disciplinas: disc };
      } else {
        const a = (r.arquivos || []).find(x => /\.json$/i.test(x.nome));
        if (!a) return { erro: "o 3D desta obra não tem os quantitativos (publique de novo pelo Revit)" };
        j = await lerJson(obraId, a);
        if (!r.base && j && j.hid_casas) pubHC = j.hid_casas;
        Object.keys((j && j.disciplinas && !Array.isArray(j.disciplinas) && j.disciplinas) || {}).forEach(d => { origemDe[d] = { de: r.base ? "base" : "obra", titulo: r.base ? (r.base.titulo || "") : (r.titulo || ""), em: dataDisc(j, d), propria: dataPropria(j, d) }; });
      }
    } catch (e) { return { erro: /^não baixei/.test(String(e.message)) ? e.message : "quantitativos ilegíveis" }; }
    const out = { linhas: lerTabelas(j), areas: lerAreas(j), mo: lerMO(j), em: j.atualizado_em || j.gerado_em || "", base: (B && { id: B.id, titulo: B.titulo }) || r.base || null, titulo: r.titulo || "" };
    /* 30/11/26 (dono: "colocar a data de upload dos projetos, de cada um deles"): de onde veio cada disciplina e quando
       foi publicada (a data da disciplina no modelo3d.json; sem ela, a da publicação do arquivo) */
    out.projetos = Object.keys(origemDe).sort().map(d => Object.assign({ disc: d }, origemDe[d]));
    /* 30/11/26 (dono): "se a obra tiver hidro diferente por casa ela vai receber um vínculo por casa". Cada casa pode
       apontar para a obra de onde vem o HID dela (vazio = o HID desta obra). As linhas do HID passam a ser a soma das
       casas — o multiplicador do HID vira 1. */
    /* 01/12/26 (dono, item 5 do PDF "Melhorias e ajustes"): o Publicar 3D do pyRevit pode gravar no modelo3d.json desta
       obra "hid_casas" (🏠 Hidro por casa: cada casa aponta para a obra do hidro dela). Vale quando a planilha ainda não
       tem a escolha feita aqui (a escolha do portal manda). Formato aceito: [{casa:1, obra_id:"…", titulo:"…"}, …] ou
       uma lista de ids na ordem das casas ("" = o HID desta obra). Só na chamada de cima (opts.hidCasas presente). */
    let hcIn = opts.hidCasas || [];
    if ("hidCasas" in opts && !hcIn.some(Boolean) && Array.isArray(pubHC) && pubHC.length) {
      const v = [];
      pubHC.forEach((x, i) => { const c = Math.max(1, Number(x && typeof x === "object" ? x.casa : i + 1) || i + 1); if (c > 30) return;
        while (v.length < c) v.push(""); v[c - 1] = String((x && typeof x === "object" ? (x.obra_id || x.pageId || x.id) : x) || "").trim(); });
      if (v.some(id => id && sT(id) !== sT(obraId))) { hcIn = v.map(id => sT(id) === sT(obraId) ? "" : id); out.hidPub = hcIn; }
    }
    const hc = hcIn.slice(0, 30);
    if (hc.some(Boolean)) {
      const proprioHID = out.linhas.filter(x => x.disc === "HID"), cache = {};
      let L = out.linhas.filter(x => x.disc !== "HID");
      for (let c = 1; c <= hc.length; c++) {
        const src = hc[c - 1];
        let hid = proprioHID, tit = out.titulo, em = (origemDe.HID || {}).em || out.em;
        if (src) {
          if (!cache[src]) { try { cache[src] = await carregarRevit(src); } catch (e) { cache[src] = { erro: String(e.message || e) }; } }
          const sub = cache[src];
          if (sub.erro) { out.hidErro = (out.hidErro ? out.hidErro + " · " : "") + "casa " + c + ": " + sub.erro; hid = []; }
          else { hid = sub.linhas.filter(x => x.disc === "HID"); tit = sub.titulo; em = ((sub.projetos || []).find(p => p.disc === "HID") || {}).em || sub.em; }
        }
        L = L.concat(hid.map(x => Object.assign({}, x, { casa: c })));
        out.projetos.push({ disc: "HID", casa: c, de: src ? "casa" : "obra", titulo: tit, em: em });
      }
      out.projetos = out.projetos.filter(p => !(p.disc === "HID" && !p.casa));
      out.linhas = L; out.hidPorCasa = hc.length;
    }
    /* 30/11/26 (dono: "versão, data e alterações em cada projeto"): a assinatura do quantitativo de cada projeto — muda
       quando qualquer quantidade, item ou tabela dele muda. É por ela que se sabe que o projeto ganhou versão nova. */
    out.projetos.forEach(p => { p.sig = sigDe(out.linhas.filter(x => x.disc === p.disc && (p.casa ? x.casa === p.casa : !x.casa))); });
    return out;
  }
  function sigDe(L) {
    let h = 5381;
    L.map(x => x.tabela + "|" + x.k + "|" + x.q).sort().forEach(t => { for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0; });
    return (h >>> 0).toString(36) + "." + L.length;
  }
  const dataPropria = (m, d) => { const x = (m && m.disciplinas && m.disciplinas[d]) || {}; return !!(x.atualizado_em || x.publicado_em || x.gerado_em); };
  function dataDisc(m, d) { const x = (m && m.disciplinas && m.disciplinas[d]) || {}; return x.atualizado_em || x.publicado_em || x.gerado_em || (m && (m.atualizado_em || m.gerado_em)) || ""; }
  function tabelasDe(j) {
    const T = [];
    if (j && j.disciplinas && !Array.isArray(j.disciplinas)) Object.keys(j.disciplinas).forEach(d => (j.disciplinas[d].tabelas || []).forEach(t => T.push(Object.assign({ disc: d }, t))));
    (j && j.tabelas || []).forEach(t => T.push(Object.assign({ disc: t.disciplina || "" }, t)));
    return T;
  }
  /* 24/11/26 (dono): as tabelas de MÃO DE OBRA do Revit (pisos, revestimentos, rodapé) são só para quantificar o
     contrato de cerâmica (412) — não entram no orçamento da obra */
  const ehMO = t => /MAO DE OBRA/.test(NN(t.nome));
  /* 30/11/26 (dono): "vou criar uma tabela com o nome LOUÇAS E METAIS no Revit" — de lá saem os tanques (1 ou 2 bocas) */
  const ehLoucas = t => /LOUCAS?\b.*METAIS|LOUCAS E METAIS/.test(NN(t.nome));
  function lerTabelas(j) {
    const out = [];
    tabelasDe(j).forEach(t => {
      if (t.tipo === "areas" || ehMO(t)) return;
      const cols = (t.colunas || []).map(NN);
      const iTipo = cols.findIndex(c => c === "TIPO");
      /* 24/11/26: a TABELA DE MADEIRAMENTO traz a peça em "Comentários" — vale quando não há Descrição/Nome */
      let iDesc = cols.findIndex(c => /DESCRI|NOME PECA|^NOME$/.test(c));
      if (iDesc < 0) iDesc = cols.findIndex(c => /^COMENTARIO/.test(c));
      /* 30/11/26: a tabela LOUÇAS E METAIS (nova no Revit) pode vir só com "Família e tipo" / "Modelo" */
      const loucas = ehLoucas(t);
      if (iDesc < 0 && loucas) iDesc = cols.findIndex(c => /FAMILIA E TIPO|^FAMILIA$|^MODELO$/.test(c));
      if (iDesc < 0 && loucas && iTipo >= 0) iDesc = iTipo;
      let iQ = cols.findIndex(c => /QUANTIDADE|CONTAGEM|COMPRIMENTO|AREA DA LAJE|^AREA/.test(c));
      if (iQ < 0 && loucas) iQ = -2;      /* LOUÇAS E METAIS sem coluna de contagem: cada linha é 1 peça */
      const iUn = cols.findIndex(c => /^UNID/.test(c));
      const iDiam = cols.findIndex(c => /DIAMETRO/.test(c));
      const iProf = cols.findIndex(c => /^PROFUNDIDADE/.test(c)), iLarg = cols.findIndex(c => /^LARGURA/.test(c));
      if (iDesc < 0 || iQ === -1) return;
      let secao = "";
      (t.linhas || []).forEach(l => {
        const v = l.valores || [];
        const q = iQ === -2 ? (String(v[iDesc] == null ? "" : v[iDesc]).trim() ? 1 : 0) : Number(v[iQ]);
        const desc = String(v[iDesc] == null ? "" : v[iDesc]).trim();
        if (!desc && typeof v[0] === "string" && v[0].trim() && !(q > 0)) { secao = v[0].trim(); return; }
        /* seção na própria coluna da descrição (ex.: "9 Mármores e granitos" na tabela de bancadas) */
        if (!(q > 0) && /^\d+(\.\d+)*\s+\S/.test(desc) && v.every((c, i) => i === iDesc || c === "" || c == null)) { secao = desc; return; }
        if (!desc || !(q > 0)) return;
        if (!loucas && iTipo >= 0 && v[iTipo] && NN(v[iTipo]) !== "ITEM") return;
        /* 24/11/26 (dono): bancada sem a medida ia para o MC errada — Profundidade × Largura entram no nome (em cm,
           como no catálogo: "… - 50 x 120 cm") e o código sai do catálogo pela mesma medida */
        const cm = x => { let n = typeof x === "number" ? x : parseFloat(String(x == null ? "" : x).replace(",", ".")); if (!(n > 0)) return 0; if (n <= 10) n *= 100; else if (n > 500) n /= 10; return Math.round(n); };
        const dims = iProf >= 0 && iLarg >= 0 && cm(v[iProf]) && cm(v[iLarg]) ? [cm(v[iProf]), cm(v[iLarg])] : null;
        const nome = desc + (iDiam >= 0 && v[iDiam] ? " " + v[iDiam] + " mm" : "") + (dims ? " - " + dims[0] + " x " + dims[1] + " cm" : "");
        out.push({ disc: t.disc, tabela: t.nome || "", secao: secao, arrimo: /ARRIMO/.test(NN(secao)), nome: nome, desc: desc, dims: dims, k: chave(nome), q: q, un: iUn >= 0 ? String(v[iUn] || "") : "", raw: l,
          loucas: loucas, txt: NN(v.filter(c => typeof c === "string").join(" ")) });
      });
    });
    /* 02/12/26 (dono: "não está colocando os itens de arrimo na etapa deles, está ficando sem o bloco"): no Revit a
       tabela QUANTITATIVO EM m² agrupa os blocos do arrimo na seção "23.2 Blocos de concreto" — sem "arrimo" no nome.
       Vale o número: seção cujo índice começa pelo número de uma seção "… Muro de arrimo" (23 nas tabelas da MACEIO)
       também é do arrimo. */
    const raizSec = sc => (String(sc || "").match(/^(\d+)(?:\.\d+)*\s/) || [])[1] || "";
    const raizesArrimo = new Set(out.filter(x => x.arrimo).map(x => raizSec(x.secao)).filter(Boolean));
    out.forEach(x => { if (!x.arrimo && raizesArrimo.has(raizSec(x.secao))) x.arrimo = true; });
    return out;
  }
  /* mão de obra por casa: seções "Casa 1", "Casa 2"… e linhas DESCRIÇÃO | ÁREA | AMBIENTE */
  function lerMO(j) {
    const out = [];
    tabelasDe(j).forEach(t => {
      if (t.tipo === "areas" || !ehMO(t)) return;
      const cols = (t.colunas || []).map(NN), iD = cols.findIndex(c => /DESCRI/.test(c)), iA = cols.findIndex(c => /^AREA|COMPRIMENTO|QUANTIDADE/.test(c)), iAmb = cols.findIndex(c => /AMBIENTE/.test(c));
      if (iD < 0 || iA < 0) return;
      let casa = 1;
      (t.linhas || []).forEach(l => {
        const v = l.valores || [], d = String(v[iD] == null ? "" : v[iD]).trim(), a = Number(v[iA]);
        const mc = NN(d).match(/^CASA\s*(\d+)$/); if (mc && !(a > 0)) { casa = Number(mc[1]); return; }
        if (!d || !(a > 0)) return;
        out.push({ disc: t.disc, tabela: t.nome || "", casa: casa, nome: d, k: chave(d), a: a, amb: iAmb >= 0 ? String(v[iAmb] || "") : "" });
      });
    });
    return out;
  }
  function lerAreas(j) {
    const out = [];
    tabelasDe(j).forEach(t => {
      if (t.tipo !== "areas" || !/AMBIENTE/.test(NN(t.nome))) return;
      const cols = (t.colunas || []).map(NN), iN = cols.findIndex(c => c === "NOME"), iA = cols.findIndex(c => /^AREA/.test(c));
      if (iN < 0 || iA < 0) return;
      (t.linhas || []).forEach(l => { const v = l.valores || []; out.push({ disc: t.disc, nome: String(v[iN] || ""), a: Number(v[iA]) || 0 }); });
    });
    return out;
  }

  /* bancada do Revit (descrição + medida) -> código do catálogo com a MESMA descrição e a MESMA medida (a ordem
     "50 x 120" / "120 x 50" não importa). Não acha a medida exata: fica sem código e diz as medidas mais perto. */
  const MED_RE = /\s*-\s*(\d+(?:[.,]\d+)?)\s*X\s*(\d+(?:[.,]\d+)?)\s*CM\s*$/;
  function bancadaCat(x) {
    if (!x.dims || !CAT) return { cod: null, perto: [] };
    const base = chave(x.desc), P = x.dims[0], W = x.dims[1], achados = [], perto = [];
    CAT.forEach(c => {
      const n = NN(c[2]), m = n.match(MED_RE); if (!m) return;
      if (chave(n.replace(MED_RE, "")) !== base) return;
      const a = Math.round(parseFloat(m[1].replace(",", "."))), b = Math.round(parseFloat(m[2].replace(",", ".")));
      if ((a === P && b === W) || (a === W && b === P)) achados.push(c);
      else perto.push({ c: c, d: Math.min(Math.abs(a - P) + Math.abs(b - W), Math.abs(a - W) + Math.abs(b - P)), t: a + " x " + b + " cm" });
    });
    const cod = achados.find(c => c[7]) || achados[0] || null;
    return { cod: cod, perto: perto.sort((u, v) => u.d - v.d).slice(0, 2).map(p => p.t) };
  }

  /* 30/11/26 (dono: "placa de engenheiro: precisa ler do Engenheiro RT — não está puxando o RT de acordo com o
     preenchimento da obra"). A placa do modelo era fixa (a do REF 127). Agora sai do catálogo do MC a "PLACA DE
     ENGENHEIRO - <nome>" do ENGENHEIRO RT da obra (campo da obra; sem ele, o do formulário de obra). */
  const PALAVRAS_FRACAS = new Set(["DE", "DA", "DO", "DAS", "DOS", "E", "ENG", "ENGENHEIRO", "ENGENHEIRA"]);
  function nomeRT(o, f) { return String((o && o.rt) || (f && f.rt) || "").split(/[,;]/)[0].trim(); }
  const nomesDe = t => NN(t).split(" ").filter(p => p.length > 1 && !PALAVRAS_FRACAS.has(p));
  /* quantos nomes do RT estão no nome da placa, e se o PRIMEIRO nome está. Sobrenome sozinho não vale (família). */
  function placaBate(rt, nomePlaca) {
    const ps = nomesDe(rt), resto = NN(nomePlaca).replace(/^PLACA[^-]*-?/, " "), tem = p => new RegExp("\\b" + p + "\\b").test(resto);
    const n = ps.filter(tem).length;
    return { n: n, primeiro: !!ps.length && tem(ps[0]) };
  }
  function placaCat(rt) {
    if (!CAT || !rt || !nomesDe(rt).length) return null;
    const placas = CAT.filter(c => /^PLACA (DE )?(ENGENHEIR|RESPONSAVEL)/.test(NN(c[2]))).map(c => ({ c: c, b: placaBate(rt, c[2]) }));
    const ord = (a, b) => (b.b.n - a.b.n) || ((b.c[7] ? 1 : 0) - (a.c[7] ? 1 : 0));
    const fortes = placas.filter(x => x.b.n >= 2).sort(ord);
    if (fortes.length) return fortes[0].c;
    /* a mesma placa pode estar nas duas bases (Própria e Condomínio): conta uma vez por nome, a ativa na frente */
    const porNome = {}; placas.filter(x => x.b.primeiro).sort(ord).forEach(x => { const k = NN(x.c[2]); if (!porNome[k]) porNome[k] = x; });
    const pelo1 = Object.keys(porNome).map(k => porNome[k]), ativos = pelo1.filter(x => x.c[7]);
    if (pelo1.length === 1) return pelo1[0].c;
    if (ativos.length === 1) return ativos[0].c;
    return null;      // nenhum, ou mais de uma placa com o mesmo primeiro nome: a pessoa escolhe
  }
  function placaDoRT(ln, o, f) {
    const rt = nomeRT(o, f);
    if (!rt) { ln.aviso = "a obra está sem ENGENHEIRO RT — a placa ficou a do modelo; preencha o RT na aba Dados"; return; }
    if (!CAT) { ln.aviso = "conferir: a placa tem que ser do RT " + rt; return; }
    const c = placaCat(rt);
    if (c) { Object.assign(ln, { cod: c[1], cat: c[0], nome: c[2], un: c[3] || ln.un, rt: rt }); ln.origem += " · placa do ENGENHEIRO RT da obra (" + rt + ")"; ln.aviso = ""; }
    else Object.assign(ln, { cod: "", cat: "", nome: "PLACA DE ENGENHEIRO - " + rt, rt: rt, aviso: "não achei no catálogo do MC a placa de " + rt + " — clique em «escolher…» e indique o item" });
  }

  /* ---------------- motor: modelo + obra + formulário + Revit -> linhas ---------------- */
  function gerar(o, ctx, revit) {
    const M = MODELO, nC = Number(o.n_casas) || 0, canedo = /CANEDO/.test(NN(o.cidade)), f = ctx.form || {};
    const mult = Object.assign({}, M.multiplicadores);
    Object.keys(mult).forEach(d => { if (mult[d] === "casas") mult[d] = nC || 1; });
    /* 30/11/26 (dono): "se a obra tiver hidro diferente por casa ela vai receber um vínculo por casa" — com o HID
       montado casa a casa (cada casa com o seu projeto), o HID já vem com todas as casas: multiplicador 1 */
    if (revit && revit.hidPorCasa) mult.HID = 1;
    const temRevit = !!(revit && revit.linhas && revit.linhas.length);
    const discsRevit = {}; (revit && revit.linhas || []).forEach(r => { discsRevit[r.disc] = 1; });
    const arrimoRevit = (revit && revit.linhas || []).some(r => r.arrimo);
    const usados = new Set(), L = [], alertas = [], faltando = [];
    /* 24/11/26 (dono: "para de trazer os itens do modelo"): item do modelo que depende do Revit e não veio NÃO entra na
       planilha — fica só na lista "não vieram do Revit" da etapa, para conferir se faltou modelar/publicar */
    const falta = (it, motivo) => faltando.push({ idx: it.idx, etapa: paiDe(it.idx), cod: it.cod || "", nome: it.nome, motivo: motivo });
    (revit && revit.linhas || []).forEach(x => { if (x.dims) { const b = bancadaCat(x); x.cat = b.cod; x.perto = b.perto; } });
    /* 30/11/26: a tabela LOUÇAS E METAIS serve só para contar (tanques) — as peças dela não viram linha da planilha */
    (revit && revit.linhas || []).forEach(x => { if (x.loucas) usados.add(x); });
    /* 02/12/26: nomes do Revit que algum item FORA do arrimo usa. Item do arrimo (regra.secao) pega também a linha do
       Revit que veio sem a seção do arrimo quando nenhum item de fora a usa (ex.: blocos e canaletas do arrimo) */
    const foraArrimo = new Set();
    M.itens.forEach(i => { const r = i.regra || {}; if (r.t === "revit" && !r.secao) [i.nome].concat(r.revit || []).forEach(n => foraArrimo.add(chave(n))); });
    let seq = 0;
    const nova = (it, extra) => Object.assign({ id: "l" + (++seq), etapa: paiDe(it.idx), idx: it.idx, orig: it.idx, cod: it.cod, cat: it.cat, nome: it.nome, un: it.un, q: 0, origem: "", aviso: "",
      qref: it.q_ref ? Math.round(it.q_ref / (M.casas_ref || 2) * (nC || 1) * 100) / 100 : null }, extra);
    M.itens.forEach(it0 => {
      let it = it0;
      if (it.so_cidade === "CANEDO" && !canedo) return;
      if (it.cidade === "GOIANIA" && canedo && it.alt && it.alt.CANEDO) it = Object.assign({}, it, it.alt.CANEDO);
      const r = it.regra || {};
      /* 30/11/26: item que virou PADRÃO POR CASA mas que o Revit ainda traz (revestimento da ducha) — as linhas do Revit
         com esse nome ficam "usadas" para não entrarem de novo no fim da etapa como item sem código */
      const abs = [];
      if (r.absorve) { const re = new RegExp(r.absorve, "i"); (revit && revit.linhas || []).forEach(x => { if ((!r.disc || x.disc === r.disc) && re.test(NN(x.nome))) { usados.add(x); abs.push(x); } }); }
      if (r.cond === "arrimo" && !(f.arrimoSim === true || arrimoRevit)) return;
      if (r.cond === "fossa" && !canedo && f.semEsgoto === false) return;
      const ln = nova(it);
      if (r.variavel && r.t === "revit") ln.aviso = "item variável — conferir (Felipe)";
      if (r.conferir) ln.aviso = (ln.aviso ? ln.aviso + " · " : "") + r.conferir;
      if (r.cond === "fossa" && !canedo && !f.semEsgoto) ln.aviso = "conferir se tem rede de esgoto (formulário de obra, pergunta 10)";
      switch (r.t) {
        case "revit": {
          const ks = new Set([chave(it0.nome), chave(it.nome)].concat((r.revit || []).map(chave)));
          /* 30/11/26: o JOELHO ESG 50 x 90 saía duas vezes porque o modelo tinha o item 13.2.18 (hidráulicas) com o mesmo
             nome/código do 13.1.14 (esgoto) — o 13.2.18 saiu do modelo. Aqui NÃO se bloqueia linha já usada: o 18.1 (mão de
             obra do arrimo) e o 18.4 (reboco do arrimo) usam de propósito a mesma linha do Revit. */
          const rows = (revit && revit.linhas || []).filter(x => (ks.has(x.k) || (x.cat && it.cod && String(x.cat[1]) === String(it.cod))) && (!r.disc || x.disc === r.disc) && (r.secao ? (x.arrimo || !foraArrimo.has(x.k)) : !x.arrimo));
          if (rows.length) {
            rows.forEach(x => usados.add(x));
            const base = rows.reduce((s, x) => s + x.q, 0), m = mult[r.disc] || 1, fa = r.fator || 1;
            Object.assign(ln, { q: arred(base * m * fa, r.arred), revit: { base: base, disc: r.disc, fator: fa, arred: r.arred }, refs: refsDe(rows), unRevit: rows[0].un,
              origem: "Revit " + r.disc + ": " + numBr(base) + (m !== 1 ? " × " + m : "") + (fa !== 1 ? " × " + fa : "") });
          } else if (r.padraoSemRevit && r.padrao) {
            /* 02/12/26 (dono: "não está com o quantitativo de locação de obra no 3D"): sem a linha no Revit publicado, fica o
               padrão do modelo, com aviso — não some da planilha */
            ln.q = qtdSimples(r.padrao, nC); ln.padrao = true;
            ln.origem = "PADRÃO da base: " + descr(r.padrao, nC) + " (o Revit publicado não traz «" + ((r.revit || [])[0] || it.nome) + "»)";
            ln.aviso = (ln.aviso ? ln.aviso + " · " : "") + "sem a locação no quantitativo do Revit — ficou o padrão; publique a tabela no 3D para valer a medida do projeto";
          } else {
            falta(it, !temRevit ? "sem quantitativo do Revit" : !discsRevit[r.disc] ? (r.disc || "disciplina") + " não publicado" : "não está no quantitativo do Revit");
            return;
          }
          break;
        }
        case "cada": {
          for (let c = 1; c <= Math.max(nC, 1); c++) L.push(Object.assign(nova(it), { nome: it.nome + " — CASA " + c, q: r.f || 1, padrao: true, origem: "PADRÃO da base: " + numBr(r.f || 1) + " por casa (1 linha por casa)", aviso: ln.aviso }));
          return;
        }
        /* 30/11/26 (dono): acessórios de cozinha/banheiro "por bancada com pia ou com cuba — pia soma na de cozinha e
           cuba na de banheiro". Conta as bancadas do quantitativo do Revit; sem bancada no Revit, fica o padrão por casa */
        case "bancada": {
          const bs = (revit && revit.linhas || []).filter(x => !x.loucas && /^BANCADA\b/.test(NN(x.desc || x.nome)));
          const re = r.tipo === "pia" ? /\bPIA\b/ : /\bCUBA\b/;
          /* só vale contar se o nome das bancadas do Revit diz se é pia ou cuba; senão fica o padrão, com aviso */
          if (bs.some(x => /\b(PIA|CUBA)\b/.test(NN(x.desc || x.nome)))) {
            const as = bs.filter(x => re.test(NN(x.desc || x.nome)));
            const qt = as.reduce((t, x) => t + x.q * (mult[x.disc] || 1), 0);
            if (!qt) { falta(it, "nenhuma bancada com " + r.tipo + " no Revit"); return; }
            ln.q = arred(qt, "teto"); ln.revit = null; ln.refs = refsDe(as);
            ln.origem = "Revit: " + numBr(qt) + " bancada(s) com " + r.tipo + " (" + [...new Set(as.map(x => x.desc || x.nome))].slice(0, 3).join("; ") + ")";
          } else {
            const pd = r.padrao || { t: "casa", f: 1 };
            ln.q = qtdSimples(pd, nC); ln.padrao = true; ln.origem = "PADRÃO da base: " + descr(pd, nC);
            ln.aviso = (bs.length ? "as bancadas do Revit não dizem se são com pia ou com cuba" : "o Revit não tem a tabela de bancadas") + " — ficou o padrão; confira quantas bancadas com " + r.tipo + " a obra tem";
          }
          break;
        }
        /* 30/11/26 (dono): acessórios de área de serviço pelo número de tanques — tabela LOUÇAS E METAIS do Revit
           (vale também tanque em outra tabela). "2 BOCAS" / "DUPLO" = tanque de 2 bocas; o resto é de 1 boca */
        case "tanque": {
          /* tanque = peça da LOUÇAS E METAIS com TANQUE no nome (fora torneira, sifão, válvula… "de tanque"); sem essa
             tabela, vale a linha de outra tabela cujo nome COMEÇA com TANQUE */
          const R0 = revit && revit.linhas || [], ACESS = /TORNEIRA|SIFAO|VALVULA|REGISTRO|ENGATE|SUPORTE|ACESSORIO/;
          const dois = x => /2\s*BOCAS|DUAS BOCAS|DUPLO/.test(x.txt || NN(x.nome));
          let ts = R0.filter(x => x.loucas && /\bTANQUE\b/.test(x.txt || NN(x.nome)) && !ACESS.test(NN(x.nome)));
          if (!ts.length) { ts = R0.filter(x => !x.loucas && !usados.has(x) && /^TANQUE\b/.test(NN(x.desc || x.nome))); }
          ts.forEach(x => usados.add(x));
          if (ts.length) {
            const as = ts.filter(x => r.bocas === 2 ? dois(x) : !dois(x));
            const qt = as.reduce((t, x) => t + x.q * (mult[x.disc] || 1), 0);
            if (!qt) return;      // nenhum tanque desse tipo: a linha não entra
            ln.q = arred(qt, "teto"); ln.refs = refsDe(as);
            ln.origem = "Revit " + [...new Set(as.map(x => x.disc + " · " + x.tabela))].join(", ") + ": " + numBr(qt) + " tanque(s) de " + r.bocas + " boca" + (r.bocas === 2 ? "s" : "");
          } else {
            if (r.bocas === 2) { falta(it, "sem tanque no Revit (tabela LOUÇAS E METAIS)"); return; }
            const pd = r.padrao || { t: "casa", f: 1 };
            ln.q = qtdSimples(pd, nC); ln.padrao = true; ln.origem = "PADRÃO da base: " + descr(pd, nC);
            ln.aviso = "sem tanque no Revit (tabela LOUÇAS E METAIS) — ficou 1 de 1 boca por casa; confira";
          }
          break;
        }
        case "padrao": {
          const v = r.m === 7 ? f.p7 : f.p5;
          ln.q = Number(v) || 0; ln.origem = "formulário de obra — padrões de " + r.m + " m";
          if (v == null) ln.aviso = "formulário de obra sem a quantidade de padrões de " + r.m + " m";
          if (!ln.q && v != null) return;   // 0 padrões desse tamanho: a linha não entra
          break;
        }
        case "area_real": {
          const a = (Number(o.area_averbada) || 0) + (Number(o.area_habite) || 0);
          ln.q = Math.round(a * 100) / 100; ln.origem = "área construída real (averbada + pós habite-se)";
          if (!a) ln.aviso = "falta a área construída averbada da obra";
          break;
        }
        case "area": {
          const re = new RegExp(r.re, "i"), as = (revit && revit.areas || []).filter(x => re.test(NN(x.nome)));
          if (as.length) { const s = as.reduce((t, x) => t + x.a, 0); ln.q = arred(s, r.arred); ln.origem = "Revit: áreas " + r.re.toLowerCase() + " " + numBr(s) + " m²"; }
          else { falta(it, "nenhum ambiente " + r.re.toLowerCase() + " no Revit"); return; }
          break;
        }
        case "soma": ln.soma = r.de; ln.origem = "soma de " + r.de.join(" + "); break;
        default:
          if (r.variavel) { falta(it, "item variável, sem quantidade padrão"); return; }
          ln.q = qtdSimples(r, nC); ln.origem = "PADRÃO da base: " + descr(r, nC); ln.padrao = true;
          if (r.rt) placaDoRT(ln, o, f);
      }
      /* 02/12/26 (dono: "o quadro de distribuição já entra numa composição padrão — não precisamos dele no quantitativo,
         mas ele não pode sumir"): a linha do Revit absorvida fica ligada a este item (o 3D marca as peças) e anotada */
      if (abs.length) {
        ln.refs = (ln.refs || []).concat(refsDe(abs));
        ln.origem = (ln.origem ? ln.origem + " · " : "") + "já inclui do Revit: " + [...new Set(abs.map(x => "«" + x.nome + "» " + numBr(x.q)))].slice(0, 3).join("; ");
      }
      L.push(ln);
    });
    /* somas depois de tudo */
    L.forEach(ln => {
      if (!ln.soma) return;
      const ps = L.filter(x => ln.soma.indexOf(x.idx) >= 0), sem = ps.filter(x => !(Number(x.q) > 0));
      ln.q = Math.round(ps.reduce((s, x) => s + (Number(x.q) || 0), 0) * 100) / 100;
      if (!ln.q) { ln._sai = 1; falta({ idx: ln.orig, cod: ln.cod, nome: ln.nome }, "soma sem as linhas de " + ln.soma.join(", ")); return; }
      ln.origem = "soma de " + ps.filter(x => Number(x.q) > 0).map(x => x.idx + " (" + numBr(x.q) + ")").join(" + ");
      if (sem.length) ln.aviso = (ln.aviso ? ln.aviso + " · " : "") + "a soma está sem " + sem.map(x => x.idx).join(", ") + " (zerado) — confira";
    });
    /* o que veio do Revit e não está no modelo: entra no fim da etapa pelo índice da seção do Revit */
    (revit && revit.linhas || []).filter(x => !usados.has(x)).forEach(x => {
      const c = x.dims ? x.cat : CAT_MAP && CAT_MAP.chave[x.k];   // 25/11: item do MC com o mesmo nome (ou a mesma medida, nas bancadas)
      const et = etapaDaSecao(x.secao, x.arrimo);
      const m = mult[x.disc] || 1;
      /* 30/11/26 (dono: "esse item está aparecendo duas vezes" — GRAMA ESMERALDA pela área dos ambientes e de novo pela
         tabela QUANTITATIVO EM m²): o item do MC já está na planilha por uma regra do modelo — não entra outra linha.
         Se a linha que já existe veio do Revit, a quantidade desta tabela soma nela; senão só fica anotado na origem. */
      const rz = l => String(l.etapa || l.idx || "").split(".")[0];
      const ja = c ? L.find(l => l.cod && String(l.cod) === String(c[1]) && l.nome.indexOf(" — CASA ") < 0 && (et === "_revit" || rz(l) === String(et).split(".")[0]))
        : L.find(l => l.extra && !l.cod && l._k === x.disc + "|" + x.tabela + "|" + x.k + "|" + (x.arrimo ? 1 : 0));
      if (ja) {
        if (ja.padrao && !ja.revit) {      /* a linha era quantidade PADRÃO e o Revit traz o item: vale o Revit */
          Object.assign(ja, { q: arred(x.q * m, /^M$|^M2|^M²/i.test(x.un) ? "teto" : "nenhum"), padrao: false, revit: { base: x.q, disc: x.disc, fator: 1, arred: /^M$|^M2|^M²/i.test(x.un) ? "teto" : "nenhum" }, refs: refsDe([x]), unRevit: x.un,
            origem: "Revit " + x.disc + " (" + x.tabela + "): «" + x.nome + "» " + numBr(x.q) + (m !== 1 ? " × " + m : "") + " — no lugar do padrão da base" });
        } else if (ja.revit) { ja.revit.base += x.q; ja.q = arred(ja.revit.base * m * (ja.revit.fator || 1), ja.revit.arred); ja.refs = (ja.refs || []).concat(refsDe([x]));
          ja.origem += " + «" + x.nome + "» " + numBr(x.q) + " (" + x.tabela + ")"; }
        else { ja.origem += " · o Revit também traz «" + x.nome + "» " + numBr(x.q) + " (" + x.tabela + ") — não somado"; }
        return;
      }
      L.push({ id: "l" + (++seq), etapa: et, idx: "", cod: c ? c[1] : "", cat: c ? c[0] : "", nome: c ? c[2] : x.nome, un: c ? c[3] : x.un,
        q: arred(x.q * m, /^M$|^M2|^M²/i.test(x.un) ? "teto" : "nenhum"), revit: { base: x.q, disc: x.disc, fator: 1, arred: "teto" }, refs: refsDe([x]), unRevit: x.un,
        origem: "Revit " + x.disc + " (" + x.tabela + "): «" + x.nome + "» " + numBr(x.q) + (m !== 1 ? " × " + m : "") + (c ? " → item do MC com " + (x.dims ? "a mesma medida" : "o mesmo nome") : ""), extra: true, mcAuto: !!c,
        nomeFixo: !!(x.dims && !c), _k: x.disc + "|" + x.tabela + "|" + x.k + "|" + (x.arrimo ? 1 : 0),
        aviso: c ? "" : "não achei equivalente no MC" + (x.dims && x.perto && x.perto.length ? " (mais perto: " + x.perto.join(", ") + ")" : "") + " — clique em «escolher…» e indique o item do MC" });
    });
    if (!temRevit) alertas.push((revit && revit.erro ? "Quantitativos do Revit: " + revit.erro : "Sem quantitativos do Revit") + " — as linhas que dependem do Revit ficaram zeradas.");
    /* a soma passa a apontar para as LINHAS (o índice pode mudar na mão depois) */
    for (let i = L.length - 1; i >= 0; i--) if (L[i]._sai) L.splice(i, 1);
    L.forEach(ln => { if (ln.soma) { ln.somaIds = L.filter(x => ln.soma.indexOf(x.orig) >= 0).map(x => x.id); delete ln.soma; } });
    linhasDeGrupoFaltando(L, seq, o && o.cidade, nC).forEach(x => L.push(x));   // 26/11/26: itens dos grupos que faltaram, zerados
    renumerar(L, false); ordenar(L);   // 24/11/26: o que veio do Revit fica junto da subetapa dele, não no fim da etapa
    const R = revit && revit.linhas || [];
    const info = { temRevit: temRevit, arrimoRevit: arrimoRevit, discs: Object.keys(discsRevit),
      inexistentes: R.filter(x => /INEXISTENTE|VERIFICAR/.test(NN(x.nome))).map(x => x.disc + " · " + x.tabela + ": " + x.nome + " (" + numBr(x.q) + ")"),
      hidCaixa: R.filter(x => x.disc === "HID" && /CAIXA D.?AGUA/.test(NN(x.nome))).reduce((t, x) => t + x.q, 0),
      p5: f.p5 == null ? null : f.p5, p7: f.p7 == null ? null : f.p7, arrimoForm: f.arrimoSim == null ? null : f.arrimoSim, nC: nC };
    if (temRevit) ["ARQ", "EST", "ELE", "HID"].filter(d => !discsRevit[d] && M.itens.some(i => (i.regra || {}).disc === d)).forEach(d => alertas.push("O Revit desta obra não tem " + d + " publicado — os itens de " + d + " estão em \"não vieram do Revit\" em cada etapa."));
    return { linhas: L, mult: mult, alertas: alertas, info: info, faltando: faltando };
  }
  /* ---------------- índices (17/11: editáveis e reorganizáveis) ----------------
     Índice "8.10" = etapa 8, item 10. Mudar o índice de uma linha leva ela para a etapa e a posição do novo índice;
     "Renumerar" deixa os itens de cada etapa em sequência (1, 2, 3…) na ordem em que estão. */
  function cmpIdx(a, b) {
    const A = String(a || "").split("."), B = String(b || "").split(".");
    for (let i = 0; i < Math.max(A.length, B.length); i++) {
      if (A[i] == null) return -1; if (B[i] == null) return 1;
      const x = parseFloat(A[i]), y = parseFloat(B[i]);
      if (isNaN(x) || isNaN(y)) { const c = String(A[i]).localeCompare(String(B[i]), "pt-BR", { numeric: true }); if (c) return c; }
      else if (x !== y) return x - y;
    }
    return 0;
  }
  const chaveOrdem = l => l.idx || ((l.etapa && l.etapa !== "_revit" ? l.etapa : "9999") + ".9999");
  function ordenar(L) { const pos = new Map(L.map((l, i) => [l, i])); L.sort((a, b) => cmpIdx(chaveOrdem(a), chaveOrdem(b)) || pos.get(a) - pos.get(b)); return L; }
  /* todos=false: só as etapas com índice repetido ou linha sem índice; todos=true (ou raiz informada): numera tudo */
  function renumerar(L, todos, raiz) {
    const porPai = {}, ordem = [];
    L.forEach(l => { const p = l.idx ? paiDe(l.idx) : (l.etapa || "_revit"); if (!porPai[p]) { porPai[p] = []; ordem.push(p); } porPai[p].push(l); });
    ordem.forEach(p => {
      if (p === "_revit" || !p) return;
      if (raiz != null && String(p).split(".")[0] !== String(raiz)) return;
      const ls = porPai[p], vistos = new Set();
      let precisa = !!todos || raiz != null;
      ls.forEach(l => { if (!l.idx) precisa = true; else { const a = vistos.size; vistos.add(l.idx); if (vistos.size === a) precisa = true; } });
      if (!precisa) return;
      ls.forEach((l, i) => { l.idx = p + "." + (i + 1); l.etapa = p; });
    });
  }

  /* ---------------- CONFERÊNCIA DOS QUANTITATIVOS (17/11, pedido do dono) ----------------
     Procura o que parece erro antes de o orçamento ir para o MC — não muda nada, só aponta. */
  const unN = u => { const t = NN(u).replace(/[²2]/g, "2").replace(/\s/g, ""); if (/^M2$/.test(t)) return "M2"; if (/^(M|ML)$/.test(t)) return "M"; if (/^(UN|UND|PC|PECA|UNID)$/.test(t)) return "UN"; return t; };
  function conferir(s, o) {
    const C = [], add = (nivel, txt, id, et) => C.push({ nivel: nivel, txt: txt, id: id || null, et: et || null });
    const I = s.info || {}, nC = s.nCasas || Number(o && o.n_casas) || 1, L = s.linhas;
    L.forEach(l => {
      const nm = (l.idx ? l.idx + " · " : "") + l.nome;
      /* 25/11/26 (dono): sem comparar com o REF — ele é só um modelo e varia muito de obra para obra */
      if (l.revit && l.unRevit && l.un && unN(l.unRevit) !== unN(l.un)) add("medio", `${nm}: o Revit mede em ${l.unRevit} e o item do MC é em ${l.un}`, l.id);
      if (!l.cod) add("medio", `${nm}: sem código do MC`, l.id);
      else if (l.semCat) add("medio", `${nm}: o código ${l.cod} não está no catálogo do MC (Própria/Condomínio)`, l.id);
      else if (l.inativo) add("medio", `${nm}: o código ${l.cod} está INATIVO no MC`, l.id);
      else if (CAT_MAP && !l.custo && l.q) add("baixo", `${nm}: custo zero no catálogo do MC`, l.id);
      if (!l.idx) add("baixo", `${l.nome}: sem índice — escolha a etapa`, l.id);
    });
    const porCod = {}; L.forEach(l => { if (l.cod && l.nome.indexOf(" — CASA ") < 0) (porCod[l.cod] = porCod[l.cod] || []).push(l); });
    Object.keys(porCod).forEach(c => { if (porCod[c].length > 1) add("medio", `O código ${c} aparece ${porCod[c].length} vezes (${porCod[c].map(l => l.idx).join(", ")}) — conferir se não está em dobro`, porCod[c][0].id); });
    (I.inexistentes || []).forEach(x => add("alto", `Revit com item a verificar: ${x}`));
    /* 30/11/26: a placa de engenheiro tem que ser a do ENGENHEIRO RT da obra */
    const rt = nomeRT(o, null);
    L.filter(l => /^PLACA (DE )?ENGENHEIR/.test(NN(l.nome))).forEach(l => {
      if (!rt) add("medio", `${l.idx ? l.idx + " · " : ""}${l.nome}: a obra está sem ENGENHEIRO RT preenchido — confira de quem é a placa`, l.id);
      else if (!(b => b.n >= 2 || b.primeiro)(placaBate(rt, l.nome))) add("alto", `${l.idx ? l.idx + " · " : ""}${l.nome}: a placa não é do ENGENHEIRO RT da obra (${rt}) — troque o item (ou ⟳ Atualizar do Revit)`, l.id);
    });
    const aReal = (Number(o && o.area_averbada) || 0) + (Number(o && o.area_habite) || 0);
    const soma = origs => L.filter(l => origs.indexOf(l.orig) >= 0).reduce((t, l) => t + (Number(l.q) || 0), 0);
    if (aReal) {
      const piso = soma(["8.1", "8.2"]); if (piso) { const r = piso / aReal; if (r < 0.7 || r > 1.3) add("alto", `Pisos (8.1 + 8.2) = ${numBr(piso)} m² para ${numBr(aReal)} m² de área construída real (${Math.round(r * 100)}%) — conferir`, null, "8"); }
      const laje = soma(["4.9", "4.10"]); if (laje) { const r = laje / aReal; if (r < 0.6 || r > 1.4) add("medio", `Lajes (4.9 + 4.10) = ${numBr(laje)} m² para ${numBr(aReal)} m² de área construída (${Math.round(r * 100)}%)`, null, "4"); }
    }
    if (I.p5 != null || I.p7 != null) { const t = (Number(I.p5) || 0) + (Number(I.p7) || 0); if (t !== nC) add("alto", `Padrões de energia: ${I.p5 || 0} de 5 m + ${I.p7 || 0} de 7 m = ${t}, mas a obra tem ${nC} casas (formulário de obra)`, null, "3"); }
    const mH = Number((s.mult || {}).HID) || 1;
    if (I.hidCaixa && nC > 1 && !hidPorCasa(s)) {
      if (I.hidCaixa >= nC && mH > 1) add("alto", `O HID do Revit já tem ${I.hidCaixa} caixas d'água (parece ter as ${nC} casas) e o multiplicador está × ${mH} — ficaria em dobro`, null, "13");
      if (I.hidCaixa === 1 && mH === 1) add("alto", `O HID do Revit tem 1 caixa d'água (1 casa) e o multiplicador está × 1 — as outras ${nC - 1} casas ficam de fora`, null, "13");
    }
    if (I.arrimoForm === false && I.arrimoRevit) add("alto", "O formulário diz que NÃO tem arrimo, mas o Revit tem tabelas do arrimo", null, "18");
    if (I.arrimoForm === true && I.temRevit && !I.arrimoRevit) add("alto", "O formulário diz que tem arrimo, mas o Revit não tem as tabelas do arrimo — as linhas do arrimo ficaram sem quantidade", null, "18");
    const ord = { alto: 0, medio: 1, baixo: 2 };
    const GF = gruposFaltando(s);
    Object.keys(GF).forEach(et => { const e = MODELO && MODELO.etapas.find(x => x.idx === et);
      add("alto", `${et} · ${e ? e.nome : "etapa"}: faltando ${GF[et].map(g => g.nome).join(", ")} — costuma${GF[et].length > 1 ? "m" : ""} estar nos orçamentos de casa`, null, et); });
    /* 30/11/26 (dono: "nem sempre que uma pendência é corrigida ela some dos alertas — coloque um botão de resolvido").
       A chave é o próprio texto: se o problema mudar (outra quantidade, outro código), ele volta a aparecer. */
    const R = s.resolvidos || {};
    C.forEach(x => { x.k = x.nivel + "|" + x.txt; x.ok = R[x.k] || null; });
    return C.sort((a, b) => ord[a.nivel] - ord[b.nivel]);
  }

  /* de onde veio cada linha do Revit: disciplina, tabela, nome (chave) e se é do arrimo — o visualizador 3D usa para marcar */
  function refsDe(rows) { const v = {}; rows.forEach(x => { v[x.disc + "|" + x.tabela + "|" + x.k + "|" + (x.arrimo ? 1 : 0)] = 1; }); return Object.keys(v); }
  function qtdSimples(r, nC) {
    if (r.t === "casa") return Math.round((r.f || 0) * nC * 100) / 100;
    if (r.t === "lote") return r.f || 0;
    if (r.t === "fixo") return r.q || 0;
    return 0;
  }
  function descr(r, nC) {
    if (r.t === "casa") return numBr(r.f) + " por casa × " + nC;
    if (r.t === "lote") return numBr(r.f) + " por lote";
    if (r.t === "fixo") return "quantidade fixa";
    return "";
  }
  function paiDe(idx) { const p = String(idx || "").split("."); p.pop(); return p.join(".") || String(idx || ""); }
  function etapaDaSecao(secao, arrimo) {
    /* 02/12/26: linha do arrimo vai para a etapa do arrimo antes de tudo — o número da seção é o do Revit ("17 Muro de
       arrimo", "23.2 Blocos de concreto") e não bate com o índice do orçamento (17 aqui é Documentação final) */
    if (arrimo) { const e = MODELO.etapas.find(x => /ARRIMO/.test(NN(x.nome))); if (e) return e.idx; }
    const m = String(secao || "").match(/^(\d+(?:\.\d+)*)\s+(.*)$/);
    if (m) { const e = MODELO.etapas.find(x => x.idx === m[1]) || MODELO.etapas.find(x => NN(x.nome) === NN(m[2])); if (e) return e.idx; }
    if (/ARRIMO/.test(NN(secao))) { const e = MODELO.etapas.find(x => /ARRIMO/.test(NN(x.nome))); if (e) return e.idx; }
    return "_revit";
  }

  /* ---------------- contratos de empreiteiros (medição no MC) ----------------
     Os 4 contratos de casa de rua analisados no MC (11/11/2026). Cada contrato tem uma etapa por casa (CASA 1, CASA 2…),
     como no MC, e se liga à etapa do orçamento (vínculo por ETAPA). Os preços são o padrão de hoje e ficam editáveis aqui
     (vão salvos junto com a prévia da obra). */
  const CONTRATOS = [
    { id: "412", nome: "Cerâmica — assentamento de pisos e revestimentos", modelo: "412 - CERÂMICA", etapa: "8", tipo: "m2",
      precos: { comum: 19.5, retificado: 31.67 }, itens: [["8.1", "Piso da casa", "comum"], ["8.2", "Piso banheiro, área de serviço e garagem", "comum"],
        ["8.3", "Revestimento branco padrão", "comum"], ["8.4", "Revestimento detalhe da cozinha (retificado)", "retificado"],
        ["8.5", "Revestimento da ducha", "comum"], ["8.7", "Revestimento do box do banheiro (retificado)", "retificado"]] },
    { id: "411", nome: "Elétrica — instalações elétricas por casa", modelo: "411 - ELÉTRICA", etapa: "12", tipo: "vb", preco: 1900, item: "Instalações elétricas — empreitada" },
    { id: "406", nome: "Pintura — mão de obra por casa", modelo: "406 - PINTURA", etapa: "11", tipo: "vb", preco: 3450, item: "Pintura — empreitada" },
    { id: "372", nome: "Mestre de obras (com hidráulica)", modelo: "372 - MESTRE DE OBRAS", etapa: "16", tipo: "vb", preco: 31500, item: "Empreitada do mestre — tabela 2026-2 3Q" }
  ];
  function gerarContratos(s) {
    const nC = Math.max(Number(s.nCasas) || 1, 1), out = [];
    CONTRATOS.forEach(c => {
      const k = { id: c.id, nome: c.nome, modelo: c.modelo, etapa: c.etapa, linhas: [] };
      for (let n = 1; n <= nC; n++) {
        if (c.tipo === "vb") k.linhas.push({ casa: n, item: c.item, un: "VB", q: 1, preco: c.preco });
        else if (s.mo && s.mo.length) c.itens.forEach(([idx, nome, tp]) => {
          /* 24/11/26: com as tabelas de MÃO DE OBRA no Revit, a cerâmica de cada casa sai delas (m² da casa n) */
          const it = MODELO && MODELO.itens.find(x => x.idx === idx); if (!it) return;
          const ks = new Set([chave(it.nome)].concat(((it.regra || {}).revit || []).map(chave)));
          const rs = s.mo.filter(x => x.casa === n && ks.has(x.k)); if (!rs.length) return;
          const q = Math.round(rs.reduce((t, x) => t + x.a, 0) * 100) / 100; if (!q) return;
          k.linhas.push({ casa: n, item: nome, un: "m²", q: q, preco: c.precos[tp], tipo: tp, de: idx, fonte: "Revit · " + [...new Set(rs.map(x => x.tabela))].join(", ") + " · casa " + n });
        });
        else c.itens.forEach(([idx, nome, tp]) => {
          const l = s.linhas.find(x => (x.orig || x.idx) === idx); if (!l || !/m/i.test(l.un || "")) return;
          const q = Math.round((Number(l.q) || 0) / nC * 100) / 100; if (!q) return;
          k.linhas.push({ casa: n, item: nome, un: "m²", q: q, preco: c.precos[tp], tipo: tp, de: l.idx || idx });
        });
      }
      out.push(k);
    });
    return out;
  }
  const totalContrato = k => k.linhas.reduce((t, l) => t + (Number(l.q) || 0) * (Number(l.preco) || 0), 0);
  function contratoHtml(s, ki) {
    const k = s.contratos[ki]; if (!k) return "";
    const tot = totalContrato(k), casas = [...new Set(k.linhas.map(l => l.casa))];
    const ligadas = s.linhas.filter(l => String(l.etapa || l.idx || "").split(".")[0] === String(k.etapa));
    const orcado = ligadas.reduce((t, l) => t + (l.q || 0) * (l.custo || 0), 0);
    let h = `<div class="ct-cab"><div class="ct-h"><span class="ct-n">${escH(k.id)}</span><div class="ct-t"><b>${escH(k.nome)}</b>
        <span>modelo do MC: ${escH(k.modelo)} · uma etapa por casa · vínculo com a etapa ${escH(nomeEtapa(s, k.etapa))} do orçamento</span></div>
        <div class="ct-tt"><b>${moeda(tot)}</b><span>total do contrato</span></div></div>
      <div class="ct-cmp"><span>Etapa ${escH(k.etapa)} no orçamento (material + mão de obra): <b>${moeda(orcado)}</b> em ${ligadas.length} linhas</span>
        <span class="sp"></span><button class="bt ghost" onclick="OrcObra.refazerContratos('${escH(k.id)}')" title="Monta este contrato de novo pela planilha atual e pelo preço padrão">↻ Refazer pelos números do orçamento</button></div></div>
      <div class="ct"><table class="ct-tb"><colgroup><col><col style="width:44px"><col style="width:92px"><col style="width:100px"><col style="width:120px"></colgroup>
        <thead><tr><th>Item</th><th>Un</th><th class="n">Qtd</th><th class="n">Preço un.</th><th class="n">Total</th></tr></thead><tbody>${casas.map(c => {
          const ls = k.linhas.map((l, i) => [l, i]).filter(([l]) => l.casa === c), sub = ls.reduce((t, [l]) => t + (l.q || 0) * (l.preco || 0), 0);
          return `<tr class="cs"><td colspan="4"><b>CASA ${c}</b> <small class="mu">etapa ${c} do contrato</small></td><td class="n"><b>${moeda(sub)}</b></td></tr>` + ls.map(([l, i]) => `<tr><td>${escH(l.item)}${l.fonte ? `<small class="mu"> · ${escH(l.fonte)}</small>` : l.de ? `<small class="mu"> · linha ${escH(l.de)} do orçamento</small>` : ""}</td><td class="mu">${escH(l.un)}</td>
            <td class="n"><input type="number" step="any" min="0" value="${escH(l.q)}" onchange="OrcObra.ctEditar(${ki},${i},'q',this.value)"></td>
            <td class="n"><input type="number" step="any" min="0" value="${escH(l.preco)}" onchange="OrcObra.ctEditar(${ki},${i},'preco',this.value)"></td>
            <td class="n">${moeda((l.q || 0) * (l.preco || 0))}</td></tr>`).join("");
        }).join("") || `<tr><td colspan="5" class="mu">Sem linhas — a planilha não tem os itens desta etapa.</td></tr>`}</tbody>
        <tfoot><tr><td colspan="4"><b>TOTAL DO CONTRATO</b></td><td class="n"><b>${moeda(tot)}</b></td></tr></tfoot></table></div>
      <div class="ajuda" style="margin-top:8px">${k.id === "412" ? (s.mo && s.mo.length ? "Cerâmica: m² de cada casa pelas tabelas de MÃO DE OBRA do Revit (pisos e revestimentos)" : "Cerâmica: m² de cada piso/revestimento da planilha dividido pelas casas (o Revit não tem as tabelas de MÃO DE OBRA)") + "; R$ 19,50 o comum e R$ 31,67 o retificado (padrão — editável)." : "Valor por casa (VB), editável."} Vai salvo junto com a planilha da obra.</div>`;
    return h;
  }
  function nomeEtapa(s, idx) { const n = (s.nomesEtapa || {})[idx]; if (n) return idx + " · " + n; const e = MODELO && MODELO.etapas.find(x => x.idx === idx); return e ? e.idx + " · " + e.nome : idx; }

  /* ---------------- estado / ações ---------------- */
  function precificar(s) {
    s.linhas.forEach(ln => {
      const c = ln.cod && catDe(ln.cod);
      ln.custo = c ? Number(c[4]) || 0 : (ln.custo || 0);
      ln.semCat = !!ln.cod && !!CAT_MAP && !c;
      ln.inativo = !!c && !c[7];
      if (c) { if (!ln.nomeFixo) ln.nome = ln.nome.indexOf(" — CASA ") > 0 ? c[2] + ln.nome.slice(ln.nome.indexOf(" — CASA ")) : c[2]; ln.un = c[3] || ln.un; ln.cat = c[0]; }
    });
  }
  function total(s) { return s.linhas.reduce((t, l) => t + (Number(l.q) || 0) * (Number(l.custo) || 0), 0); }
  const avisoVivo = l => !!l.aviso && l.avisoOk !== l.aviso;
  function avisos(s) { return s.linhas.filter(l => avisoVivo(l) || l.semCat || l.inativo || (!l.cod)); }

  async function abrir(o, ctx, opts) {
    const id = sT(o.id); opts = opts || {};
    let s = ST[id];
    if (s && !opts.regerar) return s;
    s = ST[id] = ST[id] || { id: id, obraId: o.id, linhas: [], carregando: true, msg: "", aberto: {}, filtro: "", soAvisos: false };
    s.carregando = true; s.msg = "Carregando o modelo e o catálogo…"; g.OrcObra.repintar();
    try { await carregarModelo(); } catch (e) { s.carregando = false; s.erro = String(e.message || e); g.OrcObra.repintar(); return s; }
    await carregarCatalogo();
    if (!opts.regerar) {
      let p = null; try { p = await g.chamar({ action: "orcPreviaLer", obra_id: o.id }, 30000, true); } catch (e) {}
      s.podeSalvar = !p || p.podeSalvar !== false;
      s.envio = (p && p.previa && p.previa.envio) || null; s.desbloqueio = (p && p.desbloqueio) || "";
      if (p && p.ok && p.previa && p.previa.dados && Array.isArray(p.previa.dados.linhas)) {
        const d = p.previa.dados;
        { let k = 0; (d.linhas || []).forEach(l => { if (!l.id) l.id = "m" + Date.now().toString(36) + (++k); }); }     /* 30/11: linha que o robô trouxe do MC vem sem id */
        Object.assign(s, { resolvidos: d.resolvidos || {}, alertasOk: d.alertas_ok || {}, hidCasas: d.hid_casas || [], projetos: d.projetos || [], revitVisto: d.revit_visto || "", autoMud: d.auto_mud || null });
        Object.assign(s, { linhas: d.linhas, apagados: d.apagados || [], mo: d.mo || [], faltando: d.faltando || [], mult: d.mult || {}, alertas: d.alertas || [], contratos: d.contratos || null, info: d.info || null, nomesEtapa: d.nomes_etapa || {}, nCasas: d.n_casas || Number(o.n_casas) || 1, versao: p.previa.versao, salvoPor: p.previa.salvo_por,
          salvoEm: p.previa.salvo_em, revitEm: d.revit_em || "", sujo: false, carregando: false, msg: "", origemTxt: "salva" });
        lerOk(s); lerHist(s, d.proj_hist); precificar(s);
        const mig = migrarRegras(s, o); if (mig.length) { s.migrou = mig; s.sujo = true; }
        g.OrcObra.repintar(); verificarRevit(o); return s;
      }
      if (p && p.aviso) s.aviso = p.aviso;
    }
    s.msg = "Lendo os quantitativos do Revit…"; g.OrcObra.repintar();
    let rv; try { rv = await carregarRevit(o.id, { hidCasas: s.hidCasas }); } catch (e) { rv = { erro: String(e.message || e) }; }
    if (rv && rv.hidPub && !hidPorCasa(s)) s.hidCasas = rv.hidPub;      /* veio do Publicar 3D (🏠 Hidro por casa) */
    const gx = gerar(o, ctx, rv && !rv.erro ? rv : { erro: rv && rv.erro });
    if (rv && rv.hidErro) gx.alertas.push("Hidro por casa: " + rv.hidErro);
    Object.assign(s, { linhas: gx.linhas, mult: gx.mult, alertas: gx.alertas, info: gx.info, nomesEtapa: {}, mo: rv && rv.mo || [], faltando: gx.faltando || [], revitEm: rv && rv.em || "", sujo: true, carregando: false, msg: "", origemTxt: "gerada", nCasas: Number(o.n_casas) || 1,
      projetos: (rv && rv.projetos) || [], mudancas: null, rvNovo: null });
    lerOk(s); lerHist(s, null); if (rv && !rv.erro) { registrarHist(s, rv, null); revitPorCod(s, gx.linhas); }
    s.contratos = gerarContratos(s);
    precificar(s); g.OrcObra.repintar(); return s;
  }
  /* 24/11/26 (dono: "tem alguma forma de não perder o que já editei no orçamento?"). Puxa de novo os quantitativos do
     Revit e só troca as linhas que você NÃO mexeu: quantidade/código editados na mão, linhas acrescentadas e o índice
     que você deu ficam como estão; linha apagada não volta. Diferente do "Gerar de novo", que monta tudo do zero. */
  function chaveLinha(l) {
    if (!l || l.manual) return "";
    if (l.extra) return "x|" + (l.refs || []).join(",");
    if (l.grupoFalta) return "g|" + chave(l.nome);
    const suf = String(l.nome || "").indexOf(" — CASA ") > 0 ? String(l.nome).slice(String(l.nome).indexOf(" — CASA ")) : "";
    return l.orig ? "o|" + l.orig + "|" + suf : "";
  }
  /* o que o Revit (e as regras do modelo) dariam hoje, com os multiplicadores que você mudou */
  function novasDoRevit(s, o, rv) {
    const gx = gerar(o, g.ctxOrcamento ? g.ctxOrcamento(o) : {}, rv);
    const mu = Object.assign({}, s.mult || {}); if (rv.hidPorCasa) mu.HID = 1;
    gx.linhas.forEach(n => { const m = n.revit && mu[n.revit.disc]; if (m != null && m !== gx.mult[n.revit.disc]) {   // mantém o multiplicador que você mudou
      n.q = arred(n.revit.base * m * (n.revit.fator || 1), n.revit.arred); n.origem = "Revit " + n.revit.disc + ": " + numBr(n.revit.base) + (m !== 1 ? " × " + m : "") + ((n.revit.fator || 1) !== 1 ? " × " + n.revit.fator : ""); } });
    if (CAT_MAP) precificar({ linhas: gx.linhas });
    const novas = {}; gx.linhas.forEach(l => { const k = chaveLinha(l); if (k) novas[k] = l; });
    return { gx: gx, novas: novas };
  }
  /* 01/12/26 (dono: "itens duplicados continuam"): linha que o ⟳ Atualizar do Revit traz como "nova" mas cujo item do MC
     já está na planilha na mesma etapa (linha trazida do MC pela sincronização, que perde a origem; linha de uma versão
     antiga do modelo) NÃO entra de novo: casa com a que já existe. */
  const raizL = l => String(l.etapa && l.etapa !== "_revit" ? l.etapa : (l.idx || "_revit")).split(".")[0];
  function jaNaPlanilha(L, n, usadas, unicos) {
    if (!n || !n.cod || String(n.nome || "").indexOf(" — CASA ") >= 0) return null;
    const mesma = L.find(l => l !== n && !(usadas && usadas.has(l)) && l.cod && String(l.cod) === String(n.cod) && String(l.nome || "").indexOf(" — CASA ") < 0 &&
      (raizL(l) === raizL(n) || raizL(n) === "_revit" || raizL(l) === "_revit"));
    if (mesma) return mesma;
    /* 02/12/26 (dono: "os itens do quantitativo não estão sendo relacionados ao que já veio do MC"): a linha que a
       sincronização trouxe do MC fica na etapa do MC (ex.: arrimo na 18), que nem sempre é a etapa do modelo. Se ela é a
       ÚNICA linha com o código e ainda não está ligada ao Revit, o quantitativo casa com ela. */
    /* 02/12/26 (2ª): só quando o código sai UMA vez do Revit/modelo — "Estacas de 8 mm" do arrimo (18) não pode cair
       na linha das estacas da fundação (4) */
    if (!unicos || !unicos.has(String(n.cod))) return null;
    const doMc = L.filter(l => l !== n && !(usadas && usadas.has(l)) && l.cod && String(l.cod) === String(n.cod) && l.mc && !l.revit && !l.extra && !l.orig &&
      String(l.nome || "").indexOf(" — CASA ") < 0);
    return doMc.length === 1 ? doMc[0] : null;
  }
  /* 01/12/26 (dono: "o revestimento ducha continua errado — é para ele se tornar padrão por casa"; "itens duplicados
     continuam"). A planilha SALVA antes de uma mudança de regra do modelo continuava com o jeito antigo. Ao abrir, o portal
     acerta o que as regras novas mandam, sem mexer no que foi editado à mão:
       · linhas vindas do Revit que um item padrão do modelo absorve (regra.absorve — ex.: "Revestimento detalhe da ducha")
         saem; o item padrão (regra.migrar) entra se faltar;
       · o mesmo item do MC repetido na mesma etapa, quando uma das cópias é "Item novo trazido pelo ⟳ Atualizar do Revit"
         ou veio do Revit sem edição, fica uma linha só.
     Mostra o que mudou e deixa para salvar. */
  function migrarRegras(s, o) {
    if (!MODELO || !s || !s.linhas) return [];
    const feitos = [], apag = new Set(s.apagados || []), canedo = /CANEDO/.test(NN(o && o.cidade)), nC = Number(s.nCasas || (o && o.n_casas)) || 1;
    MODELO.itens.forEach(it0 => {
      let it = it0; const r = it.regra || {};
      if (it.so_cidade === "CANEDO" && !canedo) return;
      if (it.cidade === "GOIANIA" && canedo && it.alt && it.alt.CANEDO) it = Object.assign({}, it, it.alt.CANEDO);
      if (r.absorve) {
        const re = new RegExp(r.absorve, "i");
        const sai = s.linhas.filter(l => !l.editado && !l.manual && !l.orig && (l.extra || l.mc || !l.cod || String(l.cod) === String(it.cod)) && String(l.orig || "") !== it.idx &&
          (re.test(NN(l.nome)) || re.test(NN((String(l.origem || "").match(/«([^»]+)»/) || [])[1] || ""))));
        sai.forEach(l => feitos.push("saiu «" + l.nome + "» (" + numBr(l.q) + " " + (l.un || "") + ") — agora é o padrão do item " + it.idx));
        if (sai.length) s.linhas = s.linhas.filter(l => sai.indexOf(l) < 0);
      }
      if (r.migrar) {      /* linha do item que ficou com a quantidade da regra antiga (ex.: vigota "variável" zerada) */
        const q = qtdSimples(r, nC);
        s.linhas.filter(l => l.orig === it.idx && !l.editado && (Number(l.q) || 0) !== q && !l.revit).forEach(l => {
          feitos.push(it.idx + " · " + it.nome + ": " + numBr(l.q) + " → " + numBr(q) + " (" + descr(r, nC) + ")");
          Object.assign(l, { q: q, padrao: true, origem: "PADRÃO da base: " + descr(r, nC) + " (regra nova do modelo)", aviso: /variável|zerado/.test(l.aviso || "") ? "" : l.aviso });
        });
      }
      if (r.migrar && !apag.has("o|" + it.idx + "|") && !s.linhas.some(l => l.orig === it.idx || (l.cod && String(l.cod) === String(it.cod)))) {
        const q = qtdSimples(r, nC);
        s.linhas.push({ id: "g" + Date.now().toString(36) + it.idx.replace(/\./g, "_"), etapa: paiDe(it.idx), idx: it.idx, orig: it.idx, cod: it.cod, cat: it.cat, nome: it.nome, un: it.un, q: q,
          padrao: true, origem: "PADRÃO da base: " + descr(r, nC) + " (regra nova do modelo)", aviso: "" });
        feitos.push("entrou " + it.idx + " · " + it.nome + " — " + descr(r, nC));
      }
    });
    /* repetidos na mesma etapa */
    const vistos = new Map(), tira = new Set();
    s.linhas.forEach(l => {
      if (!l.cod || String(l.nome || "").indexOf(" — CASA ") >= 0) return;
      const k = String(l.cod) + "|" + raizL(l), a = vistos.get(k);
      if (!a) { vistos.set(k, l); return; }
      const novo = x => /Item novo trazido pelo/.test(x.aviso || "") || (x.extra && !x.editado);
      const [fica, sai] = novo(l) && !novo(a) ? [a, l] : novo(a) && !novo(l) ? [l, a] : (novo(l) && novo(a) ? [a, l] : [null, null]);
      if (!fica || sai.editado || sai.manual) return;
      if (!fica.editado && !fica.revit && sai.revit) Object.assign(fica, { q: sai.q, revit: sai.revit, refs: sai.refs, unRevit: sai.unRevit, origem: sai.origem });
      tira.add(sai); vistos.set(k, fica);
      feitos.push("juntei a linha repetida «" + sai.nome + "» (" + numBr(sai.q) + ") com a do índice " + (fica.idx || fica.etapa));
    });
    if (tira.size) s.linhas = s.linhas.filter(l => !tira.has(l));
    if (feitos.length) { renumerar(s.linhas, false); ordenar(s.linhas); recalcSomas(s.linhas); precificar(s); }
    return feitos;
  }
  async function atualizarRevit(o) {
    const s = ST[sT(o.id)]; if (!s || s.carregando) return;
    s.carregando = true; s.msg = "Lendo os quantitativos do Revit (suas edições ficam)…"; g.OrcObra.repintar();
    try { await carregarModelo(); await carregarCatalogo(); } catch (e) {}
    let rv; try { rv = await carregarRevit(o.id, { hidCasas: s.hidCasas }); } catch (e) { rv = { erro: String(e.message || e) }; }
    if (rv && rv.hidPub && !hidPorCasa(s)) s.hidCasas = rv.hidPub;
    if (!rv || rv.erro) { s.carregando = false; s.msg = ""; g.OrcObra.repintar(); g.toast && g.toast("Não li o Revit: " + ((rv && rv.erro) || "erro") + " — a planilha ficou como estava."); return; }
    try { registrarHist(s, rv, mudancasDoRevit(s, o, rv)); } catch (e) {}      /* a versão nova guarda o que mudou ANTES de aplicar */
    const t = aplicarRevit(s, o, rv);
    Object.assign(s, { mudancas: null, rvNovo: null });
    g.OrcObra.repintar();
    g.toast && g.toast(t + ". Confira e salve (💾).");
  }
  /* aplica na planilha o que o Revit (e as regras do modelo) dão hoje, sem mexer no que foi editado à mão.
     Usado pelo ⟳ Atualizar do Revit e, desde 02/12/26, sozinho ao abrir a planilha (verificarRevit). Devolve o resumo. */
  function aplicarRevit(s, o, rv) {
    const { gx, novas } = novasDoRevit(s, o, rv);
    revitPorCod(s, gx.linhas);
    if (rv.hidPorCasa) s.mult = Object.assign({}, s.mult, { HID: 1 });
    if (rv.hidErro) gx.alertas.push("Hidro por casa: " + rv.hidErro);
    const apagados = new Set(s.apagados || []), vistas = new Set();
    let trocadas = 0, mantidas = 0;
    let tiradas = 0;
    s.linhas = s.linhas.map(l => {
      const k = chaveLinha(l), n = k && novas[k];
      if (!n) { if (k && !l.editado) { tiradas++; return null; } return l; }   // gerada, não editada e que o Revit não traz mais: sai
      vistas.add(k);
      if (l.editado) { mantidas++; return l; }
      if ((Number(n.q) || 0) !== (Number(l.q) || 0)) trocadas++;
      return Object.assign({}, n, { id: l.id, idx: l.idx, etapa: l.etapa, somaIds: l.somaIds, obs: l.obs, avisoOk: l.avisoOk });
    }).filter(Boolean);
    // itens novos que vieram do Revit (não estavam na planilha e você não apagou): entram no fim da etapa, marcados
    const faltam = Object.keys(novas).filter(k => !vistas.has(k) && !apagados.has(k));
    let seq = Date.now(), casadas = 0;
    const usadas = new Set(), unicos = codUnicos(gx.linhas);
    faltam.forEach(k => { const n = novas[k];
      const ja = jaNaPlanilha(s.linhas, n, usadas, unicos);
      if (ja) {        /* o item já está na planilha (sem a marca de origem): casa com ele em vez de entrar repetido */
        usadas.add(ja); casadas++;
        /* 02/12/26 (2ª, dono: "o que tiver quantitativo no Revit já é para preencher"): vale também para a excluída no MC */
        if (!ja.editado) {
          if (ja.mc === "excluído no MC") delete ja.mc;
          const qMc = Number(ja.q) || 0, doMc = ja.mc && !ja.revit && !ja.orig;
          Object.assign(ja, { q: n.q, revit: n.revit, refs: n.refs, unRevit: n.unRevit, origem: n.origem, orig: n.orig || ja.orig, extra: n.extra, padrao: n.padrao });
          if (doMc && syncOn(s) && Math.abs(qMc - (Number(n.q) || 0)) > 0.0001)
            ja.aviso = "Quantidade do Revit ligada ao item que veio do MC (no MC: " + numBr(qMc) + " " + (ja.un || "") + ") — ao salvar, vai ao MC";
        }
        return;
      }
      s.linhas.push(Object.assign({}, n, { id: "r" + (seq++), idx: "", etapa: n.etapa || (n.idx ? paiDe(n.idx) : "_revit"), somaIds: null,
      aviso: "Item novo trazido pelo ⟳ Atualizar do Revit — confira" + (n.aviso ? " · " + n.aviso : "") })); });
    ordenar(s.linhas); recalcSomas(s.linhas); precificar(s); s.alertas = gx.alertas || s.alertas;
    const mig = migrarRegras(s, o).concat(completarDoRevit(s, gx.linhas)); if (mig.length) s.migrou = mig;
    s.mo = rv.mo || []; s.faltando = gx.faltando || [];
    if (s.contratos) { const nv = gerarContratos(s); s.contratos = s.contratos.map(k => { const n = nv.find(x => x.id === k.id); if (!n || k.id !== "412") return k;
      n.linhas.forEach(l => { const v = k.linhas.find(x => x.casa === l.casa && x.item === l.item); if (v) l.preco = v.preco; }); return Object.assign({}, k, { linhas: n.linhas }); }); }
    Object.assign(s, { revitEm: rv.em || s.revitEm || "", sujo: true, carregando: false, msg: "", projetos: rv.projetos || s.projetos || [] });
    return "Revit atualizado: " + trocadas + " linha(s) com quantidade nova · " + mantidas + " editada(s) por você ficaram como estavam" + (tiradas ? " · " + tiradas + " linha(s) que não vêm mais do Revit saíram" : "") +
      (faltam.length - casadas > 0 ? " · " + (faltam.length - casadas) + " item(ns) novo(s) do Revit entrou(aram) marcado(s) no fim da etapa" : "") +
      (casadas ? " · " + casadas + " já estava(m) na planilha e foi(ram) casado(s), sem repetir" : "");
  }
  /* 30/11/26 (dono: "alerta sobre alterações — sempre que tiver uma alteração no projeto, colocar um alerta; ao passar o
     mouse ou clicar, listar tudo que trocou em relação à versão antiga"). Ao abrir a planilha salva, o portal lê de novo,
     por trás, o que está publicado do Revit e compara com a planilha: quantidades que mudariam, itens novos, itens que
     saíram, código trocado, e as disciplinas publicadas de novo (com a data). Não muda nada — o ⟳ Atualizar do Revit é
     que aplica. "✓ Visto" esconde o alerta até a próxima mudança. */
  async function verificarRevit(o) {
    const s = ST[sT(o.id)]; if (!s || s.verificando) return;
    s.verificando = true;
    let rv; try { await carregarModelo(); await carregarCatalogo(); rv = await carregarRevit(o.id, { hidCasas: s.hidCasas }); } catch (e) { rv = { erro: String(e.message || e) }; }
    s.verificando = false;
    if (!rv || rv.erro || s.carregando) return;
    const M = mudancasDoRevit(s, o, rv);
    let glNovas = null; try { glNovas = novasDoRevit(s, o, rv).gx.linhas; revitPorCod(s, glNovas); } catch (e) {}
    s.mudancas = M; s.rvNovo = { em: rv.em, projetos: rv.projetos || [] };
    if (orcNoMC(s) && glNovas && s.podeSalvar !== false) {
      let fz = []; try { fz = completarDoRevit(s, glNovas); } catch (e) {}
      if (fz.length) { s.migrou = (s.migrou || []).concat(fz);
        g.toast && g.toast(fz.length + " linha(s) zerada(s) ou faltando foram preenchidas com o Revit/padrão — " + (travaEd(s) ? "libere a planilha e salve (💾) para ir ao MC" : "salve (💾) para ir ao MC")); }
    }
    registrarHist(s, rv, M);
    if (!s.projetos || !s.projetos.length) s.projetos = rv.projetos || [];
    /* 02/12/26 (dono: "sempre que mudar no Revit já atualiza na planilha automaticamente, desde que o orçamento não tenha
       sido gerado no MC — mas mantém o alerta das alterações"). Mudou alguma coisa e o orçamento ainda não está no MC
       (nem importado, nem sincronizado): aplica sozinho (o que foi editado à mão fica) e salva, se não havia edição por
       salvar. O alerta continua, com a lista do que mudou, até alguém clicar ✓ Visto — vai salvo com a planilha. */
    if ((M.lista.length || M.projetos.length) && !orcNoMC(s) && s.podeSalvar !== false) {
      const tinhaEdicao = !!s.sujo && !(s.migrou && s.migrou.length);     /* sujo só pelas regras novas do modelo: salva junto */
      let t = "";
      try { t = aplicarRevit(s, o, rv); } catch (e) { g.OrcObra.repintar(); return; }
      s.autoMud = Object.assign({}, M, { auto: true, aplicado_em: new Date().toISOString(), sig: "auto|" + M.sig });
      s.mudancas = s.autoMud; s.rvNovo = null;
      g.OrcObra.repintar();
      if (!tinhaEdicao) await salvar(o, "Projeto do Revit mudou — planilha atualizada e salva sozinha (" + t.replace(/^Revit atualizado: /, "") + ")");
      else g.toast && g.toast("Projeto do Revit mudou — " + t + ". Você tinha edições por salvar: confira e salve (💾).");
      return;
    }
    /* sem mudança nova: continua o alerta da última atualização automática até alguém dar ✓ Visto */
    if (!M.lista.length && !M.projetos.length && s.autoMud && s.revitVisto !== s.autoMud.sig) s.mudancas = s.autoMud;
    g.OrcObra.repintar();
  }
  /* o orçamento desta obra já está no MC: importado/editado pelo robô (situação FEITO) ou sincronizado */
  const orcNoMC = s => { const e = itemEnvio(s, "orcamento") || {}; return syncOn(s) || e.situacao === "FEITO"; };
  /* 02/12/26 (dono: "está muito ruim essa visualização do que só está no portal, o que está só no MC e o que está
     vinculado entre os dois — cria uma coluna só para essa info"; "foi excluído do MC, mas tem quantitativo disso, por que
     não está mostrando?"). Coluna PORTAL × MC: para cada linha, onde o item está e as três quantidades — Revit (o que o
     projeto publicado dá hoje para o código), planilha e MC (o último retrato que o robô leu). Tudo por CÓDIGO, que é como
     o robô compara. Só mostra: quem muda a quantidade é você (↩ Usar a do Revit) ou o robô. */
  /* 02/12/26 (2ª): o que o Revit e o modelo dão hoje, por código e com a etapa — as "Estacas de 8 mm" saem na fundação (4)
     e no arrimo (18) e cada linha compara com a da sua etapa */
  function revitPorCod(s, linhas) {
    const m = {};
    (linhas || []).forEach(n => { if (!n || !n.cod || String(n.nome || "").indexOf(" — CASA ") >= 0) return; (m[String(n.cod)] = m[String(n.cod)] || []).push(n); });
    s.genCod = m;
  }
  function codUnicos(linhas) {
    const c = {}; (linhas || []).forEach(n => { if (n && n.cod && String(n.nome || "").indexOf(" — CASA ") < 0) c[String(n.cod)] = (c[String(n.cod)] || 0) + 1; });
    return new Set(Object.keys(c).filter(k => c[k] === 1));
  }
  /* a linha do Revit/modelo que corresponde a esta linha da planilha: a mesma origem, senão o mesmo código na mesma
     etapa, senão o código que só sai uma vez */
  function genPara(s, l) {
    const arr = (s.genCod || {})[String(l.cod || "")]; if (!arr || !arr.length) return null;
    if (l.orig) { const o = arr.find(n => n.orig === l.orig); if (o) return o; }
    return arr.find(n => raizL(n) === raizL(l)) || (arr.length === 1 ? arr[0] : null);
  }
  /* 02/12/26 (2ª, dono: "a parte de arrimo continua errada e o que tiver quantitativo no Revit já é para preencher";
     "não está preenchendo a vigota para laje, que é em função do número de casas"). Na planilha que veio do MC
     (sincronizada), linha ZERADA que o Revit ou o padrão do modelo dá com quantidade é preenchida — inclusive a
     "excluída no MC" — e passa a ser ligada à origem (o ⟳ Atualizar do Revit acompanha). Item do REVIT que falta na
     etapa (ex.: estacas e pilares de 8 mm do arrimo) entra. O que tem quantidade não muda aqui: a mudança do Revit
     continua no alerta, para o ⟳ Atualizar do Revit. Linha editada à mão e linha apagada não voltam. */
  function completarDoRevit(s, gl) {
    if (!gl || !gl.length) return [];
    revitPorCod(s, gl);
    const feitos = [], apag = new Set(s.apagados || []), usados = new Set(), unicos = codUnicos(gl);
    s.linhas.forEach(l => { if (l.orig) { const n = gl.find(x => x.orig === l.orig); if (n) usados.add(n); } });
    s.linhas.forEach(l => {
      if (!l.cod || l.editado || l.manual || (Number(l.q) || 0) > 0 || String(l.nome || "").indexOf(" — CASA ") >= 0) return;
      const n = genPara(s, l); if (!n || !(Number(n.q) > 0) || (usados.has(n) && n.orig !== l.orig)) return;
      const exc = l.mc === "excluído no MC", fonte = n.revit || n.extra ? "Revit" : "padrão";
      Object.assign(l, { q: n.q, revit: n.revit || null, refs: n.refs, unRevit: n.unRevit, orig: n.orig || l.orig, extra: n.extra, padrao: n.padrao,
        origem: (n.origem || "") + " — preenchido sozinho (a linha estava zerada" + (exc ? ", excluída no MC" : "") + ")" });
      if (l.mc) delete l.mc;
      usados.add(n);
      feitos.push("preenchida com o " + fonte + ": " + (l.idx ? l.idx + " · " : "") + l.nome + " — " + numBr(n.q) + " " + (l.un || "") + (exc ? " (estava excluída no MC)" : ""));
    });
    let seq = Date.now();
    gl.forEach(n => {
      if (usados.has(n) || !n.cod || !(Number(n.q) > 0) || !(n.revit || n.extra)) return;
      const k = chaveLinha(n); if (k && apag.has(k)) return;
      if (n.orig && s.linhas.some(l => l.orig === n.orig)) return;
      /* código que sai uma vez só: se já está em qualquer etapa da planilha (o MC pode tê-lo em outra), não repete */
      if (s.linhas.some(l => String(l.cod || "") === String(n.cod) && (raizL(l) === raizL(n) || unicos.has(String(n.cod))))) return;
      s.linhas.push(Object.assign({}, n, { id: "r" + (seq++), idx: "", etapa: n.etapa || (n.idx ? paiDe(n.idx) : "_revit"), somaIds: null,
        aviso: "Item do Revit que faltava na planilha — entrou sozinho; confira" }));
      usados.add(n);
      feitos.push("entrou do Revit: " + n.nome + " — " + numBr(n.q) + " " + (n.un || "") + " (etapa " + raizL(n) + ")");
    });
    if (feitos.length) { ordenar(s.linhas); recalcSomas(s.linhas); precificar(s); s.sujo = true; }
    return feitos;
  }
  function vincInfo(s, l) {
    const cod = String(l.cod || ""), sy = sincro(s) || {}, on = syncOn(s), rm = on && sy.retrato && sy.retrato.mc ? sy.retrato.mc : null;
    const mesmas = cod ? s.linhas.filter(x => String(x.cod || "") === cod) : [l];
    const qPl = Math.round(mesmas.reduce((t, x) => t + (Number(x.q) || 0), 0) * 10000) / 10000;
    const qMc = rm ? (rm[cod] ? Number(rm[cod].q) || 0 : 0) : null;
    const rv = cod ? genPara(s, l) : null, qRv = rv ? Number(rv.q) || 0 : null, fonte = rv ? (rv.revit || rv.extra ? "Revit" : "Padrão") : "Revit";
    const q = Number(l.q) || 0, doMc = l.mc && l.mc !== "só no portal" && !l.revit && !l.extra && !l.orig;
    let st;
    if (!cod) st = ["sem", "✗ Sem item do MC", "escolha o código em «escolher…»"];
    else if (!on) st = orcNoMC(s) ? ["env", "📤 Enviado ao MC", "sem sincronização — o MC não volta para cá"] : ["pt0", "Só no portal", "o orçamento ainda não foi ao MC"];
    else if (l.mc === "excluído no MC") st = ["exc", "✕ Excluído no MC", "o robô zerou aqui porque saiu do MC"];
    else if (qMc > 0 && qPl > 0) st = doMc && !(qRv > 0) ? ["smc", "↓ Só no MC", "veio do MC — o Revit/modelo não tem este código"] : ["lig", "🔗 Portal + MC", "o mesmo código nos dois"];
    else if (qMc > 0) st = ["smc", "↓ Só no MC", "no MC com quantidade; aqui está 0"];
    else if (q > 0 || qPl > 0) st = ["spt", "⚠ Só no portal", "não está no MC — vai quando a planilha for salva"];
    else st = ["zer", "Fora dos dois", "0 aqui e fora do MC"];
    return { cod, st, qPl, qMc, qRv, fonte, un: l.un || (rv && rv.un) || "", n: mesmas.length, q, doMc };
  }
  function vincHtml(s, l, ro) {
    const v = vincInfo(s, l), d = (a, b) => a != null && b != null && Math.abs(a - b) > 0.0001;
    const lin = (rot, val, dif, tit) => `<div class="vc-q ${dif ? "dif" : ""}" title="${escH(tit)}"><span>${rot}</span><b>${val == null ? "—" : numBr(val)}</b></div>`;
    let h = `<div class="vc ${v.st[0]}" title="${escH(v.st[2])}">${escH(v.st[1])}</div>`;
    if (v.cod) {
      h += lin(v.fonte, v.qRv, d(v.qRv, v.q), v.qRv == null ? "O Revit publicado e o modelo não dão este código nesta etapa" : v.fonte === "Revit" ? "Quantidade que o Revit publicado dá hoje para esta linha (mesmo código, mesma etapa)" : "Quantidade padrão do modelo para esta linha");
      h += lin("Planilha", v.q, false, "Quantidade desta linha");
      if (v.qMc != null) h += lin("MC", v.qMc, d(v.qMc, v.qPl), "Quantidade do código no orçamento do Mais Controle na última leitura do robô" + (v.n > 1 ? " — compare com a soma das " + v.n + " linhas (" + numBr(v.qPl) + ")" : ""));
      if (v.n > 1) h += `<div class="vc-n" title="O robô compara pela soma do código">${v.n} linhas com este código · soma ${numBr(v.qPl)}</div>`;
      if (!ro && v.qRv > 0 && v.q === 0) h += `<button class="vc-b" title="Põe nesta linha a quantidade do ${escH(v.fonte)} (${escH(numBr(v.qRv))}). Ao salvar, o robô leva ao MC" onclick="OrcObra.usarRevit('${l.id}')">↩ Usar a do ${escH(v.fonte)}</button>`;
    }
    return h;
  }
  function mudancasDoRevit(s, o, rv) {
    const { novas } = novasDoRevit(s, o, rv), apagados = new Set(s.apagados || []), vistas = new Set(), M = [];
    const discDe = l => (l && l.revit && l.revit.disc) || (l && l.refs && l.refs[0] && String(l.refs[0]).split("|")[0]) || "";
    const nm = l => (l.idx ? l.idx + " · " : "") + l.nome;
    s.linhas.forEach(l => {
      const k = chaveLinha(l); if (!k) return;
      const n = novas[k];
      if (!n) { if (!l.editado) M.push({ t: "sai", disc: discDe(l), txt: nm(l) + " — não vem mais (" + numBr(l.q) + " " + (l.un || "") + ")" }); return; }
      vistas.add(k);
      const dq = (Number(n.q) || 0) !== (Number(l.q) || 0), dc = String(n.cod || "") !== String(l.cod || "");
      if (dq || dc) M.push({ t: "muda", disc: discDe(n) || discDe(l), ed: !!l.editado,
        txt: nm(l) + ": " + (dq ? numBr(l.q) + " → " + numBr(n.q) + " " + (n.un || l.un || "") : "") + (dc ? (dq ? " · " : "") + "código " + (l.cod || "—") + " → " + (n.cod || "—") : "") + (l.editado ? " (você editou — fica como está)" : "") });
    });
    const usadasM = new Set(), unicosM = codUnicos(Object.keys(novas).map(k => novas[k]));
    Object.keys(novas).filter(k => !vistas.has(k) && !apagados.has(k)).forEach(k => { const n = novas[k];
      const ja = jaNaPlanilha(s.linhas, n, usadasM, unicosM);
      if (ja) { usadasM.add(ja); if (!ja.editado && (Number(ja.q) || 0) !== (Number(n.q) || 0)) M.push({ t: "muda", disc: (n.revit && n.revit.disc) || "", txt: (ja.idx ? ja.idx + " · " : "") + ja.nome + ": " + numBr(ja.q) + " → " + numBr(n.q) + " " + (n.un || "") }); return; }
      M.push({ t: "entra", disc: discDe(n), txt: (n.nome || "") + " — " + numBr(n.q) + " " + (n.un || "") + " (" + (n.origem || "") + ")" }); });
    /* disciplinas publicadas de novo / que mudaram de origem */
    const ant = {}; (s.projetos || []).forEach(p => { ant[p.disc + "|" + (p.casa || "")] = p; });
    const P = [];
    /* planilha salva antes de 30/11 não guardou de onde veio cada projeto: sem base de comparação, não acusa "entrou" */
    if ((s.projetos || []).length) (rv.projetos || []).forEach(p => { const a = ant[p.disc + "|" + (p.casa || "")];
      if (!a) P.push({ disc: p.disc, txt: "entrou " + rotProjeto(p) });
      else if ((p.em && a.em && p.em !== a.em) || (p.titulo || "") !== (a.titulo || "")) P.push({ disc: p.disc, txt: rotProjeto(p) + " — antes: " + (a.titulo || "") + (a.em ? " de " + dtBr(a.em) : "") }); });
    const doRevit = M.filter(x => x.disc), regras = M.filter(x => !x.disc);
    return { lista: M, doRevit: doRevit, regras: regras, projetos: P, em: rv.em || "", sig: (rv.em || "") + "|" + M.length + "|" + P.length };
  }
  const dtBr = x => { const d = new Date(x); return isNaN(d) ? String(x || "") : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); };
  const NOME_D = { ARQ: "Arquitetura", HID: "Hidrossanitário", ELE: "Elétrico", EST: "Estrutural", TEL: "Telhado", SAN: "Sanitário" };
  function rotProjeto(p) { return (NOME_D[p.disc] || p.disc) + (p.casa ? " casa " + p.casa : "") + (p.titulo ? " de " + p.titulo : "") + (p.em ? " (publicado em " + dtBr(p.em) + ")" : ""); }
  /* VERSÕES DOS PROJETOS (30/11/26). Cada projeto (disciplina; no hidro por casa, cada casa) tem a sua lista de versões:
     v1 é a primeira vez que o portal viu o projeto nesta obra; a cada publicação que muda o quantitativo (ou a data
     própria do projeto, ou a obra de onde ele vem) entra uma versão nova, com a data e o que mudou em relação à planilha.
     Vai salvo com a planilha (dados.proj_hist) e fica também neste navegador, para valer antes de salvar. */
  const chaveProj = p => p.disc + (p.casa ? "|" + p.casa : "");
  function guardarHist(s) { try { localStorage.setItem("orc_ph_" + s.id, JSON.stringify(s.projHist || {})); } catch (e) {} }
  function lerHist(s, salvo) {
    let loc = {}; try { loc = JSON.parse(localStorage.getItem("orc_ph_" + s.id) || "{}") || {}; } catch (e) {}
    const H = {}; [salvo || {}, loc].forEach(src => Object.keys(src).forEach(k => { if (Array.isArray(src[k]) && (!H[k] || src[k].length > H[k].length)) H[k] = src[k]; }));
    s.projHist = H;
  }
  function registrarHist(s, rv, M) {
    const H = s.projHist = s.projHist || {}, agora = new Date().toISOString(); let mudou = false;
    (rv.projetos || []).forEach(p => {
      const k = chaveProj(p), h = H[k] = H[k] || [], u = h[h.length - 1];
      if (!u) { h.push({ v: 1, em: p.em || "", sig: p.sig || "", titulo: p.titulo || "", visto: agora, mud: [] }); mudou = true; return; }
      const outraObra = (u.titulo || "") !== (p.titulo || "");
      if (u.sig === (p.sig || "") && !outraObra && !(p.propria && p.em && u.em !== p.em)) return;
      const mud = (M ? M.doRevit.filter(x => x.disc === p.disc).map(x => x.txt) : []).slice(0, 80);
      if (outraObra) mud.unshift("passou a vir de " + (p.titulo || "outra obra") + " (antes: " + (u.titulo || "—") + ")");
      h.push({ v: u.v + 1, em: p.em || agora, sig: p.sig || "", titulo: p.titulo || "", visto: agora, mud: mud });
      if (h.length > 8) h.splice(0, h.length - 8);
      mudou = true;
    });
    if (mudou) guardarHist(s);
  }
  /* o que a faixa "No 3D desta obra" mostra em cada projeto: versão, data do upload e alterações */
  function infoProjetos(obraId) {
    const s = ST[sT(obraId)]; if (!s) return null;
    const P = (s.rvNovo && s.rvNovo.projetos && s.rvNovo.projetos.length ? s.rvNovo.projetos : s.projetos) || [], M = s.mudancas, H = s.projHist || {};
    const visto = !!(M && s.revitVisto === M.sig), out = {};
    P.forEach(p => {
      const h = H[chaveProj(p)] || [], u = h[h.length - 1] || null;
      const o = out[p.disc] = out[p.disc] || { v: 0, em: "", casas: [], pend: [], hist: [], lendo: !!s.verificando };
      const em = (u && u.em) || p.em || "";
      o.v = Math.max(o.v, u ? u.v : 1); if (em > o.em) o.em = em;
      o.casas.push({ casa: p.casa || 0, v: u ? u.v : 1, em: em, titulo: p.titulo || "", de: p.de || "" });
      h.slice().reverse().forEach(x => o.hist.push({ casa: p.casa || 0, v: x.v, em: x.em, titulo: x.titulo, mud: x.mud || [] }));
    });
    Object.keys(out).forEach(d => {
      const o = out[d];
      o.emTxt = o.em ? dtBr(o.em) : "";
      o.pend = M ? M.projetos.filter(x => x.disc === d).map(x => x.txt).concat(M.doRevit.filter(x => x.disc === d).map(x => x.txt)) : [];
      o.n = visto ? 0 : o.pend.length;
      o.travada = travaEd(s);
    });
    return out;
  }
  const versaoDe = (s, p) => { const h = (s.projHist || {})[chaveProj(p)] || []; return h.length ? h[h.length - 1].v : 1; };
  function projetosHtml(s) {
    const P = s.projetos || [], M = s.mudancas, vis = M && (M.lista.length || M.projetos.length) && s.revitVisto !== M.sig;
    /* 01/12/26: a lista dos projetos (versão, data, de qual obra) fica só nos chips de "Projetos do Revit", no topo da aba;
       aqui sobra o aviso de projeto alterado (ou de que ainda não leu os projetos) */
    if (!P.length && !vis && !s.verificando && !document.getElementById("m3d-lay")) return "";
    let h = `<div class="orc-proj">${P.length || document.getElementById("m3d-lay") ? "" : `<span class="mu">Projetos: ainda sem a lista (abra o ⟳ Atualizar do Revit)</span>`}`;
    if (vis) {
      const n = M.lista.length + M.projetos.length, temProj = M.doRevit.length || M.projetos.length;
      const dica = M.projetos.map(x => x.txt).concat(M.lista.map(x => x.txt)).slice(0, 14).join("\n") + (n > 14 ? "\n… e mais " + (n - 14) : "");
      h += `<button class="op-al ${temProj ? "" : "rg"}" title="${escH(dica)}" onclick="OrcObra.verMudancas()" aria-expanded="${!!s.verMud}">${temProj ? "⚠ Projeto alterado" : "ℹ Regras do orçamento mudaram"} · ${n} ${n === 1 ? "mudança" : "mudanças"}${M.auto ? " · já aplicadas na planilha" : ""} ${s.verMud ? "▾" : "▸"}</button>`;
    } else if (s.verificando) h += `<span class="mu">conferindo se o projeto mudou…</span>`;
    h += `</div>`;
    if (vis && s.verMud) {
      const grupo = (tit, L) => L.length ? `<div class="om-g"><b>${escH(tit)}</b><ul>${L.map(x => `<li class="${x.t || ""}${x.ed ? " ed" : ""}">${x.t === "entra" ? "＋ " : x.t === "sai" ? "－ " : "↻ "}${escH(x.txt)}</li>`).join("")}</ul></div>` : "";
      const porD = {}; M.doRevit.forEach(x => { (porD[x.disc] = porD[x.disc] || []).push(x); });
      h += `<div class="orc-mud"><div class="om-h">${M.auto ? "Aplicado sozinho na planilha em " + escH(dtBr(M.aplicado_em)) + " (o orçamento ainda não foi gerado no MC) — o que mudou" : "O que mudou em relação à versão desta planilha"}${M.em ? " · Revit publicado em " + escH(dtBr(M.em)) : ""}</div>
        ${M.projetos.length ? `<div class="om-g"><b>Projetos publicados de novo</b><ul>${M.projetos.map(x => `<li>📐 ${escH(x.txt)}</li>`).join("")}</ul></div>` : ""}
        ${Object.keys(porD).sort().map(d => grupo("Revit · " + (NOME_D[d] || d), porD[d])).join("")}
        ${grupo("Regras do orçamento / dados da obra", M.regras)}
        <div class="om-b">${M.auto ? "" : travaEd(s) ? `<span class="mu">🔒 a planilha está travada — libere para aplicar</span>` : `<button class="bt" onclick="OrcObra.atualizarRevit()">⟳ Aplicar (Atualizar do Revit)</button>`}<button class="bt ghost" onclick="OrcObra.mudancasVistas()">✓ Visto — esconder até a próxima mudança</button></div></div>`;
    }
    return h;
  }
  async function salvar(o, msgOk) {
    const s = ST[sT(o.id)]; if (!s) return;
    /* 02/12/26 (dono): ao salvar, a linha sem índice (item novo do Revit, linha nova) já ganha o número na etapa dela —
       o mesmo do "1-2-3 Renumerar tudo", só nas etapas com linha sem índice ou índice repetido */
    try { ordenar(s.linhas); renumerar(s.linhas, false, null); } catch (e) {}
    s.salvando = true; g.OrcObra.repintar();
    const dados = { modelo: MODELO && MODELO.versao, linhas: s.linhas.map(l => { const c = Object.assign({}, l); delete c.semCat; delete c.inativo; return c; }),
      mult: s.mult, alertas: s.alertas, revit_em: s.revitEm || "", apagados: s.apagados || [], mo: s.mo || [], faltando: s.faltando || [], total: total(s), gerado_em: new Date().toISOString(),
      n_casas: s.nCasas || null, contratos: s.contratos || null, info: s.info || null, nomes_etapa: s.nomesEtapa || {},
      /* 30/11/26: pontos da conferência resolvidos, avisos gerais vistos, hidro por casa, datas dos projetos e a última
         publicação do Revit que alguém já conferiu (o alerta de projeto alterado some até publicarem de novo) */
      resolvidos: s.resolvidos || {}, alertas_ok: s.alertasOk || {}, hid_casas: s.hidCasas || [], projetos: s.projetos || [], revit_visto: s.revitVisto || "", proj_hist: s.projHist || {},
      auto_mud: s.autoMud || null };
    let r; try { r = await g.chamar({ action: "orcPreviaSalvar", obra_id: o.id, obra: o.titulo || "", versao: s.versao == null ? null : s.versao, dados: dados }, 60000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    s.salvando = false;
    if (r && r.ok) { Object.assign(s, { versao: r.versao, salvoPor: r.salvo_por, salvoEm: r.salvo_em, sujo: false }); if (r.envio) s.envio = r.envio;
      g.toast && g.toast(r.retravou ? "Orçamento salvo ✓ — o robô leva ao Mais Controle em até 2 min e a planilha travou de novo" : (msgOk || "Orçamento salvo ✓")); }
    else if (r && r.erro === "TRAVADO_SYNC") { if (r.envio) s.envio = r.envio; g.toast && g.toast("Não salvou: a planilha está travada (sincronizada com o MC). Peça a liberação de " + quemDesbloqueia(s) + " para editar."); }
    else if (r && r.erro === "OUTRA_VERSAO") g.toast && g.toast("Não salvou: " + (r.salvo_por || "alguém") + " salvou outra versão antes. Abra de novo para ver.");
    else g.toast && g.toast("Não salvou: " + ((r && r.erro) || "erro"));
    g.OrcObra.repintar();
  }
  function baixar(o) {
    const s = ST[sT(o.id)]; if (!s) return;
    const lin = [["Etapa", "Índice", "Código", "Tipo", "Descrição", "Unidade", "Quantidade", "Custo unitário", "Total", "Origem", "Aviso", "Obs."]];
    grupos(s, true).forEach(gp => gp.linhas.forEach(l => lin.push([gp.nome, l.idx, l.cod, l.cat === "C" ? "Composição" : l.cat === "I" ? "Insumo" : "", l.nome, l.un,
      String(l.q).replace(".", ","), String(l.custo || 0).replace(".", ","), String(Math.round((l.q || 0) * (l.custo || 0) * 100) / 100).replace(".", ","), l.origem, l.aviso || "", obsLista(l).map(x => (x.q ? dtBr(x.q) + (x.por ? " " + x.por : "") + ": " : "") + x.t).join(" | ")])));
    const csv = "﻿" + lin.map(r => r.map(c => { c = String(c == null ? "" : c); return /[;"\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(";")).join("\r\n");
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = "Orcamento previo - " + (o.titulo || "obra") + ".csv"; document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  }

  /* 30/11/26 (dono: "você tem a opção de inserir um Excel com tudo já organizado"): a planilha no formato da
     IMPORTAÇÃO DE ORÇAMENTO do Mais Controle (Orçamento › Importar Excel ou PDF › Planilha modelo). Parte do próprio
     modelo do MC (orcamento/modelo-importacao-mc.xlsx) e preenche a aba "Planilha de Importação" a partir da linha 6:
     B Índice · C Tipo (Etapa/Subetapa ou Item) · D Descrição · E Unid. · F QTDE. · G..J custo unitário por
     Mão de obra / Material / Equipamento / Outros. Regras do MC: etapa só agrupa; unidade, quantidade e custo só no
     Item; o total o MC calcula; no máx. 1.500 itens. A descrição leva o código do catálogo ("nome - 1234 - Próprio",
     como no exemplo do MC). Linha com quantidade 0 fica de fora (o MC não aceita item sem quantidade). */
  const XLSX_URL = "https://cdn.sheetjs.com/xlsx-0.20.3/package/dist/xlsx.full.min.js";
  function carregarXlsx() {
    if (g.XLSX) return Promise.resolve(g.XLSX);
    return new Promise((ok, falha) => { const sc = document.createElement("script"); sc.src = XLSX_URL; sc.onload = () => g.XLSX ? ok(g.XLSX) : falha(new Error("sem XLSX"));
      sc.onerror = () => falha(new Error("não carregou o leitor de Excel")); document.head.appendChild(sc); });
  }
  function colunaCusto(l) {          /* 0 mão de obra · 1 material · 2 equipamento · 3 outros (pelo tipo do catálogo) */
    const c = catDe(l.cod), t = NN(c && c[6]);
    if (/MANPOWER|MAO DE OBRA|\bMO\b/.test(t)) return 0;
    if (/EQUIP/.test(t)) return 2;
    if (/OTHER|OUTRO/.test(t)) return 3;
    return 1;
  }
  function linhasImportacaoMC(s) {
    const out = [], fora = []; let nEt = 0, nIt = 0, tot = 0;
    grupos(s, true).forEach(gp => {
      const its = gp.linhas.filter(l => { const ok = (Number(l.q) || 0) > 0 && String(l.nome || "").trim(); if (!ok) fora.push(l); return ok; });
      if (!its.length) return;
      nEt = gp.k === "_revit" || !Number(gp.k) ? Math.max(nEt + 1, 1) : Math.max(Number(gp.k), nEt + 1);
      out.push([String(nEt), "Etapa/Subetapa", gp.nome, null, null, null, null, null, null]);
      its.forEach((l, i) => {
        const c = catDe(l.cod), base = c && c[5] ? (/PROPRI/.test(NN(c[5])) ? "Próprio" : String(c[5])) : "Próprio";
        const desc = String(l.nome).trim() + (l.cod ? " - " + l.cod + " - " + base : "");
        const custo = Math.round((Number(l.custo) || 0) * 100) / 100, cols = [0, 0, 0, 0]; cols[colunaCusto(l)] = custo;
        out.push([nEt + "." + (i + 1), "Item", desc, String(l.un || "UN").trim() || "UN", Number(l.q) || 0].concat(cols));
        nIt++; tot += (Number(l.q) || 0) * custo;
      });
    });
    return { linhas: out, etapas: out.length - nIt, itens: nIt, total: tot, fora: fora.length };
  }
  async function baixarMC(o) {
    const s = ST[sT(o.id)]; if (!s) return;
    const r = linhasImportacaoMC(s);
    if (!r.itens) { g.toast && g.toast("A planilha não tem itens com quantidade para importar"); return; }
    if (r.itens > 1500) { g.toast && g.toast("São " + r.itens + " itens — o MC importa no máximo 1.500 por vez"); return; }
    g.toast && g.toast("Montando a planilha do Mais Controle…");
    try {
      const X = await carregarXlsx();
      const buf = await (await fetch("orcamento/modelo-importacao-mc.xlsx?v=1")).arrayBuffer();
      const wb = X.read(buf, { type: "array" }), ws = wb.Sheets["Planilha de Importação"];
      if (!ws) throw new Error("o modelo do MC mudou (sem a aba Planilha de Importação)");
      X.utils.sheet_add_aoa(ws, r.linhas, { origin: "B6" });
      X.writeFile(wb, "Importar no MC - " + (o.titulo || "obra") + ".xlsx");
      g.toast && g.toast(r.etapas + " etapas e " + r.itens + " itens (" + moeda(r.total) + ")" + (r.fora ? " · " + r.fora + " linha(s) com quantidade 0 ficaram de fora" : "") + ". No MC: Orçamento › Importar Excel ou PDF.");
    } catch (e) { g.toast && g.toast("Não montou a planilha do MC: " + ((e && e.message) || e)); }
  }

  /* ---------------- tela ---------------- */
  function grupos(s, todos) {
    const et = MODELO ? MODELO.etapas : [];
    const raiz = idx => String(idx || "").split(".")[0];
    const nomeEt = idx => { const n = (s.nomesEtapa || {})[idx]; if (n) return n; const e = et.find(x => x.idx === idx); return e ? e.nome : (idx === "_revit" ? "Do Revit, sem lugar no modelo" : "Etapa nova — clique ✎ para dar nome"); };
    const G = {}, ordem = [];
    s.linhas.forEach(l => {
      if (!todos) {
        if (s.soAvisos && !(l.aviso || l.semCat || l.inativo || !l.cod)) return;
        if (s.filtro) { const f = NN(s.filtro); if (NN(l.nome).indexOf(f) < 0 && NN(l.cod).indexOf(f) < 0 && NN(obsTexto(l)).indexOf(f) < 0) return; }
      }
      const k = l.etapa === "_revit" ? "_revit" : raiz(l.etapa || l.idx);
      if (!G[k]) { G[k] = { k: k, nome: nomeEt(k), linhas: [] }; ordem.push(k); }
      G[k].linhas.push(l);
    });
    const num = k => k === "_revit" ? 9999 : Number(k) || 9998;
    return ordem.sort((a, b) => num(a) - num(b)).map(k => G[k]);
  }
  /* ---------------- 17/11: Enviar ao Mais Controle ----------------
     O envio TRAVA: depois de enviado, o botão some e só a senha da Paula (pedida aqui, conferida no Apps Script
     contra o login dela) destrava para enviar de novo. O robô do servidor escreve o andamento em s.envio. */
  const SIT_ENVIO = { "NA FILA": ["⏳", "na fila do robô do servidor — ele olha a cada 2 min; com o MC ocupado por outro robô pode levar uns 15 min"],
    "TRABALHANDO": ["⚙", "o robô está trabalhando"], "PRÉVIA PRONTA": ["👀", "prévia pronta — o robô leu o Mais Controle e guardou uma cópia; ainda não gravou nada"],
    "FEITO": ["✓", "lançado no Mais Controle"], "ERRO": ["⚠", "o robô não conseguiu"] };
  /* 17/11 (mo17): um envio por ITEM — "orcamento" e "ct:<id>" de cada contrato —, cada um com a sua trava (só a senha
     da Paula destrava), a sua situação e o seu resultado. O formato antigo (um envio só) vira o item do orçamento. */
  function normEnvio(e) {
    e = e || {};
    if (e.itens) return e;
    const it = {}; Object.keys(e).forEach(k => { if (k !== "historico") it[k] = e[k]; });
    return { itens: e.pedido_em ? { orcamento: it } : {}, historico: e.historico || [] };
  }
  const itemEnvio = (s, item) => (normEnvio(s.envio).itens || {})[item] || null;
  const travado = (s, item) => !!(itemEnvio(s, item) || {}).travado;
  /* 30/11 (v21): portal ⇄ MC sempre iguais. Depois que o robô importou o orçamento no MC, envio.sync.ligado: o robô leva
     ao MC o que for salvo aqui e traz para cá o que mudar lá (a última mudança vence). Editar À MÃO a planilha precisa da
     liberação (senha de Paula ou Felipe); salvou, o robô leva ao MC e a planilha trava de novo. O que o robô traz do MC
     não precisa de liberação. */
  const sincro = s => ((normEnvio(s.envio).sync) || null);
  const syncOn = s => !!(sincro(s) || {}).ligado;
  const travaEd = s => syncOn(s) && travado(s, "orcamento");
  /* 02/12/26 (dono: "esses erros devem ser listados aqui e ter a opção de clicar em resolvido"): o que o robô não
     conseguiu pôr no MC (item sem código, código que o MC não acha, cliente vazio) vira uma lista com ✓ Resolvido.
     O "resolvido" fica no envio (envio.itens.orcamento.resolvidos), salvo pelo Apps Script (orcPendenciaResolver). */
  function pendenciasMC(s, item) {
    const e = itemEnvio(s, item || "orcamento") || {}, rb = e.robo || {}, R = e.resolvidos || {};
    const L = (rb.pendencia ? [String(rb.pendencia)] : []).concat((rb.fora_do_mc || []).map(String));
    if (!L.length) return "";
    const abertas = L.filter(t => !R[t.slice(0, 300)]);
    const dt = x => x ? new Date(x).toLocaleString("pt-BR") : "";
    const q = "'" + (item || "orcamento") + "'";
    return `<div class="oe-pend ${abertas.length ? "" : "ok"}"><div class="op-h">${abertas.length ? "⚠ Pendências do envio ao MC · " + abertas.length + " em aberto" : "✓ Pendências do envio ao MC resolvidas"}</div><ul>
      ${L.map((t, i) => { const r = R[t.slice(0, 300)];
        return r ? `<li class="ok"><span>✓ ${escH(t)}</span><small class="mu">resolvido por ${escH(r.por || "")} em ${escH(dt(r.em))}</small></li>`
          : `<li><span>${escH(t)}</span><button class="bt ghost" ${s.podeSalvar === false ? "disabled" : ""} onclick="OrcObra.pendResolver(${q},${i})">✓ Resolvido</button></li>`; }).join("")}</ul></div>`;
  }
  async function pendResolver(o, item, i) {
    const s = ST[sT(o.id)]; if (!s) return;
    const e = itemEnvio(s, item) || {}, rb = e.robo || {};
    const L = (rb.pendencia ? [String(rb.pendencia)] : []).concat((rb.fora_do_mc || []).map(String)), t = L[i];
    if (!t) return;
    let r; try { r = await g.chamar({ action: "orcPendenciaResolver", obra_id: o.id, item: item, texto: t.slice(0, 300) }, 60000); } catch (x) { r = { ok: false, erro: "sem conexão" }; }
    if (r && r.ok && r.envio) s.envio = r.envio;
    g.toast && g.toast(r && r.ok ? "Marcado como resolvido ✓" : "Não marcou: " + (ERR_ENVIO[r && r.erro] || (r && r.erro) || "erro"));
    g.OrcObra.repintar();
  }
  function syncBloco(s) {
    const sy = sincro(s) || {}, u = sy.ultimo || {}, e = itemEnvio(s, "orcamento") || {};
    const dt = x => x ? new Date(x).toLocaleString("pt-BR") : "";
    const ult = (normEnvio(s.envio).historico || []).filter(x => x.acao === "desbloqueio" && x.item === "orcamento").slice(-1)[0];
    const feitos = (u.feitos || []).slice(0, 8), avisos = (u.avisos || []).slice(0, 6);
    const lerPend = sy.ler_agora && sy.ler_agora.em && (!sy.mc_lido_em || new Date(sy.ler_agora.em) > new Date(sy.mc_lido_em));
    const ultTxt = u.erro ? `⚠ ${escH(u.erro)}` : u.simulado ? `só simulando — ${escH(u.msg || "falta a chave do dono no servidor")}` : feitos.length ? `${feitos.length} mudança(s)` : "nada a acertar";
    return `<div class="orc-envio sync ${u.erro || avisos.length ? "erro" : "ok"}">
      <div class="oe-t">🔄 <b>Sincronizado com o Mais Controle</b> desde ${escH(dt(sy.desde))}
        <span class="oe-sit">o que for salvo aqui vai para o MC em até 2 min · o que mudar no MC vem para cá em até 10 min · vale a última mudança</span></div>
      <div class="oe-m">Última conferência do robô: <b>${escH(dt(u.quando || sy.passada_em) || "ainda não")}</b> · ${ultTxt}</div>
      ${feitos.length ? `<div class="oe-m">${feitos.map(escH).join("<br>")}</div>` : ""}
      ${avisos.length ? `<div class="oe-m rd">${avisos.map(escH).join("<br>")}</div>` : ""}
      ${pendenciasMC(s, "orcamento")}
      ${e.travado ? `<div class="oe-m">🔒 A planilha está <b>travada</b>: para editar à mão, peça a liberação (senha: ${escH(quemDesbloqueia(s))}).</div>`
        : `<div class="oe-m">✏ <b>Liberada para editar</b>${ult ? " por " + escH(ult.por || "") + " com a senha de " + escH(ult.autorizou || "") : ""}. Ao salvar, o robô leva as mudanças ao MC e a planilha trava de novo.</div>`}
      ${lerPend ? `<div class="oe-m">⚡ Leitura do MC pedida por <b>${escH(sy.ler_agora.por || "")}</b> em ${escH(dt(sy.ler_agora.em))} — o robô lê na próxima rodada (até 2 min).</div>` : ""}
      <div class="oe-b"><button class="bt ghost" onclick="OrcObra.envioAtualizar()">↻ Atualizar situação</button>
        <button class="bt ghost" ${lerPend || s.podeSalvar === false ? "disabled" : ""} title="Pede ao robô para ler o MC agora (sem esperar os 10 min)" onclick="OrcObra.syncLerAgora()">⚡ Ler o MC agora</button>
        ${e.travado ? `<button class="bt ghost" onclick="OrcObra.desbloquear('orcamento')">🔓 Liberar para editar (senha: ${escH(quemDesbloqueia(s))})</button>` : ""}</div>
    </div>`;
  }
  function rotuloItem(s, item) {
    if (item === "orcamento") return "o orçamento da obra";
    const k = (s.contratos || []).find(x => "ct:" + x.id === item);
    return k ? "o contrato " + k.id + " · " + k.nome.split(" — ")[0] : "o contrato " + item.slice(3);
  }
  /* quem pode desbloquear o envio (mo19, 30/11: Paula ou Felipe) — o servidor manda "Paula ou Felipe";
     o servidor antigo mandava só o nome da Paula */
  function quemDesbloqueia(s) {
    const v = String(s.desbloqueio || "Paula ou Felipe");
    return / ou /.test(v) ? v : v.split(" ")[0];
  }
  function envioBloco(s, item) {
    if (item === "orcamento" && syncOn(s)) return syncBloco(s);
    const e = itemEnvio(s, item), rot = rotuloItem(s, item), q = "'" + item + "'";
    const nomeP = quemDesbloqueia(s);
    if (e && e.travado) {
      const sit = SIT_ENVIO[e.situacao] || ["•", String(e.situacao || "").toLowerCase()], rb = e.robo || {};
      const mudou = s.versao && e.versao && Number(s.versao) !== Number(e.versao);
      return `<div class="orc-envio ${e.situacao === "ERRO" ? "erro" : e.situacao === "FEITO" ? "ok" : ""}">
        <div class="oe-t">🔒 <b>${escH(rot.charAt(0).toUpperCase() + rot.slice(1))} foi enviado ao Mais Controle</b>${e.modo === "novo" ? " como <b>🆕 orçamento novo</b>" : e.modo === "editar" ? " para <b>✏ editar</b>" : e.modo === "ligar" ? " para <b>🔗 ligar a sincronização</b>" : ""} em ${escH(new Date(e.pedido_em).toLocaleString("pt-BR"))} por <b>${escH(e.pedido_por || "")}</b> · versão ${escH(e.versao)} · ${escH(moeda(e.total || 0))}
          <span class="oe-sit">${sit[0]} ${escH(sit[1])}</span></div>
        ${rb.msg ? `<div class="oe-m">${escH(rb.msg)}</div>` : ""}
        ${rb.copia ? `<div class="oe-m">Cópia de segurança do que estava no MC: <b>${escH(rb.copia)}</b></div>` : ""}
        ${pendenciasMC(s, item)}
        ${mudou ? `<div class="oe-m rd">A planilha mudou depois do envio (agora versão ${escH(s.versao)}). O Mais Controle recebe a versão ${escH(e.versao)}; para mandar a nova é preciso desbloquear.</div>` : ""}
        <div class="oe-b"><button class="bt ghost" onclick="OrcObra.envioAtualizar()">↻ Atualizar situação</button>
          <button class="bt ghost" onclick="OrcObra.desbloquear(${q})">🔓 Desbloquear (senha: ${escH(nomeP)})</button>
          ${item === "orcamento" && ["NA FILA", "TRABALHANDO"].indexOf(e.situacao) < 0 ? `<button class="bt ligmc" ${s.podeSalvar === false || s.salvando ? "disabled" : ""} title="Liga esta planilha ao orçamento que já está no Mais Controle, sem apagar nada. Como o envio está travado, pede a senha de ${escH(nomeP)}" onclick="OrcObra.ligarMC()">🔗 Ligar ao orçamento do MC</button>` : ""}</div>
      </div>`;
    }
    const pode = s.podeSalvar !== false && s.salvoEm && !s.sujo && !s.salvando;
    const tit = s.podeSalvar === false ? "Sem permissão para enviar" : !s.salvoEm ? "Salve a planilha antes de enviar" : s.sujo ? "Há alterações não salvas — salve antes de enviar" : "Envia esta versão salva ao Mais Controle";
    const ult = e && (normEnvio(s.envio).historico || []).filter(x => x.acao === "desbloqueio" && x.item === item).slice(-1)[0];
    /* 16/12/26 (equipe: "não achamos o botão para ligar o portal ao MC nas obras em que o orçamento não foi feito pelo
       portal"): a ligação era a 3ª opção dentro do Enviar, que só libera com a planilha salva. Agora tem botão próprio,
       sempre à vista; ele salva a planilha sozinho antes de pedir a ligação ao robô. */
    const podeLig = s.podeSalvar !== false && !s.salvando && !s.carregando;
    const btLigar = item !== "orcamento" ? "" : `<button class="bt ligmc" ${podeLig ? "" : "disabled"} title="${escH(podeLig ? "O orçamento desta obra já foi feito direto no Mais Controle? Liga os dois sem apagar nada" : s.podeSalvar === false ? "Sem permissão para ligar" : "Espere terminar de salvar")}" onclick="OrcObra.ligarMC()">🔗 Ligar ao orçamento do MC</button>`;
    return `<div class="orc-envio pronto"><span>📤 Enviar <b>${escH(rot)}</b> ao Mais Controle${e ? ` <small class="mu">· desbloqueado${ult ? " por " + escH(ult.por || "") + " com a senha de " + escH(ult.autorizou || "") : ""}; último envio em ${escH(new Date(e.pedido_em).toLocaleString("pt-BR"))} (versão ${escH(e.versao)})</small>` : ""}${!pode ? ` <small class="mu">· ${escH(tit)}</small>` : ""}${item === "orcamento" ? `<br><small class="mu">Orçamento já feito direto no Mais Controle? Use <b>🔗 Ligar ao orçamento do MC</b>.</small>` : ""}</span>
      <span class="oe-b">${btLigar}<button class="bt envmc" ${pode ? "" : "disabled"} title="${escH(tit)}" onclick="OrcObra.enviarMC(${q})">📤 Enviar ${item === "orcamento" ? "orçamento" : "contrato " + escH(item.slice(3))}</button></span></div>`;
  }
  function janela(htmlInt) {
    fecharJanela();
    const d = document.createElement("div"); d.className = "orc-mod"; d.id = "orc-mod";
    d.innerHTML = `<div class="om-c" role="dialog" aria-modal="true">${htmlInt}</div>`;
    d.addEventListener("mousedown", ev => { if (ev.target === d) fecharJanela(); });
    document.body.appendChild(d);
    return d;
  }
  function fecharJanela() { const d = document.getElementById("orc-mod"); if (d) d.remove(); }
  function confirmarEnvio(o, item) {
    const s = ST[sT(o.id)]; if (!s) return;
    let corpo;
    if (item === "orcamento") {
      const CF = conferir(s, o).filter(x => !x.ok), nAlto = CF.filter(x => x.nivel === "alto").length;
      corpo = `<div class="om-l"><span>Total previsto</span><b>${moeda(total(s))} · ${s.linhas.length} linhas</b></div>
        ${nAlto ? `<div class="om-av">⚠ A conferência apontou <b>${nAlto} possíveis erros</b>. Confira antes de enviar.</div>` : ""}
        <fieldset class="om-modo"><legend>Como o robô faz no Mais Controle</legend>
          <label class="om-op"><input type="radio" name="om-modo" value="editar" checked><span><b>✏ Editar orçamento</b> — acha o orçamento desta obra no MC, <b>guarda uma cópia do que está lá</b> e coloca no lugar o desta planilha (com as etapas e os índices daqui). Se a obra ainda não tiver orçamento, ele cria.</span></label>
          <label class="om-op"><input type="radio" name="om-modo" value="novo"><span><b>🆕 Criar novo orçamento</b> — no orçamento que já existe: confere se todas as pastas de Arquivos estão com <i>“Compartilhar esta pasta na rotina de Gestão”</i>, habilita o <i>Editar Orçamento</i>, guarda a cópia e <b>remove o orçamento</b> (⋮ › Remover › CONFIRMAR). Depois clica em NOVO, escolhe a obra pelo endereço, confere o cliente (sem cliente vira alerta), Começar, e segue o mesmo caminho do editar.</span></label>
          <label class="om-op"><input type="radio" name="om-modo" value="ligar"><span><b>🔗 Só ligar a sincronização</b> — não apaga nem coloca nada por cima. Se o orçamento da obra no MC <b>tem itens</b>, o robô lê tudo e relaciona pelo código: o que está nos dois fica com a quantidade do MC, o que só está no MC entra aqui, e <b>o que só está aqui fica, destacado</b> (⚠ só no portal). Se está <b>vazio</b>, esta planilha é a base e o robô importa. Depois, portal e MC ficam sempre iguais. O robô lê o MC na próxima rodada (até 2 min).</span></label>
        </fieldset>
        <p class="mu">Os contratos vão cada um pela guia dele.</p>`;
    } else {
      const k = (s.contratos || []).find(x => "ct:" + x.id === item); if (!k) return;
      const casas = new Set(k.linhas.map(l => l.casa)).size;
      corpo = `<div class="om-l"><span>Contrato</span><b>${escH(k.id)} · ${escH(k.nome)}</b></div>
        <div class="om-l"><span>Modelo no MC</span><b>${escH(k.modelo || "")}</b></div>
        <div class="om-l"><span>Total</span><b>${moeda(totalContrato(k))} · ${casas} casa(s) · ${k.linhas.length} linhas</b></div>
        <p>O robô do servidor procura este contrato da obra no Mais Controle; se já existir, <b>guarda uma cópia</b> e acerta pelo desta guia; se não existir, cria pelo modelo ${escH(k.modelo || "")}, uma etapa por casa ligada à etapa ${escH(k.etapa)} do orçamento.</p>`;
    }
    janela(`<h3>📤 Enviar ${escH(rotuloItem(s, item))} ao Mais Controle</h3>
      <div class="om-l"><span>Obra</span><b>${escH(o.titulo || "")}</b></div>
      <div class="om-l"><span>Versão salva</span><b>${escH(s.versao)} — ${escH(s.salvoPor || "")}, ${escH(new Date(s.salvoEm).toLocaleString("pt-BR"))}</b></div>
      ${corpo}
      <p class="om-tr">🔒 Depois de enviar, o envio ${item === "orcamento" ? "do orçamento" : "deste contrato"} fica <b>travado</b>: só a senha de quem pode desbloquear (${escH(quemDesbloqueia(s))}) libera para enviar de novo. Os outros itens continuam livres.</p>
      <div class="om-b"><button class="bt ghost" onclick="OrcObra.fecharJanela()">Cancelar</button><button class="bt envmc" id="om-ok" onclick="OrcObra.enviarConfirmado('${item}')">📤 Enviar</button></div>`);
  }
  const ERR_ENVIO = { SALVE_ANTES: "Salve a planilha antes de enviar (a versão salva mudou).", JA_ENVIADO: "Esta obra já foi enviada — o envio está travado.", NAO_SALVO: "Salve a planilha antes de enviar.",
    FALTA_COLUNA_ENVIO: "Falta preparar o Supabase para o envio (coluna envio da orc_previas).", SEM_PERMISSAO: "Sem permissão para enviar.",
    SENHA_INCORRETA: "Senha incorreta.", BLOQUEADO: "Muitas tentativas erradas — espere alguns minutos e tente de novo.", INFORME_A_SENHA: "Digite a senha.",
    SEM_LOGIN_PAULA: "Não achei o login da Paula nem do Felipe no portal (LOGINS).", MAIS_DE_UMA_PAULA: "Há mais de um login com Paula — falta dizer qual (Propriedade ORC_DESBLOQUEIO_LOGIN).", NAO_ENVIADO: "Este item não tem envio para desbloquear.", JA_SINCRONIZADO: "O orçamento já está sincronizado com o Mais Controle — cada salvar vai sozinho.", ITEM_INVALIDO: "Item inválido.", NAO_SINCRONIZADO: "O orçamento desta obra ainda não está sincronizado com o Mais Controle.", CONTRATO_NAO_SALVO: "Este contrato não está na versão salva — salve a planilha antes." };
  async function enviarConfirmado(o, item) {
    const s = ST[sT(o.id)]; if (!s) return;
    const b = document.getElementById("om-ok"); if (b) { b.disabled = true; b.textContent = "Enviando…"; }
    /* 01/12/26 (dono, PDF "Melhorias e ajustes", item 1): orçamento vai como EDITAR (o fluxo combinado) ou CRIAR NOVO */
    const mo = document.querySelector('input[name="om-modo"]:checked'), modo = item === "orcamento" && mo ? mo.value : undefined;
    if (modo === "ligar" && !confirm("Só ligar a sincronização: se o orçamento do MC já tiver itens, as quantidades DESTA PLANILHA passam a ser as do MC e os itens que só estão no MC entram aqui. O que só está aqui fica, destacado. Confirma?")) { if (b) { b.disabled = false; b.textContent = "📤 Enviar"; } return; }
    if (modo === "novo" && !confirm("Criar novo orçamento: o robô vai REMOVER o orçamento desta obra que já está no Mais Controle (depois de guardar a cópia) e criar outro do zero. Confirma?")) { if (b) { b.disabled = false; b.textContent = "📤 Enviar"; } return; }
    let r; try { r = await g.chamar({ action: "orcEnviarMC", obra_id: o.id, versao: s.versao, item: item, modo: modo }, 60000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (r && (r.ok || r.erro === "JA_ENVIADO") && r.envio) s.envio = r.envio;
    fecharJanela();
    g.toast && g.toast(r && r.ok ? "Enviado para a fila do robô ✓ — o envio ficou travado" : "Não enviou: " + (ERR_ENVIO[r && r.erro] || (r && r.erro) || "erro"));
    g.OrcObra.repintar();
  }
  /* 16/12/26: "🔗 Ligar ao orçamento do MC" — o mesmo modo "ligar" do envio, sem precisar achar a opção nem salvar antes.
     Envio travado (ex.: prévia antiga) continua pedindo a senha de quem desbloqueia. */
  function pedirLigar(o) {
    const s = ST[sT(o.id)]; if (!s) return;
    if (travado(s, "orcamento")) { pedirDesbloqueio(o, "orcamento", true); return; }
    const salvaAntes = !s.salvoEm || s.sujo;
    janela(`<h3>🔗 Ligar ao orçamento do Mais Controle</h3>
      <div class="om-l"><span>Obra</span><b>${escH(o.titulo || "")}</b></div>
      <p>Para obra com o orçamento já feito direto no MC. O robô acha o orçamento pelo endereço, <b>não apaga nada</b> e relaciona os itens pelo código:</p>
      <ul class="om-ul"><li>está nos dois: vale a <b>quantidade do MC</b>;</li><li>só no MC: <b>entra aqui</b>;</li><li>só aqui: fica, destacado (<b>⚠ só no portal</b>);</li><li>orçamento do MC <b>vazio</b>: esta planilha é importada nele.</li></ul>
      <p class="mu">Depois disso, portal e MC ficam sincronizados nos dois sentidos, e a planilha trava: para editar aqui é preciso a senha de ${escH(quemDesbloqueia(s))}.${salvaAntes ? " A planilha vai ser salva antes de ligar." : ""}</p>
      <div class="om-er" id="om-er"></div>
      <div class="om-b"><button class="bt ghost" onclick="OrcObra.fecharJanela()">Cancelar</button><button class="bt envmc" id="om-ok" onclick="OrcObra.ligarConfirmado()">🔗 Ligar</button></div>`);
  }
  async function ligarConfirmado(o) {
    const s = ST[sT(o.id)]; if (!s || s.salvando) return;
    const b = document.getElementById("om-ok"), er = t => { const e = document.getElementById("om-er"); if (e) e.textContent = t; if (b) { b.disabled = false; b.textContent = "🔗 Ligar"; } };
    if (b) { b.disabled = true; b.textContent = "Ligando…"; }
    if (!s.salvoEm || s.sujo) {
      await salvar(o, "Planilha salva ✓ — ligando ao Mais Controle…");
      if (!s.salvoEm || s.sujo) { er("Não liguei: a planilha não foi salva. Tente de novo."); return; }
    }
    let r; try { r = await g.chamar({ action: "orcEnviarMC", obra_id: o.id, versao: s.versao, item: "orcamento", modo: "ligar" }, 60000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (r && (r.ok || r.erro === "JA_ENVIADO" || r.erro === "JA_SINCRONIZADO") && r.envio) s.envio = r.envio;
    if (!(r && r.ok)) { er("Não liguei: " + (ERR_ENVIO[r && r.erro] || (r && r.erro) || "erro")); g.OrcObra.repintar(); return; }
    fecharJanela();
    g.toast && g.toast("Pedido na fila ✓ — o robô liga em até 2 min (até 15 com o MC ocupado). Use ↻ Atualizar situação");
    g.OrcObra.repintar();
  }
  let LIGAR_DEPOIS = "";      /* obra que pediu a ligação com o envio travado: desbloqueou, abre a janela de ligar */
  function pedirDesbloqueio(o, item, ligar) {
    const s = ST[sT(o.id)]; if (!s) return;
    LIGAR_DEPOIS = ligar ? sT(o.id) : "";
    const nome = quemDesbloqueia(s), varios = / ou /.test(nome);
    janela(`<h3>🔓 ${item === "orcamento" && syncOn(s) ? "Liberar a planilha para editar" : "Desbloquear o envio " + escH(rotuloItem(s, item).replace(/^o /, "do "))}</h3>
      <p>Quem desbloqueia: <b>${escH(nome)}</b>. ${varios ? "Peça para um deles digitar a própria senha do portal." : "Peça para digitar a senha do portal."}</p>
      <input type="password" id="om-senha" autocomplete="off" placeholder="Senha (${escH(nome)})" onkeydown="if(event.key==='Enter')OrcObra.desbloquearConfirmado('${item}')">
      <div class="om-er" id="om-er"></div>
      <div class="om-b"><button class="bt ghost" onclick="OrcObra.fecharJanela()">Cancelar</button><button class="bt" id="om-ok" onclick="OrcObra.desbloquearConfirmado('${item}')">Desbloquear</button></div>`);
    setTimeout(() => { const i = document.getElementById("om-senha"); if (i) i.focus(); }, 30);
  }
  async function desbloquearConfirmado(o, item) {
    const s = ST[sT(o.id)]; if (!s) return;
    const i = document.getElementById("om-senha"), er = document.getElementById("om-er"), b = document.getElementById("om-ok");
    const senha = i ? i.value : ""; if (!senha) { if (er) er.textContent = "Digite a senha."; return; }
    if (b) { b.disabled = true; b.textContent = "Conferindo…"; }
    let r; try { r = await g.chamar({ action: "orcEnvioDesbloquear", obra_id: o.id, senha: senha, item: item }, 60000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (i) i.value = "";
    if (r && r.ok) { s.envio = r.envio; fecharJanela(); g.toast && g.toast(item === "orcamento" && syncOn(s) ? "Planilha liberada para editar ✓ — ao salvar, o robô leva ao MC" : "Envio desbloqueado ✓"); g.OrcObra.repintar();
      if (LIGAR_DEPOIS === sT(o.id) && item === "orcamento") { LIGAR_DEPOIS = ""; pedirLigar(o); } return; }
    if (b) { b.disabled = false; b.textContent = "Desbloquear"; }
    if (er) er.textContent = (ERR_ENVIO[r && r.erro] || (r && r.erro) || "erro") + (r && r.restantes != null ? " Restam " + r.restantes + " tentativa(s)." : "") + (r && r.nomes && r.nomes.length ? " (" + r.nomes.join(", ") + ")" : "");
  }
  /* 01/12/26 (dono): forçar a leitura do MC na hora — o robô relê na próxima rodada (até 2 min), sem esperar os 10 min */
  async function syncLerAgora(o) {
    const s = ST[sT(o.id)]; if (!s) return;
    let r; try { r = await g.chamar({ action: "orcSyncLerAgora", obra_id: o.id }, 60000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (r && r.ok && r.envio) s.envio = r.envio;
    g.toast && g.toast(r && r.ok ? "Pedido ✓ — o robô lê o Mais Controle na próxima rodada (até 2 min)" : "Não pediu: " + (ERR_ENVIO[r && r.erro] || (r && r.erro) || "erro"));
    g.OrcObra.repintar();
  }
  async function envioAtualizar(o) {
    const s = ST[sT(o.id)]; if (!s) return;
    let p = null; try { p = await g.chamar({ action: "orcPreviaLer", obra_id: o.id }, 30000, true); } catch (e) {}
    /* 16/12/26: ao ligar, o robô troca a planilha (quantidades e itens do MC): só trocar a situação deixava a tela com a
       planilha velha. Versão nova no servidor e nada por salvar aqui (ou acabou de ligar) → lê a planilha de novo. */
    if (p && p.ok && p.previa) {
      const ligou = !syncOn(s) && !!((normEnvio(p.previa.envio).sync) || {}).ligado;
      if (Number(p.previa.versao) !== Number(s.versao) && (ligou || !s.sujo)) { delete ST[sT(o.id)]; await abrir(o, g.ctxOrcamento ? g.ctxOrcamento(o) : {}); return; }
      s.envio = p.previa.envio || null; if (p.desbloqueio) s.desbloqueio = p.desbloqueio; g.OrcObra.repintar(); }
    else g.toast && g.toast("Não consegui ler a situação agora");
  }

  function dadosHtml(o, ctx) {
    const dados = ctx.dados || { lista: [], faltas: [] }, nF = dados.lista.filter(x => x.falta).length;
    /* 01/12/26 (aba reorganizada): recolhível — abre sozinho quando falta algum dado; depois vale o que a pessoa escolheu */
    const ab = DADOS_AB[sT(o.id)] != null ? DADOS_AB[sT(o.id)] : nF > 0;
    return `<details ${ab ? "open" : ""} ontoggle="OrcObra.dadosAberto('${escH(o.id)}',this.open)"><summary><span class="car">${ab ? "▾" : "▸"}</span><b>🏠 Dados da obra usados no orçamento</b>${nF ? `<i class="rd">⚠ ${nF} faltando</i>` : `<span class="mu">${dados.lista.length} dados · tudo preenchido</span>`}</summary>
      <div class="od-aj">Vêm da obra, do formulário de obra e do Revit. O que falta aparece em laranja — corrija na aba Dados ou no formulário de obra.</div>
      <div class="orc-dados pg">${dados.lista.map(x => `<div class="od ${x.falta ? "falta" : ""}"><span>${escH(x.rot)}</span><b>${x.falta ? "falta" : escH(x.val)}</b>${x.orig || x.obs ? `<small>${escH((x.orig || "") + (x.obs ? " · " + x.obs : ""))}</small>` : ""}</div>`).join("")}</div></details>`;
  }
  const DADOS_AB = {};
  function html(o, ctx) {
    const s = ST[sT(o.id)];
    const dados = ctx.dados || { lista: [], faltas: [] };
    let h = "";
    /* 24/11/26 (dono: "muito embolado, separa as informações das páginas"): total, datas e botões só na guia do orçamento.
       25/11: os dados da obra ficam embaixo do 3D (dadosHtml), fora da planilha */
    if (!s || (s.carregando && !s.linhas.length)) {
      return h + `<div class="orc-vazio"><span class="load"></span> ${escH(s && s.msg || "Preparando a planilha do orçamento…")}</div>`;
    }
    if (s.erro) return h + `<div class="orc-vazio">⚠ ${escH(s.erro)}</div>`;
    if (!s.contratos) s.contratos = gerarContratos(s);
    const ro = travaEd(s);      /* 30/11 (v21): sincronizada com o MC e travada — só leitura até a liberação */
    const CFt = conferir(s, o), CF = CFt.filter(x => !x.ok);
    const tot = total(s), nAlto = CF.filter(x => x.nivel === "alto").length, sub = s.sub === "dados" ? "orc" : (s.sub || "orc");
    /* 17/11: guias — o orçamento da obra, a conferência e um contrato por guia */
    h += `<div class="orc-guias">
      <button class="og-g ${sub === "orc" ? "on" : ""}" onclick="OrcObra.guia('orc')"><b>Orçamento da obra${travado(s, "orcamento") ? " 🔒" : ""}</b><span>${moeda(tot)} · ${s.linhas.length} linhas</span></button>
      <button class="og-g ${sub === "conf" ? "on" : ""} ${nAlto ? "rd" : ""}" onclick="OrcObra.guia('conf')"><b>Conferência ${CF.length ? "⚠ " + CF.length : "✓"}</b><span>${nAlto ? nAlto + " possíveis erros" : CF.length ? "pontos para olhar" : "nada estranho"}</span></button>
      ${s.contratos.map((k, ki) => `<button class="og-g ct ${sub === "ct" + ki ? "on" : ""}" onclick="OrcObra.guia('ct${ki}')"><b>Contrato ${escH(k.id)} · ${escH(k.nome.split(" — ")[0])}${travado(s, "ct:" + k.id) ? " 🔒" : ""}</b><span>${moeda(totalContrato(k))}</span></button>`).join("")}
    </div>`;
    /* guias que não são a planilha: só o conteúdo delas + salvar (quando há o que salvar) */
    const salvarMini = () => `<div class="orc-mini"><span>${s.salvoEm ? "Salva em " + escH(new Date(s.salvoEm).toLocaleString("pt-BR")) : "Ainda não salva"}${s.sujo ? ` <i class="sujo">• alterações não salvas</i>` : ""}</span><span class="sp"></span>
      <button class="bt" ${s.salvando || s.podeSalvar === false ? "disabled" : ""} onclick="OrcObra.salvar()">${s.salvando ? "Salvando…" : "💾 Salvar"}</button></div>`;
    if (sub === "conf") return h + (s.sujo && !ro ? salvarMini() : "") + conferenciaHtml(s, CFt);
    if (/^ct\d+$/.test(sub)) { const k = s.contratos[Number(sub.slice(2))]; return h + salvarMini() + (k ? envioBloco(s, "ct:" + k.id) : "") + contratoHtml(s, Number(sub.slice(2))); }
    h += `<div class="orc-cab"><div class="orc-kpis">
      <div class="kp"><b>${moeda(tot)}</b><span>total previsto</span></div>
      <div class="kp st"><span>${s.salvoEm ? "Salva por <b>" + escH(s.salvoPor || "") + "</b> em " + escH(new Date(s.salvoEm).toLocaleString("pt-BR")) + (s.versao ? " · versão " + s.versao : "") : "Ainda não salva"}${s.sujo ? ` <i class="sujo">• alterações não salvas</i>` : ""}</span>
        <span>${CAT_LIDO ? "Catálogo do MC lido em " + escH(new Date(CAT_LIDO).toLocaleString("pt-BR")) : CAT_ERRO ? "⚠ catálogo do MC indisponível (" + escH(CAT_ERRO) + ") — sem custos" : ""}${s.revitEm ? " · Revit publicado em " + escH(new Date(s.revitEm).toLocaleString("pt-BR")) : ""}</span></div>
      ${ro ? "" : `<button class="bt ghost" onclick="OrcObra.atualizarRevit()" title="Puxa de novo os quantitativos do Revit e troca só as linhas que você não editou — quantidade ou código mudados na mão, linhas acrescentadas e apagadas ficam como estão">⟳ Atualizar do Revit</button>
      <button class="bt ghost" onclick="OrcObra.regerar()" title="Monta a planilha de novo pelo modelo, pelos quantitativos do Revit e pelos dados da obra (descarta as edições não salvas)">↻ Gerar de novo</button>`}
      <button class="bt ghost" onclick="OrcObra.baixar()" title="Baixa a planilha em CSV (abre no Excel)">⬇ CSV</button>
      <button class="bt ghost" onclick="OrcObra.baixarMC()" title="Baixa a planilha no modelo de importação do Mais Controle — no MC: Obras › Orçamento › abrir o orçamento da obra › Importar Excel ou PDF">⬇ Importar no MC</button>
      ${ro ? "" : `<button class="bt" ${s.salvando || s.podeSalvar === false ? "disabled" : ""} onclick="OrcObra.salvar()">${s.salvando ? "Salvando…" : "💾 Salvar"}</button>`}
    </div>`;
    h += envioBloco(s, "orcamento") + `</div>`;   /* fecha o .orc-cab (total + botões + envio ao MC) */
    if (s.migrou && s.migrou.length) h += `<div class="orc-mig"><b>🔧 A planilha foi acertada às regras novas do modelo</b> (${s.migrou.length} ${s.migrou.length === 1 ? "mudança" : "mudanças"}) — ${travaEd(s) ? "libere a planilha e salve (💾) para gravar" : "salve (💾) para gravar"}.
      <details><summary>ver o que mudou</summary><ul>${s.migrou.map(x => `<li>${escH(x)}</li>`).join("")}</ul></details><button class="av-ok" onclick="OrcObra.migVisto()">✓ visto</button></div>`;
    h += projetosHtml(s).replace(/^<div class="orc-proj"><\/div>$/, "");
    const marca = {}; CF.forEach(x => { if (x.id) (marca[x.id] = marca[x.id] || []).push(x); });
    h += `<div class="orc-bar">
      <input class="busca" placeholder="Buscar na planilha (nome ou código)…" value="${escH(s.filtro || "")}" oninput="OrcObra.filtrar(this.value)">
      <label class="sw ${s.soAvisos ? "on" : ""}"><input type="checkbox" ${s.soAvisos ? "checked" : ""} onchange="OrcObra.soAvisos(this.checked)" style="display:none">⚠ só o que conferir</label>
      <span class="mults" title="Multiplicador das quantidades do Revit por disciplina (o HID costuma ser modelado com 1 casa)">${Object.keys(s.mult || {}).map(d => `${d} × <input type="number" min="0" step="1" value="${escH(s.mult[d])}" ${ro || (d === "HID" && hidPorCasa(s)) ? "disabled" : ""} ${d === "HID" && hidPorCasa(s) ? `title="Hidro por casa: cada casa já vem com o seu HID"` : ""} onchange="OrcObra.mult('${d}',this.value)">`).join("")}</span>
      ${ro ? "" : `<button class="bt ghost hc-bt ${hidPorCasa(s) ? "on" : ""}" onclick="OrcObra.hidCasas()" title="Obra com hidro diferente em cada casa: escolha, casa a casa, de qual obra vem o projeto hidrossanitário">🏠 Hidro por casa${hidPorCasa(s) ? " ✓" : ""}</button>`}
      <span class="sp"></span>
      ${ro ? `<span class="mu">🔒 só leitura — sincronizada com o MC</span>` : `<button class="bt ghost" onclick="OrcObra.renumerar()" title="Deixa os itens de todas as etapas em sequência (1, 2, 3…) na ordem em que estão">1·2·3 Renumerar tudo</button>
      <button class="bt az" onclick="OrcObra.acrescentar(null)" title="Acrescenta uma linha buscando a composição ou o insumo no catálogo do Mais Controle (bases Própria e Condomínio)">+ Nova linha</button>`}
    </div>`;
    /* 30/11/26: os avisos gerais também têm ✓ (somem até mudar o texto) */
    const alx = (s.alertas || []).concat(s.aviso ? [s.aviso] : []).filter(a => !(s.alertasOk || {})[a]);
    if (alx.length) h += `<div class="orc-av">${alx.map(a => `<div class="oa-l"><span>${escH(a)}</span><button class="av-ok" title="Resolvido — tira este aviso" onclick="OrcObra.alertaOk('${encK(a)}')">✓ resolvido</button></div>`).join("")}</div>`;
    h += `${ro ? `<fieldset class="orc-fs" disabled>` : ""}<div class="orc-tab"><table><colgroup><col style="width:84px"><col style="width:132px"><col><col style="width:150px"><col style="width:54px"><col style="width:104px"><col style="width:104px"><col style="width:116px"><col style="width:170px"><col style="width:44px"></colgroup>
      <thead><tr><th title="Mude o índice para mover a linha de lugar ou de etapa">Índice ✎</th><th>Código</th><th>Descrição · de onde veio</th><th title="Onde o item está (só no portal, só no MC ou nos dois) e as quantidades do Revit, da planilha e do MC, por código">Portal × MC</th><th>Un</th><th class="n">Qtd</th><th class="n">Custo un.</th><th class="n">Total</th><th title="Observação da linha — só para ver aqui no portal (não vai para o Mais Controle)">Obs.</th><th></th></tr></thead>`;
    const GF = gruposFaltando(s), comLinha = new Set(grupos(s).map(g => g.k));
    const etSem = Object.keys(GF).filter(et => !comLinha.has(et)).sort((a, b) => a - b);
    if (etSem.length) h += `<div class="orc-gf-top">⚠ <b>Etapas sem nenhum item:</b> ${etSem.map(et => { const e = MODELO && MODELO.etapas.find(x => x.idx === et); return `<span>${escH(et + " · " + (e ? e.nome.replace(/\*$/, "").replace(/ - falta.*$/i, "") : "etapa"))} <i>(${escH(GF[et].map(g => g.nome).join(", "))})</i></span>`; }).join("")}</div>`;
    grupos(s).forEach(gp => {
      const gf = GF[gp.k] || [];
      const fechado = s.aberto[gp.k] === false, st = gp.linhas.reduce((t, l) => t + (l.q || 0) * (l.custo || 0), 0), na = gp.linhas.filter(l => avisoVivo(l) || l.semCat || !l.cod || marca[l.id]).length;
      const novaEt = gp.k !== "_revit" && !(MODELO && MODELO.etapas.some(x => x.idx === gp.k));
      const ft = (s.faltando || []).filter(x => String(x.etapa || x.idx).split(".")[0] === gp.k && !s.linhas.some(l => l.orig === x.idx)), ftAb = s.ftAberto && s.ftAberto[gp.k];
      h += `<tbody class="g"><tr class="gh"><td colspan="7" onclick="OrcObra.alternar('${gp.k}')"><span class="car">${fechado ? "▸" : "▾"}</span> <b>${escH(gp.k === "_revit" ? "" : gp.k + " · ")}${escH(gp.nome)}</b> <span class="cnt">${gp.linhas.length} ${gp.linhas.length === 1 ? "linha" : "linhas"}${na ? ` · <i>⚠ ${na}</i>` : ""}</span>${ft.length ? `<button class="gh-b ft" title="Itens do modelo REF 127 desta etapa que não vieram do Revit — não estão na planilha. Confira se faltou modelar ou publicar a tabela." onclick="event.stopPropagation();OrcObra.verFaltando('${gp.k}')">${ftAb ? "▾" : "▸"} ${ft.length} não vieram do Revit</button>` : ""}
        ${gp.k !== "_revit" ? `<button class="gh-b" title="Renumerar os itens desta etapa" onclick="event.stopPropagation();OrcObra.renumerar('${gp.k}')">1·2·3</button>` : ""}${novaEt || (s.nomesEtapa || {})[gp.k] ? `<button class="gh-b" title="Dar nome a esta etapa" onclick="event.stopPropagation();OrcObra.nomeEtapa('${gp.k}')">✎ nome</button>` : ""}</td>
        <td class="n"><b>${moeda(st)}</b></td><td></td><td></td></tr></tbody>`;
      if (gf.length) h += `<tbody class="gfb"><tr class="gf"><td colspan="10">⚠ <b>Faltando nesta etapa:</b> ${gf.map(g => `<span title="Aparece em ${g.n} de ${GRUPOS_N} orçamentos de casa do Mais Controle">${escH(g.nome)}</span>`).join("")} <small>— nenhum item com quantidade; costumam estar em quase todos os orçamentos</small></td></tr></tbody>`;
      if (fechado) return;
      if (ft.length && ftAb) h += `<tbody class="ftb">${ft.map(x => `<tr class="ft"><td>${escH(x.idx)}</td><td class="mu">${escH(x.cod)}</td><td colspan="7"><b>${escH(x.nome)}</b> <small>— ${escH(x.motivo || "não veio do Revit")}</small></td><td></td></tr>`).join("")}</tbody>`;
      /* 24/11/26 (dono: "como essas subetapas vão ser criadas?"): a subetapa (3.1, 3.3.4…) aparece como faixa dentro da
         etapa — é ela que o envio ao Mais Controle cria (etapa → subetapa → itens, pelo índice) */
      /* 25/11/26 (dono): cada subetapa abre/fecha (▾/▸) e mostra o subtotal */
      const subNome = idx => { const n = (s.nomesEtapa || {})[idx]; if (n) return n; const e = MODELO && MODELO.etapas.find(x => x.idx === idx); return e ? e.nome : ""; };
      const subFech = s.subFechado || {}, cadeia = l => { const sub = l.etapa && l.etapa !== "_revit" ? String(l.etapa) : gp.k, p = sub.split("."), c = []; for (let i = 2; i <= p.length; i++) c.push(p.slice(0, i).join(".")); return c; };
      const subTot = {}, subN = {}; gp.linhas.forEach(l => cadeia(l).forEach(ix => { subTot[ix] = (subTot[ix] || 0) + (l.q || 0) * (l.custo || 0); subN[ix] = (subN[ix] || 0) + 1; }));
      let antes = [];
      h += `<tbody>` + gp.linhas.map(l => {
        let sh = "";
        const cad = cadeia(l);
        cad.forEach((ix, n) => {
          if (antes[n] === ix) return;
          if (cad.slice(0, n).some(a => subFech[a])) return;            // o pai está fechado: não mostra a faixa de baixo
          const f = !!subFech[ix];
          sh += `<tr class="sh n${n}" onclick="OrcObra.alternarSub('${escH(ix)}')"><td colspan="7"><span class="car">${f ? "▸" : "▾"}</span> ${escH(ix + " · " + (subNome(ix) || "subetapa nova"))} <span class="cnt">${subN[ix]} ${subN[ix] === 1 ? "linha" : "linhas"}</span></td><td class="n">${moeda(subTot[ix])}</td><td></td><td></td></tr>`;
        });
        antes = cad;
        if (cad.some(ix => subFech[ix])) return sh;
        return sh + (() => {
        const av = [avisoVivo(l) ? l.aviso : "", l.semCat ? "código não está no catálogo do MC" : "", l.inativo ? "código INATIVO no MC" : "", !l.cod ? "sem código do MC" : ""].filter(Boolean);
        const cf = (marca[l.id] || []).filter(x => x.txt.indexOf("sem código") < 0 && x.txt.indexOf("catálogo do MC") < 0 && x.txt.indexOf("INATIVO") < 0);
        return `<tr class="${av.length || cf.length ? "av" : ""} ${cf.some(x => x.nivel === "alto") ? "erro" : ""} ${l.editado ? "ed" : ""} ${l.padrao && !l.editado ? "pd" : ""} ${l.grupoFalta && !(Number(l.q) > 0) ? "gz" : ""}" data-id="${l.id}">
          <td><input class="ix" value="${escH(l.idx)}" placeholder="${escH(l.etapa && l.etapa !== "_revit" ? l.etapa + ".?" : "?")}" onchange="OrcObra.indice('${l.id}',this.value)" title="Índice — ex.: 8.12 leva a linha para a etapa 8, item 12"></td>
          <td><button class="cod" onclick="OrcObra.trocar('${l.id}')" title="Trocar a composição/insumo">${l.cod ? escH(l.cod) : "escolher…"}</button></td>
          <td><div class="nm">${l.padrao && !l.editado ? `<span class="pdb" title="Quantidade padrão da base (por casa / por lote / fixa) — não veio do Revit">PADRÃO</span> ` : ""}${escH(l.nome)}</div><div class="tgs">${l.revit || l.extra ? `<span class="tg ok" title="A quantidade desta linha vem do quantitativo do Revit">✓ quantidade do Revit</span>` : ""}${l.mc && l.mc !== "só no portal" && l.mc !== "excluído no MC" ? `<span class="tg mc" title="Mudança que o robô trouxe do Mais Controle">↔ ${escH(l.mc)}</span>` : ""}${l.cod && l.semCat ? `<span class="tg no" title="O código não está no catálogo do Mais Controle — clique no código para trocar">✗ código fora do catálogo do MC</span>` : ""}${l.mcAuto ? `<span class="tg mc" title="Item do catálogo do MC achado pelo nome/medida do Revit — confira">item do MC achado pelo nome — confira</span>` : ""}</div><div class="og">${escH(l.origem || "")}${av.length ? ` <span class="w">⚠ ${escH(av.join(" · "))}</span>${avisoVivo(l) ? ` <button class="av-ok" title="Resolvido — tira o aviso desta linha" onclick="OrcObra.avisoOk('${l.id}')">✓</button>` : ""}` : ""}${cf.length ? ` <span class="w cf">🔎 ${escH(cf.map(x => x.txt.replace(/^[^:]*: /, "")).join(" · "))}</span>` : ""}</div></td>
          <td class="vcc">${vincHtml(s, l, ro)}</td>
          <td class="mu">${escH(l.un)}</td>
          <td class="n"><input type="number" step="any" min="0" value="${escH(l.q)}" onchange="OrcObra.qtd('${l.id}',this.value)"></td>
          <td class="n mu">${l.custo ? moeda(l.custo) : "—"}</td>
          <td class="n"><b>${l.custo ? moeda((l.q || 0) * l.custo) : "—"}</b></td>
          <td class="obs"><span role="button" tabindex="0" class="ob-cel ${obsLista(l).length ? "tem" : ""}" onkeydown="if(event.key==='Enter'||event.key===' '){event.preventDefault();OrcObra.obsAbrir('${l.id}')}" title="${escH(obsLista(l).slice().reverse().map(x => obsQuando(x) + ": " + x.t).join("\n") || "Escrever uma observação nesta linha")}" onclick="OrcObra.obsAbrir('${l.id}')">${obsCelula(l)}</span></td>
          <td class="ac"><button title="Apagar a linha" onclick="OrcObra.apagar('${l.id}')">✕</button></td></tr>`;
        })();
      }).join("") + `<tr class="add"><td></td><td colspan="9"><button onclick="OrcObra.acrescentar('${gp.k}')">+ acrescentar item nesta etapa</button></td></tr></tbody>`;
    });
    h += `<tfoot><tr><td colspan="7"><b>TOTAL PREVISTO</b></td><td class="n"><b>${moeda(tot)}</b></td><td></td><td></td></tr></tfoot></table></div>${ro ? "</fieldset>" : ""}`;
    h += `<div class="ajuda" style="margin:8px 0 0">Modelo: orçamento REF 127 (casa de rua). Quantidades do Revit seguem o que foi publicado no 3D; o resto sai das regras por casa/lote, do formulário de obra e dos dados da obra. Custo: catálogo do Mais Controle. Para criar uma etapa nova, ponha na linha um índice com outro número de etapa (ex.: 19.1).</div>`;
    return h;
  }
  /* 30/11/26 (dono: "manter a estrutura do orçamento nas abas de conferência"). Os pontos para olhar ficam na mesma
     ordem da planilha — etapa → subetapa → linha —, cada um com o grau (possível erro / conferir / detalhe) e o botão
     ✓ Resolvido. O que é da obra toda (sem etapa) fica em "Geral", no começo. */
  function conferenciaHtml(s, CFt) {
    const rot = { alto: "Possível erro", medio: "Conferir", baixo: "Detalhe" };
    const CF = CFt.filter(x => !x.ok), feitos = CFt.filter(x => x.ok);
    const n = nv => CF.filter(x => x.nivel === nv).length;
    let h = `<div class="cf-top"><b>Conferência dos quantitativos</b><span>Na ordem do orçamento (etapa → subetapa → linha). Compara com a área construída, com o formulário de obra e com o próprio Revit — não muda nada, só aponta. Clique para ir à linha; ✓ Resolvido tira o ponto da lista (volta sozinho se o problema mudar).</span>
      <div class="cf-res">${["alto", "medio", "baixo"].map(nv => `<span class="cf-n ${nv}">${rot[nv]} <b>${n(nv)}</b></span>`).join("")}${feitos.length ? `<span class="cf-n ok">✓ Resolvidos <b>${feitos.length}</b></span>` : ""}</div></div>`;
    if (!CF.length) h += `<div class="ok-msg" style="padding:12px 0">✓ Nada pendente nos quantitativos.</div>`;
    const porId = {}; s.linhas.forEach(l => { porId[l.id] = l; });
    const raiz = x => String(x || "").split(".")[0];
    const etDe = x => { if (x.et) return String(x.et); const l = x.id && porId[x.id]; return l ? (l.etapa === "_revit" ? "_revit" : raiz(l.etapa || l.idx)) : "_geral"; };
    const subDe = x => { const l = x.id && porId[x.id]; if (!l || !l.etapa || l.etapa === "_revit") return ""; return String(l.etapa).split(".").length > 1 ? String(l.etapa) : ""; };
    const nomeEt = k => { if (k === "_geral") return "Geral — a obra toda"; if (k === "_revit") return "Do Revit, sem lugar no modelo"; const nm = (s.nomesEtapa || {})[k]; if (nm) return k + " · " + nm; const e = MODELO && MODELO.etapas.find(y => y.idx === k); return k + " · " + (e ? e.nome : "etapa"); };
    const ordemLinha = new Map(s.linhas.map((l, i) => [l.id, i]));
    const num = k => k === "_geral" ? -1 : k === "_revit" ? 9999 : Number(k) || 9998;
    const ord = { alto: 0, medio: 1, baixo: 2 };
    const item = x => `<div class="cf-i ${x.nivel}${x.ok ? " ok" : ""}"><span class="cf-gr">${rot[x.nivel]}</span>
        <button class="cf-tx" ${x.id ? `onclick="OrcObra.irLinha('${x.id}')"` : "disabled"}>${escH(x.txt)}${x.id ? " <i>ir à linha →</i>" : ""}</button>
        ${x.ok ? `<small class="mu">resolvido${x.ok.por ? " por " + escH(x.ok.por) : ""}${x.ok.em ? " em " + escH(new Date(x.ok.em).toLocaleDateString("pt-BR")) : ""}</small><button class="cf-ok" onclick="OrcObra.resolver('${encK(x.k)}',false)">desfazer</button>`
          : `<button class="cf-ok" title="Tira este ponto da lista (fica gravado com a planilha)" onclick="OrcObra.resolver('${encK(x.k)}',true)">✓ Resolvido</button>`}</div>`;
    const montar = L => {
      const G = {};
      L.forEach(x => { const k = etDe(x); (G[k] = G[k] || []).push(x); });
      return Object.keys(G).sort((a, b) => num(a) - num(b)).map(k => {
        const xs = G[k].sort((a, b) => (ordemLinha.has(a.id) ? ordemLinha.get(a.id) : -1) - (ordemLinha.has(b.id) ? ordemLinha.get(b.id) : -1) || ord[a.nivel] - ord[b.nivel]);
        let sh = "", ult = null;
        const corpo = xs.map(x => { const sb = subDe(x); let t = "";
          if (sb && sb !== ult) { const nm = (s.nomesEtapa || {})[sb] || ((MODELO && MODELO.etapas.find(y => y.idx === sb)) || {}).nome || ""; t = `<div class="cf-sub">${escH(sb + (nm ? " · " + nm : ""))}</div>`; }
          ult = sb; return t + item(x); }).join("");
        const nA = xs.filter(x => x.nivel === "alto").length;
        return `<div class="cf-et"><div class="cf-eh"><b>${escH(nomeEt(k))}</b><span class="cnt">${xs.length}${nA ? ` · <i>${nA} possível(is) erro(s)</i>` : ""}</span></div>${sh}${corpo}</div>`;
      }).join("");
    };
    h += montar(CF);
    if (feitos.length) h += `<details class="cf-feitos"${s.verResolvidos ? " open" : ""} ontoggle="OrcObra.verResolvidos(this.open)"><summary>✓ Resolvidos (${feitos.length})</summary>${montar(feitos)}</details>`;
    return h;
  }

  /* 30/11/26 (dono: "o campo de observação igual ao das outras abas do portal — abre um cartão, tem histórico").
     A observação da linha vira uma lista de registros [{q: quando, por: quem, t: texto}], o mais novo primeiro na tela.
     A célula mostra o último registro e "(+n)"; clicar abre o cartão com o histórico e a caixa para o registro novo.
     Observação antiga (texto solto) vira o primeiro registro, sem data. Só no portal — não vai para o Mais Controle. */
  function obsLista(l) { const o = l && l.obs; if (!o) return []; if (Array.isArray(o)) return o; return [{ q: "", por: "", t: String(o) }]; }
  const obsTexto = l => obsLista(l).map(x => x.t).join(" · ");
  const obsQuando = x => (x.q ? dtBr(x.q) : "registro sem data") + (x.por ? " · " + x.por : "");
  function obsCelula(l) {
    const h = obsLista(l); if (!h.length) return `<span class="ob-vz">✎ escrever…</span>`;
    const u = h[h.length - 1], t = u.t.length > 46 ? u.t.slice(0, 46) + "…" : u.t;
    return `${u.q ? `<small>${escH(dtBr(u.q).split(",")[0])}</small> ` : ""}${escH(t)}${h.length > 1 ? ` <em>(+${h.length - 1})</em>` : ""}`;
  }
  function obsHistHtml(l) {
    const h = obsLista(l).slice().reverse();
    return h.length ? h.map(x => `<div class="h-it"><div class="h-q">${escH(obsQuando(x))}</div><div class="h-t">${escH(x.t)}</div></div>`).join("") : `<div class="h-vazio">Nenhum registro ainda.</div>`;
  }
  function obsAbrir(o, id) {
    const s = ST[sT(o.id)], l = s && s.linhas.find(x => x.id === id); if (!l) return;
    const ro = travaEd(s);
    janela(`<h3>📝 Observações da linha</h3>
      <div class="om-l"><span>${escH(l.idx || "sem índice")}${l.cod ? " · " + escH(l.cod) : ""}</span><b>${escH(l.nome)}</b></div>
      <div class="ob-hist txt-hist" id="ob-hist">${obsHistHtml(l)}</div>
      ${ro ? `<p class="om-tr">🔒 A planilha está travada (sincronizada com o Mais Controle): para escrever, peça a liberação.</p>`
        : `<textarea id="ob-nova" rows="3" maxlength="1000" placeholder="Escreva a observação… (fica com a data e o seu nome; não vai para o Mais Controle)" onkeydown="if(event.key==='Enter'&&(event.ctrlKey||event.metaKey))OrcObra.obsSalvar('${l.id}')"></textarea>`}
      <div class="om-b"><span class="mu" style="font-size:11.5px">${ro ? "" : "Fica gravado ao salvar a planilha (💾)."}</span><span class="sp"></span><button class="bt ghost" onclick="OrcObra.fecharJanela()">Fechar</button>${ro ? "" : `<button class="bt" onclick="OrcObra.obsSalvar('${l.id}')">Adicionar</button>`}</div>`);
    setTimeout(() => { const t = document.getElementById("ob-nova"); if (t) t.focus(); }, 30);
  }
  function obsSalvar(o, id) {
    const s = ST[sT(o.id)], l = s && s.linhas.find(x => x.id === id), t = document.getElementById("ob-nova"); if (!l || !t) return;
    const txt = String(t.value || "").trim().slice(0, 1000); if (!txt) { fecharJanela(); return; }
    l.obs = obsLista(l).concat([{ q: new Date().toISOString(), por: quem(), t: txt }]);
    s.sujo = true; fecharJanela(); g.OrcObra.repintar();
    g.toast && g.toast("Observação registrada — salve a planilha (💾) para gravar.");
  }

  /* 30/11/26 — HIDRO POR CASA: uma obra de N casas em que cada casa tem o seu hidrossanitário (de outra obra de mesmo
     layout, ou o desta obra). A escolha vai salva com a planilha (dados.hid_casas) e o ⟳ Atualizar do Revit monta o HID
     somando o de cada casa. */
  async function janelaHidCasas(o) {
    const s = ST[sT(o.id)]; if (!s) return;
    const nC = Math.max(Number(s.nCasas) || Number(o.n_casas) || 1, 1);
    let obras = [];
    try { const L = g.OBRAS_LISTA ? g.OBRAS_LISTA() : ((await g.lerEstatico("obras.json", "orc_vis_obras")) || {}).obras; obras = (L || []).filter(x => sT(x.id) !== s.id); } catch (e) {}
    obras.sort((a, b) => String(a.titulo || "").localeCompare(String(b.titulo || ""), "pt-BR"));
    const hc = s.hidCasas || [];
    const opc = v => `<option value="">— o hidro desta obra (o publicado aqui ou o de mesmo layout)</option>` + obras.map(x => `<option value="${escH(x.id)}"${v && sT(v) === sT(x.id) ? " selected" : ""}>${escH(x.titulo || "(sem endereço)")}</option>`).join("");
    janela(`<h3>🏠 Hidro diferente por casa</h3>
      <p>Para obra em que cada casa tem um projeto hidrossanitário diferente. Escolha de qual obra vem o HID de cada casa — o orçamento passa a somar o HID das ${nC} casas (o multiplicador do HID vira 1). As outras disciplinas não mudam.</p>
      <div class="hc-l">${Array.from({ length: nC }, (_, i) => `<label class="om-l"><span>Casa ${i + 1}</span><select data-hc="${i}">${opc(hc[i])}</select></label>`).join("")}</div>
      <div class="om-b">${hidPorCasa(s) ? `<button class="bt ghost" onclick="OrcObra.hidCasasGravar(true)">Desligar (HID único × ${nC})</button>` : ""}<span class="sp"></span><button class="bt ghost" onclick="OrcObra.fecharJanela()">Cancelar</button><button class="bt" onclick="OrcObra.hidCasasGravar(false)">Aplicar e ler o Revit</button></div>`);
  }
  function hidCasasGravar(o, desligar) {
    const s = ST[sT(o.id)]; if (!s) return;
    const nC = Math.max(Number(s.nCasas) || Number(o.n_casas) || 1, 1);
    const v = desligar ? [] : [...document.querySelectorAll("#orc-mod select[data-hc]")].map(x => x.value || "");
    fecharJanela();
    if (!desligar && !v.some(Boolean)) { g.toast && g.toast("Escolha a obra do HID de pelo menos uma casa (ou cancele)."); return; }
    s.hidCasas = v; s.sujo = true;
    if (desligar) s.mult = Object.assign({}, s.mult, { HID: nC });
    atualizarRevit(o);
  }

  /* busca no catálogo (trocar / acrescentar) */
  /* 30/11/26 (dono: "quando deixar inserir, liberar composição e insumo — não estão aparecendo todas as opções; poderia
     ter a opção de ver só composições ou só insumos, como um filtro — tanto para inserir um novo quanto para trocar um
     que não entendeu ou que linkou com o Revit"). Antes saíam só os 60 primeiros e o código tinha que COMEÇAR com o que
     foi digitado. Agora: filtro Todos / Composições / Insumos, o código pode estar em qualquer parte, "6.3" acha "6,3",
     e a lista mostra tudo (de 150 em 150, com "mostrar mais"). Com o filtro ligado dá para listar sem digitar nada. */
  let BUSCA = null, BUSCA_TIPO = "";
  function abrirBusca(alvo) {
    BUSCA = Object.assign({ tipo: BUSCA_TIPO, lim: 150 }, alvo);
    let d = document.getElementById("orc-busca");
    if (!d) { d = document.createElement("div"); d.id = "orc-busca"; document.body.appendChild(d); }
    d.innerHTML = `<div class="ob-cx" role="dialog" aria-modal="true"><div class="ob-t"><b>${alvo.linha ? "Trocar o item" : "Acrescentar item"}</b><span class="sp"></span><button onclick="OrcObra.fecharBusca()" aria-label="Fechar">✕</button></div>
      ${alvo.linha ? `<div class="ob-de">${escH(alvo.nomeAtual || "")}</div>` : `<label class="ob-et">Etapa do orçamento <select id="ob-et">${(MODELO ? MODELO.etapas.filter(e => e.idx.indexOf(".") < 0) : []).map(e => `<option value="${e.idx}"${e.idx === alvo.etapa ? " selected" : ""}>${escH(e.idx + " · " + e.nome)}</option>`).join("")}</select></label>`}
      <div class="ob-f" role="group" aria-label="Tipo">${[["", "Todos"], ["C", "Composições"], ["I", "Insumos"]].map(([v, r]) => `<button class="ob-ft ${BUSCA.tipo === v ? "on" : ""}" data-t="${v}" onclick="OrcObra.buscaTipo('${v}')">${r}</button>`).join("")}<span class="ob-n" id="ob-n"></span></div>
      <input id="ob-q" class="busca" placeholder="Código (ex.: MAI-SIN-105087 ou 105087) ou parte do nome…" oninput="OrcObra.buscar(this.value)" value="${escH(alvo.q || "")}">
      <div id="ob-r" class="ob-r"></div></div>`;
    d.classList.add("on");
    setTimeout(() => { const i = document.getElementById("ob-q"); if (i) { i.focus(); buscar(i.value); } }, 0);
  }
  function buscar(q) {
    const box = document.getElementById("ob-r"), cont = document.getElementById("ob-n"); if (!box) return;
    if (q != null) { if (BUSCA && BUSCA.ult !== q) BUSCA.lim = 150; if (BUSCA) BUSCA.ult = q; } else q = (BUSCA && BUSCA.ult) || "";
    if (!CAT) { box.innerHTML = `<div class="ajuda">${CAT_ERRO ? "⚠ catálogo indisponível: " + escH(CAT_ERRO) : "carregando o catálogo…"}</div>`; return; }
    const tp = (BUSCA && BUSCA.tipo) || "", t = NN(q).trim();
    if (t.length < 2 && !tp) { box.innerHTML = `<div class="ajuda">Digite ao menos 2 letras — ou escolha Composições / Insumos para ver a lista inteira. Só aparecem as bases Própria e Condomínio.</div>`; if (cont) cont.textContent = ""; return; }
    const pal = t.split(" ").filter(Boolean), palK = pal.map(chave).filter(Boolean), tk = t.replace(/\s+/g, "");
    const res = CAT.filter(x => {
      if (tp && x[0] !== tp) return false;
      if (!t) return true;
      const c = NN(x[1]).replace(/\s+/g, ""); if (c === tk || c.indexOf(tk) >= 0) return true;
      const n = NN(x[2]); if (pal.every(p => n.indexOf(p) >= 0)) return true;
      const nk = chave(x[2]); return palK.length && palK.every(p => nk.indexOf(p) >= 0);
    }).sort((a, b) => (b[7] - a[7]) || (NN(a[1]) === tk ? -1 : NN(b[1]) === tk ? 1 : 0) || String(a[2]).localeCompare(String(b[2]), "pt-BR"));
    const lim = (BUSCA && BUSCA.lim) || 150, ver = res.slice(0, lim);
    if (cont) cont.textContent = res.length ? res.length + " encontrado" + (res.length === 1 ? "" : "s") + " · " + res.filter(x => x[0] === "C").length + " composições · " + res.filter(x => x[0] !== "C").length + " insumos" : "";
    box.innerHTML = ver.length ? ver.map(x => `<button class="ob-i ${x[7] ? "" : "ina"}" onclick="OrcObra.escolher('${escH(String(x[1]).replace(/'/g, ""))}')">
      <span class="c">${escH(x[1])}</span><span class="n">${escH(x[2])}<small><b class="ob-tp ${x[0] === "C" ? "c" : "i"}">${x[0] === "C" ? "Composição" : "Insumo"}</b> · ${escH(x[5])}${x[7] ? "" : " · INATIVO"}</small></span><span class="u">${escH(x[3])}</span><span class="p">${moeda(x[4])}</span></button>`).join("")
      + (res.length > lim ? `<button class="bt ghost ob-mais" onclick="OrcObra.buscaMais()">Mostrar mais (${res.length - lim} restantes)</button>` : "")
      : `<div class="ajuda">Nada encontrado${tp ? " em " + (tp === "C" ? "Composições" : "Insumos") + " — tente Todos" : ""}.</div>`;
  }
  function escolher(cod) {
    const o = g.OBRA_OBJ && g.OBRA_OBJ(); const s = o && ST[sT(o.id)]; const c = catDe(cod);
    if (!s || !c || !BUSCA) return fecharBusca();
    if (BUSCA.linha) {
      const l = s.linhas.find(x => x.id === BUSCA.linha);
      if (l) Object.assign(l, { cod: c[1], cat: c[0], nome: c[2] + (l.nome.indexOf(" — CASA ") > 0 ? l.nome.slice(l.nome.indexOf(" — CASA ")) : ""), un: c[3], custo: Number(c[4]) || 0, editado: true, aviso: "", semCat: false, inativo: !c[7], origem: (l.origem || "") + " · trocado na mão" });
    } else {
      const sel = document.getElementById("ob-et"), k = (sel && sel.value) || BUSCA.etapa || "_revit";
      /* índice novo: o próximo número dentro da etapa (8 → 8.12) */
      const nums = s.linhas.filter(x => x.idx && paiDe(x.idx) === k).map(x => parseFloat(String(x.idx).split(".").pop()) || 0);
      const nova = { id: "m" + Date.now(), etapa: k, idx: k === "_revit" ? "" : k + "." + ((nums.length ? Math.max.apply(null, nums) : 0) + 1), cod: c[1], cat: c[0], nome: c[2], un: c[3], q: 1, custo: Number(c[4]) || 0, origem: "acrescentado na mão", manual: true, editado: true, inativo: !c[7] };
      s.linhas.push(nova); ordenar(s.linhas);
    }
    s.sujo = true; fecharBusca(); g.OrcObra.repintar();
  }
  function fecharBusca() { BUSCA = null; const d = document.getElementById("orc-busca"); if (d) d.classList.remove("on"); }

  /* API para a obras.html */
  function atual() { const o = g.OBRA_OBJ && g.OBRA_OBJ(); return o ? { o: o, s: ST[sT(o.id)] } : {}; }
  /* 17/11: o 3D mostra a planilha da obra mesmo antes de salvar — o rascunho fica neste navegador */
  function guardarRascunho(s) {
    if (!s || !s.linhas || !s.linhas.length) return;
    try { localStorage.setItem("orc_rascunho_" + s.id, JSON.stringify({ em: Date.now(), salvoEm: s.salvoEm || null, sujo: !!s.sujo,
      linhas: s.linhas.map(l => ({ idx: l.idx, etapa: l.etapa, cod: l.cod, nome: l.nome, un: l.un, q: l.q, custo: l.custo, refs: l.refs })), nomesEtapa: s.nomesEtapa || {} })); } catch (e) {}
  }
  function recalcSomas(L) { L.forEach(x => { if (x.somaIds && !x.editado) x.q = Math.round(L.filter(y => x.somaIds.indexOf(y.id) >= 0).reduce((t, y) => t + (Number(y.q) || 0), 0) * 100) / 100; }); }
  /* Visualizador 3D: a planilha da obra para virar tabela — rascunho deste navegador, a salva, ou gerada agora */
  async function paraVisualizador(obraId, j, previa) {
    const id = sT(obraId);
    let r = null; try { r = JSON.parse(localStorage.getItem("orc_rascunho_" + id) || "null"); } catch (e) {}
    const salvoEm = previa && previa.salvo_em ? Date.parse(previa.salvo_em) : 0;
    if (r && r.linhas && r.linhas.length && (!salvoEm || r.em > salvoEm) && (r.sujo || !salvoEm)) return { linhas: r.linhas, nomes: r.nomesEtapa, rotulo: "rascunho deste navegador, não salvo" };
    if (previa && previa.dados && Array.isArray(previa.dados.linhas)) return { linhas: previa.dados.linhas, nomes: previa.dados.nomes_etapa, rotulo: "salvo em " + new Date(previa.salvo_em).toLocaleDateString("pt-BR") };
    try {
      await carregarModelo(); await carregarCatalogo();
      const d = await g.lerEstatico("obras.json", "orc_vis_obras");
      const o = (d && d.obras || []).find(x => sT(x.id) === id);
      if (!o) return null;
      const gx = gerar(o, { form: {} }, { linhas: lerTabelas(j), areas: lerAreas(j) });
      const tmp = { linhas: gx.linhas }; precificar(tmp);
      return { linhas: tmp.linhas, rotulo: "gerado agora pelo modelo — abra a obra para conferir e salvar" };
    } catch (e) { return null; }
  }
  g.OrcObra = {
    html: html, dados: dadosHtml, abrir: abrir, gerar: gerar, _st: ST, _completar: completarDoRevit, _carregarModelo: carregarModelo, linhasRevit: j => lerTabelas(j), refKey: x => x.disc + "|" + x.tabela + "|" + x.k + "|" + (x.arrimo ? 1 : 0),
    infoProjetos: infoProjetos,
    repintar: () => { if (typeof g.repintarOrcamento === "function") g.repintarOrcamento(); if (typeof g.pintarChips3d === "function") g.pintarChips3d(); const a = atual(); if (a.s && !a.s.carregando) guardarRascunho(a.s); },
    paraVisualizador: paraVisualizador, etapasModelo: () => MODELO ? MODELO.etapas : null,
    guia: v => { const a = atual(); if (!a.s) return; a.s.sub = v; g.OrcObra.repintar(); },
    indice: (id, v) => { const a = atual(); if (!a.s) return; const l = a.s.linhas.find(x => x.id === id); if (!l) return;
      v = String(v || "").trim().replace(/,/g, ".").replace(/\.+$/, "");
      if (!/^\d+(\.\d+)+$/.test(v)) { g.toast && g.toast("Índice inválido — use etapa.item, ex.: 8.12"); g.OrcObra.repintar(); return; }
      if (a.s.linhas.some(x => x !== l && x.idx === v)) {     /* índice já usado: a nova entra ali e as de baixo descem uma posição */
        const pai = paiDe(v), n = parseFloat(v.split(".").pop());
        a.s.linhas.filter(x => x !== l && x.idx && paiDe(x.idx) === pai && parseFloat(x.idx.split(".").pop()) >= n)
          .forEach(x => { x.idx = pai + "." + (parseFloat(x.idx.split(".").pop()) + 1); });
      }
      l.idx = v; l.etapa = paiDe(v); l.editado = true; a.s.sujo = true; ordenar(a.s.linhas); g.OrcObra.repintar(); },
    renumerar: k => { const a = atual(); if (!a.s) return; ordenar(a.s.linhas); renumerar(a.s.linhas, k == null, k == null ? null : k); a.s.sujo = true; g.OrcObra.repintar(); },
    nomeEtapa: k => { const a = atual(); if (!a.s) return; const atualN = (a.s.nomesEtapa || {})[k] || ""; const n = prompt("Nome da etapa " + k + ":", atualN); if (n == null) return;
      a.s.nomesEtapa = a.s.nomesEtapa || {}; if (n.trim()) a.s.nomesEtapa[k] = n.trim(); else delete a.s.nomesEtapa[k]; a.s.sujo = true; g.OrcObra.repintar(); },
    irLinha: id => { const a = atual(); if (!a.s) return; const l = a.s.linhas.find(x => x.id === id); a.s.sub = "orc"; a.s.filtro = ""; a.s.soAvisos = false;
      if (l) a.s.aberto[String(l.etapa || l.idx).split(".")[0]] = true; g.OrcObra.repintar();
      setTimeout(() => { const tr = document.querySelector('.orc-tab tr[data-id="' + id + '"]'); if (tr) { tr.scrollIntoView({ behavior: "smooth", block: "center" }); tr.classList.add("pisca"); setTimeout(() => tr.classList.remove("pisca"), 2200); } }, 50); },
    resumo: o => { const s = ST[sT(o.id)]; return s && s.linhas.length ? { total: total(s), linhas: s.linhas.length, avisos: avisos(s).length, salvo: !!s.salvoEm, sujo: !!s.sujo } : null; },
    totalContrato: totalContrato,
    salvar: () => { const a = atual(); return a.o ? salvar(a.o) : null; },
    ligarMC: () => { const a = atual(); if (a.o) pedirLigar(a.o); },
    ligarConfirmado: () => { const a = atual(); if (a.o) ligarConfirmado(a.o); },
    enviarMC: item => { const a = atual(); if (a.o) confirmarEnvio(a.o, item || "orcamento"); },
    enviarConfirmado: item => { const a = atual(); if (a.o) enviarConfirmado(a.o, item || "orcamento"); },
    desbloquear: item => { const a = atual(); if (a.o) pedirDesbloqueio(a.o, item || "orcamento"); },
    desbloquearConfirmado: item => { const a = atual(); if (a.o) desbloquearConfirmado(a.o, item || "orcamento"); },
    envioAtualizar: () => { const a = atual(); if (a.o) envioAtualizar(a.o); },
    syncLerAgora: () => { const a = atual(); if (a.o) syncLerAgora(a.o); },
    pendResolver: (item, i) => { const a = atual(); if (a.o) pendResolver(a.o, item, i); },
    fecharJanela: fecharJanela,
    baixar: () => { const a = atual(); if (a.o) baixar(a.o); },
    baixarMC: () => { const a = atual(); if (a.o) baixarMC(a.o); },
    linhasMC: o => { const s = ST[sT(o.id)]; return s ? linhasImportacaoMC(s) : null; },
    alternarSub: ix => { const a = atual(); if (!a.s) return; a.s.subFechado = a.s.subFechado || {}; a.s.subFechado[ix] = !a.s.subFechado[ix]; g.OrcObra.repintar(); },
    verFaltando: k => { const a = atual(); if (!a.s) return; a.s.ftAberto = a.s.ftAberto || {}; a.s.ftAberto[k] = !a.s.ftAberto[k]; g.OrcObra.repintar(); },
    atualizarRevit: () => { const a = atual(); if (a.o) atualizarRevit(a.o); },
    regerar: () => { const a = atual(); if (!a.o) return; if (a.s && (a.s.sujo || a.s.salvoEm) && !confirm("Gerar a planilha de novo pelo modelo e pelo Revit? As edições feitas aqui somem (a versão salva só muda se você salvar depois).\n\nPara manter suas edições e só trazer os números novos do Revit, use ⟳ Atualizar do Revit.")) return; abrir(a.o, g.ctxOrcamento ? g.ctxOrcamento(a.o) : {}, { regerar: true }); },
    filtrar: v => { const a = atual(); if (!a.s) return; a.s.filtro = v; g.OrcObra.repintar(); setTimeout(() => { const i = document.querySelector(".orc-bar .busca"); if (i) { i.focus(); i.setSelectionRange(v.length, v.length); } }, 0); },
    soAvisos: v => { const a = atual(); if (!a.s) return; a.s.soAvisos = !!v; g.OrcObra.repintar(); },
    alternar: k => { const a = atual(); if (!a.s) return; a.s.aberto[k] = a.s.aberto[k] === false; g.OrcObra.repintar(); },
    usarRevit: id => { const a = atual(); if (!a.s) return; const l = a.s.linhas.find(x => x.id === id); const n = l && l.cod && genPara(a.s, l); if (!n) return;
      const q = Math.max(0, Number(n.q) || 0), antes = l.mc;
      Object.assign(l, { q: q, editado: true, origem: "Quantidade do Revit posta à mão (" + numBr(q) + " " + (l.un || "") + ")" + (antes === "excluído no MC" ? " — estava excluída no MC" : "") });
      if (antes === "excluído no MC") delete l.mc;
      recalcSomas(a.s.linhas); a.s.sujo = true; g.OrcObra.repintar();
      g.toast && g.toast("Quantidade do Revit na linha (" + numBr(q) + "). Salve (💾) — o robô leva ao MC."); },
    qtd: (id, v) => { const a = atual(); if (!a.s) return; const l = a.s.linhas.find(x => x.id === id); if (!l) return; l.q = Math.max(0, Number(String(v).replace(",", ".")) || 0); l.editado = true; a.s.sujo = true;
      /* 30/11/26: o aviso "zerado: preencha a quantidade" some quando a quantidade é preenchida */
      if (l.q > 0 && l.aviso && /zerado:/.test(l.aviso)) l.aviso = l.aviso.replace(/zerado: preencha a quantidade ou exclua( · )?/, "").trim();
      recalcSomas(a.s.linhas);
      g.OrcObra.repintar(); },
    mult: (d, v) => { const a = atual(); if (!a.s) return; const m = Math.max(0, Number(v) || 0); a.s.mult[d] = m; a.s.sujo = true;
      a.s.linhas.forEach(l => { if (l.revit && l.revit.disc === d && !l.editado) { l.q = arred(l.revit.base * m * (l.revit.fator || 1), l.revit.arred); l.origem = "Revit " + d + ": " + numBr(l.revit.base) + (m !== 1 ? " × " + m : "") + ((l.revit.fator || 1) !== 1 ? " × " + l.revit.fator : ""); } });
      g.OrcObra.repintar(); },
    apagar: id => { const a = atual(); if (!a.s) return; const ap = a.s.linhas.find(x => x.id === id), kap = chaveLinha(ap); if (kap) a.s.apagados = (a.s.apagados || []).concat([kap]); a.s.linhas = a.s.linhas.filter(x => x.id !== id); recalcSomas(a.s.linhas); a.s.sujo = true; g.OrcObra.repintar(); },
    trocar: id => { const a = atual(); if (!a.s) return; const l = a.s.linhas.find(x => x.id === id); abrirBusca({ linha: id, nomeAtual: l ? "Agora: " + (l.cod ? l.cod + " · " : "") + l.nome : "", q: l ? (l.cod ? "" : l.nome.replace(/\s+-\s+\d.*$/, "").split(" ").slice(0, 3).join(" ")) : "" }); },
    buscaTipo: t => { if (!BUSCA) return; BUSCA.tipo = BUSCA_TIPO = t || ""; BUSCA.lim = 150; document.querySelectorAll("#orc-busca .ob-ft").forEach(b => b.classList.toggle("on", b.dataset.t === BUSCA.tipo)); const i = document.getElementById("ob-q"); buscar(i ? i.value : ""); },
    buscaMais: () => { if (!BUSCA) return; BUSCA.lim += 150; buscar(null); },
    acrescentar: k => abrirBusca({ etapa: k }),
    buscar: buscar, escolher: escolher, fecharBusca: fecharBusca, chave: chave,
    /* 30/11/26 — OBS por linha (só no portal), ✓ resolvido na conferência, nos avisos da linha e nos avisos gerais */
    obsAbrir: id => { const a = atual(); if (a.o) obsAbrir(a.o, id); },
    obsSalvar: id => { const a = atual(); if (a.o) obsSalvar(a.o, id); },
    avisoOk: id => { const a = atual(); if (!a.s) return; const l = a.s.linhas.find(x => x.id === id); if (!l || !l.aviso) return; l.avisoOk = l.aviso; a.s.sujo = true; g.OrcObra.repintar(); },
    alertaOk: k => { const a = atual(); if (!a.s) return; a.s.alertasOk = Object.assign({}, a.s.alertasOk, { [decodeURIComponent(k)]: { por: quem(), em: new Date().toISOString() } }); guardarOk(a.s); if (!travaEd(a.s)) a.s.sujo = true; g.OrcObra.repintar(); },
    resolver: (k, on) => { const a = atual(); if (!a.s) return; k = decodeURIComponent(k); const R = Object.assign({}, a.s.resolvidos);
      if (on) R[k] = { por: quem(), em: new Date().toISOString() }; else delete R[k]; a.s.resolvidos = R; guardarOk(a.s); if (!travaEd(a.s)) a.s.sujo = true; g.OrcObra.repintar(); },
    verResolvidos: v => { const a = atual(); if (a.s) a.s.verResolvidos = !!v; },
    dadosAberto: (id, v) => { DADOS_AB[sT(id)] = !!v; const c = document.querySelector("#orc-dados-box summary .car"); if (c) c.textContent = v ? "▾" : "▸"; },
    migVisto: () => { const a = atual(); if (a.s) { a.s.migrou = null; g.OrcObra.repintar(); } },
    verMudancas: () => { const a = atual(); if (!a.s) return; a.s.verMud = !a.s.verMud; g.OrcObra.repintar(); },
    mudancasVistas: () => { const a = atual(); if (!a.s || !a.s.mudancas) return; a.s.revitVisto = a.s.mudancas.sig; a.s.verMud = false; guardarOk(a.s); if (!travaEd(a.s)) a.s.sujo = true; g.OrcObra.repintar(); },
    verificarRevit: () => { const a = atual(); if (a.o) verificarRevit(a.o); },
    hidCasas: () => { const a = atual(); if (a.o) janelaHidCasas(a.o); },
    hidCasasGravar: desligar => { const a = atual(); if (a.o) hidCasasGravar(a.o, desligar); },
    ctEditar: (ki, i, campo, v) => { const a = atual(); if (!a.s || !a.s.contratos) return; const l = a.s.contratos[ki].linhas[i]; if (!l) return; l[campo] = Math.max(0, Number(String(v).replace(",", ".")) || 0); a.s.sujo = true; g.OrcObra.repintar(); },
    refazerContratos: id => { const a = atual(); if (!a.s) return; const novos = gerarContratos(a.s);
      a.s.contratos = id ? (a.s.contratos || novos).map(k => k.id === id ? (novos.find(n => n.id === id) || k) : k) : novos; a.s.sujo = true; g.OrcObra.repintar(); }
  };
})(window);
