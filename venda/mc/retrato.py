# -*- coding: utf-8 -*-
"""Retrato da venda do condomínio para a antecipação (spec v2, 31/10/2026).
`normalizar` é PURA (sem rede). `main`, `gravar_pagina` e `atualizar_todas` falam com o Notion e o ERP
(só LEEM o ERP); os imports de rede ficam dentro delas. O portal faz a conta em cima deste retrato
(venda/Antecipacao.js)."""
from . import regras as R
from . import distrato as D

OBRA = "CONDOMÍNIO RESERVA DOS IPÊS"
TABELA_PRE, TABELA_POS = "INCC-M", "IPCA + 1% a.m."


class ForaDoCondominio(ValueError):
    pass


def _tipo(p: dict) -> str:
    rd = p.get("readjustmentDetail") or {}
    t = (rd.get("type") or {}).get("id")
    tab = ((rd.get("table") or {}).get("name") or "").strip()
    if t == R.TIPO_SINAL:
        return "sinal"
    if t == R.TIPO_ENTRADA:
        return "entrada"
    if t in (R.TIPO_FGTS, R.TIPO_FINANCIAMENTO):
        return "terceiros"
    if t in (R.TIPO_INTERMEDIARIA, R.TIPO_CHAVES):
        return "balao"
    if t == R.TIPO_PARCELA:
        return "pos" if tab == TABELA_POS else "pre" if tab == TABELA_PRE else "outro"
    return "outro"


def _aberto(p: dict, valor: float) -> float:
    """Saldo em aberto da parcela (09/11/2026, financeiro por unidade)."""
    if p.get("received"):
        return 0.0
    pend = p.get("pendingValue")
    if pend is None:
        return round(max(valor - D._f(p.get("sumOfReceivedValues")), 0.0), 2)
    return round(max(D._f(pend), 0.0), 2)


def _recebido(p: dict, valor: float) -> float:
    """Dinheiro que entrou na parcela, pelo resumo do ERP. Baixa marcada sem o resumo do ERP conta o valor da parcela."""
    soma = D._f(p.get("sumOfReceivedValues"))
    if soma <= 0:
        soma = sum(D._f(r.get("receivedValue") or r.get("value")) for r in p.get("receipts") or [])
    if soma <= 0 and p.get("received"):
        soma = valor
    return round(soma, 2)


def _recibos(p: dict) -> list:
    """[[data, valor]] de cada recebimento com valor (11/11/2026, análise do condomínio), na ordem da data. Mesma ordem
    de campos de recebimentos.data_do_recibo; o retrato não importa recebimentos, que puxa o erp."""
    out = []
    for r in p.get("receipts") or []:
        valor = D._f(r.get("receivedValue") or r.get("value"))
        if valor > 0:
            out.append([str(r.get("receivingDate") or r.get("date") or r.get("dateOfReceipt") or "")[:10], round(valor, 2)])
    return sorted(out)


def normalizar(venda: dict, lido_em: str) -> dict:
    obra = ((venda.get("work") or {}).get("name") or "").strip()
    if obra != OBRA:
        raise ForaDoCondominio("venda de outra obra: %s" % (obra or "sem obra"))
    parcelas = []
    for p in (venda.get("tradeReceivable") or {}).get("installments") or []:
        rd = p.get("readjustmentDetail") or {}
        raw = float(rd.get("rawValue") or 0)
        valor = float(p.get("plannedValue") or 0)
        t_id = ((rd.get("type") or {}).get("id"))
        parcelas.append({"id": p.get("id"), "data": str(p.get("plannedDate") or "")[:10], "tipo": _tipo(p),
                         # 31/10/2026: qual terceiro (a aba Financeiro escreve "FGTS" / "Financiamento"); a antecipação
                         # continua lendo só "tipo"
                         "sub": "fgts" if t_id == R.TIPO_FGTS else "financiamento" if t_id == R.TIPO_FINANCIAMENTO else "",
                         "tabela": ((rd.get("table") or {}).get("name") or None),
                         "raw": round(raw, 2), "valor": round(valor, 2),
                         "fator": 1 + float(rd.get("accumulatedReadjustmentValue") or 0) / 100 if rd.get("table") else 1.0,
                         "pagoEm": "",   # abaixo, só quando paga por inteiro
                         "pago": D.tem_recebimento(p) and not D.recebida_em_parte(p),
                         "parcial": D.recebida_em_parte(p),
                         # 09/11/2026: financeiro por unidade. Só acrescenta campos; antecipação e aba Financeiro não os leem.
                         "recebido": _recebido(p, valor), "aberto": _aberto(p, valor),
                         "permuta": str(p.get("comment") or "").strip().lower().startswith("permuta"),
                         "rec": _recibos(p)})
    for q, p in zip(parcelas, (venda.get("tradeReceivable") or {}).get("installments") or []):
        if q["pago"]:
            q["pagoEm"] = str(p.get("dateOfReceipt") or "")[:10]
    parcelas.sort(key=lambda x: (x["data"], x["id"] or ""))
    return {"v": 1, "venda": venda.get("id"), "obra": obra, "lido": lido_em[:10], "parcelas": parcelas}


