"""18/12/26 — obra com CPF/CNPJ vazio pega o documento da cópia do MC (MC - OBRAS ATIVAS)."""
import importlib, os, sys
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ.setdefault("NOTION_TOKEN", "x")
so = importlib.import_module("sincronizar_obras")


def rt(t):
    return {"type": "rich_text", "rich_text": [{"plain_text": t}]} if t else {"type": "rich_text", "rich_text": []}


def tit(t):
    return {"type": "title", "title": [{"plain_text": t}]}


def sel(t):
    return {"type": "select", "select": {"name": t} if t else None}


def test_preenche_so_vazio_e_unico(monkeypatch):
    mc = [{"properties": {"PROPRIETÁRIO": rt("ANGELA MOREIRA DOS SANTOS"), "CPF/CNPJ": rt("111.222.333-44")}},
          {"properties": {"PROPRIETÁRIO": rt("Angela Moreira dos Santos"), "CPF/CNPJ": rt("11122233344")}},
          {"properties": {"PROPRIETÁRIO": rt("FULANO"), "CPF/CNPJ": rt("111.111.111-11")}},
          {"properties": {"PROPRIETÁRIO": rt("FULANO"), "CPF/CNPJ": rt("222.222.222-22")}}]
    cad = [{"id": "c1", "properties": {"Nome": tit("ANGELA MOREIRA DOS SANTOS"), "CPF/CNPJ": rt("")}}]
    obras = {
        "o1": {"id": "o1", "properties": {"Nome": tit("TB 14 QD 45 LT 14"), "Proprietário": rt("Angela Moreira dos Santos"), "CPF/CNPJ": sel("")}},
        "o2": {"id": "o2", "properties": {"Nome": tit("X"), "Proprietário": rt("FULANO"), "CPF/CNPJ": sel("")}},
        "o3": {"id": "o3", "properties": {"Nome": tit("Y"), "Proprietário": rt("ANGELA MOREIRA DOS SANTOS"), "CPF/CNPJ": sel("999.999.999-99")}},
    }
    esq = {"CPF/CNPJ": {"type": "select"}, "Proprietário": {"type": "rich_text"}}
    gravou = []
    monkeypatch.setattr(so, "APLICAR", True)
    monkeypatch.setattr(so, "ler_banco", lambda db, r: mc if db == so.ID_MC_OBRAS else cad)
    monkeypatch.setattr(so, "api", lambda m, path, corpo=None: gravou.append((path, corpo)) or {})
    assert so.cpf_do_mc(obras, esq) == 1
    assert ("/pages/o1", {"properties": {"CPF/CNPJ": {"select": {"name": "111.222.333-44"}}}}) in gravou
    assert ("/pages/c1", {"properties": {"CPF/CNPJ": {"rich_text": [{"text": {"content": "111.222.333-44"}}]}}}) in gravou
    assert len(gravou) == 2                      # FULANO tem 2 documentos no MC: não mexe; o3 já tinha
    assert so.vazio(so.bruto(obras["o1"]["properties"]["CPF/CNPJ"])) is False


def test_obra_com_formula_grava_no_cadastro_da_relacao(monkeypatch):
    """como é hoje: CPF/CNPJ da obra é fórmula vinda do PROPRIETÁRIO (CADASTRO)"""
    mc = [{"properties": {"PROPRIETÁRIO": rt("ANGELA MOREIRA DOS SANTOS"), "CPF/CNPJ": rt("11122233344")}}]
    cad = [{"id": "c-1", "properties": {"Nome": tit("ANGELA M. SANTOS"), "CPF/CNPJ": rt("")}},
           {"id": "c-2", "properties": {"Nome": tit("ANGELA MOREIRA DOS SANTOS"), "CPF/CNPJ": rt("")}}]
    vaz = {"type": "formula", "formula": {"type": "string", "string": ""}}
    obras = {"o1": {"id": "o1", "properties": {"Nome": tit("TB 14 QD 45 LT 14"), "Proprietário": sel("ANGELA MOREIRA DOS SANTOS"),
                                               "CPF/CNPJ": vaz, "PROPRIETÁRIO (CADASTRO)": {"type": "relation", "relation": [{"id": "c-1"}]}}},
             "o2": {"id": "o2", "properties": {"Nome": tit("TB 1"), "Proprietário": sel("ANGELA MOREIRA DOS SANTOS"),
                                               "CPF/CNPJ": dict(vaz), "PROPRIETÁRIO (CADASTRO)": {"type": "relation", "relation": []}}}}
    esq = {"CPF/CNPJ": {"type": "formula"}, "Proprietário": {"type": "select"}, "PROPRIETÁRIO (CADASTRO)": {"type": "relation"}}
    gravou = []
    monkeypatch.setattr(so, "APLICAR", True)
    monkeypatch.setattr(so, "ler_banco", lambda db, r: mc if db == so.ID_MC_OBRAS else cad)
    monkeypatch.setattr(so, "api", lambda m, path, corpo=None: gravou.append(path) or {})
    assert so.cpf_do_mc(obras, esq) == 2
    assert gravou == ["/pages/c-1", "/pages/c-2"]      # pela relação (c-1); sem relação, pelo nome (c-2); nunca na fórmula
    assert so.bruto(obras["o1"]["properties"]["CPF/CNPJ"]) == "111.222.333-44"
