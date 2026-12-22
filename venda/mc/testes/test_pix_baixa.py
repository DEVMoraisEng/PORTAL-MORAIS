# -*- coding: utf-8 -*-
"""venda/mc/pix_baixa.py — baixa do Pix pago. Notion e ERP falsos, só dados inventados (repositório público)."""
import copy

from venda.mc import pix_baixa as M
from venda.mc import regras as R
from venda.mc.erp import ErpErro

VID = "11111111-2222-3333-4444-555555555555"
CONTA = {"id": "c1", "agency": "1111", "account": "22222", "accountDigit": "3"}


def parcela(pid, valor, tipo=R.TIPO_SINAL, comment=None, data="2026-12-22", recibos=()):
    return {"id": pid, "plannedValue": valor, "plannedDate": data, "comment": comment,
            "readjustmentDetail": {"type": {"id": tipo}},
            "receipts": [dict(r) for r in recibos], "sumOfReceivedValues": sum(r["value"] for r in recibos)}


def venda(*ps):
    return {"id": VID, "tradeReceivable": {"installments": list(ps)}}


def pix(txid="TXIDTESTE0001", valor=1000.0, tipo="SINAL", data="2026-12-22", **x):
    return dict({"txid": txid, "tipo": tipo, "valor": valor, "data": data, "banco": "756", "agencia": "1111",
                 "conta": "22222-3"}, **x)


class Notion:
    def pagina(self, _):
        return {"properties": {"MC - VENDA ID": {"type": "rich_text", "rich_text": [{"plain_text": VID}]}}}


class Erp:
    user_id = "u"

    def __init__(self, v, falha=False, sem_efeito=False, contas=(CONTA,)):
        self.v, self.falha, self.sem_efeito, self.contas, self.baixas = v, falha, sem_efeito, list(contas), []

    def ler_venda(self, _):
        return copy.deepcopy(self.v)

    def contas_bancarias(self):
        return self.contas

    def receber_parcela(self, pid, valor, data, conta, resp=""):
        self.baixas.append((pid, valor, data, conta))
        if self.falha:
            raise ErpErro("x")
        if self.sem_efeito:
            return
        p = [p for p in self.v["tradeReceivable"]["installments"] if p["id"] == pid][0]
        p["receipts"].append({"id": "rec%d" % len(self.baixas), "value": valor, "receivingDate": data})
        p["sumOfReceivedValues"] += valor


def rodar(erp, tmp_path, lista, aplicar=True):
    return M.processar("pg", lista, Notion(), erp, M.Livro(tmp_path), aplicar=aplicar)


def um(r):
    return (r["itens"][0]["situacao"], r["itens"][0]["codigo"])


def test_baixa_uma_vez_so(tmp_path):
    erp = Erp(venda(parcela("s1", 1000.0)))
    assert um(rodar(erp, tmp_path, [pix()])) == ("BAIXADO", "OK")
    assert erp.baixas == [("s1", 1000.0, "2026-12-22", "c1")]
    assert um(rodar(erp, tmp_path, [pix()])) == ("JA_BAIXADO", "ROBO")
    assert len(erp.baixas) == 1


def test_previa_nao_grava_nem_anota(tmp_path):
    erp = Erp(venda(parcela("s1", 1000.0)))
    assert rodar(erp, tmp_path, [pix()], aplicar=False)["situacao"] == "PREVIA"
    assert not erp.baixas and not list(tmp_path.iterdir())


def test_baixa_a_mao_nao_repete(tmp_path):
    feito = {"id": "mao", "value": 1000.0, "receivingDate": "2026-12-22"}
    erp = Erp(venda(parcela("s1", 1000.0, recibos=[feito])))
    assert um(rodar(erp, tmp_path, [pix()])) == ("CONFERIR", "PARECE_BAIXADO_A_MAO")
    outro = {"id": "mao", "value": 300.0, "receivingDate": "2026-12-20"}
    erp = Erp(venda(parcela("s1", 1000.0, recibos=[outro]), parcela("s2", 1000.0, data="2027-01-22")))
    assert um(rodar(erp, tmp_path, [pix()])) == ("CONFERIR", "HA_BAIXA_A_MAO")
    assert not erp.baixas


def test_tentativa_sem_resposta_nunca_repete(tmp_path):
    for kw, codigo in (({"falha": True}, "ERP_RECUSOU"), ({"sem_efeito": True}, "NAO_CONFIRMOU")):
        d = tmp_path / codigo
        d.mkdir()
        erp = Erp(venda(parcela("s1", 1000.0)), **kw)
        assert um(rodar(erp, d, [pix()])) == ("CONFERIR", codigo)
        assert um(rodar(erp, d, [pix()])) == ("CONFERIR", "TENTATIVA_ANTERIOR")
        assert len(erp.baixas) == 1


def test_reserva_e_sinal_cada_um_na_sua_parcela(tmp_path):
    erp = Erp(venda(parcela("s1", 1000.0), parcela("pr", 500.0, comment="Pré-reserva (já recebida)")))
    r = rodar(erp, tmp_path, [pix("TXIDRESERVA01", 500.0, "RESERVA", "2026-12-20"), pix("TXIDSINAL0001")])
    assert [i["situacao"] for i in r["itens"]] == ["BAIXADO", "BAIXADO"]
    assert [b[0] for b in erp.baixas] == ["pr", "s1"]


