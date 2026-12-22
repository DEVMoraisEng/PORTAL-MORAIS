# -*- coding: utf-8 -*-
"""Robô dos usuários do Mais Controle (robo_mc_usuarios.py) e a abertura dele pela fila (cuidar_usuarios_mc)."""
import pathlib
import sys

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
sys.path.insert(0, str(RAIZ / "servidor"))
import robo_mc_usuarios as U  # noqa: E402
import robo_fila as R  # noqa: E402


class MCFalso:
    def __init__(self, contas):
        self.db = {c["id"]: dict(c, active=c.get("isActive", True)) for c in contas}
        self.puts = []

    def usuario(self, id_):
        return dict(self.db[id_])

    def alterar(self, id_, obj):
        self.puts.append((id_, dict(obj)))
        self.db[id_]["active"] = obj["active"]


CONTAS = [
    {"id": "u1", "username": "Lohany@ex.com", "isActive": True, "isAdmin": False},
    {"id": "u2", "username": "chefe@ex.com", "isActive": True, "isAdmin": True},
    {"id": "u3", "username": "dup@ex.com", "isActive": True, "isAdmin": False},
    {"id": "u4", "username": "dup@ex.com", "isActive": True, "isAdmin": False},
    {"id": "u5", "username": "saiu@ex.com", "isActive": False, "isAdmin": False},
]


def test_inativa_pelo_put_com_o_objeto_inteiro():
    api = MCFalso(CONTAS)
    r = U.atender(api, CONTAS, {"id": 7, "email": "lohany@ex.com", "acao": "inativar"})
    assert r == {"id": 7, "acao": "inativar", "ok": True, "feito": "inativado"}
    assert api.puts[0][0] == "u1" and api.puts[0][1]["active"] is False and api.puts[0][1]["username"] == "Lohany@ex.com"


def test_nunca_mexe_em_admin_nem_adivinha():
    api = MCFalso(CONTAS)
    assert U.atender(api, CONTAS, {"id": 1, "email": "chefe@ex.com", "acao": "inativar"})["feito"] == "admin_nao_mexe"
    assert U.atender(api, CONTAS, {"id": 2, "email": "dup@ex.com", "acao": "inativar"})["feito"] == "mais_de_uma"
    assert U.atender(api, CONTAS, {"id": 3, "email": "ninguem@ex.com", "acao": "inativar"})["feito"] == "nao_achou"
    assert api.puts == []


def test_ja_estava_e_ativar():
    api = MCFalso(CONTAS)
    assert U.atender(api, CONTAS, {"id": 1, "email": "saiu@ex.com", "acao": "inativar"}) == {
        "id": 1, "acao": "inativar", "ok": True, "feito": "ja_estava"}
    assert U.atender(api, CONTAS, {"id": 2, "email": "saiu@ex.com", "acao": "ativar"})["feito"] == "ativado"
    assert api.db["u5"]["active"] is True


def test_put_que_nao_pega_avisa():
    api = MCFalso(CONTAS)
    api.alterar = lambda id_, obj: None
    assert U.atender(api, CONTAS, {"id": 1, "email": "lohany@ex.com", "acao": "inativar"})["feito"] == "nao_mudou"


def test_retrato_so_email_ativo_admin():
    assert U.retrato(CONTAS[:2] + [{"id": "x", "username": ""}]) == [
        {"email": "lohany@ex.com", "ativo": True, "admin": False}, {"email": "chefe@ex.com", "ativo": True, "admin": True}]


def test_fila_abre_o_robo_com_pedido_ou_retrato_velho(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "USUARIOS_ULTIMA", tmp_path / "ultima.txt")
    abertos = []
    abrir = lambda argv, **kw: abertos.append(argv)
    # sem pedido e retrato novo: nada
    (tmp_path / "ultima.txt").write_text("1000", encoding="utf-8")
    assert R.cuidar_usuarios_mc(abrir, pendentes=lambda: 0, rodando=lambda: [], agora=lambda: 1000 + 60) is None
    # com pedido: abre na hora
    assert R.cuidar_usuarios_mc(abrir, pendentes=lambda: 1, rodando=lambda: [], agora=lambda: 1000 + 60) == "aberto"
    assert abertos[-1][-2:] == ["--robo", "usuarios"]
    # já rodando: não abre outro
    assert R.cuidar_usuarios_mc(abrir, pendentes=lambda: 1, rodando=lambda: ["usuarios"], agora=lambda: 2000) == "rodando"
    # retrato velho (2 h): abre sem pedido
    assert R.cuidar_usuarios_mc(abrir, pendentes=lambda: 0, rodando=lambda: [], agora=lambda: 1060 + 2 * 3600 + 1) == "aberto"
    assert len(abertos) == 2
    assert "usuarios" in R.ROBOS


def test_fila_sem_token_nao_derruba_e_avisa_a_cada_2h(tmp_path, monkeypatch):
    import acesso_portal
    monkeypatch.setattr(R, "USUARIOS_ULTIMA", tmp_path / "ultima.txt")
    monkeypatch.setattr(R, "log", lambda *a, **k: None)
    monkeypatch.setattr(acesso_portal, "credenciais", lambda *a, **k: None)
    abertos = []
    abrir = lambda argv, **kw: abertos.append(argv)
    assert R.cuidar_usuarios_mc(abrir, rodando=lambda: [], agora=lambda: 10_000) == "sem_token"
    assert R.cuidar_usuarios_mc(abrir, rodando=lambda: [], agora=lambda: 10_060) is None
    assert abertos == []


def test_fila_engole_systemexit(tmp_path, monkeypatch):
    monkeypatch.setattr(R, "USUARIOS_ULTIMA", tmp_path / "ultima.txt")
    monkeypatch.setattr(R, "log", lambda *a, **k: None)

    def sai():
        raise SystemExit("x")
    assert R.cuidar_usuarios_mc(lambda *a, **k: None, pendentes=sai, rodando=lambda: [], agora=lambda: 1) == "falhou"


def test_portal_sem_token_e_erro_comum(monkeypatch):
    import acesso_portal
    monkeypatch.setattr(acesso_portal, "credenciais", lambda *a, **k: None)
    try:
        U.portal("GET")
    except U.SemToken:
        pass
    else:
        raise AssertionError("devia levantar SemToken")
    assert issubclass(U.SemToken, Exception)


def test_usa_o_token_dos_robos_quando_nao_ha_portal_acesso(monkeypatch):
    import acesso_portal
    vistos = []

    def cred(var_id="PORTAL_ACESSO_ID", var_seg="PORTAL_ACESSO_SEGREDO", cofre="portal-acesso"):
        vistos.append(cofre)
        return ("id", "seg") if cofre == "agua-energia-portal" else None
    monkeypatch.delenv("ROBOS_PORTAL_COFRE", raising=False)
    monkeypatch.setattr(acesso_portal, "credenciais", cred)
    assert U.credencial() == ("id", "seg")
    assert vistos == ["portal-acesso", "agua-energia-portal"]
