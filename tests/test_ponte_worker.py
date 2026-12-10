# -*- coding: utf-8 -*-
"""Ponte do login único no Worker (nuvem/src/ponte.js): roda os testes do Node e confere o interruptor."""
import json
import pathlib
import re
import shutil
import subprocess

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


def wrangler():
    txt = (RAIZ / "nuvem" / "wrangler.jsonc").read_text(encoding="utf-8")
    return json.loads(re.sub(r"^\s*//.*$", "", txt, flags=re.M))


@pytest.mark.skipif(not NODE, reason="sem Node")
def test_testes_do_worker_passam():
    r = subprocess.run([NODE, "--test", "nuvem/ponte.test.mjs"], cwd=RAIZ, capture_output=True, text=True, encoding="utf-8")
    assert r.returncode == 0, r.stdout[-3000:] + r.stderr[-2000:]


def test_ponte_nasce_desligada():
    v = wrangler()["vars"]
    assert v["PONTE_LIGADA"] == "nao"


def test_vars_da_ponte_apontam_para_o_login_de_hoje():
    v = wrangler()["vars"]
    login = (RAIZ / "login.html").read_text(encoding="utf-8")
    api = re.search(r'const API = "([^"]+)"', login).group(1)
    assert v["APPS_SCRIPT_URL"] == api
    assert v["ACCESS_EQUIPE"] == "broad-butterfly-d124"
    assert "ACCESS_AUD" in v


def test_segredo_da_ponte_nao_fica_no_wrangler():
    assert "PONTE_SEGREDO" not in wrangler().get("vars", {})
