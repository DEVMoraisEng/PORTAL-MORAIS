// Ponte do login único (desenho: docs/superpowers/specs/2026-12-10-login-unico-design.md).
// O Cloudflare Access já conferiu a pessoa (Cognito: e-mail + senha + código). Aqui o Worker confere
// o crachá do Access (RS256) e pede ao Apps Script um morais_sessao para o e-mail dele.
// Interruptor: vars.PONTE_LIGADA === "sim". Desligada, /_ponte/sessao não existe (404).
// Nunca grava e-mail, token nem segredo em log.

const PREFIXO = "/PORTAL-MORAIS/_ponte/";
const ORIGEM_PORTAL = "https://portal.moraisengenhariaeconstrucao.com";
const FOLGA_NBF_S = 30;                      // relógio do Access um pouco à frente
const chavesPorEquipe = new Map();           // equipe -> Map(kid -> CryptoKey)

const txt = new TextEncoder();
const b64u = (buf) => btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
function deB64u(s) {
  const t = s.replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(t + "===".slice((t.length + 3) % 4));
  return Uint8Array.from(bin, (c) => c.charCodeAt(0));
}

function resposta(obj, status = 200) {
  return new Response(JSON.stringify(obj), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store" },
  });
}
const negado = () => resposta({ ok: false, erro: "NAO_AUTORIZADO" }, 403);

async function buscarChaves(equipe, f) {
  const r = await f(`https://${equipe}.cloudflareaccess.com/cdn-cgi/access/certs`, { method: "GET" });
  const corpo = await r.json();
  const mapa = new Map();
  for (const k of corpo.keys || []) {
    if (k.kty !== "RSA" || !k.kid) continue;
    mapa.set(k.kid, await crypto.subtle.importKey("jwk", { kty: "RSA", e: k.e, n: k.n, alg: "RS256", ext: true },
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["verify"]));
  }
  chavesPorEquipe.set(equipe, mapa);
  return mapa;
}

async function chaveDo(kid, equipe, f) {
  let mapa = chavesPorEquipe.get(equipe);
  if (mapa && mapa.has(kid)) return mapa.get(kid);
  mapa = await buscarChaves(equipe, f);       // kid novo: a Cloudflare troca as chaves de tempos em tempos
  return mapa.get(kid) || null;
}

// Devolve o e-mail (minúsculas, sem espaços) se o crachá é deste app, desta equipe e está valendo; senão null.
async function emailDoCracha(jwt, env, agora, f) {
  if (!jwt) return null;
  const partes = jwt.split(".");
  if (partes.length !== 3) return null;
  let cab, dados;
  try {
    cab = JSON.parse(new TextDecoder().decode(deB64u(partes[0])));
    dados = JSON.parse(new TextDecoder().decode(deB64u(partes[1])));
  } catch { return null; }
  if (cab.alg !== "RS256" || typeof cab.kid !== "string") return null;
  const chave = await chaveDo(cab.kid, env.ACCESS_EQUIPE, f);
  if (!chave) return null;
  const valida = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", chave, deB64u(partes[2]), txt.encode(partes[0] + "." + partes[1]));
  if (!valida) return null;
  const s = agora / 1000;
  if (dados.iss !== `https://${env.ACCESS_EQUIPE}.cloudflareaccess.com`) return null;
  const auds = Array.isArray(dados.aud) ? dados.aud : [dados.aud];
  if (!auds.includes(env.ACCESS_AUD)) return null;
  if (typeof dados.exp !== "number" || dados.exp <= s) return null;
  if (typeof dados.nbf === "number" && dados.nbf > s + FOLGA_NBF_S) return null;
  const email = String(dados.email || "").trim().toLowerCase();
  return email || null;
}

async function assinar(segredo, texto) {
  const k = await crypto.subtle.importKey("raw", txt.encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64u(await crypto.subtle.sign("HMAC", k, txt.encode(texto)));
}

// Apps Script /exec: POST responde 302 para script.googleusercontent.com, e o JSON vem no GET (medido em 10/12/2026).
async function pedirSessao(email, env, agora, f) {
  const ts = agora;
  const corpo = { action: "sessaoPorEmail", email, ts, assinatura: await assinar(env.PONTE_SEGREDO, `sessaoPorEmail|${email}|${ts}`) };
  let r = await f(env.APPS_SCRIPT_URL, {
    method: "POST", headers: { "content-type": "text/plain;charset=utf-8" }, body: JSON.stringify(corpo), redirect: "manual",
  });
  const destino = r.headers.get("location");
  if (r.status >= 300 && r.status < 400 && destino) r = await f(destino, { method: "GET", redirect: "manual" });
  const obj = JSON.parse(await r.text());
  if (!obj || typeof obj !== "object" || typeof obj.ok !== "boolean") throw new Error("resposta sem ok");
  return obj;
}

export async function ponte(req, env, agora = Date.now()) {
  const u = new URL(req.url);
  if (!u.pathname.startsWith(PREFIXO)) return null;
  const ligada = env.PONTE_LIGADA === "sim";
  const rota = u.pathname.slice(PREFIXO.length);
  if (rota === "estado") return resposta({ ligada });
  if (rota !== "sessao" || !ligada) return resposta({ ok: false, erro: "NAO_ENCONTRADO" }, 404);
  if (req.method !== "POST") return resposta({ ok: false, erro: "METODO" }, 405);
  if (!env.PONTE_SEGREDO || !env.ACCESS_AUD || !env.ACCESS_EQUIPE || !env.APPS_SCRIPT_URL) {
    console.error("ponte: ligada sem configuração completa");
    return resposta({ ok: false, erro: "PONTE_SEM_CONFIG" }, 503);
  }
  if (req.headers.get("origin") !== ORIGEM_PORTAL) return negado();
  const f = env.fetch || fetch;
  let email;
  try { email = await emailDoCracha(req.headers.get("cf-access-jwt-assertion"), env, agora, f); }
  catch { email = null; }
  if (!email) return negado();
  try {
    return resposta(await pedirSessao(email, env, agora, f));
  } catch {
    console.error("ponte: Apps Script não respondeu JSON");
    return resposta({ ok: false, erro: "BACKEND_OCUPADO" }, 502);
  }
}
