# -*- coding: utf-8 -*-
"""Pix do sinal pago -> venda do condomínio no Mais Controle só com o sinal (pedido do dono, 22/12/2026).

A venda nasce com UMA parcela (o valor pago), com os dados da PROPOSTA; a baixa é do pix_baixa.py e as demais
parcelas entram quando o contrato é assinado (completar.py). Só cria quando não há dúvida: a linha da unidade sem
"MC - VENDA ID" e sem outro comprador, nenhuma venda da unidade na obra, CPF e nome sem repetição.
Gravar exige --aplicar (a fila só passa com pode_gravar e _central/VENDA_APLICAR.txt).
O stdout (RESULTADO da fila e log) leva só situação e código: nunca nome, CPF ou valor."""
from __future__ import annotations

import argparse
import json
import os
import sys

from . import condominio as C
from . import regras as R
from .erp import do_ambiente, faltam_segredos

COMPLETAR = "COMPLETAR"                       # marca em MC - SITUAÇÃO: venda só com o sinal, o contrato completa
COMENTARIO = "Sinal pago por Pix"


def _fim(situacao, codigo=None):
    return {"situacao": situacao, "codigo": codigo or situacao}


def processar(page_id: str, dados: dict, notion, erp, aplicar: bool = False) -> dict:
    pg = notion.pagina(page_id) or {}
    if not C.e_linha_do_condominio(pg, os.environ.get("DB_VENDAS_COND", "")):
        return _fim("RECUSADA", "NAO_E_CONDOMINIO")
    props = pg.get("properties") or {}
    d = C.dados_da_linha(props, page_id)
    if d.get("venda_id_atual"):
        return _fim("JA_LANCADA")
    cpf = R.so_digitos(dados.get("cpf"))
    nome = " ".join(str(dados.get("nome") or "").split())
    valor, data = dados.get("valor"), str(dados.get("data") or "")[:10]
    if not (R.cpf_valido(cpf) and nome and isinstance(valor, (int, float)) and not isinstance(valor, bool) and valor > 0
            and R._RE_ISO.match(data) and d.get("casa") and d.get("endereco")):
        return _fim("RECUSADA", "FALTAM_DADOS")
    if d["comprador"]["cpf"] and d["comprador"]["cpf"] != cpf:
        return _fim("RECUSADA", "OUTRO_COMPRADOR_NA_UNIDADE")
    d["comprador"] = {"nome": nome, "cpf": cpf, "email": dados.get("email"), "telefone": R.so_digitos(dados.get("telefone"))}
    d["data_venda"] = data

    obras = C.escolher_obra(erp.obras(), d["endereco"], d["casa"])
    if len(obras) != 1:
        return _fim("RECUSADA", "OBRA_NAO_ENCONTRADA")
    obra = obras[0]
    conta = (erp.obra(obra["id"]) or {}).get("defaultAccount") or {}
    if not conta.get("id"):
        return _fim("RECUSADA", "OBRA_SEM_CONTA")
    mesma, sem_casa = R.venda_da_casa(erp.recebimentos(obra_id=obra.get("id")), obra["name"], d["casa"])
    if mesma:
        return _fim("JA_EXISTE")
    if sem_casa:
        return _fim("RECUSADA", "VENDA_SEM_CASA_NA_OBRA")
    clientes = erp.cliente_por_cpf(cpf)
    if len(clientes) > 1:
        return _fim("RECUSADA", "CPF_EM_VARIOS_CLIENTES")
    novo = None if clientes else R.corpo_cliente(d)
    if novo and erp.homonimos(novo["name"]):
        return _fim("RECUSADA", "NOME_JA_CADASTRADO")
    d["parcelas_prontas"] = [{"tipo": R.TIPO_SINAL, "rotulo": COMENTARIO, "valor": round(float(valor), 2),
                              "data": data, "tabela": None}]
    d["corretor"] = d["imobiliaria"] = None
    d["comissao"] = None
    corpo = R.corpo_venda(d, obra, clientes[0]["id"] if clientes else "(CLIENTE NOVO)", conta,
                          responsavel_id=getattr(erp, "user_id", None))
    corpo["comment"] = "Criada pelo Pix do sinal; as demais parcelas entram com o contrato assinado."
    corpo["tradeReceivable"]["installments"][0]["comment"] = COMENTARIO
    if not aplicar:
        return _fim("PREVIA")
    if novo:
        criado = erp.criar_cliente(novo) or {}
        if not criado.get("id"):
            return _fim("ERRO", "CLIENTE_SEM_ID")
        corpo["customer"] = {"id": criado["id"]}
    venda = erp.criar_venda(corpo) or {}
    if not venda.get("id"):
        return _fim("ERRO", "VENDA_SEM_ID")
    liga = {}
    if dados.get("proposta") and not R._valor({R.chave(k): v for k, v in props.items()}.get(R.chave("ID PROPOSTA"))):
        liga = {"ID PROPOSTA": str(dados["proposta"])}   # é por ela que a baixa acha o Pix
    faltou = notion.gravar_textos(page_id, props, {**liga,
        R.COL["venda_id"]: venda["id"],
        R.COL["situacao"]: "SINAL NO MAIS CONTROLE | %s | venda %s\nAs demais parcelas entram quando o contrato "
                           "for assinado." % (COMPLETAR, venda["id"])})
    if faltou:
        return _fim("ERRO", "VENDA_CRIADA_SEM_ANOTAR")
    return _fim("CRIADA")


def main(argv=None) -> int:
    from .notion import Notion
    ap = argparse.ArgumentParser()
    ap.add_argument("--page", required=True)
    ap.add_argument("--dados", required=True, help="JSON: nome, cpf, email, telefone, valor, data")
    ap.add_argument("--aplicar", action="store_true")
    a = ap.parse_args(argv)
    try:
        if faltam_segredos(("NOTION_TOKEN",)):
            r = _fim("ERRO", "SEM_SEGREDOS")
        else:
            r = processar(a.page, json.loads(a.dados), Notion(os.environ["NOTION_TOKEN"]), do_ambiente(), aplicar=a.aplicar)
    except Exception as e:   # noqa: BLE001 — só o tipo do erro vai ao log
        r = _fim("ERRO", type(e).__name__)
    print(json.dumps(r, separators=(",", ":")))
    return 1 if r["situacao"] == "ERRO" else 0


if __name__ == "__main__":
    sys.exit(main())
