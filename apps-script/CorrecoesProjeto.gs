/*************************************************************************
 * CorrecoesProjeto.gs · PORTAL-MORAIS — 30/11/2026
 * -----------------------------------------------------------------------
 * Aba CORREÇÕES DE PROJETO (correcoes-projeto.html, grupo AUTOMAÇÕES).
 * A equipe escolhe a obra (base (EMP) Projeto 2.0), a prefeitura e anexa o
 * despacho (PDF ou prints) e, se precisar, a escritura. O pedido fica NA FILA.
 * Depois das 22h o robô do SERVIDOR (servidor/robo_correcoes.py) pega a fila,
 * abre o Revit, faz as correções, exporta o PDF de aprovação e devolve o PDF e
 * o relatório (o que foi feito e o que deu errado) aqui e por e-mail.
 *
 * DADOS: tabela correcoes_projeto e bucket PRIVADO "correcoes-projeto" no
 * Supabase ORÇADO/REALIZADO (supabase/correcoes_projeto.sql). Mesmas
 * Propriedades que a Análise já usa: SUPABASE_URL e SUPABASE_SERVICE_KEY. Os
 * arquivos saem por link assinado.
 *
 * AÇÕES (roteadas pelo Melhorias.gs — ver a linha do gancho abaixo):
 *   corrVersao    diagnóstico: versão e se o Supabase está configurado
 *   corrLista     pedidos (os mais novos primeiro) com links dos arquivos
 *   corrEnviar    pedido novo: obra, prefeitura, observações e anexos
 *   corrCancelar  tira da fila um pedido que ainda não rodou
 *   corrRefazer   devolve para a fila um pedido que deu ERRO ou PARCIAL
 *   corrOk        (c3, 03/12) a equipe resolveu o que faltou: ERRO/PARCIAL/CONFERIDO vira FEITO, com
 *                 "deu ok" no histórico (quem e quando); o relatório do robô fica como estava
 *   corrExcluir   (c4, 03/12) tira do histórico um pedido (teste, enviado errado): apaga a linha e os
 *                 arquivos dele (anexos, PDF e relatório). Não apaga pedido RODANDO.
 * Acesso: "CORREÇÕES DE PROJETO" na coluna ACESSOS do LOGINS (ADM, MASTER e
 * TESTES veem sempre; TESTES não envia nada). Cancelar e Refazer: quem pediu,
 * ADM ou MASTER.
 *
 * COMO INSTALAR (projeto PORTAL-LEITURA):
 *   1) Rodar supabase/correcoes_projeto.sql no SQL Editor do Supabase ORÇADO/REALIZADO.
 *   2) Arquivo novo "CorrecoesProjeto" (script) com este conteúdo.
 *   3) Melhorias.gs — DENTRO de melhoriasRotear_, junto dos outros ganchos
 *      (o Melhorias.gs desta entrega já vem com a linha):
 *        if (typeof corrRotear_ === "function") { var rCorr = corrRotear_(action, sess, p); if (rCorr) return rCorr; }
 *   4) Salvar + Implantar > Gerenciar implantações > lápis > Nova versão.
 *   Teste: rodapé da página mostra "Apps Script c1".
 *   5) Notion, banco LOGINS: criar a opção "CORREÇÕES DE PROJETO" na coluna
 *      ACESSOS e marcar em quem vai pedir correção.
 *************************************************************************/

var CORR_VERSAO = "c4";   // c4 (03/12): "Excluir do histórico" · c3 (03/12): botão "Dar OK" nos pedidos com problema · c2 (30/11): até 12 anexos
var CORR_ACESSO = "CORREÇÕES DE PROJETO";
var CORR_BUCKET = "correcoes-projeto";
var CORR_MAX_ARQ = 12;                 // anexos por pedido (c2: era 8)
var CORR_MAX_B64 = 20000000;           // ~15 MB por arquivo (em base64)
var CORR_MAX_TOTAL_B64 = 34000000;     // ~25 MB somando tudo (o Apps Script recebe até 50 MB por chamada)
var CORR_LINK_SEG = 3600;              // link dos arquivos vale 1 hora (é refeito a cada leitura)
var CORR_TIPOS = { "application/pdf": "pdf", "image/jpeg": "jpg", "image/png": "png" };
var CORR_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function corrRotear_(action, sess, p) {
  if (action === "corrVersao") {
    return { ok: true, versao: CORR_VERSAO, supabase: !!(corrProp_("SUPABASE_URL") && corrProp_("SUPABASE_SERVICE_KEY")) };
  }
  if (["corrLista", "corrEnviar", "corrCancelar", "corrRefazer", "corrOk", "corrExcluir"].indexOf(action) < 0) return null;
  if (!sess || !sess.u) return { ok: false, erro: "NAO_AUTORIZADO" };
  if (!temAcesso_(sess, CORR_ACESSO)) {
    console.log("BLOQUEADO por falta de acesso " + CORR_ACESSO + ": " + sess.u + " -> " + action);
    return { ok: false, erro: "SEM_PERMISSAO" };
  }
  try {
    if (action === "corrLista") return corrLista_(sess, p || {});
    if (ehTestes_(sess)) return { ok: false, erro: "MODO_TESTE" };
    if (action === "corrEnviar") return corrEnviar_(sess, p || {});
    if (action === "corrCancelar") return corrMudar_(sess, p || {}, "cancelar");
    if (action === "corrOk") return corrMudar_(sess, p || {}, "ok");
    if (action === "corrExcluir") return corrExcluir_(sess, p || {});
    return corrMudar_(sess, p || {}, "refazer");
  } catch (e) {
    var msg = String(e && e.message || e);
    console.error("CORREÇÕES: " + action + " falhou — " + msg.slice(0, 300));
    if (/^FALTA CONFIGURAR/.test(msg)) return { ok: false, erro: "SUPABASE_NAO_CONFIGURADO" };
    return { ok: false, erro: "FALHOU", detalhe: msg.slice(0, 200) };
  }
}

