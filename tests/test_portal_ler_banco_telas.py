# -*- coding: utf-8 -*-
"""Portal lê do banco: equivalência dos conversores do app.js (CONVERSORES DO DIST/) com os geradores Python REAIS.

De um lado, fetch_vendas.py, fetch_documentos.py e fetch_pos_obra.py rodam de verdade com a API do Notion falsa
servindo as bases fictícias cruas (tests/fixtures/portal_banco/bases_ficticias.py) -> dist/*.json "esperados".
Do outro, as MESMAS bases passaram pelo PORTAL-API de verdade (espelho + migrations 0006/0010 + cadastro
supabase/portal_base_leitura.sql + montarBase; ver gerar_base.mjs) -> api_base.json; o app.js converte.
Diferenças conhecidas e aceitas (todas para o lado de mostrar menos) são aplicadas no esperado de forma explícita.
"""
import importlib.util
import json
import pathlib
import re

import pytest

import test_portal_ler_banco as T

RAIZ = T.RAIZ
FIX = RAIZ / "tests" / "fixtures" / "portal_banco"
pytestmark = pytest.mark.skipif(not T.NODE, reason="sem Node para rodar o app.js")

_spec = importlib.util.spec_from_file_location("bases_ficticias", FIX / "bases_ficticias.py")
BF = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(BF)
OBRA_COM_POS = BF.P[0].replace("-", "")


def respostas():
    return json.loads((FIX / "api_base.json").read_text(encoding="utf-8"))["respostas"]


def api_falsa_de(bases):
    por_id = {b["id"]: b for b in bases.values()}
    paginas = {p["id"].replace("-", ""): p for b in bases.values() for p in b["paginas"]}

    def api_falsa(method, path, body=None, tentativas=4):
        m = re.match(r"^/databases/([0-9a-f-]+)(/query)?$", path)
        if m:
            b = por_id.get(m.group(1).replace("-", ""))
            if m.group(2):
                return {"results": [p for p in (b["paginas"] if b else []) if not p.get("archived")], "has_more": False}
            if method == "PATCH":
                raise AssertionError("o fixture já tem as opções de desfalque: PATCH não pode acontecer")
            return {"properties": b["schema"] if b else {}, "title": BF.txt(b["titulo"]) if b else []}
        m = re.match(r"^/pages/([0-9a-f-]+)$", path)
        if m:
            p = paginas.get(m.group(1).replace("-", ""))
            if not p:
                raise Exception("404 (página fictícia fora das bases)")
            return p
        if path == "/search":
            return {"results": [{"object": "database", "id": BF.hif(BF.TIPOS), "title": BF.txt(BF.TIPOS_TITULO),
                                 "archived": False}]}
        return {"results": [], "has_more": False}
    return api_falsa


@pytest.fixture(scope="module")
def dist_python(tmp_path_factory):
    """dist/ gerado pelos fetch_*.py de verdade (cada um num 'processo' limpo, como no workflow)."""
    import fetch_vendas as fv
    import fetch_documentos as fd
    import fetch_pos_obra as fp
    pasta = tmp_path_factory.mktemp("dist")
    api = api_falsa_de(BF.bases())
    with pytest.MonkeyPatch.context() as mp:
        for mod in (fv, fd, fp):
            mp.setattr(mod, "api", api)
        mp.setattr(fv, "TOKEN", "falso")
        mp.setenv("NOTION_TOKEN", "falso")
        mp.delenv("TIPOS_CASA_DB_ID", raising=False)
        mp.setattr(fv, "SAIDA", str(pasta))
        mp.setattr(fp, "SAIDA", str(pasta))
        for mod in (fv, fd, fp):
            mp.setattr(fv, "_TITULOS_RELACAO", {})
            mp.setattr(fv, "_BASES_JA_LIDAS", set())
            mod.main()
    ler = lambda n: json.loads((pasta / n).read_text(encoding="utf-8"))
    out = {n: ler(n) for n in ("schema.json", "vendas.json", "mapa_vendas.json", "ligacoes.json", "documentos.json",
                               "docs.json", "pos_obra.json")}
    out["pos_obra/obra.json"] = ler(f"pos_obra/{OBRA_COM_POS}.json")
    out["_pos_obra_arquivos"] = sorted(x.name for x in (pasta / "pos_obra").iterdir())
    return out


def converter(arq, *resps):
    r = T.rodar(T.NOVO, {}, ler=(), dist=arq, respostas=resps)
    assert r["dist"] is not None, r.get("recusa")
    assert r["dist"].get("__sem_conversor") is None, f"{arq} sem conversor no app.js"
    return r["dist"]


def sem_carimbo(d):
    d = json.loads(json.dumps(d))
    d.pop("updated_at", None)
    return d


def canon(x):
    """Comparação estrita: no Python 1 == True e o assert de dicts não vê a troca de contagem por sim/não.
    Número inteiro em float (1.0 do Python, 1 do JS) é o mesmo no JSON."""
    if isinstance(x, bool) or x is None or isinstance(x, str):
        return x
    if isinstance(x, float) and x.is_integer():
        return int(x)
    if isinstance(x, (int, float)):
        return x
    if isinstance(x, list):
        return [canon(i) for i in x]
    return {k: canon(v) for k, v in x.items()}


