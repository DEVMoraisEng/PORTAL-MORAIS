# -*- coding: utf-8 -*-
"""Novo fluxo depois do contrato no condomínio, com aditivo assinado (pedido do dono, 22/12/2026).

O portal (PORTAL-API worker/src/reprogramar, 0240) monta o plano: as parcelas pagas, pagas em parte, FGTS,
financiamento e permuta FICAM; o saldo em aberto (sinal, entrada, pré-chaves, balão e pós-chaves sem nenhum
recebimento), em VALOR DE CONTRATO, vira as linhas novas. O aditivo é assinado na Clicksign e o portal põe na fila o
pedido "mc-venda" com acao "reprogramar". Este robô troca SÓ as parcelas em aberto da venda no Mais Controle.

Regra do dono: "O VALOR DA CASA NÃO PODE MUDAR EM HIPÓTESE ALGUMA". Por isso o robô recusa, sem gravar, quando:
 - os ids das parcelas que ficam não batem com o hash do plano (alguém recebeu ou mexeu depois do aditivo);
 - o que fica + o novo não dá a soma de valores de contrato que a venda tem hoje no Mais Controle;
 - a venda não é reajustável (a que o robô lança) ou falta a tabela de reajuste.
Se as parcelas em aberto já são as do plano, não faz nada (pedido repetido). Depois de gravar, relê a venda, confere e
regrava o retrato (MC - RETRATO), que é como o portal vê que o plano foi aplicado. Recusa ou erro vai para MC - RETRATO EM
(" | ERRO <hora>: reprogramação: ..."), que o cartão mostra.

Payload (servidor/robo_fila.py valida): plano (8 hex), h (hash FNV-1a dos ids que ficam), s (saldo), l (linhas
[tipo, valor, n, 1ª data, intervalo, última]). Gravar exige as travas da fila (--aplicar só com pode_gravar).
    python -m venda.mc.reprogramar --page <id> --plano <hex8> --hash <hex8> --linhas '<json>'             # prévia
    python -m venda.mc.reprogramar --page <id> --plano <hex8> --hash <hex8> --linhas '<json>' --aplicar   # grava
O stdout leva só situação e códigos. Repositório público: nenhum dado real aqui nem nos testes."""
from __future__ import annotations

import argparse
import copy
import datetime as _dt
import json
import os
import re
import sys
import traceback

from . import condominio as C
from . import distrato as D
from . import regras as R
from . import retrato as RT
from .erp import ErpErro, do_ambiente, faltam_segredos

EDITAVEIS = {"sinal", "entrada", "pre", "balao", "pos"}
# tipo da linha -> (tipo no MC, tabela de reajuste, rótulo); os mesmos do lançamento (condominio._TIPO_LIVRE)
TIPO_LINHA = {"sinal": (R.TIPO_SINAL, None, "Sinal"), "entrada": (R.TIPO_ENTRADA, None, "Entrada à vista"),
              "pre": (R.TIPO_PARCELA, C.TABELA_PRE, "Pré-chaves"), "balao": (R.TIPO_INTERMEDIARIA, C.TABELA_PRE, "Balão"),
              "pos": (R.TIPO_PARCELA, C.TABELA_POS, "Pós-chaves"),
              "fin": (R.TIPO_FINANCIAMENTO, None, "Financiamento"),
              # 22/12 (unidade 13): FGTS que só apareceu no contrato da Caixa entra como parcela nova
              "fgts": (R.TIPO_FGTS, None, "FGTS")}
COL_FGTS = "VALOR DO FGTS"
MAX_LINHAS = 12
RE_LINHA_DATA = re.compile(r"^\d{4}-\d{2}-\d{2}$")


class Recusa(Exception):
    def __init__(self, codigo: str, texto: str):
        super().__init__(texto)
        self.codigo = codigo


def hash_ids(ids) -> str:
    """FNV-1a 32 bits dos ids ordenados e juntos por vírgula — a mesma conta do portal (reprogramar/index.js hashIds)."""
    h = 0x811C9DC5
    for b in ",".join(sorted(str(i) for i in ids)).encode("utf-8"):
        h ^= b
        h = (h * 0x01000193) & 0xFFFFFFFF
    return "%08x" % h


def _c(v) -> int:
    return int(round(float(v or 0) * 100))


def tipo_linha(p: dict) -> str:
    return "fin" if p["tipo"] == "terceiros" and p.get("sub") == "financiamento" else p["tipo"]


def editavel(p: dict, corte: str = "") -> bool:
    """A mesma regra do portal (reprogramar/index.js editavel), sobre a parcela do retrato. O financiamento em aberto
    pode baixar; parcela vencida antes do corte (dia em que o plano foi salvo) fica como está."""
    return (p["tipo"] in EDITAVEIS or tipo_linha(p) == "fin") and not p.get("pago") and not p.get("parcial") \
        and not (p.get("recebido") or 0) > 0 and not p.get("permuta") and not (corte and str(p.get("data") or "") < corte)