/* ---------- leitura ---------- */
function corrLista_(sess, p) {
  var limite = Math.min(Math.max(parseInt(p.limite, 10) || 60, 1), 200);
  var rows = corrRest_("get", "correcoes_projeto?select=*&order=pedido_em.desc&limit=" + limite) || [];
  var caminhos = [];
  rows.forEach(function (r) {
    (r.anexos || []).forEach(function (a) { if (a && a.caminho) caminhos.push(a.caminho); });
    ((r.resultado && r.resultado.arquivos) || []).forEach(function (a) { if (a && a.caminho) caminhos.push(a.caminho); });
  });
  var links = corrAssinar_(caminhos);
  var eu = String(sess.u || "").toLowerCase(), adm = corrAdm_(sess);
  rows.forEach(function (r) {
    (r.anexos || []).forEach(function (a) { a.url = links[a.caminho] || ""; });
    ((r.resultado && r.resultado.arquivos) || []).forEach(function (a) { a.url = links[a.caminho] || ""; });
    var meu = String(r.pedido_por || "").toLowerCase() === eu;
    r.pode_cancelar = (meu || adm) && r.situacao === "NA FILA";
    r.pode_refazer = (meu || adm) && ["ERRO", "PARCIAL", "CANCELADO", "CONFERIDO", "FEITO"].indexOf(r.situacao) >= 0;
    r.pode_ok = (meu || adm) && ["ERRO", "PARCIAL", "CONFERIDO"].indexOf(r.situacao) >= 0;
    r.pode_excluir = (meu || adm) && r.situacao !== "RODANDO";
  });
  return { ok: true, pedidos: rows, agora: new Date().toISOString() };
}

/* ---------- pedido novo ---------- */
function corrEnviar_(sess, p) {
  var obraId = String(p.obra_id || "").replace(/-/g, "").toLowerCase();
  var obra = String(p.obra || "").replace(/\s+/g, " ").trim().slice(0, 120);
  var pref = String(p.prefeitura || "").toUpperCase();
  if (!/^[0-9a-f]{32}$/.test(obraId) || !obra) return { ok: false, erro: "OBRA_INVALIDA" };
  if (pref !== "SC" && pref !== "GYN") return { ok: false, erro: "PREFEITURA_INVALIDA" };
  var arqs = p.arquivos || [];
  if (Object.prototype.toString.call(arqs) !== "[object Array]" || !arqs.length) return { ok: false, erro: "SEM_DESPACHO" };
  if (arqs.length > CORR_MAX_ARQ) return { ok: false, erro: "ARQUIVOS_DEMAIS" };
  var total = 0;
  for (var i = 0; i < arqs.length; i++) {
    var a = arqs[i] || {}, b = String(a.b64 || "");
    if (!CORR_TIPOS[a.tipo]) return { ok: false, erro: "TIPO_INVALIDO", detalhe: String(a.nome || "").slice(0, 80) };
    if (!b || b.length > CORR_MAX_B64 || !/^[A-Za-z0-9+\/=]+$/.test(b)) return { ok: false, erro: "ARQUIVO_INVALIDO", detalhe: String(a.nome || "").slice(0, 80) };
    total += b.length;
  }
  if (total > CORR_MAX_TOTAL_B64) return { ok: false, erro: "ARQUIVOS_GRANDES" };

  /* dois cliques seguidos não viram dois pedidos */
  var cache = CacheService.getScriptCache(), chave = "corr_env_" + obraId + "_" + String(sess.u || "").toLowerCase().replace(/[^a-z0-9]/g, "");
  if (cache.get(chave)) return { ok: false, erro: "REPETIDO" };
  cache.put(chave, "1", 60);

  var id = Utilities.getUuid().toLowerCase(), anexos = [];
  try {
    for (var k = 0; k < arqs.length; k++) {
      var x = arqs[k], nome = corrNomeArquivo_(x.nome, CORR_TIPOS[x.tipo]);
      var caminho = id + "/entrada/" + (k + 1) + "-" + nome;
      var bytes = Utilities.base64Decode(String(x.b64));
      corrSubir_(caminho, bytes, x.tipo);
      anexos.push({ nome: String(x.nome || nome).slice(0, 120), caminho: caminho, tipo: x.tipo, bytes: bytes.length,
                    papel: x.papel === "escritura" ? "escritura" : (x.papel === "outro" ? "outro" : "despacho") });
    }
    var agora = new Date().toISOString(), quem = String(sess.u || "").toLowerCase();
    corrRest_("post", "correcoes_projeto", {
      id: id, obra_id: obraId, obra: obra, cidade: String(p.cidade || "").slice(0, 60), prefeitura: pref,
      obs: String(p.obs || "").slice(0, 4000), pasta: String(p.pasta || "").replace(/\s+/g, " ").trim().slice(0, 300),
      anexos: anexos, situacao: "NA FILA", pedido_por: quem, pedido_nome: String(sess.n || sess.u || "").slice(0, 80),
      pedido_em: agora, historico: [{ acao: "enviou", por: quem, em: agora }]
    }, "return=minimal");
  } catch (e) {
    corrApagar_(anexos.map(function (a) { return a.caminho; }));
    cache.remove(chave);
    throw e;
  }
  console.log("CORREÇÕES: " + sess.u + " pediu correção de " + obra + " (" + pref + ", " + anexos.length + " anexo(s))");
  return { ok: true, id: id };
}

