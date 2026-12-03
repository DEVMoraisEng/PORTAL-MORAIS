# -*- coding: utf-8 -*-
"""Memória do Analista de Projetos alimentada pelos pedidos de correção (servidor/analista_aprende.py, 03/12/2026)."""
import base64
import json
import pathlib
import sys

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent.parent / "servidor"))
import analista_aprende as A  # noqa: E402

PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAQAAAAECAIAAAAmkwkpAAAAFUlEQVR4XmP8//8/AwwwwVkMDHg4AJZuAwUa4ET8AAAAAElFTkSuQmCC")


def test_checklist_lido_do_analista():
    b = A.regras_base()
    assert len(b["SC"]) >= 30 and len(b["GYN"]) >= 30
    pb1 = [r for r in b["SC"] if r["id"] == "C-PB-1"][0]
    assert pb1["grupo"] == "Planta baixa" and pb1["peso"] == 3 and "2,50" in pb1["txt"]
    assert not any(r["id"].startswith("E-") for r in b["SC"] + b["GYN"])      # o executivo não entra


class Supa:
    def __init__(self, peds):
        self.peds = peds

    def rest(self, metodo, caminho, corpo=None, prefer=""):
        return [dict(p) for p in self.peds]

    def baixar(self, caminho):
        return PNG


def ia(itens, enviados):
    def chamar(chave, corpo):
        enviados.append(corpo)
        return {"content": [{"type": "tool_use", "id": "a", "name": "aprender", "input": {"itens": itens}}]}
    return chamar


def _cfg(tmp_path):
    (tmp_path / "k.txt").write_text("sk-teste")
    return {"ia_chave_arquivo": str(tmp_path / "k.txt")}


def test_pedido_novo_conta_regra_existente_e_aprende_regra_nova(tmp_path, monkeypatch):
    monkeypatch.setattr(A, "ESTADO", tmp_path / "analista-regras.json")
    monkeypatch.setattr(A, "RAIZ", tmp_path)
    peds = [{"id": "p1" + "0" * 34, "obra": "RR 03 QD 03 LT 05", "prefeitura": "SC",
             "anexos": [{"caminho": "p1/entrada/1-despacho.png", "papel": "despacho"},
                        {"caminho": "p1/entrada/2-escritura.png", "papel": "escritura"}]}]
    enviados = []
    itens = [{"pedido": "Rever a dimensão do Quarto 01", "tipo": "projeto", "regra": "C-PB-1"},
             {"pedido": "Taxa", "tipo": "documento"},
             {"pedido": "Indicar o sentido de abertura do portão de garagem", "tipo": "projeto",
              "nova": {"grupo": "Planta baixa", "peso": 2, "txt": "Portão da garagem com o sentido de abertura indicado em planta, sem invadir a calçada."}},
             {"pedido": "CPF", "tipo": "projeto", "nova": {"grupo": "Carimbo", "peso": 3, "txt": "Carimbo com o CPF 123.456.789-00 do representante."}},
             {"pedido": "repetida", "tipo": "projeto", "nova": {"grupo": "Planta baixa", "peso": 2,
              "txt": "Portão da garagem com o sentido de abertura indicado na planta, sem invadir a calçada."}}]
    r = A.rodada(Supa(peds), _cfg(tmp_path), log=lambda m: None, chamar_ia=ia(itens, enviados))
    assert r["lidos"] == 1 and r["novas"] == ["C-APR-1"]
    e = A.ler_estado()
    nova = e["regras"]["SC"][0]
    assert nova["grupo"] == "Planta baixa" and nova["peso"] == 2 and nova["vezes"] == 1
    assert e["contagem"]["SC"] == {"C-PB-1": 1, "C-APR-1": 2}          # a repetida conta na nova, não vira outra
    assert len([b for b in enviados[0]["messages"][0]["content"] if b["type"] == "image"]) == 1   # só o despacho
    assert "C-PB-1:" in enviados[0]["system"] and "Senador Canedo" in enviados[0]["system"]
    # segunda vez: o pedido já foi lido
    assert A.rodada(Supa(peds), _cfg(tmp_path), log=lambda m: None, chamar_ia=ia(itens, enviados))["lidos"] == 0
    pub = json.loads(A.escrever_dist().read_text(encoding="utf-8"))
    assert pub["regras"]["SC"][0]["id"] == "C-APR-1" and "pedido" not in pub["regras"]["SC"][0]
    assert "vistos" not in pub and "RR 03" not in json.dumps(pub)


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
