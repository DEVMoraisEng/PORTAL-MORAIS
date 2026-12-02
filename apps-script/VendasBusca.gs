/*************************************************************************
 * VendasBusca.gs · PORTAL-MORAIS — 02/12/2026
 * -----------------------------------------------------------------------
 * BUSCA DA PLANILHA DE VENDAS NOS CAMPOS PROTEGIDOS.
 * O dist/vendas.json (público) não traz CLIENTES, CPF, WhatsApp etc. — por
 * isso a caixa "Buscar" da planilha (vendas.html) não achava pelo nome do
 * cliente. Esta ação devolve, só para quem tem acesso VENDAS, o texto desses
 * campos por obra (id da página → texto), para a busca da tela. O navegador
 * guarda só em memória (nada no localStorage).
 *
 * AÇÃO (roteada pelo Melhorias.gs — linha do gancho abaixo):
 *   vendasBuscaSens  { colunas: ["CLIENTES","CPF",...] } → { ok, itens: { idSemTraco: "texto" } }
 *
 * INSTALAÇÃO: só no PORTAL-LEITURA (a busca é leitura).
 *   1) Arquivo novo VendasBusca.gs com este conteúdo.
 *   2) No Melhorias.gs, DENTRO de melhoriasRotear_, junto dos outros ganchos:
 *        if (typeof vbRotear_ === "function") { var rVb = vbRotear_(action, sess, p); if (rVb) return rVb; }
 *   3) Implantar → Gerenciar implantações → Nova versão.
 *
 * Usa do projeto: temAcesso_, ehTestes_ (Code.gs), notion_, alQueryColunas_
 * (Alertas.gs) e CONFIG.DB.VENDAS.
 *************************************************************************/

var VB_VERSAO = "2026-12-02 vb2";
var VB_CACHE_S = 300;            // 5 min no cache do servidor (dado pessoal: curto)
var VB_MAX_COLS = 12;

function vbRotear_(action, sess, p) {
  if (action !== "vendasBuscaSens") return null;
  if (!temAcesso_(sess, "VENDAS") && !temAcesso_(sess, "OBRAS")) return { ok: false, erro: "SEM_PERMISSAO" };
  try { return vbIndice_(p || {}); }
  catch (e) { return { ok: false, erro: String(e && e.message || e).slice(0, 200) }; }
}

function vbIndice_(p) {
  var pedidas = (Array.isArray(p.colunas) ? p.colunas : []).map(function (c) { return String(c || "").trim(); })
    .filter(Boolean).slice(0, VB_MAX_COLS);
  if (!pedidas.length) return { ok: true, itens: {}, versao: VB_VERSAO };
  /* só colunas que existem na base VENDAS e são de texto/contato (anexo nunca) */
  var db = notion_("GET", "/databases/" + CONFIG.DB.VENDAS, null), props = db.properties || {};
  var tiposOk = { title: 1, rich_text: 1, phone_number: 1, email: 1, number: 1, select: 1, status: 1, multi_select: 1, date: 1, url: 1 };
  /* o nome pode ter espaço sobrando no Notion ("CLIENTES ", "CPF ") — casa pelo nome sem espaços nas pontas */
  var porNome = {}; Object.keys(props).forEach(function (n) { porNome[n.trim()] = n; });
  var cols = pedidas.map(function (n) { return porNome[n]; })
    .filter(function (n, i, arr) { return n && tiposOk[props[n].type] && arr.indexOf(n) === i; }).sort();
  if (!cols.length) return { ok: true, itens: {}, versao: VB_VERSAO };

  var chave = "vb_sens_" + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.MD5, cols.join("|"))).slice(0, 16);
  var cache = CacheService.getScriptCache();
  try { var c = cache.get(chave); if (c) return { ok: true, itens: JSON.parse(c), cols: cols, cache: true, versao: VB_VERSAO }; } catch (e) {}

  var itens = {};
  alQueryColunas_(CONFIG.DB.VENDAS, cols).forEach(function (pg) {
    var P = pg.properties || {}, partes = [];
    cols.forEach(function (n) { var t = vbValor_(P[n]); if (t) partes.push(t); });
    if (partes.length) itens[String(pg.id).replace(/-/g, "")] = partes.join(" · ").slice(0, 600);
  });
  try { var s = JSON.stringify(itens); if (s.length < 95000) cache.put(chave, s, VB_CACHE_S); } catch (e) {}
  return { ok: true, itens: itens, cols: cols, versao: VB_VERSAO };
}

function vbValor_(pp) {
  if (!pp) return "";
  switch (pp.type) {
    case "title": case "rich_text": return (pp[pp.type] || []).map(function (t) { return t.plain_text || ""; }).join("");
    case "phone_number": return pp.phone_number || "";
    case "email": return pp.email || "";
    case "url": return pp.url || "";
    case "number": return pp.number == null ? "" : String(pp.number);
    case "select": case "status": return pp[pp.type] ? (pp[pp.type].name || "") : "";
    case "multi_select": return (pp.multi_select || []).map(function (x) { return x.name; }).join(" ");
    case "date": return pp.date && pp.date.start ? pp.date.start : "";
  }
  return "";
}
