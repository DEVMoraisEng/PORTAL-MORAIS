# -*- coding: utf-8 -*-
"""Leitura avulsa dos recebimentos (23/12/2026): só lê a venda e anota valor e data. Dados fictícios."""
import json

from venda.mc import recebimentos as M


class Notion:
    def __init__(self, props):
        self.props, self.gravado = props, None

    def pagina(self, _):
        return {"properties": self.props}

    def gravar_texto_longo(self, _p, _props, coluna, texto):
        self.gravado = (coluna, json.loads(texto))


class Erp:
    def ler_venda(self, _):
        return {"tradeReceivable": {"installments": [{"receipts": [{"value": 1000.5, "receivingDate": "2026-12-01"}]}, {"receipts": []}]}}


def _texto(s):
    return {"type": "rich_text", "rich_text": [{"plain_text": s, "text": {"content": s}}]}


def test_ler_anota_sem_apagar_o_resultado_anterior():
    n = Notion({"MC - VENDA ID": _texto("9"), "MC - RECEBIMENTOS": _texto('{"situacao":"OK","itens":{"SINAL":{}}}')})
    assert M.ler("p", n, Erp())["situacao"] == "LIDO"
    coluna, j = n.gravado
    assert coluna == "MC - RECEBIMENTOS" and j["situacao"] == "OK" and "SINAL" in j["itens"]
    assert j["recibos"] == [{"valor": 1000.5, "data": "2026-12-01"}] and j["lidoEm"]


def test_ler_sem_venda_nao_grava():
    n = Notion({})
    assert M.ler("p", n, Erp())["situacao"] == "SEM_VENDA" and n.gravado is None
