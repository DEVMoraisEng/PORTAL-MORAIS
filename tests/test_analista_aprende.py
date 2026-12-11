# -*- coding: utf-8 -*-
"""Memória do Analista de Projetos alimentada pelos pedidos de correção (servidor/analista_aprende.py).
03/12/2026: aprendia e gravava direto. 10/12/2026 (fase 2): só PROPÕE no Supabase; quem aprova é ADM/MASTER."""
import base64
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import analista_aprende as A  # noqa: E402

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFUlEQVR4XmP8//8/AwwwwVkMDHg4AJZuAwUa4ET8AAAAAElFTkSuQmCC")

REGRAS = [
    {"id": "C-PB-1", "prefeitura": "SC", "grupo": "Planta baixa", "texto": "Quartos com dimensão mínima de 2,50 m.", "recorrencia": 3, "vezes_vista": 0},
    {"id": "C-REC-1", "prefeitura": "SC", "grupo": "Caixa de recarga", "texto": "Caixa de recarga locada em planta com medidas.", "recorrencia": 2, "vezes_vista": 0},
    {"id": "G-CAR-1", "prefeitura": "GYN", "grupo": "Carimbo e notas", "texto": "Carimbo completo.", "recorrencia": 3, "vezes_vista": 0},
]


def test_checklist_lido_do_analista():
    b = A.regras_base()
    assert len(b["SC"]) >= 30 and len(b["GYN"]) >= 30
    pb1 = [r for r in b["SC"] if r["id"] == "C-PB-1"][0]
    assert pb1["grupo"] == "Planta baixa" and pb1["peso"] == 3 and "2,50" in pb1["txt"]
    assert not any(r["id"].startswith("E-") for r in b["SC"] + b["GYN"])      # o executivo não entra


class Supa:
    """Imita o PostgREST: guarda o que o módulo escreveu e responde as leituras."""

    def __init__(self, peds, regras=REGRAS, pendentes=(), regras_falham=False):
        self.peds, self.regras, self.regras_falham = peds, list(regras), regras_falham
        self.pendentes = [dict(p) for p in pendentes]
        self.escritas = []

    def rest(self, metodo, caminho, corpo=None, prefer=""):
        if metodo == "GET" and caminho.startswith("correcoes_projeto"):
            return [dict(p) for p in self.peds]
        if metodo == "GET" and caminho.startswith("agente_regra"):
            if self.regras_falham:
                raise RuntimeError("HTTP 503")
            return [dict(r) for r in self.regras]
        if metodo == "GET" and caminho.startswith("agente_proposta"):
            return [dict(p) for p in self.pendentes]
        self.escritas.append((caminho, corpo))
        if caminho == "rpc/agente_propor":
            return len(self.escritas)
        if caminho == "rpc/agente_contar":
            return 1
        return None

    def baixar(self, caminho):
        return PNG

    def de(self, caminho):
        return [c for k, c in self.escritas if k == caminho]


def ia(itens, enviados):
    def chamar(chave, corpo):
        enviados.append(corpo)
        return {"content": [{"type": "tool_use", "id": "a", "name": "aprender", "input": {"itens": itens}}]}
    return chamar


def _cfg(tmp_path):
    (tmp_path / "k.txt").write_text("sk-teste")
    return {"ia_chave_arquivo": str(tmp_path / "k.txt")}


def _ped(pid="p1", obs=""):
    return {"id": pid + "0" * (36 - len(pid)), "obra": "RR 03 QD 03 LT 05", "prefeitura": "SC", "obs": obs,
            "anexos": [{"caminho": "p1/entrada/1-despacho.png", "papel": "despacho"},
                       {"caminho": "p1/entrada/2-escritura.png", "papel": "escritura"}]}


