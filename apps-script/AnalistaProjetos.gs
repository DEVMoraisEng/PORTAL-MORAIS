/*************************************************************************
 * AnalistaProjetos.gs · PORTAL-MORAIS — 17/11/2026 (a3: 10/12/2026)
 * -----------------------------------------------------------------------
 * Aba ANALISTA DE PROJETOS (analista-projetos.html, grupo AUTOMAÇÕES): o
 * projetista solta o PDF do projeto e a IA confere a prancha contra as
 * exigências que as prefeituras de GOIÂNIA e SENADOR CANEDO já devolveram
 * em correção. O corte da prancha em imagens e as contas ficam na página;
 * este arquivo guarda as CHAVES, faz a chamada à IA, entrega as regras do
 * Supabase e grava cada laudo — as chaves nunca vão para o navegador (o
 * repositório é público).
 *
 * a3 (10/12/2026) — Agente de Projetos, fase 1:
 *   - IA: Claude (Anthropic). Teste A/B Opus 5.5 x Sonnet 5.5, sorteado por
 *     ANÁLISE (todas as chamadas de uma análise usam o mesmo modelo). A OpenAI
 *     continua como reserva: ANALISTA_FORNECEDOR=openai volta para ela.
 *   - Regras: tabela agente_regra do Supabase (ação analistaRegras).
 *   - Registro: cada laudo vira uma linha em agente_tarefa, com modelo,
 *     esforço, custo em US$, tempo e o laudo — é com isso que se mede acerto
 *     quando o parecer da prefeitura chegar.
 *
 * AÇÕES (roteadas pelo Melhorias.gs — ver a linha do gancho abaixo):
 *   analistaLer      lê um lote de recortes da prancha (até 6 imagens JPEG
 *                    em base64 + instrução) e devolve o JSON da leitura
 *   analistaLaudo    cruza as leituras (só texto), devolve o JSON do laudo e
 *                    grava a análise em agente_tarefa
 *   analistaRegras   regras ativas da tabela agente_regra (GYN, SC, EXE)
 *   analistaVersao   diagnóstico: versão, fornecedor e se a chave está configurada
 * Acesso: qualquer login do portal (desde a2, 19/11/26).
 *
 * COMO INSTALAR (projeto PORTAL-LEITURA):
 *   1) Arquivo "AnalistaProjetos" (script) com este conteúdo.
 *   2) No Melhorias.gs, DENTRO de melhoriasRotear_, junto dos outros ganchos (já existe):
 *        if (typeof anaRotear_ === "function") { var rAna = anaRotear_(action, sess, p); if (rAna) return rAna; }
 *   3) Propriedades do Script:
 *        ANTHROPIC_API_KEY      chave "Analista de projetos" do Claude Console (liga o Claude)
 *        OPENAI_API_KEY         a de sempre; só é usada com ANALISTA_FORNECEDOR=openai
 *                               ou enquanto a ANTHROPIC_API_KEY não existir
 *        ANALISTA_FORNECEDOR    opcional: claude | openai (vazio = claude se houver a chave)
 *        ANALISTA_MODELO_CLAUDE opcional: fixa um modelo e DESLIGA o sorteio A/B
 *        ANALISTA_ESFORCO_LER   opcional: low|medium|high (padrão medium)
 *        ANALISTA_ESFORCO_LAUDO opcional: low|medium|high (padrão high)
 *        ANALISTA_MODELO        opcional; modelo da OpenAI (vazio = ANA_MODELO_OPENAI)
 *        ANALISTA_LIMITE        opcional; chamadas por login a cada 6 h (padrão 400)
 *        SUPABASE_URL / SUPABASE_SERVICE_KEY  as mesmas das Correções (já existem)
 *   4) Salvar + Implantar > Gerenciar implantações > lápis > Nova versão.
 *   Teste: no rodapé do painel da página aparece "Apps Script a3 · Claude".
 *************************************************************************/

var ANA_VERSAO = "a3";
var ANA_ACESSO = "ANALISTA DE PROJETOS";
var ANA_MAX_IMAGENS = 6;
var ANA_MAX_PROMPT = 320000;                     // caracteres
var ANA_MAX_IMG_B64 = 2800000;                   // ~2 MB por imagem

