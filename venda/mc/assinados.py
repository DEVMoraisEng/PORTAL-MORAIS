# -*- coding: utf-8 -*-
"""Termo de reserva, aditivo e distrato ASSINADOS no Mais Controle (23/12/2026, Morais: o robô "pode e deve" anexar).

Faz parte do "mc-anexos" (venda/mc/anexos.py --assinados). O portal diz quais são os documentos assinados da página e dá
o link de cada um (GET /api/servico/base/assinados/<página>, PORTAL-API 0290); o robô põe em Obras > Orçamento > Arquivos
da obra: condomínio na pasta "Contratos Venda"; casa de rua na pasta que guarda os contratos da Caixa ou na de
documentos da obra. A pasta NÃO é criada. Arquivo com o MESMO TAMANHO em qualquer pasta do Orçamento da obra é o mesmo
documento (inclusive anexado à mão com outro nome): não sobe de novo. Nada é apagado nem trocado.
stdout = log PÚBLICO: só códigos, nunca nomes, CPF ou valores."""
from __future__ import annotations

import os

from . import condominio as C
from . import contrato_caixa as CX
from . import regras as R
from .erp import ErpErro

ROTULO = "Documentos assinados"
NOMES = {"TERMO_RESERVA": "TERMO DE RESERVA", "ADITIVO": "ADITIVO", "DISTRATO": "DISTRATO"}


def nome_do_documento(doc: dict, obra_nome: str, casa: int) -> str:
    a = str(doc.get("criadoEm") or "")[:10].split("-")
    data = "-".join(reversed(a)) if len(a) == 3 else "sem data"
    return "%s %s CS %02d (%s).pdf" % (NOMES[doc["tipo"]], " ".join(str(obra_nome or "").upper().split()), casa, data)


def _obra(erp, endereco: str, casa, condominio: bool) -> list:
    if condominio:
        return C.escolher_obra(erp.obras(), endereco, casa)
    return [o for o in erp.obras() if R.chave(o.get("name")) == R.chave(endereco)]


def _pasta(erp, obra_id: str, casa: int, condominio: bool) -> tuple:
    """(todas as pastas do Orçamento, a pasta onde subir ou None)."""
    pastas = erp.pastas(obra_id, "PLANNING")
    if condominio:
        alvo = R.chave(os.environ.get("MC_PASTA_CONTRATOS_VENDA", "").strip() or "Contratos Venda")
        achadas = [p for p in pastas if R.chave(p.get("name")) == alvo]
        return pastas, achadas[0] if len(achadas) == 1 else None
    return pastas, CX.escolher_pasta(pastas, casa)[0]


def _ja_esta(pastas: list, tamanho: int) -> bool:
    return any(f.get("temporary") is not True and f.get("sizeInBytes") == tamanho
               for p in pastas for f in p.get("files") or [])


def enviar(docs: list, d: dict, linha_cond: bool, notion, erp, aplicar: bool, bloqueado: bool, res: dict) -> list:
    """Anexa o que falta. Devolve um texto por documento."""
    textos = []
    for doc in docs:
        tipo = doc.get("tipo")
        if tipo not in NOMES:
            continue
        try:
            if not doc.get("url"):
                raise ErpErro("o portal não entregou o arquivo")
            # o distrato traz a obra e a casa dele (a linha da venda já foi limpa); os outros saem da linha da venda
            distrato = tipo == "DISTRATO"
            condominio = str(doc.get("tipoVenda") or "").upper() == "CONDOMINIO" if distrato else linha_cond
            endereco = (doc.get("endereco") if distrato else d.get("endereco")) or ""
            casa = int((doc.get("casa") if distrato else d.get("casa")) or 0)
            if not casa:
                raise ErpErro("sem o número da casa")
            obras = _obra(erp, endereco, doc.get("casa") if distrato else d.get("casa"), condominio)
            if len(obras) != 1:
                raise ErpErro("obra %s no Mais Controle" % ("não encontrada" if not obras else "repetida"))
            conteudo = notion.baixar(doc["url"])
            if not conteudo.startswith(b"%PDF"):
                raise ErpErro("o arquivo não é um PDF")
            pastas, pasta = _pasta(erp, obras[0]["id"], casa, condominio)
            if _ja_esta(pastas, len(conteudo)):
                res["codigos"].append("ASSINADO_JA_ENVIADO")
                textos.append("%s já está no Orçamento" % NOMES[tipo].lower())
                continue
            if not pasta or not pasta.get("id"):
                raise ErpErro("o Orçamento da obra não tem a pasta de documentos em Arquivos")
            if not aplicar:
                res["codigos"].append("ASSINADO_BLOQUEADO" if bloqueado else "ASSINADO_PREVIA")
                textos.append("%s não enviado (%s)" % (NOMES[tipo].lower(), "gravação desligada" if bloqueado else "prévia"))
                continue
            if not erp.cabe_na_pasta(pasta["id"], len(conteudo)):
                raise ErpErro("o armazenamento de arquivos do Mais Controle está cheio")
            nome, n = nome_do_documento(doc, obras[0].get("name"), casa), 1
            while erp.tem_arquivo(pasta, nome):
                n += 1
                nome = nome_do_documento(doc, obras[0].get("name"), casa)[:-4] + " %d.pdf" % n
            erp.subir_arquivo(pasta["id"], nome, conteudo, "application/pdf")
            res["codigos"].append("ASSINADO_ENVIADO")
            textos.append("%s enviado para Orçamento > Arquivos > %s" % (NOMES[tipo].lower(), pasta.get("name")))
        except Exception as e:   # noqa: BLE001 — um documento com problema não impede os outros
            res["codigos"].append("ASSINADO_FALHOU")
            res["falhou"] = True
            textos.append("%s não enviado (%s)" % (NOMES[tipo].lower(), str(e)[:100]))
    return textos
