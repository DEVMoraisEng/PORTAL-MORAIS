"""Adaptador "parece Notion" dos robôs (notion_portal.py, 13/12/2026). Sem rede: o Worker é falso."""
import io, json, urllib.error
import pytest
import notion_portal as NP

B = "b" * 32
P1, P2 = "1" * 32, "2" * 32
ESQ = {"Nome": {"tipo": "title"}, "SITUAÇÃO": {"tipo": "select"}, "PEDIDO EM": {"tipo": "date"},
       "ARQ": {"tipo": "files"}, "N": {"tipo": "number"}}
PAGS = [{"id": P1, "criado_em": "2026-12-01T10:00:00Z", "editado_em": "e1",
         "props": {"Nome": "A", "SITUAÇÃO": "PENDENTE", "PEDIDO EM": {"start": "2026-12-13T10:00:00-03:00", "end": None}, "N": 2}},
        {"id": P2, "criado_em": "2026-12-01T09:00:00Z", "editado_em": "e2",
         "props": {"Nome": "B", "SITUAÇÃO": "OK", "PEDIDO EM": {"start": "2026-12-12T10:00:00-03:00", "end": None},
                   "ARQ": [{"nome": "x.pdf", "url": None}]}}]


class Resp(io.BytesIO):
    def __enter__(self): return self
    def __exit__(self, *a): pass


class Worker:
    def __init__(self):
        self.pedidos = []

    def __call__(self, req, timeout=None):
        url, corpo = req.full_url, (json.loads(req.data) if req.data else None)
        self.pedidos.append((req.get_method(), url, corpo, dict(req.header_items())))
        caminho = url.split("/api/servico/base/")[1]
        if caminho.startswith("pagina/"):
            pid = caminho[7:]
            if pid in (P1, P2) or pid.startswith("local-"):
                return Resp(json.dumps({"base": B}).encode())
            raise urllib.error.HTTPError(url, 404, "x", {}, io.BytesIO(b'{"erro":"NAO_ENCONTRADO"}'))
        if req.get_method() == "GET":
            return Resp(json.dumps({"base": B, "esquema": ESQ, "paginas": PAGS}).encode())
        pid = corpo.get("pagina") or "local-12345678-1234-1234-1234-123456789abc"
        return Resp(json.dumps({"ok": True, "fila_id": 1, "pagina_id": pid}).encode())


@pytest.fixture
def portal(monkeypatch):
    w = Worker()
    p = NP.Portal(env={"ROBOS_FONTE": "banco"}, abrir=w)
    p._cred = ("cid.access", "seg")
    return p, w


def test_desligado_por_padrao(monkeypatch):
    monkeypatch.delenv("ROBOS_FONTE", raising=False)
    assert NP.atender("POST", f"/databases/{B}/query", {}) is None


def test_query_com_filtro_ordem_e_formato_do_notion(portal):
    p, w = portal
    r = p.atender("POST", f"/databases/{B}/query", {
        "filter": {"or": [{"property": "SITUAÇÃO", "select": {"equals": "PENDENTE"}},
                          {"property": "SITUAÇÃO", "select": {"equals": "OK"}}]},
        "sorts": [{"property": "PEDIDO EM", "direction": "ascending"}], "page_size": 20})
    assert [x["id"].replace("-", "") for x in r["results"]] == [P2, P1]
    pg = r["results"][1]
    assert pg["properties"]["Nome"]["title"][0]["plain_text"] == "A"
    assert pg["properties"]["SITUAÇÃO"] == {"type": "select", "select": {"name": "PENDENTE"}}
    assert pg["properties"]["ARQ"] == {"type": "files", "files": []}          # coluna vazia existe
    assert r["has_more"] is False
    assert w.pedidos[0][3]["Cf-access-client-id"] == "cid.access"
    r = p.atender("POST", f"/databases/{B}/query", {"filter": {"property": "SITUAÇÃO", "select": {"equals": "PEGO"}}})
    assert r["results"] == []


def test_query_pagina_em_partes(portal):
    p, _ = portal
    r = p.atender("POST", f"/databases/{B}/query", {"page_size": 1})
    assert r["has_more"] and r["next_cursor"] == "1" and len(r["results"]) == 1
    r2 = p.atender("POST", f"/databases/{B}/query", {"page_size": 1, "start_cursor": "1"})
    assert not r2["has_more"] and r2["results"][0]["id"] != r["results"][0]["id"]


