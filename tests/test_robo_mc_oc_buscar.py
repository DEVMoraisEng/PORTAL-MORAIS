# -*- coding: utf-8 -*-
"""robo_mc_oc_buscar.py: a OC do Mais Controle no formato da Conferência OC × NF. Dados inventados."""
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import robo_mc_oc_buscar as B  # noqa: E402
import robo_fila as R  # noqa: E402

# formato parecido com o GraphQL de Compras (itens por centro de custo, nome no insumo de origem)
DETALHE_GQL = {"data": {"purchaseOrder": {"nodes": [{
    "id": "oc-1", "number": 4521, "creationDate": "2026-12-10T13:00:00Z", "totalValue": 151.0, "freightValue": 0,
    "supplier": {"name": "FORNECEDOR EXEMPLO", "document": "00.000.000/0001-91"},
    "work": {"name": "OBRA EXEMPLO"},
    "costCenters": [
        {"name": "CC 1", "items": [
            {"id": "i1", "quantity": 2, "unitValue": 50.5, "totalValue": 101.0,
             "originItem": {"name": "TUBO PVC 100MM", "code": "1020", "unit": {"symbol": "BR"}}}]},
        {"name": "CC 2", "items": [
            {"id": "i2", "quantity": "10", "unitValue": "5,00",
             "originItem": {"name": "JOELHO 90 100MM", "code": "1031", "unit": "UN"}}]},
    ]}]}}}
# solicitação de compra na mesma tela: tem quantidade mas não tem preço — não pode virar item
SOLICITACAO = {"data": {"purchaseRequest": {"nodes": [{"costCenters": [{"items": [
    {"id": "s1", "requestedAmount": 2, "originItem": {"name": "TUBO PVC 100MM"}}]}]}]}}}


def test_itens_e_cabecalho_do_graphql():
    doc, erro = B.montar_doc("4521", [DETALHE_GQL, SOLICITACAO, DETALHE_GQL], None, None)
    assert erro == ""
    assert [i["descricao"] for i in doc["itens"]] == ["TUBO PVC 100MM", "JOELHO 90 100MM"]
    assert doc["itens"][0] == {"codigo": "1020", "descricao": "TUBO PVC 100MM", "unidade": "BR", "quantidade": 2.0,
                               "valor_unitario": 50.5, "valor_total": 101.0, "valor_desconto": None, "valor_ipi": None}
    assert doc["itens"][1]["quantidade"] == 10.0 and doc["itens"][1]["valor_unitario"] == 5.0
    assert doc["itens"][1]["valor_total"] == 50.0 and doc["itens"][1]["unidade"] == "UN"
    assert doc["fornecedor_nome"] == "FORNECEDOR EXEMPLO"
    assert doc["fornecedor_cnpj"] == "00.000.000/0001-91"
    assert doc["obra_ou_destino"].startswith("OBRA EXEMPLO")   # + centros de custo, como no mapa (oc_do_no)
    assert doc["data_emissao"] == "10/12/2026"
    assert doc["totais"]["valor_total"] == 151.0
    assert doc["totais"]["valor_produtos"] == 151.0
    assert doc["numero"] == "4521"


def test_rest_plano_e_sem_itens():
    rest = {"content": [{"id": 9, "number": "4521", "provider": {"tradeName": "OUTRO EXEMPLO", "cnpj": "11222333000181"},
                         "items": [{"description": "AREIA MEDIA", "productCode": "A1", "amount": 3, "unitPrice": 120, "unit": "M3"}]}]}
    doc, _ = B.montar_doc("4521", [rest], None, None)
    assert doc["itens"] == [{"codigo": None, "descricao": "AREIA MEDIA", "unidade": "M3", "quantidade": 3.0, "valor_unitario": 120.0,
                             "valor_total": 360.0, "valor_desconto": None, "valor_ipi": None}]
    assert doc["fornecedor_nome"] == "OUTRO EXEMPLO" and doc["fornecedor_cnpj"] == "11222333000181"
    assert B.montar_doc("4521", [SOLICITACAO], None, None) == (None, "OC_SEM_ITENS")


