#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
robo_mc_orcamento.py — SERVIDOR (17/11/2026) · ENVIAR O ORÇAMENTO DA OBRA AO MAIS CONTROLE — etapa 1: PRÉVIA

Pedido do dono (17/11/2026): botão "Enviar ao Mais Controle" na planilha prévia do orçamento (portal › Obras › janela
da obra › 3D e Orçamento). Ao clicar, o envio TRAVA (só a senha da Paula destrava) e o pedido fica em
orc_previas.envio (Supabase ORÇADO/REALIZADO) com situacao = "NA FILA".

17/11 (mo17): UM ENVIO POR ITEM — o orçamento da obra e cada contrato de empreita (412 Cerâmica, 411 Elétrica, …) têm o
seu botão, a sua trava e a sua situação: orc_previas.envio = {"itens": {"orcamento": {…}, "ct:411": {…}}, "tem_fila"}.
O robô atende cada item na fila (todos numa sessão só do MC). Para um CONTRATO ele procura, entre os planejamentos
CONTRACT da obra, o que tem o número do modelo (411) ou a palavra do serviço (ELETRIC); acha → cópia + comparação;
não acha → diz que a etapa 2 cria.

Este robô atende esse pedido. ETAPA 1 (esta): NÃO GRAVA NADA NO MAIS CONTROLE. Ele
  1. pega no Supabase a obra mais antiga com envio travado e situacao "NA FILA" (ou a de --obra);
  2. marca "TRABALHANDO";
  3. entra no MC pela aba do Chrome do porteiro (MC_VIA=porteiro, sem login) e copia a autenticação que a própria
     tela usa (Obras › Medição de contratos, igual ao robo_mc_medicoes.py, e o GraphQL do orçamento se a tela pedir);
  4. acha o ORÇAMENTO DA OBRA no MC (planning WORK) pelo endereço (ex.: "PR 06 QD 07 LT 27");
  5. lê TODOS os itens (etapa por etapa) e guarda uma CÓPIA DE SEGURANÇA em JSON (pasta de backups do _central);
  6. compara com a planilha do portal (códigos iguais, novos, que saem; total do MC × total do portal);
  7. grava o resultado em orc_previas.envio: situacao "PRÉVIA PRONTA" (ou "ERRO" com o motivo) e envio.robo.
A etapa 2 (substituir o orçamento e criar os contratos) só depois que o dono conferir esta prévia num orçamento de teste.

As consultas ao GraphQL do orçamento são montadas pela INTROSPECÇÃO do próprio MC (o esquema está aberto): o robô
não chuta nome de campo. DESCOBRIR=1 imprime os tipos e campos que encontrou (sem dados de pessoas nem valores).

    python rodar_orcamento.py                 (o normal: atende o próximo pedido "NA FILA"; sem pedido, sai na hora)
    python rodar_orcamento.py --obra <id>     (uma obra, mesmo sem pedido — lê o orçamento E os contratos dela e mostra;
                                               não mexe no envio)

Variáveis: SUPABASE_URL, SUPABASE_SERVICE_KEY, PORTAL_CLONE (o rodar_orcamento.py põe), ORC_BACKUP_DIR.
Saída: última linha = resumo; código 0 ok (inclusive "nada na fila"), 1 falhou.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import pathlib
import re
import sys
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

HOST_ORC = "xjdcc586b8.execute-api.us-east-1.amazonaws.com"     # GraphQL do orçamento (planning)
URL_ORC = "https://%s/prod/graphql" % HOST_ORC
TELA_CONTRATOS = "#/contracts"                                   # a tela que o robo_mc_medicoes.py já usa
TELAS_ORC = ["#/estimate", "#/planning", "#/budget"]   # 30/11: a tela Obras › Orçamento do MC é #/estimate (as outras eram chute)
DESCOBRIR = os.environ.get("DESCOBRIR", "").strip().lower() in ("1", "true", "sim")
MAX_ITENS = 6000


def log(*a):
    print(*a, flush=True)


PRAZO_FECHAR_S = 30          # 18/11: a aba do porteiro tem 30 s para fechar; não fechou, o robô sai assim mesmo
PRAZO_ROBO_S = 25 * 60       # vigia: nenhuma rodada passa disso (a vez no MC não fica presa — 17/11 ficou 18 h)


def fechar_seguro(aba) -> None:
    """18/11: no --esquema de 17/11 o fechar() (page.close / pw.stop do Playwright) ficou preso e segurou a vez no MC a
    noite inteira. 30/11: fechar num fio separado NÃO funciona — o Playwright síncrono só aceita a thread que o abriu
    ("greenlet.error: Cannot switch to a different thread") e a aba ficava aberta no Chrome do porteiro a cada rodada.
    Agora fecha na thread principal, com um relógio: passou do prazo, o processo sai sozinho (a vez no MC é liberada)."""
    import threading

    def estourou():
        log("aviso: a aba do porteiro não fechou em %d s — saio assim mesmo (o Chrome do porteiro continua aberto)"
            % PRAZO_FECHAR_S)
        try:
            sys.stdout.flush()
        finally:
            os._exit(3)
    t = threading.Timer(PRAZO_FECHAR_S, estourou)
    t.daemon = True
    t.start()
    try:
        aba.fechar()
    except Exception as e:
        log("aviso: erro ao fechar a aba do porteiro: %s" % str(e)[:200])
    finally:
        t.cancel()