def test_pedido_novo_conta_regra_e_so_propoe(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "ESTADO", tmp_path / "analista-regras.json")
    monkeypatch.setattr(A, "RAIZ", tmp_path)
    peds = [_ped(obs="Não mostrar rufo na garagem descoberta.")]
    pend = [{"id": 90, "acao": "nova", "regra_id": None, "prefeitura": "SC",
             "texto_novo": "Seta de caimento da calçada pública indicada no desenho da calçada."}]
    supa = Supa(peds, pendentes=pend)
    enviados = []
    itens = [{"pedido": "Rever a dimensão do Quarto 01", "tipo": "projeto", "regra": "C-PB-1"},
             {"pedido": "Taxa", "tipo": "documento"},
             {"pedido": "Indicar o sentido de abertura do portão de garagem", "tipo": "projeto",
              "nova": {"grupo": "Planta baixa", "peso": 2, "txt": "Portão da garagem com o sentido de abertura indicado em planta, sem invadir a calçada."}},
             {"pedido": "CPF", "tipo": "projeto", "nova": {"grupo": "Carimbo", "peso": 3, "txt": "Carimbo com o CPF 123.456.789-00 do representante."}},
             {"pedido": "calçada", "tipo": "projeto", "nova": {"grupo": "Calçada", "peso": 2,
              "txt": "Seta de caimento da calçada publica indicada no desenho da calçada"}},
             {"pedido": "caixa sem o 60x60", "tipo": "projeto", "regra": "C-REC-1",
              "ajuste": "Caixa de recarga locada em planta com medidas; detalhe mostra a parte gradeada 60 x 60."},
             {"pedido": "repetiu regra existente", "tipo": "projeto", "nova": {"grupo": "Planta baixa", "peso": 3,
              "txt": "Quartos com dimensão mínima de 2,50 metros."}}]
    r = A.rodada(supa, _cfg(tmp_path), log=lambda m: None, chamar_ia=ia(itens, enviados))
    assert r["lidos"] == 1 and r["mudou"] is False
    # nada vira regra: só contagem, precedentes e propostas
    assert not [k for k, _ in supa.escritas if k.startswith("agente_regra")]
    assert [c["p_regra_id"] for c in supa.de("rpc/agente_contar")] == ["C-PB-1", "C-REC-1", "C-PB-1"]
    props = supa.de("rpc/agente_propor")
    assert sorted((p["p_acao"], str(p["p_regra_id"])) for p in props) == [
        ("editar", "C-REC-1"), ("nova", "None"), ("nova", "None")]
    portao = [p for p in props if p["p_texto"].startswith("Portão")][0]
    assert portao["p_grupo"] == "Planta baixa" and portao["p_recorrencia"] == 2 and portao["p_origem_tipo"] == "parecer"
    assert portao["p_origem_ref"] == peds[0]["id"] and "abertura do portão" in portao["p_texto_origem"]
    calc = [p for p in props if p["p_acao"] == "nova" and p is not portao][0]
    assert calc["p_texto"] == pend[0]["texto_novo"]               # parecida com a pendente: mesmo texto, soma +1
    assert not any("123.456" in json.dumps(p) for p in props)      # com CPF não vira proposta
    assert len(supa.de("agente_precedente")) == 5
    sistema = enviados[0]["system"]
    assert "C-PB-1:" in sistema and "Senador Canedo" in sistema
    assert "Não mostrar rufo" in sistema and pend[0]["texto_novo"] in sistema    # observação e pendentes vão à IA
    assert len([b for b in enviados[0]["messages"][0]["content"] if b["type"] == "image"]) == 1   # só o despacho
    # segunda vez: o pedido já foi lido
    assert A.rodada(supa, _cfg(tmp_path), log=lambda m: None, chamar_ia=ia(itens, enviados))["lidos"] == 0
    pub = json.loads(A.escrever_dist().read_text(encoding="utf-8"))
    assert pub["regras"] == {"SC": [], "GYN": []} and "RR 03" not in json.dumps(pub)


def test_pedido_so_com_observacao_tambem_aprende(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "ESTADO", tmp_path / "analista-regras.json")
    ped = dict(_ped("p3", obs="A caixa de recarga é por fração."), anexos=[])
    supa, enviados = Supa([ped]), []
    itens = [{"pedido": "caixa por fração", "tipo": "projeto", "nova": {"grupo": "Caixa de recarga", "peso": 3,
              "txt": "Caixa de recarga dimensionada por fração, nunca uma conta só para o empreendimento."}}]
    r = A.rodada(supa, _cfg(tmp_path), log=lambda m: None, chamar_ia=ia(itens, enviados))
    assert r["lidos"] == 1 and supa.de("rpc/agente_propor")[0]["p_grupo"] == "Caixa de recarga"
    assert "observação da equipe" in enviados[0]["messages"][0]["content"][-1]["text"]


