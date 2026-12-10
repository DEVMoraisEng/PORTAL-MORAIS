# -*- coding: utf-8 -*-
"""CONFIGURAÇÕES › LOGINS E ACESSOS — coluna E-MAIL (apps-script/LoginsConfig.gs).

O .gs roda no Node (vm) com o Notion de mentira: notion_/queryAll_ gravam o
que receberiam, e o teste confere o que iria para o Notion. Sem Node, pula.
"""
import json
import pathlib
import shutil
import subprocess

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
GS = RAIZ / "apps-script" / "LoginsConfig.gs"
NODE = shutil.which("node")

pytestmark = pytest.mark.skipif(not NODE, reason="sem Node para rodar o .gs")

# Monta o mundo do Apps Script: CONFIG, helpers do Código.gs (cópia fiel de
# titulo_/texto_) e um Notion falso com o banco LOGINS em memória.
HARNESS = r"""
const vm = require("vm"), fs = require("fs");
const entrada = JSON.parse(fs.readFileSync(0, "utf8"));
const chamadas = [];
const linhas = entrada.linhas;               // páginas do LOGINS (formato da API)
let schema = entrada.schema;                 // properties do banco
const ctx = {
  console: { log: () => {} },
  CONFIG: { DB: { LOGINS: "3bac5ab532d380d4968df15d5357f462" } },
  CacheService: { getScriptCache: () => ({ removeAll: () => {} }) },
  cacheRemover_: () => {}, limparFalhas_: () => {},
  hashSenha_: s => "sha256$x$" + s.length,
  titulo_: p => p && p.title ? p.title.map(c => c.plain_text).join("") : "",
  texto_: p => p && p.rich_text ? p.rich_text.map(c => c.plain_text).join("") : "",
  queryAll_: () => JSON.parse(JSON.stringify(linhas)),
  notion_: (m, path, body) => {
    chamadas.push({ m, path, body: body || null });
    if (path.startsWith("/databases/")) {
      if (m === "PATCH") Object.keys(body.properties).forEach(k => {
        const t = Object.keys(body.properties[k])[0]; schema[k] = { type: t }; schema[k][t] = {}; });
      return { properties: schema };
    }
    if (path.startsWith("/users")) return { results: entrada.usuarios || [], has_more: false };
    if (m === "GET" && path.startsWith("/pages/")) {
      const id = path.split("/")[2]; return JSON.parse(JSON.stringify(linhas.find(l => l.id === id) || null));
    }
    if (m === "PATCH" && path.startsWith("/pages/")) {
      const id = path.split("/")[2], pg = JSON.parse(JSON.stringify(linhas.find(l => l.id === id)));
      Object.keys(body.properties).forEach(k => {
        const v = body.properties[k];
        if (v.email !== undefined) pg.properties[k] = { type: "email", email: v.email };
        else if (v.rich_text) pg.properties[k] = { type: "rich_text", rich_text: v.rich_text.map(r => ({ plain_text: r.text.content })) };
        else pg.properties[k] = v;
      });
      return pg;
    }
    if (m === "POST" && path === "/pages") {
      const pg = { id: "novo", parent: body.parent, properties: {} };
      Object.keys(body.properties).forEach(k => {
        const v = body.properties[k];
        if (v.title) pg.properties[k] = { title: v.title.map(r => ({ plain_text: r.text.content })) };
        else if (v.rich_text) pg.properties[k] = { rich_text: v.rich_text.map(r => ({ plain_text: r.text.content })) };
        else if (v.email !== undefined) pg.properties[k] = { type: "email", email: v.email };
        else pg.properties[k] = v;
      });
      return pg;
    }
    throw new Error("Notion falso não sabe " + m + " " + path);
  }
};
vm.createContext(ctx);
vm.runInContext(fs.readFileSync(entrada.gs, "utf8"), ctx, { filename: "LoginsConfig.gs" });
let resultado;
try { resultado = vm.runInContext(entrada.codigo, ctx); }
catch (e) { resultado = { excecao: String(e && e.message || e) }; }
process.stdout.write(JSON.stringify({ resultado, chamadas, schema }));
"""

