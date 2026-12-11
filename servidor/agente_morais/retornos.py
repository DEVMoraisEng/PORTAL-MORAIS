# -*- coding: utf-8 -*-
"""RETORNOS DA EQUIPE na análise (11/12/2026 — aprender sozinho com trava, pedido do dono).

Os botões do laudo (Certo, Parcial, Errou) gravam em agente_feedback. Antes, isso só virava proposta para ADM
aprovar; a análise seguinte não sabia de nada. Agora, a cada análise:
  - para cada regra, conta Certo / Parcial / Errou desde a ÚLTIMA MUDANÇA da regra (mudou o texto, zera) e junta
    as notas mais recentes ("ficou bom", "melhorar", "o certo é…") — isso vai no pedido do laudo;
  - TRAVA: regra com 3 ou mais "Errou" e mais erros que acertos desde a última mudança sai sempre "conferir"
    (o código troca o status; não depende da IA obedecer).
As notas não mudam o texto da regra: isso continua por proposta (aprovada por ADM ou sozinha em 2 obras).
"""
from __future__ import annotations

import urllib.parse

TRAVA_ERROS = 3          # "Errou" desde a última mudança da regra para travar em "conferir"
NOTAS_POR_REGRA = 3
TIPOS = ("certo", "parcial", "errou")


def carregar(supa, regras: list[dict]) -> dict:
    """{regra_id: {"certo": n, "parcial": n, "errou": n, "notas": [(tipo, texto)], "trava": bool}} — só regras com retorno."""
    ids = [r["id"] for r in regras if r.get("id")]
    if not ids:
        return {}
    desde = {r["id"]: str(r.get("alterada_em") or "") for r in regras}
    filtro = urllib.parse.quote("(%s)" % ",".join('"%s"' % i for i in ids), safe='(),"')
    linhas = supa.rest("GET", "agente_feedback?select=regra_id,tipo,explicacao,em&regra_id=in.%s&tipo=in.(%s)"
                              "&order=em.desc&limit=3000" % (filtro, ",".join(TIPOS))) or []
    out: dict = {}
    for f in linhas:
        rid, tipo = f.get("regra_id"), f.get("tipo")
        if rid not in desde or tipo not in TIPOS:
            continue
        if desde[rid] and str(f.get("em") or "") < desde[rid]:
            continue                                   # retorno sobre o texto antigo da regra
        d = out.setdefault(rid, {"certo": 0, "parcial": 0, "errou": 0, "notas": []})
        d[tipo] += 1
        nota = " ".join(str(f.get("explicacao") or "").split())
        if tipo != "certo" and nota and len(d["notas"]) < NOTAS_POR_REGRA:
            d["notas"].append((tipo, nota[:400]))
    for d in out.values():
        d["trava"] = d["errou"] >= TRAVA_ERROS and d["errou"] > d["certo"]
    return out


def texto(dados: dict) -> str:
    """Bloco para o pedido do laudo. Vazio se não há retorno."""
    if not dados:
        return ""
    rot = {"parcial": "Parcial", "errou": "Errou"}
    linhas = []
    for rid in sorted(dados):
        d = dados[rid]
        cab = "%s: %d certo, %d parcial, %d errou" % (rid, d["certo"], d["parcial"], d["errou"])
        if d["trava"]:
            cab += " — EM REVISÃO: julgue, mas o status sai \"conferir\""
        linhas.append(cab)
        for tipo, nota in d["notas"]:
            linhas.append("   - %s: %s" % (rot.get(tipo, tipo), nota))
    return ("\nRETORNOS DA EQUIPE SOBRE AS REGRAS (botões dos laudos anteriores, desde a última mudança de cada regra). "
            "Use para não repetir o erro: siga o que a equipe disse que ficou bom e corrija o que disse para melhorar. "
            "Não é regra nova; não crie item por causa disto.\n" + "\n".join(linhas) + "\n")


def travar(laudo: dict, dados: dict) -> list[str]:
    """Troca para "conferir" o status dos itens de regra travada. Devolve os ids travados que apareceram."""
    feitos = []
    for it in (laudo or {}).get("itens") or []:
        rid = str(it.get("regra") or "").strip().upper()
        d = dados.get(rid)
        if not d or not d["trava"] or it.get("status") in ("conferir", "na"):
            continue
        antes = it.get("status")
        it["status"] = "conferir"
        it["evidencia"] = ("[Regra em revisão: a equipe marcou \"Errou\" %d vez(es) desde a última mudança; a IA disse "
                           "\"%s\".] %s" % (d["errou"], antes, it.get("evidencia") or "")).strip()
        feitos.append(rid)
    return feitos
