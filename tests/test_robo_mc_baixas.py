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
    assert "número oficial" in f[0]["aviso"] and f[1]["aviso"] == B.AVISO_CND % "CNO, CND, memorial de cálculo"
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


@pytest.mark.parametrize("nome,item", [
    ("CONTRATO COMPRA VENDA RB 24 QD 06 LT 26 CS 03.pdf", "contrato_cv"), ("CONTRATO DE COMPRA E VENDA RB 24 QD 06 LT 26 CS 01", "contrato_cv"), ("MINUTA CONTRATO DE COMPRA E VENDA CS 1.pdf", ""),
    ("CONTRATO RB 24 QD 06 LT 26 CS 03", "contrato_banco"), ("CONTRATO CAIXA CS2.pdf", "contrato_banco"), ("CONTRATO RB 24 QD 06 LT 26", ""),
    ("CONTRATO INVESTIDOR - FULANO DE TAL - RB 24 QD 06 LT 26", "contrato_investidor"), ("CONTRATO EMPREITA - FULANO DE TAL - RB 24 QD 06 LT 26", "contrato_mestre"),
    ("CONTRATO FULANO DE TAL - RB 24 QD 06 LT 26", "contrato_mestre"), ("CONTRATO FULANO DE TAL CS 1", ""), ("ADITIVO CONTRATO EMPREITA - FULANO", ""), ("SCPO - RB 24 QD 06 LT 26", "")])
def test_contrato(nome, item):
    assert B.item_do_contrato(nome, "RB 24 QD 6 LT 26") == item


@pytest.mark.parametrize("nome,item", [
    ("ARQ - RB 24 QD 06 LT 26", "projeto"), ("PROJETO APROVADO - RB 24", "projeto"), ("PROJETO ARQUITETURA - RB 24", "projeto"), ("ARQ EXECUTIVO - MODELO 2", ""),
    ("QUANTITATIVO ARQ - RB 24", ""), ("ESTRUTURAL - RB 24", ""), ("SCPO - RB 24 QD 06 LT 26", "scpo"), ("PROTOCOLO SCPO", "")])
def test_projeto_e_scpo(nome, item):
    assert B.item_do_arquivo(nome) == item


def ind(*arqs, lote="RB 24 QD 06 LT 26"):
    return B.arquivos({"o": {"nome": lote, "arquivos": [{"f": "f%d" % i, "nome": n, "pasta": "D", "data": d, "visto": ""} for i, (n, d) in enumerate(arqs)]}})


def test_escritura_vale_para_duas_colunas_e_obra_errada_fica_fora():
    assert sorted(x[2] for x in ind(("ESCRITURA - RB 24 QD 06 LT 26", "2026-01-02"))) == ["escritura", "escritura_assinada"]
    assert ind(("ESCRITURA - RB 24 QD 06 LT 27", "2026-01-02")) == [] and ind(("CONTRATO RB 24 QD 06 LT25 CS 1", "2026-01-02")) == []
    assert len(ind(("CONTRATO EMPREITA - FULANO - RB 24 QD 06 LT 25 26 27", "2026-01-02"))) == 1


def test_contrato_da_venda_de_agora():
    v = dict(venda(1, 1, ("contrato_cv", "contrato_banco")), venda="2026-03-10")
    cv, bc = ("CONTRATO COMPRA VENDA CS 01", "2026-03-12"), ("CONTRATO RB 24 QD 06 LT 26 CS 01", "2026-04-20")
    f, _ = B.montar([v], [], ind(cv, bc))
    assert {x["item"]: (x["so_aviso"], x["aviso"]) for x in f} == {"contrato_cv": (False, ""), "contrato_banco": (False, B.AVISO_BANCO)}
    f, _ = B.montar([v], [], ind(("CONTRATO COMPRA VENDA CS 01", "2025-11-02")))      # comprador anterior
    assert f[0]["so_aviso"] is True
    for nome, dia, so in (("DISTRATO RB 24 CS 01", "2026-05-01", True), ("DISTRATO RB 24", "", True), ("DISTRATO RB 24 CS 01", "2026-01-05", False), ("DISTRATO RB 24 CS 02", "2026-05-01", False)):
        f, _ = B.montar([v], [], ind(cv, (nome, dia)))
        assert [x["so_aviso"] for x in f] == [so], nome
    f, n = B.montar([dict(v, venda=None)], [], ind(cv))
    assert f == [] and n["contrato_sem_venda"] == 1


def test_contrato_do_mestre_confere_o_nome():
    d = dict(DOC, abertos=["contrato_mestre"], mestre="MATEUS")
    um = lambda nome: [(x["so_aviso"], x["aviso"]) for x in B.montar([d], [], ind((nome, "2026-01-02")))[0]]
    assert um("CONTRATO MATHEUS FULANO - RB 24 QD 06 LT 26") == [(False, "")] and um("CONTRATO EMPREITA - OUTRO - RB 24") == [(False, "")]
    assert um("CONTRATO FULANO DE TAL - RB 24 QD 06 LT 26") == [(False, B.AVISO_MESTRE)]



