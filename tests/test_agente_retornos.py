# -*- coding: utf-8 -*-
"""Retornos da equipe na análise do servidor (11/12/2026): notas no laudo e trava em "conferir"."""
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "servidor"))
from agente_morais import retornos as R  # noqa: E402

REGRAS = [{"id": "G-CAR-1", "alterada_em": "2026-12-01T00:00:00+00:00"},
          {"id": "G-IMP-2", "alterada_em": "2026-12-10T00:00:00+00:00"},
          {"id": "G-NOT-3", "alterada_em": "2026-12-01T00:00:00+00:00"}]


class Supa:
    def __init__(self, linhas):
        self.linhas, self.pedidos = linhas, []

    def rest(self, metodo, caminho, corpo=None, prefer=""):
        self.pedidos.append(caminho)
        return [dict(x) for x in self.linhas]


def _f(rid, tipo, em="2026-12-11T10:00:00+00:00", exp=""):
    return {"regra_id": rid, "tipo": tipo, "em": em, "explicacao": exp}


def test_conta_desde_a_ultima_mudanca_e_trava_com_3_erros():
    supa = Supa([_f("G-CAR-1", "errou", exp="está cotado, a IA não viu")] * 3 + [_f("G-CAR-1", "certo"),
                 _f("G-IMP-2", "errou", em="2026-12-05T00:00:00+00:00")] * 1 +
                [_f("G-IMP-2", "errou")] * 2 +
                [_f("G-NOT-3", "parcial", exp="Ficou bom: achou a grafia · Melhorar: não citar a nota inteira")])
    d = R.carregar(supa, REGRAS)
    assert "regra_id=in.(" in supa.pedidos[0] and "tipo=in.(certo,parcial,errou)" in supa.pedidos[0]
    assert d["G-CAR-1"]["errou"] == 3 and d["G-CAR-1"]["certo"] == 1 and d["G-CAR-1"]["trava"]
    assert d["G-IMP-2"]["errou"] == 2 and not d["G-IMP-2"]["trava"]          # o erro de 05/12 é do texto antigo
    assert d["G-NOT-3"]["parcial"] == 1 and not d["G-NOT-3"]["trava"]
    txt = R.texto(d)
    assert "G-CAR-1: 1 certo, 0 parcial, 3 errou — EM REVISÃO" in txt
    assert "Parcial: Ficou bom: achou a grafia" in txt and "a IA não viu" in txt


def test_mais_acertos_que_erros_nao_trava():
    d = R.carregar(Supa([_f("G-CAR-1", "errou")] * 3 + [_f("G-CAR-1", "certo")] * 4), REGRAS)
    assert not d["G-CAR-1"]["trava"]


def test_travar_troca_so_a_regra_travada():
    d = R.carregar(Supa([_f("G-CAR-1", "errou")] * 3), REGRAS)
    laudo = {"itens": [{"regra": "G-CAR-1", "status": "corrigir", "evidencia": "falta o CPF"},
                       {"regra": "G-IMP-2", "status": "corrigir", "evidencia": "x"},
                       {"regra": "g-car-1", "status": "na"}]}
    assert R.travar(laudo, d) == ["G-CAR-1"]
    assert laudo["itens"][0]["status"] == "conferir" and "Regra em revisão" in laudo["itens"][0]["evidencia"]
    assert "falta o CPF" in laudo["itens"][0]["evidencia"]
    assert laudo["itens"][1]["status"] == "corrigir" and laudo["itens"][2]["status"] == "na"


def test_sem_retorno_nao_muda_nada():
    assert R.texto(R.carregar(Supa([]), REGRAS)) == ""
    assert R.travar({"itens": [{"regra": "G-CAR-1", "status": "ok"}]}, {}) == []
