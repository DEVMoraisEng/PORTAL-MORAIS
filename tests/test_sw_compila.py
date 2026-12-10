"""O sw.js precisa compilar: um comentário fechado antes da hora (ex.: `mkLink*/` dentro de /* ... */) quebra o arquivo
inteiro, o navegador recusa o service worker novo e os aparelhos ficam presos na versão velha, sem aviso."""
import shutil
import subprocess
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parent.parent


@pytest.mark.skipif(shutil.which("node") is None, reason="precisa do node")
def test_sw_js_compila():
    r = subprocess.run(["node", "--check", str(RAIZ / "sw.js")], capture_output=True, text=True, encoding="utf-8", errors="replace")
    assert r.returncode == 0, r.stderr.strip().splitlines()[-3:]
