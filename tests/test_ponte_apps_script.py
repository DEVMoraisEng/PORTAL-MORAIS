# -*- coding: utf-8 -*-
"""Login único — ação sessaoPorEmail do Apps Script (apps-script/PonteCloudflare.gs).

O .gs roda no Node (vm) com um Notion falso e um Utilities falso que imita o do Google:
computeHmacSha256Signature devolve bytes COM SINAL (-128..127) e base64EncodeWebSafe devolve
o texto COM '=' no fim. O Worker manda a assinatura SEM '='. As funções titulo_, texto_ e
assinar_ do harness são cópias fiéis do Código.js publicado. O teste de paridade com o login_ lê
o Código.js publicado (_worktrees/nuvem/apps-script-copia/PORTAL-LEITURA/Código.js) e é pulado
se a cópia não existir. Sem Node, tudo é pulado. Nenhum segredo real: os valores nascem aqui.
"""
import base64
import hashlib
import hmac
import json
import os
import pathlib
import re
import secrets
import shutil
import subprocess

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
GS = RAIZ / "apps-script" / "PonteCloudflare.gs"
NODE = shutil.which("node")
PUBLICADO = pathlib.Path(os.environ.get(
    "CODIGO_PUBLICADO",
    RAIZ.parent / "apps-script-copia" / "PORTAL-LEITURA" / "Código.js"))
LINHA_HANDLE = ('    if (action === "sessaoPorEmail" && typeof ponteSessaoPorEmail_ === "function") '
                'return out_(ponteSessaoPorEmail_(p));')

pytestmark = pytest.mark.skipif(not NODE, reason="sem Node para rodar o .gs")

SEGREDO = secrets.token_hex(32)           # gerado na hora; nunca impresso
SEGREDO_SESSAO = secrets.token_hex(32)
AGORA = 1_800_000_000_000
DB = "3bac5ab5-32d3-80d4-968d-f15d5357f462"

HARNESS = r"""
const vm = require("vm"), fs = require("fs"), crypto = require("crypto");
const e = JSON.parse(fs.readFileSync(0, "utf8"));
const logs = [], chamadas = [];
const comSinal = (buf) => Array.from(buf, (b) => (b > 127 ? b - 256 : b));
const deSinal = (arr) => Buffer.from(arr.map((b) => b & 255));
const Utilities = {
  computeHmacSha256Signature: (valor, chave) => comSinal(crypto.createHmac("sha256", Buffer.from(String(chave), "utf8")).update(Buffer.from(String(valor), "utf8")).digest()),
  base64EncodeWebSafe: (x) => (typeof x === "string" ? Buffer.from(x, "utf8") : deSinal(x)).toString("base64").replace(/\+/g, "-").replace(/\//g, "_"),
  base64DecodeWebSafe: (s) => comSinal(Buffer.from(String(s).replace(/-/g, "+").replace(/_/g, "/"), "base64")),
  newBlob: (x) => ({ getBytes: () => comSinal(Buffer.from(String(x), "utf8")),
                     getDataAsString: () => deSinal(x).toString("utf8") }),
};
const ctx = {
  console: { log: (...a) => logs.push(a.join(" ")), error: (...a) => logs.push(a.join(" ")), warn: (...a) => logs.push(a.join(" ")) },
  Utilities, JSON,
  CONFIG: { DB: { LOGINS: "3bac5ab532d380d4968df15d5357f462" }, SESSION_HORAS: 720, HASH_SENHAS: false, MAX_TENTATIVAS: 5 },
  CACHE_LONGO: 6 * 3600,
  prop_: (n) => { chamadas.push({ prop: n }); const v = (e.props || {})[n]; return v ? String(v).trim() : v; },
  segredo_: () => e.segredoSessao,
  cachePut_: (k, v, s) => chamadas.push({ cachePut: k, s }),
  tentativas_: () => 0, registrarFalha_: () => 1, limparFalhas_: () => {},
  queryAll_: (db, q) => { chamadas.push({ queryAll: db }); if (e.notionLanca) throw new Error("Notion 502"); return JSON.parse(JSON.stringify(e.linhas)); },
  notion_: () => { throw new Error("notion_ não deveria ser chamado"); },
  titulo_: function (p) { return p && p.title ? p.title.map(function (c) { return c.plain_text; }).join("") : ""; },
  texto_: function (p) { return p && p.rich_text ? p.rich_text.map(function (c) { return c.plain_text; }).join("") : ""; },
};
ctx.loginsRows_ = (l) => ctx.queryAll_(ctx.CONFIG.DB.LOGINS, {});
vm.createContext(ctx);
vm.runInContext("Date.now = function () { return " + e.agora + "; };", ctx);
// cópia fiel do assinar_ publicado (o teste de paridade confere contra o arquivo)
vm.runInContext(e.assinar, ctx, { filename: "assinar_" });
for (const f of e.extras || []) vm.runInContext(f, ctx, { filename: "publicado" });
if (e.gs) vm.runInContext(fs.readFileSync(e.gs, "utf8"), ctx, { filename: "PonteCloudflare.gs" });
let resultado;
try { resultado = vm.runInContext(e.codigo, ctx); } catch (err) { resultado = { excecao: String(err && err.message || err) }; }
process.stdout.write(JSON.stringify({ resultado, chamadas, logs }));
"""

