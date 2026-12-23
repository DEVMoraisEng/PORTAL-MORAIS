# -*- coding: utf-8 -*-
"""Termos de reserva, aditivos e distratos assinados no Orçamento da obra (23/12/2026)."""
from venda.mc import assinados as A


class Erp:
    def __init__(self, pastas, obras=None):
        self._pastas, self.subidos = pastas, []
        self._obras = obras or [{"id": "o1", "name": "APOLO QD 01 LT 36"}]

    def obras(self):
        return self._obras

    def pastas(self, oid, origem):
        return self._pastas

    def cabe_na_pasta(self, pid, n):
        return True

    def subir_arquivo(self, pid, nome, conteudo, mime):
        self.subidos.append((pid, nome, len(conteudo), mime))
        self._pastas[[p["id"] for p in self._pastas].index(pid)].setdefault("files", []).append(
            {"name": nome, "sizeInBytes": len(conteudo)})


def item(**k):
    base = {"tipo": "DISTRATO", "id": "2101a738-0000", "endereco": "APOLO QD 01 LT 36", "casa": "1",
            "clientes": "FULANO DE TAL", "data": "2026-11-16", "condominio": False, "baixar": lambda: b"%PDF-1234"}
    base.update(k)
    return base


NOME = "DISTRATO ASSINADO APOLO QD 01 LT 36 CASA 01 - FULANO DE TAL (2026-11-16 2101a738).pdf"


def test_nomes():
    assert A.nome_do_arquivo(item()) == NOME
    assert A.nome_do_arquivo(item(tipo="TERMO", casa="4", endereco="Condomínio Reserva dos Ipês", clientes="Wesley  A")) == \
        "TERMO DE RESERVA CONDOMÍNIO RESERVA DOS IPÊS CASA 04 - WESLEY A.pdf"
    assert A.nome_do_arquivo(item(tipo="ADITIVO", clientes="x")) == \
        "ADITIVO ASSINADO APOLO QD 01 LT 36 CASA 01 (2026-11-16 2101a738).pdf"


def test_simulacao_nao_sobe():
    erp = Erp([{"id": "p", "name": "Contratos Venda", "files": []}])
    assert A.enviar(item(), erp, erp.obras(), aplicar=False) == "IRIA"
    assert erp.subidos == []


def test_grava_e_na_segunda_vez_ja_estava():
    erp = Erp([{"id": "p", "name": "Contratos Venda", "files": []}])
    assert A.enviar(item(), erp, erp.obras(), aplicar=True) == "ENVIADO"
    assert erp.subidos == [("p", NOME, 9, "application/pdf")]
    assert A.enviar(item(), erp, erp.obras(), aplicar=True) == "JA_ESTAVA"
    assert len(erp.subidos) == 1


def test_mesmo_arquivo_anexado_a_mao_com_outro_nome_nao_duplica():
    erp = Erp([{"id": "a", "name": "Documentos", "files": [{"name": "distrato assinado.pdf", "sizeInBytes": 9}]},
               {"id": "p", "name": "Contratos Venda", "files": []}])
    assert A.enviar(item(), erp, erp.obras(), aplicar=True) == "JA_ESTAVA"
    assert erp.subidos == []


def test_temporario_nao_conta_como_anexado():
    erp = Erp([{"id": "p", "name": "Contratos Venda", "files": [{"name": NOME, "sizeInBytes": 9, "temporary": True}]}])
    assert A.enviar(item(), erp, erp.obras(), aplicar=True) == "ENVIADO"


def test_casa_de_rua_sem_contratos_venda_usa_a_pasta_do_contrato():
    erp = Erp([{"id": "x", "name": "Fotos", "files": []},
               {"id": "d", "name": "Documentos", "files": [{"name": "CONTRATO DE COMPRA E VENDA APOLO CS 01", "sizeInBytes": 5}]}])
    assert A.enviar(item(), erp, erp.obras(), aplicar=True) == "ENVIADO"
    assert erp.subidos[0][0] == "d"


def test_sem_pasta_e_sem_obra_nao_gravam():
    erp = Erp([{"id": "x", "name": "Fotos", "files": []}])
    assert A.enviar(item(), erp, erp.obras(), aplicar=True) == "SEM_PASTA"
    assert A.enviar(item(endereco="OUTRA"), erp, erp.obras(), aplicar=True) == "SEM_OBRA"
    assert erp.subidos == []


def test_rodar_uma_falha_nao_para_as_outras():
    erp = Erp([{"id": "p", "name": "Contratos Venda", "files": []}])

    def quebra():
        raise RuntimeError("fora do ar")

    r = A.rodar([item(baixar=quebra, id="aaaaaaaa"), item()], erp, aplicar=True)
    assert [x[1] for x in r] == ["FALHOU", "ENVIADO"]
    assert A.codigo_de_saida(r) == 1
    assert "1 anexado" in A.resumo(r, True) and "1 com falha" in A.resumo(r, True)
