# -*- coding: utf-8 -*-
"""Leitura dos JSON do portal pelos robôs: endereço antigo sem credencial, endereço novo com token do Access.

Servidor HTTP local de verdade (loopback): confere cabeçalhos enviados, redirecionamento não seguido e que o segredo
nunca aparece em mensagem. Nada de rede externa."""
import json
import threading
from http.server import BaseHTTPRequestHandler, HTTPServer

import pytest

import acesso_portal as ap


class Servidor:
    def __init__(self, resposta):
        self.visto = []
        outer = self

        class H(BaseHTTPRequestHandler):
            def do_GET(self):
                outer.visto.append((self.path, dict(self.headers)))
                cod, corpo, cab = resposta(self.path)
                self.send_response(cod)
                for k, v in cab.items():
                    self.send_header(k, v)
                self.end_headers()
                self.wfile.write(corpo)

            def log_message(self, *a):
                pass

        self.srv = HTTPServer(("127.0.0.1", 0), H)
        self.url = "http://127.0.0.1:%d/PORTAL-MORAIS/" % self.srv.server_port
        threading.Thread(target=self.srv.serve_forever, daemon=True).start()

    def fim(self):
        self.srv.shutdown()


@pytest.fixture
def limpo(monkeypatch):
    for k in ("PORTAL_ACESSO_ID", "PORTAL_ACESSO_SEGREDO"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setattr(ap, "_ler_cofre", lambda usuario: None)


def ok_json(_p):
    return 200, json.dumps({"obras": {"a": "1"}}).encode(), {"Content-Type": "application/json"}


def valida(d):
    if not (isinstance(d, dict) and isinstance(d.get("obras"), dict) and d["obras"]):
        raise ValueError("sem obras")
    return d


def test_sem_credencial_usa_o_endereco_antigo_sem_cabecalho_do_access(limpo, monkeypatch):
    s = Servidor(ok_json)
    monkeypatch.setattr(ap, "BASE_ANTIGA", s.url)
    monkeypatch.setattr(ap, "BASE_NOVA", "http://127.0.0.1:1/nunca/")
    assert ap.ler_json("dist/x.json", valida)["obras"] == {"a": "1"}
    assert s.visto[0][0].startswith("/PORTAL-MORAIS/dist/x.json")
    assert not any(k.lower().startswith("cf-access") for k in s.visto[0][1])
    s.fim()


def test_com_credencial_do_ambiente_usa_so_o_novo_com_os_dois_cabecalhos(limpo, monkeypatch):
    antigo, novo = Servidor(ok_json), Servidor(ok_json)
    monkeypatch.setattr(ap, "BASE_ANTIGA", antigo.url)
    monkeypatch.setattr(ap, "BASE_NOVA", novo.url)
    monkeypatch.setenv("PORTAL_ACESSO_ID", "id-teste.access")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "segredo-teste-123")
    ap.ler_json("dist/x.json", valida)
    cab = {k.lower(): v for k, v in novo.visto[0][1].items()}
    assert cab["cf-access-client-id"] == "id-teste.access" and cab["cf-access-client-secret"] == "segredo-teste-123"
    assert antigo.visto == []
    antigo.fim(), novo.fim()


def test_com_credencial_usa_o_caminho_proprio_dos_robos(limpo, monkeypatch):
    antigo, novo = Servidor(ok_json), Servidor(ok_json)
    monkeypatch.setattr(ap, "BASE_ANTIGA", antigo.url)
    monkeypatch.setattr(ap, "BASE_NOVA", novo.url)
    ap.ler_json("dist/x.json", valida, caminho_robo="robos/servidor/x.json")           # sem credencial: dist/
    assert antigo.visto[0][0].startswith("/PORTAL-MORAIS/dist/x.json") and novo.visto == []
    monkeypatch.setenv("PORTAL_ACESSO_ID", "a")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "b")
    ap.ler_json("dist/x.json", valida, caminho_robo="robos/servidor/x.json")           # com credencial: só o caminho dos robôs
    assert novo.visto[0][0].startswith("/PORTAL-MORAIS/robos/servidor/x.json") and len(antigo.visto) == 1
    antigo.fim(), novo.fim()