def armar_vigia() -> None:
    """Passou de PRAZO_ROBO_S, o processo se encerra sozinho (código 124), aconteça o que acontecer no Playwright."""
    import threading

    def estourou():
        log("FALHOU: passou de %d min — encerrei o robô para liberar a vez no MC" % (PRAZO_ROBO_S // 60))
        try:
            sys.stdout.flush()
            sys.stderr.flush()
        finally:
            os._exit(124)
    t = threading.Timer(PRAZO_ROBO_S, estourou)
    t.daemon = True
    t.start()


def N(s) -> str:
    s = unicodedata.normalize("NFD", str(s or "")).encode("ascii", "ignore").decode()
    return re.sub(r"\s+", " ", s).strip().upper()


def chave_end(s) -> str:
    """'PR 06 QD 07 LT 27' / 'PR06-QD07-LT27' / 'RUA PR 6 QUADRA 7 LOTE 27' → 'PR6QD7LT27' (zeros à esquerda fora)."""
    t = N(s)
    t = re.sub(r"\bQUADRA\b", "QD", t)
    t = re.sub(r"\bLOTE\b", "LT", t)
    t = re.sub(r"\bCASA\b", "CS", t)
    t = re.sub(r"[^A-Z0-9]", "", t)
    return re.sub(r"(?<=[A-Z])0+(?=\d)", "", t)


def agora() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


# ------------------------------------------------------------------------------------------- Supabase
class Supa:
    def __init__(self, url: str, chave: str):
        self.url, self.chave = url.rstrip("/"), chave

    @classmethod
    def do_ambiente(cls) -> "Supa":
        url, chave = os.environ.get("SUPABASE_URL", "").strip(), os.environ.get("SUPABASE_SERVICE_KEY", "").strip()
        if not url or not chave:
            raise RuntimeError("falta SUPABASE_URL / SUPABASE_SERVICE_KEY (chave \"robos\" do robos-portal.json)")
        return cls(url, chave)

    def pedir(self, metodo: str, caminho: str, corpo=None):
        cab = {"apikey": self.chave, "Authorization": "Bearer " + self.chave, "Accept": "application/json"}
        if corpo is not None:
            cab["Content-Type"] = "application/json"
            cab["Prefer"] = "return=minimal"
        req = urllib.request.Request(self.url + "/rest/v1/" + caminho, method=metodo, headers=cab,
                                     data=json.dumps(corpo).encode("utf-8") if corpo is not None else None)
        try:
            with urllib.request.urlopen(req, timeout=90) as r:
                txt = r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            raise RuntimeError("Supabase HTTP %s em %s: %s" % (e.code, caminho.split("?")[0],
                                                               e.read().decode("utf-8", "replace")[:300])) from None
        return json.loads(txt) if txt.strip() else None

    def fila(self) -> list:
        """Obras com algum item na fila: envio.tem_fila (mo17) ou o formato antigo (situacao "NA FILA" no topo)."""
        q = ("orc_previas?select=obra_id,obra,versao,dados,envio&or=(envio->>tem_fila.eq.true,envio->>situacao.eq.%s)"
             "&limit=50" % urllib.parse.quote("NA FILA"))
        return self.pedir("GET", q) or []

    def obra(self, obra_id: str) -> dict | None:
        l = self.pedir("GET", "orc_previas?select=obra_id,obra,versao,dados,envio&obra_id=eq.%s" % obra_id) or []
        return l[0] if l else None

    def gravar_envio(self, obra_id: str, envio: dict) -> None:
        self.pedir("PATCH", "orc_previas?obra_id=eq.%s" % obra_id, {"envio": envio})

    # 30/11/2026 — sincronização portal ⇄ MC
    def ligadas(self) -> list:
        q = "orc_previas?select=obra_id,obra,versao,salvo_em,dados,envio&envio->sync->>ligado=eq.true&limit=200"
        return self.pedir("GET", q) or []

    def gravar_sync(self, obra_id: str, sync: dict) -> None:
        """Relê o envio e troca SÓ a parte "sync" (não mexe no que o portal ou o envio por item gravaram)."""
        e = dict(((self.obra(obra_id) or {}).get("envio")) or {})
        e["sync"] = sync
        self.pedir("PATCH", "orc_previas?obra_id=eq.%s" % obra_id, {"envio": e})

    def gravar_dados_se_versao(self, obra_id: str, versao: int, dados: dict) -> int | None:
        """Grava a planilha só se ninguém salvou no meio (mesma regra do portal: OUTRA_VERSAO). Devolve a versão nova."""
        nova = int(versao or 0) + 1
        cab = {"apikey": self.chave, "Authorization": "Bearer " + self.chave, "Accept": "application/json",
               "Content-Type": "application/json", "Prefer": "return=representation"}
        corpo = {"dados": dados, "versao": nova, "salvo_por": "Robô do MC",
                 "salvo_em": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")}
        req = urllib.request.Request(self.url + "/rest/v1/orc_previas?obra_id=eq.%s&versao=eq.%d" % (obra_id, int(versao or 0)),
                                     method="PATCH", headers=cab, data=json.dumps(corpo).encode("utf-8"))
        with urllib.request.urlopen(req, timeout=90) as r:
            l = json.loads(r.read().decode("utf-8") or "[]")
        return nova if l else None


# ------------------------------------------------------------------------------------------- MC (GraphQL do orçamento)
def _data_lista_mc(nome, tipo_nome=""):
    """Mesma faixa de datas que a tela Orçamentos do Mais Controle manda (conferido em 27/11/2026):
    startDate = agora menos 3 anos; endDate = último dia do mês atual, 23:59:59.999 de Brasília."""
    agora_utc = dt.datetime.now(dt.timezone.utc)
    com_hora = "time" in (tipo_nome or "").lower()
    if nome == "startDate":
        try:
            d = agora_utc.replace(year=agora_utc.year - 3)
        except ValueError:                      # 29/02
            d = agora_utc.replace(year=agora_utc.year - 3, day=28)
        if not com_hora:
            return d.strftime("%Y-%m-%d")
        return d.strftime("%Y-%m-%dT%H:%M:%S.") + "%03dZ" % (d.microsecond // 1000)
    local = agora_utc - dt.timedelta(hours=3)
    prox = (local.replace(day=28) + dt.timedelta(days=4)).replace(day=1)
    if not com_hora:
        return (prox - dt.timedelta(days=1)).strftime("%Y-%m-%d")
    return prox.strftime("%Y-%m-%d") + "T02:59:59.999Z"


class Orcamento:
    """GraphQL do orçamento pela aba do porteiro, com a autenticação copiada das telas do próprio MC."""

    def __init__(self, aba):
        self.aba, self.cab, self.tipos = aba, {}, {}
        self.lista_tela = None      # 30/11: o pedido planningPageable que a PRÓPRIA tela #/estimate mandou (query + variáveis)

    # ---- autenticação
    def capturar(self) -> None:
        page, visto = self.aba._page, {}

        def ouvir(req):
            try:
                h = {k.lower(): v for k, v in (req.headers or {}).items()}
                if HOST_ORC in req.url and h.get("authorization"):
                    # 30/11: copia TODOS os cabeçalhos de identificação que a tela manda ao GraphQL do orçamento
                    # (authorization e os "...-id": empresa, unidade, usuário) — sem eles a lista volta vazia, sem erro
                    visto["orc"] = {k: v for k, v in h.items() if v and (k == "authorization" or k.endswith("-id"))}
                    pd = req.post_data or ""
                    if "planningPageable" in pd and "lista" not in visto:
                        visto["lista"] = json.loads(pd)
                elif "prod-erp-api." in req.url and h.get("authorization") and "erp" not in visto:
                    visto["erp"] = {k: v for k, v in h.items() if k in ("authorization", "company-id",
                                                                         "organization-unit-id") and v}
            except Exception:
                pass                # ouvinte nunca derruba a aba

        page.context.on("request", ouvir)
        try:
            for tela in TELAS_ORC + [TELA_CONTRATOS]:
                page.evaluate("() => { location.hash = '#/home' }")
                page.wait_for_timeout(1200)
                page.evaluate("h => { location.hash = h }", tela)
                for _ in range(80):
                    # 30/11: na tela de orçamentos espera também o pedido da LISTA (planningPageable), não só a autenticação
                    if ("orc" in visto and ("lista" in visto or tela != "#/estimate")) or (tela == TELA_CONTRATOS and "erp" in visto):
                        break
                    page.wait_for_timeout(250)
                if "orc" in visto:
                    break
        finally:
            try:
                page.context.remove_listener("request", ouvir)
            except Exception:
                pass
        cab = visto.get("orc") or visto.get("erp")
        if not cab:      # a própria aba do porteiro já copiou a do prod-erp-api quando abriu
            cab = {k: v for k, v in self.aba.cabecalhos("prod-erp-api.maiscontroleerp.com.br").items()
                   if k in ("authorization", "company-id", "organization-unit-id")}
        if not cab:
            raise RuntimeError("as telas do MC não mostraram a autenticação (nem o GraphQL do orçamento nem o prod-erp-api)")
        self.cab = cab
        self.lista_tela = visto.get("lista")
        if self.lista_tela:
            log("pedido da lista copiado da tela: variáveis %s" % json.dumps(self.lista_tela.get("variables") or {}, ensure_ascii=False)[:800])
            log("consulta da tela: %s" % re.sub(r"\s+", " ", str(self.lista_tela.get("query") or ""))[:700])
        else:
            log("aviso: a tela de orçamentos não mandou o pedido da lista (planningPageable) enquanto eu olhava")
        log("autenticação copiada %s (%s)" % ("do GraphQL do orçamento" if "orc" in visto else "da tela de contratos",
                                              ", ".join(sorted(cab))))

    def q(self, consulta: str, variaveis: dict | None = None) -> dict:
        ultimo, tentativas = "", [dict(self.cab)]
        a = self.cab.get("authorization", "")
        if a.lower().startswith("bearer "):          # o GraphQL do catálogo quer o JWT SEM "Bearer"; este, não se sabe
            tentativas.append(dict(self.cab, authorization=a[7:]))
        else:
            tentativas.append(dict(self.cab, authorization="Bearer " + a))
        for cab in tentativas:
            st, txt = self.aba.fetch("POST", URL_ORC, dict(cab, accept="application/json"),
                                     {"query": consulta, "variables": variaveis or {}})
            if st in (401, 403):
                ultimo = "HTTP %s" % st
                continue
            if st >= 300:
                raise RuntimeError("GraphQL do orçamento HTTP %s: %s" % (st, txt[:300]))
            j = json.loads(txt or "{}")
            if j.get("errors") and not j.get("data"):
                raise RuntimeError("GraphQL do orçamento recusou: %s" % json.dumps(j["errors"], ensure_ascii=False)[:500])
            if j.get("errors") and "__type" not in consulta:
                log("aviso do GraphQL: %s" % json.dumps(j["errors"], ensure_ascii=False)[:300])
            self.cab = cab
            return j.get("data") or {}
        raise RuntimeError("GraphQL do orçamento não aceitou a autenticação (%s)" % ultimo)

    # ---- introspecção
    def tipo(self, nome: str) -> dict:
        if nome not in self.tipos:
            d = self.q("""query ($n: String!) { __type(name: $n) { name kind
                fields { name args { name type { kind name ofType { kind name ofType { kind name } } } }
                         type { kind name ofType { kind name ofType { kind name ofType { kind name } } } } }
                inputFields { name type { kind name ofType { kind name ofType { kind name } } } }
                enumValues { name } } }""", {"n": nome})
            self.tipos[nome] = d.get("__type") or {}
        return self.tipos[nome]

    @staticmethod
    def base(t: dict) -> tuple[str, str]:
        while t and t.get("kind") in ("NON_NULL", "LIST") and t.get("ofType"):
            t = t["ofType"]
        return (t or {}).get("kind", ""), (t or {}).get("name", "")

    def campo_query(self, nome: str) -> dict:
        for f in self.tipo("Query").get("fields") or []:
            if f["name"] == nome:
                return f
        raise RuntimeError("o GraphQL do orçamento não tem a consulta %s" % nome)

    def selecao(self, tipo: str, prof: int = 3, visitados: tuple = ()) -> str:
        """Todos os campos simples do tipo e, até `prof` níveis, os de dentro (sem voltar a um tipo já visitado)."""
        t = self.tipo(tipo)
        partes = []
        for f in t.get("fields") or []:
            if any(a for a in f.get("args") or [] if a["type"].get("kind") == "NON_NULL"):
                continue                       # campo que exige argumento: fica de fora
            k, n = self.base(f["type"])
            if k in ("SCALAR", "ENUM"):
                partes.append(f["name"])
            elif k == "OBJECT" and prof > 0 and n not in visitados and not n.startswith("__"):
                sub = self.selecao(n, prof - 1, visitados + (tipo,))
                if sub:
                    partes.append("%s { %s }" % (f["name"], sub))
        return " ".join(partes)

    # ---- orçamentos
    def orcamentos(self, palavra: str = "") -> list:
        """palavra (30/11, pedido do dono: "procurar a obra e entrar"): a mesma busca da caixa "Digite aqui sua busca" da
        tela de Orçamentos — specification.keyword = nome da obra. Sem palavra, lê a lista inteira (3 anos)."""
        f = self.campo_query("planningPageable")
        args = {a["name"]: a for a in f.get("args") or []}
        k, ret = self.base(f["type"])
        rt = self.tipo(ret)
        campos = {x["name"]: x for x in rt.get("fields") or []}
        lista_campo = "nodes" if "nodes" in campos else "items" if "items" in campos else "edges" if "edges" in campos else ""
        if not lista_campo:
            raise RuntimeError("planningPageable sem nodes/items/edges: %s" % ", ".join(campos))
        _, no_tipo = self.base(campos[lista_campo]["type"])
        if lista_campo == "edges":
            no_tipo = self.base({x["name"]: x for x in self.tipo(no_tipo)["fields"]}["node"]["type"])[1]
        sel_no = self.selecao(no_tipo, 2)
        corpo_lista = ("edges { node { %s } }" % sel_no) if lista_campo == "edges" else ("%s { %s }" % (lista_campo, sel_no))
        tem_page = "pageInfo" in campos
        # especificação com as datas largas (o tipo diz se é data ou data-hora)
        defs, vals, uso = [], {}, []
        vt = (self.lista_tela or {}).get("variables") or {}
        spec_tela = next((v for v in vt.values() if isinstance(v, dict) and ("startDate" in v or "endDate" in v)), None)
        ordem_tela = next((v for v in vt.values() if isinstance(v, dict) and ("creationDate" in v or "id" in v)
                           and v is not spec_tela), None)
        if "specification" in args and spec_tela is not None:
            # 30/11: a especificação exatamente como a tela mandou (datas, empresa, filtros) — o MC devolve vazio sem erro
            defs.append("$s: %s" % self._tipo_arg(args["specification"]["type"]))
            vals["s"] = dict(spec_tela, keyword=palavra) if palavra else spec_tela
            uso.append("specification: $s")
        elif "specification" in args:
            _, spec_t = self.base(args["specification"]["type"])
            spec = {}
            for inp in self.tipo(spec_t).get("inputFields") or []:
                _, tn = self.base(inp["type"])
                if inp["name"] in ("startDate", "endDate"):
                    # igual à tela Orçamentos do MC: de 3 anos atrás até o fim do mês
                    spec[inp["name"]] = _data_lista_mc(inp["name"], tn)
            if palavra:
                spec["keyword"] = palavra
            defs.append("$s: %s" % self._tipo_arg(args["specification"]["type"]))
            vals["s"] = spec
            uso.append("specification: $s")
        if "first" in args:
            defs.append("$f: %s" % self._tipo_arg(args["first"]["type"]))
            vals["f"] = 10   # a tela do MC pede 10 por página
            uso.append("first: $f")
        if "after" in args:
            defs.append("$a: %s" % self._tipo_arg(args["after"]["type"], opcional=True))
            uso.append("after: $a")
        if "order_by" in args:
            defs.append("$o: %s" % self._tipo_arg(args["order_by"]["type"], opcional=True))
            vals["o"] = ordem_tela or {"creationDate": "DESC", "id": "ASC"}
            uso.append("order_by: $o")
        pagina = "pageInfo { hasNextPage endCursor }" if tem_page else ""

        def ler(corpo: str) -> list | None:
            """Lê todas as páginas com esta seleção. None = o MC não devolveu a lista (campo com erro)."""
            consulta = "query (%s) { planningPageable(%s) { %s %s } }" % (", ".join(defs), ", ".join(uso), corpo, pagina)
            if DESCOBRIR:
                log("DESCOBRIR planningPageable:", consulta[:1500])
            todos, cursor, nulos = [], None, 0
            for i in range(300):
                v = dict(vals)
                if "after" in args:
                    v["a"] = cursor
                d = self.q(consulta, v).get("planningPageable")
                if d is None:          # página sem resposta: lista incompleta não serve
                    return None
                nos = d.get(lista_campo) or []
                nos = [x.get("node") if isinstance(x, dict) else None for x in nos] if lista_campo == "edges" else nos
                nulos += sum(1 for x in nos if not isinstance(x, dict))     # linha que deu erro no MC vem nula
                todos += [x for x in nos if isinstance(x, dict)]
                pi = d.get("pageInfo") or {}
                if not (tem_page and pi.get("hasNextPage") and pi.get("endCursor")):
                    break
                cursor = pi["endCursor"]
            if nulos:      # lista com buraco não serve: o orçamento da obra pode ser justamente uma linha nula
                log("lista com %d linha(s) nula(s) por erro no MC — descarto e tento com menos campos" % nulos)
                return None
            return todos

        # 30/11: a seleção "todos os campos" fazia o MC devolver a lista VAZIA, sem erro (algum campo falha lá dentro).
        # Agora: os campos que a PRÓPRIA tela pede + os campos simples do orçamento (planningOption etc.); se ainda falhar,
        # só os da tela + planningOption; por último, só os da tela.
        variantes = []
        sel_tela = ""
        q_tela = str((self.lista_tela or {}).get("query") or "")
        m = re.search(r"\b%s\s*\{" % lista_campo, q_tela)
        if m:
            i, prof = m.end(), 1
            while i < len(q_tela) and prof:
                prof += {"{": 1, "}": -1}.get(q_tela[i], 0)
                i += 1
            sel_tela = re.sub(r"\s+", " ", q_tela[m.end():i - 1]).strip()
        campos_no = {f["name"]: f for f in self.tipo(no_tipo).get("fields") or []}
        simples = [n for n, f in campos_no.items()
                   if self.base(f["type"])[0] in ("SCALAR", "ENUM")
                   and not any(x for x in f.get("args") or [] if x["type"].get("kind") == "NON_NULL")]
        if sel_tela:
            # 30/11 13:20: "campos da tela + todos os simples" trouxe 171 linhas NULAS (hasInvalidParent e outros
            # campos dão erro no próprio MC e anulam a linha) — só os da tela + o tipo (orçamento/contrato)
            ja = set(re.findall(r"\b(\w+)\b", sel_tela))
            if "planningOption" in campos_no and "planningOption" not in ja:
                variantes.append(("campos da tela + planningOption", sel_tela + " planningOption"))
            variantes.append(("só os campos da tela", sel_tela))
        else:
            variantes.append(("campos simples", " ".join(n for n in simples if n != "hasInvalidParent") or "id"))
            variantes.append(("todos os campos", sel_no))
        todos = []
        for nome, sel in variantes:
            corpo = ("edges { node { %s } }" % sel) if lista_campo == "edges" else ("%s { %s }" % (lista_campo, sel))
            try:
                r = ler(corpo)
            except Exception as e:
                log("lista com %s: falhou (%s)" % (nome, str(e)[:200]))
                continue
            log("lista com %s: %s" % (nome, "sem resposta" if r is None else "%d orçamento(s) com dados" % len(r)))
            if r:
                todos = r
                break
        log(("busca \"%s\" no MC: %d" % (palavra, len(todos))) if palavra else ("lista de orçamentos do MC: %d" % len(todos)))
        return [x for x in todos if isinstance(x, dict)]

    @staticmethod
    def _tipo_arg(t: dict, opcional: bool = False) -> str:
        if t["kind"] == "NON_NULL":
            return Orcamento._tipo_arg(t["ofType"]) + ("" if opcional else "!")
        if t["kind"] == "LIST":
            return "[%s]" % Orcamento._tipo_arg(t["ofType"])
        return t["name"]

    def itens(self, planning_id: str, opcao: str = "WORK") -> list:
        f = self.campo_query("planningItems")
        args = {a["name"]: a for a in f.get("args") or []}
        _, ret = self.base(f["type"])
        sel = self.selecao(ret, 3)
        consulta = "query ($s: %s) { planningItems(specification: $s) { %s } }" % (
            self._tipo_arg(args["specification"]["type"]), sel)
        if DESCOBRIR:
            log("DESCOBRIR planningItems:", consulta[:1500])
        saida = []

        def nivel(ref):
            spec = {"planningId": planning_id, "planningOption": opcao}
            if ref:
                spec["referenceIndex"] = ref
            for it in self.q(consulta, {"s": spec}).get("planningItems") or []:
                saida.append(it)
                if len(saida) > MAX_ITENS:
                    raise RuntimeError("mais de %d itens no orçamento do MC — parei" % MAX_ITENS)
                if str(it.get("discriminator") or "").upper() == "STAGE" and it.get("index"):
                    nivel(str(it["index"]))
        nivel(None)
        return saida


# ------------------------------------------------------------------------------------------- comparação
def textos(d, prof=0) -> list:
    """Todos os textos de um nó (para achar o endereço da obra em qualquer campo: nome, obra, descrição…)."""
    out = []
    if isinstance(d, dict):
        for v in d.values():
            out += textos(v, prof + 1) if prof < 3 else []
    elif isinstance(d, list):
        for v in d[:5]:
            out += textos(v, prof + 1) if prof < 3 else []
    elif isinstance(d, str):
        out.append(d)
    return out


def nome_planning(p: dict) -> str:
    """30/11: a lista agora vem com os campos da tela — o nome é "código · obra" (ex.: "131 · FL 27 QD 37 LT 09")."""
    obra = (p.get("work") or {}).get("name") if isinstance(p.get("work"), dict) else ""
    partes = [str(x) for x in (p.get("code"), obra or p.get("name") or p.get("title") or p.get("description")) if x]
    return " · ".join(partes)


def achar_orcamento(lista: list, endereco: str) -> tuple[list, list]:
    """(do endereço e da opção WORK, do endereço em qualquer opção)."""
    alvo = chave_end(endereco)
    if len(alvo) < 6:
        return [], []
    padrao = re.compile(re.escape(alvo) + r"(?!\d)")      # LT 2 não pega LT 27
    achados = [p for p in lista if any(padrao.search(chave_end(t)) for t in textos(p))]
    obra = [p for p in achados if str(p.get("planningOption") or "WORK").upper() in ("WORK", "")]
    return obra, achados


def codigo_item(it: dict) -> str:
    x = it.get("item") or {}
    for k in ("composition", "input"):
        c = (x.get(k) or {}).get("code") if isinstance(x.get(k), dict) else None
        if c:
            return str(c)
    return ""


def resumo_comparacao(itens_mc: list, linhas: list) -> dict:
    mc_itens = [i for i in itens_mc if str(i.get("discriminator") or "").upper() != "STAGE"]
    cod_mc = {codigo_item(i) for i in mc_itens if codigo_item(i)}
    cod_pt = {str(l.get("cod") or "") for l in linhas if l.get("cod")}
    total_mc = 0.0
    for i in mc_itens:
        try:
            total_mc += float(i.get("totalCost") or 0)
        except (TypeError, ValueError):
            pass
    total_pt = sum((float(l.get("q") or 0) * float(l.get("custo") or 0)) for l in linhas)
    return {"etapas_mc": len(itens_mc) - len(mc_itens), "itens_mc": len(mc_itens), "linhas_portal": len(linhas),
            "total_mc": round(total_mc, 2), "total_portal": round(total_pt, 2),
            "codigos_iguais": len(cod_mc & cod_pt), "codigos_novos": len(cod_pt - cod_mc),
            "codigos_que_saem": len(cod_mc - cod_pt)}


def plano_edicao(itens_mc: list, linhas: list) -> dict:
    """30/11/2026 — ESQUEMA DA EDIÇÃO (ainda só simula): compara o orçamento do MC com a planilha do portal pelo CÓDIGO.
    Comandos do MC já achados: updateItem (task: {id, version, amount…}) muda a quantidade; removeTask(taskId) exclui;
    addItem(command) inclui. Item repetido com o mesmo código: compara a soma."""
    mc, pt = {}, {}
    for i in itens_mc:
        if str(i.get("discriminator") or "").upper() == "STAGE":
            continue
        c = codigo_item(i)
        if c:
            mc.setdefault(c, []).append(i)
    for l in linhas:
        c = str(l.get("cod") or "")
        try:
            q = float(l.get("q") or 0)
        except (TypeError, ValueError):
            q = 0.0
        if c and q > 0:
            pt.setdefault(c, {"q": 0.0, "nome": l.get("nome") or l.get("desc") or c})
            pt[c]["q"] += q
    mudar, incluir, excluir, iguais = [], [], [], 0
    for c, v in pt.items():
        if c not in mc:
            incluir.append((c, v["nome"], v["q"]))
            continue
        q_mc = sum(float(i.get("amount") or 0) for i in mc[c])
        if abs(q_mc - v["q"]) > 0.0001:
            mudar.append((c, v["nome"], q_mc, v["q"]))
        else:
            iguais += 1
    for c, its in mc.items():
        if c not in pt:
            excluir.append((c, str(its[0].get("name") or c), sum(float(i.get("amount") or 0) for i in its)))
    return {"iguais": iguais, "mudar": mudar, "incluir": incluir, "excluir": excluir}


def texto_plano(pl: dict) -> str:
    def amostra(xs, f):
        return ("; ".join(f(x) for x in xs[:5]) + (" …" if len(xs) > 5 else "")) if xs else ""
    partes = ["%d iguais" % pl["iguais"]]
    if pl["mudar"]:
        partes.append("%d mudam a quantidade (%s)" % (len(pl["mudar"]), amostra(pl["mudar"], lambda x: "%s: %g → %g" % (x[1][:30], x[2], x[3]))))
    if pl["incluir"]:
        partes.append("%d entram (%s)" % (len(pl["incluir"]), amostra(pl["incluir"], lambda x: "%s: %g" % (x[1][:30], x[2]))))
    if pl["excluir"]:
        partes.append("%d saem (%s)" % (len(pl["excluir"]), amostra(pl["excluir"], lambda x: x[1][:30])))
    return "Edição que o robô faria: " + ", ".join(partes) + "."


def moeda(v: float) -> str:
    return ("R$ %s" % format(v, ",.2f")).replace(",", "X").replace(".", ",").replace("X", ".")


# ------------------------------------------------------------------------------------------- envio por item (mo17)
def norm_envio(e) -> dict:
    """17/11 (mo17): um envio por ITEM — {"itens": {"orcamento": {...}, "ct:411": {...}}, "tem_fila", "historico"}.
    O formato antigo (um envio só, com pedido_em no topo) vira o item "orcamento"."""
    e = dict(e or {})
    if "itens" in e:
        e["itens"] = dict(e.get("itens") or {})
        return e
    it = {k: v for k, v in e.items() if k != "historico"}
    return {"itens": {"orcamento": it} if e.get("pedido_em") else {}, "tem_fila": False, "historico": e.get("historico") or []}


def tem_fila(e: dict) -> bool:
    return any(isinstance(x, dict) and x.get("travado") and x.get("situacao") == "NA FILA" for x in (e.get("itens") or {}).values())


def pendentes(regs: list) -> list:
    """[(reg, item, pedido_em)] de todos os itens travados e "NA FILA", do pedido mais antigo para o mais novo."""
    out = []
    for r in regs:
        for item, x in (norm_envio(r.get("envio")).get("itens") or {}).items():
            if isinstance(x, dict) and x.get("travado") and x.get("situacao") == "NA FILA":
                out.append((r, item, str(x.get("pedido_em") or "")))
    out.sort(key=lambda t: t[2])
    return out


def contrato_do_portal(dados: dict, item: str) -> dict | None:
    cid = item[3:]
    for k in (dados or {}).get("contratos") or []:
        if str(k.get("id")) == cid:
            return k
    return None


def achar_contratos(lista: list, endereco: str, ct: dict) -> tuple[list, list]:
    """(contratos do MC desta obra que batem com este contrato do portal, todos os contratos do MC desta obra).
    Bate pelo número do modelo (ex.: 411) ou pela palavra do serviço (ex.: ELETRIC de "411 - ELÉTRICA")."""
    _, da_obra = achar_orcamento(lista, endereco)
    contratos = [p for p in da_obra if str(p.get("planningOption") or "").upper() == "CONTRACT"]
    cid = str(ct.get("id") or "")
    modelo = N(ct.get("modelo") or "")
    palavra = (modelo.split(" - ", 1)[1] if " - " in modelo else N(ct.get("nome") or "").split(" ")[0])[:6]
    bate = []
    for p in contratos:
        txt = " ".join(N(t) for t in textos(p))
        if (cid and re.search(r"(?<!\d)%s(?!\d)" % re.escape(cid), txt)) or (len(palavra) >= 4 and palavra in txt):
            bate.append(p)
    return bate, contratos


def pasta_backup() -> pathlib.Path:
    return pathlib.Path(os.environ.get("ORC_BACKUP_DIR") or (pathlib.Path(__file__).resolve().parent / "backups"))


def guardar_copia(endereco: str, obra_id: str, item: str, planning: dict, itens: list) -> str:
    pasta = pasta_backup()
    pasta.mkdir(parents=True, exist_ok=True)
    nome_arq = "%s - %s - %s.json" % (re.sub(r"[^A-Za-z0-9 ._-]", "", endereco).strip() or obra_id,
                                      "orcamento" if item == "orcamento" else "contrato " + item[3:],
                                      dt.datetime.now().strftime("%Y-%m-%d %H%M%S"))
    (pasta / nome_arq).write_text(json.dumps({"lido_em": agora(), "obra": endereco, "obra_id": obra_id, "item": item,
                                              "planning": planning, "itens": itens}, ensure_ascii=False, indent=1),
                                  encoding="utf-8")
    return nome_arq


def preve_orcamento(mc: "Orcamento", lista: list, reg: dict) -> tuple[str, dict]:
    endereco, obra_id = str(reg.get("obra") or ""), reg["obra_id"]
    linhas = ((reg.get("dados") or {}).get("linhas")) or []
    if not lista:     # lista vazia = consulta falhou, não "obra sem orçamento"
        return "ERRO", {"msg": "a lista de orçamentos do Mais Controle veio vazia — não dá para saber se esta obra já tem orçamento; nada foi gravado. Avise o Claude (consulta planningPageable)."}
    obra, qualquer = achar_orcamento(lista, endereco)
    if not obra:
        return "PRÉVIA PRONTA", {"msg": "não há orçamento desta obra no Mais Controle (procurei %d orçamentos pelo endereço %s)%s — "
                                        "o robô ainda não cria o orçamento: crie o orçamento VAZIO da obra no MC e envie de novo que ele importa a planilha" % (len(lista), endereco,
                                                                       "; achei só contrato(s) com esse endereço" if qualquer else ""),
                                 "planning_id": "", "itens_mc": 0}
    if len(obra) > 1:
        nomes = "; ".join(str(nome_planning(p) or p.get("id")) for p in obra[:5])
        return "ERRO", {"msg": "achei %d orçamentos com o endereço %s no MC (%s) — não sei qual substituir" % (len(obra), endereco, nomes)}
    p = obra[0]
    pid = str(p.get("id") or "")
    itens = mc.itens(pid, "WORK")
    copia = guardar_copia(endereco, obra_id, "orcamento", p, itens)     # cópia ANTES de qualquer coisa
    c = resumo_comparacao(itens, linhas)
    nome_mc = nome_planning(p) or pid
    msg = ("prévia: o orçamento \"%s\" do MC tem %d etapas e %d itens (%s); a planilha do portal tem %d linhas (%s) — "
           "%d códigos iguais, %d novos, %d saem."
           % (nome_mc, c["etapas_mc"], c["itens_mc"], moeda(c["total_mc"]), c["linhas_portal"], moeda(c["total_portal"]),
              c["codigos_iguais"], c["codigos_novos"], c["codigos_que_saem"]))
    base = dict({"planning_id": pid, "planning_nome": nome_mc, "copia": copia}, **c)
    # 30/11/2026 — ETAPA 2: importa a planilha no MC pelo "Importar Orçamento" (importar_orcamento_mc.py)
    if c["itens_mc"] > 0:
        # 01/12/2026 (dono): EDITAR grava — muda a quantidade das linhas que mudaram, inclui as novas e exclui as que
        # saíram, pelo código do MC (o portal manda). Depois liga a sincronização portal ⇄ MC.
        try:
            pl = plano_edicao(itens, linhas)
            ed = " " + texto_plano(pl)
        except Exception as e:
            ed, pl = " (não consegui montar o plano de edição: %s)" % str(e)[:200], {}
        edicao = {k: len(v) if isinstance(v, list) else v for k, v in pl.items()}
        if not pode_gravar():
            return "PRÉVIA PRONTA", dict(base, msg=msg + ed + " Não gravei: %s. Nada foi gravado no MC." % sem_chave(),
                                         edicao=edicao)
        try:
            return editar_no_mc(mc, reg, p, pid, itens, linhas, base, msg)
        except Exception as e:
            return "ERRO", dict(base, msg=msg + " Edição no MC parou: %s" % str(e)[:400], edicao=edicao)
    try:
        imp = etapa2_importar(mc, reg, p, pid)
    except Exception as e:
        return "ERRO", dict(base, msg=msg + " Importação no MC: %s. Nada foi gravado no MC." % str(e)[:400])
    return imp[0], dict(base, msg=msg + " " + imp[1]["msg"], **{k: v for k, v in imp[1].items() if k != "msg"})


def pasta_central() -> pathlib.Path:
    return pathlib.Path(os.environ.get("ORC_CENTRAL") or (pathlib.Path(__file__).resolve().parent.parent / "_central"))


SO_LER = False      # 01/12/2026: --obra só lê e mostra — nunca grava, mesmo com a chave do dono


def pode_gravar() -> bool:
    """Grava no MC só com a chave do dono (_central\\ORCAMENTO_APLICAR.txt) e fora do --obra."""
    return not SO_LER and (pasta_central() / "ORCAMENTO_APLICAR.txt").exists()


def sem_chave() -> str:
    return ("é só leitura (--obra)" if SO_LER else "falta a chave do dono (_central\\ORCAMENTO_APLICAR.txt)")


def arquivo_do_portal(rel: str) -> pathlib.Path:
    """orcamento/… do clone do portal (PORTAL_CLONE); sem ele (ou sem o arquivo ainda), a cópia desta pasta."""
    clone = os.environ.get("PORTAL_CLONE", "").strip()
    for p in ([pathlib.Path(clone) / rel] if clone else []) + [pathlib.Path(__file__).resolve().parent / pathlib.Path(rel).name]:
        if p.exists():
            return p
    raise RuntimeError("não achei %s (nem no clone do portal nem na pasta do robô)" % rel)


def habilitar_edicao(mc: "Orcamento", p: dict, pid: str) -> None:
    """O MC só aceita mudar itens com "Editar Orçamento" ligado (o modo novo já faz igual)."""
    if ((p.get("editionModeInfo") or {}).get("editionEnabled")) is not False:
        return
    try:
        mc.q("mutation($r:PlanningEditionModeInfoRequestInput){updatePlanningEditionModeInfo(request:$r){editionEnabled}}",
             {"r": {"planningId": pid, "editionEnabled": True}})
        log("  \"Editar Orçamento\" estava desligado — liguei")
    except Exception as e:
        raise RuntimeError("o orçamento está com \"Editar Orçamento\" desligado no MC e não consegui ligar (%s) — "
                           "ligue no MC e envie de novo" % str(e)[:150])


def editar_no_mc(mc: "Orcamento", reg: dict, p: dict, pid: str, itens: list, linhas: list, base: dict,
                 msg: str) -> tuple[str, dict]:
    """01/12/2026 — EDITAR de verdade (com a chave do dono): o portal manda. Por código do MC: quantidade diferente →
    updateItem; código novo no portal → addItem na etapa da linha; código que saiu do portal (ou ficou com 0) → removeTask.
    Itens do MC sem código não são tocados. A cópia de segurança já foi guardada antes (guardar_copia)."""
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import sincronizar_orcamento_mc as SY
    habilitar_edicao(mc, p, pid)
    mc_ret, pt_ret = SY.retrato_mc(itens), SY.retrato_portal(linhas)
    acoes = [(c, pt_ret.get(c)) for c in sorted(set(mc_ret) | set(pt_ret))
             if abs(SY._f((mc_ret.get(c) or {}).get("q")) - SY._f(pt_ret.get(c))) > SY.TOL]
    sem_cod = [str(l.get("nome") or "")[:30] for l in linhas if not str(l.get("cod") or "").strip() and SY._f(l.get("q")) > SY.TOL]
    ed = SY.EditorMC(mc, pid, log)
    feitos, avisos = SY.aplicar_no_mc(ed, list(itens), mc_ret, linhas, acoes, True)
    for f in feitos:
        log("  " + f)
    for a in avisos:
        log("  aviso: " + a)
    depois = mc.itens(pid, "WORK")
    c2 = resumo_comparacao(depois, linhas)
    n = {"mudou": sum(f.startswith("quantidade") for f in feitos), "incluiu": sum(f.startswith("incluído") for f in feitos),
         "excluiu": sum(f.startswith("excluído") for f in feitos)}
    texto = ("EDITADO NO MC: %d quantidade(s) mudada(s), %d item(ns) incluído(s), %d excluído(s). Agora o orçamento do MC tem "
             "%d etapas e %d itens (%s)." % (n["mudou"], n["incluiu"], n["excluiu"], c2["etapas_mc"], c2["itens_mc"], moeda(c2["total_mc"])))
    if not acoes:
        texto = "O orçamento do MC já estava igual à planilha do portal (pelo código) — nada a mudar."
    if sem_cod:
        texto += " %d linha(s) sem código do MC ficaram de fora (%s)." % (len(sem_cod), ", ".join(sem_cod[:4]))
    if avisos:
        texto += " Avisos: " + "; ".join(avisos[:8])
    ret_mc = SY.retrato_mc(depois)
    _ligar = {"ligado": True, "planning_id": pid, "desde": agora(), "versao_portal": reg.get("versao"),
              "passada_em": agora(), "mc_lido_em": agora(),
              "retrato": SY.guardar(ret_mc, SY.retrato_portal(linhas)), "historico": []}
    sit = "ERRO" if avisos and not feitos else "FEITO"
    return sit, dict(base, _sync=_ligar, msg=texto, edicao=n, avisos=avisos[:20],
                     itens_mc_depois=c2["itens_mc"], total_mc_depois=c2["total_mc"])


def total_linhas(linhas: list) -> float:
    """Mesmo total da tela do portal (soma de q × custo) — o portal grava dados.total junto com as linhas."""
    t = 0.0
    for l in linhas or []:
        try:
            t += float(l.get("q") or 0) * float(l.get("custo") or 0)
        except (TypeError, ValueError):
            pass
    return round(t, 2)


def ligar_orcamento(mc: "Orcamento", sb: "Supa", lista: list, reg: dict) -> tuple[str, dict]:
    """01/12/2026 (dono): modo "🔗 Só ligar a sincronização". Não apaga nem importa por cima:
      • orçamento do MC COM itens → lê tudo o que está no MC e relaciona pelo código: o que está nos dois fica com a
        quantidade do MC; o que só está no MC entra no portal ("incluído no MC"); o que só está no portal FICA, destacado
        ("só no portal") — não vai ao MC até alguém mexer nessa linha; depois liga a sincronização;
      • orçamento do MC VAZIO → a planilha do portal é a base: importa (o mesmo caminho do editar) e liga;
      • a obra não tem orçamento no MC → avisa (crie o orçamento vazio no MC, ou use 🆕 Criar novo)."""
    endereco, obra_id = str(reg.get("obra") or ""), reg["obra_id"]
    dados = dict(reg.get("dados") or {})
    linhas = dados.get("linhas") or []
    if not lista:
        return "ERRO", {"msg": "a lista de orçamentos do Mais Controle veio vazia — não dá para saber se esta obra já tem orçamento; nada foi gravado."}
    obra, _ = achar_orcamento(lista, endereco)
    if not obra:
        return "ERRO", {"msg": "LIGAR: não há orçamento desta obra no Mais Controle (endereço %s). Crie o orçamento vazio no MC "
                               "e envie de novo, ou use 🆕 Criar novo." % endereco}
    if len(obra) > 1:
        nomes = "; ".join(str(nome_planning(p) or p.get("id")) for p in obra[:5])
        return "ERRO", {"msg": "LIGAR: achei %d orçamentos com o endereço %s no MC (%s) — não sei qual ligar" % (len(obra), endereco, nomes)}
    p = obra[0]
    pid = str(p.get("id") or "")
    itens = mc.itens(pid, "WORK")
    nome_mc = nome_planning(p) or pid
    c = resumo_comparacao(itens, linhas)
    if c["itens_mc"] == 0:
        log("%s: LIGAR com o orçamento do MC vazio — a planilha do portal é a base (importa)" % endereco)
        sit, robo = preve_orcamento(mc, lista, reg)
        robo["msg"] = "LIGAR: o orçamento \"%s\" do MC estava vazio, a planilha do portal foi a base. %s" % (nome_mc, robo.get("msg") or "")
        return sit, robo
    copia = guardar_copia(endereco, obra_id, "orcamento", p, itens)
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import sincronizar_orcamento_mc as SY
    mc_ret, pt_ret = SY.retrato_mc(itens), SY.retrato_portal(linhas)
    # só os códigos que ESTÃO no MC: quantidade do MC (iguais ficam como estão) ou linha nova vinda do MC
    acoes = [(cd, mc_ret[cd]["q"]) for cd in sorted(mc_ret) if abs(SY._f(mc_ret[cd]["q"]) - SY._f(pt_ret.get(cd))) > SY.TOL]
    novas, feitos = SY.aplicar_no_portal(linhas, mc_ret, acoes)
    so_portal = sorted(cd for cd in pt_ret if cd not in mc_ret)
    for l in novas:                       # fica no portal, destacado; não vai a 0 e não vai ao MC agora
        if str(l.get("cod") or "") in so_portal and SY._f(l.get("q")) > SY.TOL:
            l["mc"] = SY.SO_PORTAL
            feitos.append("só no portal (fica, destacado): %s" % str(l.get("nome") or l.get("cod"))[:40])
    iguais = sum(1 for cd in mc_ret if cd in pt_ret and abs(SY._f(mc_ret[cd]["q"]) - SY._f(pt_ret[cd])) <= SY.TOL)
    sem_cod_mc = sum(1 for i in itens if not SY.eh_etapa(i) and not SY.codigo_item(i))
    base = {"planning_id": pid, "planning_nome": nome_mc, "copia": copia, "modo": "ligar"}
    n = {"iguais": iguais, "mudou": sum(f.startswith("quantidade") for f in feitos),
         "incluiu": sum(f.startswith("incluído") for f in feitos), "so_portal": len(so_portal), "sem_codigo_mc": sem_cod_mc}
    texto = ("o orçamento \"%s\" do MC (%d itens, %s) foi relacionado com o portal pelo código: %d iguais, %d com a "
             "quantidade do MC, %d vieram do MC, %d só no portal (ficam, destacados)%s"
             % (nome_mc, c["itens_mc"], moeda(c["total_mc"]), n["iguais"], n["mudou"], n["incluiu"], n["so_portal"],
                "; %d item(ns) do MC sem código não entram no portal" % sem_cod_mc if sem_cod_mc else ""))
    if not pode_gravar():
        return "PRÉVIA PRONTA", dict(base, msg="LIGAR (simulado): %s. Não gravei: %s." % (texto, sem_chave()), ligar=n,
                                     amostra=feitos[:20])
    versao = reg.get("versao")
    if feitos:
        dados["linhas"] = novas
        dados["total"] = total_linhas(novas)
        nova = sb.gravar_dados_se_versao(obra_id, versao, dados)
        if nova is None:
            return "ERRO", dict(base, msg="LIGAR: alguém salvou a planilha no portal enquanto o robô trabalhava — nada foi "
                                          "mudado; envie de novo.")
        versao, linhas = nova, novas
    for f in feitos:
        log("  " + f)
    _ligar = {"ligado": True, "planning_id": pid, "desde": agora(), "versao_portal": versao,
              "passada_em": agora(), "mc_lido_em": agora(),
              "retrato": SY.guardar(mc_ret, SY.retrato_portal(linhas)), "historico": []}
    return "FEITO", dict(base, _sync=_ligar, ligar=n, amostra=feitos[:20],
                         msg="LIGADO: %s. Sincronização ligada — daqui em diante portal e MC ficam iguais." % texto)


def etapa2_importar(mc: "Orcamento", reg: dict, p: dict, pid: str) -> tuple[str, dict]:
    """Monta a planilha de importação do MC com a prévia salva no portal e, com a chave do dono
    (_central\\ORCAMENTO_APLICAR.txt), importa no orçamento VAZIO do MC. Sem a chave: só monta e guarda a planilha."""
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    import planilha_importacao_mc as PL
    dados = reg.get("dados") or {}
    modelo = json.loads(arquivo_do_portal("orcamento/modelo-casa-rua.json").read_text(encoding="utf-8"))
    r = PL.montar(dados.get("linhas") or [], modelo.get("etapas") or [], dados.get("nomes_etapa") or {})
    if not r["itens"]:
        raise RuntimeError("a planilha do portal não tem itens com quantidade e código do MC")
    if r["itens"] > PL.MAX_ITENS:
        raise RuntimeError("são %d itens — o MC importa no máximo %d por vez" % (r["itens"], PL.MAX_ITENS))
    xlsx = PL.xlsx_bytes(str(arquivo_do_portal("orcamento/modelo-importacao-mc.xlsx")), r["linhas"])
    endereco = str(reg.get("obra") or reg["obra_id"])
    nome_arq = "Importar no MC - %s.xlsx" % re.sub(r"[^A-Za-z0-9 ._-]", "", endereco).strip()
    pasta = pathlib.Path(os.environ.get("ORC_BACKUP_DIR") or (pathlib.Path(__file__).resolve().parent / "backups"))
    pasta.mkdir(parents=True, exist_ok=True)
    (pasta / ("%s %s" % (dt.datetime.now().strftime("%Y-%m-%d %H%M%S"), nome_arq))).write_bytes(xlsx)
    resumo = "%d etapas e %d itens (%s)%s%s" % (
        r["etapas"], r["itens"], moeda(r["total"]),
        "; %d linha(s) com quantidade 0 ficaram de fora" % r["fora"] if r["fora"] else "",
        "; %d linha(s) sem código do MC ficaram de fora (%s)" % (len(r["sem_codigo"]), ", ".join(x[:30] for x in r["sem_codigo"][:4]))
        if r["sem_codigo"] else "")
    log("planilha de importação: %s" % resumo)
    if not pode_gravar():
        return "PRÉVIA PRONTA", {"msg": "Planilha de importação pronta: %s. Não gravei: %s. Nada foi gravado no MC."
                                        % (resumo, sem_chave()), "importacao": "simulada"}
    if ((p.get("editionModeInfo") or {}).get("editionEnabled")) is False:
        raise RuntimeError("o orçamento está com \"Editar Orçamento\" desligado no MC — ligue e envie de novo")
    import importar_orcamento_mc as IM
    res = IM.Importacao(mc.aba, mc.cab, log).importar(pid, nome_arq, xlsx, r["mapa"])
    depois = mc.itens(pid, "WORK")
    c2 = resumo_comparacao(depois, dados.get("linhas") or [])
    import sincronizar_orcamento_mc as SY
    ret_mc = SY.retrato_mc(depois)
    _ligar = {"ligado": True, "planning_id": pid, "desde": agora(), "versao_portal": reg.get("versao"),
              "passada_em": agora(), "mc_lido_em": agora(),
              "retrato": SY.guardar(ret_mc, SY.retrato_portal(dados.get("linhas") or [])), "historico": []}
    return "FEITO", {"_sync": _ligar, "msg": "IMPORTADO NO MC: %s. Agora o orçamento do MC tem %d etapas e %d itens (%s); vínculos ao catálogo "
                            "conferidos pelo código (%d corrigidos)." % (resumo, c2["etapas_mc"], c2["itens_mc"], moeda(c2["total_mc"]),
                                                                        res["corrigidos"]),
                     "importacao": res.get("sessao"), "itens_mc_depois": c2["itens_mc"], "total_mc_depois": c2["total_mc"]}


def preve_contrato(mc: "Orcamento", lista: list, reg: dict, item: str) -> tuple[str, dict]:
    endereco, obra_id = str(reg.get("obra") or ""), reg["obra_id"]
    ct = contrato_do_portal(reg.get("dados") or {}, item)
    if not ct:
        return "ERRO", {"msg": "o contrato %s não está na planilha salva da obra" % item[3:]}
    linhas = ct.get("linhas") or []
    total_pt = sum(float(l.get("q") or 0) * float(l.get("preco") or 0) for l in linhas)
    casas = len({l.get("casa") for l in linhas})
    bate, todos = achar_contratos(lista, endereco, ct)
    if not bate:
        outros = "; ".join(str(nome_planning(p) or p.get("id")) for p in todos[:5])
        return "PRÉVIA PRONTA", {"msg": "não há o contrato %s (%s) desta obra no Mais Controle%s — na etapa 2 o robô cria pelo modelo, "
                                        "%d casa(s), %s. Nada foi gravado no MC ainda."
                                        % (ct.get("id"), ct.get("modelo") or "", (" (contratos da obra no MC: %s)" % outros) if outros else "",
                                           casas, moeda(total_pt)),
                                 "planning_id": "", "itens_mc": 0, "total_portal": round(total_pt, 2)}
    if len(bate) > 1:
        nomes = "; ".join(str(nome_planning(p) or p.get("id")) for p in bate[:5])
        return "ERRO", {"msg": "achei %d contratos %s desta obra no MC (%s) — não sei qual acertar" % (len(bate), ct.get("id"), nomes)}
    p = bate[0]
    pid = str(p.get("id") or "")
    itens = mc.itens(pid, "CONTRACT")
    copia = guardar_copia(endereco, obra_id, item, p, itens)
    etapas = [i for i in itens if str(i.get("discriminator") or "").upper() == "STAGE"]
    so_itens = [i for i in itens if str(i.get("discriminator") or "").upper() != "STAGE"]
    total_mc = 0.0
    for i in so_itens:
        try:
            total_mc += float(i.get("totalCost") or 0)
        except (TypeError, ValueError):
            pass
    nome_mc = nome_planning(p) or pid
    msg = ("prévia: o contrato \"%s\" do MC tem %d etapas e %d itens (%s); o do portal tem %d casa(s) e %d linhas (%s). "
           "Nada foi gravado no MC ainda." % (nome_mc, len(etapas), len(so_itens), moeda(total_mc), casas, len(linhas), moeda(total_pt)))
    return "PRÉVIA PRONTA", {"msg": msg, "planning_id": pid, "planning_nome": nome_mc, "copia": copia,
                             "etapas_mc": len(etapas), "itens_mc": len(so_itens), "total_mc": round(total_mc, 2),
                             "total_portal": round(total_pt, 2)}


# ------------------------------------------------------------------------------------------- --esquema (só lê)
INTERESSE = re.compile(r"plann|task|stage|item|contract|budget|work|calculation|link|measure|medic", re.I)


def esquema(mc: "Orcamento") -> dict:
    """17/11: para a ETAPA 2 (gravar) ser escrita sem chutar nome de comando: lista, pela introspecção do GraphQL do
    orçamento, todas as MUTATIONS (com os argumentos) e os tipos de entrada/enum que elas usam, e as queries.
    Só LÊ o esquema — não chama nenhuma mutation."""
    d = mc.q("""{ __schema { mutationType { name } queryType { name } } }""").get("__schema") or {}
    mut_nome = (d.get("mutationType") or {}).get("name") or "Mutation"
    tipos, fila, vistos = {}, [], set()

    def anota(t):
        k, n = mc.base(t)
        if k in ("INPUT_OBJECT", "ENUM", "OBJECT") and n and n not in vistos and not n.startswith("__"):
            vistos.add(n)
            fila.append(n)

    def tipo_txt(t):
        if t["kind"] == "NON_NULL":
            return tipo_txt(t["ofType"]) + "!"
        if t["kind"] == "LIST":
            return "[%s]" % tipo_txt(t["ofType"])
        return t["name"]

    muts = []
    for f in mc.tipo(mut_nome).get("fields") or []:
        args = [{"nome": a["name"], "tipo": tipo_txt(a["type"])} for a in f.get("args") or []]
        muts.append({"nome": f["name"], "args": args, "devolve": tipo_txt(f["type"])})
        if INTERESSE.search(f["name"]):
            for a in f.get("args") or []:
                anota(a["type"])
            anota(f["type"])
    qs = [{"nome": f["name"], "args": [{"nome": a["name"], "tipo": tipo_txt(a["type"])} for a in f.get("args") or []]}
          for f in mc.tipo((d.get("queryType") or {}).get("name") or "Query").get("fields") or []]
    n = 0
    while fila and n < 120:
        nome = fila.pop(0)
        n += 1
        t = mc.tipo(nome)
        if t.get("kind") == "ENUM" or t.get("enumValues"):
            tipos[nome] = {"enum": [e["name"] for e in t.get("enumValues") or []]}
            continue
        campos = t.get("inputFields") if t.get("inputFields") else t.get("fields")
        tipos[nome] = {"campos": [{"nome": c["name"], "tipo": tipo_txt(c["type"])} for c in campos or []]}
        if t.get("inputFields"):
            for c in campos or []:
                anota(c["type"])
    return {"lido_em": agora(), "host": HOST_ORC, "mutations": muts, "queries": qs, "tipos": tipos}


# ------------------------------------------------------------------------------------------- principal
MAX_POR_RODADA = 12


def main() -> int:
    global SO_LER
    so_obra = None
    if "--obra" in sys.argv:
        i = sys.argv.index("--obra")
        so_obra = re.sub(r"[^0-9a-f]", "", (sys.argv[i + 1] if len(sys.argv) > i + 1 else "").lower())
        SO_LER = True       # 01/12: --obra nunca grava (antes, com a chave do dono, o --obra importaria)
    try:
        sb = Supa.do_ambiente()
    except RuntimeError as e:
        log("FALHOU: %s" % e)
        return 1
    if "--esquema" in sys.argv:
        return main_esquema()
    if "--ligar" in sys.argv:        # 30/11: liga a sincronização de uma obra cujo orçamento já está no MC (ex.: importado à mão)
        i = sys.argv.index("--ligar")
        return main_ligar(sb, re.sub(r"[^0-9a-f]", "", (sys.argv[i + 1] if len(sys.argv) > i + 1 else "").lower()))
    if so_obra:       # só lê e mostra: o orçamento e todos os contratos da obra, sem mexer em pedido nenhum
        reg = sb.obra(so_obra)
        if not reg:
            log("FALHOU: obra %s sem planilha salva no portal" % so_obra)
            return 1
        tarefas = [(reg, "orcamento", "")] + [(reg, "ct:%s" % k.get("id"), "") for k in (reg.get("dados") or {}).get("contratos") or []]
    else:
        tarefas = pendentes(sb.fila())[:MAX_POR_RODADA]
        if not tarefas:
            return main_sincronizar(sb)
    log("%d item(ns) para atender" % len(tarefas))

    def marcar(obra_id: str, item: str, pedido_em: str, situacao: str, robo: dict) -> None:
        """Relê o envio antes de gravar: se a Paula desbloqueou ou alguém mandou de novo no meio, não desfaz nada —
        só atualiza a situação e o robo DESTE item, DESTE pedido."""
        if so_obra:
            return
        e = norm_envio((sb.obra(obra_id) or {}).get("envio"))
        x = (e.get("itens") or {}).get(item)
        if not isinstance(x, dict) or str(x.get("pedido_em") or "") != pedido_em:
            log("o envio de %s mudou no portal enquanto eu trabalhava (novo pedido) — não gravo o resultado deste" % item)
            return
        x["situacao"] = situacao
        x["robo"] = dict(x.get("robo") or {}, **robo)
        e["itens"][item] = x
        e["tem_fila"] = tem_fila(e)
        sb.gravar_envio(obra_id, e)

    for reg, item, ped in tarefas:
        marcar(reg["obra_id"], item, ped, "TRABALHANDO", {"inicio": agora(), "msg": "o robô do servidor está lendo o Mais Controle"})

    def erro_todos(msg: str) -> None:
        for reg, item, ped in tarefas:
            marcar(reg["obra_id"], item, ped, "ERRO", {"fim": agora(), "msg": msg})

    clone = os.environ.get("PORTAL_CLONE", "").strip()       # o rodar_orcamento.py põe: a aba do porteiro vem de lá
    if clone and clone not in sys.path:
        sys.path.insert(0, clone)
    try:
        from venda.mc.porteiro import AbaPorteiro, PorteiroErro
    except Exception as e:
        erro_todos("o robô não achou o porteiro no clone do portal (%s)" % type(e).__name__)
        log("FALHOU: sem venda.mc.porteiro (%s)" % e)
        return 1
    try:
        aba = AbaPorteiro.abrir()
    except PorteiroErro as e:
        erro_todos("o Chrome do porteiro não respondeu ou não está logado no MC — desbloqueie e envie de novo mais tarde")
        log("FALHOU: %s" % e)
        return 1
    falhas = 0
    try:
        try:
            mc = Orcamento(aba)
            mc.capturar()
        except Exception as e:
            erro_todos("o robô parou ao abrir a tela de orçamentos do MC: %s" % str(e)[:250])
            log("FALHOU: %s: %s" % (type(e).__name__, str(e)[:300]))
            return 1
        lista_toda = None

        def lista_da_obra(endereco: str) -> list:
            """30/11: como a pessoa faz — busca o nome da obra na tela de Orçamentos. Nada achado: confere na lista
            inteira (busca vazia pode ser só a palavra escrita diferente no MC)."""
            nonlocal lista_toda
            try:
                achou = mc.orcamentos(endereco)
            except Exception as e:
                log("busca pelo nome falhou (%s) — vou na lista inteira" % str(e)[:200])
                achou = []
            if achou:
                return achou
            if lista_toda is None:
                lista_toda = mc.orcamentos()
                log("orçamentos/contratos no MC: %d" % len(lista_toda))
            return lista_toda
        lista = []
        if DESCOBRIR and lista:
            log("DESCOBRIR campos de um orçamento:", ", ".join(sorted(lista[0].keys())))
            ops = sorted({str(p.get("planningOption")) for p in lista})
            log("DESCOBRIR planningOption:", ", ".join(ops))
        for reg, item, ped in tarefas:
            endereco = str(reg.get("obra") or "")
            try:
                lista = lista_da_obra(endereco)
                modo = str((norm_envio(reg.get("envio")).get("itens") or {}).get(item, {}).get("modo") or "editar").lower()
                if item == "orcamento" and modo == "ligar":
                    # 01/12/2026 — "🔗 Só ligar a sincronização" (MC com itens = base; vazio = importa o portal)
                    sit, robo = ligar_orcamento(mc, sb, lista, reg)
                elif item == "orcamento" and modo == "novo" and not so_obra:
                    # 01/12/2026 — modo "Criar novo orçamento" (novo_orcamento_mc.py); "editar" continua como estava
                    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
                    import novo_orcamento_mc as NOVO
                    gravar = pode_gravar()
                    log("%s: modo NOVO%s" % (endereco, "" if gravar else " (simulado — sem a chave do dono)"))
                    sit, robo = NOVO.modo_novo(mc, reg, lista, sys.modules[__name__], gravar, log)
                    lista_toda = None
                else:
                    sit, robo = preve_orcamento(mc, lista, reg) if item == "orcamento" else preve_contrato(mc, lista, reg, item)
            except Exception as e:
                sit, robo = "ERRO", {"msg": "o robô parou: %s" % str(e)[:300]}
            robo["fim"] = agora()
            liga = robo.pop("_sync", None)
            marcar(reg["obra_id"], item, ped, sit, robo)
            if liga and not so_obra:
                try:
                    sb.gravar_sync(reg["obra_id"], liga)
                    log("sincronização portal ⇄ MC ligada para %s" % endereco)
                except Exception as e:
                    log("aviso: não consegui ligar a sincronização de %s: %s" % (endereco, str(e)[:200]))
            falhas += sit == "ERRO"
            log("%s %s %s: %s" % ("FALHOU" if sit == "ERRO" else "OK", endereco, item, robo.get("msg")))
        log("%s: %d item(ns), %d com erro" % ("OK" if not falhas else "FALHOU", len(tarefas), falhas))
        return 1 if falhas else 0
    finally:
        fechar_seguro(aba)


SYNC_MC_MIN = int(os.environ.get("ORC_SYNC_MC_MIN") or 10)     # de quantos em quantos minutos o robô relê o MC de cada obra
SYNC_MAX_POR_RODADA = 4


def _quando(s) -> float:
    try:
        return dt.datetime.fromisoformat(str(s).replace("Z", "+00:00")).timestamp()
    except Exception:
        return 0.0


def main_sincronizar(sb: "Supa") -> int:
    """30/11/2026 — portal ⇄ MC sempre iguais nas obras já importadas pelo robô (envio.sync.ligado).
    Planilha salva no portal → na próxima rodada (2 min). Mudança no MC → na releitura (a cada SYNC_MC_MIN)."""
    try:
        regs = sb.ligadas()
    except Exception as e:
        log("OK: nada na fila (a lista de obras sincronizadas falhou: %s)" % str(e)[:200])
        return 0
    agora_s = dt.datetime.now(dt.timezone.utc).timestamp()
    vez = []
    for r in regs:
        sy = ((r.get("envio") or {}).get("sync")) or {}
        portal_mudou = str(sy.get("versao_portal")) != str(r.get("versao"))
        mc_vencido = agora_s - _quando(sy.get("mc_lido_em")) >= SYNC_MC_MIN * 60
        if portal_mudou or mc_vencido:
            vez.append((0 if portal_mudou else 1, _quando(sy.get("mc_lido_em")), r))
    if not vez:
        log("OK: nada na fila; %d obra(s) sincronizada(s) em dia" % len(regs))
        return 0
    vez = [x[2] for x in sorted(vez, key=lambda x: (x[0], x[1]))][:SYNC_MAX_POR_RODADA]
    gravar = pode_gravar()
    clone = os.environ.get("PORTAL_CLONE", "").strip()
    if clone and clone not in sys.path:
        sys.path.insert(0, clone)
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    from venda.mc.porteiro import AbaPorteiro, PorteiroErro
    import sincronizar_orcamento_mc as SY
    try:
        aba = AbaPorteiro.abrir()
    except PorteiroErro as e:
        log("FALHOU: sincronização: o Chrome do porteiro não respondeu (%s)" % e)
        return 1
    falhas = 0
    try:
        mc = Orcamento(aba)
        mc.capturar()
        for reg in vez:
            try:
                msg = sincronizar_obra(sb, mc, SY, reg, gravar)
                log("OK sincronização %s: %s" % (reg.get("obra"), msg))
            except Exception as e:
                falhas += 1
                log("FALHOU sincronização %s: %s" % (reg.get("obra"), str(e)[:300]))
                try:
                    sy = dict(((reg.get("envio") or {}).get("sync")) or {})
                    sy["ultimo"] = {"quando": agora(), "erro": str(e)[:300]}
                    sy["mc_lido_em"] = agora()          # não fica tentando a cada 2 min; volta na próxima releitura
                    sb.gravar_sync(reg["obra_id"], sy)
                except Exception:
                    pass
        log("%s: sincronização de %d obra(s), %d com erro" % ("OK" if not falhas else "FALHOU", len(vez), falhas))
        return 1 if falhas else 0
    finally:
        fechar_seguro(aba)


def main_ligar(sb: "Supa", obra_id: str) -> int:
    reg = sb.obra(obra_id) if obra_id else None
    if not reg:
        log("FALHOU: obra %s sem planilha salva no portal" % obra_id)
        return 1
    clone = os.environ.get("PORTAL_CLONE", "").strip()
    if clone and clone not in sys.path:
        sys.path.insert(0, clone)
    sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
    from venda.mc.porteiro import AbaPorteiro
    import sincronizar_orcamento_mc as SY
    aba = AbaPorteiro.abrir()
    try:
        mc = Orcamento(aba)
        mc.capturar()
        endereco = str(reg.get("obra") or "")
        obra, _ = achar_orcamento(mc.orcamentos(endereco) or mc.orcamentos(), endereco)
        if len(obra) != 1:
            log("FALHOU: achei %d orçamentos da obra %s no MC (preciso de 1)" % (len(obra), endereco))
            return 1
        pid = str(obra[0].get("id"))
        itens = mc.itens(pid, "WORK")
        sy = {"ligado": True, "planning_id": pid, "desde": agora(), "versao_portal": reg.get("versao"),
              "passada_em": agora(), "mc_lido_em": agora(), "historico": [],
              "retrato": SY.guardar(SY.retrato_mc(itens), SY.retrato_portal(((reg.get("dados") or {}).get("linhas")) or []))}
        pl = SY.plano(sy["retrato"], SY.retrato_mc(itens), SY.retrato_portal(((reg.get("dados") or {}).get("linhas")) or []), False)
        sb.gravar_sync(reg["obra_id"], sy)
        log("OK: sincronização ligada para %s (%s, %d itens no MC). Diferenças de hoje que ficam como estão: %d" % (
            endereco, nome_planning(obra[0]), len(itens), len(pl["no_mc"]) + len(pl["no_portal"])))
        return 0
    finally:
        fechar_seguro(aba)


def sincronizar_obra(sb: "Supa", mc: "Orcamento", SY, reg: dict, gravar: bool) -> str:
    sy = dict(((reg.get("envio") or {}).get("sync")) or {})
    pid = sy.get("planning_id")
    if not pid:
        raise RuntimeError("sincronização sem o id do orçamento do MC")
    dados = dict(reg.get("dados") or {})
    linhas = dados.get("linhas") or []
    itens = mc.itens(pid, "WORK")
    mc_ret, pt_ret = SY.retrato_mc(itens), SY.retrato_portal(linhas)
    portal_depois = _quando(reg.get("salvo_em")) > _quando(sy.get("passada_em"))
    pl = SY.plano(sy.get("retrato") or {}, mc_ret, pt_ret, portal_depois)
    ed = SY.EditorMC(mc, pid, log)
    feitos_mc, avisos = SY.aplicar_no_mc(ed, itens, mc_ret, linhas, pl["no_mc"], gravar)
    novas, feitos_pt = SY.aplicar_no_portal(linhas, mc_ret, pl["no_portal"])
    versao = reg.get("versao")
    if pl["conflitos"]:
        avisos.append("%d item(ns) mudaram no portal e no MC ao mesmo tempo — valeu o %s" % (
            len(pl["conflitos"]), "portal" if portal_depois else "MC"))
    resumo = "; ".join(feitos_mc + feitos_pt) or "nada mudou"
    if not gravar:
        sy["ultimo"] = {"quando": agora(), "simulado": True, "feitos": (feitos_mc + feitos_pt)[:40], "avisos": avisos[:20],
                        "msg": "falta a chave do dono (_central\\ORCAMENTO_APLICAR.txt) — o robô só mostra o que faria"}
        sy["mc_lido_em"] = agora()
        sb.gravar_sync(reg["obra_id"], sy)
        return "SIMULADO (sem a chave): " + resumo
    if feitos_mc:
        itens = mc.itens(pid, "WORK")
    # 01/12: linha "só no portal" (do ligar) que já foi ao MC perde o destaque
    novas, n_limpo = SY.limpar_so_portal(novas, SY.retrato_mc(itens))
    if feitos_pt or n_limpo:
        dados["linhas"] = novas
        dados["total"] = total_linhas(novas)          # 01/12: o portal mostra dados.total
        nova = sb.gravar_dados_se_versao(reg["obra_id"], versao, dados)
        if nova is None:
            feitos_pt = []
            avisos.append("alguém salvou a planilha no portal enquanto o robô trabalhava — as mudanças do MC entram na próxima rodada")
        else:
            versao, linhas = nova, novas
    novo_ret = SY.guardar(SY.retrato_mc(itens), SY.retrato_portal(linhas))
    if avisos and not feitos_pt and any("enquanto o robô" in a for a in avisos):
        novo_ret["portal"] = (sy.get("retrato") or {}).get("portal") or {}     # o portal ainda não recebeu: compara de novo depois
    hist = list(sy.get("historico") or [])
    if feitos_mc or feitos_pt or avisos:
        hist = ([{"quando": agora(), "feitos": (feitos_mc + feitos_pt)[:40], "avisos": avisos[:20]}] + hist)[:30]
    sy.update({"retrato": novo_ret, "versao_portal": versao, "passada_em": agora(), "mc_lido_em": agora(),
               "ultimo": {"quando": agora(), "feitos": (feitos_mc + feitos_pt)[:40], "avisos": avisos[:20]}, "historico": hist})
    sb.gravar_sync(reg["obra_id"], sy)
    return resumo + (" · avisos: " + "; ".join(avisos) if avisos else "")


def main_esquema() -> int:
    clone = os.environ.get("PORTAL_CLONE", "").strip()
    if clone and clone not in sys.path:
        sys.path.insert(0, clone)
    from venda.mc.porteiro import AbaPorteiro, PorteiroErro
    try:
        aba = AbaPorteiro.abrir()
    except PorteiroErro as e:
        log("FALHOU: %s" % e)
        return 1
    try:
        mc = Orcamento(aba)
        mc.capturar()
        e = esquema(mc)
        pasta = pathlib.Path(os.environ.get("ORC_BACKUP_DIR") or (pathlib.Path(__file__).resolve().parent / "backups")).parent.parent / "logs"
        pasta.mkdir(parents=True, exist_ok=True)
        arq = pasta / "esquema-orcamento-mc.json"
        arq.write_text(json.dumps(e, ensure_ascii=False, indent=1), encoding="utf-8")
        for m in e["mutations"]:
            if INTERESSE.search(m["nome"]):
                log("MUTATION %s(%s) -> %s" % (m["nome"], ", ".join("%s: %s" % (a["nome"], a["tipo"]) for a in m["args"]), m["devolve"]))
        log("OK: esquema salvo em %s — %d mutations, %d queries, %d tipos" % (arq, len(e["mutations"]), len(e["queries"]), len(e["tipos"])))
        return 0
    except Exception as e:
        log("FALHOU: %s: %s" % (type(e).__name__, str(e)[:300]))
        return 1
    finally:
        fechar_seguro(aba)


if __name__ == "__main__":
    armar_vigia()
    try:
        codigo = main()
    except Exception as e:
        log("FALHOU: %s: %s" % (type(e).__name__, str(e)[:300]))
        codigo = 1
    try:
        sys.stdout.flush()
        sys.stderr.flush()
    finally:
        os._exit(codigo)     # 18/11: sai DE VERDADE, mesmo com fio do Playwright pendurado (sys.exit esperaria)