DB = "3bac5ab5-32d3-80d4-968d-f15d5357f462"


def _pagina(pid, login, email=None, senha="sha256$abc$9", pessoa=None, tipo="GERAL", email_tipo="email"):
    pr = {
        "LOGIN": {"title": [{"plain_text": login}]},
        "NOME": {"rich_text": []},
        "SENHA": {"rich_text": [{"plain_text": senha}] if senha else []},
        "TIPO": {"select": {"name": tipo}},
        "ACESSOS": {"multi_select": []},
        "PESSOA": {"people": [pessoa] if pessoa else []},
    }
    if email_tipo == "email":
        pr["E-MAIL"] = {"type": "email", "email": email}
    elif email_tipo == "rich_text":
        pr["E-MAIL"] = {"type": "rich_text", "rich_text": [{"plain_text": email}] if email else []}
    return {"id": pid, "parent": {"database_id": DB}, "properties": pr}


SCHEMA = {"LOGIN": {"type": "title"}, "NOME": {"type": "rich_text"}, "E-MAIL": {"type": "email", "email": {}},
          "TIPO": {"type": "select", "select": {"options": [{"name": "ADM"}, {"name": "GERAL"}]}},
          "ACESSOS": {"type": "multi_select", "multi_select": {"options": []}}}

ADM = {"u": "chefe", "t": "ADM"}


def rodar(codigo, linhas=None, schema=None, usuarios=None):
    entrada = {"gs": str(GS), "codigo": codigo, "linhas": linhas or [], "schema": json.loads(json.dumps(schema or SCHEMA)),
               "usuarios": usuarios or []}
    r = subprocess.run([NODE, "-e", HARNESS], input=json.dumps(entrada), capture_output=True, text=True,
                       encoding="utf-8", timeout=60)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def salvar(p, linhas, sess=ADM):
    return rodar("lcSalvar_(%s, %s)" % (json.dumps(sess), json.dumps(p)), linhas)


def _patches_de_pagina(out):
    return [c for c in out["chamadas"] if c["m"] == "PATCH" and c["path"].startswith("/pages/")]


# ---------- validação de e-mail ----------

@pytest.mark.parametrize("bruto,limpo", [
    ("ana@moraiseng.com.br", "ana@moraiseng.com.br"),
    ("  Ana.Souza@MoraisEng.com.BR ", "ana.souza@moraiseng.com.br"),
    ("joao+obra@gmail.com", "joao+obra@gmail.com"),
])
def test_email_valido_e_gravado_em_minusculas_sem_espacos(bruto, limpo):
    out = salvar({"id": "p1", "email": bruto}, [_pagina("p1", "ana")])
    assert out["resultado"]["ok"] is True, out["resultado"]
    pt = _patches_de_pagina(out)
    assert pt and pt[-1]["body"]["properties"]["E-MAIL"] == {"email": limpo}
    assert out["resultado"]["linha"]["email"] == limpo


@pytest.mark.parametrize("ruim", [
    "ana", "ana@", "@moraiseng.com", "ana@moraiseng", "ana souza@moraiseng.com", "ana@@moraiseng.com",
    "ana@moraiseng..com", ".ana@moraiseng.com", "ana.@moraiseng.com", "ana..b@moraiseng.com",
    "ana@-moraiseng.com", "ana@moraiseng.com, bia@moraiseng.com", "a" * 250 + "@x.com", "ana@moraiseng.c",
])
def test_email_invalido_e_recusado_sem_gravar(ruim):
    out = salvar({"id": "p1", "email": ruim}, [_pagina("p1", "ana")])
    assert out["resultado"] == {"ok": False, "erro": "EMAIL_INVALIDO"}
    assert _patches_de_pagina(out) == []


