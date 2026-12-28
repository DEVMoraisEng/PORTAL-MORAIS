# -*- coding: utf-8 -*-
"""robo_mc_documento.py: acha o documento da obra, só lê e não conta nada no log. Nomes inventados."""
import json
import pathlib
import sys

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(RAIZ), str(RAIZ / "servidor")]
import robo_fila as F  # noqa: E402
import robo_mc_anexos as A  # noqa: E402
import robo_mc_documento as D  # noqa: E402


def u(i):
    return "%08d-0000-0000-0000-000000000000" % i


def arq(i, nome, **k):
    return dict({"id": u(i), "name": nome, "sizeInBytes": 10}, **k)


PASTAS = [
    {"id": "p1", "name": "PROJETOS", "files": [arq(1, "RB24 ARQ R01.pdf", createdAt="2026-10-01T10:00:00"), arq(2, "RB24 ARQ R02.pdf", createdAt="2026-12-01T10:00:00"),
                                               arq(3, "RB24 ARQ R02.dwg"), arq(4, "ESTRUTURAL", extension="pdf")]},
    {"id": "p2", "name": "DOCUMENTOS OBRA", "files": [arq(5, "Certidão de inteiro teor.pdf"), arq(6, "ART execução.pdf"), arq(7, "Escritura.pdf"), arq(8, "tmp.pdf", temporary=True)]},
    {"id": "p3", "name": "Contratos de Vendas e Financiamento", "files": [arq(9, "Contrato XYZ.pdf")]},
]
OBRAS = [{"workId": u(100), "planningId": u(200), "name": "RB 24 QD 06 LT 26"}, {"workId": u(101), "planningId": u(201), "name": "RB 24 QD 06 LT 2 CS 01"},
         {"workId": u(102), "planningId": u(202), "name": "RB 24 QD 06 LT 2 CS 02"}]


class Erp:
    def __init__(self, falha=""):
        self.pedidos, self.falha = [], falha

    def pedir(self, metodo, caminho, corpo=None, params=None):
        self.pedidos.append((metodo, caminho, params))
        if self.falha and caminho.startswith(self.falha):
            raise RuntimeError("HTTP 500")
        if caminho == "/managements":
            return {"content": OBRAS, "totalPages": 1}
        if caminho == "/folder":
            assert params == {"id": u(100), "origin": "PLANNING"}
            return PASTAS
        if caminho.startswith("/file/"):
            return "https://arquivos.mc/%s?assinatura=SEGREDO" % caminho.split("/")[2]
        raise AssertionError(caminho)


class Resp:
    def __init__(self, status=200, corpo=b"%PDF-1.4"):
        self.status_code, self.corpo = status, corpo

    def __enter__(self):
        return self

    def __exit__(self, *a):
        return False

    def iter_content(self, n):
        yield self.corpo


class Http:
    def __init__(self):
        self.subiu = []

    def get(self, url, **k):
        return Resp()

    def put(self, url, data=None, headers=None, **k):
        self.subiu.append(url)
        return Resp()


def roda(quer="", obra="RB 24 QD 6 LT 26", ids=(), erp=None):
    erp, http, ditos = erp or Erp(), Http(), []

    def portal(c):
        ditos.append(c)
        return {"lugares": [{"url": "https://dep/%d" % i, "mime": "application/pdf"} for i in range(len(c["arquivos"]))]}
    r = D.atender(A.LeitorMC(erp), portal, http, 7, obra, quer, list(ids))
    assert all(m == "GET" for m, *_ in erp.pedidos), "só lê"
    return r, http, ditos


