# -*- coding: utf-8 -*-
"""Portal lê do banco (Worker portal-api) quando a chave da TELA mandar — molde das RAS.

lerEstatico(arquivo, chaveCache) do app.js:
  - fora de portal.moraisengenhariaeconstrucao.com: SÓ o dist/, /api nunca é chamado;
  - no endereço novo, para arquivo que tem conversor (BANCO_DIST): GET /api/portal/<tela>/modo
    (token no cabeçalho X-Sessao, nunca na URL), uma vez por carregamento;
    usarNovo=true -> lê a rota do banco e monta o MESMO formato do dist/;
    qualquer outra resposta, erro ou formato estranho -> dist/ (e daí o cache, como sempre).
  - com a chave em "antigo" o resultado é idêntico ao do app.js de antes (comparado com a versão da main).

Roda o app.js inteiro no Node (vm) com navegador e fetch de mentira. Sem Node, pula.
"""
import json
import pathlib
import re
import time
import shutil
import subprocess

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
APP = RAIZ / "app.js"
FIX = RAIZ / "tests" / "fixtures" / "portal_banco"
NODE = shutil.which("node")
GIT = shutil.which("git")
BASE_ANTES = "1844016"   # main antes desta mudança (Merge PR #408)

NOVO = "portal.moraisengenhariaeconstrucao.com"
ANTIGO = "devmoraiseng" + ".github.io"

pytestmark = pytest.mark.skipif(not NODE, reason="sem Node para rodar o app.js")

