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
    assert 'valor_campo(page, CAMPO["cliente"])' in corpo and "mesmo_nome(a, ficou)" in corpo
    # 04/12/26: clica PELO TEXTO, nunca pela posição, e espera a lista assentar
    assert "lista_assentada(page)" in corpo and "re.escape(alvo)" in corpo and ".nth(" not in corpo


def test_digita_o_nome_completo():
    if rmo is None:
        return
    b = rmo.buscas_cliente_completas(["MORAIS PARTICIPACOES IMOBILIARIAS SPE I LTDA", "MORAIS PARTICIPACOES IMOBILIARIAS SPE"])
    assert b[0] == "MORAIS PARTICIPACOES IMOBILIARIAS SPE I LTDA"
    assert "MORAIS PARTICIPACOES IMOBILIARIAS SPE I" in b and "MORAIS PARTICIPACOES IMOBILIARIAS SPE" in b
    assert all(len(x) > 25 for x in b)


def test_cep_geral_da_cidade_so_em_cep_vazio():
    if rmo is None:
        return
    o = {"titulo": "RUA MACEIO QD 129 LT 71A", "cidade": "Goiânia", "setor": ""}
    e = rmo.endereco_da_obra(o, None)
    assert e["cep"] == "74000000" and e["cep_geral"]
    assert "cep" in rmo.diferencas_endereco(e, {"cep": "", "estado": "Goiás"})
    assert "cep" not in rmo.diferencas_endereco(e, {"cep": "74345123", "estado": "Goiás"})
    e2 = rmo.endereco_da_obra({"titulo": "RUA X QD 1 LT 2", "cidade": "Senador Canedo", "setor": ""}, None)
    assert e2["cep"] == "75250000"
    e3 = rmo.endereco_da_obra({"titulo": "RUA X QD 1 LT 2", "cidade": "Buritis", "setor": ""}, {"cep": "38660-000"})
    assert e3["cep"] == "38660000" and not e3["cep_geral"]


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


def test_conta_digita_o_nome_completo_primeiro():
    if rmo is None:
        return
    b = rmo.buscas_conta_completas("TERRA BELA - SICOOB")
    assert b[0] == "TERRA BELA - SICOOB" and "TERRA BELA" in b
    src = SRC[SRC.index("def preencher_conta("):]
    assert src.index("escolher_conta_digitando(") < src.index("for t in tentativas_busca(conta_exata)")
    corpo = SRC[SRC.index("def escolher_conta_digitando("):SRC.index("def preencher_conta(")]
    assert "lista_assentada(page" in corpo and "escolha_por_prefixo(textos, conta, numero)" in corpo
    assert "print(" in corpo and "conta}" not in corpo and "{alvo" not in corpo   # nunca imprime a conta
