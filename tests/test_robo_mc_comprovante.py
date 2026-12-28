# -*- coding: utf-8 -*-
"""robo_mc_comprovante.py: acha o comprovante, só lê e não conta nada no log. Nomes e valores inventados.
Usa o LeitorMC de verdade (robo_mc_anexos.py) com um Mais Controle de mentira."""
import json
import pathlib
import sys

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(RAIZ), str(RAIZ / "servidor")]
import robo_fila as F  # noqa: E402
import robo_mc_anexos as A  # noqa: E402
import robo_mc_comprovante as R  # noqa: E402

TP, PARC, BAIXA = ("%08d-0000-0000-0000-000000000000" % i for i in (1, 2, 3))
NOTA = {"id": "n1", "name": "NF Fulano.pdf", "sizeInBytes": 10}
COMP = {"id": "c1", "name": "1.000,00 - Fulano.pdf", "sizeInBytes": 10}


class Erp:
    def __init__(self, pastas, falha=None, titulo=None):
        self.pastas, self.falha, self.pedidos, self.titulo = pastas, falha, [], titulo

    def pedir(self, metodo, caminho, corpo=None, params=None):
        self.pedidos.append((metodo, caminho))
        if self.falha and self.falha[0] in caminho + str((params or {}).get("origin")):
            raise RuntimeError(self.falha[1])
        if caminho == "/folder":
            return [{"id": "p", "files": self.pastas.get((params["origin"], params["id"]), [])}] if (params["origin"], params["id"]) in self.pastas else []
        if caminho.endswith("/overview") and self.titulo:      # como o Mais Controle de verdade: sem as baixas
            return {"tradePayableOverview": {"id": TP}}
        if caminho.startswith("/trade-payables/"):
            return self.titulo or {"installments": []}
        if caminho.endswith("/overview"):
            return {"tradePayableOverview": {"id": TP}, "paids": [{"id": BAIXA, "payingDate": "2026-12-23"}]}
        if caminho.startswith("/folder/"):
            return {"files": []}
        if caminho.startswith("/file/"):
            return {"url": "https://arquivos.mc/%s?assinatura=SEGREDO" % caminho.split("/")[2]}
        raise AssertionError(caminho)


class Resp:
    def __init__(self, status=200, corpo=b"%PDF"):
        self.status_code, self.corpo = status, corpo

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def iter_content(self, n):
        for i in range(0, len(self.corpo), n):
            yield self.corpo[i:i + n]


class Http:
    def __init__(self, get=None, put=200):
        self._get, self._put, self.subiu = get or Resp(), put, []

    def get(self, url, **k):
        return self._get

    def put(self, url, data=None, headers=None, **k):
        self.subiu.append((url, data, headers["content-type"]))
        return Resp(self._put)


class Portal:
    def __init__(self):
        self.idas = []

    def __call__(self, corpo):
        self.idas.append(corpo)
        if corpo["op"] == "lugares":
            return {"ok": True, "lugares": [{"url": "https://dep/%d" % i, "mime": "application/pdf"} for i, _ in enumerate(corpo["arquivos"])]}
        return {"ok": True}


@pytest.fixture(autouse=True)
def sem_pausa(monkeypatch):
    monkeypatch.setattr(A.time, "sleep", lambda s: None)


CHEIO = {("TRADE_PAYABLE", TP): [NOTA], ("PAID", BAIXA): [COMP]}


def rodar(pastas=CHEIO, tudo=False, http=None, falha=None, titulo=None):
    erp, portal, http = Erp(pastas, falha, titulo), Portal(), http or Http()
    r = R.atender(A.LeitorMC(erp), portal, http, 7, TP, [PARC], tudo)
    return r, erp, portal, http


def test_so_o_comprovante_e_conta_o_resto():
    r, erp, portal, http = rodar()
    assert [a["nome"] for a in r["arquivos"]] == [COMP["name"]] and r["arquivos"][0]["comprovante"] is True
    assert r["outros"] == 1 and http.subiu == [("https://dep/0", b"%PDF", "application/pdf")]
    assert {m for m, _ in erp.pedidos} == {"GET"}
    assert "SEGREDO" not in json.dumps([portal.idas, r])


def _titulo(*parcelas):
    return {"id": TP, "installments": [dict(id=i, paid=bool(b), paids=[{"id": x, "payingDate": "2026-12-23"} for x in b]) for i, b in parcelas]}


def test_a_baixa_que_so_aparece_no_titulo():
    OUTRA, B2 = "outra", "b2"
    pastas = {**CHEIO, ("PAID", B2): [dict(COMP, id="c9", name="de outra parcela.pdf")]}
    r, erp, *_ = rodar(pastas, titulo=_titulo((PARC, [BAIXA]), (OUTRA, [B2])))
    assert [a["nome"] for a in r["arquivos"]] == [COMP["name"]] and r["outros"] == 1
    assert {m for m, _ in erp.pedidos} == {"GET"}


