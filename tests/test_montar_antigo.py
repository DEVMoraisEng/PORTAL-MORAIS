"""O endereço antigo (GitHub Pages, sem login) só leva telas e os JSON da lista fechada. Roda sem rede."""
import json
import re
import shutil
import sys
from pathlib import Path

import pytest

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "nuvem"))
import montar_antigo as ma  # noqa: E402
import robo_mc_medidores as rm  # noqa: E402

PAGES = (RAIZ / ".github/workflows/pages.yml").read_text(encoding="utf-8")
LIG = {"ok": True, "updated_at": "x", "schema": [{"opcoes": ["FULANO 529.982.247-25"]}],
       "ligacoes": [{"id": "1", "obra": "JD X QD 01 LT 02 CS 1", "uc": "999", "status": "NÃO LIGADO", "sens": {"CPF": True},
                     "v": {"STATUS": "NÃO LIGADO", "FEZ A SOLICITAÇÃO?": "NÃO", "RESPONSÁVEL": "FULANO", "UC": "999"}}]}


@pytest.fixture
def portal(tmp_path):
    """Cópia do repositório com o dist/ que o workflow gera na hora (dado inventado)."""
    p = tmp_path / "portal"
    shutil.copytree(RAIZ, p, ignore=shutil.ignore_patterns(".git", "node_modules", "__pycache__", "_antigo", "site"))
    d = p / "dist"
    (d / "pos_obra").mkdir(parents=True, exist_ok=True)
    for n in ("vendas", "data_vendas", "docs", "documentos", "obras", "schema", "portal", "pos_obra", "pos_obra/1", "novo_qualquer"):
        (d / (n + ".json")).write_text('{"x": "FULANO 529.982.247-25"}', encoding="utf-8")
    (d / "mapa_vendas.json").write_text('{"ok": true, "rows": [{"id": "1", "comCliente": true}]}', encoding="utf-8")
    (d / "obras_sinc.json").write_text('{"obras": {"a": "b"}}', encoding="utf-8")
    (d / "ligacoes.json").write_text(json.dumps(LIG), encoding="utf-8")
    return p


def nomes(s):
    return {f.relative_to(s).as_posix() for f in s.rglob("*") if f.is_file()}


def test_so_vai_o_que_esta_na_lista(portal, tmp_path):
    s = tmp_path / "antigo"
    ma.montar_antigo(portal, s)
    n = nomes(s)
    assert {x for x in n if Path(x).suffix in ma.DADO} == ma.MANTER | {ma.LIGACOES}
    assert not [x for x in n if x.endswith((".py", ".gs", ".md", ".sql", ".yml")) or x.startswith(("tests/", "servidor/", "supabase/", "nuvem/"))]
    assert not [x for x in n if x.endswith(".json") and "529.982.247-25" in (s / x).read_text(encoding="utf-8")]


def test_telas_redirecionamento_e_corretores_continuam(portal, tmp_path):
    s = tmp_path / "antigo"
    ma.montar_antigo(portal, s)
    n = nomes(s)
    assert {f.name for f in RAIZ.glob("*.html")} | {f.name for f in RAIZ.glob("*.js")} <= n
    assert set(ma.ms.PUBLICO_PORTAL) <= n
    assert (s / "virada.json").read_bytes() == (RAIZ / "virada.json").read_bytes()


def test_robo_dos_medidores_acha_as_mesmas_obras(portal, tmp_path):
    s = tmp_path / "antigo"
    ma.montar_antigo(portal, s)
    d = rm._validar_ligacoes(json.loads((s / ma.LIGACOES).read_text(encoding="utf-8")))
    assert rm.obras_da_aba(d) == rm.obras_da_aba(LIG) != {}
    assert "FULANO" not in json.dumps(d) and "999" not in json.dumps(d)


@pytest.mark.parametrize("linha", [{"cliente": "FULANO"}, {"comCliente": "FULANO"}])
def test_dado_pessoal_no_mapa_para_a_publicacao(portal, tmp_path, linha):
    (portal / "dist/mapa_vendas.json").write_text(json.dumps({"rows": [linha]}), encoding="utf-8")
    with pytest.raises(SystemExit):
        ma.montar_antigo(portal, tmp_path / "antigo")
    assert not (tmp_path / "antigo").exists()


def test_workflow_empacota_so_a_pasta_montada():
    assert re.search(r"upload-pages-artifact@v3\n\s+with:\n\s+path: '_antigo'", PAGES)
    pos = PAGES.index
    assert pos("montar_site.py publico") < pos("montar_antigo.py . _antigo") < pos("run: rm -rf nuvem") < pos("upload-pages-artifact@v3")