def test_supabase_sem_regras_usa_as_da_pagina(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "ESTADO", tmp_path / "analista-regras.json")
    supa, enviados, avisos = Supa([_ped("p4")], regras_falham=True), [], []
    A.rodada(supa, _cfg(tmp_path), log=avisos.append, chamar_ia=ia([], enviados))
    assert any("analista-projetos.html" in a for a in avisos) and "C-PB-1:" in enviados[0]["system"]


def test_pedido_que_falha_tenta_tres_vezes(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "ESTADO", tmp_path / "analista-regras.json")
    peds = [{"id": "p2" + "0" * 34, "prefeitura": "GYN", "anexos": [{"caminho": "x/1.png"}]}]

    def cai(chave, corpo):
        raise RuntimeError("IA não respondeu")
    for _ in range(4):
        A.rodada(Supa(peds), _cfg(tmp_path), log=lambda m: None, chamar_ia=cai)
    assert A.ler_estado()["falhas"][peds[0]["id"]] == 3


def test_ia_que_recusa_ferramenta_obrigatoria_repete_no_automatico():
    vistos = []

    def chamar(chave, corpo):
        vistos.append(corpo["tool_choice"]["type"])
        if corpo["tool_choice"]["type"] == "tool":
            raise RuntimeError("IA respondeu HTTP 400: thinking")
        return {"content": [{"type": "tool_use", "name": "aprender", "input": {"itens": [{"pedido": "x", "tipo": "documento"}]}}]}
    assert A.perguntar(chamar, "k", "m", "s", []) == [{"pedido": "x", "tipo": "documento"}] and vistos == ["tool", "auto"]


def test_proposta_anota_a_obra_e_vira_regra_sozinha_na_segunda(tmp_path, monkeypatch):
    """11/12: aprender sozinho com trava — cada proposta leva a obra; a função do banco aprova na 2ª obra."""
    monkeypatch.setattr(A, "ESTADO", tmp_path / "analista-regras.json")

    class SupaObra(Supa):
        obras: dict = {}

        def rest(self, metodo, caminho, corpo=None, prefer=""):
            if caminho == "rpc/agente_proposta_obra":
                self.escritas.append((caminho, corpo))
                vistas = self.obras.setdefault("p", set())
                vistas.add(corpo["p_obra"])
                return {"ok": True, "obras": len(vistas), "aprovada": len(vistas) >= 2, "regra": "C-APR-9"}
            return super().rest(metodo, caminho, corpo, prefer)

    itens = [{"pedido": "portão", "tipo": "projeto", "nova": {"grupo": "Planta baixa", "peso": 2,
              "txt": "Portão da garagem com o sentido de abertura indicado em planta, sem invadir a calçada."}}]
    p1, p2 = dict(_ped("p5"), obra_id="obra-a"), dict(_ped("p6"), obra_id="obra-b")
    supa, logs = SupaObra([p1, p2]), []
    r = A.rodada(supa, _cfg(tmp_path), log=logs.append, chamar_ia=ia(itens, []), max_pedidos=2)
    assert [c["p_obra"] for c in supa.de("rpc/agente_proposta_obra")] == ["obra-a", "obra-b"]
    assert r["aprendidas"] == ["nova:C-APR-9"]
    assert any("virou regra sozinho" in m for m in logs)


def test_banco_sem_a_fase5_segue_so_propondo(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "ESTADO", tmp_path / "analista-regras.json")

    class SupaVelho(Supa):
        def rest(self, metodo, caminho, corpo=None, prefer=""):
            if caminho == "rpc/agente_proposta_obra":
                raise RuntimeError("HTTP 404")
            return super().rest(metodo, caminho, corpo, prefer)

    itens = [{"pedido": "portão", "tipo": "projeto", "nova": {"grupo": "Planta baixa", "peso": 2,
              "txt": "Portão da garagem com o sentido de abertura indicado em planta, sem invadir a calçada."}}]
    supa = SupaVelho([dict(_ped("p7"), obra_id="obra-a")])
    r = A.rodada(supa, _cfg(tmp_path), log=lambda m: None, chamar_ia=ia(itens, []))
    assert r["lidos"] == 1 and len(supa.de("rpc/agente_propor")) == 1 and r["aprendidas"] == []