HARNESS = r"""
const vm = require("vm"), fs = require("fs");
const E = JSON.parse(fs.readFileSync(0, "utf8"));
function armazem(ini){ const m = Object.assign({}, ini || {});
  return { getItem: k => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); }, removeItem: k => { delete m[k]; },
           key: i => Object.keys(m)[i] ?? null, get length(){ return Object.keys(m).length; }, __m: m }; }
// objeto "qualquer coisa": aceita qualquer propriedade e chamada (DOM das IIFEs do app.js)
function qq(){ const f = function(){ return p; }; const p = new Proxy(f, {
  get: (t, k) => k === Symbol.toPrimitive ? (() => "") : (k === "then" ? undefined : p),
  apply: () => p, construct: () => p, has: () => true }); return p; }
const local = armazem(E.local), sess = armazem({});
// relógio fixo (E.agora, ms) para as contas que dependem da data (portal.json)
const Data = E.agora == null ? Date : class extends Date {
  constructor(...a){ if (a.length) super(...a); else super(E.agora); }
  static now(){ return E.agora; }
};
const pedidos = [];
function resposta(v){
  if (v === "rede") throw new Error("sem rede");
  if (v === undefined || v === null) return { ok: false, status: 404, type: "basic", json: async () => ({}) };
  if (v && v.__status) return { ok: false, status: v.__status, type: "basic", json: async () => (v.corpo || {}) };
  if (v === "redirect") return { ok: false, status: 0, type: "opaqueredirect", json: async () => { throw new Error("x"); } };
  if (v === "nao-json") return { ok: true, status: 200, type: "basic", json: async () => { throw new SyntaxError("x"); } };
  return { ok: true, status: 200, type: "basic", json: async () => JSON.parse(JSON.stringify(v)) };
}
const ctx = {
  location: { pathname: E.pathname, protocol: "https:", hostname: E.host, href: "", reload(){} },
  localStorage: local, sessionStorage: sess, navigator: { onLine: true },
  document: qq(), console: { log(){}, warn(){}, error(){}, info(){} },
  setTimeout: () => 0, clearTimeout: () => {}, setInterval: () => 0, clearInterval: () => {},
  AbortController, URL, URLSearchParams, Date: Data, JSON, Promise, Math, encodeURIComponent, decodeURIComponent,
  matchMedia: () => ({ matches: false }), MutationObserver: function(){ this.observe = () => {}; },
  requestAnimationFrame: () => 0, IntersectionObserver: function(){ this.observe = () => {}; }, confirm: () => false, alert: () => {}, CustomEvent: function(){},
  atob: s => Buffer.from(s, "base64").toString("binary"), btoa: s => Buffer.from(s, "binary").toString("base64"),
  fetch: async (url, op) => {
    const h = (op && op.headers) || {};
    const u = String(url);
    pedidos.push({ url: u, sessao: h["X-Sessao"] || null });
    const chave = u.startsWith("dist/") ? u.split("?")[0] : u;
    if (!(chave in E.rotas)) return resposta(undefined);
    return resposta(E.rotas[chave]);
  },
};
ctx.window = new Proxy(ctx, { get: (t, k) => (k in t ? t[k] : (k === "addEventListener" || k === "dispatchEvent" ? () => {} : undefined)),
                              set: (t, k, v) => { t[k] = v; return true; } });
ctx.self = ctx.window;
vm.createContext(ctx);
let src = fs.readFileSync(E.app, "utf8");
src += "\n;globalThis.__T = { lerEstatico, documentosDoBanco: (typeof documentosDoBanco === 'function' ? documentosDoBanco : null)," +
       " conversorDist: (typeof conversorDist === 'function' ? conversorDist : null) };";
vm.runInContext(src, ctx, { filename: "app.js" });
const T = ctx.__T;
(async () => {
  const out = { lidos: [] };
  if (E.converte) {
    if (!T.documentosDoBanco) out.convertido = { __sem_funcao: true };
    else { try { out.convertido = T.documentosDoBanco(E.converter); } catch (e) { out.convertido = null; out.recusa = String(e && e.message || e); } }
  }
  if (E.dist) {
    const c = T.conversorDist ? T.conversorDist(E.dist) : null;
    if (!c) out.dist = { __sem_conversor: true };
    else { try { out.dist = c.montar(...E.respostas); } catch (e) { out.dist = null; out.recusa = String(e && e.message || e); } }
  }
  for (const [arq, ch] of (E.ler || [])) {
    try { out.lidos.push(await T.lerEstatico(arq, ch)); }
    catch (e) { out.lidos.push({ __erro: String(e && e.message || e) }); }
  }
  out.pedidos = pedidos;
  out.cache = Object.fromEntries(Object.entries(local.__m).filter(([k]) => k.startsWith("morais_cache_v2_"))
                .map(([k, v]) => { const o = JSON.parse(v); return [k, o.v]; }));
  process.stdout.write(JSON.stringify(out));
})().catch(e => { process.stderr.write(String(e && e.stack || e)); process.exit(3); });
"""


def token(tipo="GERAL"):
    import base64
    p = {"u": "fulano.teste", "t": tipo, "a": ["VENDAS"], "exp": 4102444800000}
    return base64.urlsafe_b64encode(json.dumps(p).encode()).decode().rstrip("=") + ".assinatura-de-teste"


TOK = token()


# a faxina do app.js apaga as cópias se a versão dos dados mudou: usa a versão do próprio arquivo
DADOS_VERSAO = re.search(r'^const DADOS_VERSAO = "([^"]+)";', APP.read_text(encoding="utf-8"), re.M).group(1)


def sessao_local():
    return {"morais_sessao": json.dumps({"token": TOK, "login": "fulano.teste", "tipo": "GERAL", "acessos": ["VENDAS"]}),
            "morais_dados_versao": DADOS_VERSAO}


_NADA = object()


def rodar(host, rotas, ler=(("vendas.json", "vendas"),), pathname="/vendas.html", local=None, app=None, converter=_NADA,
          dist=None, respostas=(), agora=None):
    if local is None:
        local = sessao_local()
    entrada = {"app": str(app or APP), "host": host, "pathname": pathname, "rotas": rotas,
               "ler": [list(x) for x in ler], "local": local,
               "converte": converter is not _NADA, "converter": None if converter is _NADA else converter,
               "dist": dist, "respostas": list(respostas), "agora": agora}
    r = subprocess.run([NODE, "-e", HARNESS], input=json.dumps(entrada), capture_output=True,
                       text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-600:]
    return json.loads(r.stdout)