def igual(js, py):
    assert js == py
    assert json.dumps(canon(js), sort_keys=True, ensure_ascii=False) == json.dumps(canon(py), sort_keys=True, ensure_ascii=False)


def escondidas_sem_opcoes(campos):
    """Diferença conhecida: das colunas escondidas o banco não manda as opções (o fetch publicava)."""
    mudou = []
    for c in campos:
        if c.get("sensivel") and c.get("opcoes") is not None:
            c["opcoes"] = None
            mudou.append(c["nome"])
    return mudou


# ---------------------------------------------------------------- fixtures coerentes
def test_fixture_do_banco_saiu_das_bases_ficticias():
    """api_base.json foi gerado das mesmas bases: mesmas páginas (sem as arquivadas), na ordem de criação."""
    r, bases = respostas(), BF.bases()
    pares = {"vendas": "vendas", "documentos": "documentos", "docs": "documentos", "docs_atv": "documentos_atv",
             "ligacoes": "ligacoes", "pos_obra": "pos_obra", "pos_obra_atv": "pos_obra_atv", "tipos_casa": "tipos_casa"}
    assert sorted(r) == sorted(pares)
    for ap, b in pares.items():
        assert [p["id"] for p in r[ap]["paginas"]] == [p["id"] for p in bases[b]["paginas"] if not p.get("archived")], ap
        assert "esquema" in r[ap] and "ocultas" in r[ap] and "titulos" in r[ap], f"{ap}: gerado sem a migration 0010"
    # o que o banco esconde não aparece em lugar nenhum da resposta
    texto = json.dumps(r, ensure_ascii=False)
    for segredo in ("Fulano Fictício", "000.000.000-00", "12.345.678/0001-00", "CASADO", "c.pdf", "62 1"):
        assert segredo not in texto, segredo


# ---------------------------------------------------------------- equivalência por arquivo
def test_schema_json_igual_ao_fetch_vendas(dist_python):
    py, js = sem_carimbo(dist_python["schema.json"]), converter("schema.json", respostas()["vendas"])
    assert js.pop("updated_at") == "2026-12-10T13:04:05"
    assert escondidas_sem_opcoes(py["campos"]) == ["ESTADO CIVIL"]        # a única diferença do fixture, e é esta
    assert {"nome": "OBRA ANTIGA", "tipo": "relation", "opcoes": None, "editavel": False} in py["campos"]   # coluna "extra"
    igual(js, py)


def test_ligacoes_json_igual_ao_fetch_vendas(dist_python):
    py, js = sem_carimbo(dist_python["ligacoes.json"]), converter("ligacoes.json", respostas()["ligacoes"])
    assert py["total"] == 2 and py["ligacoes"][0]["v"]["Vínculo Obra"] == ["TB 18 QD 49 LT 31"]   # alcança as regras
    assert js.pop("updated_at") == "2026-12-10T13:04:05"
    assert escondidas_sem_opcoes(py["schema"]) == []
    igual(js, py)


def test_mapa_vendas_json_igual_ao_fetch_vendas(dist_python):
    """Entrada: o vendas.json (o /api/vendas/dados monta o mesmo JSON, equivalência testada no PORTAL-API) + TIPOS DE CASA."""
    vendas = json.loads(json.dumps(dist_python["vendas.json"]))
    py = sem_carimbo(dist_python["mapa_vendas.json"])
    js = converter("mapa_vendas.json", vendas, respostas()["tipos_casa"])
    assert js.pop("updated_at") == "2026-12-10T13:04:05"     # a cópia mais velha: TIPOS DE CASA (o vendas.json é de agora)
    assert [r["vendida"] for r in py["rows"]] == [True, False, False, True] and len(py["tipos"]) == 2
    igual(js, py)


def test_docs_json_igual_ao_fetch_documentos(dist_python):
    r = respostas()
    py, js = sem_carimbo(dist_python["docs.json"]), converter("docs.json", r["docs"], r["docs_atv"])
    assert js.pop("updated_at") == "2026-12-10T12:00:00"                 # a cópia mais velha das duas bases
    assert len(py["atividades"]) >= 3 and py["ocultas"] == ["ANEXOS", "CPF/CNPJ"]
    assert any(a["dups"] for a in py["atividades"]) and any(o.get("sens") for o in py["obras"])
    assert escondidas_sem_opcoes(py["campos"]) == []
    igual(js, py)


def test_pos_obra_json_igual_ao_fetch_pos_obra(dist_python):
    r = respostas()
    py, js = sem_carimbo(dist_python["pos_obra.json"]), converter("pos_obra.json", r["pos_obra"], r["pos_obra_atv"])
    assert js.pop("updated_at") == "2026-12-10T12:30:00"
    assert py["total"] == 3 and len(py["marcacoes"]) >= 4 and py["abertos"] and py["flexCampo"]["opcoes"]

    igual(js, py)