def test_29_12_o_que_a_primeira_rodada_mostrou():
    assert B.item_do_contrato("CONTRATO SOCIAL SCP - RB 24 QD 06 LT 26.pdf", "RB 24 QD 6 LT 26") == ""
    assert B.casa_no_texto("TERMO DE ENTREGA RUA X QD 01 LT 35 C1.pdf") == "1" and B.casa_no_texto("RB 24 QD 06 LT 26.pdf") == ""
    assert B.outra_rua("RCPM CS2 - RB 21 QD 06 LT 26.pdf", "RB 24 QD 6 LT 26") and not B.outra_rua("RCPM - RB 24 QD 06 LT 26.pdf", "RB 24 QD 6 LT 26")
    assert not B.outra_rua("RCPM CS2.pdf", "RB 24 QD 6 LT 26") and not B.outra_rua("RCPM - RB 24 QD 1.pdf", "RUA X QD 1 LT 2")
    lote = "RB 24 QD 6 LT 26"
    linhas = [{"b": "documentos", "id": "d" * 32, "nome": "RB 24 QD 06 LT 26", "abertos": ["certidoes"]}] + [
        {"b": "vendas", "id": str(i) * 32, "nome": "RB 24 QD 06 LT 26", "casa": i, "abertos": ["rcpm"]} for i in (1, 2)]
    arq = lambda casa, item, ref, nome: (lote, casa, item, ref, "2026-12-01", "DOCUMENTOS", nome)
    uma = [arq("1", "certidoes", "a1", "CERTIDÃO CS1 - RB 24 QD 06 LT 26.pdf")]
    duas = uma + [arq("2", "certidoes", "a2", "CERTIDÃO CS2 - RB 24 QD 06 LT 26.pdf")]
    assert "casa 1" in B.montar(linhas, [], uma)[0][0]["aviso"]
    assert not any(f["aviso"] for f in B.montar(linhas, [], duas)[0])
    f = B.montar(linhas, [], [arq("2", "rcpm", "a3", "RCPM CS2 - RB 21 QD 06 LT 26.pdf")])[0]
    assert len(f) == 1 and "outra rua" in f[0]["aviso"]


def _arq(lote, item, ref, nome, casa=""):
    return (lote, casa, item, ref, "2026-12-01", "DOCUMENTOS", nome)


def _doc(*abertos, **mais):
    return dict({"b": "documentos", "id": "d" * 32, "nome": "RB 24 QD 06 LT 26", "abertos": list(abertos)}, **mais)


LOTE = "RB 24 QD 6 LT 26"


@pytest.mark.parametrize("nome,item", [
    ("ART - RB 24 QD 06 LT 26.pdf", "art"), ("ART DE ACRESCIMO - RB 24.pdf", "art_acrescimo"), ("ART DE ACRECSIMO - RB 24.pdf", "art_acrescimo"),
    ("DECLARACAO ART CS1 - RB 24.pdf", ""), ("ART DE DESMEMBRAMENTO - RB 24.pdf", ""), ("BOLETO ART.pdf", ""),
    ("CNO - RB 24.pdf", "cnd"), ("MEMORIAL DE CALC. RECEITA - RB 24.pdf", "cnd"), ("MEMORIAL CS1 - RB 24.pdf", ""), ("CND MUNICIPAL.pdf", "")])
def test_nomes_da_art_e_do_cnd(nome, item):
    assert B.item_do_arquivo(nome) == item


def test_art_so_com_pagamento_e_arquivo():
    p = [(LOTE, "", "art", "p1", "2026-12-16", "ART / Taxas CREA de Obra", "ART")]
    a = [_arq(LOTE, "art", "a1", "ART - RB 24 QD 06 LT 26.pdf")]
    assert [f["aviso"] for f in B.montar([_doc("art")], p, [])[0]] == [B.AVISO_ART_SEM_ARQUIVO]
    assert [f["aviso"] for f in B.montar([_doc("art")], p, [], set())[0]] == [B.AVISO_NAO_LI]
    assert [f["aviso"] for f in B.montar([_doc("art")], [], a)[0]] == [B.AVISO_ART_SEM_PAGAMENTO]
    assert [f["aviso"] for f in B.montar([_doc("art")], p, a)[0]] == ["", ""]


def test_cnd_so_com_os_tres_arquivos():
    um = [_arq(LOTE, "cnd", "a1", "CND - RB 24 QD 06 LT 26.pdf")]
    tres = um + [_arq(LOTE, "cnd", "a2", "CNO - RB 24 QD 06 LT 26.pdf"), _arq(LOTE, "cnd", "a3", "MEMORIAL DE CALC. RECEITA - RB 24 QD 06 LT 26.pdf")]
    assert B.montar([_doc("cnd")], [], um)[0][0]["aviso"] == B.AVISO_CND % "CNO, memorial de cálculo"
    assert not any(f["aviso"] for f in B.montar([_doc("cnd")], [], tres)[0])


def test_pagamento_de_um_lote_so():
    dois = "RPB 24 QD 26A LT 1 2"
    assert B.so_um_lote(dois, ["USO DO SOLO - LT 02"]) == B.AVISO_LOTE % ("2", "1")
    assert B.so_um_lote(dois, ["USO DO SOLO - LT 02", "USO DO SOLO - LT 01"]) == "" and B.so_um_lote(dois, ["USO DO SOLO"]) == ""
    assert B.so_um_lote("RUA X QD 18 LT 8 11 B1", ["ITBI LT 08-11"]) == "" and B.so_um_lote(LOTE, ["ITBI LT 26"]) == ""


def test_rever_so_o_que_o_robo_marcou_e_esta_em_duvida():
    p = [(LOTE, "", "art", "p1", "2026-12-16", "ART / Taxas CREA de Obra", "ART")]
    a = [_arq(LOTE, "art", "a1", "ART - RB 24 QD 06 LT 26.pdf")]
    feita = [_doc(feitas=["art"])]
    ver = lambda arqs, lidas=None: B.a_rever(feita, B.montar(feita, p, arqs, lidas)[0])
    assert ver([]) == [{"pagina": "d" * 32, "item": "art", "aviso": B.AVISO_ART_SEM_ARQUIVO}]
    assert ver(a) == [] and ver([], set()) == [] and B.a_rever(feita, []) == []
    assert B.a_rever([_doc("art")], B.montar([_doc("art")], p, [])[0]) == []      # em aberto: não há o que voltar
