# -*- coding: utf-8 -*-
"""robo_mc_ao_vivo.py: acha a obra, faz a conta e só lê. Nomes e valores inventados."""
import json
import pathlib
import sys

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(RAIZ), str(RAIZ / "servidor")]
import robo_fila as F  # noqa: E402
import robo_mc_ao_vivo as R  # noqa: E402


def U(n):
    return "00000000-0000-0000-0000-%012d" % n


OBRAS = [{"id": U(i), "plano": U(100 + i), "nome": n} for i, n in enumerate(
    ["RB 24 QD 06 LT 26", "RB 26 QD 24 LT 06", "RB 24 QD 06 LT 27", "RPB 24 QD 26A", "52 QD 81 LT 09"])]


@pytest.mark.parametrize("pedido,nome", [
    ("RB 24 QD 06 LT 26", "RB 24 QD 06 LT 26"), ("QUADRA 6 LOTE 26", "RB 24 QD 06 LT 26"), ("QD6 LT26", "RB 24 QD 06 LT 26"),
    ("Q06 L26", "RB 24 QD 06 LT 26"), ("QD 24 LT 6", "RB 26 QD 24 LT 06"), ("QD 26A", "RPB 24 QD 26A"), ("QD 081 LT 9", "52 QD 81 LT 09")])
def test_acha_a_obra_certa(pedido, nome):
    obra, varias = R.achar_obra(OBRAS, pedido)
    assert obra and obra["nome"] == nome and varias is None


def test_na_duvida_devolve_a_lista_e_nunca_chuta():
    assert R.achar_obra(OBRAS, "RB 24 QD 06") == (None, ["RB 24 QD 06 LT 26", "RB 24 QD 06 LT 27"])
    assert R.achar_obra(OBRAS, "QD 99 LT 1") == (None, [])
    assert R.achar_obra(OBRAS, "OBRA DA CASA") == (None, [])


def test_nome_inteiro_ganha_de_nome_que_contem():
    obras = [{"id": U(1), "plano": U(2), "nome": "QD 1 LT 2"}, {"id": U(3), "plano": U(4), "nome": "QD 1 LT 2 MURO"}]
    assert R.achar_obra(obras, "QD 1 LT 2")[0]["id"] == U(1)


ORC = [{"index": "1", "name": "FUNDAÇÃO", "totalPlanned": 100, "evolution": 50}, {"index": "1.1", "name": "x", "totalPlanned": 60},
       {"index": "10", "name": "PINTURA", "totalPlanned": 300, "evolution": 0}, {"index": "2", "name": "ALVENARIA", "totalPlanned": 100, "evolution": 100}]
REAL = [{"index": "1", "totalAccomplished": 80}, {"index": "1.1", "totalAccomplished": 80}, {"index": "2.1", "accomplishedProductCost": 30},
        {"index": "2.2", "accomplishedManpowerCost": 20}, {"index": "9", "totalAccomplished": 5}]
TOTAL, SEM, PAGO = {"productAccomplished": 200}, {"productAccomplished": 150}, {"manpowerAccomplished": 90}


def test_conta_da_gestao_de_custos():
    d = R.montar_doc("OBRA X", ORC, REAL, TOTAL, SEM, PAGO, "2026-12-26T12:00:00-03:00")
    assert (d["orcado"], d["realizado"], d["saldo"], d["pago"], d["estoque"]) == (500, 200, 300, 90, 50)
    assert [e["etapa"] for e in d["etapas"]] == ["1 FUNDAÇÃO", "2 ALVENARIA", "9 (fora do orçamento)", "10 PINTURA"]
    assert [e["realizado"] for e in d["etapas"]] == [80, 50, 5, 0]
    assert d["sem_apropriacao"] == 15 and d["evolucao_fisica_pct"] == 30


def test_sem_o_realizado_por_etapa_nao_mostra_zero_como_se_fosse_gasto():
    d = R.montar_doc("OBRA X", ORC, None, TOTAL, None, None, "2026-12-26T12:00:00-03:00")
    assert d["sem_realizado_por_etapa"] is True and d["realizado"] == 200
    assert all(e["realizado"] is None and e["saldo"] is None for e in d["etapas"])
    assert d["pago"] is None and d["estoque"] is None and d["sem_apropriacao"] is None


