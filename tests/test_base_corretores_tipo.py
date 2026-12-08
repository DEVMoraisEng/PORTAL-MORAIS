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


def test_nao_sobrescreve_imobiliaria_atual_ja_ligada():
    linhas = [L(1, "FULANO TESTE", "123.456.789-09", tipo="CORRETOR", atual_id="l9"), L(2, "EXEMPLO IMOVEIS LTDA", "11.222.333/0001-81")]
    vendas = [{"corretor": "FULANO TESTE", "imobiliaria": "EXEMPLO IMOVEIS LTDA", "data": "2026-11-01"}]
    p = bct.plano_linhas(linhas, vendas)
    assert p["corretor"]["l1"] == {"situacao": "IMOBILIÁRIA", "atual": ""}


def test_imobiliaria_nova_com_grafias_diferentes_vira_uma_so():
    linhas = [L(1, "FULANO TESTE", "123.456.789-09"), L(2, "BELTRANO TESTE", "987.654.321-00")]
    vendas = [{"corretor": "FULANO TESTE", "imobiliaria": "Nova Imob", "data": "2026-11-01"},
              {"corretor": "BELTRANO TESTE", "imobiliaria": "NOVA IMOB", "data": "2026-11-02"}]
    p = bct.plano_linhas(linhas, vendas)
    assert p["imobiliarias_novas"] == ["Nova Imob"]
    assert bct.chave(p["corretor"]["l1"]["atual"]) == bct.chave(p["corretor"]["l2"]["atual"]) == "NOVA IMOB"


def test_imobiliaria_ambigua_nao_e_criada_nem_ligada_e_aparece_no_relatorio():
    linhas = [L(1, "FULANO TESTE", "123.456.789-09"), L(2, "DUPLA IMOB", "11.222.333/0001-81"), L(3, "DUPLA IMOB", "44.555.666/0001-00")]
    vendas = [{"corretor": "FULANO TESTE", "imobiliaria": "DUPLA IMOB", "data": "2026-11-01"}]
    p = bct.plano_linhas(linhas, vendas)
    assert p["imobiliarias_novas"] == [] and p["ambiguas"] == ["DUPLA IMOB"]
    assert p["corretor"]["l1"] == {"situacao": "IMOBILIÁRIA", "atual": ""}
    assert "DUPLA IMOB" in bct.relatorio_html(p)


def test_relatorio_padrao_fica_na_pasta_temporaria():
    src = pathlib.Path(bct.__file__).read_text(encoding="utf-8")
    assert "tempfile.gettempdir()" in src and 'default="base-corretores-relatorio.html"' not in src


