# -*- coding: utf-8 -*-
"""Contrato da Caixa (financiamento) da casa de rua no Mais Controle (22/12/2026, pedido do Morais). Faz parte do pedido
"mc-anexos" (venda/mc/anexos.py): o PDF da coluna CONTRATO DE FINANCIAMENTO, subido e conferido na aba Andamento do
portal, vai para Obras > Orçamento > Arquivos da obra da casa, do jeito dos contratos da Caixa que já estão lá:
nome "CONTRATO <centro de custo> CS 0N.pdf" (centro de custo = nome da obra), na pasta que já guarda contratos da Caixa
ou na pasta de documentos da obra. A pasta NÃO é criada. Se a casa já tem o contrato lá, nada sobe."""
from __future__ import annotations

import re

from . import regras as R
from .erp import ErpErro

COL = "CONTRATO DE FINANCIAMENTO"
ROTULO = "Contrato da Caixa"
# nomes de pasta vistos nas obras (levantamento de 22/12), na ordem de preferência
PASTAS = ("DOCUMENTOS OBRA", "DOCUMENTOS DA OBRA", "DOCUMENTOS", "CONTRATOS DE VENDAS E FINANCIAMENTO", "CONTRATOS VENDA")
_OUTROS_CONTRATOS = re.compile(r"EMPREIT|MESTRE|INVESTIDOR|PRESTA|COMPRA E VENDA|DO BANCO")
_FIM_CS = re.compile(r"^CONTRATO\b.*\b(?:CS|C|CASA) ?0*(\d+)(?: \(\d+\))?$")


def casa_do_contrato(arquivo: dict) -> int | None:
    """Número da casa se o arquivo da pasta é um contrato da Caixa ("CONTRATO <CC> CS 0N"); senão None."""
    if arquivo.get("temporary") is True or ("sizeInBytes" in arquivo and not (arquivo.get("sizeInBytes") or 0) > 0):
        return None
    nome = R.chave(re.sub(r"\.pdf$", "", str(arquivo.get("name") or "").strip(), flags=re.I))
    if _OUTROS_CONTRATOS.search(nome):
        return None
    m = _FIM_CS.match(nome)
    return int(m.group(1)) if m else None


def escolher_pasta(pastas: list, casa: int) -> tuple:
    """(pasta, ja_tem): a pasta que já tem o contrato desta casa (ja_tem=True); senão onde subir: a que tem mais
    contratos da Caixa, ou a de documentos; (None, False) = a obra não tem nenhuma delas."""
    contratos = [[casa_do_contrato(f) for f in p.get("files") or []] for p in pastas]
    for p, casas in zip(pastas, contratos):
        if casa in casas:
            return p, True
    quantos = [sum(1 for c in casas if c is not None) for casas in contratos]
    if any(quantos):
        return pastas[quantos.index(max(quantos))], False
    for nome in PASTAS:
        for p in pastas:
            if R.chave(p.get("name")) == nome:
                return p, False
    return None, False


def enviar(props: dict, d: dict, notion, erp, obras, aplicar: bool, bloqueado: bool, res: dict) -> str | None:
    """Texto da linha "Contrato da Caixa:" ou None (coluna vazia). `obras()` = as obras da venda (anexos._obras_da_venda)."""
    arqs = R._arquivos({R.chave(k): v for k, v in (props or {}).items()}.get(R.chave(COL)))
    if not arqs:
        return None
    try:
        casa = int(d.get("casa") or 0)
        if not casa:
            raise ErpErro("a venda está sem o número da casa")
        achadas = obras()
        if len(achadas) != 1:
            raise ErpErro("obra %s no Mais Controle" % ("não encontrada" if not achadas else "repetida"))
        pasta, ja_tem = escolher_pasta(erp.pastas(achadas[0]["id"], "PLANNING"), casa)
        if ja_tem:
            res["codigos"].append("CAIXA_JA_ENVIADO")
            return "já está no Orçamento > Arquivos > %s" % pasta.get("name")
        if not pasta or not pasta.get("id"):
            raise ErpErro("o Orçamento da obra não tem pasta de documentos em Arquivos")
        if not aplicar:
            res["codigos"].append("CAIXA_BLOQUEADO" if bloqueado else "CAIXA_PREVIA")
            return ("não enviado — gravar no Mais Controle está desligado neste ambiente" if bloqueado
                    else "não enviado (prévia: iria para Orçamento > Arquivos > %s)" % pasta.get("name"))
        nome = "CONTRATO %s CS %02d.pdf" % (" ".join(str(achadas[0].get("name") or "").upper().split()), casa)
        conteudo = notion.baixar(arqs[-1]["url"])
        if not conteudo.startswith(b"%PDF"):
            raise ErpErro("o arquivo não é um PDF")
        if not erp.cabe_na_pasta(pasta["id"], len(conteudo)):
            raise ErpErro("o armazenamento de arquivos do Mais Controle está cheio")
        erp.subir_arquivo(pasta["id"], nome, conteudo, "application/pdf")
        res["codigos"].append("CAIXA_ENVIADO")
        return "enviado para Orçamento > Arquivos > %s" % pasta.get("name")
    except Exception as e:   # noqa: BLE001 — complemento: o motivo vai na situação, as outras partes seguem
        res["codigos"].append("CAIXA_FALHOU")
        res["falhou"] = True
        return "não enviado (%s)" % str(e)[:120]
