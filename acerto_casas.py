#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
acerto_casas.py — o que o Mais Controle tem de cada casa de rua, para o "acerto" da aba Recebimentos
(pedido do dono, 22/12/2026). Chamado pelo robo_auditoria_fin.py, com as mesmas exportações da API para
relatórios: não entra no ERP por outro caminho e não grava nada lá.

Grava auditoria/acerto-casas.json no bucket PRIVADO "analise". Quem lê é o PORTAL-API (venda/acerto.js):
  enderecos    ENDEREÇO da VENDAS -> centro de custo padronizado
  casas        centro de custo -> números das casas
  devolucoes   centro de custo -> linhas da categoria de devolução (pagas e em aberto); IPVA/multa = abatimento
  recebimentos centro de custo -> recebimentos baixados no ERP
A casa sai da descrição ("CASA 01", "CS 2"); sem número, casa = null (quem lê decide).
"""
import re

from auditoria_regras import N

ARQUIVO = "auditoria/acerto-casas.json"


def _n(s):
    return " ".join(N(s).split())


CATEGORIA = _n("Devolução sinal / entrada /  vlr a mais creditado")
ABATIMENTO_RX = re.compile(r"\b(IPVA|MULTAS?|DETRAN|LICENCIAMENTO)\b")
CASA_RX = re.compile(r"\b(?:CASA|CS)\b\s*(?:N[º°O]?)?\s*[-.:]?\s*0*(\d{1,2})\b")


def casa_da_descricao(desc):
    achadas = {int(x) for x in CASA_RX.findall(N(desc))}
    return achadas.pop() if len(achadas) == 1 else None


def chave_endereco(s):
    return " ".join(str(s or "").split()).upper()


def montar(vendas, pad, pagamentos, pagar, faturamentos, recebimentos):
    """vendas: [{endereco, casa}] · pad: padroniza o endereço como o centro de custo do ERP
    pagamentos / faturamentos / recebimentos: listas de dicionários · pagar: linhas do contas_a_pagar
    Devolve o conteúdo do arquivo (sem a hora, que quem chama põe)."""
    enderecos, casas = {}, {}
    for v in vendas:
        e = str(v.get("endereco") or "").strip()
        if not e:
            continue
        cc = pad(e)
        enderecos[chave_endereco(e)] = cc
        c = v.get("casa")
        casas.setdefault(cc, set())
        if isinstance(c, (int, float)) and c:
            casas[cc].add(int(c))

    dev, rec = {}, {}

    def devolucao(cc, valor, data, pago, fav, desc, idl, parcela):
        chave = pad(cc)
        if chave not in casas or not valor:
            return
        dev.setdefault(chave, []).append({
            "v": round(valor, 2), "data": data, "pago": pago, "fav": fav, "desc": desc, "id": idl, "np": parcela,
            "casa": casa_da_descricao(desc), "tipo": "ABAT" if ABATIMENTO_RX.search(N(desc)) else "DEV"})

    for p in pagamentos:
        if _n(p["c"]) == CATEGORIA:
            devolucao(p["cc"], p["vp"] or p["v"], p["dp"], True, p["f"], p["d"], p["id"], p["np"])
    for r in pagar:   # [cc, fornecedor, categoria, vencimento, valor, aberto, descrição, id, parcela, conta]
        if _n(r[2]) == CATEGORIA:
            devolucao(r[0], r[5], r[3], False, r[1], r[6], r[7], r[8])

    titulos = {(f["id"], f["obra"], f["np"]): f for f in faturamentos}
    for r in recebimentos:
        f = titulos.get((r["id"], r["obra"], r["np"]))
        if not f or not r["v"]:
            continue
        chave = pad(f["cc"])
        if chave not in casas:
            continue
        rec.setdefault(chave, []).append({
            "v": round(r["v"], 2), "data": r["data"], "casa": casa_da_descricao(f["desc"]),
            "cliente": f["cliente"], "natureza": f["natureza"]})

    return {"enderecos": enderecos, "casas": {k: sorted(v) for k, v in casas.items()},
            "devolucoes": dev, "recebimentos": rec}