def _notion_falso():
    """Notion em memória: bases 'cor' (CORRETORES) e 'ven' (VENDAS). Registra toda gravação em log."""
    cols = {"NOME": "title", "CPF/CNPJ": "rich_text", "APELIDO": "rich_text"}
    paginas, log, cont = {}, [], [0]

    def nova(i, nome, doc):
        paginas[i] = {"NOME": nome, "CPF/CNPJ": doc, "APELIDO": "", "TIPO": None, "SITUAÇÃO": None, "IMOBILIÁRIA ATUAL": []}
    nova("pa", "FULANO TESTE", "123.456.789-09")
    nova("pb", "EXEMPLO IMOVEIS LTDA", "11.222.333/0001-81")
    nova("pc", "BELTRANO TESTE", "987.654.321-00")
    nova("pd", "CICLANO TESTE", "111.222.333-44")
    vendas = [("FULANO TESTE", "EXEMPLO IMOVEIS LTDA", "2026-11-01"), ("BELTRANO TESTE", "Nova Imob", "2026-11-02"),
              ("CICLANO TESTE", "NOVA IMOB", "2026-11-03")]

    def rt(t):
        return {"type": "rich_text", "rich_text": [{"plain_text": t}] if t else []}

    def render(pg):
        pr = {"NOME": {"type": "title", "title": [{"plain_text": pg["NOME"]}]}, "CPF/CNPJ": rt(pg["CPF/CNPJ"]), "APELIDO": rt(pg["APELIDO"])}
        for n in ("TIPO", "SITUAÇÃO"):
            if n in cols:
                pr[n] = {"type": "select", "select": {"name": pg[n]} if pg[n] else None}
        if "IMOBILIÁRIA ATUAL" in cols:
            pr["IMOBILIÁRIA ATUAL"] = {"type": "relation", "relation": [{"id": x} for x in pg["IMOBILIÁRIA ATUAL"]]}
        return pr

    def aplicar(pg, props):
        for n, v in props.items():
            if "select" in v:
                pg[n] = v["select"]["name"]
            elif "relation" in v:
                pg[n] = [x["id"] for x in v["relation"]]
            elif "title" in v:
                pg["NOME"] = v["title"][0]["text"]["content"]
            elif "rich_text" in v:
                pg[n] = v["rich_text"][0]["text"]["content"]

    def pedir(metodo, caminho, token, corpo=None):
        if (metodo, caminho) == ("GET", "/databases/cor"):
            return {"properties": {n: {"type": t} for n, t in cols.items()}}
        if (metodo, caminho) == ("PATCH", "/databases/cor"):
            log.append(("PATCH db", sorted(corpo["properties"])))
            for n, v in corpo["properties"].items():
                cols[n] = "select" if "select" in v else "relation"
            return {}
        if (metodo, caminho) == ("POST", "/databases/cor/query"):
            return {"results": [{"id": i, "properties": render(pg)} for i, pg in paginas.items()], "has_more": False}
        if (metodo, caminho) == ("POST", "/databases/ven/query"):
            return {"results": [{"id": "v%d" % k, "created_time": "2026-01-01T00:00:00Z", "properties": {
                "CORRETOR": rt(c), "IMOBILIÁRIA": rt(i), "DATA DA VENDA": {"type": "date", "date": {"start": d}}}}
                for k, (c, i, d) in enumerate(vendas)], "has_more": False}
        if (metodo, caminho) == ("POST", "/pages"):
            cont[0] += 1
            i = "novo%d" % cont[0]
            nova(i, "", "")
            aplicar(paginas[i], corpo["properties"])
            log.append(("POST page", paginas[i]["NOME"]))
            return {"id": i}
        if metodo == "PATCH" and caminho.startswith("/pages/"):
            i = caminho.split("/")[-1]
            assert i in paginas, "relação/página com id inexistente: " + i
            for v in corpo["properties"].values():
                for x in v.get("relation", []):
                    assert x["id"] in paginas, "relação com id inexistente: " + x["id"]
            aplicar(paginas[i], corpo["properties"])
            log.append(("PATCH page", i, sorted(corpo["properties"])))
            return {}
        raise AssertionError((metodo, caminho))
    return pedir, paginas, log


def test_main_gravar_duas_vezes(tmp_path, monkeypatch):
    monkeypatch.setattr(bct, "PAUSA", 0)
    tok = tmp_path / "tok.txt"; tok.write_text("segredo-falso", encoding="utf-8")
    rel = tmp_path / "r.html"
    pedir, paginas, log = _notion_falso()
    args = ["cor", "ven", str(tok), "--relatorio", str(rel), "--gravar"]
    assert bct.main(args, pedir=pedir) == 0
    assert log[0][0] == "PATCH db"                                     # colunas antes de qualquer página
    assert all(e[0] != "PATCH db" for e in log[1:])
    assert [e for e in log if e[0] == "POST page"] == [("POST page", "Nova Imob")]   # uma só, apesar de 2 grafias
    novo = [i for i in paginas if i.startswith("novo")][0]
    assert paginas["pa"]["IMOBILIÁRIA ATUAL"] == ["pb"] and paginas["pa"]["SITUAÇÃO"] == "IMOBILIÁRIA"
    assert paginas["pc"]["IMOBILIÁRIA ATUAL"] == [novo] and paginas["pd"]["IMOBILIÁRIA ATUAL"] == [novo]
    assert paginas["pb"]["TIPO"] == "IMOBILIÁRIA" and paginas["pb"]["SITUAÇÃO"] is None and paginas["pb"]["IMOBILIÁRIA ATUAL"] == []
    assert paginas[novo]["TIPO"] == "IMOBILIÁRIA"
    assert rel.exists()
    antes = len(log)
    assert bct.main(args, pedir=pedir) == 0
    assert len(log) == antes                                           # segunda rodada não grava nada