def test_pos_obra_por_obra_igual_ao_fetch_pos_obra(dist_python):
    r = respostas()
    py = sem_carimbo(dist_python["pos_obra/obra.json"])
    js = converter(f"pos_obra/{OBRA_COM_POS}.json", r["pos_obra"], r["pos_obra_atv"])
    js.pop("updated_at")
    assert py["atividades"] and "FOTOS" in py["valores"]
    sem = [x for x in py["atividades"] if x["nome"] == "TB 18 CS 2 - sem serviço"][0]
    assert "Serviço" in sem["faltando"]                         # lista vazia não é "preenchido"
    igual(js, py)
    # obra sem arquivo no dist/ (sem cliente): o conversor recusa, como o 404 do dist/
    sem = BF.P[2].replace("-", "")
    assert f"{sem}.json" not in dist_python["_pos_obra_arquivos"]
    rr = T.rodar(T.NOVO, {}, ler=(), dist=f"pos_obra/{sem}.json", respostas=(r["pos_obra"], r["pos_obra_atv"]))
    assert rr["dist"] is None and rr["recusa"]


# ---------------------------------------------------------------- recusa -> dist/
@pytest.mark.parametrize("arq,aps", [("schema.json", ["vendas"]), ("ligacoes.json", ["ligacoes"]),
                                     ("docs.json", ["docs", "docs_atv"]), ("pos_obra.json", ["pos_obra", "pos_obra_atv"]),
                                     ("mapa_vendas.json", [None, "tipos_casa"])])
@pytest.mark.parametrize("estrago", ["sem_0010", "sem_varredura", "nao_ok"])
def test_resposta_sem_a_0010_ou_estranha_e_recusada(dist_python, arq, aps, estrago):
    r = respostas()
    resps = []
    for i, ap in enumerate(aps):
        d = json.loads(json.dumps(dist_python["vendas.json"] if ap is None else r[ap]))
        if i == len(aps) - 1:              # estraga a última (no mapa, a de TIPOS DE CASA)
            if estrago == "sem_0010":
                d.pop("esquema")           # banco só com a 0006
            elif estrago == "sem_varredura":
                d["ultima_varredura"] = None
            else:
                d["ok"] = False
        resps.append(d)
    rr = T.rodar(T.NOVO, {}, ler=(), dist=arq, respostas=resps)
    assert rr["dist"] is None and rr["recusa"], arq


# ---------------------------------------------------------------- pela tela (modo ligado)
def test_docs_json_pela_tela_le_as_duas_bases_e_cai_no_dist_se_uma_falhar():
    r = respostas()
    modo = "/api/portal/documentos/modo"
    dist = {"ok": True, "obras": [], "veio": "dist"}
    rotas = {modo: T.LIGADO, "/api/base/docs": r["docs"], "/api/base/docs_atv": r["docs_atv"], "dist/docs.json": dist}
    ok = T.rodar(T.NOVO, rotas, ler=(("docs.json", "docs"),), pathname="/documentos.html")
    assert T.urls(ok) == [modo, "/api/base/docs", "/api/base/docs_atv"]
    assert ok["lidos"][0]["ok"] is True and ok["lidos"][0]["total"] == 5 and "veio" not in ok["lidos"][0]
    falha = T.rodar(T.NOVO, {**rotas, "/api/base/docs_atv": {"__status": 403}}, ler=(("docs.json", "docs"),),
                    pathname="/documentos.html")
    assert falha["lidos"][0] == {"online": True, **dist}


def test_pos_obra_por_obra_pela_tela():
    r = respostas()
    modo = "/api/portal/pos-obra/modo"
    rotas = {modo: T.LIGADO, "/api/base/pos_obra": r["pos_obra"], "/api/base/pos_obra_atv": r["pos_obra_atv"]}
    x = T.rodar(T.NOVO, rotas, ler=((f"pos_obra/{OBRA_COM_POS}.json", "pos_obra_obra"),), pathname="/pos-obra.html")
    assert T.api(x) == [modo, "/api/base/pos_obra", "/api/base/pos_obra_atv"]
    assert x["lidos"][0]["id"] == BF.P[0] and x["lidos"][0]["online"] is True


@pytest.mark.parametrize("ordem", ["notion", "invertida"])
def test_documentos_json_nao_depende_da_ordem_das_colunas_do_banco(monkeypatch, tmp_path, ordem):
    """O jsonb do banco não guarda a ordem do Notion: o achar() do conversor tem de escolher a mesma coluna sempre."""
    py = T._documentos_do_python(monkeypatch, tmp_path)
    cru = json.loads((FIX / "documentos_notion.json").read_text(encoding="utf-8"))
    nomes = list(cru["schema"]) if ordem == "notion" else list(reversed(list(cru["schema"])))
    b = json.loads(json.dumps(T._resposta_do_banco()))
    for p in b["paginas"]:
        p["props"] = {n: p["props"][n] for n in nomes if n in p["props"]}
    js = T.rodar(T.NOVO, {}, ler=(), converter=b)["convertido"]
    py.pop("updated_at"), js.pop("updated_at")
    igual(js, py)
