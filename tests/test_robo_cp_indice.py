# Índice dos comprovantes por mês (robo_cp_indice.py). Dados inventados.
import datetime as dt
import json
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import robo_cp_indice as r  # noqa: E402

AUD = {"dict": {"cc": ["RB 24 QD 06 LT 26", "Escritório"], "f": ["Sanesc Saneamento", "João & Cia"]},
       "cols": {"id": [101, 102, 0, 104, 105], "dp": ["2026-12-23", "2026-11-02", "2026-12-01", None, "2020-01-01"],
                "vp": [182.53, 10, 5, 0, 7], "v": [182.53, 12, 5, 9, 7], "cc": [0, 1, 0, 0, 0], "f": [0, 1, 0, 0, 0],
                "d": ["Ligação de água", "Café", "x", "y", "z"], "nd": ["NF 0012", "", "", "", ""]},
       "anexos": {"itens": {"101": {"mc": {"tp": "tp-1", "parcelas": list("abcdefgh")}, "a": [{"n": "segredo.pdf"}]}}}}


def test_palavras():
    assert r.palavras("Quadra 06, Lote026 - Água") == "QD 6 LOTE026 AGUA"
    assert r.palavras("RB 24 QD06 LT 026") == "RB 24 QD 6 LT 26"
    assert r.palavras(None) == ""


def test_montar_so_pago_com_numero_e_recente():
    m = r.montar(AUD, hoje=dt.date(2026, 12, 28))
    assert sorted(m) == ["2026-11", "2026-12"]
    assert m["2026-12"] == [[101, "2026-12-23", 182.53, 182.53, "Sanesc Saneamento", "RB 24 QD 06 LT 26", "Ligação de água", "tp-1",
                             list("abcdef"), "RB 24 QD 6 LT 26 LIGACAO DE AGUA", "SANESC SANEAMENTO", "LIGACAO DE AGUA NF 12"]]
    assert m["2026-11"][0][7:9] == ["", []]
    assert sorted(r.montar(AUD, meses=1, hoje=dt.date(2026, 12, 28))) == ["2026-12"]


def test_gravar_um_arquivo_por_mes_sem_nome_de_anexo():
    g = {}
    assert r.gravar(AUD, lambda c, b, m: g.__setitem__(c, (json.loads(b), m)))[:2] == (2, 2)
    assert sorted(g) == ["auditoria/cp/2026-11.json", "auditoria/cp/2026-12.json"]
    assert "segredo" not in json.dumps(g)


if __name__ == "__main__":
    for n, f in list(globals().items()):
        if n.startswith("test_"):
            f()
    print("ok")
