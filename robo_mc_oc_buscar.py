#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
robo_mc_oc_buscar.py — PORTAL-MORAIS (16/12/2026) · Conferência OC × NF: a OC pelo número, lida no Mais Controle.

Pedido do Morais (16/12): "tem como colocar pra ela só digitar o numero da oc e vc buscar a oc no mais controle? ela só
anexar a nf?". A tela da Conferência (CONFER-NCIA-COMPRAS) pede ao portal (confNfOcBuscar, PORTAL-API migration 0111);
o portal põe um pedido "mc-oc" na FILA ROBÔ e o servidor/robo_fila.py roda este script:

    python robo_mc_oc_buscar.py --busca <id da busca> --numero <nº da OC>

1. acha a OC pelo número na lista de Compras › Ordem de Compra (o mesmo pedido que a tela faz, copiado como o
   robo_mc_ocs.py faz: primeiro com o número na busca da tela; se não der, as OC_BUSCA_PAGINAS páginas mais recentes);
   teto de OC_BUSCA_PRAZO_S (100 s) para tudo: passou, devolve DEMOROU e a tela pede o PDF (a fila não fica presa);
2. abre a OC (#/purchase-order/edit/<id>) e guarda as respostas que a própria tela recebe do Mais Controle;
3. monta a OC no formato da leitura por IA da conferência (itens com código, descrição, unidade, quantidade, valor
   unitário e total; fornecedor, CNPJ, obra, totais). Sem itens nas respostas, lê a tabela da tela;
4. devolve ao portal (POST /api/servico/base/conf-oc, token de serviço dos robôs, o mesmo da fila).

SÓ LÊ o Mais Controle: nenhum clique de salvar, nenhum PUT/POST no ERP (o fetch da lista é a consulta da tela).
Junto vai a "estrutura": só os NOMES dos campos das respostas (nunca valores), para acertar o robô se o MC mudar.
A última linha impressa (vai para a fila e o log público) não tem nome, CNPJ nem valores.
"""
from __future__ import annotations

import argparse
import json
import re
import sys
import time

import robo_mc_ocs as OCS

import os
import threading

MAX_PAGINAS_BUSCA = 2      # com o número na busca da tela, a OC está na 1ª página
#: 16/12 tarde: a 1ª versão lia 400 dias de OCs e levou 7 e 22 min, segurando a fila (prévias de comissão esperando).
#: Agora: só as páginas mais recentes da lista e um TETO para a busca inteira. Passou do teto, devolve DEMOROU e a tela
#: pede o PDF da OC. A fila fica livre.
MAX_PAGINAS_LISTA = int(os.environ.get("OC_BUSCA_PAGINAS") or 6)
PRAZO_S = int(os.environ.get("OC_BUSCA_PRAZO_S") or 100)
ESPERA_TELA_S = 20
_INICIO = time.monotonic()
TEMPOS: dict = {}


def _resta() -> float:
    return PRAZO_S - (time.monotonic() - _INICIO)


def _marca(nome: str) -> None:
    TEMPOS[nome] = round(time.monotonic() - _INICIO, 1)

_QTD = re.compile(r"^(quantity|amount|qty|quantidade|qtd|purchasedAmount|purchaseAmount|orderedAmount|requestedQuantity|"
                  r"quantityPurchased|purchasedQuantity|itemAmount)$", re.I)
_PRECO = re.compile(r"unit(ary)?_?(value|price|cost)|^(price|preco|pre[cç]o|valorUnitario|valor_unitario|unitValue|"
                    r"pricePurchased|purchasedPrice|purchasePrice|priceQuoted)$", re.I)
_TOTAL = re.compile(r"^(total|totalValue|totalPrice|totalAmount|valorTotal|valor_total|subtotal|subTotal|netValue|"
                    r"totalItemValue|itemTotal|amountValue)$", re.I)
_DESCONTO = re.compile(r"^(discount|discountValue|desconto|valorDesconto)$", re.I)
_IPI = re.compile(r"^(ipi|ipiValue|valorIpi|ipi_value)$", re.I)
_NOME = ("description", "name", "descricao", "nome", "title")
_CODIGO = ("code", "codigo", "sku", "externalCode", "internalCode", "reference")
_DONO_DO_NOME = re.compile(r"item|product|produto|input|insumo|material|service|servico|origin", re.I)
_UNIDADE = re.compile(r"^(unit|unidade|unitOfMeasure|unitOfMeasurement|measureUnit|measurementUnit|unitMeasure|um)$", re.I)
_CNPJ = re.compile(r"cnpj|cpfcnpj|document|federal|taxid|inscri", re.I)
_TOTAL_OC = re.compile(r"^(total|totalValue|totalAmount|orderValue|totalOrderValue|value|valorTotal|grandTotal|netTotal)$", re.I)
_TOTAL_PROD = re.compile(r"^(productsValue|totalProducts|itemsValue|totalItems|subtotal|subTotal|valorProdutos)$", re.I)
_FRETE = re.compile(r"^(freight|freightValue|freightPrice|frete|shipping|shippingValue|valorFrete)$", re.I)
_DATA = ("creationDate", "createdAt", "issueDate", "emissionDate", "date", "orderDate")


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


def _num(v):
    if isinstance(v, bool) or v is None:
        return None
    if isinstance(v, (int, float)):
        return float(v)
    if isinstance(v, dict):
        for k in ("value", "amount", "valor"):
            if isinstance(v.get(k), (int, float)) and not isinstance(v.get(k), bool):
                return float(v[k])
        return None
    s = str(v).strip().replace("R$", "").strip()
    if not s:
        return None
    if re.fullmatch(r"-?\d+(\.\d+)?", s):
        return float(s)
    s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def _txt(v) -> str:
    if isinstance(v, str):
        return v.strip()
    if isinstance(v, (int, float)) and not isinstance(v, bool):
        return str(int(v)) if float(v).is_integer() else str(v)
    return ""


def _campo(d: dict, rx) -> object:
    for k, v in d.items():
        if rx.search(k) and _num(v) is not None:
            return v
    return None


def nome_do_item(d: dict, prof: int = 0) -> tuple[str, str]:
    """(descrição, código) do item: direto no objeto ou no objeto do insumo/produto (originItem, product, input...)."""
    desc = next((d[k].strip() for k in _NOME if isinstance(d.get(k), str) and d[k].strip()), "")
    cod = next((_txt(d[k]) for k in _CODIGO if _txt(d.get(k))), "")
    if prof < 2:
        for k, v in d.items():
            if isinstance(v, dict) and _DONO_DO_NOME.search(k):
                d2, c2 = nome_do_item(v, prof + 1)
                # o nome do insumo é melhor que uma "descrição" genérica do item da OC; o código do insumo também
                desc = d2 or desc
                cod = c2 or cod
    return desc, cod


def unidade_do_item(d: dict, prof: int = 0) -> str:
    for k, v in d.items():
        if _UNIDADE.search(k):
            if isinstance(v, str) and v.strip():
                return v.strip()
            if isinstance(v, dict):
                for kk in ("symbol", "abbreviation", "initials", "acronym", "sigla", "code", "name"):
                    if isinstance(v.get(kk), str) and v[kk].strip():
                        return v[kk].strip()
    if prof < 2:
        for k, v in d.items():
            if isinstance(v, dict) and _DONO_DO_NOME.search(k):
                u = unidade_do_item(v, prof + 1)
                if u:
                    return u
    return ""


def parece_item(d: dict) -> bool:
    """Linha de OC: quantidade + (valor unitário ou total) + nome. Item de solicitação (sem preço) não entra."""
    if not isinstance(d, dict):
        return False
    q = _campo(d, _QTD)
    if q is None:
        return False
    if _campo(d, _PRECO) is None and _campo(d, _TOTAL) is None:
        return False
    return bool(nome_do_item(d)[0])


def item_do_no(d: dict) -> dict:
    desc, cod = nome_do_item(d)
    q, vu, vt = _num(_campo(d, _QTD)), _num(_campo(d, _PRECO)), _num(_campo(d, _TOTAL))
    if vt is None and q is not None and vu is not None:
        vt = round(q * vu, 2)
    if vu is None and vt is not None and q:
        vu = vt / q
    return {"codigo": cod or None, "descricao": desc, "unidade": unidade_do_item(d) or None, "quantidade": q,
            "valor_unitario": vu, "valor_total": vt, "valor_desconto": _num(_campo(d, _DESCONTO)),
            "valor_ipi": _num(_campo(d, _IPI))}


def achar_itens(respostas: list) -> list:
    """Todos os itens de OC nas respostas da tela (em qualquer profundidade), sem repetir (pelo id ou pelo conteúdo).
    Fica a LISTA que tem mais itens: a tela às vezes pede a OC duas vezes, e um resumo não pode virar item a mais."""
    grupos = []

    def andar(x, prof=0):
        if prof > 8:
            return
        if isinstance(x, list):
            achados = [it for it in x if parece_item(it)]
            if achados:
                grupos.append(achados)
            for it in x:
                if not parece_item(it):
                    andar(it, prof + 1)
                else:
                    for v in it.values():
                        if isinstance(v, (list, dict)):
                            andar(v, prof + 1)
        elif isinstance(x, dict):
            for v in x.values():
                if isinstance(v, (list, dict)):
                    andar(v, prof + 1)

    for r in respostas:
        andar(r)
    if not grupos:
        return []
    # itens espalhados por centro de custo: junta os grupos que vêm da mesma resposta... simplificando: junta todos,
    # sem repetir pelo id; se não houver id, pelo conteúdo
    vistos, out = set(), []
    for g in sorted(grupos, key=len, reverse=True):
        for it in g:
            chave = ("id", str(it.get("id"))) if it.get("id") not in (None, "") else ("c", json.dumps(item_do_no(it), sort_keys=True))
            if chave in vistos:
                continue
            vistos.add(chave)
            out.append(item_do_no(it))
    return out


def achar_oc_no_json(respostas: list, numero: str) -> dict | None:
    """O objeto da OC (number == nº) com mais campos, em qualquer resposta."""
    melhor = None

    def andar(x, prof=0):
        nonlocal melhor
        if prof > 8:
            return
        if isinstance(x, dict):
            n = x.get("number", x.get("numero", x.get("code")))
            if n is not None and _txt(n).lstrip("0") == numero and (melhor is None or len(x) > len(melhor)):
                melhor = x
            for v in x.values():
                if isinstance(v, (list, dict)):
                    andar(v, prof + 1)
        elif isinstance(x, list):
            for v in x:
                andar(v, prof + 1)

    for r in respostas:
        andar(r)
    return melhor


def cnpj_em(x, prof: int = 0) -> str:
    if prof > 3 or not isinstance(x, dict):
        return ""
    for k, v in x.items():
        if _CNPJ.search(k) and isinstance(v, (str, int)) and len(re.sub(r"\D", "", str(v))) in (11, 14):
            return str(v)
    for v in x.values():
        if isinstance(v, dict):
            c = cnpj_em(v, prof + 1)
            if c:
                return c
    return ""


def cabecalho(oc: dict | None, no_lista: dict | None) -> dict:
    """Fornecedor, CNPJ, obra, data e totais: do objeto da OC (detalhe) e, no que faltar, do nó da lista."""
    out = {"fornecedor_nome": None, "fornecedor_cnpj": None, "obra_ou_destino": None, "data_emissao": None,
           "comprador_nome": None, "totais": {}}
    for fonte in (oc, no_lista):
        if not isinstance(fonte, dict):
            continue
        resumo = OCS.oc_do_no(fonte)
        out["fornecedor_nome"] = out["fornecedor_nome"] or resumo.get("fornecedor") or None
        out["obra_ou_destino"] = out["obra_ou_destino"] or resumo.get("obra") or None
        if not out["fornecedor_cnpj"]:
            for k, v in fonte.items():
                if OCS._CH_FORN.search(k) and isinstance(v, dict):
                    out["fornecedor_cnpj"] = cnpj_em(v) or None
                    if out["fornecedor_cnpj"]:
                        break
        if not out["data_emissao"]:
            d = next((str(fonte[k])[:10] for k in _DATA if fonte.get(k)), "")
            if re.match(r"^\d{4}-\d\d-\d\d$", d):
                out["data_emissao"] = "/".join(reversed(d.split("-")))
        if not out["comprador_nome"]:
            for k, v in fonte.items():
                if re.search(r"company|empresa|buyer|comprador", k, re.I) and not OCS._CH_FORN.search(k):
                    n = OCS._nome(v)
                    if n:
                        out["comprador_nome"] = n
                        break
        t = out["totais"]
        if t.get("valor_total") is None:
            t["valor_total"] = _num(_campo(fonte, _TOTAL_OC))
        if t.get("valor_produtos") is None:
            t["valor_produtos"] = _num(_campo(fonte, _TOTAL_PROD))
        if t.get("frete") is None:
            t["frete"] = _num(_campo(fonte, _FRETE))
        if t.get("desconto") is None:
            t["desconto"] = _num(_campo(fonte, _DESCONTO))
    return out


# ------------------------------------------------------------------ tabela da tela (sem itens nas respostas)
def itens_da_tabela(tabela: dict | None) -> list:
    if not tabela or not tabela.get("cab"):
        return []
    cab = [OCS.N(c) for c in tabela["cab"]]

    def col(*padroes):
        for i, c in enumerate(cab):
            if any(re.search(p, c) for p in padroes):
                return i
        return None
    i_desc = col(r"DESCRI", r"INSUMO", r"PRODUTO", r"^ITEM$", r"MATERIAL")
    i_cod = col(r"COD")
    i_un = col(r"^UN", r"UNID", r"MEDIDA")
    i_q = col(r"QTD", r"QUANT")
    i_vu = col(r"UNIT", r"PRECO", r"VALOR UN")
    i_vt = col(r"TOTAL")
    if i_desc is None or i_q is None or (i_vu is None and i_vt is None):
        return []
    out = []
    for ln in tabela.get("linhas") or []:
        cel = ln.get("cel") if isinstance(ln, dict) else ln
        if not isinstance(cel, list):
            continue
        pega = lambda i: cel[i] if i is not None and i < len(cel) else ""   # noqa: E731
        desc = str(pega(i_desc)).strip()
        q = _num(pega(i_q))
        if not desc or q is None:
            continue
        vu, vt = _num(pega(i_vu)), _num(pega(i_vt))
        if vt is None and vu is not None:
            vt = round(q * vu, 2)
        if vu is None and vt is not None and q:
            vu = vt / q
        out.append({"codigo": str(pega(i_cod)).strip() or None, "descricao": desc, "unidade": str(pega(i_un)).strip() or None,
                    "quantidade": q, "valor_unitario": vu, "valor_total": vt, "valor_desconto": None, "valor_ipi": None})
    return out


# ------------------------------------------------------------------ estrutura (só nomes, nunca valores)
def esqueleto(x, prof: int = 0):
    if prof > 9:
        return "…"
    if isinstance(x, dict):
        return {str(k)[:60]: esqueleto(v, prof + 1) for k, v in list(x.items())[:60]}
    if isinstance(x, list):
        return [esqueleto(x[0], prof + 1)] if x else []
    if isinstance(x, bool):
        return "bool"
    if isinstance(x, (int, float)):
        return "num"
    if x is None:
        return "null"
    return "txt"


def montar_doc(numero: str, respostas: list, no_lista: dict | None, tabela: dict | None) -> tuple[dict | None, str]:
    itens = achar_itens(respostas)
    fonte = "respostas"
    if not itens:
        itens, fonte = itens_da_tabela(tabela), "tabela"
    if not itens:
        return None, "OC_SEM_ITENS"
    oc = achar_oc_no_json(respostas, numero)
    cab = cabecalho(oc, no_lista)
    soma = round(sum(i["valor_total"] or 0 for i in itens), 2)
    totais = cab.pop("totais")
    if totais.get("valor_produtos") is None:
        totais["valor_produtos"] = soma
    alertas = ["OC lida no Mais Controle pelo robô (%s)" % fonte]
    return dict(cab, numero=numero, itens=itens, totais=totais, alertas=alertas), ""


# ------------------------------------------------------------------ Mais Controle (só leitura)
VARS_LISTA: dict = {}      # as variáveis que a tela usou na lista (só os nomes vão para a estrutura)
DIAS_BUSCA = int(os.environ.get("OC_BUSCA_DIAS") or 180)   # a tela filtra por data (às vezes só o mês): alarga


def alargar_datas(v: dict, hoje=None, dias: int = DIAS_BUSCA) -> dict:
    """As variáveis da lista com a faixa de datas da tela alargada para os últimos `dias` (até amanhã).
    16/12: a OC 10030 não foi achada porque a tela manda startDate/endDate curtos e o robô usava a faixa dela."""
    import datetime as dt
    hoje = hoje or dt.date.today()
    ini, fim = hoje - dt.timedelta(days=dias), hoje + dt.timedelta(days=1)
    v = json.loads(json.dumps(v))
    esp = v.get("specification") if isinstance(v.get("specification"), dict) else None
    if esp is not None:
        for k in list(esp):
            if re.search(r"daterange|creationdate", k, re.I) and isinstance(esp[k], dict):
                esp[k] = {"start": OCS._com_data(esp[k].get("start"), ini), "end": OCS._com_data(esp[k].get("end"), fim)}
        if esp.get("startDate"):
            esp["startDate"] = OCS._com_data(esp["startDate"], ini)
        if esp.get("endDate"):
            esp["endDate"] = OCS._com_data(esp["endDate"], fim)
    if "after" in v:
        v["after"] = None
    return v


def _pedir_pagina(aba, visto: dict, v: dict):
    """(nós, pageInfo, visto) de uma página. Páginas de 40 quando o MC aceita (a tela usa 10); PAGINATION_MAX_ITEMS
    desce pela metade até 10. Erro → ([], {}, visto)."""
    for _ in range(4):
        st, txt = aba.fetch("POST", visto["url"], visto["cab"], {"query": visto["query"], "variables": v})
        if st >= 300:
            return [], {}, visto
        j = json.loads(txt or "{}")
        if j.get("errors"):
            if "PAGINATION_MAX_ITEMS" in str(j["errors"]):
                if isinstance(v.get("first"), int) and v["first"] > 10:
                    v["first"] = max(10, v["first"] // 2)
                    continue
                m = re.search(r"\bfirst:\s*(\d+)", visto["query"])
                if m and int(m.group(1)) > 10:
                    novo = max(10, int(m.group(1)) // 2)
                    visto = dict(visto, query=visto["query"][:m.start(1)] + str(novo) + visto["query"][m.end(1):])
                    continue
            return [], {}, visto
        nos, info = OCS._lista_da_resposta(j)
        return nos, info, visto
    return [], {}, visto


def achar_no_da_oc(aba, numero: str) -> dict | None:
    """O nó da lista com esse número: 1º com o número na busca da tela; senão, as páginas mais recentes da lista.
    Nos dois casos com a faixa de datas alargada (DIAS_BUSCA) e páginas maiores."""
    alvo = int(numero)
    visto = OCS.capturar_lista(aba)
    _marca("lista")
    if visto["tipo"] != "graphql":
        return None                                   # lista por REST: sem busca rápida (a tela pede o PDF)
    if "$first" not in visto["query"]:
        visto = dict(visto, query=re.sub(r"\bfirst:\s*\d+", "first: 40", visto["query"], count=1))
    base = alargar_datas(visto["vars"])
    VARS_LISTA.clear()
    VARS_LISTA.update(visto["vars"])
    if "$first" in visto["query"]:
        base["first"] = 40
    esp = base.get("specification") if isinstance(base.get("specification"), dict) else None
    chaves = [k for k in ("keyword", "search", "text", "number", "searchText") if esp is not None and k in esp]
    for k in chaves:
        v2 = json.loads(json.dumps(base))
        v2["specification"][k] = int(numero) if k == "number" else numero
        for _ in range(MAX_PAGINAS_BUSCA):
            nos, info, visto = _pedir_pagina(aba, visto, v2)
            for no in nos:
                if isinstance(no, dict) and OCS.oc_do_no(no)["numero"] == alvo:
                    return no
            if not info.get("hasNextPage") or not info.get("endCursor"):
                break
            v2["after"] = info["endCursor"]
    _marca("busca")
    # as páginas mais recentes da lista (a OC que a Ana confere é recente)
    v = json.loads(json.dumps(base))
    for k in ("keyword", "search", "text", "searchText"):
        if esp is not None:
            v["specification"].pop(k, None)
    for _ in range(MAX_PAGINAS_LISTA):
        if _resta() < 30:
            break
        nos, info, visto = _pedir_pagina(aba, visto, v)
        for no in nos:
            if isinstance(no, dict) and OCS.oc_do_no(no)["numero"] == alvo:
                return no
        if not info.get("hasNextPage") or not info.get("endCursor"):
            break
        v["after"] = info["endCursor"]
    _marca("paginas")
    return None


def ler_detalhe(aba, oc_id: str) -> tuple[list, list, dict | None]:
    """Abre a OC e guarda as respostas JSON que a tela recebe (MC e GraphQL de Compras). Também lê a tabela da tela."""
    page = aba._page
    respostas, estrutura = [], []

    def ouvir(resp):
        try:
            rq = resp.request
            if rq.resource_type not in ("xhr", "fetch"):
                return
            h = OCS._host_de(rq.url)
            if "maiscontroleerp.com.br" not in h and "execute-api" not in h:
                return
            if resp.status >= 300 or "json" not in (resp.headers.get("content-type") or ""):
                return
            j = resp.json()
            respostas.append(j)
            if len(estrutura) < 25:
                estrutura.append({"pedido": OCS._resumo_pedido(rq.method, rq.url, rq.post_data or ""), "chaves": esqueleto(j)})
        except Exception:
            pass

    page.context.on("response", ouvir)
    try:
        page.evaluate("() => { location.hash = '#/home' }")
        page.wait_for_timeout(1200)
        page.evaluate("h => { location.hash = h }", "#/purchase-order/edit/%s" % oc_id)
        limite = time.monotonic() + max(5, min(ESPERA_TELA_S, _resta() - 8))
        while time.monotonic() < limite:
            page.wait_for_timeout(500)
            try:
                if page.get_by_text(re.compile(r"Fornecedor", re.I)).count() and achar_itens(respostas):
                    break
            except Exception:
                pass
        page.wait_for_timeout(1500)        # o resto dos pedidos da tela (itens por centro de custo, totais)
        try:
            from robo_mc_comum import ler_tabela
            tabela = ler_tabela(page)
        except Exception:
            tabela = None
    finally:
        try:
            page.context.remove_listener("response", ouvir)
        except Exception:
            pass
    return respostas, estrutura, tabela


def devolver(busca: int, corpo: dict) -> bool:
    import notion_portal
    try:
        r = notion_portal.Portal()._pedir("POST", "conf-oc", dict(corpo, id=busca))
        return bool(r.get("ok")) or r.get("situacao") in ("FEITO", "ERRO")
    except Exception as e:      # noqa: BLE001
        log("não consegui devolver ao portal: %s" % str(e)[:160])
        return False


def buscar(busca: int, numero: str) -> dict:
    from venda.mc.porteiro import AbaPorteiro, PorteiroErro
    try:
        aba = AbaPorteiro.abrir(espera=30)
    except PorteiroErro as e:
        log(str(e))
        return {"ok": False, "erro": "PORTEIRO_FORA"}
    try:
        _marca("aba")
        no = achar_no_da_oc(aba, numero)
        _marca("achou")
        if not no:
            return {"ok": False, "erro": "OC_NAO_ACHADA", "estrutura": [{"pedido": "tempos", "chaves": dict(TEMPOS)},
                                                                       {"pedido": "tela pediu", "chaves": list(OCS.VISTOS_TELA)[:30]},
                                                                       {"pedido": "variaveis da lista", "chaves": esqueleto(VARS_LISTA)}]}
        respostas, estrutura, tabela = ler_detalhe(aba, str(no.get("id") or ""))
        _marca("detalhe")
        estrutura.insert(0, {"pedido": "tempos", "chaves": dict(TEMPOS)})
        estrutura.insert(0, {"pedido": "lista", "chaves": esqueleto(no)})
        if tabela and tabela.get("cab"):
            estrutura.append({"pedido": "tabela da tela", "chaves": [str(c)[:40] for c in tabela["cab"]][:30]})
        doc, erro = montar_doc(numero, [no] + respostas, no, tabela)
        if not doc:
            return {"ok": False, "erro": erro, "estrutura": estrutura}
        return {"ok": True, "doc": doc, "estrutura": estrutura}
    except Exception as e:      # noqa: BLE001
        log("falhou: %s: %s" % (type(e).__name__, str(e)[:200]))
        return {"ok": False, "erro": "FALHOU_" + type(e).__name__[:30]}
    finally:
        try:
            aba.fechar()
        except Exception:
            pass


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--busca", type=int, required=True)
    ap.add_argument("--numero", required=True)
    a = ap.parse_args(argv)
    numero = re.sub(r"\D", "", a.numero).lstrip("0")
    if not numero or len(numero) > 12 or a.busca <= 0:
        print(json.dumps({"situacao": "ERRO", "codigo": "PEDIDO_INVALIDO"}))
        return 1
    # teto da busca inteira: passou, avisa o portal (a tela pede o PDF) e sai, para não segurar a fila
    def estourou():
        devolver(a.busca, {"ok": False, "erro": "DEMOROU", "estrutura": [{"pedido": "tempos", "chaves": dict(TEMPOS)}]})
        print(json.dumps({"situacao": "ERRO", "codigo": "DEMOROU", "itens": 0, "devolvido": True}), flush=True)
        os._exit(0)
    vigia = threading.Timer(PRAZO_S, estourou)
    vigia.daemon = True
    vigia.start()
    r = buscar(a.busca, numero)
    vigia.cancel()
    entregue = devolver(a.busca, r)
    resumo = {"situacao": "FEITO" if r.get("ok") else "ERRO", "codigo": r.get("erro") or "OK",
              "itens": len((r.get("doc") or {}).get("itens") or []), "devolvido": entregue}
    print(json.dumps(resumo))
    return 0 if entregue else 1


if __name__ == "__main__":
    sys.exit(main())
