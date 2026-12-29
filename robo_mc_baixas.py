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
Falta de pagamento não vira NÃO. O log é público: só contagens.
29/12 (Felipe): ART só com pagamento E arquivo anexado; CNO/CND só com os três arquivos (CNO, CND e memorial de cálculo). A baixa que o
robô já marcou e que não passa na regra de hoje volta a esperar o responsável, se ele ainda não confirmou (rever)."""
from __future__ import annotations

import collections
import datetime as dt
import difflib
import re
import sys

import robo_mc_anexos as A
import robo_mc_indice_docs as I

MAX_FATOS, MAX_POR_ITEM = 1900, 12      # 29/12: com 3, o pagamento novo de uma baixa negada podia nem ser mandado
RESSALVA_LEVE = ("escritura", "contrato_banco")      # o portal marca estas mesmo com aviso (baixas.js): aqui, dúvida = só aviso
MAX_REVER = 40
MAX_AUTO = 100      # por rodada: regra errada não pode marcar a planilha inteira; o resto fica para o dia seguinte
AVISO_HABITE = "Achei só: %s. Faltam no pagamento: %s. Confira as três taxas antes de confirmar."
AVISO_BANCO = "Falta preencher a data de assinatura do contrato na venda."
AVISO_MESTRE = "O contrato não diz que é de empreita e o nome não bate com o mestre da obra. Confira de quem é."
AVISO_RUA = "O nome do arquivo diz outra rua. Confira se é mesmo desta obra."
AVISO_CERTIDAO = "Achei só a certidão da casa %s. Confira se já saíram as das outras casas."
FOLGA_VENDA = 5      # dias que o contrato pode ser mais antigo que a DATA DA VENDA
AVISO_ART_SEM_ARQUIVO = "Está paga, mas não achei a ART anexada na obra. Anexe no Mais Controle ou confira onde está."
AVISO_ART_SEM_PAGAMENTO = "Está anexada, mas não achei o pagamento. Confira se foi paga."
AVISO_NAO_LI = "O pagamento existe, mas não consegui ler os arquivos desta obra. Confira se o documento está anexado."
AVISO_CND = "Falta anexar na obra: %s."
AVISO_LOTE = "O pagamento ou arquivo cita só o lote %s. Falta o lote %s."
DO_CND = collections.OrderedDict((("cno", "CNO"), ("cnd", "CND"), ("memorial", "memorial de cálculo")))


def limpo(s) -> str:
    return " ".join(re.sub(r"[^A-Z0-9]+", " ", A.N(s)).split())


def chave(nome) -> tuple:
    """(endereço do lote, número da casa ou ''). "RB 24, QD 06 LT 26 - CASA 1" -> ("RB 24 QD 6 LT 26", "1")."""
    t = re.sub(r"\b0+(\d)", r"\1", limpo(nome))
    m = re.search(r"\b(?:CS|CASA) ?(\d+)\b.*$", t)
    return (t[:m.start()].strip(), m.group(1)) if m else (t, "")


def casa_no_texto(t) -> str:
    achou = set(re.findall(r"\b(?:(?:CS|CASA) ?|C)0*(\d+)\b", limpo(t)))      # 29/12: "... LT 35 C1.pdf" também diz a casa
    return achou.pop() if len(achou) == 1 else ""


#: aceita os erros de digitação que existem lá ("ART DE ACRECSIMO")
ACRESCIMO = r"\bACR[A-Z]*M[OA]\b"


def partes_do_cnd(nome) -> set:
    """Quais dos três papéis este arquivo traz: "CNO E CND - ..." traz dois. O "MEMORIAL CS1" é o descritivo da Caixa, não conta."""
    n = limpo(re.sub(r"\.[A-Za-z0-9]{1,5}$", "", str(nome)))
    if re.search(NAO_PRONTO, n) or re.search(r"\b(?:MUNICIPAL|ESTADUAL|FEDERAL|TRABALHISTA|IPTU|ISS(?:QN)?)\b", n):
        return set()
    return ({"memorial"} if re.search(r"\bMEMORIAL\b.*\b(?:CALC[A-Z]*|RECEITA)\b", n) else set()) | {x for x in ("cno", "cnd") if re.search(r"\b%s\b" % x.upper(), n)}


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
        return "art_acrescimo" if re.search(ACRESCIMO, d) else "art"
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
    if re.search(r"^(?:ART|RRT)\b", n):      # "DECLARACAO ART CS1" é outro papel (é da Caixa) e não começa por ART
        return "" if re.search(r"MEMBRAMENTO|SUBSTITUI|DEMOLI", n) else "art_acrescimo" if re.search(ACRESCIMO, n) else "art"
    if partes_do_cnd(nome):
        return "cnd"
    for item, padrao in (
            ("rcpm", r"\bRCPM\b"), ("entrega", r"\bTERMO DE ENTREGA\b"), ("contrato_cv", r"\bCONTRATO DE COMPRA E VENDA\b"),
            ("contrato_banco", r"\bCONTRATO\b.*\b(?:CAIXA|BANCO|ITAU|FINANCIAMENTO)\b"), ("uso_solo_emitido", r"\bUSO DO SOLO\b"),
            ("habite", r"\bHABITE ?SE\b"), ("alvara", r"\bALVARA\b"), ("issqn", r"\bISS(?:QN)?\b"), ("scpo", r"\bSCPO\b"), ("escritura", r"^ESCRITURA\b"), ("certidao_lote", r"\bCERTIDAO (?:DO |DE )?LOTE\b"),
            ("certidoes", r"\bCERTID(?:AO|OES)\b.*\b(?:MATRICULAS?|CS ?\d+|CASA ?\d+)\b|\bMATRICULAS? INDIVIDUA"), ("ret", r"\bRET\b")):
        if re.search(padrao, n):
            return item
    # 28/12 (Felipe: "se projeto anexado então está feito"): o arquitetônico da obra; o executivo costuma ser o modelo padrão da casa
    if re.search(r"^ARQ\b|\bARQUITET|^PROJETO (?:APROVADO|SIMPLIFICADO|ARQ)\b", n) and not re.search(r"\bEXECUTIVO\b|\bPADRAO\b|\bQUANTITATIVO\b", n):
        return "projeto"
    return ""


def numeros(t, marca) -> set:
    """Números da quadra ou do lote escritos no nome: "QD 01 LT 33 34 CS 2", LT -> {33, 34}; "LT40" -> {40}."""
    m = re.search(r"\b%s ?(\d.*?)(?=\b(?:QD|LT|CS|CASA)|$)" % marca, t)
    return {int(x) for x in re.findall(r"\d+", m.group(1))} if m else set()


def lotes(t) -> set:
    """Só números soltos: em "LT 08-11 B1" são o 8 e o 11."""
    m = re.search(r"\bLT ?(\d.*?)(?=\b(?:QD|LT|CS|CASA)|$)", limpo(t))
    return {int(x) for x in re.findall(r"\b(\d+)[A-C]?\b", m.group(1))} if m else set()


def de_outro_lote(nome, lote) -> bool:
    """Arquivo anexado na obra errada: o nome diz outra quadra ou outro lote."""
    n = limpo(nome)
    for marca in ("QD", "LT"):
        a, b = numeros(n, marca), numeros(lote, marca)
        if a and b and not a & b:
            return True
    return False


def outra_rua(nome, lote) -> bool:
    """29/12: "RCPM CS2 - TB 21 QD 49 LT 30" na obra TB 18 QD 49 LT 30. Mesma quadra e lote: pode ser só erro de digitação, então avisa."""
    rua = re.compile(r"\b([A-Z]{2,3}) ?0*(\d+) QD\b")
    a, b = rua.search(limpo(nome)), rua.match(lote)
    return bool(a and b and a.groups() != b.groups())


#: palavras do nome do contrato que não são nome de gente
DO_ENDERECO = {"RUA", "AV", "AVENIDA", "ESQ", "ESQUINA", "SETOR", "RES", "RESIDENCIAL", "DE", "DA", "DO", "DOS", "DAS", "E"}


def item_do_contrato(nome, lote) -> str:
    """Contratos da obra e da casa, pelos nomes usados no Mais Controle (levantados em 28/12):
    "CONTRATO DE COMPRA E VENDA ... CS 1", "CONTRATO TB 14 QD 43 LT 48 CS 01" (o do banco: só o endereço e a casa),
    "CONTRATO INVESTIDOR - ...", "CONTRATO EMPREITA - ..." e "CONTRATO FULANO - ..." (o do mestre)."""
    n = limpo(re.sub(r"\.[A-Za-z0-9]{1,5}$", "", str(nome)))
    if re.search(NAO_PRONTO, n) or "ADITIVO" in n or "CONTRATO SOCIAL" in n or not re.search(r"\bCONTRATO\b", n):
        return ""
    if re.search(r"\bCOMPRA (?:E )?VENDA\b", n):
        return "contrato_cv"
    if re.search(r"\bINVESTIDOR(?:A|ES)?\b", n):
        return "contrato_investidor"
    if re.search(r"\b(?:CAIXA|BANCO|ITAU|FINANCIAMENTO)\b", n):
        return "contrato_banco"
    if re.search(r"\b(?:EMPREITA|EMPREITEIRO|EMPREITADA|MESTRE)\b", n):
        return "contrato_mestre"
    casa = re.search(r"\b(?:CS|CASA) ?\d", n)
    m = re.match(r"CONTRATO\b(.*?)(?:\bQD ?\w*\d|$)", n)
    if not m:
        return ""
    da_obra = set(re.findall(r"[A-Z]+", lote))
    gente = [p for p in m.group(1).split() if p.isalpha() and len(p) > 2 and p not in da_obra and p not in DO_ENDERECO]
    if not gente:
        return "contrato_banco" if casa else ""
    return "contrato_mestre" if len(gente) > 1 and not casa else ""


def mestre_bate(mestre, nome) -> bool:
    """O contrato diz que é de empreita, ou traz o nome do mestre da obra (MATEUS e MATHEUS contam como o mesmo)."""
    n = limpo(nome)
    if re.search(r"\b(?:EMPREITA|EMPREITEIRO|EMPREITADA|MESTRE)\b", n):
        return True
    m = limpo(mestre).split()
    return bool(m) and any(difflib.SequenceMatcher(None, m[0], p).ratio() >= 0.85 for p in n.split())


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
            if de_outro_lote(a.get("nome"), lote):
                continue
            nome = limpo(a.get("nome"))
            item = "distrato" if re.search(r"\bDISTRATO\b", nome) else item_do_contrato(a["nome"], lote) if re.search(r"\bCONTRATO\b", nome) else item_do_arquivo(a.get("nome"))
            for item in ([item, "escritura_assinada"] if item == "escritura" else [item] if item else []):
                out.append((lote, casa_no_texto(a["nome"]), item, "a%s" % a["f"], a.get("data") or a.get("visto") or "", a.get("pasta") or "", a["nome"]))
    return sorted(out, key=lambda x: (x[4] or "9999", x[3]))


def br(dia) -> str:
    return "%s/%s/%s" % (dia[8:10], dia[5:7], dia[:4]) if dia else ""


def aviso_do_contrato(pag, casa, dia, distratos) -> str:
    """O lote guarda os contratos de todos os compradores que a casa já teve: só vale o da venda de agora."""
    if any(c in ("", casa) and (not d or not dia or d >= dia) for c, d in distratos):
        return "Há um distrato anexado depois deste contrato. Confira se é o da venda de agora e dê a baixa na planilha."
    if not dia or dia < (dt.date.fromisoformat(pag["venda"]) - dt.timedelta(days=FOLGA_VENDA)).isoformat():
        return "O arquivo é mais antigo que a data da venda. Confira se é o contrato do comprador de agora e dê a baixa na planilha."
    return ""


def so_um_lote(lote, textos) -> str:
    """29/12: obra de dois lotes (RPB 24 QD 26A LT 01/2) e só o LT 02 pago. Texto que não cita lote vale para a obra toda."""
    todos, citados = lotes(lote), [lotes(t) for t in textos]
    if len(todos) < 2 or not all(citados):
        return ""
    tem = set().union(*citados) & todos
    junta = lambda x: " e ".join(str(n) for n in sorted(x))
    return AVISO_LOTE % (junta(tem), junta(todos - tem)) if tem and tem != todos else ""


def montar(linhas, pags, arqs, lidas=None) -> tuple:
    """lidas = lotes com os arquivos lidos (None = todos)."""
    distratos = collections.defaultdict(list)
    for x in arqs:
        if x[2] == "distrato":
            distratos[x[0]].append((x[1], x[4]))
    arqs = [x for x in arqs if x[2] != "distrato"]
    docs, vendas = collections.defaultdict(list), collections.defaultdict(list)
    for x in linhas:
        (docs if x["b"] == "documentos" else vendas)[chave(x["nome"])[0]].append(x)
    por = collections.OrderedDict()
    com_certidao = collections.defaultdict(set)
    for x in arqs:
        if x[2] == "certidoes":
            com_certidao[x[0]].add(x[1])
    partes = collections.defaultdict(set)
    for x in arqs:
        if x[2] == "cnd":
            partes[x[0]] |= partes_do_cnd(x[6])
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
        abertas = [p for p in paginas if item in p["abertos"] or item in (p.get("feitas") or [])]      # feitas = o robô marcou e ninguém confirmou
        falta_lote = "" if de_venda else so_um_lote(lote, [x[5] for x in provas])
        origens = {x[0] for x in provas}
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
            if item in ("contrato_cv", "contrato_banco") and not so_aviso:
                if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", str(pag.get("venda") or "")):
                    n["contrato_sem_venda"] += 1      # casa sem venda agora: o contrato é de um comprador que saiu
                    continue
                aviso = aviso_do_contrato(pag, casa, dia, distratos[lote])
                so_aviso = bool(aviso)
                if item == "contrato_banco" and not aviso:
                    aviso = AVISO_BANCO
            elif item == "contrato_mestre" and not mestre_bate(pag.get("mestre"), texto):
                aviso = AVISO_MESTRE
            cont[pag["id"]] += 1
            if item == "habite_taxas":
                tem = taxas[lote]
                falta = [x for x in ("número oficial", "habite-se", "vistoria") if x not in tem]
                aviso = AVISO_HABITE % (", ".join(sorted(tem)) or "uma taxa", ", ".join(falta)) if falta else ""
            elif item == "cnd":
                falta = [v for k, v in DO_CND.items() if k not in partes[lote]]
                nao_li = lidas is not None and lote not in lidas
                aviso = AVISO_NAO_LI if nao_li else AVISO_CND % ", ".join(falta) if falta else ""
            elif item in ("art", "art_acrescimo") and "arquivo" not in origens:
                aviso = AVISO_ART_SEM_ARQUIVO if lidas is None or lote in lidas else AVISO_NAO_LI
            elif item in ("art", "art_acrescimo") and "pagamento" not in origens:
                aviso = AVISO_ART_SEM_PAGAMENTO
            elif item == "escritura":
                aviso = "Confira se é a escritura já registrada."
            elif item == "certidoes" and casa and "" not in com_certidao[lote] and len(com_certidao[lote]) < max(2, len(vendas.get(lote) or [])):
                aviso = AVISO_CERTIDAO % " e ".join(sorted(com_certidao[lote]))
            if falta_lote and (not aviso or item in RESSALVA_LEVE):
                aviso, so_aviso = falta_lote, item in RESSALVA_LEVE
            if origem == "arquivo" and not so_aviso and outra_rua(texto, lote):
                aviso, so_aviso = AVISO_RUA, item in RESSALVA_LEVE
            quando = br(dia)
            prova = ("Pagamento de \"%s\" (%s) em %s, no Mais Controle." % (texto[:120] or "sem descrição", grupo[:70], quando) if origem == "pagamento"
                     else "Arquivo \"%s\" na pasta %s%s, no Mais Controle." % (texto[:140], grupo[:60] or "Arquivos", ", de " + quando if quando else ""))
            fatos.append({"pagina": pag["id"], "item": item, "ref": ref, "origem": origem, "data": dia or None, "prova": prova, "aviso": aviso, "so_aviso": so_aviso})
            n[item] += 1
    return fatos, n


def a_rever(linhas, fatos) -> list:
    """O que o robô marcou SIM e hoje só tem prova com dúvida. Sem prova nenhuma não mexe (a leitura pode ter falhado)."""
    feitas = {(p["id"], i) for p in linhas for i in p.get("feitas") or []}
    por = collections.defaultdict(list)
    for f in fatos:
        if (f["pagina"], f["item"]) in feitas:
            por[(f["pagina"], f["item"])].append(f)
    limpa = lambda f: not f["so_aviso"] and (not f["aviso"] or f["item"] in RESSALVA_LEVE)
    return [{"pagina": k[0], "item": k[1], "aviso": v[0]["aviso"]} for k, v in por.items()
            if not any(limpa(f) for f in v) and not any(f["aviso"] == AVISO_NAO_LI for f in v)]


def rever(portal, lista) -> tuple:
    """(voltaram a esperar, falhas). Poucas por vez, como no aplicar."""
    voltaram = falhas = 0
    for i in range(0, len(lista), 3):
        r = portal._pedir("POST", "baixas", {"op": "rever", "lista": lista[i:i + 3]})
        voltaram += int(r.get("voltaram") or 0)
        falhas += int(r.get("falhas") or 0)
    return voltaram, falhas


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
        fatos, n = montar(linhas, pagamentos(aud), arquivos(indice), {chave(o.get("nome"))[0] for o in indice.values()})
        if len(fatos) > MAX_FATOS:
            print("baixas para validar: %d é demais, alguma regra está errada; nada mudou" % len(fatos))
            return 1
        r = portal._pedir("POST", "baixas", {"op": "receber", "fatos": fatos})
        print("baixas para validar em %s: %s" % (dt.date.today().isoformat(), ", ".join("%s %s" % (k, r.get(k)) for k in ("recebidas", "novas", "retiradas"))))
        print("por tipo: " + ", ".join("%s %d" % x for x in sorted(n.items())))
        if not r.get("ok"):
            return 1
        lista = a_rever(linhas, fatos)
        if len(lista) > MAX_REVER:      # tanta coisa de uma vez é regra ou leitura errada, não dúvida
            print("rever: %d é demais; nada voltou" % len(lista))
            return 1
        voltaram, erros = rever(portal, lista)
        print("voltaram a esperar o responsável: %d, falhas %d" % (voltaram, erros))
        feitas, sem_data, falhas, restam = aplicar(portal)
        print("marcadas SIM: %d (sem data %d), falhas %d, ficaram para a próxima %d" % (feitas, sem_data, falhas, restam))
        return 1 if falhas or erros else 0
    except Exception as e:      # noqa: BLE001 — a mensagem pode ter link ou nome
        extra = " " + str(e)[:60] if type(e).__name__ == "ErroPortal" else ""
        print("baixas para validar: falhou (%s%s)" % (type(e).__name__, extra))
        return 1


if __name__ == "__main__":
    sys.exit(main())