def test_filtro_desconhecido_falha_fechado(portal):
    p, _ = portal
    with pytest.raises(NP.ErroPortal):
        p.atender("POST", f"/databases/{B}/query", {"filter": {"property": "N", "number": {"esquisito": 1}}})


def test_patch_vira_atualizar_no_portal(portal):
    p, w = portal
    props = {"SITUAÇÃO": {"select": {"name": "PEGO"}}}
    r = p.atender("PATCH", "/pages/11111111-1111-1111-1111-111111111111", {"properties": props}, origem="robo_fila")
    assert r["id"] == "11111111-1111-1111-1111-111111111111"
    metodo, url, corpo, _ = w.pedidos[-1]
    assert metodo == "POST" and url.endswith("/api/servico/base/" + B)
    assert corpo == {"operacao": "atualizar", "pagina": P1, "props": props, "origem": "robo_fila"}


def test_patch_arquivar_e_criar(portal):
    p, w = portal
    p.atender("PATCH", f"/pages/{P1}", {"archived": True})
    assert w.pedidos[-1][2]["operacao"] == "arquivar"
    r = p.atender("POST", "/pages", {"parent": {"database_id": B}, "properties": {"Nome": {"title": []}}})
    assert r["id"].startswith("local-")
    assert w.pedidos[-1][2]["operacao"] == "criar" and "pagina" not in w.pedidos[-1][2]
    # e o id local serve no PATCH seguinte, sem perguntar a base de novo
    n = len(w.pedidos)
    p.atender("PATCH", "/pages/" + r["id"], {"properties": {"N": {"number": 3}}})
    assert len(w.pedidos) == n + 1 and w.pedidos[-1][2]["pagina"] == r["id"]


def test_o_que_continua_no_notion(portal):
    p, _ = portal
    assert p.atender("PATCH", f"/databases/{B}", {"properties": {}}) is None
    assert p.atender("PATCH", f"/databases/{B}", {"properties": {"X": {"rich_text": {}}}}) is None       # coluna nova
    assert p.atender("PATCH", f"/databases/{B}", {"properties": {"X": {"name": "Y"}}}) is None
    assert p.atender("PATCH", f"/pages/{P1}", {"icon": {"emoji": "x"}}) is None
    assert p.atender("POST", "/pages", {"parent": {"database_id": B}, "properties": {}, "children": []}) is None
    assert p.atender("GET", f"/pages/{'9' * 32}") is None                       # página fora do portal
    assert p.atender("GET", f"/pages/{P2}")["properties"]["ARQ"]["files"][0]["file"]["url"] is None  # coluna que robô não baixa
    assert p.atender("GET", f"/pages/{P1}")["properties"]["Nome"]["title"][0]["plain_text"] == "A"


def test_bases_liberadas_limita(portal):
    _, w = portal
    p = NP.Portal(env={"ROBOS_FONTE": "banco", "ROBOS_BANCO_BASES": "c" * 32}, abrir=w)
    p._cred = ("a", "b")
    assert p.atender("POST", f"/databases/{B}/query", {}) is None
    assert p.atender("PATCH", f"/pages/{P1}", {"properties": {"N": {"number": 1}}}) is None


def test_erro_do_portal_vira_excecao_sem_segredo(portal):
    _, _ = portal
    def quebra(req, timeout=None):
        raise urllib.error.HTTPError(req.full_url, 422, "x", {}, io.BytesIO(b'{"erro":"RECUSADO"}'))
    p = NP.Portal(env={}, abrir=quebra)
    p._cred = ("cid", "segredo-xyz")
    with pytest.raises(NP.ErroPortal) as e:
        p.gravar(B, "atualizar", P1, {"N": {"number": 1}}, "o")
    assert "422" in str(e.value) and "segredo-xyz" not in str(e.value)