def test_duvidas_nao_gravam(tmp_path):
    casos = [(venda(parcela("f", 1000.0, tipo=R.TIPO_FGTS)), pix(), (CONTA,), "SEM_PARCELA_DE_SINAL"),
             (venda(parcela("s1", 900.0)), pix(), (CONTA,), "VALOR_MAIOR_QUE_A_PARCELA"),
             (venda(parcela("s1", 1000.0)), pix(agencia="9999"), (CONTA,), "CONTA_DO_PIX_NAO_ACHADA"),
             (venda(parcela("s1", 1000.0)), pix(), (CONTA, dict(CONTA, id="c2")), "CONTA_DO_PIX_NAO_ACHADA")]
    for v, p, contas, codigo in casos:
        erp = Erp(v, contas=contas)
        assert um(rodar(erp, tmp_path, [p])) == ("CONFERIR", codigo)
        assert not erp.baixas


def test_item_incompleto_e_repetido_sao_ignorados():
    assert [p["txid"] for p in M.ler_pix([pix(), pix(), pix("curto"), pix("TXIDSEMDATA01", data=""),
                                          pix("TXIDZERO00001", 0)])] == ["TXIDTESTE0001"]


def test_fila_so_grava_com_a_trava_propria():
    from servidor import robo_fila as F
    pedido = {"pageId": "a" * 32, "pix": [pix()]}
    assert "--aplicar" not in F.argumentos("mc-pix-baixa", pedido, False)[0]
    assert "--aplicar" in F.argumentos("mc-pix-baixa", pedido, True)[0]
    assert F.argumentos("mc-pix-baixa", {"pageId": "a" * 32, "pix": []}, True) is None


class ErpListaMagra(Erp):
    """Como o Mais Controle real: a lista não traz agência nem número, só o detalhe."""
    def __init__(self, v, detalhes):
        super().__init__(v, contas=[{"id": i, "name": d["name"]} for i, d in detalhes.items()])
        self.detalhes, self.lidos = detalhes, []

    def conta_bancaria(self, i):
        self.lidos.append(i)
        return self.detalhes[i]


def test_conta_vem_do_detalhe(tmp_path):
    erp = ErpListaMagra(venda(parcela("s1", 1000.0)), {
        "a": {"name": "OUTRA", "agency": "1111", "account": "99999", "accountDigit": "0"},
        "b": {"name": "OBRA SICOOB", "agency": "1111", "account": "22222", "accountDigit": "3"}})
    assert um(rodar(erp, tmp_path, [pix()]))[0] == "BAIXADO"
    assert erp.baixas[0][3] == "b"


def test_conta_com_numero_no_nome_le_so_ela(tmp_path):
    erp = ErpListaMagra(venda(parcela("s1", 1000.0)), {
        "a": {"name": "OUTRA", "agency": None, "account": None},
        "b": {"name": "OBRA SICOOB 22222-3", "agency": None, "account": None}})
    assert um(rodar(erp, tmp_path, [pix()]))[0] == "BAIXADO"
    assert erp.baixas[0][3] == "b"


def test_nome_sem_sicoob_ou_agencia_diferente_nao_vale(tmp_path):
    for nome, agencia in (("OBRA ITAU 22222-3", None), ("OBRA SICOOB 22222-3", "9999")):
        erp = ErpListaMagra(venda(parcela("s1", 1000.0)), {"b": {"name": nome, "agency": agencia, "account": None}})
        assert um(rodar(erp, tmp_path, [pix()]))[1] == "CONTA_DO_PIX_NAO_ACHADA"
        assert erp.baixas == []


def test_portal_sem_numero_acha_pelo_nome_exato(tmp_path):
    erp = ErpListaMagra(venda(parcela("s1", 1000.0)), {
        "a": {"name": "Empresa X - Sicoob 2", "agency": "1111", "agencyDigit": "0", "account": "99999"},
        "b": {"name": "Empresa X - Sicoob", "agency": "1111", "agencyDigit": "0", "account": "22222"}})
    r = rodar(erp, tmp_path, [pix(conta="", agencia="1111-0", nome="EMPRESA X - SICOOB")])
    assert um(r)[0] == "BAIXADO" and erp.baixas[0][3] == "b" and erp.lidos == ["b"]


def test_portal_sem_numero_nao_arrisca(tmp_path):
    for nome, agencia, nomes in (("EMPRESA X - SICOOB", "9999-9", ["Empresa X - Sicoob"]),
                                 ("EMPRESA X - SICOOB", "1111-0", ["Empresa X - Sicoob", "EMPRESA X  SICOOB"]),
                                 ("EMPRESA X - ITAU", "1111-0", ["Empresa X - Itau"]),
                                 ("", "1111-0", ["Empresa X - Sicoob"])):
        erp = ErpListaMagra(venda(parcela("s1", 1000.0)),
                            {str(i): {"name": n, "agency": "1111", "agencyDigit": "0"} for i, n in enumerate(nomes)})
        assert um(rodar(erp, tmp_path, [pix(conta="", agencia=agencia, nome=nome)]))[1] == "CONTA_DO_PIX_NAO_ACHADA"
        assert erp.baixas == []
