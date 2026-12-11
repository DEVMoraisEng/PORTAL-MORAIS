/*************************************************************************
 * AnalistaProjetos.gs · PORTAL-MORAIS — 17/11/2026 (a3, a4 e a5: 10/12/2026)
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
 * a4 (10/12/2026) — Agente de Projetos, fase 2 (aprender com aprovação):
 *   - Botões no laudo (Certo / Errou / Não é mais usual / Faltou) gravam em
 *     agente_feedback; os que pedem mudança viram PROPOSTA (agente_proposta).
 *   - O servidor (servidor/analista_aprende.py) também só PROPÕE: nada vira
 *     regra sem ADM ou MASTER aprovar na área "Propostas" da página.
 *   - Aprovar/recusar roda na função agente_decidir do Supabase (cria/edita/
 *     desativa a regra e grava o histórico numa transação só).
 *   Requer supabase/agente_fase2.sql rodado antes.
 *
 * a6 (11/12/2026) — aprender sozinho com trava:
 *   - botão Parcial (o que ficou bom / o que melhorar) em agente_feedback;
 *   - a análise do servidor lê os retornos de cada regra e trava em "conferir"
 *     a regra com 3+ "Errou" desde a última mudança;
 *   - proposta igual vinda de despachos de 2 obras diferentes vira regra sozinha
 *     (agente_proposta_obra); ADM/MASTER vê e desfaz em "Aprendidas sozinho".
 *   Requer supabase/agente_fase5.sql rodado antes.
 *
 * a5 (10/12/2026) — Agente de Projetos, fase 3 (a análise roda no SERVIDOR):
 *   - analistaEnviar: a página manda o PDF inteiro; ele vai para o depósito
 *     privado "agente-projetos" e vira uma tarefa NA FILA em agente_tarefa.
 *     O servidor (servidor/agente_morais) lê, amplia a prancha onde precisar,
 *     faz as contas em código e grava o laudo na mesma linha.
 *   - analistaTarefa: a página pergunta o andamento a cada poucos segundos
 *     (dá para fechar a aba e voltar depois).
 *   - analistaCancelar: se o servidor não pegar em 2 minutos, a página cancela
 *     e faz a análise do jeito antigo (analistaLer/analistaLaudo continuam).
 *   - ANALISTA_SERVIDOR=nao (propriedade) desliga o caminho do servidor.
 *   Requer supabase/agente_fase3.sql rodado antes.
 *
 * AÇÕES (roteadas pelo Melhorias.gs — ver a linha do gancho abaixo):
 *   analistaLer      lê um lote de recortes da prancha (até 6 imagens JPEG
 *                    em base64 + instrução) e devolve o JSON da leitura
 *   analistaLaudo    cruza as leituras (só texto), devolve o JSON do laudo e
 *                    grava a análise em agente_tarefa
 *   analistaRegras   regras ativas da tabela agente_regra (GYN, SC, EXE)
 *   analistaVersao   diagnóstico: versão, fornecedor, se a chave está configurada
 *                    e se o login pode aprovar propostas
 *   analistaRetorno  (a5) botão do laudo: certo | parcial | errou | obsoleta | faltou
 *   analistaPropostas(a4) propostas pendentes (só ADM e MASTER)
 *   analistaDecidir  (a4) aprovar (com texto/grupo/peso ajustados) ou recusar (com motivo)
 *   analistaAprendidas (a6) o que virou regra sozinho nos últimos 60 dias (só ADM e MASTER)
 *   analistaDesfazer (a6) desfaz uma delas (regra nova desativada; editada volta ao texto anterior)
 *   analistaEnviar   (a5) PDF + dados do formulário → tarefa na fila do servidor
 *   analistaTarefa   (a5) andamento/laudo de uma tarefa do próprio login (ADM/MASTER: qualquer uma)
 *   analistaCancelar (a5) cancela a tarefa que o servidor ainda não pegou
 * Acesso: qualquer login do portal (desde a2, 19/11/26); TESTES não grava retorno;
 * Propostas e Decidir: só ADM e MASTER.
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
 *   Teste: no rodapé do painel da página aparece "Apps Script a5 · Claude".
 *************************************************************************/

