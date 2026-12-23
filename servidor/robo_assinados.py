# -*- coding: utf-8 -*-
"""Anexa no Orçamento os termos de reserva, aditivos e distratos assinados (venda/mc/assinados.py).

Só no servidor, pelo Chrome do porteiro, chamado pela tarefa agendada via _central\\rodar_e_relatar.py.
Grava SOMENTE se o dono criar _central\\ASSINADOS_APLICAR.txt; sem o arquivo é simulação."""
import os
import pathlib
import sys

import requests

RAIZ = pathlib.Path(__file__).resolve().parents[1]
sys.path[:0] = [str(RAIZ), str(RAIZ / "servidor")]

import notion_portal                                   # noqa: E402
import robo_fila                                       # noqa: E402
from venda.mc import assinados as A                    # noqa: E402
from venda.mc import erp as E                          # noqa: E402
from venda.mc.distrato_manual import DB_VENDAS_PADRAO  # noqa: E402
from venda.mc.notion import Notion                     # noqa: E402


def _baixar(url: str) -> bytes:
    r = requests.get(url, timeout=180)   # link assinado: nenhum cabeçalho de credencial junto
    if r.status_code >= 300:
        raise RuntimeError("download do portal -> HTTP %s" % r.status_code)
    return r.content


def main() -> int:
    fila = next((f for f in robo_fila.carregar() if f.nome == "producao"), None)
    if fila is None:
        print('FALHOU: sem a fila "producao" em robos-portal.json')
        return 1
    os.environ.update(fila.env())
    aplicar = (robo_fila.APLICAR.parent / "ASSINADOS_APLICAR.txt").exists()

    def fazer() -> int:
        notion, db_cond = Notion(fila.token), os.environ.get("DB_VENDAS_COND", "")
        bases = [(os.environ.get("DB_VENDAS") or DB_VENDAS_PADRAO, False)] + ([(db_cond, True)] if db_cond else [])
        itens, sem_portal = A.termos(notion, bases), ""
        try:
            itens += A.do_portal(notion_portal.assinados(), notion, db_cond, _baixar)
        except Exception as e:   # noqa: BLE001 — os termos seguem mesmo sem a lista do portal
            sem_portal = str(e)[:120]
        erp = E.ErpPeloPorteiro()
        try:
            r = A.rodar(itens, erp, aplicar)
        finally:
            erp.fechar()
        for it, codigo, erro in r:
            if codigo != "JA_ESTAVA":
                print(A.linha(it, codigo, erro))
        if sem_portal:
            print("Aditivos e distratos NÃO conferidos: o portal não entregou a lista (%s)" % sem_portal)
        print(A.resumo(r, aplicar))
        return 1 if sem_portal else A.codigo_de_saida(r)

    return robo_fila.na_vez("assinados", fazer, limite_s=15 * 60)


if __name__ == "__main__":
    sys.exit(main())
