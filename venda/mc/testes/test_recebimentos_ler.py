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
        return {"tradeReceivable": {"installments": [
            {"readjustmentDetail": {"type": {"id": M.ITENS["ENTRADA"]["tipo"]}}, "receipts": [{"value": 1000.5, "receivingDate": "2026-12-01"}]},
            {"receipts": []}]}}

    def obras(self):
        return [{"id": "o1", "name": "RUA A LT 1"}]

    def recebimentos(self, obra_id=None):
        v = lambda i, desc, cli: {"saleId": i, "workName": "RUA A LT 1", "description": desc, "customerName": cli}
        return [v("5", "CASA 01 (Distrato)", "Fulano de Teste"), v("6", "CASA 01", "Fulano de Teste"),
                v("7", "CASA 02", "Fulano de Teste")]


def _texto(s):
    return {"type": "rich_text", "rich_text": [{"plain_text": s, "text": {"content": s}}]}


def test_ler_anota_sem_apagar_o_resultado_anterior():
    n = Notion({"MC - VENDA ID": _texto("9"), "MC - RECEBIMENTOS": _texto('{"situacao":"OK","itens":{"SINAL":{}}}')})
    assert M.ler("p", n, Erp())["situacao"] == "LIDO"
    coluna, j = n.gravado
    assert coluna == "MC - RECEBIMENTOS" and j["situacao"] == "OK" and "SINAL" in j["itens"]
    assert j["recibos"] == [{"valor": 1000.5, "data": "2026-12-01", "item": "ENTRADA"}] and j["lidoEm"]


def test_ler_casa_sem_id_acha_a_venda_pelo_cliente_e_nao_grava_o_id():
    casa = {"ENDEREÇO": {"type": "title", "title": [{"plain_text": "RUA A LT 1"}]}, "CASA": {"type": "number", "number": 1}}
    n = Notion({**casa, "CLIENTES": _texto("Fulano de Teste")})
    assert M.ler("p", n, Erp())["situacao"] == "LIDO"
    assert n.gravado[0] == "MC - RECEBIMENTOS" and n.gravado[1]["recibos"][0]["item"] == "ENTRADA"
    n = Notion({**casa, "CLIENTES": _texto("Outra Pessoa")})
    assert M.ler("p", n, Erp())["situacao"] == "SEM_VENDA" and n.gravado[1]["recibos"] == []
