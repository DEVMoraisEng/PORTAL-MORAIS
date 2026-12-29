#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""robo_mc_indice_docs.py — lista dos arquivos de cada obra no Mais Controle (28/12/2026, Felipe: "anexou a certidão,
automaticamente, já que ele vai fazer essa leitura lá do Mais Controle, ele já dá baixa").

Roda todo dia junto do robô "documentos" (servidor/robo_fila.py). Para cada obra: GET /folder?origin=PLANNING (Orçamento >
obra > Arquivos) e guarda SÓ nome, pasta e data de cada arquivo em analise/documentos/indice.json (depósito privado).
Não baixa arquivo, não dá baixa em planilha e não grava nada no Mais Controle: é a base para o portal sugerir as baixas.

"visto" = dia em que o robô viu o arquivo pela primeira vez ("" na primeira carga da obra: já estava lá, dia não sabido).
Obra que falhou fica como estava na última leitura. O log é público: só contagens e nomes de campo."""
from __future__ import annotations

import datetime as dt
import collections
import json
import os
import re
import sys
import time

import robo_mc_anexos as A
import robo_mc_documento as D

CAMINHO = "documentos/indice.json"
MAX_MIN = float(os.environ.get("INDICE_DOCS_MAX_MIN") or 25)


def ler_anterior(http=None) -> dict:
    import requests
    r = (http or requests).get("%s/storage/v1/object/%s/%s" % (A.SUPABASE_URL, A.BUCKET, CAMINHO), headers=A._h(), timeout=120)
    if r.status_code in (400, 404):        # primeira vez: ainda não existe
        try:
            nao_ha = r.status_code == 404 or "not" in str(r.json()).lower()
        except ValueError:
            nao_ha = False
        if nao_ha:
            return {}
    r.raise_for_status()
    return (r.json() or {}).get("obras") or {}


def motivo(rota, erro) -> str:
    """Só a rota e o código: o texto do erro pode trazer nome."""
    m = re.search(r"HTTP (\d{3})", str(erro))
    return "%s %s" % (rota, "HTTP " + m.group(1) if m else str(erro).split(":")[0][:40])


def rodada(leitor, antes: dict, hoje: str, relogio=time.monotonic) -> tuple:
    """(obras, contagem). A ordem começa pelas obras nunca lidas e pelas lidas há mais tempo."""
    inicio, lista = relogio(), D.obras(leitor.erp)
    saida, n = {}, {"obras": len(lista), "lidas": 0, "falhas": 0, "arquivos": 0, "novos": 0, "sem_tempo": 0}
    campos, motivos = set(), collections.Counter()
    for o in sorted(lista, key=lambda x: (antes.get(x["id"]) or {}).get("lida") or ""):
        velho = antes.get(o["id"])
        if relogio() - inicio > MAX_MIN * 60:
            n["sem_tempo"] += 1
            if velho:
                saida[o["id"]] = velho
            continue
        leitor.erros_rota = []
        try:
            arqs = D.listar(leitor, o["id"])
        except D.ErroLeitura as e:
            if e.codigo == "PORTEIRO_FORA":
                raise
            n["falhas"] += 1
            motivos.update({motivo(*x) for x in leitor.erros_rota} or {e.codigo})
            if velho:
                saida[o["id"]] = velho
            continue
        vistos = {a["f"]: a.get("visto", "") for a in (velho or {}).get("arquivos") or []}
        linhas = []
        for pasta, a in arqs:
            campos |= set(a)
            novo = velho is not None and a["id"] not in vistos
            n["novos"] += novo
            linhas.append({"f": a["id"], "nome": D.nome_de(a)[:160], "pasta": pasta[:80], "data": D.data_de(a),
                           "visto": hoje if novo else vistos.get(a["id"], "")})
        n["lidas"] += 1
        n["arquivos"] += len(linhas)
        saida[o["id"]] = {"nome": o["nome"], "lida": hoje, "arquivos": linhas}
    n["com_data"] = sum(1 for o in saida.values() for a in o["arquivos"] if a["data"])
    if motivos:
        print("falhas por motivo: " + "; ".join("%s = %d obra(s)" % x for x in motivos.most_common(6)))
    return saida, n, sorted(campos)


def main() -> int:
    if not A.SUPABASE_URL or not A.SUPABASE_KEY:
        print("índice dos documentos: falta o endereço ou a chave do depósito")
        return 1
    from venda.mc.erp import do_ambiente, pelo_porteiro
    if not pelo_porteiro():
        print("índice dos documentos: só roda no servidor, pelo porteiro")
        return 1
    erp = None
    try:
        antes = ler_anterior()
        erp = do_ambiente()
        obras, n, campos = rodada(A.LeitorMC(erp), antes, dt.date.today().isoformat())
        if not n["lidas"]:
            print("índice dos documentos: nenhuma obra lida (%d falha(s)); mantive a lista anterior" % n["falhas"])
            return 1
        A.sb_subir(CAMINHO, json.dumps({"em": dt.datetime.now().isoformat(timespec="seconds"), "resumo": n, "campos": campos, "obras": obras},
                                       ensure_ascii=False, separators=(",", ":")).encode("utf-8"), "application/json")
        print("campos do arquivo: %s" % ", ".join(campos))
        print("índice dos documentos: " + ", ".join("%s %d" % x for x in n.items()))
        return 0
    except D.ErroLeitura as e:
        print("índice dos documentos: %s" % e.codigo)
        return 1
    except Exception as e:      # noqa: BLE001 — a mensagem pode ter link ou nome
        print("índice dos documentos: falhou (%s)" % type(e).__name__)
        return 1
    finally:
        try:
            if erp is not None:
                erp.fechar()
        except Exception:       # noqa: BLE001
            pass


if __name__ == "__main__":
    sys.exit(main())