ASSINAR = r'''function assinar_(payloadObj) {
  var payload = Utilities.base64EncodeWebSafe(
    Utilities.newBlob(JSON.stringify(payloadObj)).getBytes());   // UTF-8 (corrige acentos)
  var sig = Utilities.base64EncodeWebSafe(
    Utilities.computeHmacSha256Signature(payload, segredo_()));
  return payload + "." + sig;
}'''


def extrair(fonte, nome):
    """Texto da função `nome` no Código.js publicado (casamento de chaves, fora de strings simples)."""
    i = fonte.index("function " + nome + "(")
    j = fonte.index("{", i)
    nivel, k, aspas = 0, j, None
    while True:
        c = fonte[k]
        if aspas:
            if c == "\\":
                k += 2
                continue
            if c == aspas:
                aspas = None
        elif c in "\"'":
            aspas = c
        elif c == "/" and fonte[k + 1] == "/":
            k = fonte.index("\n", k)
            continue
        elif c == "{":
            nivel += 1
        elif c == "}":
            nivel -= 1
            if nivel == 0:
                return fonte[i:k + 1]
        k += 1


def assinatura(email, ts, segredo=SEGREDO):
    d = hmac.new(segredo.encode(), f"sessaoPorEmail|{email}|{ts}".encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(d).decode().rstrip("=")


def linha(login, email, senha="sha256$ab$cd", tipo="GERAL", acessos=(), nome="", pessoa=None, coluna="email"):
    pr = {
        "LOGIN": {"title": [{"plain_text": login}]},
        "SENHA": {"rich_text": [{"plain_text": senha}] if senha else []},
        "TIPO": {"select": {"name": tipo} if tipo else None},
        "ACESSOS": {"multi_select": [{"name": a} for a in acessos]},
        "NOME": {"rich_text": [{"plain_text": nome}] if nome else []},
        "PESSOA": {"people": [pessoa] if pessoa else []},
    }
    if email is not None:
        pr["E-MAIL"] = ({"type": "email", "email": email} if coluna == "email"
                        else {"type": "rich_text", "rich_text": [{"plain_text": email}]})
    return {"id": "pg-" + login, "parent": {"database_id": DB}, "properties": pr}


def rodar(codigo, linhas=(), props=None, notion_lanca=False, extras=(), gs=True):
    entrada = {"gs": str(GS) if gs else None, "codigo": codigo, "linhas": list(linhas),
               "props": {"PONTE_SEGREDO": SEGREDO} if props is None else props,
               "segredoSessao": SEGREDO_SESSAO, "agora": AGORA, "notionLanca": notion_lanca,
               "assinar": ASSINAR, "extras": list(extras)}
    r = subprocess.run([NODE, "-e", HARNESS], input=json.dumps(entrada), capture_output=True,
                       text=True, encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr[-2000:]
    return json.loads(r.stdout)


def pedir(email="pessoa@exemplo.com", ts=AGORA, assin=None, **kw):
    p = {"action": "sessaoPorEmail", "email": email, "ts": ts,
         "assinatura": assinatura(email, ts) if assin is None else assin}
    return rodar("ponteSessaoPorEmail_(" + json.dumps(p) + ")", **kw)


def payload(token):
    corpo = token.split(".")[0]
    return json.loads(base64.urlsafe_b64decode(corpo + "=" * (-len(corpo) % 4)))


def leu_notion(saida):
    return sum(1 for c in saida["chamadas"] if "queryAll" in c)


LINHAS = [linha("gustavo", "pessoa@exemplo.com", tipo="ADM", acessos=["VENDAS", "OBRAS"], nome="Gustavo M.",
                pessoa={"id": "u-1", "name": "Gustavo"}),
          linha("bia", "bia@exemplo.com")]


# ---------- caminho feliz ----------

def test_email_certo_devolve_sessao_assinada_e_via_ponte():
    s = pedir(linhas=LINHAS)["resultado"]
    assert s["ok"] is True and s["via"] == "ponte"
    assert s["sessao"] == {"login": "gustavo", "pessoa": "u-1", "nome": "Gustavo M.", "tipo": "ADM", "acessos": ["VENDAS", "OBRAS"]}
    p = payload(s["token"])
    assert p["u"] == "gustavo" and p["t"] == "ADM" and p["exp"] == AGORA + 720 * 3600 * 1000
    corpo, sig = s["token"].split(".")
    esperado = base64.urlsafe_b64encode(hmac.new(SEGREDO_SESSAO.encode(), corpo.encode(), hashlib.sha256).digest()).decode()
    assert sig == esperado                    # o mesmo HMAC que o verificar_ confere


def test_aquece_o_cache_de_acessos_como_o_login():
    saida = pedir(linhas=LINHAS)
    assert {"cachePut": "acessos_gustavo", "s": 6 * 3600} in saida["chamadas"]


def test_maiuscula_e_espaco_no_logins_e_no_pedido_casam():
    ls = [linha("gustavo", "  Pessoa@Exemplo.COM ")]
    assert pedir(email="pessoa@exemplo.com", linhas=ls)["resultado"]["ok"] is True
    assert pedir(email="PESSOA@exemplo.com", linhas=ls)["resultado"]["ok"] is True


def test_coluna_email_de_texto_casa():
    assert pedir(linhas=[linha("gustavo", "pessoa@exemplo.com", coluna="texto")])["resultado"]["ok"] is True


def test_sem_tipo_vira_geral_e_sem_nome_usa_a_pessoa():
    s = pedir(linhas=[linha("gustavo", "pessoa@exemplo.com", tipo=None, pessoa={"id": "u-9", "name": "Fulano"})])["resultado"]
    assert s["sessao"]["tipo"] == "GERAL" and s["sessao"]["nome"] == "Fulano"


# ---------- quem não entra ----------

def test_nenhum_login_com_o_email():
    assert pedir(email="outra@exemplo.com", linhas=LINHAS)["resultado"] == {"ok": False, "erro": "SEM_LOGIN_PARA_EMAIL"}


def test_email_em_dois_logins_nao_diz_quais():
    ls = [linha("compras", "pessoa@exemplo.com"), linha("compras2", "Pessoa@exemplo.com")]
    r = pedir(linhas=ls)["resultado"]
    assert r == {"ok": False, "erro": "EMAIL_REPETIDO"}
    assert "compras" not in json.dumps(r)


@pytest.mark.parametrize("senha", ["", "sha256$SEM-ACESSO-SO-ANIVERSARIO$0"])
def test_linha_sem_senha_ou_so_aniversario_nao_entra(senha):
    assert pedir(linhas=[linha("gustavo", "pessoa@exemplo.com", senha=senha)])["resultado"] == {"ok": False, "erro": "SEM_LOGIN_PARA_EMAIL"}


def test_linha_sem_coluna_email_nao_casa():
    assert pedir(linhas=[linha("gustavo", None)])["resultado"]["erro"] == "SEM_LOGIN_PARA_EMAIL"


# ---------- pedido que não vale: nunca lê o Notion ----------

def test_sem_propriedade_ponte_desligada_sem_ler_notion():
    saida = pedir(linhas=LINHAS, props={})
    assert saida["resultado"] == {"ok": False, "erro": "PONTE_DESLIGADA"}
    assert leu_notion(saida) == 0


@pytest.mark.parametrize("delta", [60_001, -60_001, 10 ** 9])
def test_pedido_fora_da_janela_de_60s(delta):
    saida = pedir(ts=AGORA - delta, linhas=LINHAS)
    assert saida["resultado"] == {"ok": False, "erro": "NAO_AUTORIZADO"}
    assert leu_notion(saida) == 0


@pytest.mark.parametrize("delta", [59_999, -59_999, 0])
def test_pedido_dentro_da_janela(delta):
    assert pedir(ts=AGORA - delta, linhas=LINHAS)["resultado"]["ok"] is True


def test_assinatura_de_outro_email_nao_vale():
    saida = pedir(email="pessoa@exemplo.com", assin=assinatura("bia@exemplo.com", AGORA), linhas=LINHAS)
    assert saida["resultado"] == {"ok": False, "erro": "NAO_AUTORIZADO"} and leu_notion(saida) == 0


def test_assinatura_com_um_caractere_trocado_nao_vale():
    a = assinatura("pessoa@exemplo.com", AGORA)
    trocada = a[:-1] + ("A" if a[-1] != "A" else "B")
    saida = pedir(assin=trocada, linhas=LINHAS)
    assert saida["resultado"]["erro"] == "NAO_AUTORIZADO" and leu_notion(saida) == 0


def test_assinatura_com_outro_segredo_nao_vale():
    outra = assinatura("pessoa@exemplo.com", AGORA, segredo=secrets.token_hex(32))
    assert pedir(assin=outra, linhas=LINHAS)["resultado"]["erro"] == "NAO_AUTORIZADO"


def test_assinatura_vazia_ou_email_vazio_nao_valem():
    assert pedir(assin="", linhas=LINHAS)["resultado"]["erro"] == "NAO_AUTORIZADO"
    assert pedir(email="", linhas=LINHAS)["resultado"]["erro"] == "NAO_AUTORIZADO"


def test_assinatura_com_igual_no_fim_tambem_vale():
    a = assinatura("pessoa@exemplo.com", AGORA) + "="
    assert pedir(assin=a, linhas=LINHAS)["resultado"]["ok"] is True


# ---------- falha do Notion e log ----------

def test_notion_fora_do_ar():
    assert pedir(linhas=LINHAS, notion_lanca=True)["resultado"] == {"ok": False, "erro": "BACKEND_OCUPADO"}


def test_log_nao_tem_email_nem_segredo():
    textos = []
    for kw in ({}, {"email": "outra@exemplo.com"}, {"ts": 1}, {"notion_lanca": True}):
        textos += pedir(linhas=LINHAS, **kw)["logs"]
    vazou = any(("exemplo.com" in t) or (SEGREDO in t) or (SEGREDO_SESSAO in t) for t in textos)
    assert vazou is False
    assert any("gustavo" in t for t in textos)          # o log existe e diz o login (controle de presença)


# ---------- paridade com o login_ publicado ----------

publicado = pytest.mark.skipif(not PUBLICADO.exists(), reason="sem a cópia do Código.js publicado")


@publicado
def test_harness_usa_copias_fieis_do_publicado():
    fonte = PUBLICADO.read_text(encoding="utf-8")
    assert extrair(fonte, "assinar_").replace("\r", "") == ASSINAR
    assert "function titulo_(p) { return p && p.title ? p.title.map(function (c) { return c.plain_text; }).join(\"\") : \"\"; }" in fonte
    assert "function texto_(p)  { return p && p.rich_text ? p.rich_text.map(function (c) { return c.plain_text; }).join(\"\") : \"\"; }" in fonte


@publicado
def test_mesma_sessao_que_o_login_publicado():
    fonte = PUBLICADO.read_text(encoding="utf-8")
    extras = [extrair(fonte, n) for n in ("login_", "verificaSenha_")]
    ls = [linha("gustavo", "pessoa@exemplo.com", senha="s3nha-velha", tipo="ADM", acessos=["VENDAS"], nome="Gustavo M.",
                pessoa={"id": "u-1", "name": "Gustavo"})]
    lg = rodar('login_({login:"gustavo", senha:"s3nha-velha"})', linhas=ls, extras=extras)["resultado"]
    assert lg["ok"] is True
    pt = pedir(linhas=ls)["resultado"]
    assert pt["sessao"] == lg["sessao"]
    a, b = payload(lg["token"]), payload(pt["token"])
    a.pop("exp"), b.pop("exp")
    assert a == b


@publicado
def test_linha_do_handle_entra_antes_do_verificar_e_compila(tmp_path):
    fonte = PUBLICADO.read_text(encoding="utf-8")
    ancora = '    if (action === "mkRobo" && typeof mkRobo_ === "function") return out_(mkRobo_(p));'
    assert fonte.count(ancora) == 1
    nova = fonte.replace(ancora, ancora + "\n" + LINHA_HANDLE)
    assert nova.index(LINHA_HANDLE) < nova.index("var sess = verificar_(p.token)")
    arq = tmp_path / "Codigo-com-ponte.js"
    arq.write_text(nova, encoding="utf-8")
    r = subprocess.run([NODE, "--check", str(arq)], capture_output=True, text=True)
    assert r.returncode == 0, r.stderr[-1000:]
    gs = GS.read_text(encoding="utf-8")
    assert "function ponteSessaoPorEmail_(p)" in gs
