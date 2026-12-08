# tests/test_base_corretores_tipo.py — dados inventados
import importlib.util, pathlib
spec = importlib.util.spec_from_file_location("bct", pathlib.Path(__file__).parents[1] / "venda/ferramentas/base_corretores_tipo.py")
bct = importlib.util.module_from_spec(spec); spec.loader.exec_module(bct)

def L(i, titulo, doc="", apelidos=(), tipo="", situacao="", atual_id=""):
    return {"id": f"l{i}", "titulo": titulo, "apelidos": list(apelidos), "doc": doc, "tipo": tipo, "situacao": situacao, "atual_id": atual_id}

def test_tipo_por_documento():
    assert bct.tipo_por_documento("11.222.333/0001-81") == "IMOBILIÁRIA"
    assert bct.tipo_por_documento("123.456.789-09") == "CORRETOR"
    assert bct.tipo_por_documento("") == ""

def test_plano_colunas_cria_as_tres_e_nao_troca_tipo_errado():
    p = bct.plano_colunas({"NOME": {"type": "title"}, "TIPO": {"type": "rich_text"}}, "db-x")
    assert p["tipo_errado"] == [("TIPO", "rich_text")]
    assert set(p["criar"]) == {"SITUAÇÃO", "IMOBILIÁRIA ATUAL"}
    assert p["criar"]["IMOBILIÁRIA ATUAL"] == {"relation": {"database_id": "db-x", "type": "single_property", "single_property": {}}}

def test_plano_linhas_venda_mais_recente_decide():
    linhas = [L(1, "FULANO TESTE", "123.456.789-09", ["FULANO"]), L(2, "EXEMPLO IMOVEIS LTDA", "11.222.333/0001-81", ["EXEMPLO"]),
              L(3, "BELTRANO TESTE", "987.654.321-00"), L(4, "SEM DOC")]
    vendas = [{"corretor": "FULANO", "imobiliaria": "MERCADO", "data": "2026-01-10"},
              {"corretor": "FULANO", "imobiliaria": "EXEMPLO", "data": "2026-11-02"},
              {"corretor": "BELTRANO TESTE", "imobiliaria": "NOVA IMOB", "data": "2026-10-01"}]
    p = bct.plano_linhas(linhas, vendas)
    assert p["tipo"] == {"l1": "CORRETOR", "l2": "IMOBILIÁRIA", "l3": "CORRETOR"}
    assert p["sem_documento"] == ["SEM DOC"]
    assert p["corretor"]["l1"] == {"situacao": "IMOBILIÁRIA", "atual": "l2"}
    assert p["imobiliarias_novas"] == ["NOVA IMOB"]
    assert p["corretor"]["l3"] == {"situacao": "IMOBILIÁRIA", "atual": "NOVA IMOB"}   # liga depois de criar

def test_mercado_e_nao_sobrescreve_o_que_ja_tem():
    linhas = [L(1, "FULANO TESTE", "123.456.789-09", tipo="CORRETOR", situacao="IMOBILIÁRIA", atual_id="l9"), L(2, "CICLANO", "111.222.333-44")]
    vendas = [{"corretor": "FULANO TESTE", "imobiliaria": "MERCADO", "data": "2026-11-01"},
              {"corretor": "CICLANO", "imobiliaria": "MERCADO", "data": "2026-11-01"}]
    p = bct.plano_linhas(linhas, vendas)
    assert "l1" not in p["tipo"] and "l1" not in p["corretor"]          # já preenchido: não mexe
    assert p["corretor"]["l2"] == {"situacao": "MERCADO", "atual": ""}

def test_relatorio_html_tem_contagens_sem_documento_e_escapa():
    p = {"tipo": {"l1": "CORRETOR"}, "sem_documento": ["<X>"], "corretor": {}, "imobiliarias_novas": [], "titulos": {"l1": "A"}}
    h = bct.relatorio_html(p)
    assert "1 linha" in h and "&lt;X&gt;" in h