def test_email_repetido_com_caixa_diferente_e_recusado_e_diz_de_quem():
    linhas = [_pagina("p1", "ana"), _pagina("p2", "bia", email="Bia@MoraisEng.com.br")]
    out = salvar({"id": "p1", "email": "bia@moraiseng.com.br"}, linhas)
    assert out["resultado"]["ok"] is False
    assert out["resultado"]["erro"] == "EMAIL_REPETIDO: bia"
    assert _patches_de_pagina(out) == []


def test_email_repetido_tambem_vale_para_login_novo():
    linhas = [_pagina("p2", "bia", email="bia@moraiseng.com.br")]
    out = salvar({"login": "carla", "senha": "1234", "tipo": "GERAL", "email": "BIA@moraiseng.com.br"}, linhas)
    assert out["resultado"]["erro"] == "EMAIL_REPETIDO: bia"
    assert not [c for c in out["chamadas"] if c["m"] == "POST"]


def test_login_novo_grava_o_email():
    out = salvar({"login": "carla", "senha": "1234", "tipo": "GERAL", "email": "Carla@MoraisEng.com.br"}, [])
    post = [c for c in out["chamadas"] if c["m"] == "POST"]
    assert post and post[0]["body"]["properties"]["E-MAIL"] == {"email": "carla@moraiseng.com.br"}


def test_o_proprio_email_nao_conta_como_repetido():
    linhas = [_pagina("p1", "ana", email="ana@moraiseng.com.br")]
    out = salvar({"id": "p1", "email": "ANA@moraiseng.com.br", "nome": "Ana"}, linhas)
    assert out["resultado"]["ok"] is True, out["resultado"]


def test_email_vazio_e_permitido_e_apaga():
    linhas = [_pagina("p1", "ana", email="ana@moraiseng.com.br"), _pagina("p2", "bia")]
    out = salvar({"id": "p1", "email": "   "}, linhas)
    assert out["resultado"]["ok"] is True, out["resultado"]
    assert _patches_de_pagina(out)[-1]["body"]["properties"]["E-MAIL"] == {"email": None}
    assert out["resultado"]["linha"]["email"] == ""
    # vazio em duas linhas não é "repetido"
    out2 = salvar({"id": "p2", "email": ""}, [_pagina("p1", "ana"), _pagina("p2", "bia")])
    assert out2["resultado"]["ok"] is True


def test_sem_campo_email_nao_mexe_na_coluna():
    out = salvar({"id": "p1", "nome": "Ana"}, [_pagina("p1", "ana", email="ana@moraiseng.com.br")])
    assert "E-MAIL" not in _patches_de_pagina(out)[-1]["body"]["properties"]


def test_coluna_e_mail_de_texto_grava_como_texto():
    """Se alguém criou E-MAIL à mão como texto, o código grava no formato da coluna."""
    schema = dict(SCHEMA, **{"E-MAIL": {"type": "rich_text", "rich_text": {}}})
    linhas = [_pagina("p1", "ana", email_tipo="rich_text"), _pagina("p2", "bia", email="bia@x.com", email_tipo="rich_text")]
    out = rodar("lcSalvar_(%s, %s)" % (json.dumps(ADM), json.dumps({"id": "p1", "email": "Ana@X.com"})), linhas, schema)
    assert out["resultado"]["ok"] is True, out["resultado"]
    assert _patches_de_pagina(out)[-1]["body"]["properties"]["E-MAIL"]["rich_text"][0]["text"]["content"] == "ana@x.com"
    out2 = rodar("lcSalvar_(%s, %s)" % (json.dumps(ADM), json.dumps({"id": "p1", "email": "BIA@x.com"})), linhas, schema)
    assert out2["resultado"]["erro"] == "EMAIL_REPETIDO: bia"


# ---------- leitura ----------