class Aba:
    """Porteiro de mentira: responde como o Mais Controle e anota tudo o que foi pedido."""

    def __init__(self, vencidas=0, custos=200, paginas=1, etapas=REAL):
        self.pedidos, self.vencidas, self.custos, self.paginas, self.etapas, self.capturas = [], vencidas, custos, paginas, etapas, 0

    def cabecalhos(self, host):
        return {"authorization": "Bearer curto"} if host == R.HOST_LEGACY else {"authorization": "Bearer longo", "company-id": "c", "user-id": "u"}

    def capturar(self, espera):
        self.capturas += 1

    def fetch(self, metodo, url, cab, corpo=None):
        self.pedidos.append((metodo, url, cab, corpo))
        if url.startswith(R.LEGACY):
            if self.vencidas:
                self.vencidas -= 1
                return 401, "x"
            if "tasks-with" in url:
                return 200, json.dumps(self.etapas)
            todas = [{"id": o["id"], "name": o["nome"], "planning": {"id": o["plano"]}} for o in OBRAS]
            ultima = "page=%d&" % (self.paginas - 1) in url
            return 200, json.dumps({"content": todas if ultima else [{"id": U(900), "name": "OUTRA", "planningId": U(901)}],
                                    "totalPages": self.paginas})
        if self.custos != 200:
            return self.custos, "x"
        sp = corpo["variables"]["specification"]
        if "planningId" in sp:
            return 200, json.dumps({"data": {"planningItems": ORC}})
        linha = PAGO if sp["type"] == "PAID" else SEM if sp.get("inventoryFetchType") == "EXCEPT_INVENTORY" else TOTAL
        return 200, json.dumps({"data": {"workAccomplished": [linha]}})


def test_leitura_inteira_e_so_leitura():
    aba = Aba(paginas=3)
    r = R.ler(aba, "QD 06 LT 26")
    d = r["doc"]
    assert r["ok"] and d["obra"] == "RB 24 QD 06 LT 26" and d["realizado"] == 200 and d["lido_em"].endswith("-03:00")
    for metodo, url, cab, corpo in aba.pedidos:
        if metodo == "POST":
            assert url == R.GRAPHQL and corpo["query"] in (R.QUERY_ORCADO, R.QUERY_REALIZADO) and "mutation" not in corpo["query"]
            assert cab == {"authorization": "longo", "company-id": "c"}      # sem "Bearer "
        else:
            assert metodo == "GET" and url.startswith(R.LEGACY + "/managements")
    assert OBRAS[0]["plano"] in "".join(p[1] for p in aba.pedidos)


def test_credencial_vencida_pega_outra_uma_vez():
    aba = Aba(vencidas=1)
    assert R.ler(aba, "QD 06 LT 26")["ok"] and aba.capturas == 1
    with pytest.raises(R.ErroLeitura) as e:
        R.ler(Aba(vencidas=9), "QD 06 LT 26")
    assert e.value.codigo == "MC_SEM_PERMISSAO"


def test_falha_vira_erro_e_nao_zero():
    with pytest.raises(R.ErroLeitura) as e:
        R.ler(Aba(custos=500), "QD 06 LT 26")
    assert e.value.codigo == "MC_CUSTOS_HTTP_500"
    assert R.ler(Aba(etapas={"aviso": "mudou"}), "QD 06 LT 26")["doc"]["sem_realizado_por_etapa"] is True
    with pytest.raises(R.ErroLeitura):
        R.Leitor(Aba())._perguntar("mutation { x }", {})


def test_duvida_e_nao_achada():
    assert R.ler(Aba(), "RB 24 QD 06")["doc"] == {"varias": ["RB 24 QD 06 LT 26", "RB 24 QD 06 LT 27"]}
    assert R.ler(Aba(), "QD 99") == {"ok": False, "erro": "OBRA_NAO_ACHADA"}


def test_log_publico_sem_nome_nem_valor(monkeypatch, capsys):
    entregue = []
    monkeypatch.setattr(R, "buscar", lambda o: R.ler(Aba(), o))
    monkeypatch.setattr(R, "devolver", lambda b, c: entregue.append((b, c)) or True)
    assert R.main(["--busca", "7", "--obra", "QD 06 LT 26"]) == 0
    saiu = capsys.readouterr()
    assert json.loads(saiu.out) == {"situacao": "FEITO", "codigo": "OK", "devolvido": True} and saiu.err == ""
    assert entregue[0][0] == 7 and entregue[0][1]["doc"]["orcado"] == 500
    assert R.main(["--busca", "7", "--obra", "x; rm"]) == 1 and len(entregue) == 1


def test_fila_so_aceita_pedido_no_formato():
    ok = F.argumentos("mc-ao-vivo", {"busca": 7, "obra": "RB 24 QD 06 LT 26"}, True)
    assert ok == (["robo_mc_ao_vivo.py", "--busca", "7", "--obra", "RB 24 QD 06 LT 26"], {})
    for p in ({}, {"busca": 0, "obra": "RB 24"}, {"busca": 7}, {"busca": 7, "obra": "--aplicar"}, {"busca": 7, "obra": "A\nB"},
              {"busca": "7;", "obra": "RB 24"}, {"busca": 7, "obra": "X" * 81}, {"busca": 7, "obra": "RB 24\n"}):
        assert F.argumentos("mc-ao-vivo", p, True) is None
    assert F.marcar_erro_argv(ok[0]) is None and F.apos_gravar(ok[0]) is None