# ---------- 13/12: ligar um por um pelo robos-portal.json (servidor/robo_fila.py) ----------
def test_fonte_banco_por_robo(tmp_path, monkeypatch):
    import sys, pathlib
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
    import robo_fila as RF
    cfg = tmp_path / "robos-portal.json"
    cfg.write_text(json.dumps({"fonte_banco": {"fila": ["408c5ab5-32d3-8184-b2d8-df1a799923bd"], "contas": [],
                                               "bases": ["lixo"]}}), encoding="utf-8")
    monkeypatch.setattr(RF, "CONFIG", cfg)
    env = {"ROBOS_FONTE": "banco", "ROBOS_BANCO_BASES": "x" * 32}
    RF.aplicar_fonte(env, "fila")
    assert env == {"ROBOS_FONTE": "banco", "ROBOS_BANCO_BASES": "408c5ab532d38184b2d8df1a799923bd"}
    for quem in ("contas", "bases", "medicoes", None):          # vazio, lixo, fora da lista e filhos = Notion
        env = {"ROBOS_FONTE": "banco", "ROBOS_BANCO_BASES": "x" * 32, "OUTRA": "1"}
        RF.aplicar_fonte(env, quem)
        assert env == {"OUTRA": "1"}, quem
    cfg.write_text("não é json", encoding="utf-8")
    env = {}
    RF.aplicar_fonte(env, "fila")
    assert env == {}


def test_ler_pagina_pede_so_uma(portal):
    """16/12 (PORTAL-API 0180): GET /pages/<id> pede ?pagina=<id>, sem baixar a base inteira."""
    p, w = portal
    assert p.atender("GET", f"/pages/{P1}")["properties"]["N"]["number"] == 2
    gets = [u for (m, u, _, _) in w.pedidos if m == "GET" and not u.split("/api/servico/base/")[1].startswith("pagina/")]
    assert gets == [NP.URL + B + "?pagina=" + P1]


def test_nomes_do_registro_e_colunas_que_baixam():
    assert NP._nomes_do_registro([{"name": "a.pdf"}, {"name": "a.pdf"}, {"name": "b"}, {"name": "b"}]) == [
        "a.pdf", "a (2).pdf", "b", "b (2)"]
    assert NP._baixavel("CONTRATO ASSINADO") and NP._baixavel("RECEBIMENTO - SINAL COMPROVANTE")
    assert NP._baixavel("COMPROVANTE CARTÓRIO")
    assert not NP._baixavel("COMPRADOR 1 - COMPROVANTE DE ENDEREÇO")
    assert not NP._baixavel("COMPROVANTES DE RENDA COMPRADOR 1")


def test_arquivo_sem_copia_no_portal_falha_sem_buscar_no_notion():
    p = NP.Portal.__new__(NP.Portal)
    p._pedir = lambda *a, **k: {"arquivos": [{"coluna": "CONTRATO ASSINADO", "nome": "a.pdf", "url": "u1"}]}
    pid = "a" * 32
    ok = {"properties": {"CONTRATO ASSINADO": {"type": "files", "files": [{"type": "file", "name": "a.pdf", "file": {}}]}}}
    p._links_dos_arquivos(pid, ok)
    assert ok["properties"]["CONTRATO ASSINADO"]["files"][0]["file"]["url"] == "u1"
    falta = {"properties": {"CONTRATO ASSINADO": {"type": "files", "files": [{"type": "file", "name": "x.pdf", "file": {}}]}}}
    with pytest.raises(NP.ErroPortal):
        p._links_dos_arquivos(pid, falta)


def test_estrutura_e_listas_de_opcoes_pelo_portal(portal):
    p, w = portal
    props = p.atender("GET", f"/databases/{B}")["properties"]
    assert props["Nome"]["type"] == "title" and w.pedidos[-1][1].endswith("?desde=2999-01-01")
    p.atender("PATCH", f"/databases/{B}", {"properties": {"SITUAÇÃO": {"select": {"options": [{"id": "x", "name": "A"}, {"name": "B"}]}}}})
    metodo, url, corpo, _ = w.pedidos[-1]
    assert metodo == "POST" and url.endswith("/api/servico/base/opcoes/" + B)
    assert corpo == {"coluna": "SITUAÇÃO", "opcoes": ["A", "B"]}
    fora = NP.Portal(env={"ROBOS_FONTE": "banco", "ROBOS_BANCO_BASES": "c" * 32}, abrir=w)
    assert fora.atender("GET", f"/databases/{B}") is None