@pytest.mark.parametrize("quer, nomes", [
    ("PROJETO ARQUITETONICO", ["RB24 ARQ R02.pdf", "RB24 ARQ R01.pdf"]), ("A CERTIDAO", ["Certidão de inteiro teor.pdf"]), ("MATRICULA", ["Certidão de inteiro teor.pdf"]),
    ("RT", ["ART execução.pdf"]), ("ESCRITURA", ["Escritura.pdf"]), ("PROJETO ESTRUTURAL", ["ESTRUTURAL.pdf"]), ("CONTRATO", ["Contrato XYZ.pdf"]),
])
def test_acha_pelo_jeito_que_a_pessoa_fala(quer, nomes):
    r, http, _ = roda(quer)
    assert [a["nome"] for a in r["arquivos"]] == nomes and len(http.subiu) == len(nomes)
    assert r["obra"] == "RB 24 QD 06 LT 26"


def test_dwg_fica_de_fora_mas_e_contado_e_papel_do_comprador_e_marcado():
    assert roda("ARQUITETONICO")[0]["outros"] == 1
    assert roda("ARQUITETONICO DWG")[0]["arquivos"][0]["nome"].startswith("RB24 ARQ R02.dwg")
    assert roda("CONTRATO")[0]["arquivos"][0]["reservado"] is True
    assert roda("ESCRITURA")[0]["arquivos"][0]["reservado"] is False


def test_nao_achou_ou_achou_demais_devolve_opcoes_sem_baixar():
    r, http, ditos = roda("ALVARA")
    assert r["achou"] is False and r["total"] == 8 and not r["arquivos"] and not http.subiu and not ditos
    r, _, _ = roda("PROJETO")           # a pasta PROJETOS tem 3 que abrem fácil
    assert len(r["arquivos"]) == 3
    assert roda("", ids=[u(5)])[0]["arquivos"][0]["nome"] == "Certidão de inteiro teor.pdf"
    with pytest.raises(D.ErroLeitura, match="ARQUIVO_SAIU"):
        roda("", ids=[u(77)])


def test_obra_em_duvida_nunca_chuta():
    r, http, _ = roda("ESCRITURA", obra="RB 24 QD 6 LT 2")
    assert r["obras"] == ["RB 24 QD 06 LT 2 CS 01", "RB 24 QD 06 LT 2 CS 02"] and not http.subiu
    with pytest.raises(D.ErroLeitura, match="OBRA_NAO_ACHADA"):
        roda("ESCRITURA", obra="RB 99 QD 1 LT 1")


def test_leitura_pela_metade_nao_vira_nao_tem():
    with pytest.raises(D.ErroLeitura, match="MC_FALHOU"):
        roda("ESCRITURA", erp=Erp("/folder"))


def test_pedido_da_fila():
    p = {"busca": 7, "obra": "RB 24 QD 6 LT 26", "quer": "ESCRITURA", "ids": []}
    assert F.argumentos("mc-documento", p, False) == (["robo_mc_documento.py", "--busca", "7", "--obra", "RB 24 QD 6 LT 26", "--quer", "ESCRITURA"], {})
    assert F.argumentos("mc-documento", dict(p, quer="", ids=[u(1)]), False)[0][-2:] == ["--ids", u(1)]
    for ruim in ({"busca": "x"}, {"obra": "--aplicar"}, {"obra": ""}, {"quer": ""}, {"quer": "a;b"}, {"ids": ["1"]}, {"ids": [u(1)] * 4}, {"ids": "x"}):
        assert F.argumentos("mc-documento", dict(p, **ruim), False) is None, ruim


def test_saida_sem_nome(capsys, monkeypatch):
    monkeypatch.setattr(D, "buscar", lambda *a: {"ok": True, "obra": "RB 24", "arquivos": [{"nome": "Escritura Fulano.pdf"}]})
    assert D.main(["--busca", "7", "--obra", "RB 24", "--quer", "ESCRITURA"], portal=lambda c: {"ok": True}) == 0
    s = capsys.readouterr()
    assert json.loads(s.out) == {"situacao": "FEITO", "codigo": "OK", "arquivos": 1, "devolvido": True}
    assert "Fulano" not in s.out + s.err
    assert D.main(["--busca", "7", "--obra", "rb;24", "--quer", "X"], portal=None) == 1