def urls(r):
    return [p["url"].split("?")[0] for p in r["pedidos"]]


def api(r):
    return [u for u in urls(r) if u.startswith("/api/")]


DIST_VENDAS = {"ok": True, "total": 1, "vendas": [{"id": "arq-1", "valores": {"REF": "TB1"}}], "ocultas": ["CPF"],
               "updated_at": "2026-12-10T10:00:00"}
BANCO_VENDAS = {"ok": True, "total": 1, "vendas": [{"id": "banco-1", "valores": {"REF": "TB1"}}], "ocultas": ["CPF"],
                "updated_at": "2026-12-10T10:05:00"}
MODO = "/api/portal/vendas/modo"
LIGADO = {"modo": "teste", "usarNovo": True}
DESLIGADO = {"modo": "antigo", "usarNovo": False}


# ---------------------------------------------------------------- chave em "antigo" = igual a antes
@pytest.fixture(scope="module")
def app_antes(tmp_path_factory):
    if not GIT:
        pytest.skip("sem git para ler o app.js de antes")
    r = subprocess.run([GIT, "-C", str(RAIZ), "show", f"{BASE_ANTES}:app.js"], capture_output=True)
    if r.returncode != 0:
        pytest.skip("commit de antes indisponível neste clone")
    p = tmp_path_factory.mktemp("antes") / "app.js"
    p.write_bytes(r.stdout)
    return p


CENARIOS_ANTIGO = {
    "dist ok": {"dist/vendas.json": DIST_VENDAS, "dist/documentos.json": {"ok": True, "docs": {}},
                "dist/schema.json": {"ok": True, "campos": []}, "dist/ligacoes.json": {"ok": True, "ligacoes": []},
                "dist/mapa_vendas.json": {"ok": True, "rows": []}, "dist/docs.json": {"ok": True, "obras": []},
                "dist/pos_obra.json": {"ok": True, "obras": []}, "dist/pos_obra/" + "ab" * 16 + ".json": {"ok": True}},
    "dist 404 sem cache": {},
    "sem rede": {"dist/vendas.json": "rede"},
    "login vencido": {"dist/vendas.json": "redirect"},
}


@pytest.mark.parametrize("host", [ANTIGO, NOVO])
@pytest.mark.parametrize("nome", list(CENARIOS_ANTIGO))
def test_chave_antigo_resultado_identico_ao_app_de_antes(app_antes, host, nome):
    rotas = dict(CENARIOS_ANTIGO[nome])
    rotas[MODO] = DESLIGADO
    ler = (("vendas.json", "vendas"), ("documentos.json", "documentos"), ("schema.json", "schema"),
           ("ligacoes.json", "ligacoes"), ("mapa_vendas.json", "mapa_vendas"), ("docs.json", "docs"),
           ("pos_obra.json", "pos_obra_dist"), ("pos_obra/" + "ab" * 16 + ".json", "pos_obra_obra"))
    agora = rodar(host, rotas, ler=ler)
    antes = rodar(host, rotas, ler=ler, app=app_antes)
    assert agora["lidos"] == antes["lidos"]
    assert agora["cache"] == antes["cache"]
    # os pedidos ao dist/ são os mesmos; a única diferença permitida é a pergunta do modo no endereço novo
    assert [u for u in urls(agora) if not u.startswith("/api/")] == urls(antes)
    assert api(agora) == ([MODO] if host == NOVO else [])


def test_cache_cai_igual_ao_de_antes_quando_o_dist_falha(app_antes):
    cache = {"morais_cache_v2_vendas": json.dumps({"t": int(time.time() * 1000) - 60_000, "v": DIST_VENDAS})}
    local = {**sessao_local(), **cache}
    rotas = {"dist/vendas.json": {"__status": 500}, MODO: LIGADO, "/api/vendas/dados": {"__status": 503}}
    agora = rodar(NOVO, rotas, local=local)
    antes = rodar(NOVO, rotas, local=local, app=app_antes)
    assert agora["lidos"] == antes["lidos"]
    assert agora["lidos"][0]["offline"] is True and agora["lidos"][0]["vendas"][0]["id"] == "arq-1"