/* ---------- cancelar / refazer ---------- */
function corrMudar_(sess, p, acao) {
  var id = String(p.id || "").toLowerCase();
  if (!CORR_ID.test(id)) return { ok: false, erro: "PEDIDO_INVALIDO" };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var r = (corrRest_("get", "correcoes_projeto?select=id,situacao,pedido_por,historico&id=eq." + id) || [])[0];
    if (!r) return { ok: false, erro: "PEDIDO_NAO_ACHADO" };
    var eu = String(sess.u || "").toLowerCase();
    if (String(r.pedido_por || "").toLowerCase() !== eu && !corrAdm_(sess)) return { ok: false, erro: "SO_QUEM_PEDIU" };
    var nova;
    if (acao === "cancelar") {
      if (r.situacao !== "NA FILA") return { ok: false, erro: "JA_RODOU", situacao: r.situacao };
      nova = "CANCELADO";
    } else if (acao === "ok") {
      if (["ERRO", "PARCIAL", "CONFERIDO"].indexOf(r.situacao) < 0) return { ok: false, erro: "SEM_PROBLEMA", situacao: r.situacao };
      nova = "FEITO";
    } else {
      if (r.situacao === "NA FILA" || r.situacao === "RODANDO") return { ok: false, erro: "AINDA_NA_FILA", situacao: r.situacao };
      nova = "NA FILA";
    }
    var hist = (r.historico || []).slice(-30), agora = new Date().toISOString();
    var rotulo = acao === "cancelar" ? "cancelou" : acao === "ok" ? "deu ok" : "pediu de novo";
    hist.push({ acao: rotulo, por: eu, em: agora, antes: r.situacao });
    var corpo = { situacao: nova, historico: hist };
    if (nova === "NA FILA") { corpo.iniciado_em = null; corpo.concluido_em = null; }
    /* só muda se ninguém mexeu no meio (o robô pode ter pegado o pedido agora) */
    corrRest_("patch", "correcoes_projeto?id=eq." + id + "&situacao=eq." + encodeURIComponent(r.situacao), corpo, "return=minimal");
    console.log("CORREÇÕES: " + eu + " " + rotulo + " " + id);
    return { ok: true, situacao: nova };
  } finally { lock.releaseLock(); }
}

