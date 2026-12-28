#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""robo_mc_baixas.py — baixas esperando validação (28/12/2026, Felipe: "as baixas devem ser verificadas pelo responsável
dessa baixa... uma nova aba, a de validações").

Roda depois do robo_mc_indice_docs.py (robô "documentos"). Junta o que o depósito privado já tem:
  - auditoria/auditoria.json: os pagamentos do Mais Controle (centro de custo, categoria, descrição, data do pagamento);
  - documentos/indice.json: nome, pasta e data dos arquivos de cada obra;
e compara com as colunas que ainda estão vazias ou em NÃO nas planilhas de Documentos e de Vendas. O que casar vai ao portal
(/api/servico/base/baixas) como PENDENTE. Em seguida pede ao portal para marcar SIM nas que não têm dúvida (Felipe, 28/12: "pode dar
baixa, mesmo sem a validação"); o responsável só confirma ou desfaz no sino. As com ressalva continuam esperando. Não muda o Mais Controle.
Falta de pagamento não vira NÃO. O log é público: só contagens."""
from __future__ import annotations

import collections
import datetime as dt
import re
import sys

import robo_mc_anexos as A
import robo_mc_indice_docs as I

MAX_FATOS, MAX_POR_ITEM = 1900, 3
MAX_AUTO = 100      # por rodada: regra errada não pode marcar a planilha inteira; o resto fica para o dia seguinte
AVISO_HABITE = "Achei só: %s. Faltam no pagamento: %s. Confira as três taxas antes de confirmar."
AVISO_INSS = "O pagamento é da regularização da obra no INSS. Confirme só se o CNO e a CND já saíram."


def limpo(s) -> str:
    return " ".join(re.sub(r"[^A-Z0-9]+", " ", A.N(s)).split())


def chave(nome) -> tuple:
    """(endereço do lote, número da casa ou ''). "RB 24, QD 06 LT 26 - CASA 1" -> ("RB 24 QD 6 LT 26", "1")."""
    t = re.sub(r"\b0+(\d)", r"\1", limpo(nome))
    m = re.search(r"\b(?:CS|CASA) ?(\d+)\b.*$", t)
    return (t[:m.start()].strip(), m.group(1)) if m else (t, "")


def casa_no_texto(t) -> str:
    achou = set(re.findall(r"\b(?:CS|CASA) ?0*(\d+)\b", limpo(t)))
    return achou.pop() if len(achou) == 1 else ""


def item_do_pagamento(cat, desc) -> str:
    c, d = limpo(cat), limpo(desc)
    tudo = c + " " + d
    if re.search(r"\bUSO (?:DO )?SOLO\b", d) or (c.startswith("TAXA DE USO DO SOLO") and "DEMOLICAO" not in d):
        return "uso_solo"
    if c.startswith("ALVARA"):
        if re.search(r"DEMOLI|FINAL|AMBIENTAL|REMEMBRA|DESMEMBRA|METALICA|MULTA", d):
            return ""
        if re.search(r"\bALVARA\b|APROVACAO (?:DE |DO )?PROJETO", d) and "HABITE" not in d:
            return "alvara_taxas"
        return "habite_taxas" if re.search(r"\bHABITE|NUMERO OFICIAL|\bVISTORIA\b", d) else ""
    if c.startswith("ART "):
        if re.search(r"MEMBRAMENTO|SUBSTITUI|DEMOLI", d):
            return ""
        return "art_acrescimo" if "ACRESC" in d else "art"
    if c == "ITBI":
        return "itbi" if re.search(r"\bITBI\b|\bISTI\b", d) else ""
    if c.startswith("REGISTRO DE LOTE"):
        return "registro" if re.search(r"\bREGISTROS?\b", d) and not re.search(r"INCORPORACAO|CERTID|MEMBRAMENTO", d) else ""
    if c.startswith("DESPACHANTE"):
        return "despachante" if "DESPACHANTE" in d and not re.search(r"MEMBRAMENTO|DEMOLI", d) else ""
    if c.startswith("ISS") and re.search(r"\bISS(?:QN)?\b", d):      # 28/12: 76 obras com ISSQN pago em 2026, as 76 com SIM na planilha
        return "" if re.search(r"DEMOLI|MULTA|HONORARIO|PARCEL|ESTORN", d) else "issqn"
    if re.search(r"^REGULARIZACAO\b|\bCND\b|\bCNO\b", tudo) and not re.search(r"\bMULTA\b|HONORARIO", tudo):
        return "cnd"
    if re.search(r"\bGCAP\b", tudo) and "HONORARIO" not in tudo:
        return "gcap"
    if re.search(r"\bRCPM\b", d) or c.startswith("SEGURO RCPM"):
        return "rcpm"
    return ""


#: papel que ainda não é o documento pronto
NAO_PRONTO = r"\b(?:TAXAS?|BOLETOS?|GUIAS?|COMPROVANTES?|RECIBOS?|PROTOCOLOS?|REQUERIMENTOS?|MINUTAS?|MODELOS?|DARF|DEMOLICAO|CANCELAD[AO]|PENDENCIAS?)\b"


def item_do_arquivo(nome) -> str:
    n = limpo(re.sub(r"\.[A-Za-z0-9]{1,5}$", "", str(nome)))
    if re.search(NAO_PRONTO, n):
        return ""
    for item, padrao in (
            ("rcpm", r"\bRCPM\b"), ("entrega", r"\bTERMO DE ENTREGA\b"), ("contrato_cv", r"\bCONTRATO DE COMPRA E VENDA\b"),
            ("contrato_banco", r"\bCONTRATO\b.*\b(?:CAIXA|BANCO|ITAU|FINANCIAMENTO)\b"), ("uso_solo_emitido", r"\bUSO DO SOLO\b"),
            ("habite", r"\bHABITE ?SE\b"), ("alvara", r"\bALVARA\b"), ("issqn", r"\bISS(?:QN)?\b"), ("escritura", r"^ESCRITURA\b"), ("certidao_lote", r"\bCERTIDAO (?:DO |DE )?LOTE\b"),
            ("certidoes", r"\bCERTID(?:AO|OES)\b.*\b(?:MATRICULAS?|CS ?\d+|CASA ?\d+)\b|\bMATRICULAS? INDIVIDUA"), ("cnd", r"\bCN[DO]\b"), ("ret", r"\bRET\b")):
        if re.search(padrao, n):
            return item
    return ""


def pagamentos(aud) -> list:
    """[(lote, casa, item, ref, dia, categoria, descrição)] do que já foi pago."""
    c, d = aud["cols"], aud["dict"]
    out = []
    for i, lanc in enumerate(c["id"]):
        dia = str(c["dp"][i] or "")[:10]
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", dia):
            continue
        cat, desc, cc = d["cat"][c["c"][i]], c["d"][i], d["cc"][c["cc"][i]]
        item = item_do_pagamento(cat, desc)
        if item:
            lote, casa = chave(cc)
            out.append((lote, casa or casa_no_texto(desc), item, "p%s" % lanc, dia, str(cat or ""), str(desc or "").strip()))
    return sorted(out, key=lambda x: (x[4], x[3]))


def arquivos(indice) -> list:
    out = []
    for o in (indice or {}).values():
        lote, _ = chave(o.get("nome"))
        for a in o.get("arquivos") or []:
            item = item_do_arquivo(a.get("nome"))
            if item:
                out.append((lote, casa_no_texto(a["nome"]), item, "a%s" % a["f"], a.get("data") or a.get("visto") or "", a.get("pasta") or "", a["nome"]))
    return sorted(out, key=lambda x: (x[4] or "9999", x[3]))


def br(dia) -> str:
    return "%s/%s/%s" % (dia[8:10], dia[5:7], dia[:4]) if dia else ""


def montar(linhas, pags, arqs) -> tuple:
    docs, vendas = collections.defaultdict(list), collections.defaultdict(list)
    for x in linhas:
        (docs if x["b"] == "documentos" else vendas)[chave(x["nome"])[0]].append(x)
    por = collections.OrderedDict()
    taxas = collections.defaultdict(set)
    for origem, lista in (("arquivo", arqs), ("pagamento", pags)):
        for lote, casa, item, ref, dia, grupo, texto in lista:
            if item == "habite_taxas":
                t = limpo(texto)
                taxas[lote] |= {n for n, p in (("número oficial", "NUMERO OFICIAL"), ("vistoria", "VISTORIA")) if p in t}
                if re.search(r"HABITE", t) and not re.search(r"NUMERO OFICIAL|VISTORIA", t):
                    taxas[lote].add("habite-se")
            por.setdefault((lote, item), []).append((origem, casa, ref, dia, grupo, texto))
    fatos, n = [], collections.Counter()
    for (lote, item), provas in por.items():
        de_venda = item in ("gcap", "rcpm", "contrato_banco", "contrato_cv", "entrega")
        paginas = (vendas if de_venda else docs).get(lote) or []
        if not paginas:
            n["sem_linha"] += 1
            continue
        if not de_venda and len(paginas) > 1:       # o mesmo endereço em duas linhas: não dá para saber qual
            n["endereco_repetido"] += 1
            continue
        abertas = [p for p in paginas if item in p["abertos"]]
        cont = collections.Counter()
        soltas = 0
        for origem, casa, ref, dia, grupo, texto in provas:
            so_aviso, aviso, pag = False, "", None
            if not de_venda:
                pag = abertas[0] if abertas else None
            elif casa:
                da_casa = [p for p in paginas if str(p.get("casa") or "").split(".")[0] == casa]
                if len(da_casa) == 1:
                    pag = da_casa[0] if da_casa[0] in abertas else None
                elif da_casa and all(p in abertas for p in da_casa):
                    pag, so_aviso, aviso = da_casa[0], True, "Há mais de uma venda desta casa na planilha. Confira qual é."
            elif len(paginas) == 1:
                pag = abertas[0] if abertas else None
            else:                                    # lote com mais de uma casa e sem dizer qual: só avisa, e só se sobrar papel
                soltas += 1
                if abertas and soltas > len(paginas) - len(abertas):
                    pag, so_aviso, aviso = abertas[0], True, "O lote tem mais de uma casa e o lançamento não diz qual. Confira e dê a baixa na planilha."
            if pag is None or cont[pag["id"]] >= MAX_POR_ITEM:
                continue
            cont[pag["id"]] += 1
            if item == "habite_taxas":
                tem = taxas[lote]
                falta = [x for x in ("número oficial", "habite-se", "vistoria") if x not in tem]
                aviso = AVISO_HABITE % (", ".join(sorted(tem)) or "uma taxa", ", ".join(falta)) if falta else ""
            elif item == "cnd" and origem == "pagamento":
                aviso = AVISO_INSS
            elif item == "cnd":
                aviso = "Confira se estão os dois: CNO e CND."
            elif item == "escritura":
                aviso = "Confira se é a escritura já registrada."
            quando = br(dia)
            prova = ("Pagamento de \"%s\" (%s) em %s, no Mais Controle." % (texto[:120] or "sem descrição", grupo[:70], quando) if origem == "pagamento"
                     else "Arquivo \"%s\" na pasta %s%s, no Mais Controle." % (texto[:140], grupo[:60] or "Arquivos", ", de " + quando if quando else ""))
            fatos.append({"pagina": pag["id"], "item": item, "ref": ref, "origem": origem, "data": dia or None, "prova": prova, "aviso": aviso, "so_aviso": so_aviso})
            n[item] += 1
    return fatos, n


def aplicar(portal) -> tuple:
    """Pede ao portal para marcar SIM, poucas por vez, até acabar. (marcadas, sem data, falhas, ficaram para depois)"""
    feitas = sem_data = restam = 0
    falhas: list = []
    for _ in range(MAX_AUTO):
        r = portal._pedir("POST", "baixas", {"op": "aplicar", "pular": falhas})
        novas = [x for x in r.get("falhas") or [] if x not in falhas]
        falhas += novas
        feitas += int(r.get("aplicadas") or 0)
        sem_data += int(r.get("sem_data") or 0)
        restam = int(r.get("restam") or 0)
        if not restam or feitas >= MAX_AUTO or not (r.get("aplicadas") or novas):
            break
    return feitas, sem_data, len(falhas), restam


def main() -> int:
    if not A.SUPABASE_URL or not A.SUPABASE_KEY:
        print("baixas para validar: falta o endereço ou a chave do depósito")
        return 1
    try:
        import notion_portal
        portal = notion_portal.Portal()
        aud, indice = A.sb_baixar_json(), I.ler_anterior()
        if len(aud["cols"]["id"]) < 1000 or not indice:
            # leitura pela metade tiraria pendência de verdade da lista de alguém
            print("baixas para validar: dados incompletos (%d pagamento(s), %d obra(s)); nada mudou" % (len(aud["cols"]["id"]), len(indice)))
            return 1
        linhas = portal._pedir("POST", "baixas", {"op": "linhas"}).get("linhas") or []
        if len(linhas) < 100:
            print("baixas para validar: o portal devolveu poucas linhas (%d); nada mudou" % len(linhas))
            return 1
        fatos, n = montar(linhas, pagamentos(aud), arquivos(indice))
        if len(fatos) > MAX_FATOS:
            print("baixas para validar: %d é demais, alguma regra está errada; nada mudou" % len(fatos))
            return 1
        r = portal._pedir("POST", "baixas", {"op": "receber", "fatos": fatos})
        print("baixas para validar em %s: %s" % (dt.date.today().isoformat(), ", ".join("%s %s" % (k, r.get(k)) for k in ("recebidas", "novas", "retiradas"))))
        print("por tipo: " + ", ".join("%s %d" % x for x in sorted(n.items())))
        if not r.get("ok"):
            return 1
        feitas, sem_data, falhas, restam = aplicar(portal)
        print("marcadas SIM: %d (sem data %d), falhas %d, ficaram para a próxima %d" % (feitas, sem_data, falhas, restam))
        return 1 if falhas else 0
    except Exception as e:      # noqa: BLE001 — a mensagem pode ter link ou nome
        extra = " " + str(e)[:60] if type(e).__name__ == "ErroPortal" else ""
        print("baixas para validar: falhou (%s%s)" % (type(e).__name__, extra))
        return 1


if __name__ == "__main__":
    sys.exit(main())