/* Claude */
var ANA_CLAUDE_URL = "https://api.anthropic.com/v1/messages";
var ANA_CLAUDE_API = "2026-10-21";
var ANA_CLAUDE_BETA = "server-side-fallback-2026-07-01";   // recusa do filtro: a API refaz no modelo de reserva
var ANA_AB = ["claude-opus-5-5", "claude-sonnet-5-5"];    // sorteio 50/50 por análise
/* US$ por milhão de tokens: [entrada, saída]. Cache: escrita 1,25x e leitura 0,05x da entrada. */
var ANA_PRECO = { "claude-opus-5-5": [4, 20], "claude-sonnet-5-5": [2, 10] };
var ANA_SISTEMA = "Responda SOMENTE com um objeto JSON válido, no formato pedido na mensagem, sem texto antes ou depois e sem cerca de código.";

/* OpenAI (reserva) */
var ANA_MODELO_OPENAI = "gpt-6-luna";
var ANA_OPENAI_URL = "https://api.openai.com/v1/responses";

function anaRotear_(action, sess, p) {
  if (action === "analistaVersao") {
    var f = anaFornecedor_();
    return { ok: true, versao: ANA_VERSAO, fornecedor: f, chave: !!anaChave_(f) };
  }
  if (action === "analistaRegras") {
    if (!sess || !sess.u) return { ok: false, erro: "SEM_PERMISSAO" };
    return anaRegras_();
  }
  if (action !== "analistaLer" && action !== "analistaLaudo") return null;
  if (!sess || !sess.u) return { ok: false, erro: "SEM_PERMISSAO" };
  var fornecedor = anaFornecedor_(), chave = anaChave_(fornecedor);
  if (!chave) return { ok: false, erro: fornecedor === "claude" ? "SEM_CHAVE_IA" : "SEM_CHAVE_OPENAI" };
  if (!anaDentroDoLimite_(sess.u)) return { ok: false, erro: "LIMITE_ATINGIDO" };

  var prompt = String((p && p.prompt) || "");
  if (!prompt || prompt.length > ANA_MAX_PROMPT) return { ok: false, erro: "PEDIDO_INVALIDO: prompt" };
  var imagens = (action === "analistaLer" && p && p.imagens) || [];
  if (Object.prototype.toString.call(imagens) !== "[object Array]" || imagens.length > ANA_MAX_IMAGENS) {
    return { ok: false, erro: "PEDIDO_INVALIDO: imagens" };
  }
  for (var i = 0; i < imagens.length; i++) {
    var b = String(imagens[i] || "");
    /* só JPEG em base64 puro (começa com /9j/): nada de URL nem de outro tipo de arquivo */
    if (b.length > ANA_MAX_IMG_B64 || b.indexOf("/9j/") !== 0 || !/^[A-Za-z0-9+\/=]+$/.test(b)) {
      return { ok: false, erro: "PEDIDO_INVALIDO: imagem " + (i + 1) };
    }
  }
  /* id da análise (crypto.randomUUID da página): junta as chamadas, sorteia o modelo e vira o id em agente_tarefa */
  var tarefa = String((p && p.tarefa) || "").toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(tarefa)) tarefa = "";

  var laudo = action === "analistaLaudo";
  var r = fornecedor === "claude"
    ? anaClaude_(chave, tarefa, laudo, prompt, imagens)
    : anaOpenAI_(chave, laudo, prompt, imagens);
  if (tarefa) anaAcumular_(tarefa, r);
  if (laudo && tarefa) anaGravarTarefa_(tarefa, sess, p, r);
  if (r.ok) return { ok: true, json: r.json, uso: r.uso, modelo: r.modelo };
  return { ok: false, erro: r.erro };
}

function anaFornecedor_() {
  var f = String(prop_("ANALISTA_FORNECEDOR") || "").toLowerCase();
  if (f === "openai" || f === "claude") return f;
  return prop_("ANTHROPIC_API_KEY") ? "claude" : "openai";
}
function anaChave_(f) { return prop_(f === "claude" ? "ANTHROPIC_API_KEY" : "OPENAI_API_KEY"); }

/* Mesmo modelo para todas as chamadas da análise: o sorteio sai do próprio id. */
function anaModeloClaude_(tarefa) {
  var fixo = prop_("ANALISTA_MODELO_CLAUDE");
  if (fixo) return fixo;
  if (!tarefa) return ANA_AB[Math.floor(Math.random() * 2)];
  var h = 0;
  for (var i = 0; i < tarefa.length; i++) h = (h * 31 + tarefa.charCodeAt(i)) % 1000003;
  return ANA_AB[h % 2];
}
function anaEsforco_(laudo) {
  var v = String(prop_(laudo ? "ANALISTA_ESFORCO_LAUDO" : "ANALISTA_ESFORCO_LER") || "").toLowerCase();
  return /^(low|medium|high)$/.test(v) ? v : (laudo ? "high" : "medium");
}

