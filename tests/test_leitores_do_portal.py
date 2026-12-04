# -*- coding: utf-8 -*-
"""Os dois robôs que LEEM dist/*.json do portal: retrato do sincronizar_obras e ligações do robô de medidores.
Falha fechada: ausente, HTML de login ou JSON inválido nunca vira "tudo mudou" nem "nada existia"."""
import json

import pytest

import acesso_portal as ap
import robo_mc_medidores as rm
import sincronizar_obras as so
from test_acesso_portal import Servidor, limpo  # noqa: F401  (fixture e servidor local)


def apontar(monkeypatch, resposta):
    s = Servidor(resposta)
    monkeypatch.setattr(ap, "BASE_ANTIGA", s.url)
    return s


# ---------------------------------------------------------------- sincronizar_obras.snap_anterior
def test_retrato_com_credencial_vem_do_caminho_dos_robos(limpo, monkeypatch):
    novo = Servidor(lambda p: (200, b'{"obras": {"o1": "h1"}}', {}))
    monkeypatch.setattr(ap, "BASE_NOVA", novo.url)
    monkeypatch.setenv("PORTAL_ACESSO_ID", "a")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "b")
    assert so.snap_anterior() == {"o1": "h1"}
    assert novo.visto[0][0].startswith("/PORTAL-MORAIS/robos/github/obras_sinc.json")
    novo.fim()


def test_ligacoes_com_credencial_vem_do_caminho_dos_robos(limpo, monkeypatch):
    monkeypatch.delenv("MEDIDORES_LIGACOES_URL", raising=False)
    novo = Servidor(lambda p: (200, LIG_OK, {}))
    monkeypatch.setattr(ap, "BASE_NOVA", novo.url)
    monkeypatch.setenv("PORTAL_ACESSO_ID", "a")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "b")
    rm.ler_ligacoes()
    assert novo.visto[0][0].startswith("/PORTAL-MORAIS/robos/servidor/ligacoes.json")
    novo.fim()


def test_retrato_valido_volta_como_dict(limpo, monkeypatch):
    s = apontar(monkeypatch, lambda p: (200, json.dumps({"gerado_em": "x", "obras": {"o1": "h1", "o2": "h2"}}).encode(), {}))
    assert so.snap_anterior() == {"o1": "h1", "o2": "h2"}
    assert s.visto[0][0].startswith("/PORTAL-MORAIS/dist/obras_sinc.json")
    s.fim()


@pytest.mark.parametrize("corpo", [b"<html>login</html>", b"", b"{}", b'{"obras": {}}', b'{"obras": null}', b'{"obras": [1]}',
                                   b'{"obras": {"a": 1}}', b"[]"])
def test_retrato_ruim_devolve_none_e_avisa_claro(limpo, monkeypatch, capsys, corpo):
    s = apontar(monkeypatch, lambda p: (200, corpo, {}))
    assert so.snap_anterior() is None            # None = não compara: nunca "tudo mudou" e nunca "nada existia"
    saida = capsys.readouterr().out
    assert "retrato anterior" in saida and "NÃO comparei" in saida
    s.fim()


def test_retrato_ausente_404_e_none(limpo, monkeypatch, capsys):
    s = apontar(monkeypatch, lambda p: (404, b"nao", {}))
    assert so.snap_anterior() is None and "HTTP 404" in capsys.readouterr().out
    s.fim()


def test_retrato_com_credencial_incompleta_nao_cai_no_antigo(limpo, monkeypatch, capsys):
    s = apontar(monkeypatch, lambda p: (200, b'{"obras": {"a": "b"}}', {}))
    monkeypatch.setenv("PORTAL_ACESSO_ID", "so-o-id")
    assert so.snap_anterior() is None and s.visto == []
    assert "incompleta" in capsys.readouterr().out
    s.fim()


# ---------------------------------------------------------------- robo_mc_medidores.ler_ligacoes
LIG_OK = json.dumps({"ok": True, "ligacoes": [{"obra": "TB 1 QD 2 LT 3"}]}).encode()


def test_ligacoes_validas(limpo, monkeypatch):
    monkeypatch.delenv("MEDIDORES_LIGACOES_URL", raising=False)
    s = apontar(monkeypatch, lambda p: (200, LIG_OK, {}))
    assert rm.ler_ligacoes()["ligacoes"][0]["obra"].startswith("TB")
    assert s.visto[0][0].startswith("/PORTAL-MORAIS/dist/ligacoes.json")
    s.fim()


@pytest.mark.parametrize("corpo,trecho", [(b"<html>login</html>", "não consegui ler"), (b'{"ok": false, "ligacoes": []}', "não consegui ler"),
                                          (b'{"ok": true}', "não consegui ler"), (b"[]", "não consegui ler")])
def test_ligacoes_ruins_levantam_e_nunca_viram_lista_vazia(limpo, monkeypatch, corpo, trecho):
    monkeypatch.delenv("MEDIDORES_LIGACOES_URL", raising=False)
    s = apontar(monkeypatch, lambda p: (200, corpo, {}))
    with pytest.raises(RuntimeError, match=trecho):
        rm.ler_ligacoes()
    s.fim()


def test_ligacoes_com_credencial_vao_so_ao_novo_sem_vazar_segredo(limpo, monkeypatch):
    monkeypatch.delenv("MEDIDORES_LIGACOES_URL", raising=False)
    antigo, novo = Servidor(lambda p: (200, LIG_OK, {})), Servidor(lambda p: (302, b"", {"Location": "https://x.invalid/"}))
    monkeypatch.setattr(ap, "BASE_ANTIGA", antigo.url)
    monkeypatch.setattr(ap, "BASE_NOVA", novo.url)
    monkeypatch.setenv("PORTAL_ACESSO_ID", "id-teste.access")
    monkeypatch.setenv("PORTAL_ACESSO_SEGREDO", "segredo-teste-123")
    with pytest.raises(RuntimeError) as e:
        rm.ler_ligacoes()
    assert antigo.visto == [] and "segredo-teste-123" not in str(e.value)
    antigo.fim(), novo.fim()


def test_url_explicita_por_ambiente_continua_valendo_sem_credencial(limpo, monkeypatch):
    s = Servidor(lambda p: (200, LIG_OK, {}))
    monkeypatch.setenv("MEDIDORES_LIGACOES_URL", s.url + "dist/ligacoes.json")
    assert rm.ler_ligacoes()["ok"]
    assert not any(k.lower().startswith("cf-access") for k in s.visto[0][1])
    s.fim()
