# -*- coding: utf-8 -*-
"""Termos de reserva, aditivos e distratos ASSINADOS no Orçamento da obra (dono, 23/12/2026: "pode e deve").

Varredura (servidor/robo_assinados.py chama), idempotente: o que já está na obra (mesmo nome, ou arquivo do mesmo
tamanho, em qualquer pasta) não sobe de novo. Termo: coluna PRÉ-RESERVA - TERMO ASSINADO das bases de vendas.
Aditivo e distrato: GET /api/servico/base/assinados do portal (PORTAL-API 0291).
Pasta: "Contratos Venda"; na casa de rua sem ela, a pasta onde está o contrato. O robô não cria pasta.
A saída não leva nome de cliente nem CPF."""
from __future__ import annotations

import os

from . import condominio as C
from . import regras as R

COL_TERMO = "PRÉ-RESERVA - TERMO ASSINADO"
PASTA_PADRAO = "Contratos Venda"
ROTULOS = {"TERMO": "Termo de reserva", "ADITIVO": "Aditivo", "DISTRATO": "Distrato"}


def nome_do_arquivo(it: dict) -> str:
    casa = R._casa(it.get("casa"))
    onde = " ".join(str(it.get("endereco") or "").upper().split())
    onde += " CASA %02d" % casa if casa is not None else ""
    onde = onde.replace("/", "-")
    quem = " ".join(str(it.get("clientes") or "").upper().split()).replace("/", "-")[:120]
    if it["tipo"] == "TERMO":
        return "TERMO DE RESERVA %s - %s.pdf" % (onde, quem)
    marca = "(%s %s)" % (str(it.get("data") or "")[:10], str(it.get("id") or "")[:8])
    if it["tipo"] == "ADITIVO":
        return "ADITIVO ASSINADO %s %s.pdf" % (onde, marca)
    return "DISTRATO ASSINADO %s - %s %s.pdf" % (onde, quem, marca)


def _obras(obras: list, it: dict) -> list:
    if it.get("condominio"):
        return C.escolher_obra(obras, it.get("endereco") or "", R._casa(it.get("casa")))
    return [o for o in obras if R.chave(o.get("name")) == R.chave(it.get("endereco"))]


def _pasta_destino(pastas: list) -> dict | None:
    nome = R.chave(os.environ.get("MC_PASTA_CONTRATOS_VENDA", "").strip() or PASTA_PADRAO)
    achadas = [p for p in pastas if R.chave(p.get("name")) == nome]
    if not achadas:
        achadas = [p for p in pastas if any("COMPRA E VENDA" in R.chave(f.get("name")) for f in p.get("files") or [])]
    return achadas[0] if len(achadas) == 1 else None


def _valido(f: dict) -> bool:
    return f.get("temporary") is not True and not ("sizeInBytes" in f and not f.get("sizeInBytes"))


def enviar(it: dict, erp, obras: list, aplicar: bool) -> str:
    achadas = _obras(obras, it)
    if len(achadas) != 1:
        return "SEM_OBRA"
    pastas = erp.pastas(achadas[0]["id"], "PLANNING")
    nome = nome_do_arquivo(it)
    existentes = [f for p in pastas for f in p.get("files") or [] if _valido(f)]
    alvo = {R.chave(nome), R.chave(nome.rpartition(".")[0])}
    if any(R.chave(f.get("name")) in alvo for f in existentes):
        return "JA_ESTAVA"
    conteudo = it["baixar"]()
    if not conteudo or conteudo[:4] != b"%PDF":
        return "NAO_E_PDF"
    if any(f.get("sizeInBytes") == len(conteudo) for f in existentes):   # anexado à mão com outro nome
        return "JA_ESTAVA"
    pasta = _pasta_destino(pastas)
    if not pasta:
        return "SEM_PASTA"
    if not aplicar:
        return "IRIA"
    if not erp.cabe_na_pasta(pasta["id"], len(conteudo)):
        return "SEM_ESPACO"
    erp.subir_arquivo(pasta["id"], nome, conteudo, "application/pdf")
    return "ENVIADO"


def rodar(itens: list, erp, aplicar: bool) -> list:
    """[(item, código, erro)] — uma falha nunca para as outras."""
    obras, out = erp.obras(), []
    for it in itens:
        try:
            out.append((it, enviar(it, erp, obras, aplicar), ""))
        except Exception as e:   # noqa: BLE001
            out.append((it, "FALHOU", "%s: %s" % (type(e).__name__, str(e)[:120])))
    return out


def codigo_de_saida(r: list) -> int:
    return 1 if any(c not in ("ENVIADO", "JA_ESTAVA", "IRIA") for _, c, _ in r) else 0


def resumo(r: list, aplicar: bool) -> str:
    n = lambda *cs: sum(1 for _, c, _ in r if c in cs)   # noqa: E731
    return "%d anexado(s), %d já estava(m), %d a anexar (simulação), %d com falha%s" % (
        n("ENVIADO"), n("JA_ESTAVA"), n("IRIA"), len(r) - n("ENVIADO", "JA_ESTAVA", "IRIA"),
        "" if aplicar else " — SIMULAÇÃO, nada foi gravado")


def linha(it: dict, codigo: str, erro: str) -> str:
    return "%s %s casa %s: %s%s" % (ROTULOS.get(it["tipo"], it["tipo"]), it.get("endereco") or "?",
                                    it.get("casa") or "?", codigo, " (%s)" % erro if erro else "")


# ----------------------------------------------------------------- de onde vêm

def termos(notion, bases: list) -> list:
    """bases: [(id, é_condomínio)]."""
    out = []
    for base, cond in bases:
        for pg in notion.linhas(base):
            props = pg.get("properties") or {}
            arqs = R._arquivos({R.chave(k): v for k, v in props.items()}.get(R.chave(COL_TERMO)))
            if not arqs:
                continue
            d = C.dados_da_linha(props, pg["id"]) if cond else R.dados_da_pagina(props)
            out.append({"tipo": "TERMO", "id": pg["id"], "endereco": d.get("endereco") or "", "casa": d.get("casa"),
                        "clientes": (d.get("comprador") or {}).get("nome") or "", "data": "", "condominio": cond,
                        "baixar": lambda u=arqs[-1]["url"]: notion.baixar(u)})
    return out


def do_portal(documentos: list, notion, db_cond: str, baixar) -> list:
    """documentos: a resposta do portal. O aditivo não traz o endereço: vem da linha da venda."""
    out = []
    for doc in documentos:
        pg = notion.pagina(doc["pagina"]) or {}
        cond = C.e_linha_do_condominio(pg, db_cond)
        end, casa = doc.get("endereco"), doc.get("casa")
        if not end or not casa:
            props = pg.get("properties") or {}
            d = C.dados_da_linha(props, doc["pagina"]) if cond else R.dados_da_pagina(props)
            end, casa = end or d.get("endereco"), casa or d.get("casa")
        out.append({"tipo": doc["tipo"], "id": doc["id"], "endereco": end or "", "casa": casa,
                    "clientes": doc.get("clientes") or "", "data": doc.get("data") or "", "condominio": cond,
                    "baixar": lambda u=doc["url"]: baixar(u)})
    return out