def test_linha_devolve_email_e_nunca_a_senha():
    pessoa = {"id": "u1", "name": "Ana Souza", "person": {"email": "Ana.Souza@MoraisEng.com.br"}}
    out = rodar("lcLinha_(%s)" % json.dumps(_pagina("p1", "ana", email="ana@moraiseng.com.br",
                                                    senha="sha256$SEGREDO$abc", pessoa=pessoa)))
    l = out["resultado"]
    assert l["email"] == "ana@moraiseng.com.br"
    assert l["pessoa"]["email"] == "ana.souza@moraiseng.com.br"   # sugestão, já em minúsculas
    texto = json.dumps(l)
    assert "SEGREDO" not in texto and "sha256" not in texto
    assert not [k for k in l if "senha" == k.lower()]


def test_linha_sem_coluna_email_devolve_vazio():
    pg = _pagina("p1", "ana", email_tipo=None)
    assert rodar("lcLinha_(%s)" % json.dumps(pg))["resultado"]["email"] == ""


def test_lista_cria_a_coluna_e_mail_quando_falta_e_traz_email_das_pessoas():
    schema = {k: v for k, v in SCHEMA.items() if k != "E-MAIL"}
    usuarios = [{"id": "u1", "type": "person", "name": "Ana", "person": {"email": "ANA@moraiseng.com.br"}},
                {"id": "b1", "type": "bot", "name": "Robô"}]
    out = rodar("lcLista_()", [_pagina("p1", "ana", senha="sha256$SEGREDO$1", email_tipo=None)], schema, usuarios)
    patch = [c for c in out["chamadas"] if c["m"] == "PATCH" and c["path"].startswith("/databases/")]
    assert patch and patch[0]["body"]["properties"]["E-MAIL"] == {"email": {}}
    assert "NOME" not in patch[0]["body"]["properties"]       # NOME já existia: não mexe
    r = out["resultado"]
    assert r["ok"] is True
    assert r["pessoas"] == [{"id": "u1", "nome": "Ana", "email": "ana@moraiseng.com.br"}]
    assert "SEGREDO" not in json.dumps(r)


def test_lista_nao_mexe_no_schema_quando_ja_tem_as_colunas():
    out = rodar("lcLista_()", [_pagina("p1", "ana")])
    assert not [c for c in out["chamadas"] if c["m"] == "PATCH"]


def test_lista_cria_nome_e_email_juntos_num_patch_so():
    schema = {k: v for k, v in SCHEMA.items() if k not in ("E-MAIL", "NOME")}
    out = rodar("lcLista_()", [], schema)
    patch = [c for c in out["chamadas"] if c["m"] == "PATCH"]
    assert len(patch) == 1
    assert patch[0]["body"]["properties"] == {"NOME": {"rich_text": {}}, "E-MAIL": {"email": {}}}


def test_rotear_continua_fechado_para_quem_nao_e_adm_ou_master():
    for t in ("GERAL", "TESTES", ""):
        out = rodar('lcRotear_("loginSalvar", {u:"x", t:%s}, {id:"p1", email:"x@y.com"})' % json.dumps(t),
                    [_pagina("p1", "ana")])
        assert out["resultado"] == {"ok": False, "erro": "SEM_PERMISSAO"}
        assert out["chamadas"] == []


# ---------- tela ----------

def test_tela_usa_a_mesma_regra_de_email_do_servidor():
    """logins.html avisa na hora com a mesma expressão do LoginsConfig.gs (a trava é no servidor)."""
    import re
    rx = re.compile(r"/\^\(\[a-z0-9_%\+-\].*?\$/")
    gs = rx.findall(GS.read_text(encoding="utf-8"))
    html = rx.findall((RAIZ / "logins.html").read_text(encoding="utf-8"))
    assert len(gs) == 1 and html == gs


def test_tela_manda_email_e_nunca_mostra_senha():
    html = (RAIZ / "logins.html").read_text(encoding="utf-8")
    assert "p.email=limpaEmail(iEmail.value)" in html
    assert "EMAIL_INVALIDO" in html and "EMAIL_REPETIDO" in html
    assert "com e-mail" in html
    assert "l.senha" not in html and "linha.senha" not in html