def test_pago_sem_achar_a_baixa_nunca_vira_nao_tem():
    pago = {"installments": [{"id": PARC, "paid": True, "paids": []}]}
    for titulo in (pago, _titulo(("x", [BAIXA]), ("y", []))):
        with pytest.raises(R.ErroLeitura) as e:
            rodar({("TRADE_PAYABLE", TP): [NOTA]}, titulo=titulo)
        assert e.value.codigo == "MC_SEM_BAIXA"
    r, *_ = rodar({("TRADE_PAYABLE", TP): [dict(COMP, name="COMPROVANTE.pdf")]}, titulo=pago)     # já tem no lançamento
    assert len(r["arquivos"]) == 1
    r, *_ = rodar({("TRADE_PAYABLE", TP): [NOTA]}, titulo=_titulo((PARC, [])))                     # em aberto: não tem mesmo
    assert r["arquivos"] == [] and r["outros"] == 1


def test_nome_sem_extensao_ganha_a_do_arquivo():
    f = R.com_extensao
    assert f("Pix 23.12.26", b"%PDF-1.7") == "Pix 23.12.26.pdf" and f("Pix", b"\xff\xd8\xff\xe0") == "Pix.jpg"
    assert f("a.PDF", b"x") == "a.PDF" and f("a", b"<html>") == "a" and f("", b"\x89PNG\r\n\x1a\n") == "arquivo.png"
    assert len(f("n" * 300, b"%PDF-")) == 120


def test_com_tudo_vem_o_comprovante_primeiro():
    r, *_ = rodar(tudo=True)
    assert [a["comprovante"] for a in r["arquivos"]] == [True, False] and r["outros"] == 0


def test_comprovante_anexado_no_lancamento_tambem_vale():
    r, *_ = rodar({("TRADE_PAYABLE", TP): [NOTA, dict(COMP, name="Comprovação pix.pdf"), dict(COMP, id="c2", name="COMPROVANTE.pdf")]})
    assert len(r["arquivos"]) == 2


def test_sem_comprovante_responde_vazio_e_nao_pede_lugar():
    r, _, portal, _ = rodar({("TRADE_PAYABLE", TP): [NOTA]})
    assert r == {"ok": True, "arquivos": [], "outros": 1} and portal.idas == []


@pytest.mark.parametrize("falha,codigo", [(("PAID", "HTTP 500"), "MC_FALHOU"), (("overview", "HTTP 500"), "MC_FALHOU"),
                                         (("overview", "HTTP 401"), "PORTEIRO_FORA")])
def test_falha_de_leitura_nunca_vira_nao_tem_comprovante(falha, codigo):
    with pytest.raises(R.ErroLeitura) as e:
        rodar({("TRADE_PAYABLE", TP): [NOTA]}, falha=falha)
    assert e.value.codigo == codigo


def test_arquivo_grande_ou_que_nao_baixa(monkeypatch):
    monkeypatch.setattr(R, "MAX_BYTES", 5)
    for pastas, http in [(CHEIO, None), ({("PAID", BAIXA): [dict(COMP, sizeInBytes=0)]}, Http(Resp(corpo=b"123456")))]:
        with pytest.raises(R.ErroLeitura) as e:
            rodar(pastas, http=http)
        assert e.value.codigo == "ARQUIVO_GRANDE_DEMAIS"
    monkeypatch.setattr(R, "MAX_BYTES", 100)
    for http, codigo in [(Http(Resp(403)), "MC_ARQUIVO_HTTP_403"), (Http(put=400), "DEPOSITO_HTTP_400"), (Http(Resp(corpo=b"")), "ARQUIVO_VAZIO")]:
        with pytest.raises(R.ErroLeitura) as e:
            rodar(http=http)
        assert e.value.codigo == codigo


def test_no_maximo_seis():
    r, *_ = rodar({("PAID", BAIXA): [dict(COMP, id="c%d" % i) for i in range(9)]})
    assert len(r["arquivos"]) == 6 and r["outros"] == 3


def test_o_log_so_tem_codigo_e_quantidade(monkeypatch, capsys):
    portal = Portal()
    monkeypatch.setattr(R, "buscar", lambda *a: {"ok": True, "arquivos": [{"nome": "Fulano.pdf", "bytes": 1, "comprovante": True}], "outros": 0})
    assert R.main(["--busca", "7", "--tp", TP], portal) == 0
    saida = capsys.readouterr()
    assert "Fulano" not in saida.out + saida.err and json.loads(saida.out)["arquivos"] == 1
    assert portal.idas[0]["op"] == "concluir" and portal.idas[0]["id"] == 7
    for ruim in (["--busca", "0", "--tp", TP], ["--busca", "7"], ["--busca", "7", "--tp", "x"], ["--busca", "7", "--parcelas", ",".join([PARC] * 7)]):
        assert R.main(ruim, portal) == 1


def test_fila_monta_o_comando_e_recusa_pedido_torto():
    ok = {"busca": 7, "tp": TP, "parcelas": [PARC], "tudo": True}
    assert F.argumentos("mc-comprovante", ok, False) == (["robo_mc_comprovante.py", "--busca", "7", "--tp", TP, "--parcelas", PARC, "--tudo"], {})
    assert F.argumentos("mc-comprovante", {"busca": 7, "tp": "", "parcelas": [PARC]}, True) == (["robo_mc_comprovante.py", "--busca", "7", "--parcelas", PARC], {})
    for ruim in ({}, {"busca": 7}, dict(ok, busca="7;x"), dict(ok, tp="--tudo"), dict(ok, parcelas="x"), dict(ok, parcelas=["x"]), dict(ok, parcelas=[PARC] * 7)):
        assert F.argumentos("mc-comprovante", ruim, True) is None
