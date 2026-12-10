/*************************************************************************
 * PonteCloudflare.gs · PORTAL-MORAIS (projeto PORTAL-LEITURA) — 10/12/2026
 * -----------------------------------------------------------------------
 * LOGIN ÚNICO no endereço novo (portal.moraisengenhariaeconstrucao.com).
 * A Cloudflare já conferiu a pessoa (Cognito: e-mail + senha + código). O
 * Worker do portal manda {action:"sessaoPorEmail", email, ts, assinatura}
 * e aqui sai o MESMO morais_sessao do login_, achando a pessoa pela coluna
 * E-MAIL do LOGINS. Desenho: docs/superpowers/specs/2026-12-10-login-unico-design.md
 *
 * TRAVAS
 *  - sem a Propriedade PONTE_SEGREDO: PONTE_DESLIGADA (nada é lido);
 *  - assinatura = HMAC-SHA256(PONTE_SEGREDO, "sessaoPorEmail|"+email+"|"+ts),
 *    base64url (o Worker manda sem "=") e ts a no máximo 60 s de agora;
 *    senão NAO_AUTORIZADO, sem ler o Notion;
 *  - e-mail em 2 logins: EMAIL_REPETIDO (sem dizer quais); linha sem senha
 *    ou "só aniversário": SEM_LOGIN_PARA_EMAIL;
 *  - o log nunca leva o e-mail.
 *
 * LIGAR: uma linha no handle_ do Código, logo depois da do mkRobo:
 *   if (action === "sessaoPorEmail" && typeof ponteSessaoPorEmail_ === "function") return out_(ponteSessaoPorEmail_(p));
 *************************************************************************/
var PONTE_JANELA_MS = 60000;
var PONTE_SENHA_TRAVADA = "sha256$SEM-ACESSO-SO-ANIVERSARIO$0";   // igual ao LC_SENHA_TRAVADA

function ponteSemIgual_(s) { return String(s == null ? "" : s).replace(/=+$/, ""); }

// Compara sem parar no primeiro caractere diferente.
function ponteIguais_(a, b) {
  a = String(a); b = String(b);
  var d = a.length ^ b.length, n = Math.max(a.length, b.length);
  for (var i = 0; i < n; i++) d |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return d === 0;
}

// Coluna E-MAIL do tipo e-mail ou texto (como o lcEmailDe_ da tela Logins e acessos).
function ponteEmailDe_(prop) {
  if (!prop) return "";
  var v = prop.email !== undefined ? prop.email : (prop.rich_text ? texto_(prop) : "");
  return String(v == null ? "" : v).trim().toLowerCase();
}

function ponteSessaoPorEmail_(p) {
  var seg = prop_("PONTE_SEGREDO");
  if (!seg) { console.log("ponte: PONTE_DESLIGADA"); return { ok: false, erro: "PONTE_DESLIGADA" }; }

  var bruto = String(p.email == null ? "" : p.email), ts = Number(p.ts);
  if (!bruto.trim() || !isFinite(ts) || Math.abs(Date.now() - ts) > PONTE_JANELA_MS) {
    console.log("ponte: NAO_AUTORIZADO (janela)");
    return { ok: false, erro: "NAO_AUTORIZADO" };
  }
  var esperado = ponteSemIgual_(Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature("sessaoPorEmail|" + bruto + "|" + p.ts, seg)));
  if (!p.assinatura || !ponteIguais_(esperado, ponteSemIgual_(p.assinatura))) {
    console.log("ponte: NAO_AUTORIZADO (assinatura)");
    return { ok: false, erro: "NAO_AUTORIZADO" };
  }

  var email = bruto.trim().toLowerCase(), linhas;
  try { linhas = queryAll_(CONFIG.DB.LOGINS, {}); }
  catch (e) { console.error("ponte: LOGINS não respondeu"); return { ok: false, erro: "BACKEND_OCUPADO" }; }

  var achados = linhas.filter(function (r) { return ponteEmailDe_((r.properties || {})["E-MAIL"]) === email; });
  if (achados.length > 1) { console.log("ponte: EMAIL_REPETIDO"); return { ok: false, erro: "EMAIL_REPETIDO" }; }
  var pr = achados.length ? achados[0].properties : null;
  var login = pr ? titulo_(pr["LOGIN"]) : "";
  var senha = pr ? String(texto_(pr["SENHA"]) || "") : "";
  if (!login || !senha || senha === PONTE_SENHA_TRAVADA) {
    console.log("ponte: SEM_LOGIN_PARA_EMAIL");
    return { ok: false, erro: "SEM_LOGIN_PARA_EMAIL" };
  }

  // Igual ao login_ (Código), para o verificar_ e as telas não verem diferença.
  var pa = (pr["PESSOA"] && pr["PESSOA"].people) || [];
  var tipo = (pr["TIPO"] && pr["TIPO"].select && pr["TIPO"].select.name) || "GERAL";
  var acessos = ((pr["ACESSOS"] && pr["ACESSOS"].multi_select) || []).map(function (o) { return o.name; });
  var exp = Date.now() + CONFIG.SESSION_HORAS * 3600 * 1000;
  var sessao = { login: login, pessoa: pa[0] ? pa[0].id : "", nome: texto_(pr["NOME"]) || (pa[0] ? (pa[0].name || "") : ""), tipo: tipo, acessos: acessos };
  var token = assinar_({ u: login, p: sessao.pessoa, n: sessao.nome, t: tipo, a: acessos, exp: exp });
  cachePut_("acessos_" + login.toLowerCase(), { t: Date.now(), v: { tipo: tipo, acessos: acessos } }, CACHE_LONGO);
  console.log("ponte: sessão para " + login);
  return { ok: true, token: token, sessao: sessao, via: "ponte" };
}
