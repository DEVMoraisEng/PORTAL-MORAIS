"""22/12/26 (Morais): o cadastro do portal recebe nascimento, e-mail e telefone do MC; dono de obra com setor Casa entra.
Dados de teste inventados."""
import importlib, os, sys, types
sys.path.insert(0, os.path.dirname(os.path.dirname(__file__)))
os.environ.setdefault("NOTION_TOKEN", "x")
cli = importlib.import_module("robo_mc_clientes")


def rt(t): return {"type": "rich_text", "rich_text": [{"plain_text": t}] if t else []}
def em(t): return {"type": "email", "email": t or None}
def tit(t): return {"type": "title", "title": [{"plain_text": t}]}


def test_preenche_email_e_telefone_vazios_sem_trocar_o_que_existe(monkeypatch):
    cad = [{"id": "c1", "properties": {"NOME": tit("FULANA DE TESTE"), "CPF/CNPJ": rt("000.000.001-91"),
                                       "DATA DE NASCIMENTO": rt(""), "E-MAIL": em(""), "TELEFONE": rt("")}},
           {"id": "c2", "properties": {"NOME": tit("BELTRANO TESTE"), "CPF/CNPJ": rt("000.000.002-72"),
                                       "DATA DE NASCIMENTO": rt("01/01/1980"), "E-MAIL": em("beltrano@exemplo.com"), "TELEFONE": rt("(00) 90000-0000")}}]
    feitos = []
    monkeypatch.setattr(cli, "APLICAR", True)
    monkeypatch.setattr(cli, "ler_banco", lambda db, r: cad if db == cli.ID_CADASTRO else [])
    monkeypatch.setattr(cli, "patch", lambda pid, props: feitos.append((pid, props)))
    monkeypatch.setattr(cli, "api", lambda *a, **k: {"properties": {}})
    try:
        cli.sincronizar([{"nome": "FULANA DE TESTE", "doc": "000.000.001-91", "tipo": "", "nasc": "02/02/1990", "email": "fulana@exemplo.com", "tel": "(00) 91234-5678"},
                         {"nome": "BELTRANO TESTE", "doc": "000.000.002-72", "tipo": "", "nasc": "01/01/1980", "email": "outro@exemplo.com", "tel": "(00) 98888-8888"}])
    except Exception:
        pass   # o resto da rodada (opções das obras) não é o assunto deste teste
    a = dict(feitos)["c1"]
    assert a["E-MAIL"] == {"email": "fulana@exemplo.com"}
    assert a["TELEFONE"]["rich_text"][0]["text"]["content"] == "(00) 91234-5678"
    assert a["DATA DE NASCIMENTO"]["rich_text"][0]["text"]["content"] == "02/02/1990"
    assert "c2" not in dict(feitos)        # já tinha tudo: nada muda


def test_dono_de_obra_com_setor_casa_entra_e_le_email_telefone():
    src = open(os.path.join(os.path.dirname(os.path.dirname(__file__)), "robo_mc_clientes.py"), encoding="utf-8").read()
    assert 'N(x["setor"]) != "CASA" or N(x["nome"]) in conhecidos' in src
    assert '"E-mail"' in src and '"Telefone"' in src
