# -*- coding: utf-8 -*-
"""22/12/26: contas, clientes, bases, criar obra e distrato do Mais Controle leem e gravam no banco do portal.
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


def test_robos_vao_ao_banco(tmp_path, monkeypatch):
    v = _rodar(tmp_path, monkeypatch, "contas", {"fila": [FILA]})
    assert v["robo_mc_contas.py"] == "3e4c5ab532d380afbd3bf9f7af31d2a7,306c5ab532d3812fa14fe9a281510128"
    assert len(v["robo_mc_clientes.py"].split(",")) == 3
    assert len(v["robo_mc_obras.py"].split(",")) == 2 and len(v["robo_mc_distratos.py"].split(",")) == 2
    assert _rodar(tmp_path, monkeypatch, "obras", {"fila": [FILA]})["robo_mc_obras.py"] == v["robo_mc_obras.py"]
    assert _rodar(tmp_path, monkeypatch, "obras", {"fila": [FILA], "obras": []})["robo_mc_obras.py"] is None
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
        if metodo == "GET" and caminho.startswith("arquivos/"):
            return {"arquivos": []}                   # o portal não tem o arquivo
        if metodo == "GET":
            base = caminho.split("?")[0]              # ?pagina= devolve a base: o robô procura a linha nela
            return dict(self.dados[base], base=base)
        if caminho.startswith("opcoes/"):
            self.feitos.append((caminho[7:], "opcoes", corpo["coluna"], corpo["opcoes"]))
            return {"ok": True}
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


def test_fila_de_venda_tambem_le_o_arquivo_dos_distratos(tmp_path, monkeypatch):
    cfg = tmp_path / "robos-portal.json"
    monkeypatch.setattr(RF, "CONFIG", cfg)
    cfg.write_text(json.dumps({"fonte_banco": {"fila": [FILA]}}), encoding="utf-8")
    assert RF.BASE_DISTRATOS in RF.fonte_banco("venda")
    cfg.write_text(json.dumps({"fonte_banco": {"fila": [FILA], "venda": RF.VENDA_PADRAO}}), encoding="utf-8")
    assert RF.BASE_DISTRATOS in RF.fonte_banco("venda")
    cfg.write_text(json.dumps({"fonte_banco": {"fila": [FILA], "venda": []}}), encoding="utf-8")
    assert RF.fonte_banco("venda") == []


def test_distrato_le_venda_com_anexo_no_banco(monkeypatch):
    from venda.mc.notion import Notion
    base, pid = "b" * 32, "e" * 32
    _ligar(monkeypatch, {base: {"esquema": {"CONTRATO": {"tipo": "files"}, "MC - VENDA ID": {"tipo": "rich_text"}},
                                "paginas": [{"id": pid, "props": {"CONTRATO": [{"nome": "a.pdf", "url": None}], "MC - VENDA ID": "v1"}}]}})

    class SemNotion:
        def get(self, *a, **k):
            raise AssertionError("foi ao Notion")

    pg = Notion("x", sessao=SemNotion(), sem_arquivos=True).pagina(pid)
    assert pg["properties"]["MC - VENDA ID"]["rich_text"][0]["plain_text"] == "v1"
    with pytest.raises(NP.ErroPortal):                  # sem cópia no portal: falha, não busca no Notion
        Notion("x", sessao=SemNotion()).pagina(pid)


def test_robo_de_obras_pelo_banco_nao_toca_no_notion(monkeypatch):
    import robo_mc_obras as RO
    pid = "f" * 32
    tipos = {"Projeto": "title", "MAIS CONTROLE": "select", "Proprietário": "select", "MC CONFERIDA": "date",
             "MC ERRO": "rich_text", "ENDEREÇO ALTERADO": "rich_text", "MC NOME ANTERIOR": "rich_text", "MODELO": "files"}
    b = _ligar(monkeypatch, {
        RO.ID_OBRAS: {"esquema": {n: {"tipo": t} for n, t in tipos.items()}, "paginas": [
            {"id": pid, "editado_em": "2026-12-22T10:05:00+00:00",
             "props": {"Projeto": "RUA TESTE QD 1 LT 1", "MAIS CONTROLE": "Criar", "Proprietário": "TESTE SPE",
                       "MODELO": [{"nome": "m.glb", "url": None}]}}]},
        RO.ID_CONTAS: {"esquema": {"Conta": {"tipo": "title"}}, "paginas": []}})
    import urllib.request
    monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: (_ for _ in ()).throw(AssertionError("foi ao Notion")))
    monkeypatch.setattr(RO.rc, "CONTAS_DB_ID", "")
    monkeypatch.setattr(RO, "APLICAR", True)
    RO.garantir_coluna_data()
    RO.garantir_coluna_erro()
    assert RO.mapa_contas_por_id() == {}
    assert [o["titulo"] for o in RO.fila_de_obras({})] == ["RUA TESTE QD 01 LT 01"]
    RO.marcar_criada(pid)
    RO.renomeada_ok({"id": pid, "titulo": "RUA TESTE QD 1 LT 1", "nome_mc": "ANTIGO"})
    assert [f[0] for f in b.feitos] == [RO.ID_OBRAS, RO.ID_OBRAS]
    assert b.feitos[0][3] == {"MAIS CONTROLE": {"select": {"name": "Criada"}}}


# ---------------------------------------------------------------- 22/12: anexos e documentos sem o Notion (0276)
class Anexos(NP.Portal):
    def __init__(self, links, files):
        super().__init__(env={"ROBOS_FONTE": "banco"})
        self.links, self.files, self.pedidos = links, files, []

    def base_da_pagina(self, pid):
        return "b" * 32

    def ler_pagina(self, base, pid):
        return {"properties": {n: {"type": "files", "files": [{"name": f, "type": "file", "file": {"url": None}} for f in fs]}
                               for n, fs in self.files.items()}}

    def _pedir(self, metodo, caminho, corpo=None, bruto=None, mime="application/json"):
        self.pedidos.append((metodo, caminho, bruto))
        if metodo == "PUT":
            return {"ok": True, "nome": "m.pdf"}
        return {"arquivos": [{"coluna": c, "nome": n, "url": u} for (c, n), u in self.links.items()]}


def test_contrato_e_comprovante_vem_do_portal_e_o_que_falta_nao_vai_ao_notion():
    files = {"CONTRATO ASSINADO": ["c.pdf"], "IMÓVEL - ART": ["a.pdf"]}
    p = Anexos({("CONTRATO ASSINADO", "c.pdf"): "https://st/c"}, files)
    pg = p.atender("GET", "/pages/" + "a" * 32)
    assert pg["properties"]["CONTRATO ASSINADO"]["files"][0]["file"]["url"] == "https://st/c"
    with pytest.raises(NP.ErroPortal):                                                 # falta: tenta depois
        Anexos({}, files).atender("GET", "/pages/" + "a" * 32)
    so_dossie = Anexos({}, {"IMÓVEL - ART": ["a.pdf"]})
    assert so_dossie.atender("GET", "/pages/" + "a" * 32) and not so_dossie.pedidos    # nada a baixar


def test_robo_de_documentos_envia_o_arquivo_novo_pelo_portal():
    from venda.mc import documentos_obra as D
    p = Anexos({}, {})
    gravado = []
    p.atender = lambda metodo, caminho, corpo=None, **k: gravado.append((metodo, caminho, corpo)) or {}
    n = D.NotionArquivos("t", portal=p, base="b" * 32)
    fid = n.subir("m.pdf", "application/pdf", b"PDF")
    n.gravar("a" * 32, {"IMÓVEL - ART": {"files": [{"type": "file", "name": "velho.pdf", "file": {"url": None}},
                                                   {"type": "file_upload", "name": "m.pdf", "file_upload": {"id": fid}}]},
                        "OBS": {"rich_text": []}})
    assert [(m, c.split("?")[0], b) for m, c, b in p.pedidos] == [("PUT", "arquivo/%s/%s" % ("b" * 32, "a" * 32), b"PDF")]
    assert gravado == [("PATCH", "/pages/" + "a" * 32, {"properties": {"OBS": {"rich_text": []}}})]


# ---------------------------------------------------------------- 23/12: listas de opções no banco (0304)
def test_conta_nova_e_renomeada_no_banco(monkeypatch):
    import robo_mc_contas as RC
    o1, o2 = "1" * 32, "2" * 32
    contas_db, c1, c2 = "3e4c5ab532d380afbd3bf9f7af31d2a7", "a" * 32, "b" * 32
    b = _ligar(monkeypatch, {
        RC.ID_OBRAS: {"esquema": {"Projeto": {"tipo": "title"}, "CONTA": {"tipo": "select", "opcoes": ["CONTA VELHA", "PESSOA FÍSICA", "CRIAR CONTA", "DÚVIDA"]}},
                      "paginas": [{"id": o1, "props": {"Projeto": "X", "CONTA": "CONTA VELHA"}}, {"id": o2, "props": {"Projeto": "Y", "CONTA": "DÚVIDA"}}]},
        contas_db: {"esquema": {"Conta": {"tipo": "title"}, RC.COL_OPCAO: {"tipo": "rich_text"}},
                    "paginas": [{"id": c1, "props": {}}, {"id": c2, "props": {}}]}})
    conta = lambda pid, nome, op: {"page_id": pid, "nome": nome, "situacao": "Ativa", "numero": "1", "id_erp": pid, "opcao": op}  # noqa: E731
    RC.sincronizar_coluna_conta(contas_db, [conta(c1, "CONTA TROCADA", "CONTA VELHA"), conta(c2, "CONTA NOVA", "")], aplicar=True)
    assert b.feitos[0] == (RC.ID_OBRAS, "atualizar", o1, {"CONTA": {"select": {"name": "CONTA TROCADA"}}})      # só a obra que usava
    assert b.feitos[1][:3] == (RC.ID_OBRAS, "opcoes", "CONTA")
    assert set(b.feitos[1][3]) == {"PESSOA FÍSICA", "CRIAR CONTA", "DÚVIDA", "CONTA TROCADA", "CONTA NOVA"}
    assert [x[2] for x in b.feitos[2:]] == [c1, c2]
    # segunda rodada, já com tudo certo: nada a gravar
    b.dados[RC.ID_OBRAS]["esquema"]["CONTA"]["opcoes"] = b.feitos[1][3]
    b.feitos.clear()
    RC.sincronizar_coluna_conta(contas_db, [conta(c1, "CONTA TROCADA", "CONTA TROCADA"), conta(c2, "CONTA NOVA", "CONTA NOVA")], aplicar=True)
    assert b.feitos == []


def test_coluna_conta_que_nao_veio_do_banco_nao_dispara_a_migracao(monkeypatch):
    import robo_mc_contas as RC
    b = _ligar(monkeypatch, {RC.ID_OBRAS: {"esquema": {"Projeto": {"tipo": "title"}}, "paginas": []}})
    RC.sincronizar_coluna_conta("x", [], aplicar=True)
    assert b.feitos == []


def test_lista_de_proprietarios_no_banco_passa_de_100(monkeypatch):
    import robo_mc_clientes as C
    monkeypatch.setattr(C, "APLICAR", True)
    nomes = ["PESSOA %03d" % i for i in range(120)]
    b = _ligar(monkeypatch, {
        C.ID_OBRAS: {"esquema": {"Obra": {"tipo": "title"}, "Proprietário": {"tipo": "select", "opcoes": ["PESSOA 001", "SEM USO"]}},
                     "paginas": [{"id": "1" * 32, "props": {"Obra": "X", "Proprietário": "SÓ NA OBRA"}}]},
        C.ID_DOCS: {"esquema": {"ENDEREÇO": {"tipo": "title"}}, "paginas": []}})
    C.limpar_opcoes(nomes, {}, [])
    (base, op, coluna, lista), = b.feitos
    assert (base, op, coluna, len(lista)) == (C.ID_OBRAS, "opcoes", "Proprietário", 121)
    assert "SÓ NA OBRA" in lista and "SEM USO" not in lista
