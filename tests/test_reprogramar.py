# -*- coding: utf-8 -*-
"""Novo fluxo do aditivo assinado no Mais Controle (venda/mc/reprogramar.py). Venda fictícia; nenhuma chamada de verdade."""
import copy
import json

import pytest

from venda.mc import reprogramar as RP
from venda.mc import regras as R
from venda.mc import retrato as RT

TABS = {"INCC-M": "t-incc", "IPCA + 1% a.m.": "t-ipca"}


def parc(i, data, tipo, raw, tab=None, recebido=0.0, quitada=False):
    return {"id": i, "plannedDate": data, "plannedValue": raw, "received": quitada, "sumOfReceivedValues": recebido,
            "pendingValue": 0 if quitada else round(raw - recebido, 2), "receipts": [{"value": recebido}] if recebido else [],
            "readjustmentDetail": {"type": {"id": tipo}, "table": {"id": TABS[tab], "name": tab} if tab else None, "rawValue": raw}}


def venda():
    ps = [parc("s1", "2026-06-10", R.TIPO_SINAL, 10000, recebido=10000, quitada=True),
          parc("p1", "2026-07-10", R.TIPO_PARCELA, 1000, "INCC-M", 1000, True),
          parc("p3", "2026-09-10", R.TIPO_PARCELA, 1000, "INCC-M", recebido=300)]
    ps += [parc("a%d" % k, "2027-%02d-10" % (k + 1), R.TIPO_PARCELA, 1000, "INCC-M") for k in range(10)]
    ps += [parc("b1", "2027-12-10", R.TIPO_INTERMEDIARIA, 21000, "INCC-M"), parc("f1", "2028-11-30", R.TIPO_FGTS, 20000),
           parc("f2", "2028-11-30", R.TIPO_FINANCIAMENTO, 37000)]
    return {"id": "v-1", "readjustmentEnabled": True, "work": {"name": RT.OBRA}, "description": "CASA 01",
            "tradeReceivable": {"installments": ps, "taxWithhold": 0, "grossValue": 100000, "value": 100000}}


FICAM = ["s1", "p1", "p3", "f1"]
LINHAS = [{"t": "pre", "v": 1500, "n": 12, "d": "2027-01-10", "i": 1, "u": 0}, {"t": "balao", "v": 13000, "n": 1, "d": "2027-12-10", "i": 1, "u": 0},
          {"t": "fin", "v": 37000, "n": 1, "d": "2028-11-30", "i": 1, "u": 0}]


def test_hash_igual_ao_do_portal():
    assert RP.hash_ids([]) == "811c9dc5"
    assert RP.hash_ids(["b", "a"]) == "08876b46"   # o mesmo número está em worker/test/reprogramar.test.mjs do PORTAL-API


def test_troca_so_as_abertas_e_mantem_o_valor():
    pl = RP.plano(venda(), LINHAS, RP.hash_ids(FICAM), TABS)
    assert pl["acao"] == "ALTERAR" and pl["ficam"] == 4 and pl["saem"] == 12 and pl["entram"] == 14
    inst = pl["corpo"]["tradeReceivable"]["installments"]
    assert {p.get("id") for p in inst if p.get("id")} == set(FICAM)
    assert round(sum(p["readjustmentDetail"]["rawValue"] for p in inst), 2) == 100000
    nova = [p for p in inst if not p.get("id") and p["readjustmentDetail"]["type"]["id"] == R.TIPO_PARCELA][0]
    assert nova["readjustmentDetail"]["table"] == {"id": "t-incc", "name": "INCC-M"} and nova["readjustmentDetail"]["reference"] == 2
    assert nova["comment"] == "Pré-chaves 1/12"
    assert pl["corpo"]["tradeReceivable"]["numberOfInstallments"] == len(inst)
    assert venda()["tradeReceivable"]["installments"][0]["id"] == "s1"   # a venda lida não muda


def test_recusa_sem_gravar():
    with pytest.raises(RP.Recusa) as e:
        RP.plano(venda(), LINHAS, "deadbeef", TABS)
    assert e.value.codigo == "MC_MUDOU"
    menos = [dict(LINHAS[0]), dict(LINHAS[1], v=12999.99), dict(LINHAS[2])]
    with pytest.raises(RP.Recusa) as e:
        RP.plano(venda(), menos, RP.hash_ids(FICAM), TABS)
    assert e.value.codigo == "VALOR_DA_CASA"
    v = venda(); v["readjustmentEnabled"] = False
    with pytest.raises(RP.Recusa) as e:
        RP.plano(v, LINHAS, RP.hash_ids(FICAM), TABS)
    assert e.value.codigo == "VENDA_NAO_REAJUSTAVEL"
    with pytest.raises(RP.Recusa) as e:
        RP.plano(venda(), LINHAS, RP.hash_ids(FICAM), {"INCC-M": "t-incc"} if False else {})
    assert e.value.codigo == "TABELA_DE_REAJUSTE"


def test_pedido_repetido_nao_faz_nada_e_conferir():
    pl = RP.plano(venda(), LINHAS, RP.hash_ids(FICAM), TABS)
    depois = copy.deepcopy(pl["corpo"])
    for k, p in enumerate(depois["tradeReceivable"]["installments"]):
        p.setdefault("id", "n%d" % k)
        p.setdefault("received", False)
    RP.conferir(depois, pl)
    assert RP.plano(depois, LINHAS, RP.hash_ids(FICAM), TABS)["acao"] == "NADA"
    depois["tradeReceivable"]["installments"].pop()
    with pytest.raises(Exception):
        RP.conferir(depois, pl)


