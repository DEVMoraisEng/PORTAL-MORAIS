"""Publicação do site lendo do Supabase (ROBOS_SO_LEITURA=1): esquema do banco, base baixada uma vez e nada vai ao Notion."""
import os
import pathlib
import subprocess
import sys

import pytest

RAIZ = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(RAIZ))
import notion_portal as np_  # noqa: E402

BASE = "306c5ab532d3812fa14fe9a281510128"
P1, P2 = "a" * 32, "b" * 32
ESQ = {"Projeto": {"tipo": "title"}, "SETOR": {"tipo": "select", "opcoes": ["RAVENA", "ACROPOLE"]},
       "COTA": {"tipo": "number", "formato": "percent"}, "Resp": {"tipo": "people"}}


def portal(monkeypatch, respostas=None):
    p = np_.Portal(env={"ROBOS_FONTE": "banco", "ROBOS_SO_LEITURA": "1"})
    pedidos = []

    def pedir(metodo, caminho, corpo=None):
        pedidos.append((metodo, caminho))
        if respostas:
            r = respostas.pop(0)
            if isinstance(r, Exception):
                raise r
        if caminho.startswith("pagina/"):
            if caminho.endswith(P2):
                raise np_.ErroPortal("portal 404 NAO_ENCONTRADO em pagina")
            return {"base": BASE}
        return {"base": BASE, "esquema": ESQ, "paginas": [
            {"id": P1, "criado_em": "x", "editado_em": "y", "props": {"Projeto": "OBRA 1", "SETOR": "RAVENA", "COTA": 0.5}}]}
    monkeypatch.setattr(p, "_pedir", pedir)
    monkeypatch.setattr(np_.time, "sleep", lambda s: None)
    return p, pedidos


def test_esquema_vem_do_banco(monkeypatch):
    p, _ = portal(monkeypatch)
    pr = p.atender("GET", "/databases/" + BASE)["properties"]
    assert pr["SETOR"]["select"]["options"] == [{"name": "RAVENA"}, {"name": "ACROPOLE"}]
    assert pr["COTA"] == {"name": "COTA", "type": "number", "number": {"format": "percent"}}
    assert pr["Resp"]["people"] == {}


def test_base_e_baixada_uma_vez(monkeypatch):
    p, pedidos = portal(monkeypatch)
    p.atender("GET", "/databases/" + BASE)
    r = p.atender("POST", "/databases/" + BASE + "/query", {"page_size": 100})
    p.atender("POST", "/databases/" + BASE + "/query", {"page_size": 100})
    assert len(r["results"]) == 1 and pedidos == [("GET", BASE)]
    assert r["results"][0]["url"].endswith(P1)


def test_pagina_ligada_e_pagina_apagada(monkeypatch):
    p, _ = portal(monkeypatch)
    assert p.atender("GET", "/pages/" + P1)["properties"]["Projeto"]["title"][0]["plain_text"] == "OBRA 1"
    assert p.atender("GET", "/pages/" + P2)["properties"] == {}


@pytest.mark.parametrize("metodo,caminho", [("PATCH", "/pages/" + P1), ("POST", "/pages"), ("PATCH", "/databases/" + BASE),
                                            ("GET", "/blocks/" + P1 + "/children")])
def test_nada_grava_nem_cai_no_notion(monkeypatch, metodo, caminho):
    p, pedidos = portal(monkeypatch)
    with pytest.raises(np_.ErroPortal):
        p.atender(metodo, caminho, {"properties": {"SETOR": {}}})
    assert pedidos == []


def test_tenta_de_novo_so_quando_e_queda(monkeypatch):
    p, pedidos = portal(monkeypatch, [np_.ErroPortal("portal 503 X em 306c"), None])
    assert p.atender("GET", "/databases/" + BASE) and len(pedidos) == 2
    p, pedidos = portal(monkeypatch, [np_.ErroPortal("portal 401 X em 306c")])
    with pytest.raises(np_.ErroPortal):
        p.atender("GET", "/databases/" + BASE)
    assert len(pedidos) == 1


def test_sem_a_chave_nada_muda():
    p = np_.Portal(env={"ROBOS_FONTE": "banco"})
    assert p.so_leitura is False and p.atender("PATCH", "/databases/" + BASE, {"title": []}) is None


def test_gerador_nao_precisa_de_token_do_notion_e_erro_vira_systemexit():
    env = {k: v for k, v in os.environ.items() if k != "NOTION_TOKEN"}
    env.update(ROBOS_FONTE="banco", ROBOS_SO_LEITURA="1", PORTAL_ROBOS_ID="x", PORTAL_ROBOS_SEGREDO="y",
               PORTAL_ROBOS_URL="http://127.0.0.1:9/")
    cod = ("import fetch_vendas as f, notion_portal as n\nn.time.sleep=lambda s:None\nassert f.TOKEN\n"
           "try:\n    f.ler_banco('%s','X')\nexcept SystemExit as e:\n    print('ok', str(e)[:6])" % BASE)
    r = subprocess.run([sys.executable, "-c", cod], cwd=RAIZ, env=env, capture_output=True, text=True, timeout=60)
    assert "ok Banco:" in r.stdout, r.stderr[-500:]


def test_rollup_do_banco_vira_o_mesmo_valor_do_notion():
    import fetch_vendas as fv
    r = np_.propriedade("rollup", ["RAVENA", ["Ana", "Bia"], [{"id": "1", "nome": "Caio"}], None])
    assert fv.valor(r) == ["RAVENA", ["Ana", "Bia"], ["Caio"], None]
    assert fv.valor(np_.propriedade("rollup", None)) is None and fv.valor(np_.propriedade("formula", None)) is None