# -*- coding: utf-8 -*-
"""Baixas para validar (robo_mc_baixas.py). Dados inventados."""
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import robo_mc_baixas as B  # noqa: E402

DOC = {"b": "documentos", "id": "a" * 32, "nome": "RB 24 QD 06 LT 26", "casa": None, "abertos": ["alvara_taxas", "art", "habite_taxas", "cnd"]}


def venda(i, casa, abertos=("rcpm", "gcap"), nome="RB 24 QD 06 LT 26"):
    return {"b": "vendas", "id": str(i) * 32, "nome": nome, "casa": casa, "abertos": list(abertos)}


@pytest.mark.parametrize("nome,vai", [("RB 24, QD 06 LT 26 - CASA 1", ("RB 24 QD 6 LT 26", "1")), ("RB 24 QD 6 LT 26", ("RB 24 QD 6 LT 26", "")), ("Maceió Qd 129 Lt 71A", ("MACEIO QD 129 LT 71A", ""))])
def test_chave(nome, vai):
    assert B.chave(nome) == vai


@pytest.mark.parametrize("cat,desc,item", [
    ("ALVARÁ / HABITE-SE / LICENÇAS DE OBRA", "Alvará", "alvara_taxas"), ("ALVARÁ / HABITE-SE / LICENÇAS DE OBRA", "ALVARÁ - USO DO SOLO", "uso_solo"),
    ("ALVARÁ / HABITE-SE / LICENÇAS DE OBRA", "Alvará de demolição - entrada", ""), ("ALVARÁ / HABITE-SE / LICENÇAS DE OBRA", "Alvará final", ""),
    ("ALVARÁ / HABITE-SE / LICENÇAS DE OBRA", "Habite - se (número oficial)", "habite_taxas"), ("ALVARÁ / HABITE-SE / LICENÇAS DE OBRA", "Estrutura metálica (telhado pós habite", ""),
    ("ART / TAXAS CREA DE OBRA", "ART", "art"), ("ART / TAXAS CREA DE OBRA", "ART de acréscimo", "art_acrescimo"), ("ART / TAXAS CREA DE OBRA", "ART desmembramento", ""),
    ("ART / TAXAS CREA DE OBRA", "ART de substituição", ""), ("REGISTRO DE LOTE", "Certidões", ""), ("REGISTRO DE LOTE", "Registro/Incorporação", ""), ("REGISTRO DE LOTE", "Registro", "registro"),
    ("MATERIAIS (OBRAS)", "bacia sanitária e acabamento registro", ""), ("HONORÁRIOS CONTÁBEIS DE OBRA", "Constituição SCP RET", ""), ("DARF RET (INCORPORAÇÃO)", "DARF RET - casa 1", ""),
    ("HONORÁRIOS CONTÁBEIS", "Honorário GCAP set 25 casa 1", ""), ("GANHO DE CAPITAL", "GCAP ref jul 25 casa 2", "gcap"), ("SEGURO RCPM (OBRA)", "RCPM CS2", "rcpm"),
    ("DESPACHANTE / SERVIÇOS", "Reconhecimento de firma", ""), ("DESPACHANTE / SERVIÇOS", "Despachante", "despachante"), ("ITBI", "Taxa de avaliação ITSI", ""),
    ("ISSQN Retido s/ Serviços de Obra", "ISSQN", "issqn"), ("ISSQN Retido s/ Serviços de Obra", "ISSQN demolição", ""), ("ISSQN Retido s/ Serviços de Obra", "Multa ISSQN", ""), ("COMISSÕES", "ISSQN", "")])
def test_pagamento(cat, desc, item):
    assert B.item_do_pagamento(cat, desc) == item


@pytest.mark.parametrize("nome,item", [
    ("ESCRITURA - RB 24.pdf", "escritura"), ("MINUTA ESCRITURA.pdf", ""), ("CERTIDÃO LOTE - RB 24.pdf", "certidao_lote"), ("CERTIDÃO - RB 24.pdf", ""), ("RCPM CS1 - RB 24.pdf", "rcpm"),
    ("ALVARÁ.pdf", "alvara"), ("TAXA ALVARÁ.pdf", ""), ("HABITE-SE.pdf", "habite"), ("ISSQN.pdf", "issqn"), ("ISS - CASA 1.pdf", "issqn"), ("CERTIDÃO ISSQN CASA 1.pdf", "issqn"), ("GUIA ISSQN.pdf", ""), ("COMPROVANTE ISSQN.pdf", ""), ("MISSAO.pdf", ""), ("USO DO SOLO.pdf", "uso_solo_emitido"), ("CONTRATO DE COMPRA E VENDA CS1.pdf", "contrato_cv"),
    ("CONTRATO CAIXA CS2.pdf", "contrato_banco"), ("CERTIDÃO MATRICULA CS1.pdf", "certidoes"), ("ARQ EXECUTIVO.pdf", ""), ("DARF RET.pdf", ""), ("RET.pdf", "ret")])
def test_arquivo(nome, item):
    assert B.item_do_arquivo(nome) == item