def test_endereco_antigo_nunca_chama_api_nem_com_chave_ligada():
    r = rodar(ANTIGO, {"dist/vendas.json": DIST_VENDAS, MODO: LIGADO, "/api/vendas/dados": BANCO_VENDAS})
    assert api(r) == []
    assert r["lidos"][0]["vendas"][0]["id"] == "arq-1"


# ---------------------------------------------------------------- chave ligada
def test_chave_ligada_le_do_banco_sem_tocar_no_dist_e_guarda_no_cache():
    r = rodar(NOVO, {"dist/vendas.json": DIST_VENDAS, MODO: LIGADO, "/api/vendas/dados": BANCO_VENDAS})
    assert urls(r) == [MODO, "/api/vendas/dados"]
    assert r["lidos"][0] == {"online": True, **BANCO_VENDAS}
    assert r["cache"]["morais_cache_v2_vendas"] == BANCO_VENDAS
    # token só no cabeçalho
    assert all(p["sessao"] == TOK for p in r["pedidos"])
    assert all(TOK not in p["url"] for p in r["pedidos"])


@pytest.mark.parametrize("falha", [{"__status": 500}, "nao-json", "rede", {"ok": False, "erro": "x"},
                                   {"ok": True, "vendas": "nao-lista"}, "redirect"])
def test_banco_com_problema_cai_no_dist(falha):
    r = rodar(NOVO, {"dist/vendas.json": DIST_VENDAS, MODO: LIGADO, "/api/vendas/dados": falha})
    assert r["lidos"][0] == {"online": True, **DIST_VENDAS}
    assert urls(r)[-1] == "dist/vendas.json"


@pytest.mark.parametrize("modo", [DESLIGADO, {"modo": "teste", "usarNovo": False}, {"modo": "novo"},
                                  {"modo": "novo", "usarNovo": "true"}, {"__status": 500}, "nao-json", "rede"])
def test_modo_sem_usarNovo_true_le_o_dist(modo):
    r = rodar(NOVO, {"dist/vendas.json": DIST_VENDAS, MODO: modo, "/api/vendas/dados": BANCO_VENDAS})
    assert "/api/vendas/dados" not in urls(r)
    assert r["lidos"][0]["vendas"][0]["id"] == "arq-1"


def test_modo_perguntado_uma_vez_por_carregamento_e_pela_tela_certa():
    ler = (("vendas.json", "vendas_lig"), ("vendas.json", "vendas_lig"))
    r = rodar(NOVO, {"/api/portal/ligacoes/modo": LIGADO, "/api/vendas/dados": BANCO_VENDAS},
              ler=ler, pathname="/ligacoes.html")
    assert api(r) == ["/api/portal/ligacoes/modo", "/api/vendas/dados", "/api/vendas/dados"]


@pytest.mark.parametrize("arq", ["data_vendas.json", "obras.json", "pos_obra/nao-e-id.json", "pos_obra/" + "AB" * 16 + ".json"])
def test_arquivo_sem_conversor_nao_pergunta_o_modo(arq):
    r = rodar(NOVO, {"dist/" + arq: {"ok": True, "campos": []}, MODO: LIGADO}, ler=((arq, "x"),))
    assert api(r) == []
    assert r["lidos"][0] == {"online": True, "ok": True, "campos": []}


def test_sem_sessao_nao_chama_api():
    r = rodar(NOVO, {"dist/vendas.json": DIST_VENDAS, MODO: LIGADO, "/api/vendas/dados": BANCO_VENDAS}, local={})
    assert api(r) == []
    assert r["lidos"][0]["vendas"][0]["id"] == "arq-1"


