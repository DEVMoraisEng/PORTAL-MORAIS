# Dados inventados.
import acerto_casas as ac

CAT = "Devolução sinal / entrada /  vlr a mais creditado"


def pag(desc, vp, cc="RUA A", cat=CAT):
    return {"c": cat, "cc": cc, "vp": vp, "v": vp, "dp": "2026-12-01", "f": "FULANO", "d": desc, "id": 1, "np": "1"}


def test_casa_da_descricao():
    assert ac.casa_da_descricao("DEV VALORES A MAIOR - CASA 01") == 1
    assert ac.casa_da_descricao("DEVOLUÇÃO VALORES - CASA - 2") == 2
    assert ac.casa_da_descricao("devolução cs 03 - cliente") == 3
    assert ac.casa_da_descricao("DEVOLUÇÃO VALOR A MAIS CREDITADO") is None
    assert ac.casa_da_descricao("CASA 1 E CASA 2") is None


def test_montar():
    vendas = [{"endereco": "Rua A", "casa": 1.0}, {"endereco": "Rua A", "casa": 2.0}]
    pad = lambda s: " ".join(s.split()).upper()
    pagar = [["RUA A", "FULANO", CAT, "2027-01-05", 500.0, 500.0, "DEV CASA 2", 7, "2", "CONTA"],
             ["RUA A", "X", "Outra", "2027-01-05", 1.0, 1.0, "x", 8, "1", ""]]
    fat = [{"id": 3, "obra": 4, "np": 1, "cc": "RUA A", "desc": "Sinal CASA 1", "cliente": "C", "natureza": "Sinal"}]
    rec = [{"id": 3, "obra": 4, "np": 1, "v": 5000.0, "data": "2026-11-01"},
           {"id": 9, "obra": 4, "np": 1, "v": 1.0, "data": ""}]
    r = ac.montar(vendas, pad, [pag("DEV CASA 01", 1000.0), pag("IPVA e multas casa 1", 200.0),
                                pag("DEV CASA 1", 5.0, cc="FORA"), pag("material", 3.0, cat="Materiais")], pagar, fat, rec)
    assert r["casas"] == {"RUA A": [1, 2]} and r["enderecos"] == {"RUA A": "RUA A"}
    assert [(x["v"], x["pago"], x["casa"], x["tipo"]) for x in r["devolucoes"]["RUA A"]] == [
        (1000.0, True, 1, "DEV"), (200.0, True, 1, "ABAT"), (500.0, False, 2, "DEV")]
    assert [(x["v"], x["casa"]) for x in r["recebimentos"]["RUA A"]] == [(5000.0, 1)]
    assert list(r["devolucoes"]) == ["RUA A"]
