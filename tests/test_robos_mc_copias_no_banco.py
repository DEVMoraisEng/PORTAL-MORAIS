# -*- coding: utf-8 -*-
"""22/12/26: contas, clientes e bases do Mais Controle gravam no banco do portal; criar obra e distrato não mudam.
Dados de teste inventados."""
import json, os, pathlib, sys

import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
sys.path[:0] = [str(RAIZ), str(RAIZ / "servidor")]
os.environ.setdefault("NOTION_TOKEN", "x")
import notion_portal as NP  # noqa: E402
import robo_fila as RF  # noqa: E402

FILA = "408c5ab532d38184b2d8df1a799923bd"


def _rodar(tmp_path, monkeypatch, nome, fonte):
    cfg = tmp_path / "robos-portal.json"
    tok = tmp_path / "t.txt"
    tok.write_text("x", encoding="utf-8")
    cfg.write_text(json.dumps({"robos": {"notion_token_arquivo": str(tok)}, "fonte_banco": fonte}), encoding="utf-8")
    for n, v in (("CONFIG", cfg), ("CENTRAL", tmp_path), ("LOGS", tmp_path), ("SAUDE", tmp_path / "s.json")):
        monkeypatch.setattr(RF, n, v)
    monkeypatch.setattr(RF, "log", lambda *a, **k: None)
    monkeypatch.delenv("ROBOS_FONTE", raising=False)
    vistos = {}

    class Res:
        returncode, stdout, stderr = 0, "ok", ""

    monkeypatch.setattr(RF, "rodar_com_prazo",
                        lambda argv, prazo, **k: vistos.update({argv[1]: k["env"].get("ROBOS_BANCO_BASES")
                                                                if k["env"].get("ROBOS_FONTE") == "banco" else None}) or Res())
    assert RF.robo_antigo(nome) == 0
    return vistos


def test_so_as_copias_vao_ao_banco(tmp_path, monkeypatch):
    v = _rodar(tmp_path, monkeypatch, "contas", {"fila": [FILA]})
    assert v["robo_mc_contas.py"] == "3e4c5ab532d380afbd3bf9f7af31d2a7"
    assert len(v["robo_mc_clientes.py"].split(",")) == 3
    assert v["robo_mc_obras.py"] is None and v["robo_mc_distratos.py"] is None      # criar obra e distrato: como antes
    assert len(_rodar(tmp_path, monkeypatch, "bases", {"fila": [FILA]})["robo_mc_bases.py"].split(",")) == 2


@pytest.mark.parametrize("fonte", [{}, {"fila": []}, {"fila": [FILA], "contas": []}])
def test_destroca_e_sem_a_fila_no_banco(tmp_path, monkeypatch, fonte):
    assert set(_rodar(tmp_path, monkeypatch, "contas", fonte).values()) == {None}


class Banco:
    """Portal de mentira: guarda as gravações e devolve as páginas no formato do espelho."""
    def __init__(self, dados):
        self.dados, self.feitos = dados, []

    def __call__(self, metodo, caminho, corpo=None):
        if metodo == "GET" and caminho.startswith("pagina/"):
            pid = caminho[7:]
            return {"base": next(b for b, d in self.dados.items() if any(p["id"] == pid for p in d["paginas"]))}
        if metodo == "GET":
            return dict(self.dados[caminho], base=caminho)
        self.feitos.append((caminho, corpo["operacao"], corpo.get("pagina"), corpo["props"]))
        return {"ok": True, "pagina_id": corpo.get("pagina") or "local-00000000-0000-0000-0000-00000000000%d" % len(self.feitos)}


def _ligar(monkeypatch, dados):
    b = Banco(dados)
    monkeypatch.setenv("ROBOS_FONTE", "banco")
    monkeypatch.setenv("ROBOS_BANCO_BASES", ",".join(dados))
    p = NP.Portal()
    p._pedir = b
    monkeypatch.setattr(NP, "_PORTAL", p)
    return b


def test_bases_no_banco_sem_tocar_no_notion(monkeypatch):
    import robo_mc_bases as RB
    tipos = {RB.T: "title", RB.RT: "rich_text", RB.SEL: "select", RB.NUM: "number", RB.URL: "url", RB.DATA: "date"}
    esq = lambda e: {n: {"tipo": tipos[t]} for n, t in e}  # noqa: E731
    a, c, d = "a" * 32, "c" * 32, "d" * 32
    b = _ligar(monkeypatch, {
        RB.OBRAS_NO_BANCO: {"esquema": esq(RB.ESQ_OBRAS), "paginas": [
            {"id": a, "props": {"OBRA": "OBRA TESTE 1", "MC ID": "o1", "STATUS": "Em andamento", "MODIFICADO NO MC": {"start": "2026-12-01", "end": None}}},
            {"id": c, "props": {"OBRA": "OBRA TESTE 2", "MC ID": "o2", "STATUS": "Em andamento"}}]},
        RB.FORN_NO_BANCO: {"esquema": esq(RB.ESQ_FORN), "paginas": [{"id": d, "props": {"FORNECEDOR": "TESTE SA", "MC ID": "f1", "CEP": "1"}}]}})
    monkeypatch.setattr(RB, "ler_mc", lambda: (
        [{"OBRA": "OBRA TESTE 1", "MC ID": "o1", "STATUS": "Em andamento", "MODIFICADO NO MC": "2026-12-01"},
         {"OBRA": "OBRA TESTE 3", "MC ID": "o3"}],
        [{"MC ID": "o2", "STATUS": "Finalizada"}], [{"FORNECEDOR": "TESTE SA", "MC ID": "f1", "CEP": "2"}]))
    monkeypatch.setattr(RB, "SIMULAR", False)
    monkeypatch.setattr(RB.requests.Session, "request", lambda *a, **k: pytest.fail("foi ao Notion"))
    RB.main()
    ops = [(x[0], x[1], x[2]) for x in b.feitos]
    assert ops == [(RB.OBRAS_NO_BANCO, "criar", None), (RB.OBRAS_NO_BANCO, "atualizar", c), (RB.FORN_NO_BANCO, "atualizar", d)]
    assert b.feitos[1][3] == {"STATUS": {"select": {"name": RB.STATUS_OBRA["FINISHED"]}}}
    assert list(b.feitos[2][3]) == ["CEP"]