COL_VENDA_ID, COL_RETRATO, COL_RETRATO_EM = "MC - VENDA ID", "MC - RETRATO", "MC - RETRATO EM"


def _id_do_erp(valor) -> str:
    """O id da venda no ERP é um UUID COM hífens (o GET /sales/{id} usa assim). Vem da coluna como texto."""
    if not str(valor or "").strip():
        raise ValueError("venda sem MC - VENDA ID")
    h = R.so_hex(valor)
    if not h:
        raise ValueError("MC - VENDA ID inválido")
    return "%s-%s-%s-%s-%s" % (h[:8], h[8:12], h[12:16], h[16:20], h[20:])


def _valor_da_coluna(props: dict, nome: str):
    return R._valor({R.chave(k): v for k, v in (props or {}).items()}.get(R.chave(nome)))


def _json_valido(texto) -> bool:
    import json
    t = str(texto or "").strip()
    if not t.startswith("{"):
        return False
    try:
        return isinstance(json.loads(t), dict)
    except ValueError:
        return False


def gravar_pagina(notion, obter_erp, page_id: str, props: dict, agora: str) -> str:
    """Lê a venda da página e grava o retrato. Só LÊ o ERP.
    `obter_erp` é chamado só se houver id (falta de senha vira erro da página, não queda do robô).
    Nunca joga fora um retrato bom: se a leitura falha e MC - RETRATO já tem um JSON válido, ele fica como está
    e só MC - RETRATO EM ganha '<hora do último bom> | ERRO <agora>: <motivo>'. Sem JSON válido, grava
    'ERRO: motivo' em MC - RETRATO e ' | ERRO <agora>: <motivo>' (sem hora na frente) em MC - RETRATO EM: a hora da falha
    nunca ocupa o lugar da hora de uma leitura boa, então a tela não diz 'Lido do ERP em <hora da falha>'.
    Devolve 'ok', 'erro' (o motivo foi gravado) ou 'sem_coluna' (a página não tem MC - RETRATO)."""
    import json, re
    em = agora   # MC - RETRATO EM: a hora de uma leitura BOA (só muda no erro)
    try:
        vid = _id_do_erp(_valor_da_coluna(props, COL_VENDA_ID))
        r = normalizar(D.ler_venda(obter_erp(), vid), agora)
        texto = json.dumps(r, ensure_ascii=False, separators=(",", ":"))
    except Exception as e:   # o portal mostra o motivo; o log do servidor fica curto
        motivo = (str(e) or type(e).__name__)[:180]
        if _json_valido(_valor_da_coluna(props, COL_RETRATO)):
            ultimo_bom = str(_valor_da_coluna(props, COL_RETRATO_EM) or "")[:16]
            if not re.match(r"^\d{4}-\d{2}-\d{2} \d{2}:\d{2}", ultimo_bom):   # texto solto na coluna não vira "último bom"
                ultimo_bom = ""
            notion.gravar_textos(page_id, props, {COL_RETRATO_EM: "%s | ERRO %s: %s" % (ultimo_bom, agora, motivo)})
            return "erro"
        texto = "ERRO: " + motivo
        em = " | ERRO %s: %s" % (agora, motivo)   # sem leitura boa não há hora de leitura: a coluna só diz que falhou
    # Limite de leitura: o Notion devolve, ao ler a página, no máximo 25 itens de rich_text por coluna. Cada item grava até 1900
    # caracteres, então cabem cerca de 47 mil caracteres. O retrato tinha cerca de 240 caracteres por parcela (56 parcelas
    # = 13,4 mil); com os recebimentos (`rec`, 11/11/2026) a folga caiu de umas 190 para umas 180 parcelas (medido na revisão).
    # Venda com bem mais que isso seria lida cortada pelo portal.
    if not notion.gravar_texto_longo(page_id, props, COL_RETRATO, texto):
        return "sem_coluna"
    notion.gravar_textos(page_id, props, {COL_RETRATO_EM: em})
    return "erro" if texto.startswith("ERRO") else "ok"


