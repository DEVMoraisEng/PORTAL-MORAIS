# -*- coding: utf-8 -*-
"""Robô de água e energia lendo do BANCO pelo Worker (tarefa 8.3), com o token de serviço próprio dele.
Servidor HTTP local de verdade; nada de rede externa. Desligado por padrão: sem MEDIDORES_FONTE=banco nada muda."""
import importlib
import json

import pytest

import acesso_portal as ap
from tests.test_acesso_portal import Servidor

BASE = "313c5ab532d3801e974ced0bb656c9d5"
RESP = {"base": BASE, "titulo": "LIGAÇÕES", "esquema": {"OBRA": {"tipo": "title"}, "STATUS": {"tipo": "select"},
                                                        "FEZ A SOLICITAÇÃO?": {"tipo": "select"}},
        "paginas": [{"id": "1" * 32, "props": {"OBRA": "TB 21 QD 50 LT 34 CS 1", "STATUS": "NÃO LIGADO", "FEZ A SOLICITAÇÃO?": "NÃO"}},
                    {"id": "2" * 32, "props": {"OBRA": "TB 9 QD 1 LT 2", "STATUS": "LIGADO", "FEZ A SOLICITAÇÃO?": "NÃO"}},
                    {"id": "3" * 32, "props": {"OBRA": "", "STATUS": "NÃO LIGADO"}}],
        "arquivadas": []}


@pytest.fixture
def robo(monkeypatch):
    for k in ("PORTAL_AGUA_ID", "PORTAL_AGUA_SEGREDO", "PORTAL_ACESSO_ID", "PORTAL_ACESSO_SEGREDO", "MEDIDORES_LIGACOES_URL"):
        monkeypatch.delenv(k, raising=False)
    monkeypatch.setattr(ap, "_ler_cofre_de", lambda servico, usuario: None)
    monkeypatch.setattr(ap, "_ler_cofre", lambda usuario: None)
    monkeypatch.setenv("MEDIDORES_FONTE", "banco")
    import robo_mc_medidores
    yield importlib.reload(robo_mc_medidores)
    monkeypatch.delenv("MEDIDORES_FONTE", raising=False)
    importlib.reload(robo_mc_medidores)                 # os outros testes veem o robô como na main


def test_desligado_por_padrao(monkeypatch):
    monkeypatch.delenv("MEDIDORES_FONTE", raising=False)
    import robo_mc_medidores
    assert importlib.reload(robo_mc_medidores).FONTE_LIGACOES == ""


def test_le_do_banco_com_o_token_do_robo_e_acha_as_obras_da_aba(robo, monkeypatch):
    s = Servidor(lambda p: (200, json.dumps(RESP).encode(), {"Content-Type": "application/json"}))
    try:
        monkeypatch.setattr(ap, "API_SERVICO", s.url.replace("/PORTAL-MORAIS/", "/api/servico/base/"))
        monkeypatch.setenv("PORTAL_AGUA_ID", "220a59bec2ce8862dec16c0fc1fbf199.access")
        monkeypatch.setenv("PORTAL_AGUA_SEGREDO", "segredo-do-robo")
        dados = robo.ler_ligacoes()
    finally:
        s.fim()
    caminho, cab = s.visto[0]
    cab = {k.lower(): v for k, v in cab.items()}
    assert caminho == "/api/servico/base/" + BASE
    assert cab["cf-access-client-id"] == "220a59bec2ce8862dec16c0fc1fbf199.access" and cab["cf-access-client-secret"] == "segredo-do-robo"
    assert dados["fonte"] == "banco" and dados["total"] == 2                 # linha sem obra fica fora, como no dist/
    assert robo.obras_da_aba(dados) == {"TB21QD50LT34": "TB 21 QD 50 LT 34"}


def test_credencial_vem_do_cofre_do_robo_e_nao_do_portal_acesso(robo, monkeypatch):
    pedidos = []
    monkeypatch.setattr(ap, "_ler_cofre_de", lambda servico, usuario: pedidos.append((servico, usuario)) or None)
    with pytest.raises(RuntimeError, match="sem o token de serviço do robô"):
        robo.ler_ligacoes()
    assert pedidos == [("agua-energia-portal", "client_id"), ("agua-energia-portal", "client_secret")]


@pytest.mark.parametrize("resposta", [
    (200, b"<html>login</html>", {"Content-Type": "text/html"}),
    (302, b"", {"Location": "https://login"}),
    (404, b'{"erro":"NAO_ENCONTRADO"}', {"Content-Type": "application/json"}),
    (200, b'{"paginas": "x"}', {"Content-Type": "application/json"}),
])
def test_falha_fechada_e_sem_segredo_na_mensagem(robo, monkeypatch, resposta):
    s = Servidor(lambda p: resposta)
    try:
        monkeypatch.setattr(ap, "API_SERVICO", s.url.replace("/PORTAL-MORAIS/", "/api/servico/base/"))
        monkeypatch.setenv("PORTAL_AGUA_ID", "cid.access")
        monkeypatch.setenv("PORTAL_AGUA_SEGREDO", "segredo-do-robo")
        with pytest.raises(RuntimeError) as e:
            robo.ler_ligacoes()
    finally:
        s.fim()
    assert "segredo-do-robo" not in str(e.value) and "banco" in str(e.value)


def test_id_de_base_invalido_nem_chama():
    with pytest.raises(ap.LeituraPortalFalhou, match="id de base"):
        ap.ler_base("x'; drop", cofre="c", var_id="A", var_seg="B")
