# -*- coding: utf-8 -*-
"""Completa, com o contrato assinado, a venda que nasceu só com o sinal pago por Pix (pix_venda.py).

As parcelas que já existem (o sinal, com a baixa) ficam como estão; entram as demais do fluxo, de modo que a venda
passa a valer exatamente o fluxo (zero centavo de diferença). Antes de gravar, a venda inteira é guardada."""
from __future__ import annotations

import copy
import datetime as _dt
import hashlib
import json

from . import regras as R
from .erp import ErpErro
from .pix_venda import COMENTARIO, COMPLETAR
from .recebimentos import guardar_venda, recebido, tipo_da_parcela


def pedido(dados: dict) -> bool:
    return COMPLETAR in str(dados.get("situacao_atual") or "").split("\n")[0]


def _c(v) -> int:
    return int(round(float(v or 0) * 100))


def plano(venda: dict, novas: list, cliente_ids: list) -> dict:
    """{corpo, entram, antigas} ou {erro, codigo}. Puro. `novas` = as parcelas do fluxo inteiro."""
    def erro(codigo, texto):
        return {"codigo": codigo, "erro": texto}
    inst = ((venda or {}).get("tradeReceivable") or {}).get("installments") or []
    if not inst or any(tipo_da_parcela(p) != R.TIPO_SINAL or p.get("comment") != COMENTARIO for p in inst):
        return erro("VENDA_MEXIDA", "a venda no Mais Controle não está mais só com o sinal do Pix; complete à mão")
    cliente = str(((venda.get("customer") or {}).get("id")) or "")
    if cliente and cliente_ids and cliente not in cliente_ids:
        return erro("COMPRADOR_MUDOU", "o comprador do contrato não é o da venda criada pelo Pix")
    resta = sum(_c(p.get("plannedValue")) for p in inst)
    if resta > sum(_c(p["valor"]) for p in novas if p["tipo"] == R.TIPO_SINAL):
        return erro("PIX_MAIOR_QUE_O_SINAL", "o valor pago por Pix é maior que o sinal do fluxo")
    entram = []
    for p in novas:
        v = _c(p["valor"])
        if p["tipo"] == R.TIPO_SINAL and resta:
            tira = min(v, resta)
            v, resta = v - tira, resta - tira
        if v:
            entram.append(dict(p, valor=v / 100))
    corpo = copy.deepcopy(venda)
    tr = corpo["tradeReceivable"]
    for p in entram:
        tab = p.get("tabela")
        tr["installments"].append({"plannedValue": p["valor"], "plannedDate": p["data"], "comment": p["rotulo"],
                                   "readjustmentDetail": {"type": {"id": p["tipo"]},
                                                          "table": {"id": p["tabela_id"], "name": tab} if tab else None,
                                                          "rawValue": p["valor"], "reference": R.REFERENCIA_REAJUSTE if tab else 0}})
    soma = sum(_c(p.get("plannedValue")) for p in tr["installments"])
    if soma != sum(_c(p["valor"]) for p in novas):
        return erro("NAO_FECHA", "o sinal pago mais as parcelas novas não fecham no centavo")
    tr["numberOfInstallments"] = len(tr["installments"])
    tr["grossValue"] = soma / 100
    tr["value"] = round(soma / 100 - float(tr.get("taxWithhold") or 0), 2)
    return {"corpo": corpo, "entram": entram, "antigas": [(p.get("id"), _c(p.get("plannedValue")), _c(recebido(p))) for p in inst]}


def assinatura(venda_id: str, entram: list, cpf: str) -> str:
    txt = json.dumps([venda_id, [(p["tipo"], p["valor"], p["data"]) for p in entram], R.so_digitos(cpf)])
    return hashlib.sha256(txt.encode("utf-8")).hexdigest()[:8]


def gravar(erp, venda_id: str, venda: dict, pl: dict) -> None:
    """Guarda a venda, grava e confere. ErpErro se não ficou como o plano."""
    guardar_venda(venda, _dt.datetime.now().isoformat())
    erp.alterar_venda(venda_id, pl["corpo"])
    depois = erp.ler_venda(venda_id)
    inst = (depois.get("tradeReceivable") or {}).get("installments") or []
    por_id = {p.get("id"): p for p in inst}
    for pid, valor, pago in pl["antigas"]:
        p = por_id.get(pid)
        if not p or _c(p.get("plannedValue")) != valor or _c(recebido(p)) != pago:
            raise ErpErro("o sinal mudou depois da gravação — confira no Mais Controle")
    if len(inst) != len(pl["corpo"]["tradeReceivable"]["installments"]) or \
            sum(_c(p.get("plannedValue")) for p in inst) != _c(pl["corpo"]["tradeReceivable"]["grossValue"]):
        raise ErpErro("a venda não ficou como o plano — confira no Mais Controle")