/* ---------- excluir do histórico (c4) ---------- */
function corrExcluir_(sess, p) {
  var id = String(p.id || "").toLowerCase();
  if (!CORR_ID.test(id)) return { ok: false, erro: "PEDIDO_INVALIDO" };
  var lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    var r = (corrRest_("get", "correcoes_projeto?select=id,situacao,pedido_por,anexos,resultado&id=eq." + id) || [])[0];
    if (!r) return { ok: false, erro: "PEDIDO_NAO_ACHADO" };
    var eu = String(sess.u || "").toLowerCase();
    if (String(r.pedido_por || "").toLowerCase() !== eu && !corrAdm_(sess)) return { ok: false, erro: "SO_QUEM_PEDIU" };
    if (r.situacao === "RODANDO") return { ok: false, erro: "RODANDO_AGORA" };
    /* só apaga se o robô não pegou o pedido no meio */
    corrRest_("delete", "correcoes_projeto?id=eq." + id + "&situacao=eq." + encodeURIComponent(r.situacao), null, "return=minimal");
    var caminhos = [];
    (r.anexos || []).forEach(function (a) { if (a && a.caminho) caminhos.push(a.caminho); });
    ((r.resultado && r.resultado.arquivos) || []).forEach(function (a) { if (a && a.caminho) caminhos.push(a.caminho); });
    corrApagar_(caminhos);
    console.log("CORREÇÕES: " + eu + " excluiu " + id + " (" + r.situacao + ", " + caminhos.length + " arquivos)");
    return { ok: true };
  } finally { lock.releaseLock(); }
}

/* ---------- apoio ---------- */
function corrAdm_(sess) { var t = String(sess.t || "").toUpperCase(); return t === "ADM" || t === "MASTER"; }
function corrProp_(n) { var v = PropertiesService.getScriptProperties().getProperty(n); return v ? v.trim() : v; }
function corrCfg_() {
  var url = corrProp_("SUPABASE_URL"), key = corrProp_("SUPABASE_SERVICE_KEY");
  if (!url || !key) throw new Error("FALTA CONFIGURAR: SUPABASE_URL / SUPABASE_SERVICE_KEY");
  return { url: url.replace(/\/+$/, ""), key: key };
}
function corrRest_(method, caminho, corpo, prefer) {
  var cfg = corrCfg_();
  var h = { apikey: cfg.key, Authorization: "Bearer " + cfg.key, Accept: "application/json" };
  if (prefer) h.Prefer = prefer;
  var opt = { method: method, muteHttpExceptions: true, headers: h };
  if (corpo !== undefined && corpo !== null) { opt.contentType = "application/json"; opt.payload = JSON.stringify(corpo); }
  var r = UrlFetchApp.fetch(cfg.url + "/rest/v1/" + caminho, opt);
  var code = r.getResponseCode(), txt = r.getContentText();
  if (code >= 300) throw new Error("SUPABASE_" + code + ": " + txt.slice(0, 200));
  return txt ? JSON.parse(txt) : null;
}
function corrNomeArquivo_(nome, ext) {
  var base = String(nome || "arquivo").replace(/\.[A-Za-z0-9]{1,5}$/, "");
  base = base.normalize ? base.normalize("NFD").replace(/[̀-ͯ]/g, "") : base;
  base = base.replace(/[^A-Za-z0-9 _.-]+/g, "").replace(/\s+/g, "_").slice(0, 60) || "arquivo";
  return base + "." + ext;
}
function corrSubir_(caminho, bytes, tipo) {
  var cfg = corrCfg_();
  var r = UrlFetchApp.fetch(cfg.url + "/storage/v1/object/" + CORR_BUCKET + "/" + caminho, {
    method: "post", muteHttpExceptions: true,
    headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key, "x-upsert": "false" },
    contentType: tipo, payload: bytes
  });
  if (r.getResponseCode() >= 300) throw new Error("UPLOAD_FALHOU: " + r.getContentText().slice(0, 200));
}
function corrApagar_(caminhos) {
  if (!caminhos || !caminhos.length) return;
  var cfg;
  try { cfg = corrCfg_(); } catch (e) { return; }
  caminhos.forEach(function (c) {
    try {
      UrlFetchApp.fetch(cfg.url + "/storage/v1/object/" + CORR_BUCKET + "/" + c, {
        method: "delete", muteHttpExceptions: true, headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key }
      });
    } catch (e) { console.log("correções: não apagou " + c + " — " + e); }
  });
}
function corrAssinar_(caminhos) {
  var out = {};
  if (!caminhos.length) return out;
  var cfg = corrCfg_();
  for (var i = 0; i < caminhos.length; i += 200) {
    var r = UrlFetchApp.fetch(cfg.url + "/storage/v1/object/sign/" + CORR_BUCKET, {
      method: "post", muteHttpExceptions: true, contentType: "application/json",
      headers: { apikey: cfg.key, Authorization: "Bearer " + cfg.key },
      payload: JSON.stringify({ expiresIn: CORR_LINK_SEG, paths: caminhos.slice(i, i + 200) })
    });
    if (r.getResponseCode() >= 300) { console.log("correções: assinatura falhou " + r.getContentText().slice(0, 200)); continue; }
    (JSON.parse(r.getContentText()) || []).forEach(function (x) {
      var rel = x.signedURL || x.signedUrl;
      if (x.path && rel) out[x.path] = cfg.url + "/storage/v1" + (rel.charAt(0) === "/" ? "" : "/") + rel;
    });
  }
  return out;
}