/* ============================ CLAUDE ============================ */
function anaClaude_(chave, tarefa, laudo, prompt, imagens) {
  var modelo = anaModeloClaude_(tarefa), esforco = anaEsforco_(laudo);
  var blocos = [];
  for (var i = 0; i < imagens.length; i++) {
    blocos.push({ type: "image", source: { type: "base64", media_type: "image/jpeg", data: String(imagens[i]) } });
  }
  blocos.push({ type: "text", text: prompt });
  /* Opus 5.5 e Sonnet 5.5: pensamento sempre ligado; a profundidade vem do effort, sempre escrito.
     Sem streaming (o Apps Script não tem): max_tokens contido para caber nos 6 min do Apps Script. */
  var corpo = {
    model: modelo,
    max_tokens: laudo ? 32000 : 12000,
    system: ANA_SISTEMA,
    output_config: { effort: esforco },
    fallbacks: "default",
    messages: [{ role: "user", content: blocos }]
  };
  var resp;
  try {
    resp = UrlFetchApp.fetch(ANA_CLAUDE_URL, {
      method: "post", muteHttpExceptions: true, contentType: "application/json",
      headers: { "x-api-key": chave, "anthropic-version": ANA_CLAUDE_API, "anthropic-beta": ANA_CLAUDE_BETA },
      payload: JSON.stringify(corpo)
    });
  } catch (e) {
    console.log("analista: falha de rede no Claude — " + e);
    return { ok: false, erro: "IA_OCUPADA", modelo: modelo, esforco: esforco, fornecedor: "claude" };
  }
  var r = anaInterpretarClaude_(resp.getResponseCode(), resp.getContentText(), modelo);
  r.esforco = esforco; r.fornecedor = "claude";
  return r;
}

function anaInterpretarClaude_(status, texto, modelo) {
  var j;
  try { j = JSON.parse(texto); } catch (e) { j = null; }
  if (status >= 400) {
    var er = (j && j.error) || {}, tipo = String(er.type || ""), msg = String(er.message || "");
    console.log("analista: Claude HTTP " + status + " " + tipo + " — " + msg.slice(0, 300));
    var base = { ok: false, modelo: modelo };
    if (status === 401 || status === 403 || tipo === "authentication_error") base.erro = "CHAVE_IA_INVALIDA";
    else if (status === 402 || tipo === "billing_error" || /credit balance/i.test(msg)) base.erro = "IA_SEM_CREDITO";
    else if (status === 404 || tipo === "not_found_error") base.erro = "MODELO_INVALIDO";
    else if (status === 413 || tipo === "request_too_large") base.erro = "RESPOSTA_CORTADA";
    else if (status === 429 || status >= 500) base.erro = "IA_OCUPADA";
    else base.erro = "API_" + (tipo || ("HTTP_" + status)).toUpperCase();
    return base;
  }
  if (!j) return { ok: false, erro: "RESPOSTA_ILEGIVEL", modelo: modelo };
  var servido = String(j.model || modelo);            // com recusa + reserva, pode ser outro modelo
  var uso = anaUsoClaude_(j.usage || {}, servido);
  if (j.stop_reason === "refusal") return { ok: false, erro: "LEITURA_RECUSADA", modelo: servido, uso: uso };
  if (j.stop_reason === "max_tokens") return { ok: false, erro: "RESPOSTA_CORTADA", modelo: servido, uso: uso };
  var txt = "", c = j.content || [];
  for (var a = 0; a < c.length; a++) if (c[a].type === "text") txt += c[a].text;
  var valor = anaJson_(txt);
  if (valor === undefined) return { ok: false, erro: "RESPOSTA_ILEGIVEL", modelo: servido, uso: uso };
  return { ok: true, json: valor, modelo: servido, uso: uso };
}

function anaUsoClaude_(u, modelo) {
  var ent = u.input_tokens || 0, sai = u.output_tokens || 0;
  var cw = u.cache_creation_input_tokens || 0, cr = u.cache_read_input_tokens || 0;
  var pr = ANA_PRECO[modelo] || ANA_PRECO[ANA_AB[0]];          // modelo fora da tabela: conta como o mais caro
  var custo = (ent * pr[0] + cw * pr[0] * 1.25 + cr * pr[0] * 0.05 + sai * pr[1]) / 1e6;
  return { entrada: ent + cw + cr, saida: sai, custo: custo };
}

