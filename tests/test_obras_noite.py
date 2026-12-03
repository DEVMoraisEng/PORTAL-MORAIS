# -*- coding: utf-8 -*-
"""03/12/26 — robô de obras no horário da noite (PDF CORREÇÕES PORTAL, Obras item 1)."""
import datetime as dt
import json
import sys
import pathlib

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parents[1] / "servidor"))

import robo_mc_obras as O  # noqa: E402


def test_janela_da_noite_vira_a_meia_noite():
    assert O.dentro_do_horario("22:00")
    assert O.dentro_do_horario("23:59")
    assert O.dentro_do_horario("03:10")
    assert not O.dentro_do_horario("06:00")
    assert not O.dentro_do_horario("14:00")
    assert not O.dentro_do_horario("21:59")


def test_passou_do_horario_so_com_obras_ate(monkeypatch):
    monkeypatch.delenv("OBRAS_ATE", raising=False)
    assert not O.passou_do_horario("10:00")
    monkeypatch.setenv("OBRAS_ATE", "06:00")
    assert O.passou_do_horario("06:05")
    assert not O.passou_do_horario("05:59")


def _o(i, mudou=False):
    return {"id": str(i), "mudou_no_notion": mudou}


def test_dia_so_as_editadas_no_notion():
    fila = [_o(1, True), _o(2), _o(3, True), _o(4)]
    assert [o["id"] for o in O.escolher_do_turno(fila, "dia", 35)] == ["1", "3"]


def test_noite_pula_as_ja_vistas_e_respeita_o_lote():
    fila = [_o(i) for i in range(1, 11)]
    sel = O.escolher_do_turno(fila, "noite", 3, feitas={"1", "2"})
    assert [o["id"] for o in sel] == ["3", "4", "5"]


def test_modo_normal_como_antes():
    fila = [_o(i) for i in range(5)]
    assert len(O.escolher_do_turno(fila, "", 2)) == 2


def test_cede_a_vez_a_quem_espera(tmp_path):
    (tmp_path / "obras.json").write_text(json.dumps({"fase": "trabalhando"}), encoding="utf-8")
    assert O.alguem_esperando(str(tmp_path)) == ""
    (tmp_path / "bases.json").write_text(json.dumps({"fase": "esperando a vez"}), encoding="utf-8")
    assert O.alguem_esperando(str(tmp_path)) == "bases"


def test_feitas_anotadas(tmp_path, monkeypatch):
    monkeypatch.setenv("OBRAS_FEITAS", str(tmp_path / "f.json"))
    O.anotar_feita("a")
    O.anotar_feita("b")
    assert O.ler_feitas() == {"a", "b"}


def test_fila_env_por_quem_chama(tmp_path, monkeypatch):
    monkeypatch.setenv("MC_CENTRAL", str(tmp_path))
    import importlib
    import robo_fila as R
    importlib.reload(R)
    assert R.env_do_robo_de_obras("contas", "robo_mc_obras.py") == {"OBRAS_MODO": "dia"}
    assert R.env_do_robo_de_obras("contas", "robo_mc_contas.py") == {}
    e = R.env_do_robo_de_obras("obras", "robo_mc_obras.py")
    assert e["OBRAS_MODO"] == "noite" and e["OBRAS_LOTE"]
    assert R.dentro_da_noite(dt.datetime(2026, 12, 3, 23, 0))
    assert not R.dentro_da_noite(dt.datetime(2026, 12, 3, 6, 30))


def test_noite_roda_lotes_ate_esvaziar(tmp_path, monkeypatch):
    monkeypatch.setenv("MC_CENTRAL", str(tmp_path))
    import importlib
    import robo_fila as R
    importlib.reload(R)
    R.LOGS.mkdir(parents=True, exist_ok=True)
    chamadas = []

    def lote():
        chamadas.append(1)
        txt = "FILA VAZIA" if len(chamadas) == 3 else "Completar: 8"
        (R.LOGS / "saida-obras.txt").write_text(txt, encoding="utf-8")
        return 0

    assert R.obras_noite(agora=lambda: dt.datetime(2026, 12, 3, 22, 5), dormir=lambda s: None, lote=lote) == 0
    assert len(chamadas) == 3


def test_fora_da_noite_um_lote_so(tmp_path, monkeypatch):
    monkeypatch.setenv("MC_CENTRAL", str(tmp_path))
    import importlib
    import robo_fila as R
    importlib.reload(R)
    chamadas = []
    R.obras_noite(agora=lambda: dt.datetime(2026, 12, 3, 10, 0), dormir=lambda s: None,
                  lote=lambda: chamadas.append(1) or 0)
    assert len(chamadas) == 1


def test_cliente_sem_ltda():
    assert O.sem_sufixo_empresa("MORAIS FLORENÇA SPE LTDA") == "MORAIS FLORENÇA SPE"
    assert O.sem_sufixo_empresa("FULANO S.A.") == "FULANO"
    assert O.sem_sufixo_empresa("LTDA") == "LTDA"
    b = O.buscas_cliente("MORAIS FLORENÇA SPE LTDA")
    assert b[0] == "MORAIS FLORENÇA SPE" and "MORAIS FLORENÇA SPE LTDA" in b and b[-1] == "MORAIS FLORE"