def ler_linhas(texto) -> list[dict]:
    """[[t, v, n, d, i, u], ...] do pedido -> linhas; Recusa se algo não for como o portal manda."""
    try:
        bruto = json.loads(texto) if isinstance(texto, str) else texto
    except ValueError:
        raise Recusa("LINHAS_INVALIDAS", "linhas do plano ilegíveis")
    if not isinstance(bruto, list) or not 1 <= len(bruto) <= MAX_LINHAS:
        raise Recusa("LINHAS_INVALIDAS", "o plano tem de ter de 1 a %d linhas" % MAX_LINHAS)
    out = []
    for x in bruto:
        if not isinstance(x, list) or len(x) != 6:
            raise Recusa("LINHAS_INVALIDAS", "linha do plano fora do formato")
        t, v, n, d, i, u = x
        if t not in TIPO_LINHA or not isinstance(n, int) or not 1 <= n <= 600 or not isinstance(i, int) or not 1 <= i <= 24 \
                or not RE_LINHA_DATA.match(str(d)) or not isinstance(v, (int, float)) or v <= 0 or not isinstance(u, (int, float)) or u < 0:
            raise Recusa("LINHAS_INVALIDAS", "linha do plano fora do formato")
        out.append({"t": t, "v": round(float(v), 2), "n": n, "d": str(d), "i": i, "u": round(float(u), 2)})
    return out


def parcelas_novas(linhas: list[dict]) -> list[dict]:
    """As parcelas de cada linha, como o FluxoLivre.expandir (mesmo dia; dia 29/30/31 cai no último dia do mês)."""
    out = []
    for l in linhas:
        tipo, tabela, nome = TIPO_LINHA[l["t"]]
        for j in range(l["n"]):
            v = l["u"] if (j == l["n"] - 1 and l["n"] > 1 and l["u"] > 0) else l["v"]
            out.append({"tipo": tipo, "tabela": tabela, "valor": round(v, 2), "data": C.data_no_dia(l["d"], j * l["i"], None),
                        "rotulo": nome if l["n"] == 1 else "%s %d/%d" % (nome, j + 1, l["n"])})
    return sorted(out, key=lambda p: p["data"])


def _fgts_no_mc(parcelas: list[dict], novas: list[dict]) -> set:
    """Ids das parcelas de FGTS do Mais Controle que são o FGTS novo do plano (mesma data e valor)."""
    ids = set()
    for n in novas:
        if n["tipo"] == R.TIPO_FGTS:
            ids |= {p["id"] for p in parcelas if p["tipo"] == "terceiros" and p.get("sub") == "fgts"
                    and p["data"] == n["data"] and _c(p["raw"]) == _c(n["valor"])}
    return ids


def _alvo(novas: list[dict]) -> list[tuple]:
    """(data, centavos) das parcelas novas que continuam editáveis (o FGTS vira parcela de terceiros)."""
    return sorted((p["data"], _c(p["valor"])) for p in novas if p["tipo"] != R.TIPO_FGTS)