def atualizar_todas(notion, erp, db_id: str, agora: str) -> tuple[int, int]:
    """`erp`: o cliente do ERP ou uma função que o cria (chamada só quando há venda para ler).
    Leitura diária: um retrato por linha da base de vendas do condomínio que já tem MC - VENDA ID.
    Linha sem id é pulada sem gravar nada; erro numa venda não para as outras. Devolve (ok, erro)."""
    cache = []

    def obter():   # aceita o cliente do ERP ou quem o cria; cria uma vez só, e só se houver venda para ler
        if not cache:
            cache.append(erp() if callable(erp) else erp)
        return cache[0]
    ok = erro = 0
    for linha in notion.linhas(db_id):
        props = linha.get("properties") or {}
        if not str(_valor_da_coluna(props, COL_VENDA_ID) or "").strip():
            continue
        try:
            res = gravar_pagina(notion, obter, linha["id"], props, agora)
        except Exception:   # falha ao gravar no Notion: conta e segue para a próxima
            res = "erro"
        try:   # 07/12/2026: coluna "Comissão gerada?" (MC - COMISSÃO SITUAÇÃO); só lê o ERP, nunca muda ok/erro
            from . import comissao as K
            K.atualizar_situacao(notion, obter(), linha["id"], props)
        except Exception:   # noqa: BLE001
            pass
        if res == "ok":
            ok += 1
        else:
            erro += 1
    return ok, erro


CENTRAL_PADRAO = "C:/AUTOMAÇÕES MAIS CONTROLE/_central"


def salvar_indices(obter_erp, agora: str, pasta=None) -> bool:
    """Guarda a série do INCC-M e do IPCA + 1% do ERP em <pasta>/indices-reajuste.json para a análise do condomínio
    (11/11/2026). Só LÊ o ERP. Falha não derruba os retratos: o arquivo antigo fica e o log diz só o tipo do erro."""
    import json, os, pathlib
    destino = pathlib.Path(pasta or os.environ.get("MC_CENTRAL") or CENTRAL_PADRAO) / "indices-reajuste.json"
    tmp = destino.with_name("%s.%d.tmp" % (destino.name, os.getpid()))
    try:
        from . import boletos as B
        from . import indices as I
        tabelas = I.serie_para_portal(B.ler_tabelas(obter_erp()))
        if not tabelas:
            raise ValueError("sem tabelas")
        tmp.write_text(json.dumps({"lido": agora, "tabelas": tabelas}, ensure_ascii=False), encoding="utf-8")
        os.replace(tmp, destino)
        return True
    except Exception as e:
        try:
            tmp.unlink()
        except OSError:
            pass
        print("índices: falhou %s" % type(e).__name__)
        return False


def main(argv=None) -> int:
    """python -m venda.mc.retrato --page <pageId da VENDAS CONDOMÍNIO>   (uma venda)
       python -m venda.mc.retrato --todas                                (todas; lê DB_VENDAS_COND)
    Só LÊ o ERP; grava no Notion MC - RETRATO (JSON, ou 'ERRO: motivo') e MC - RETRATO EM (a hora, ou ' | ERRO <hora>: motivo').
    Ambiente: NOTION_TOKEN (+ ERP como o lancar.py). O stdout não leva nome nem valor."""
    import argparse, datetime as dt, os
    from . import erp as E
    from .notion import Notion
    a = argparse.ArgumentParser()
    g = a.add_mutually_exclusive_group(required=True)
    g.add_argument("--page")
    g.add_argument("--todas", action="store_true")
    args = a.parse_args(argv)
    agora = dt.datetime.now().strftime("%Y-%m-%d %H:%M")
    if args.todas:
        db_id = os.environ.get("DB_VENDAS_COND", "").strip()
        if not db_id:
            print("falta a variável DB_VENDAS_COND (base BANCO DE DADOS VENDAS CONDOMÍNIO)")
            return 2
        cliente = []

        def obter():   # um cliente do ERP só, para os retratos e para os índices
            if not cliente:
                cliente.append(E.do_ambiente())
            return cliente[0]
        ok, erro = atualizar_todas(Notion(os.environ["NOTION_TOKEN"]), obter, db_id, agora)
        salvar_indices(obter, agora)   # 11/11/2026: série para a análise do condomínio; não muda o código de saída
        print("retratos: %d ok, %d erro" % (ok, erro))   # a última linha do log continua sendo esta
        return 0 if erro == 0 else 1
    n = Notion(os.environ["NOTION_TOKEN"])
    props = (n.pagina(args.page) or {}).get("properties") or {}
    cliente = []

    def obter():
        if not cliente:
            cliente.append(E.do_ambiente())
        return cliente[0]
    res = gravar_pagina(n, obter, args.page, props, agora)
    try:   # 16/12: "Ler do Mais Controle" de uma venda também acerta a coluna "Comissão gerada?" (como o --todas)
        from . import comissao as K
        K.atualizar_situacao(n, obter(), args.page, (n.pagina(args.page) or {}).get("properties") or {})
    except Exception:   # noqa: BLE001 — só a lista; nunca muda o resultado do retrato
        pass
    if res == "sem_coluna":
        print("coluna MC - RETRATO não existe na página")
        return 2
    print("retrato:", "gravado" if res == "ok" else "ERRO")
    return 0 if res == "ok" else 1


if __name__ == "__main__":
    raise SystemExit(main())
