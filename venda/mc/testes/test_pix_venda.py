# -*- coding: utf-8 -*-
"""Venda criada só com o sinal do Pix e completada com o contrato. Dados inventados."""
import copy

from venda.mc import completar as K
from venda.mc import pix_venda as V
from venda.mc import regras as R

SINAL = {"id": "p1", "plannedValue": 1000.0, "plannedDate": "2026-12-22", "comment": V.COMENTARIO,
         "readjustmentDetail": {"type": {"id": R.TIPO_SINAL}}, "receipts": [{"id": "r", "value": 1000.0}],
         "sumOfReceivedValues": 1000.0}
NOVAS = [{"tipo": R.TIPO_SINAL, "rotulo": "Sinal ato", "valor": 1500.0, "data": "2027-01-02"},
         {"tipo": R.TIPO_PARCELA, "rotulo": "Pré-chaves 1/1", "valor": 200.33, "data": "2027-02-02"},
         {"tipo": R.TIPO_FGTS, "rotulo": "FGTS", "valor": 3000.0, "data": "2028-11-30"}]


def venda(*ps):
    return {"id": "v", "customer": {"id": "cli"}, "tradeReceivable": {"installments": [copy.deepcopy(p) for p in ps]}}


class Erp:
    def __init__(self, v):
        self.v = v

    def alterar_venda(self, _, corpo):
        self.v = copy.deepcopy(corpo)
        for i, p in enumerate(self.v["tradeReceivable"]["installments"]):
            p.setdefault("id", "n%d" % i)

    def ler_venda(self, _):
        return copy.deepcopy(self.v)


def test_completa_abatendo_o_pix_do_sinal(tmp_path, monkeypatch):
    monkeypatch.setenv("MC_BACKUP_VENDAS", str(tmp_path))
    pl = K.plano(venda(SINAL), NOVAS, ["cli"])
    assert [p["valor"] for p in pl["entram"]] == [500.0, 200.33, 3000.0]
    assert pl["corpo"]["tradeReceivable"]["grossValue"] == 4700.33
    erp = Erp(venda(SINAL))
    K.gravar(erp, "v", venda(SINAL), pl)
    assert erp.v["tradeReceivable"]["installments"][0]["id"] == "p1" and list(tmp_path.iterdir())


def test_nao_completa_quando_ha_duvida():
    casos = [(venda(dict(SINAL, comment="outra")), NOVAS, ["cli"], "VENDA_MEXIDA"),
             (venda(SINAL), NOVAS, ["outro"], "COMPRADOR_MUDOU"),
             (venda(dict(SINAL, plannedValue=2000.0)), NOVAS, ["cli"], "PIX_MAIOR_QUE_O_SINAL")]
    for v, n, c, codigo in casos:
        assert K.plano(v, n, c)["codigo"] == codigo


def test_marca_so_na_primeira_linha():
    assert K.pedido({"situacao_atual": "SINAL NO MAIS CONTROLE | COMPLETAR | venda x\nabc"})
    assert not K.pedido({"situacao_atual": "CRIADA | venda x\nCOMPLETAR"})


class ErpCadastro:
    def __init__(self):
        self.det = {"id": "c1", "cpf": "52998224725", "name": "MARA SLVA", "email": "a@b.co", "phones": [{"number": "62900000000"}],
                    "address": {"street": "x"}}
        self.puts = []

    def pedir(self, metodo, caminho, corpo=None):
        if metodo == "PUT":
            self.puts.append(corpo)
            self.det = corpo
        return dict(self.det)


def test_completar_atualiza_o_nome_no_cadastro_sem_mexer_no_resto():
    from venda.mc import completar as K
    erp = ErpCadastro()
    comprador = {"nome": "Mara Silva", "cpf": "52998224725", "email": "", "telefone": "62900000000"}
    venda = {"customer": {"id": "c1"}}
    assert K.cadastro(erp, venda, comprador, False) == "Cadastro do cliente: vai atualizar nome" and not erp.puts
    assert K.cadastro(erp, venda, comprador, True) == "Cadastro do cliente: atualizado nome"
    assert erp.det["name"] == "MARA SILVA" and erp.det["email"] == "a@b.co" and erp.det["address"] == {"street": "x"}
    assert K.cadastro(erp, venda, comprador, True).endswith("sem mudança")
    assert "NÃO conferido" in K.cadastro(erp, venda, dict(comprador, cpf="11144477735"), True)