def test_linhas_do_pedido():
    assert RP.ler_linhas(json.dumps([["pre", 1500, 12, "2027-01-31", 1, 1400]]))[0]["u"] == 1400
    ns = RP.parcelas_novas(RP.ler_linhas([["pre", 100, 3, "2027-01-31", 1, 50]]))
    assert [p["data"] for p in ns] == ["2027-01-31", "2027-02-28", "2027-03-31"] and ns[-1]["valor"] == 50
    for ruim in ("x", "[]", json.dumps([["permuta", 1, 1, "2027-01-10", 1, 0]]), json.dumps([["pre", -1, 1, "2027-01-10", 1, 0]]),
                 json.dumps([["pre", 1, 1, "10/01/2027", 1, 0]]), json.dumps([["pre", 1, 1, "2027-01-10", 1]])):
        with pytest.raises(RP.Recusa):
            RP.ler_linhas(ruim)


def test_financiamento_so_baixa_e_vencida_fica():
    v = venda()
    # parcela pré de 2027-01-10 vencida no corte de 2027-02-01 fica como está
    corte = "2027-02-01"
    ficam = FICAM + ["a0"]
    linhas = [{"t": "pre", "v": 1000, "n": 9, "d": "2027-02-10", "i": 1, "u": 0}, {"t": "balao", "v": 21000, "n": 1, "d": "2027-12-10", "i": 1, "u": 0}]
    # sem financiamento em aberto no pedido, mas a venda tem f2 (financiamento): recusa
    with pytest.raises(RP.Recusa) as e:
        RP.plano(v, linhas, RP.hash_ids(["s1", "p1", "p3", "f1", "a0"]), TABS, corte)
    assert e.value.codigo == "FINANCIAMENTO"
    # financiamento baixa 2.000 e o cliente paga no balão
    ok = linhas[:1] + [{"t": "balao", "v": 23000, "n": 1, "d": "2027-12-10", "i": 1, "u": 0}, {"t": "fin", "v": 35000, "n": 1, "d": "2028-11-30", "i": 1, "u": 0}]
    pl = RP.plano(v, ok, RP.hash_ids(["s1", "p1", "p3", "f1", "a0"]), TABS, corte)
    assert pl["acao"] == "ALTERAR" and "a0" in pl["ids_ficam"]
    fin = [p for p in pl["corpo"]["tradeReceivable"]["installments"] if p["readjustmentDetail"]["type"]["id"] == R.TIPO_FINANCIAMENTO and not p.get("id")]
    assert len(fin) == 1 and fin[0]["readjustmentDetail"]["table"] is None and fin[0]["plannedValue"] == 35000
    # subir o financiamento: recusa
    sobe = linhas[:1] + [{"t": "balao", "v": 19000, "n": 1, "d": "2027-12-10", "i": 1, "u": 0}, {"t": "fin", "v": 39000, "n": 1, "d": "2028-11-30", "i": 1, "u": 0}]
    with pytest.raises(RP.Recusa) as e:
        RP.plano(v, sobe, RP.hash_ids(["s1", "p1", "p3", "f1", "a0"]), TABS, corte)
    assert e.value.codigo == "FINANCIAMENTO"


def test_fgts_novo_entra_e_sai_das_pre_chaves():
    v = venda()
    inst = [p for p in v["tradeReceivable"]["installments"] if p["id"] != "f1"]
    inst[-1] = parc("f2", "2028-11-30", R.TIPO_FINANCIAMENTO, 57000)
    v["tradeReceivable"]["installments"] = inst
    linhas = [{"t": "pre", "v": 614.93, "n": 10, "d": "2027-01-10", "i": 1, "u": 0},
              {"t": "balao", "v": 21000, "n": 1, "d": "2027-12-10", "i": 1, "u": 0},
              {"t": "fin", "v": 57000, "n": 1, "d": "2028-11-30", "i": 1, "u": 0},
              {"t": "fgts", "v": 3850.70, "n": 1, "d": "2028-11-30", "i": 1, "u": 0}]
    h = RP.hash_ids(["s1", "p1", "p3"])
    pl = RP.plano(v, RP.ler_linhas([[l[k] for k in ("t", "v", "n", "d", "i", "u")] for l in linhas]), h, TABS)
    assert pl["acao"] == "ALTERAR" and pl["fgts"] == 3850.70
    nova = [p for p in pl["corpo"]["tradeReceivable"]["installments"] if p.get("comment") == "FGTS"]
    assert nova[0]["readjustmentDetail"]["type"]["id"] == R.TIPO_FGTS and nova[0]["readjustmentDetail"]["table"] is None
    depois = copy.deepcopy(pl["corpo"])
    for k, p in enumerate(depois["tradeReceivable"]["installments"]):
        p.setdefault("id", "n%d" % k)
        p.setdefault("receipts", [])
    RP.conferir(depois, pl)
    assert RP.plano(depois, linhas, h, TABS)["acao"] == "NADA"   # pedido repetido
    with pytest.raises(RP.Recusa) as e:
        RP.plano(venda(), [LINHAS[0], dict(LINHAS[1], v=9149.30), LINHAS[2], linhas[3]], RP.hash_ids(FICAM), TABS)  # já tem FGTS
    assert e.value.codigo == "FGTS"