def plano(venda: dict, linhas: list[dict], hash_esperado: str, tabelas: dict, corte: str = "") -> dict:
    """O que a troca faria. Puro. acao: ALTERAR | NADA. `tabelas` = {nome da tabela: id} do Mais Controle."""
    if not venda or not venda.get("id"):
        raise Recusa("VENDA_NAO_ENCONTRADA", "o Mais Controle não devolveu a venda")
    if venda.get("readjustmentEnabled") is not True:
        raise Recusa("VENDA_NAO_REAJUSTAVEL", "a venda não é do tipo reajustável (a que o robô lança); troque as parcelas à mão")
    ret = RT.normalizar(venda, _dt.date.today().isoformat())
    inst = (venda.get("tradeReceivable") or {}).get("installments") or []
    ficam = [p for p in ret["parcelas"] if not editavel(p, corte)]
    abertas = [p for p in ret["parcelas"] if editavel(p, corte)]
    novas = parcelas_novas(linhas)
    alvo = _alvo(novas)
    n_fgts = sum(1 for p in novas if p["tipo"] == R.TIPO_FGTS)
    ja_fgts = _fgts_no_mc(ficam, novas)
    if sorted((p["data"], _c(p["raw"])) for p in abertas) == alvo and len(ja_fgts) == n_fgts \
            and hash_ids([p["id"] for p in ficam if p["id"] not in ja_fgts]) == hash_esperado:
        return {"acao": "NADA", "ficam": len(ficam), "saem": 0, "entram": 0}
    if hash_ids([p["id"] for p in ficam]) != hash_esperado:
        raise Recusa("MC_MUDOU", "as parcelas pagas ou mantidas no Mais Controle mudaram depois do aditivo (recebimento novo ou "
                     "parcela mexida à mão); leia o Mais Controle de novo no portal e refaça o novo fluxo")
    fin_antes = sum(_c(p["raw"]) for p in abertas if tipo_linha(p) == "fin")
    fin_novo = sum(_c(p["valor"]) for p in novas if p["tipo"] == R.TIPO_FINANCIAMENTO)
    if fin_novo > fin_antes or sum(1 for l in linhas if l["t"] == "fin") != sum(1 for p in abertas if tipo_linha(p) == "fin"):
        raise Recusa("FINANCIAMENTO", "o financiamento só pode baixar e continua em 1 parcela; nada foi gravado")
    if n_fgts and (n_fgts > 1 or any(p["tipo"] == "terceiros" and p.get("sub") == "fgts" for p in ret["parcelas"])):
        raise Recusa("FGTS", "a venda já tem FGTS no Mais Controle (ou o plano tem mais de um); nada foi gravado")
    total = sum(_c(p["raw"]) for p in ret["parcelas"])
    if sum(_c(p["raw"]) for p in ficam) + sum(_c(p["valor"]) for p in novas) != total:
        raise Recusa("VALOR_DA_CASA", "o que fica mais o novo fluxo não dá o valor de contrato da venda no Mais Controle; nada foi gravado")
    faltam = sorted({p["tabela"] for p in novas if p["tabela"] and not tabelas.get(p["tabela"])})
    if faltam:
        raise Recusa("TABELA_DE_REAJUSTE", "tabela de reajuste ausente ou repetida no Mais Controle: " + ", ".join(faltam))
    ids_ficam = {p["id"] for p in ficam}
    corpo = copy.deepcopy(venda)
    tr = corpo["tradeReceivable"]
    tr["installments"] = [p for p in tr["installments"] if p.get("id") in ids_ficam]
    for p in novas:
        tab = p["tabela"]
        tr["installments"].append({"plannedValue": p["valor"], "plannedDate": p["data"], "comment": p["rotulo"],
                                   "readjustmentDetail": {"type": {"id": p["tipo"]},
                                                          "table": {"id": tabelas[tab], "name": tab} if tab else None,
                                                          "rawValue": p["valor"], "reference": R.REFERENCIA_REAJUSTE if tab else 0}})
    tr["installments"].sort(key=lambda p: str(p.get("plannedDate") or ""))
    soma = round(sum(D._f(p.get("plannedValue")) for p in tr["installments"]), 2)
    tr["numberOfInstallments"] = len(tr["installments"])
    tr["grossValue"] = soma                                    # o ERP recalcula o corrigido ao salvar (como no distrato)
    tr["value"] = round(soma - D._f(tr.get("taxWithhold")), 2)
    return {"acao": "ALTERAR", "venda_id": venda["id"], "corpo": corpo, "ficam": len(ficam), "saem": len(abertas),
            "entram": len(novas), "alvo": alvo, "novas": novas,
            "fgts": round(sum(p["valor"] for p in novas if p["tipo"] == R.TIPO_FGTS), 2), "ids_ficam": sorted(ids_ficam), "n_inst": len(inst), "corte": corte}


def conferir(depois: dict, pl: dict) -> None:
    """Relê a venda e confere: os que ficam continuam lá e as abertas são as do plano."""
    ret = RT.normalizar(depois, _dt.date.today().isoformat())
    corte = pl.get("corte") or ""
    fgts = _fgts_no_mc(ret["parcelas"], pl["novas"])
    ficam = sorted(p["id"] for p in ret["parcelas"] if not editavel(p, corte) and p["id"] not in fgts)
    abertas = sorted((p["data"], _c(p["raw"])) for p in ret["parcelas"] if editavel(p, corte))
    if ficam != pl["ids_ficam"] or abertas != pl["alvo"] or len(fgts) != (1 if pl["fgts"] else 0):
        raise ErpErro("o Mais Controle aceitou a troca, mas a venda não ficou como o plano — confira à mão")


def _tabelas(erp) -> dict:
    tabs = {}
    for t in erp.tabelas_reajuste():
        tabs.setdefault(R.chave(t.get("name")), []).append(t)
    return {n: tabs[R.chave(n)][0]["id"] for n in (C.TABELA_PRE, C.TABELA_POS) if len(tabs.get(R.chave(n), [])) == 1}


