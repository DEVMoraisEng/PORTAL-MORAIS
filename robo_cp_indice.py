#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""robo_cp_indice.py — índice dos pagamentos por mês, para o assistente achar um comprovante (28/12/2026, Felipe: "pode executar").

A cópia do Financeiro (auditoria/auditoria.json, balde PRIVADO "analise") passa de 17 MB: a tela abre, o Worker do portal
(plano grátis, 10 ms por pedido) não. Aqui ela vira um arquivo pequeno por mês de pagamento, no MESMO balde privado:

    auditoria/cp/AAAA-MM.json = {"v": 1, "gerado": "...", "linhas": [[lançamento, pago em, valor pago, valor, fornecedor, obra,
                                 descrição, id do título, [ids das parcelas], busca obra, busca fornecedor, busca descrição]]}

Quem lê: PORTAL-API worker/src/mcp_comprovante.js (só ADM e MASTER). As três últimas colunas são o texto já normalizado,
igual à função palavras() de lá: se mudar aqui, mudar lá.

Roda no fim da auditoria da madrugada (indice-comprovantes.yml) e no fim do robo_mc_anexos.py, no servidor.
Não abre o Mais Controle. Log: só contagens."""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import sys
import unicodedata

MESES = 24
PASTA = "auditoria/cp"


def palavras(s) -> str:
    s = unicodedata.normalize("NFD", str(s or ""))
    s = re.sub("[\u0300-\u036f]", "", s).upper()
    s = re.sub(r"[^A-Z0-9]+", " ", s)
    s = re.sub(r"\bQUADRA\b", "QD", s)
    s = re.sub(r"\bLOTE\b", "LT", s)
    s = re.sub(r"\b(QD|LT)(?=\d)", r"\1 ", s)
    return re.sub(r"\b0+(?=\d)", "", s).strip()


def _de(dicio, i) -> str:
    return str(dicio[i] or "") if isinstance(i, int) and 0 <= i < len(dicio) else ""


def montar(aud: dict, meses: int = MESES, hoje: dt.date | None = None) -> dict:
    """{"AAAA-MM": [linhas]} só com o que já foi pago e tem número de lançamento."""
    hoje = hoje or dt.date.today()
    n = hoje.year * 12 + hoje.month - 1 - (meses - 1)
    desde = f"{n // 12:04d}-{n % 12 + 1:02d}"
    c, k = aud.get("cols") or {}, aud.get("dict") or {}
    itens = (aud.get("anexos") or {}).get("itens") or {}
    ccs, fs, fora = k.get("cc") or [], k.get("f") or [], {}
    for i, idl in enumerate(c.get("id") or []):
        dp = str((c["dp"][i] or ""))[:10]
        if not idl or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", dp) or dp[:7] < desde:
            continue
        mc = (itens.get(str(int(idl))) or {}).get("mc") or {}
        obra, forn = _de(ccs, c["cc"][i]), _de(fs, c["f"][i])
        desc, doc = str(c["d"][i] or ""), str((c.get("nd") or [""] * (i + 1))[i] or "")
        fora.setdefault(dp[:7], []).append([
            int(idl), dp, c["vp"][i] or 0, c["v"][i] or 0, forn[:80], obra[:80], desc[:100], mc.get("tp") or "",
            list(mc.get("parcelas") or [])[:6], palavras(obra + " " + desc), palavras(forn), palavras(desc + " " + doc)])
    return fora


def gravar(aud: dict, subir) -> tuple:
    """subir(caminho, bytes, mime). Devolve (meses, pagamentos, maior arquivo em KB)."""
    por, agora, maior = montar(aud), dt.datetime.now(dt.timezone.utc).isoformat(timespec="minutes"), 0
    for mes, linhas in sorted(por.items()):
        corpo = json.dumps({"v": 1, "gerado": agora, "linhas": linhas}, ensure_ascii=False, separators=(",", ":"), default=str).encode("utf-8")
        subir(f"{PASTA}/{mes}.json", corpo, "application/json")
        maior = max(maior, len(corpo) // 1024)
    return len(por), sum(map(len, por.values())), maior


def main() -> int:
    if not (os.environ.get("SUPABASE_URL") and os.environ.get("SUPABASE_SERVICE_KEY")):
        print("faltam SUPABASE_URL / SUPABASE_SERVICE_KEY")
        return 2
    import robo_mc_anexos as ra
    m, n, kb = gravar(ra.sb_baixar_json(), ra.sb_subir)
    print(f"índice dos comprovantes: {m} mês(es), {n} pagamento(s), maior arquivo {kb} KB")
    return 0 if n else 1


if __name__ == "__main__":
    sys.exit(main())