def test_contas_no_banco_e_notion_fora_do_ar(monkeypatch, capsys):
    import fetch_vendas
    import robo_mc_contas as RC
    base, p1 = "3e4c5ab532d380afbd3bf9f7af31d2a7", "a" * 32
    b = _ligar(monkeypatch, {base: {
        "esquema": {"Conta": {"tipo": "title"}, "Banco": {"tipo": "rich_text"}, "Agência": {"tipo": "rich_text"}, "Número": {"tipo": "rich_text"},
                    "ID ERP": {"tipo": "rich_text"}, "Aparece": {"tipo": "checkbox"}, "Situação no ERP": {"tipo": "select"},
                    RC.COL_OPCAO: {"tipo": "rich_text"}},
        "paginas": [{"id": p1, "props": {"Conta": "CONTA TESTE", "Banco": "756", "Agência": "1", "Número": "10", "ID ERP": "e1",
                                         "Aparece": True, "Situação no ERP": "Ativa"}}]}})
    monkeypatch.setattr(RC, "CONTAS_DB_ID", base)
    monkeypatch.setattr(RC, "decidir_credenciais", lambda: ("u", "s", True, ""))
    monkeypatch.setattr(RC, "contas_ativas_do_erp", lambda u, s: [
        {"id": "e1", "nome": "CONTA TESTE", "banco": "756", "agencia": "2", "numero": "10"}])
    monkeypatch.setattr(sys, "argv", ["robo_mc_contas.py"])

    def fora(*a, **k):
        raise SystemExit("Notion fora do ar")
    monkeypatch.setattr(fetch_vendas.urllib.request, "urlopen", fora)
    assert RC.main() == 0
    assert [(o, pg) for _, o, pg, _ in b.feitos] == [("atualizar", p1), ("atualizar", p1)]
    assert b.feitos[0][3]["Agência"]["rich_text"][0]["text"]["content"] == "2"
    assert RC.COL_OPCAO in b.feitos[1][3]
    assert "fica para a próxima" in capsys.readouterr().out


def test_clientes_no_banco_troca_o_nome_nas_obras(monkeypatch):
    import robo_mc_clientes as C
    monkeypatch.setattr(C, "APLICAR", True)
    a, o = "a" * 32, "b" * 32
    b = _ligar(monkeypatch, {
        C.ID_CADASTRO: {"esquema": {"NOME": {"tipo": "title"}, "CPF/CNPJ": {"tipo": "rich_text"}, "DATA DE NASCIMENTO": {"tipo": "rich_text"},
                                    "E-MAIL": {"tipo": "email"}, "TELEFONE": {"tipo": "rich_text"}},
                        "paginas": [{"id": a, "props": {"NOME": "FULANA TESTE", "CPF/CNPJ": "000.000.001-91"}}]},
        C.ID_OBRAS: {"esquema": {"Obra": {"tipo": "title"}, "Proprietário": {"tipo": "select"}, "Proprietário Real": {"tipo": "select"}},
                     "paginas": [{"id": o, "props": {"Obra": "OBRA TESTE", "Proprietário": "FULANA TESTE"}}]},
        C.ID_DOCS: {"esquema": {"ENDEREÇO": {"tipo": "title"}}, "paginas": []}})
    monkeypatch.setattr(C, "limpar_opcoes", lambda *a: (_ for _ in ()).throw(SystemExit("fora do ar")))
    C.sincronizar([{"nome": "FULANA DE TESTE", "doc": "000.000.001-91", "tipo": "", "nasc": "02/02/1990", "email": "f@exemplo.com", "tel": ""},
                   {"nome": "NOVA TESTE", "doc": "000.000.002-72", "tipo": "", "nasc": "", "email": "", "tel": ""}])
    assert [(x[0], x[1], x[2]) for x in b.feitos] == [(C.ID_CADASTRO, "atualizar", a), (C.ID_CADASTRO, "criar", None), (C.ID_OBRAS, "atualizar", o)]
    assert set(b.feitos[0][3]) == {"NOME", "DATA DE NASCIMENTO", "E-MAIL"}
    assert b.feitos[2][3] == {"Proprietário": {"select": {"name": "FULANA DE TESTE"}}}