def test_tabela_da_tela_quando_as_respostas_nao_tem_itens():
    tabela = {"cab": ["Código", "Descrição", "Unid.", "Qtde", "Valor unitário", "Total"],
              "linhas": [["1020", "TUBO PVC 100MM", "BR", "2", "50,50", "101,00"], ["", "", "", "", "", ""]]}
    doc, _ = B.montar_doc("7", [], None, tabela)
    assert doc["itens"] == [{"codigo": "1020", "descricao": "TUBO PVC 100MM", "unidade": "BR", "quantidade": 2.0,
                             "valor_unitario": 50.5, "valor_total": 101.0, "valor_desconto": None, "valor_ipi": None}]
    assert "tabela" in doc["alertas"][0]


def test_estrutura_sem_valores():
    e = json.dumps(B.esqueleto(DETALHE_GQL))
    for segredo in ("FORNECEDOR EXEMPLO", "00.000.000", "TUBO", "50.5", "OBRA EXEMPLO"):
        assert segredo not in e
    assert "unitValue" in e and "originItem" in e


def test_fila_monta_o_pedido_mc_oc():
    assert R.argumentos("mc-oc", {"busca": 7, "numero": "4521"}, False) == (
        ["robo_mc_oc_buscar.py", "--busca", "7", "--numero", "4521"], {})
    assert R.argumentos("mc-oc", {"busca": "7; rm", "numero": "4521"}, False) is None
    assert R.argumentos("mc-oc", {"busca": 7, "numero": "45-21"}, False) is None
    assert R.argumentos("mc-oc", {"busca": 0, "numero": "1"}, False) is None
    assert R.marcar_erro_argv(["robo_mc_oc_buscar.py", "--busca", "7", "--numero", "4521"]) is None


def test_main_devolve_e_imprime_so_o_resumo(monkeypatch, capsys):
    enviados = []
    monkeypatch.setattr(B, "buscar", lambda busca, numero: {"ok": True, "doc": {"itens": [{"descricao": "X"}],
                                                                                 "fornecedor_nome": "SEGREDO"}})
    monkeypatch.setattr(B, "devolver", lambda busca, corpo: enviados.append((busca, corpo)) or True)
    assert B.main(["--busca", "7", "--numero", "004521"]) == 0
    out = capsys.readouterr().out.strip().splitlines()[-1]
    assert json.loads(out) == {"situacao": "FEITO", "codigo": "OK", "itens": 1, "devolvido": True}
    assert "SEGREDO" not in out
    assert enviados[0][0] == 7
    assert B.main(["--busca", "7", "--numero", "abc"]) == 1


def test_teto_de_tempo_devolve_demorou_e_libera_a_fila(monkeypatch, capsys):
    import time as _t
    enviados, saiu = [], []
    monkeypatch.setattr(B, "PRAZO_S", 0.2)
    monkeypatch.setattr(B, "buscar", lambda busca, numero: _t.sleep(0.6) or {"ok": True, "doc": {"itens": [1]}})
    monkeypatch.setattr(B, "devolver", lambda busca, corpo: enviados.append(corpo) or True)
    monkeypatch.setattr(B.os, "_exit", lambda c: saiu.append(c))
    B.main(["--busca", "7", "--numero", "4521"])
    assert saiu == [0]
    assert enviados[0]["erro"] == "DEMOROU"
    assert '"codigo": "DEMOROU"' in capsys.readouterr().out


# formato real do Mais Controle (16/12, nomes dos campos lidos da busca 10031; valores inventados):
# o detalhe não traz itens; eles vêm numa lista à parte, por tarefa, com pricePurchased/quantityPurchased
DETALHE_LEGADO = {"id":"oc-9","number":10031,"value":160.0,"freightPrice":10.0,"taxes":0,"discount":0,"addition":0,
  "creationDate":"2026-12-15T12:00:00Z","buyerName":"COMPRADOR","purchaseStatus":"APPROVED",
  "participant":{"id":"p1","cpf":None,"cnpj":"00.000.000/0001-91","name":"FORNECEDOR X","corporateName":"FORNECEDOR X LTDA","type":"SUPPLIER"},
  "costCentreDetails":[{"id":"c1","name":"OBRA EXEMPLO - CC","secondaryId":"x","purchaseRequestNumber":77}],
  "invoicing":{"id":"f1","name":"MORAIS","cpfCnpj":"11.111.111/0001-11"}}
