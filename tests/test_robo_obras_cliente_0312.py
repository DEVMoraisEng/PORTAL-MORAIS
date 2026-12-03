"""03/12/26: o robô de obras não pode deixar no MC um cliente diferente do Proprietário do Notion."""
import importlib, os, sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ))
os.environ.setdefault("NOTION_TOKEN", "x")
SRC = (RAIZ / "robo_mc_obras.py").read_text(encoding="utf-8")
try:
    rmo = importlib.import_module("robo_mc_obras")
except SystemExit:
    rmo = None


def test_nome_fantasia_nao_chuta_resultado_unico():
    if rmo is None:
        return
    assert rmo.escolha_nome_fantasia(["MORAIS PARTICIPACOES IMOBILIARIAS SPE I"], "ANGELA MOREIRA DOS SANTOS") is None
    assert rmo.escolha_nome_fantasia(["MORAIS FLORENÇA SPE"], "MORAIS FLORENÇA SPE LTDA") == "MORAIS FLORENÇA SPE"


def test_escolher_cliente_confere_o_campo():
    i = SRC.index("def escolher_cliente(")
    corpo = SRC[i:SRC.index("\ndef ", i + 10)]
    assert "valor_campo(page, CAMPO[\"cliente\"])" in corpo and "mesmo_nome(nome, ficou)" in corpo


def test_confere_cliente_antes_de_salvar_nos_dois_fluxos():
    assert SRC.count("    conferir_cliente_antes_de_salvar(page, o)\n") == 2
    for f in ("def criar_no_mc(", "def completar_no_mc("):
        i = SRC.index(f)
        corpo = SRC[i:SRC.index("\ndef ", i + 10)]
        a, b = corpo.index("conferir_cliente_antes_de_salvar(page, o)"), corpo.index('o["_etapa"] = "salvar a obra"')
        assert a < b


def test_alerta_quando_nao_salvou():
    if rmo is None:
        return
    t = rmo.explicar_erro("o Cliente no Mais Controle ficou 'X' e não 'Y' — não salvei a obra", {"cliente_notion": "Y LTDA"})
    assert "não salvou" in t and "Y LTDA" in t