def pag(item, ref="p1", casa="", dia="2026-12-16", texto="x", lote="RB 24 QD 6 LT 26"):
    return (lote, casa, item, ref, dia, "CAT", texto)


def test_so_coluna_aberta_e_linha_certa():
    f, n = B.montar([DOC], [pag("alvara_taxas"), pag("itbi", "p2"), pag("art", "p3", lote="OUTRO")], [])
    assert [(x["item"], x["pagina"], x["data"], x["so_aviso"]) for x in f] == [("alvara_taxas", "a" * 32, "2026-12-16", False)]
    assert n["sem_linha"] == 1 and "16/12/2026" in f[0]["prova"]
    assert B.montar([DOC, dict(DOC, id="b" * 32)], [pag("art")], [])[0] == []      # endereço repetido


def test_taxas_do_habite_se_e_inss_avisam():
    f, _ = B.montar([DOC], [pag("habite_taxas", texto="Habite-se"), pag("cnd", "p2")], [])
    assert "número oficial" in f[0]["aviso"] and f[1]["aviso"] == B.AVISO_INSS
    f, _ = B.montar([DOC], [pag("habite_taxas", "p1", texto="Habite-se"), pag("habite_taxas", "p2", texto="Número oficial"), pag("habite_taxas", "p3", texto="Habite-se (vistoria)")], [])
    assert all(x["aviso"] == "" for x in f)


def test_vendas_casa():
    duas = [venda(1, 1), venda(2, 2)]
    f, _ = B.montar(duas, [pag("rcpm", casa="2")], [])
    assert [(x["pagina"][0], x["so_aviso"]) for x in f] == [("2", False)]
    f, _ = B.montar(duas, [pag("rcpm")], [])
    assert f[0]["so_aviso"] is True
    assert B.montar([venda(1, 1, ()), venda(2, 2)], [pag("rcpm")], [])[0] == []     # o pagamento já é da casa 1, que tem SIM
    assert B.montar([venda(1, 1)], [pag("gcap")], [])[0][0]["so_aviso"] is False
    f, _ = B.montar([venda(1, 1), venda(2, 1)], [pag("rcpm", casa="1")], [])
    assert f[0]["so_aviso"] is True


def test_le_a_auditoria_e_o_indice():
    aud = {"cols": {"id": [5, 6], "dp": ["2026-12-16", ""], "c": [0, 0], "d": ["ART", "ART"], "cc": [0, 0]}, "dict": {"cat": ["ART / TAXAS"], "cc": ["RB 24 QD 06 LT 26"]}}
    assert B.pagamentos(aud) == [("RB 24 QD 6 LT 26", "", "art", "p5", "2026-12-16", "ART / TAXAS", "ART")]
    a = B.arquivos({"o": {"nome": "RB 24 QD 06 LT 26", "arquivos": [{"f": "u", "nome": "RCPM CS1.pdf", "pasta": "D", "data": "2026-01-02", "visto": ""}]}})
    assert a == [("RB 24 QD 6 LT 26", "1", "rcpm", "au", "2026-01-02", "D", "RCPM CS1.pdf")]


class PortalFalso:
    def __init__(self, respostas):
        self.r, self.pedidos = list(respostas), []

    def _pedir(self, metodo, rota, corpo):
        self.pedidos.append(dict(corpo, pular=list(corpo["pular"])))
        return self.r.pop(0) if self.r else {"aplicadas": 3, "restam": 9, "falhas": []}


def test_aplicar_ate_acabar_e_pula_a_que_falhou():
    p = PortalFalso([{"aplicadas": 2, "restam": 3, "falhas": [8]}, {"aplicadas": 2, "sem_data": 1, "restam": 0, "falhas": []}])
    assert B.aplicar(p) == (4, 1, 1, 0) and [x["pular"] for x in p.pedidos] == [[], [8]]
    assert B.aplicar(PortalFalso([{"desligada": True, "aplicadas": 0, "restam": 0}])) == (0, 0, 0, 0)
    assert B.aplicar(PortalFalso([{"aplicadas": 0, "restam": 5, "falhas": []}])) == (0, 0, 0, 5)      # não anda: para
    feitas, _, _, restam = B.aplicar(PortalFalso([]))
    assert B.MAX_AUTO <= feitas < B.MAX_AUTO + 3 and restam == 9


def test_leitura_pela_metade_nao_mexe(monkeypatch, capsys):
    import types
    ped = []
    monkeypatch.setitem(sys.modules, "notion_portal", types.SimpleNamespace(Portal=lambda: types.SimpleNamespace(_pedir=lambda *a: ped.append(a))))
    monkeypatch.setattr(B.A, "SUPABASE_URL", "x"), monkeypatch.setattr(B.A, "SUPABASE_KEY", "x")
    monkeypatch.setattr(B.A, "sb_baixar_json", lambda: {"cols": {"id": [1]}}), monkeypatch.setattr(B.I, "ler_anterior", lambda: {})
    assert B.main() == 1 and ped == [] and "nada mudou" in capsys.readouterr().out
