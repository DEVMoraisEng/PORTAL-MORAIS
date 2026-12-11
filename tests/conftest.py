# -*- coding: utf-8 -*-
"""Põe a raiz do repositório no sys.path — os robôs (robo_mc_*.py,
fetch_*.py) vivem na raiz, não em pacote instalado."""
import sys
from pathlib import Path

RAIZ = str(Path(__file__).resolve().parent.parent)
if RAIZ not in sys.path:
    sys.path.insert(0, RAIZ)


# 10/12/2026: os testes do Agente de Projetos e do robô de correções escreviam no log de verdade do servidor
# (_central/logs). Agora cada teste grava numa pasta temporária.
import importlib  # noqa: E402

import pytest  # noqa: E402

SERVIDOR = str(Path(__file__).resolve().parent.parent / "servidor")


@pytest.fixture(autouse=True)
def _log_em_pasta_temporaria(tmp_path, monkeypatch):
    if SERVIDOR not in sys.path:
        sys.path.insert(0, SERVIDOR)
    for nome in ("agente_morais.base", "robo_correcoes"):
        try:
            mod = importlib.import_module(nome)
        except Exception:
            continue
        monkeypatch.setattr(mod, "LOGS", tmp_path / "logs")
    yield