var ANA_VERSAO = "a6";
var ANA_ACESSO = "ANALISTA DE PROJETOS";
var ANA_MAX_IMAGENS = 6;
var ANA_MAX_PROMPT = 320000;                     // caracteres
var ANA_MAX_IMG_B64 = 2800000;                   // ~2 MB por imagem
var ANA_BUCKET = "agente-projetos";              // a5: PDFs mandados para a análise no servidor
var ANA_MAX_PDF_B64 = 34000000;                  // ~25 MB de PDF (o Apps Script recebe até 50 MB por chamada)
var ANA_RE_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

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
    return { ok: true, versao: ANA_VERSAO, fornecedor: f, chave: !!anaChave_(f), aprova: anaPodeAprovar_(sess),
             servidor: String(prop_("ANALISTA_SERVIDOR") || "").toLowerCase() !== "nao" && !!anaSupaCfg_() };
  }
  if (action === "analistaEnviar" || action === "analistaTarefa" || action === "analistaCancelar") {
    if (!sess || !sess.u) return { ok: false, erro: "SEM_PERMISSAO" };
    if (action === "analistaEnviar") return anaEnviar_(sess, p || {});
    if (action === "analistaTarefa") return anaTarefa_(sess, p || {});
    return anaCancelar_(sess, p || {});
  }
  if (action === "analistaRegras") {
    if (!sess || !sess.u) return { ok: false, erro: "SEM_PERMISSAO" };
    return anaRegras_();
  }
  if (action === "analistaRetorno") {
    if (!sess || !sess.u || anaTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
    return anaRetorno_(sess, p || {});
  }
  if (action === "analistaPropostas") {
    if (!anaPodeAprovar_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
    return anaPropostas_();
  }
  if (action === "analistaAprendidas") {
    if (!anaPodeAprovar_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
    return anaAprendidas_();
  }
  if (action === "analistaDesfazer") {
    if (!anaPodeAprovar_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
    var idd = parseInt((p || {}).id, 10);
    if (!(idd > 0)) return { ok: false, erro: "PEDIDO_INVALIDO" };
    var rd = anaSupa_("rpc/agente_desfazer", { p_id: idd, p_por: String(sess.u || "").toLowerCase() });
    if (!rd.ok) return { ok: false, erro: "SUPABASE_FORA" };
    if (rd.json && rd.json.ok) CacheService.getScriptCache().remove("ana_regras");
    return rd.json || { ok: false, erro: "SUPABASE_FORA" };
  }
  if (action === "analistaDecidir") {
    if (!anaPodeAprovar_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
    return anaDecidir_(sess, p || {});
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
    var resp = UrlFetchApp.fetch(cfg.url + "/rest/v1/agente_regra?status=eq.ativa&select=id,prefeitura,grupo,texto,recorrencia,vezes_vista&order=id", {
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

/* ============================ APRENDER COM APROVAÇÃO (a4) ============================ */
var ANA_PREFS = { GYN: 1, SC: 1, EXE: 1 };
var ANA_RE_REGRA = /^[CGE]-[A-Z]{2,4}-\d{1,3}$/;

function anaPodeAprovar_(sess) {
  var t = String((sess && sess.t) || "").toUpperCase();
  return !!(sess && sess.u) && (t === "ADM" || t === "MASTER");
}
function anaTestes_(sess) { return String((sess && sess.t) || "").toUpperCase() === "TESTES"; }
function anaTxt_(v, max) { return String(v == null ? "" : v).replace(/\s+/g, " ").trim().slice(0, max); }

/* POST no PostgREST. Devolve { ok, status, json } sem nunca levar a chave para fora. */
function anaSupa_(caminho, corpo, prefer) {
  var cfg = anaSupaCfg_();
  if (!cfg) return { ok: false, status: 0, erro: "SEM_SUPABASE" };
  var h = { apikey: cfg.key, Authorization: "Bearer " + cfg.key, Accept: "application/json" };
  if (prefer) h.Prefer = prefer;
  var op = { method: corpo === undefined ? "get" : "post", muteHttpExceptions: true, headers: h };
  if (corpo !== undefined) { op.contentType = "application/json"; op.payload = JSON.stringify(corpo); }
  var resp = UrlFetchApp.fetch(cfg.url + "/rest/v1/" + caminho, op);
  var st = resp.getResponseCode(), txt = resp.getContentText() || "";
  if (st >= 300) {
    console.log("analista: Supabase " + caminho.split("?")[0] + " HTTP " + st + " — " + txt.slice(0, 300));
    return { ok: false, status: st, erro: "SUPABASE_" + st, texto: txt };
  }
  var j = null;
  try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = txt; }
  return { ok: true, status: st, json: j };
}

/* Botão do laudo. tipo: certo | errou | obsoleta | faltou.
   certo   → só o retorno (conta a favor da regra, mede o acerto do modelo da análise)
   errou   → retorno + proposta "editar" a regra (quem aprova escreve o texto novo)
   obsoleta→ retorno + proposta "desativar"
   faltou  → retorno + proposta "nova" com o texto do projetista
   parcial → (11/12/26) retorno com "ficou bom" e "melhorar"; a próxima análise do servidor lê as duas notas.
             Com "melhorar" escrito, vira também proposta "editar" (quem aprova escreve o texto novo). */
function anaRetorno_(sess, p) {
  var tipo = String(p.tipo || "");
  if (["certo", "parcial", "errou", "obsoleta", "faltou"].indexOf(tipo) < 0) return { ok: false, erro: "PEDIDO_INVALIDO: tipo" };
  var pref = String(p.prefeitura || "").toUpperCase();
  if (!ANA_PREFS[pref]) return { ok: false, erro: "PEDIDO_INVALIDO: prefeitura" };
  var regra = String(p.regra || "").toUpperCase();
  if (regra && !ANA_RE_REGRA.test(regra)) regra = "";
  if (tipo !== "faltou" && !regra && tipo !== "errou") return { ok: false, erro: "PEDIDO_INVALIDO: regra" };
  var nota = anaTxt_(p.nota, 600), texto = anaTxt_(p.texto, 600);
  if (tipo === "faltou" && texto.length < 15) return { ok: false, erro: "PEDIDO_INVALIDO: texto" };
  var bom = anaTxt_(p.bom, 300), melhorar = anaTxt_(p.melhorar, 300);
  if (tipo === "parcial") {
    if (!bom && !melhorar) return { ok: false, erro: "PEDIDO_INVALIDO: parcial sem texto" };
    nota = [bom ? "Ficou bom: " + bom : "", melhorar ? "Melhorar: " + melhorar : ""].filter(function (x) { return x; }).join(" · ");
  }
  var tarefa = String(p.tarefa || "").toLowerCase();
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(tarefa)) tarefa = null;
  var quem = String(sess.u || "").toLowerCase(), nome = anaTxt_(sess.n || sess.u, 80);
  var arquivo = anaTxt_(p.arquivo, 200);

  var fb = anaSupa_("agente_feedback", {
    origem: "analista", referencia: arquivo || null, tarefa_id: tarefa, regra_id: regra || null, tipo: tipo,
    explicacao: [tipo === "faltou" ? texto : "", nota, p.status_ia ? "IA disse: " + anaTxt_(p.status_ia, 20) : ""]
      .filter(function (x) { return x; }).join(" · ") || null,
    por: quem
  }, "return=representation");
  if (!fb.ok) return { ok: false, erro: fb.status === 409 || fb.status === 400 ? "REGRA_DESCONHECIDA" : "SUPABASE_FORA" };
  var fbId = fb.json && fb.json[0] && fb.json[0].id;
  if (tipo === "certo" || (tipo === "errou" && !regra) || (tipo === "parcial" && !melhorar))
    return { ok: true, proposta: null };

  var acao = tipo === "faltou" ? "nova" : tipo === "obsoleta" ? "desativar" : "editar";
  var just = (tipo === "faltou" ? "Faltou no laudo (" : tipo === "obsoleta" ? "Não é mais usual (" :
             tipo === "parcial" ? "Parcialmente certo nesta regra (" : "A IA errou nesta regra (") +
    nome + (arquivo ? ", " + arquivo : "") + ")" + (nota ? ": " + nota : "") + (p.status_ia ? " · IA disse " + anaTxt_(p.status_ia, 20) : "");
  var r = anaSupa_("rpc/agente_propor", {
    p_acao: acao, p_regra_id: tipo === "faltou" ? null : regra, p_prefeitura: pref,
    p_texto: tipo === "faltou" ? texto : null, p_grupo: tipo === "faltou" ? anaTxt_(p.grupo, 80) : null,
    p_recorrencia: null, p_justificativa: just, p_origem_tipo: "feedback", p_origem_ref: fbId ? String(fbId) : null,
    p_texto_origem: tipo === "faltou" ? texto : nota || null, p_por: quem
  });
  if (!r.ok) return { ok: false, erro: "SUPABASE_FORA" };
  return { ok: true, proposta: r.json };
}

function anaPropostas_() {
  var r = anaSupa_("agente_proposta?situacao=eq.pendente&select=id,acao,regra_id,prefeitura,texto_novo,grupo,recorrencia,vezes," +
    "justificativa,origem_tipo,texto_origem,criada_por,criada_em,regra:agente_regra!agente_proposta_regra_id_fkey(texto,grupo,recorrencia,status,vezes_vista)" +
    "&order=vezes.desc,criada_em.asc&limit=200");
  if (!r.ok) return { ok: false, erro: "SUPABASE_FORA" };
  return { ok: true, propostas: r.json || [] };
}

function anaAprendidas_() {
  var desde = new Date(Date.now() - 60 * 864e5).toISOString();
  var r = anaSupa_("agente_proposta?automatica=eq.true&desfeita=eq.false&decidida_em=gt." + encodeURIComponent(desde) +
    "&select=id,acao,regra_id,regra_criada,prefeitura,texto_novo,obras,decidida_em,justificativa&order=decidida_em.desc&limit=100");
  if (!r.ok) return { ok: true, aprendidas: [] };     // sem a fase 5 no banco: lista vazia, não quebra a página
  return { ok: true, aprendidas: (r.json || []).map(function (x) { x.obras = (x.obras || []).length; return x; }) };
}

function anaDecidir_(sess, p) {
  var id = parseInt(p.id, 10), decisao = String(p.decisao || "");
  if (!(id > 0) || (decisao !== "aprovar" && decisao !== "recusar")) return { ok: false, erro: "PEDIDO_INVALIDO" };
  var rec = parseInt(p.recorrencia, 10);
  var r = anaSupa_("rpc/agente_decidir", {
    p_id: id, p_decisao: decisao,
    p_texto: decisao === "aprovar" ? (anaTxt_(p.texto, 1200) || null) : null,
    p_grupo: decisao === "aprovar" ? (anaTxt_(p.grupo, 80) || null) : null,
    p_recorrencia: rec >= 1 && rec <= 3 ? rec : null,
    p_motivo: decisao === "recusar" ? (anaTxt_(p.motivo, 600) || "sem motivo") : null,
    p_por: String(sess.u || "").toLowerCase()
  });
  if (!r.ok) return { ok: false, erro: "SUPABASE_FORA" };
  if (r.json && r.json.ok && decisao === "aprovar") CacheService.getScriptCache().remove("ana_regras");
  return r.json && r.json.ok ? { ok: true, regra: r.json.regra || null, situacao: r.json.situacao }
                             : { ok: false, erro: (r.json && r.json.erro) || "SUPABASE_FORA" };
}

/* ============================ a5: ANÁLISE NO SERVIDOR ============================ */
function anaSupaM_(metodo, caminho, corpo, prefer) {
  var cfg = anaSupaCfg_();
  if (!cfg) return { ok: false, status: 0, erro: "SEM_SUPABASE" };
  var h = { apikey: cfg.key, Authorization: "Bearer " + cfg.key, Accept: "application/json" };
  if (prefer) h.Prefer = prefer;
  var op = { method: metodo, muteHttpExceptions: true, headers: h };
  if (corpo !== undefined) { op.contentType = "application/json"; op.payload = JSON.stringify(corpo); }
  var resp = UrlFetchApp.fetch(cfg.url + "/rest/v1/" + caminho, op);
  var st = resp.getResponseCode(), txt = resp.getContentText() || "";
  if (st >= 300) {
    console.log("analista: Supabase " + metodo + " " + caminho.split("?")[0] + " HTTP " + st + " — " + txt.slice(0, 300));
    return { ok: false, status: st, erro: "SUPABASE_" + st };
  }
  var j = null;
  try { j = txt ? JSON.parse(txt) : null; } catch (e) { j = txt; }
  return { ok: true, status: st, json: j };
}

function anaEnviar_(sess, p) {
  if (anaTestes_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var cfg = anaSupaCfg_();
  if (!cfg) return { ok: false, erro: "SUPABASE_FORA" };
  var id = String(p.tarefa || "").toLowerCase();
  if (!ANA_RE_ID.test(id)) return { ok: false, erro: "PEDIDO_INVALIDO: tarefa" };
  var b = String(p.pdf || "");
  if (!b || b.length > ANA_MAX_PDF_B64 || !/^[A-Za-z0-9+\/=]+$/.test(b)) return { ok: false, erro: "PDF_GRANDE" };
  if (!anaDentroDoLimite_(sess.u)) return { ok: false, erro: "LIMITE_ATINGIDO" };
  var bytes = Utilities.base64Decode(b);
  if (bytes.length < 5 || String.fromCharCode(bytes[0], bytes[1], bytes[2], bytes[3]) !== "%PDF") return { ok: false, erro: "PDF_INVALIDO" };
  var caminho = id + "/projeto.pdf";
  var up = UrlFetchApp.fetch(cfg.url + "/storage/v1/object/" + ANA_BUCKET + "/" + caminho, {
    method: "post", muteHttpExceptions: true, contentType: "application/pdf", payload: bytes,
    headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, "x-upsert": "true" }
  });
  if (up.getResponseCode() >= 300) {
    console.log("analista: upload HTTP " + up.getResponseCode() + " — " + String(up.getContentText()).slice(0, 300));
    return { ok: false, erro: "SUPABASE_FORA" };
  }
  var modo = p.modo === "exe" ? "exe" : "pref", pref = String(p.pref || "").toUpperCase();
  var entrada = {
    arquivo: anaTxt_(p.arquivo, 200), caminho: caminho, bytes: bytes.length, modo: modo,
    pref: (pref === "GYN" || pref === "SC") ? pref : null, auto: p.auto !== false,
    tipo: anaTxt_(p.tipo, 80), obs: String(p.obs || "").slice(0, 4000), ant: String(p.ant || "").slice(0, 12000),
    dpi: Math.min(Math.max(parseInt(p.dpi, 10) || 150, 90), 220)
  };
  var r = anaSupaM_("post", "agente_tarefa", {
    id: id, modo: "analisar", entrada: entrada, situacao: "na fila", modelo: anaModeloClaude_(id),
    esforco: anaEsforco_(true), pedido_por: String(sess.u || "").toLowerCase(), progresso: "esperando o servidor",
    atualizado_em: new Date().toISOString()
  }, "return=minimal");
  if (!r.ok) return { ok: false, erro: r.status === 409 ? "PEDIDO_INVALIDO: tarefa repetida" : "SUPABASE_FORA" };
  console.log("ANALISTA: " + sess.u + " mandou " + entrada.arquivo + " para o servidor (" + Math.round(bytes.length / 1024) + " KB)");
  return { ok: true, id: id };
}

function anaTarefa_(sess, p) {
  var id = String(p.id || "").toLowerCase();
  if (!ANA_RE_ID.test(id)) return { ok: false, erro: "PEDIDO_INVALIDO: id" };
  var r = anaSupaM_("get", "agente_tarefa?id=eq." + id + "&select=id,situacao,progresso,resultado,pedido_por,atualizado_em,iniciado_em,pedido_em");
  if (!r.ok) return { ok: false, erro: "SUPABASE_FORA" };
  var t = (r.json || [])[0];
  if (!t) return { ok: false, erro: "TAREFA_NAO_EXISTE" };
  if (t.pedido_por !== String(sess.u || "").toLowerCase() && !anaPodeAprovar_(sess)) return { ok: false, erro: "SEM_PERMISSAO" };
  var res = t.resultado || null;
  return { ok: true, situacao: t.situacao, progresso: t.progresso || "", atualizado_em: t.atualizado_em,
           pedido_em: t.pedido_em, resultado: t.situacao === "feito" ? res : null,
           erro: t.situacao === "erro" && res ? res.erro : null, fatal: !!(res && res.fatal) };
}

function anaCancelar_(sess, p) {
  var id = String(p.id || "").toLowerCase();
  if (!ANA_RE_ID.test(id)) return { ok: false, erro: "PEDIDO_INVALIDO: id" };
  var filtro = "agente_tarefa?id=eq." + id + "&situacao=eq.na%20fila" +
    (anaPodeAprovar_(sess) ? "" : "&pedido_por=eq." + encodeURIComponent(String(sess.u || "").toLowerCase()));
  var r = anaSupaM_("patch", filtro, { situacao: "cancelado", progresso: "cancelada na página", atualizado_em: new Date().toISOString() },
                    "return=representation");
  if (!r.ok) return { ok: false, erro: "SUPABASE_FORA" };
  return { ok: true, cancelado: (r.json || []).length > 0 };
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