/* ============================ OPENAI (reserva) ============================ */
function anaOpenAI_(chave, laudo, prompt, imagens) {
  var modelo = prop_("ANALISTA_MODELO") || ANA_MODELO_OPENAI;
  var blocos = [];
  for (var i = 0; i < imagens.length; i++) {
    blocos.push({ type: "input_image", image_url: "data:image/jpeg;base64," + imagens[i], detail: "high" });
  }
  blocos.push({ type: "input_text", text: prompt });
  var corpo = {
    model: modelo,
    max_output_tokens: laudo ? 32000 : 12000,
    input: [{ role: "user", content: blocos }],
    text: { format: { type: "json_object" } }
  };
  var resp;
  try {
    resp = UrlFetchApp.fetch(ANA_OPENAI_URL, {
      method: "post", muteHttpExceptions: true, contentType: "application/json",
      headers: { Authorization: "Bearer " + chave }, payload: JSON.stringify(corpo)
    });
  } catch (e) {
    console.log("analista: falha de rede na OpenAI — " + e);
    return { ok: false, erro: "OPENAI_OCUPADA", modelo: modelo, fornecedor: "openai" };
  }
  var r = anaInterpretar_(resp.getResponseCode(), resp.getContentText());
  r.modelo = modelo; r.fornecedor = "openai"; r.esforco = null;
  return r;
}

/* Resposta da Responses API -> { ok, json } ou { ok:false, erro } com os
   mesmos códigos que a Conferência OC × NF mostra na tela. */
function anaInterpretar_(status, texto) {
  var j;
  try { j = JSON.parse(texto); } catch (e) { j = null; }
  if (status >= 400) {
    var er = (j && j.error) || {}, cod = String(er.code || er.type || "").toLowerCase();
    console.log("analista: OpenAI HTTP " + status + " " + cod + " — " + String(er.message || "").slice(0, 300));
    if (status === 401 || cod === "invalid_api_key") return { ok: false, erro: "CHAVE_OPENAI_INVALIDA" };
    if (cod === "insufficient_quota") return { ok: false, erro: "OPENAI_SEM_CREDITO" };
    if (cod === "model_not_found") return { ok: false, erro: "MODELO_INVALIDO" };
    if (status === 429 || status >= 500) return { ok: false, erro: "OPENAI_OCUPADA" };
    if (cod === "context_length_exceeded" || status === 413) return { ok: false, erro: "RESPOSTA_CORTADA" };
    return { ok: false, erro: "API_" + (cod || ("HTTP_" + status)).toUpperCase() };
  }
  if (!j) return { ok: false, erro: "RESPOSTA_ILEGIVEL" };
  if (j.status === "incomplete") return { ok: false, erro: "RESPOSTA_CORTADA" };
  var saida = j.output || [], txt = "", a, b;
  for (a = 0; a < saida.length; a++) {
    var c = saida[a].content || [];
    for (b = 0; b < c.length; b++) {
      if (c[b].type === "refusal") return { ok: false, erro: "LEITURA_RECUSADA" };
      if (c[b].type === "output_text") txt += c[b].text;
    }
  }
  var valor = anaJson_(txt);
  if (valor === undefined) return { ok: false, erro: "RESPOSTA_ILEGIVEL" };
  var u = j.usage || {};
  return { ok: true, json: valor, uso: { entrada: u.input_tokens || 0, saida: u.output_tokens || 0, custo: null } };
}

/* JSON da resposta; tolera uma cerca ```json ... ``` ou frase antes/depois do objeto. undefined = ilegível. */
function anaJson_(txt) {
  try { return JSON.parse(txt); } catch (e) { /* segue */ }
  var ini = txt.indexOf("{"), fim = txt.lastIndexOf("}");
  if (ini < 0 || fim <= ini) return undefined;
  try { return JSON.parse(txt.slice(ini, fim + 1)); } catch (e2) { return undefined; }
}

/* ============================ REGISTRO (agente_tarefa) ============================
   As leituras de uma análise somam tokens e custo no cache (6 h); o laudo grava
   uma linha só, com o total. Falha ao gravar nunca derruba o laudo. */
function anaAcumular_(tarefa, r) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(5000); } catch (e) { return; }
  try {
    var cache = CacheService.getScriptCache(), k = "ana_t_" + tarefa;
    var t = JSON.parse(cache.get(k) || "null") || { ini: Date.now(), n: 0, falhas: 0, ent: 0, sai: 0, custo: 0, semCusto: false };
    var u = r.uso || {};
    t.n++; if (!r.ok) t.falhas++;
    t.ent += u.entrada || 0; t.sai += u.saida || 0;
    if (typeof u.custo === "number") t.custo += u.custo; else t.semCusto = true;
    if (r.modelo) t.modelo = r.modelo;
    if (r.esforco) t.esforco = r.esforco;
    t.fornecedor = r.fornecedor;
    cache.put(k, JSON.stringify(t), 21600);
  } finally { lock.releaseLock(); }
}