def test_raiz_do_site_e_a_tela_index():
    r = rodar(NOVO, {"/api/portal/index/modo": DESLIGADO, "dist/vendas.json": DIST_VENDAS}, pathname="/")
    assert api(r) == ["/api/portal/index/modo"]


# ---------------------------------------------------------------- equivalência documentos.json
def _documentos_do_python(monkeypatch, tmp_path):
    """Roda o fetch_vendas.main() de verdade com a API do Notion falsa servindo o fixture cru."""
    import fetch_vendas as fv
    cru = json.loads((FIX / "documentos_notion.json").read_text(encoding="utf-8"))

    def api_falsa(method, path, body=None, tentativas=4):
        if path == f"/databases/{fv.DB_DOCS}":
            return {"properties": cru["schema"]}
        if path == f"/databases/{fv.DB_DOCS}/query":
            return {"results": cru["paginas"], "has_more": False}
        if path.startswith("/databases/") and path.endswith("/query"):
            return {"results": [], "has_more": False}
        if path.startswith("/databases/"):
            return {"properties": {}}
        return {"results": [], "has_more": False}

    monkeypatch.setattr(fv, "api", api_falsa)
    monkeypatch.setattr(fv, "TOKEN", "falso")
    monkeypatch.setattr(fv, "SAIDA", str(tmp_path))
    monkeypatch.delenv("TIPOS_CASA_DB_ID", raising=False)
    fv.main()
    return json.loads((tmp_path / "documentos.json").read_text(encoding="utf-8"))


def _resposta_do_banco():
    return json.loads((FIX / "documentos_api_base.json").read_text(encoding="utf-8"))["resposta"]


def test_documentos_do_banco_tem_a_mesma_estrutura_do_dist(monkeypatch, tmp_path):
    py = _documentos_do_python(monkeypatch, tmp_path)
    assert py["ok"] is True and len(py["lista"]) == 4 and py["total"] == 3      # o fixture alcança as regras
    js = rodar(NOVO, {}, ler=(), converter=_resposta_do_banco())["convertido"]
    assert js.get("__sem_funcao") is None, "documentosDoBanco não existe no app.js"
    assert js["updated_at"] == "2026-12-10T13:04:05"          # UTC sem fuso, como o time.gmtime do gerador
    py.pop("updated_at"), js.pop("updated_at")
    assert js == py


def test_documentos_fixture_do_banco_bate_com_o_cru():
    """O fixture do banco foi gerado do cru: mesmos ids, e só o piso (CPF/CNPJ) some."""
    cru = json.loads((FIX / "documentos_notion.json").read_text(encoding="utf-8"))
    b = _resposta_do_banco()
    assert [p["id"] for p in b["paginas"]] == [p["id"] for p in cru["paginas"]]
    for pb, pc in zip(b["paginas"], cru["paginas"]):
        # CPF/CNPJ pelo cadastro e pelo piso; ANEXOS (files) pelo cadastro, como o OCULTAR_ANEXOS do fetch
        assert set(pc["properties"]) - set(pb["props"]) == {"CPF/CNPJ", "ANEXOS"}


@pytest.mark.parametrize("ruim", [None, {}, {"ok": False}, {"ok": True, "paginas": "x"},
                                  {"ok": True, "paginas": [], "ultima_varredura": None},
                                  {"ok": True, "paginas": [], "ultima_varredura": "lixo"}])
def test_documentos_resposta_estranha_e_recusada(ruim):
    r = rodar(NOVO, {}, ler=(), converter=ruim)
    # recusa = exceção dentro do conversor (o lerEstatico então cai no dist/)
    assert r["convertido"] is None and r.get("recusa")


def test_documentos_banco_ligado_no_vendas_html():
    b = _resposta_do_banco()
    r = rodar(NOVO, {MODO: LIGADO, "/api/base/documentos": b, "dist/documentos.json": {"ok": True, "docs": {"X": {}}}},
              ler=(("documentos.json", "documentos"),))
    assert urls(r) == [MODO, "/api/base/documentos"]
    assert r["lidos"][0]["ok"] is True and "TB 18 QD 49 LT 31" in r["lidos"][0]["docs"]


