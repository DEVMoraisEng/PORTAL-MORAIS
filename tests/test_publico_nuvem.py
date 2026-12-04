"""Endereço público da nuvem (Tarefa 6): mapas.<DOMINIO>, montado no pages.yml. Roda sem rede."""
import json
import re
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
PAGES = (RAIZ / ".github/workflows/pages.yml").read_text(encoding="utf-8")


def test_config_do_publico():
    cfg = json.loads((RAIZ / "nuvem/publico/wrangler.jsonc").read_text(encoding="utf-8"))
    assert cfg["name"] == "publico"
    assert cfg["routes"] == [{"pattern": "mapas.moraisengenhariaeconstrucao.com", "custom_domain": True}]
    assert cfg["main"] == "../src/index.js" and cfg["assets"]["directory"] == "./site"


def test_passos_do_publico_no_pages_yml():
    assert "repository: DEVMoraisEng/SITE-DE-VENDAS" in PAGES and "repository: DEVMoraisEng/SIMULADOR-RESERVA-DO-IP-S" in PAGES
    assert "path: nuvem/entrada/vendas" in PAGES and "path: nuvem/entrada/simulador" in PAGES   # dentro de nuvem/: não entra no conjunto interno
    assert "secrets.LEITURA_REPOS_TOKEN" in PAGES
    assert ("python nuvem/montar_site.py publico . nuvem/entrada/vendas nuvem/entrada/simulador nuvem/publico/site") in PAGES
    assert "npx --yes wrangler@4.171.0 deploy -c nuvem/publico/wrangler.jsonc" in PAGES


def test_ordem_dos_passos():
    pos = lambda s: PAGES.index(s)
    # depois de todos os fetch_*.py (dist/ pronto), antes e fora do caminho do GitHub Pages
    assert pos("python fetch_obras.py") < pos("python nuvem/montar_site.py interno") < pos("python nuvem/montar_site.py publico")
    assert pos("python nuvem/montar_site.py publico") < pos("uses: actions/configure-pages@v5")


def test_passos_do_github_pages_continuam():
    for s in ("actions/configure-pages@v5", "actions/upload-pages-artifact@v3", "actions/deploy-pages@v4"):
        assert s in PAGES


def test_falha_da_cloudflare_nao_derruba_o_pages_antes_da_virada():
    # cada passo da Cloudflare leva continue-on-error até a Tarefa 9
    blocos = re.split(r"(?m)^      - ", PAGES)
    cf = [b for b in blocos if "wrangler@4.171.0" in b or "montar_site.py" in b or "LEITURA_REPOS_TOKEN" in b]
    assert len(cf) >= 5
    assert all("continue-on-error: true" in b for b in cf), [b.splitlines()[0] for b in cf if "continue-on-error: true" not in b]
