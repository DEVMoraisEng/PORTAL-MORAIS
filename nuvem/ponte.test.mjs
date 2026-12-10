// Ponte do login único (nuvem/src/ponte.js), sem rede: node --test nuvem/ponte.test.mjs
// Formas imitadas, medidas em 10/12/2026:
//  - chaves do Access: {keys:[{kid,kty:"RSA",alg:"RS256",use:"sig",e,n}], public_cert, public_certs}
//  - Apps Script /exec: POST -> 302 Location script.googleusercontent.com/macros/echo?... ; GET nele -> JSON
import test from "node:test";
import assert from "node:assert/strict";
import { webcrypto as wc } from "node:crypto";
import worker from "./src/index.js";
import { ponte } from "./src/ponte.js";

const HOST = "https://portal.moraisengenhariaeconstrucao.com";
const EQUIPE = "equipe-teste";
const AUD = "aud-do-portal";
const URL_AS = "https://script.google.com/macros/s/ID-TESTE/exec";
const ECHO = "https://script.googleusercontent.com/macros/echo?user_content_key=k&lib=l";
const AGORA = 1_800_000_000_000;
const segredo = Buffer.from(wc.getRandomValues(new Uint8Array(32))).toString("hex"); // gerado na hora
const b64u = (buf) => Buffer.from(buf).toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function chave(kid) {
  const k = await wc.subtle.generateKey({ name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"]);
  const jwk = await wc.subtle.exportKey("jwk", k.publicKey);
  return { kid, privada: k.privateKey, publica: { kid, kty: "RSA", alg: "RS256", use: "sig", e: jwk.e, n: jwk.n } };
}
const K1 = await chave("kid-1"), K2 = await chave("kid-2"), ESTRANHA = await chave("kid-1");

async function cracha(claims = {}, k = K1, header = {}) {
  const h = b64u(JSON.stringify({ alg: "RS256", kid: k.kid, typ: "JWT", ...header }));
  const c = b64u(JSON.stringify({ aud: [AUD], email: "Pessoa@Exemplo.com", exp: AGORA / 1000 + 3600, iat: AGORA / 1000 - 10,
    nbf: AGORA / 1000 - 10, iss: `https://${EQUIPE}.cloudflareaccess.com`, type: "app", sub: "s", ...claims }));
  const sig = await wc.subtle.sign("RSASSA-PKCS1-v1_5", k.privada, new TextEncoder().encode(h + "." + c));
  return h + "." + c + "." + b64u(sig);
}

// Dublê de rede: registra tudo, estoura no que não foi previsto.
function rede({ chaves = [K1.publica], respostaAS = { ok: true, token: "tk", sessao: { login: "pessoa", nome: "P", tipo: "GERAL", acessos: [] }, via: "ponte" },
                asLanca = false, asTexto = null } = {}) {
  const chamadas = [];
  const f = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    const metodo = (init.method || "GET").toUpperCase();
    chamadas.push({ url, metodo, corpo: init.body ?? null, redirect: init.redirect });
    if (url === `https://${EQUIPE}.cloudflareaccess.com/cdn-cgi/access/certs`) {
      return new Response(JSON.stringify({ keys: chaves, public_cert: { kid: chaves[0].kid, cert: "x" }, public_certs: [] }), { headers: { "content-type": "application/json" } });
    }
    if (url === URL_AS && metodo === "POST") {
      if (asLanca) throw new TypeError("fetch failed");
      return new Response(null, { status: 302, headers: { location: ECHO } });
    }
    if (url === ECHO && metodo === "GET") {
      return new Response(asTexto ?? JSON.stringify(respostaAS), { headers: { "content-type": "application/json; charset=utf-8" } });
    }
    throw new assert.AssertionError({ message: "rede inesperada: " + metodo + " " + url });
  };
  return { f, chamadas };
}

const ASSETS = { fetch: async (req) => new Response(new URL(req.url).pathname === "/PORTAL-MORAIS/index.html" ? "portal" : "nf",
  { status: new URL(req.url).pathname === "/PORTAL-MORAIS/index.html" ? 200 : 404 }) };
const ambiente = (r, extra = {}) => ({ PONTE_LIGADA: "sim", ACCESS_EQUIPE: EQUIPE, ACCESS_AUD: AUD, APPS_SCRIPT_URL: URL_AS,
  PONTE_SEGREDO: segredo, fetch: r.f, ASSETS, ...extra });
const pedido = (jwt, { metodo = "POST", origin = HOST, caminho = "/PORTAL-MORAIS/_ponte/sessao" } = {}) => {
  const h = new Headers();
  if (jwt) h.set("cf-access-jwt-assertion", jwt);
  if (origin) h.set("origin", origin);
  return new Request(HOST + caminho, { method: metodo, headers: h });
};
const certs = (r) => r.chamadas.filter((c) => c.url.includes("/cdn-cgi/access/certs")).length;
const aoAS = (r) => r.chamadas.filter((c) => c.url === URL_AS).length;

test("desligada: sessao responde 404 e estado {ligada:false}, sem chamar rede", async () => {
  const r = rede();
  const env = ambiente(r, { PONTE_LIGADA: "nao" });
  assert.equal((await ponte(pedido(await cracha()), env, AGORA)).status, 404);
  const e = await ponte(pedido(null, { metodo: "GET", caminho: "/PORTAL-MORAIS/_ponte/estado" }), env, AGORA);
  assert.equal(e.status, 200);
  assert.deepEqual(await e.json(), { ligada: false });
  assert.match(e.headers.get("cache-control"), /no-store/);
  assert.equal(r.chamadas.length, 0);
});

test("valor diferente de 'sim' (ou ausente) conta como desligada", async () => {
  for (const v of [undefined, "", "SIM ", "true", "1"]) {
    const r = rede();
    assert.equal((await ponte(pedido(await cracha()), ambiente(r, { PONTE_LIGADA: v }), AGORA)).status, 404, String(v));
    assert.equal(r.chamadas.length, 0);
  }
});

test("estado ligada responde {ligada:true}", async () => {
  const r = rede();
  const e = await ponte(pedido(null, { metodo: "GET", caminho: "/PORTAL-MORAIS/_ponte/estado" }), ambiente(r), AGORA);
  assert.deepEqual(await e.json(), { ligada: true });
});

test("ligada: crachá válido → 1 POST assinado ao Apps Script e 1 GET no Location; devolve a sessão sem cache", async () => {
  const r = rede();
  const resp = await ponte(pedido(await cracha()), ambiente(r), AGORA);
  assert.equal(resp.status, 200);
  assert.match(resp.headers.get("cache-control"), /no-store/);
  assert.deepEqual(await resp.json(), { ok: true, token: "tk", sessao: { login: "pessoa", nome: "P", tipo: "GERAL", acessos: [] }, via: "ponte" });
  const posts = r.chamadas.filter((c) => c.url === URL_AS);
  const gets = r.chamadas.filter((c) => c.url === ECHO);
  assert.equal(posts.length, 1);
  assert.equal(gets.length, 1);
  assert.equal(posts[0].redirect, "manual");
  const corpo = JSON.parse(posts[0].corpo);
  assert.equal(corpo.action, "sessaoPorEmail");
  assert.equal(corpo.email, "pessoa@exemplo.com");          // minúsculas, sem espaços
  assert.equal(corpo.ts, AGORA);
  const k = await wc.subtle.importKey("raw", new TextEncoder().encode(segredo), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  const esperado = b64u(await wc.subtle.sign("HMAC", k, new TextEncoder().encode("sessaoPorEmail|pessoa@exemplo.com|" + AGORA)));
  assert.equal(corpo.assinatura, esperado);
  assert.equal(Object.keys(corpo).sort().join(","), "action,assinatura,email,ts");
});

test("a resposta do Apps Script com erro passa adiante como está", async () => {
  const r = rede({ respostaAS: { ok: false, erro: "SEM_LOGIN_PARA_EMAIL" } });
  const resp = await ponte(pedido(await cracha()), ambiente(r), AGORA);
  assert.equal(resp.status, 200);
  assert.deepEqual(await resp.json(), { ok: false, erro: "SEM_LOGIN_PARA_EMAIL" });
});

for (const [nome, fazer] of [
  ["sem crachá", async () => null],
  ["assinatura de outra chave com o mesmo kid", async () => cracha({}, ESTRANHA)],
  ["aud de outra aplicação", async () => cracha({ aud: ["outra-app"] })],
  ["aud em texto de outra aplicação", async () => cracha({ aud: "outra-app" })],
  ["exp no passado", async () => cracha({ exp: AGORA / 1000 - 1 })],
  ["nbf no futuro", async () => cracha({ nbf: AGORA / 1000 + 120 })],
  ["iss de outra equipe", async () => cracha({ iss: "https://outra.cloudflareaccess.com" })],
  ["sem email", async () => cracha({ email: undefined })],
  ["email vazio", async () => cracha({ email: "  " })],
  ["alg none", async () => { const j = await cracha({}, K1, { alg: "none" }); return j; }],
  ["crachá malformado", async () => "abc.def"],
]) {
  test(`recusa ${nome} → 403 NAO_AUTORIZADO sem chamar o Apps Script`, async () => {
    const r = rede();
    const resp = await ponte(pedido(await fazer()), ambiente(r), AGORA);
    assert.equal(resp.status, 403);
    assert.deepEqual(await resp.json(), { ok: false, erro: "NAO_AUTORIZADO" });
    assert.equal(aoAS(r), 0);
  });
}

test("recusa Origin diferente ou ausente → 403 sem rede", async () => {
  for (const origin of ["https://devmoraiseng.github.io", "https://portal.moraisengenhariaeconstrucao.com.mal.com", null]) {
    const r = rede();
    const resp = await ponte(pedido(await cracha(), { origin }), ambiente(r), AGORA);
    assert.equal(resp.status, 403, String(origin));
    assert.equal(r.chamadas.length, 0);
  }
});

test("kid desconhecido busca as chaves de novo uma vez (troca de chave da Cloudflare)", async () => {
  const r1 = rede({ chaves: [K1.publica] });
  const env1 = ambiente(r1, { ACCESS_EQUIPE: "equipe-kid" });
  // equipe própria para não herdar cache de outros testes
  const certsUrl = `https://equipe-kid.cloudflareaccess.com/cdn-cgi/access/certs`;
  let vez = 0;
  const chamadas = [];
  const f = async (input, init = {}) => {
    const url = typeof input === "string" ? input : input.url;
    chamadas.push(url);
    if (url === certsUrl) { vez++; return new Response(JSON.stringify({ keys: vez === 1 ? [K1.publica] : [K1.publica, K2.publica] })); }
    return r1.f(input, init);
  };
  const env = { ...env1, fetch: f };
  const ok1 = await ponte(pedido(await cracha({ iss: "https://equipe-kid.cloudflareaccess.com" })), env, AGORA);
  assert.equal(ok1.status, 200);
  const ok2 = await ponte(pedido(await cracha({ iss: "https://equipe-kid.cloudflareaccess.com" }, K2)), env, AGORA);
  assert.equal(ok2.status, 200);
  assert.equal(chamadas.filter((u) => u === certsUrl).length, 2);
  const ruim = await ponte(pedido(await cracha({ iss: "https://equipe-kid.cloudflareaccess.com" }, { ...K2, kid: "kid-9" })), env, AGORA);
  assert.equal(ruim.status, 403);
  assert.equal(chamadas.filter((u) => u === certsUrl).length, 3);   // uma busca a mais, e só uma
});

test("GET em _ponte/sessao → 405", async () => {
  const r = rede();
  assert.equal((await ponte(pedido(await cracha(), { metodo: "GET" }), ambiente(r), AGORA)).status, 405);
  assert.equal(r.chamadas.length, 0);
});

test("Apps Script fora (rede lança) → 502 BACKEND_OCUPADO", async () => {
  const r = rede({ asLanca: true });
  const resp = await ponte(pedido(await cracha()), ambiente(r), AGORA);
  assert.equal(resp.status, 502);
  assert.deepEqual(await resp.json(), { ok: false, erro: "BACKEND_OCUPADO" });
});

test("Apps Script devolve página (não JSON) → 502 BACKEND_OCUPADO", async () => {
  const r = rede({ asTexto: "<html>login do Google</html>" });
  const resp = await ponte(pedido(await cracha()), ambiente(r), AGORA);
  assert.equal(resp.status, 502);
  assert.deepEqual(await resp.json(), { ok: false, erro: "BACKEND_OCUPADO" });
});

test("ligada sem PONTE_SEGREDO ou sem ACCESS_AUD → 503 e sem rede", async () => {
  for (const extra of [{ PONTE_SEGREDO: undefined }, { ACCESS_AUD: "" }]) {
    const r = rede();
    const resp = await ponte(pedido(await cracha()), ambiente(r, extra), AGORA);
    assert.equal(resp.status, 503);
    assert.equal(r.chamadas.length, 0);
  }
});

test("o resto do Worker não muda e a ponte passa pelo index.js", async () => {
  const r = rede();
  const env = ambiente(r);
  assert.equal(await (await worker.fetch(new Request(HOST + "/PORTAL-MORAIS/"), env)).text(), "portal");
  assert.equal((await worker.fetch(new Request(HOST + "/PORTAL-MORAIS"), env)).status, 302);
  const e = await worker.fetch(new Request(HOST + "/PORTAL-MORAIS/_ponte/estado"), env);
  assert.deepEqual(await e.json(), { ligada: true });
  assert.equal(ponte(new Request(HOST + "/PORTAL-MORAIS/index.html"), env, AGORA) instanceof Promise, true);
  assert.equal(await ponte(new Request(HOST + "/PORTAL-MORAIS/index.html"), env, AGORA), null);
});

test("nada de e-mail, token ou segredo no console", async () => {
  const linhas = [];
  const orig = { log: console.log, error: console.error, warn: console.warn };
  console.log = console.error = console.warn = (...a) => linhas.push(a.map(String).join(" "));
  try {
    await ponte(pedido(await cracha()), ambiente(rede()), AGORA);
    await ponte(pedido(await cracha({ aud: ["x"] })), ambiente(rede()), AGORA);
    await ponte(pedido(await cracha()), ambiente(rede({ asLanca: true })), AGORA);
  } finally { Object.assign(console, orig); }
  const vazou = linhas.some((l) => /exemplo\.com/i.test(l) || l.includes("tk") && l.includes("token") || l.includes(segredo));
  assert.equal(vazou, false);
});