# ---------------------------------------------------------------- SQL de cadastro (não aplicado)
def test_sql_cadastra_cada_base_do_banco_dist_inativa_e_sem_senha():
    sql = (RAIZ / "supabase" / "portal_base_leitura.sql").read_text(encoding="utf-8")
    src = APP.read_text(encoding="utf-8")
    bloco = re.search(r"const BANCO_DIST = \{(.*?)\n\};", src, re.S).group(1)
    apelidos = re.findall(r'"/api/base/([a-z0-9_-]+)"', bloco)
    assert sorted(set(apelidos)) == ["docs", "docs_atv", "documentos", "ligacoes", "metas", "pos_obra", "pos_obra_atv",
                                     "tipos_casa", "vendas"]
    inserts = re.findall(r"insert into portal_api\.base_leitura.*?on conflict \(apelido\) do nothing;", sql, re.S)
    assert len(inserts) == len(set(apelidos))
    cadastrados = [re.search(r"select '([a-z0-9_-]+)',", ins).group(1) for ins in inserts]
    assert sorted(cadastrados) == sorted(set(apelidos))
    for ap, ins in zip(cadastrados, inserts):
        corpo = re.sub(r"--[^\n]*", "", ins)
        assert re.search(r",\s*false\b", corpo) and not re.search(r"\btrue\b", corpo), f"{ap} entra inativo"
        assert "'SENHA'" in ins, ap
        # anexo fica oculto onde o dist/ oculta; no Pós Obra o dist/ publica o NOME do anexo
        # (METAS não tem anexo nem nada além de ANO e metas)
        assert ("= 'files'" in ins) == (ap not in ("pos_obra", "pos_obra_atv", "metas")), ap
    assert "set ativo = true" not in re.sub(r"--.*", "", sql), "ligar é manual, fora deste arquivo"


# ---------------------------------------------------------------- service worker: dado do banco é vivo, como o dist/
SW_HARNESS = r"""
const vm = require("vm"), fs = require("fs");
const E = JSON.parse(fs.readFileSync(0, "utf8"));
const ouvintes = {};
const self = { location: { origin: "https://" + E.host }, addEventListener: (t, f) => { ouvintes[t] = f; },
               clients: { claim(){}, matchAll: async () => [] }, skipWaiting(){} };
const ctx = { self, caches: { open: async () => ({ put(){}, addAll: async () => {} }), match: async () => null, keys: async () => [] },
              fetch: async () => ({ ok: true, type: "basic" }), Request: function(r){ return r; }, Response: { error: () => null },
              URL, Promise, console };
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(E.sw, "utf8"), ctx, { filename: "sw.js" });
const out = {};
for (const caminho of E.caminhos) {
  let respondeu = false;
  ouvintes.fetch({ request: { method: "GET", url: "https://" + E.host + caminho, mode: "cors" },
                   respondWith: () => { respondeu = true; } });
  out[caminho] = respondeu;
}
process.stdout.write(JSON.stringify(out));
"""


def test_service_worker_nao_guarda_nem_serve_copia_das_rotas_do_banco():
    caminhos = ["/api/portal/vendas/modo", "/api/vendas/dados", "/api/base/documentos", "/app.js", "/dist/vendas.json"]
    entrada = {"sw": str(RAIZ / "sw.js"), "host": NOVO, "caminhos": caminhos}
    r = subprocess.run([NODE, "-e", SW_HARNESS], input=json.dumps(entrada), capture_output=True,
                       text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-600:]
    out = json.loads(r.stdout)
    # rede direto (sem cópia no Cache Storage e sem resposta velha fingindo estar online), como o dist/
    assert out == {"/api/portal/vendas/modo": False, "/api/vendas/dados": False, "/api/base/documentos": False,
                   "/app.js": True, "/dist/vendas.json": False}