function anaGravarTarefa_(tarefa, sess, p, r) {
  try {
    var cfg = anaSupaCfg_();
    if (!cfg) { console.log("analista: sem SUPABASE_URL/SUPABASE_SERVICE_KEY — laudo não registrado"); return; }
    var cache = CacheService.getScriptCache(), k = "ana_t_" + tarefa;
    var t = JSON.parse(cache.get(k) || "null") || { ini: Date.now(), n: 1, falhas: 0, ent: 0, sai: 0, custo: 0 };
    var meta = (p && p.meta) || {};
    var linha = {
      id: tarefa,
      modo: "analisar",
      entrada: {
        arquivo: String(meta.arquivo || "").slice(0, 200),
        prefeitura: String(meta.prefeitura || "").slice(0, 3),
        chamadas: t.n, falhas: t.falhas,
        tokens_entrada: t.ent, tokens_saida: t.sai,
        fornecedor: t.fornecedor || r.fornecedor || ""
      },
      situacao: r.ok ? "feito" : "erro",
      resultado: r.ok ? r.json : { erro: r.erro },
      modelo: r.modelo || t.modelo || null,
      esforco: r.esforco || t.esforco || null,
      custo_usd: t.semCusto ? null : Math.round(t.custo * 10000) / 10000,
      segundos: Math.round((Date.now() - t.ini) / 1000),
      pedido_por: String(sess.u || "").toLowerCase(),
      iniciado_em: new Date(t.ini).toISOString(),
      concluido_em: new Date().toISOString()
    };
    var resp = UrlFetchApp.fetch(cfg.url + "/rest/v1/agente_tarefa?on_conflict=id", {
      method: "post", muteHttpExceptions: true, contentType: "application/json",
      headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, Prefer: "resolution=merge-duplicates,return=minimal" },
      payload: JSON.stringify(linha)
    });
    if (resp.getResponseCode() >= 300) {
      console.log("analista: agente_tarefa HTTP " + resp.getResponseCode() + " — " + resp.getContentText().slice(0, 200));
    } else if (r.ok) {
      cache.remove(k);
    }
  } catch (e) {
    console.log("analista: falha ao registrar o laudo — " + e);
  }
}

/* ============================ REGRAS (agente_regra) ============================ */
function anaRegras_() {
  var cache = CacheService.getScriptCache(), guardado = cache.get("ana_regras");
  if (guardado) return { ok: true, regras: JSON.parse(guardado), cache: true };
  var cfg = anaSupaCfg_();
  if (!cfg) return { ok: false, erro: "SEM_SUPABASE" };
  try {
    var resp = UrlFetchApp.fetch(cfg.url + "/rest/v1/agente_regra?status=eq.ativa&select=id,prefeitura,grupo,texto,recorrencia&order=id", {
      method: "get", muteHttpExceptions: true,
      headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, Accept: "application/json" }
    });
    if (resp.getResponseCode() >= 300) {
      console.log("analista: agente_regra HTTP " + resp.getResponseCode() + " — " + resp.getContentText().slice(0, 200));
      return { ok: false, erro: "REGRAS_INDISPONIVEIS" };
    }
    var lista = JSON.parse(resp.getContentText()) || [];
    var txt = JSON.stringify(lista);
    if (lista.length && txt.length < 90000) cache.put("ana_regras", txt, 600);   // 10 min
    return { ok: true, regras: lista };
  } catch (e) {
    console.log("analista: falha ao ler as regras — " + e);
    return { ok: false, erro: "REGRAS_INDISPONIVEIS" };
  }
}

function anaSupaCfg_() {
  var url = prop_("SUPABASE_URL"), key = prop_("SUPABASE_SERVICE_KEY");
  if (!url || !key) return null;
  return { url: String(url).replace(/\/+$/, ""), key: key };
}

/* Teto de chamadas por login a cada 6 h (um projeto na profundidade Padrão
   gasta 5 a 8 chamadas). Protege o crédito da IA de um laço na página. */
function anaDentroDoLimite_(login) {
  var limite = parseInt(prop_("ANALISTA_LIMITE") || "400", 10) || 400;
  var cache = CacheService.getScriptCache(), k = "ana_uso_" + String(login || "").toLowerCase();
  var n = parseInt(cache.get(k) || "0", 10) || 0;
  if (n >= limite) return false;
  cache.put(k, String(n + 1), 21600);
  return true;
}
