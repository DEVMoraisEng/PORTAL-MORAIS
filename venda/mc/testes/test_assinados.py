# -*- coding: utf-8 -*-
"""venda/mc/assinados.py com ERP e portal falsos; nada sai da máquina."""
from venda.mc import anexos as A
from venda.mc import assinados as AS

PDF = b"%PDF-1.4 distrato"


class Erp:
    def __init__(self, arquivos=()):
        self.subidos = []
        self.pasta = {"id": "p1", "name": "Documentos da Obra", "files": list(arquivos)}

    def obras(self):
        return [{"id": "o1", "name": "ATALANTA QD 01 LT 24"}]

    def pastas(self, obra, origem):
        return [self.pasta]

    def cabe_na_pasta(self, pasta, tamanho):
        return True

    def tem_arquivo(self, pasta, nome):
        return False

    def subir_arquivo(self, pasta, nome, conteudo, mime):
        self.subidos.append(nome)


class Notion:
    def baixar(self, url):
        return PDF


DOC = {"tipo": "DISTRATO", "url": "https://x/d.pdf", "tipoVenda": "RUA", "endereco": "ATALANTA QD 01 LT 24",
       "casa": "2", "criadoEm": "2026-12-15T10:00:00Z"}


def rodar(erp, aplicar=True):
    res = {"codigos": [], "falhou": False}
    AS.enviar([DOC], {}, False, Notion(), erp, aplicar, False, res)
    return res


def test_sobe_com_nome_da_obra_e_casa():
    erp = Erp()
    assert rodar(erp)["codigos"] == ["ASSINADO_ENVIADO"]
    assert erp.subidos == ["DISTRATO ATALANTA QD 01 LT 24 CS 02 (15-12-2026).pdf"]


def test_mesmo_tamanho_com_outro_nome_nao_sobe_de_novo():
    erp = Erp([{"name": "anexado à mão", "sizeInBytes": len(PDF)}])
    assert rodar(erp)["codigos"] == ["ASSINADO_JA_ENVIADO"] and erp.subidos == []


def test_previa_nao_grava():
    erp = Erp()
    assert rodar(erp, aplicar=False)["codigos"] == ["ASSINADO_PREVIA"] and erp.subidos == []


def test_pagina_sem_documento_assinado():
    assert A.processar_assinados("a" * 32, Notion(), Erp(), True, listar=lambda p: [])["codigos"] == ["NADA_A_FAZER"]