def processar(page_id: str, notion, erp, linhas, hash_esperado: str, aplicar: bool = False, corte: str = "") -> dict:
    page = notion.pagina(page_id)
    props = page.get("properties") or {}
    vid = RT._id_do_erp(RT._valor_da_coluna(props, RT.COL_VENDA_ID))
    venda = D.ler_venda(erp, vid)
    pl = plano(venda, linhas, hash_esperado, _tabelas(erp), corte)
    if pl["acao"] == "NADA":
        return {"situacao": "JA_APLICADO", "codigo": "NADA"}
    if not aplicar:
        return {"situacao": "PREVIA", "codigo": "ALTERAR", "avisos": ["saem %d, entram %d, ficam %d" % (pl["saem"], pl["entram"], pl["ficam"])]}
    D._sem_excecao(erp.pedir("PUT", "/readjustment-sales/%s" % vid, corpo=pl["corpo"]), "troca das parcelas")
    conferir(D.ler_venda(erp, vid), pl)
    if pl["fgts"]:
        notion.gravar_numero(page_id, props, COL_FGTS, pl["fgts"])
    agora = _dt.datetime.now().strftime("%Y-%m-%d %H:%M")
    RT.gravar_pagina(notion, lambda: erp, page_id, props, agora)   # o portal vê o plano aplicado pelo retrato novo
    return {"situacao": "APLICADO", "codigo": "ALTERAR"}


def _anotar_erro(notion, page_id: str, texto: str) -> None:
    """' | ERRO <hora>: reprogramação: ...' em MC - RETRATO EM, depois da hora do último retrato bom (como o retrato faz)."""
    try:
        page = notion.pagina(page_id)
        props = page.get("properties") or {}
        ultimo = str(RT._valor_da_coluna(props, RT.COL_RETRATO_EM) or "")[:16]
        if not re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}", ultimo):
            ultimo = ""
        agora = _dt.datetime.now().strftime("%Y-%m-%d %H:%M")
        notion.gravar_textos(page_id, props, {RT.COL_RETRATO_EM: "%s | ERRO %s: reprogramação: %s" % (ultimo, agora, texto[:200])})
    except Exception:   # noqa: BLE001 — anotar não derruba o robô
        traceback.print_exc(file=sys.stderr)


def main(argv=None) -> int:
    from .notion import Notion
    ap = argparse.ArgumentParser()
    ap.add_argument("--page", required=True)
    ap.add_argument("--plano", default="")
    ap.add_argument("--hash", default="")
    ap.add_argument("--linhas", default="")
    ap.add_argument("--corte", default="", help="aaaa-mm-dd: parcela vencida antes disso fica (o dia em que o plano foi salvo)")
    ap.add_argument("--marcar-erro", default=None, help="o servidor falhou antes do robô: só anota o erro")
    ap.add_argument("--aplicar", action="store_true")
    ap.add_argument("--bloqueado", action="store_true")
    a = ap.parse_args(argv)

    def sair(r, cod):
        print(json.dumps({"situacao": r.get("situacao"), "codigo": r.get("codigo"), "avisos": r.get("avisos") or []}, ensure_ascii=False))
        return cod

    if faltam_segredos(("NOTION_TOKEN",)):
        return sair({"situacao": "ERRO", "codigo": "SEM_SEGREDOS"}, 2)
    notion = Notion(os.environ["NOTION_TOKEN"])
    if a.marcar_erro is not None:
        _anotar_erro(notion, a.page, a.marcar_erro or "o robô do servidor falhou")
        return sair({"situacao": "ERRO", "codigo": "ROBO_FALHOU"}, 1)
    try:
        linhas = ler_linhas(a.linhas)
        if not re.fullmatch(r"[0-9a-f]{8}", a.hash):
            raise Recusa("HASH_INVALIDO", "pedido sem o hash das parcelas que ficam")
        if a.corte and not RE_LINHA_DATA.match(a.corte):
            raise Recusa("CORTE_INVALIDO", "data de corte fora do formato")
        r = processar(a.page, notion, do_ambiente(), linhas, a.hash, aplicar=a.aplicar and not a.bloqueado, corte=a.corte)
        if a.bloqueado and r["situacao"] == "PREVIA":
            _anotar_erro(notion, a.page, "a gravação no Mais Controle está desligada no servidor; nada foi trocado")
            return sair({"situacao": "BLOQUEADO", "codigo": "BLOQUEADO"}, 1)
        return sair(r, 0)
    except Recusa as e:
        _anotar_erro(notion, a.page, str(e))
        return sair({"situacao": "RECUSADA", "codigo": e.codigo}, 1)
    except ErpErro as e:
        _anotar_erro(notion, a.page, "o Mais Controle recusou — " + str(e)[:180] + " — confira no Mais Controle antes de repetir")
        return sair({"situacao": "ERRO", "codigo": "ERP_RECUSOU"}, 1)
    except Exception as e:   # noqa: BLE001
        traceback.print_exc(file=sys.stderr)
        _anotar_erro(notion, a.page, "falha inesperada (%s) — confira no Mais Controle antes de repetir" % type(e).__name__)
        return sair({"situacao": "ERRO", "codigo": type(e).__name__}, 1)


if __name__ == "__main__":
    sys.exit(main())