ITENS_LEGADO = [{"id":"t1","task":{"id":"k","name":"HIDRAULICA","index":"1","discriminator":"T"},"type":"X",
  "work":{"id":"w","cei":None,"name":"OBRA EXEMPLO","status":"A","customer":{"id":"c","name":"CLIENTE"},"planning":{"id":"p"}},
  "items":[{"id":"i1","description":None,"creationDate":"2026","quotationItem":{"id":"q","code":"1020","name":"TUBO PVC 100MM","unit":"BR","@type":"x","group":"g","itemId":"ii","description":None,"creationDate":"x","discriminator":"d","quantityQuoted":2},"pricePurchased":50.0,"quantityPurchased":2,"hasQuotationOnQuotationItem":True},
           {"id":"i2","description":None,"creationDate":"2026","quotationItem":{"id":"q2","code":"1031","name":"JOELHO","unit":"UN","quantityQuoted":10},"pricePurchased":5.0,"quantityPurchased":10,"hasQuotationOnQuotationItem":True}],
  "opened":True,"origin":"o","position":1,"creationDate":"x","hasQuotation":True,"purchaseRequestInfo":{"id":"r","number":77}}]


def test_itens_do_formato_real_price_purchased():
    doc, erro = B.montar_doc("10031", [DETALHE_LEGADO, ITENS_LEGADO, {"number": 10031}], None, None)
    assert erro == ""
    assert [(i["codigo"], i["descricao"], i["unidade"], i["quantidade"], i["valor_unitario"], i["valor_total"])
            for i in doc["itens"]] == [("1020", "TUBO PVC 100MM", "BR", 2.0, 50.0, 100.0),
                                       ("1031", "JOELHO", "UN", 10.0, 5.0, 50.0)]
    assert doc["fornecedor_nome"] == "FORNECEDOR X" and doc["fornecedor_cnpj"] == "00.000.000/0001-91"
    assert doc["totais"]["valor_total"] == 160.0 and doc["totais"]["frete"] == 10.0


class _AbaLista:
    """Lista GraphQL falsa: só devolve a OC se a faixa de datas pedida cobrir a criação dela (10 por página)."""
    def __init__(self, ocs):
        self.ocs, self.pedidos = ocs, []

    def fetch(self, metodo, url, cab, corpo):
        v = corpo["variables"]
        self.pedidos.append(json.loads(json.dumps(v)))
        esp = v["specification"]
        dentro = [o for o in self.ocs if esp["startDate"][:10] <= o["creationDate"][:10] <= esp["endDate"][:10]]
        n = v.get("first") or 10
        ini = int(v.get("after") or 0)
        pag = dentro[ini:ini + n]
        fim = ini + n < len(dentro)
        return 200, json.dumps({"data": {"purchaseOrder": {"nodes": pag, "pageInfo": {
            "hasNextPage": fim, "endCursor": str(ini + n) if fim else None}}}})


def test_oc_fora_da_faixa_de_datas_da_tela_e_achada(monkeypatch):
    import datetime as dt
    hoje = dt.date.today()
    ocs = [{"id": "o%d" % n, "number": n, "creationDate": (hoje - dt.timedelta(days=(10040 - n))).isoformat() + "T10:00:00Z"}
           for n in range(10040, 9990, -1)]
    visto = {"tipo": "graphql", "url": "https://x/graphql", "cab": {},
             "query": "query ($first: Int, $after: String, $specification: X) { purchaseOrder(first: $first) { nodes { id } } }",
             "vars": {"first": 10, "after": None, "specification": {
                 "startDate": hoje.isoformat() + "T00:00:00.000Z", "endDate": hoje.isoformat() + "T23:59:59.999Z"}}}
    monkeypatch.setattr(B.OCS, "capturar_lista", lambda aba: visto)
    aba = _AbaLista(ocs)
    no = B.achar_no_da_oc(aba, "10030")
    assert no and no["number"] == 10030
    assert aba.pedidos[0]["first"] == 40
    assert aba.pedidos[0]["specification"]["startDate"].endswith("T00:00:00.000Z")
    assert aba.pedidos[0]["specification"]["startDate"][:10] < hoje.isoformat()
    assert B.esqueleto(B.VARS_LISTA)["specification"] == {"startDate": "txt", "endDate": "txt"}