def test_credencial_vem_do_cofre_do_windows_quando_nao_ha_ambiente(limpo, monkeypatch):
    novo = Servidor(ok_json)
    monkeypatch.setattr(ap, "BASE_NOVA", novo.url)
    monkeypatch.setattr(ap, "_ler_cofre", lambda u: {"client_id": "cid", "client_secret": "csec"}[u])
    ap.ler_json("dist/x.json", valida)
    assert {k.lower(): v for k, v in novo.visto[0][1].items()}["cf-access-client-secret"] == "csec"
    novo.fim()


def test_ambiente_vazio_do_github_equivale_a_sem_credencial(limpo, monkeypatch):
    s = Servidor(ok_json)
    monkeypatch.setattr(ap, "BASE_ANTIGA", s.url)
    monkeypatch.setenv("PORTAL_ACESSO_ID", "")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "")
    ap.ler_json("dist/x.json", valida)
    assert len(s.visto) == 1
    s.fim()


def test_so_metade_da_credencial_falha_fechado_sem_voltar_ao_antigo(limpo, monkeypatch):
    antigo = Servidor(ok_json)
    monkeypatch.setattr(ap, "BASE_ANTIGA", antigo.url)
    monkeypatch.setenv("PORTAL_ACESSO_ID", "so-o-id")
    with pytest.raises(ap.LeituraPortalFalhou, match="incompleta"):
        ap.ler_json("dist/x.json", valida)
    assert antigo.visto == []
    antigo.fim()


@pytest.mark.parametrize("resposta,trecho", [
    (lambda p: (200, b"<html><title>Sign in - Cloudflare Access</title>", {"Content-Type": "text/html"}), "não é JSON"),
    (lambda p: (200, b'{"obras": {}}', {}), "sem obras"),
    (lambda p: (200, b"[1,2]", {}), "sem obras"),
    (lambda p: (404, b"nao", {}), "HTTP 404"),
    (lambda p: (200, b"", {}), "não é JSON"),
])
def test_resposta_ruim_nunca_vira_dado(limpo, monkeypatch, resposta, trecho):
    s = Servidor(resposta)
    monkeypatch.setattr(ap, "BASE_ANTIGA", s.url)
    with pytest.raises(ap.LeituraPortalFalhou, match=trecho):
        ap.ler_json("dist/x.json", valida)
    s.fim()


def test_com_credencial_redirecionamento_e_erro_e_o_segredo_nao_acompanha(limpo, monkeypatch):
    outro = Servidor(ok_json)
    novo = Servidor(lambda p: (302, b"", {"Location": outro.url + "login"}))
    monkeypatch.setattr(ap, "BASE_NOVA", novo.url)
    monkeypatch.setenv("PORTAL_ACESSO_ID", "id-teste.access")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "segredo-teste-123")
    with pytest.raises(ap.LeituraPortalFalhou) as e:
        ap.ler_json("dist/x.json", valida)
    assert "redirecionamento" in str(e.value)
    assert outro.visto == []
    assert "segredo-teste-123" not in str(e.value) and "id-teste.access" not in str(e.value)
    outro.fim(), novo.fim()


def test_segredo_nunca_aparece_em_mensagem_de_erro(limpo, monkeypatch):
    monkeypatch.setattr(ap, "BASE_NOVA", "http://127.0.0.1:1/PORTAL-MORAIS/")      # porta fechada
    monkeypatch.setenv("PORTAL_ACESSO_ID", "id-teste.access")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "segredo-teste-123")
    with pytest.raises(ap.LeituraPortalFalhou) as e:
        ap.ler_json("dist/x.json", valida)
    assert "segredo-teste-123" not in repr(e.value) and "id-teste.access" not in repr(e.value)


def test_com_credencial_exige_https_fora_do_loopback(limpo, monkeypatch):
    monkeypatch.setattr(ap, "BASE_NOVA", "http://portal.exemplo.com/PORTAL-MORAIS/")
    monkeypatch.setenv("PORTAL_ACESSO_ID", "a")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "b")
    with pytest.raises(ap.LeituraPortalFalhou, match="https"):
        ap.ler_json("dist/x.json", valida)


def test_enderecos_fixos():
    assert ap.BASE_NOVA == "https://portal.moraisengenhariaeconstrucao.com/PORTAL-MORAIS/"
    assert ap.BASE_ANTIGA == "https://devmoraiseng.github.io/PORTAL-MORAIS/"
