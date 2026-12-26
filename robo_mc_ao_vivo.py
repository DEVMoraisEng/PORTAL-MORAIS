#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""robo_mc_ao_vivo.py — o Tijolinho pergunta ao Mais Controle na hora (26/12/2026, Felipe: "Pelo robô, sem senha").

A tela pede (ação tijolinhoMc, PORTAL-API migration 0357), o portal põe "mc-ao-vivo" na FILA ROBÔ e o
servidor/robo_fila.py roda:

    python robo_mc_ao_vivo.py --busca <id do pedido> --obra "RB 24 QD 06 LT 26"

1. abre UMA aba no Chrome do porteiro, que já está logado (não faz login, não pede código, não usa senha);
2. acha a obra na lista de obras do Mais Controle;
3. lê os mesmos números da aba Gestão de custos: orçado por etapa, realizado por etapa, total realizado, pago e estoque;
4. devolve ao portal (POST /api/servico/base/tj-mc, com o token de serviço que os robôs da fila já usam).

SÓ LÊ: a lista de obras e o realizado por etapa (GET) e duas perguntas de leitura (QUERY_*), que o Mais Controle só aceita
por POST. Não há clique em tela nenhuma. Teto de PRAZO_S para tudo, para não segurar a fila. A última linha impressa vai
para o log público: só o código do resultado, sem nome de obra nem valor."""
from __future__ import annotations

import argparse
import datetime as dt
import json
import math
import os
import re
import sys
import threading
import unicodedata
import urllib.parse

LEGACY = "https://legacy-api.maiscontroleerp.com.br/maiscontrole/services"
HOST_LEGACY = "legacy-api.maiscontroleerp.com.br"
HOST_CORE = "prod-erp-api.maiscontroleerp.com.br"
GRAPHQL = "https://xjdcc586b8.execute-api.us-east-1.amazonaws.com/prod/graphql"
PRAZO_S = int(os.environ.get("MC_AO_VIVO_PRAZO_S") or 120)
MAX_PAGINAS = 20
TIPOS_REAL = ("manpowerAccomplished", "productAccomplished", "equipmentAccomplished", "otherAccomplished")
TIPOS_ETAPA = ("accomplishedManpowerCost", "accomplishedProductCost", "accomplishedEquipmentCost", "accomplishedOtherCost")

QUERY_ORCADO = """query ($specification: PlanningItemSpecificationInput!) {
  planningItems(specification: $specification) { index name itemName totalPlanned : totalCost evolution }
}"""
QUERY_REALIZADO = """query ($specification: WorkAccomplishedSpecificationInput!) {
  workAccomplished(specification: $specification) {
    workId manpowerAccomplished equipmentAccomplished otherAccomplished productAccomplished
  }
}"""


class ErroLeitura(RuntimeError):
    """codigo = o que vai para o portal (sem dado nenhum)."""

    def __init__(self, codigo: str):
        super().__init__(codigo)
        self.codigo = codigo


def log(msg: str) -> None:
    print(msg, file=sys.stderr, flush=True)


# ------------------------------------------------------------------ contas (puras)
def num(v) -> float:
    try:
        f = float(v or 0)
    except (TypeError, ValueError):
        return 0.0
    return 0.0 if math.isnan(f) or math.isinf(f) else f


def r2(v) -> float:
    return round(v + 0.0, 2)


_IGNORA = {"OBRA", "CASA", "RUA", "SETOR", "DA", "DE", "DO", "DAS", "DOS", "QD", "LT"}


def partes(nome) -> list:
    """'RB 24 QUADRA 06, LOTE 26' -> ['RB', '24', 'QD 6', 'LT 26']: quadra e lote ficam presos ao número deles."""
    s = unicodedata.normalize("NFD", str(nome or ""))
    s = "".join(c for c in s if not unicodedata.combining(c)).upper()
    s = re.sub(r"[^A-Z0-9]+", " ", s)
    s = re.sub(r"\b(?:QUADRA|QD|Q)(?=\s|\d|$)", "QD ", s)
    s = re.sub(r"\b(?:LOTES|LOTE|LT|L)(?=\s|\d|$)", "LT ", s)
    s = re.sub(r"\b0+(?=\d)", "", s)
    out, palavras, i = [], s.split(), 0
    while i < len(palavras):
        if palavras[i] in ("QD", "LT") and i + 1 < len(palavras) and palavras[i + 1][0].isdigit():
            out.append(palavras[i] + " " + palavras[i + 1])
            i += 2
            continue
        if palavras[i] not in _IGNORA:
            out.append(palavras[i])
        i += 1
    return out


def achar_obra(obras: list, pedido: str) -> tuple:
    """(obra, None) | (None, [nomes]) quando mais de uma serve | (None, []) quando nenhuma. Todas as partes do pedido
    têm de estar no nome: na dúvida, devolve a lista para a pessoa escolher, nunca chuta."""
    alvo = partes(pedido)
    if not alvo:
        return None, []
    servem = [o for o in obras if set(alvo) <= set(partes(o["nome"]))]
    iguais = [o for o in servem if sorted(partes(o["nome"])) == sorted(alvo)]
    if len(iguais) == 1:
        return iguais[0], None
    if len(servem) == 1:
        return servem[0], None
    return None, [o["nome"] for o in servem]


_UUID = re.compile(r"^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$", re.I)


def _uuid_em(obj, termo: str, prof: int = 0):
    """1º UUID cuja chave contém `termo` (a lista traz o id do planejamento em lugares diferentes)."""
    if prof > 4 or not isinstance(obj, dict):
        return None
    for k, v in obj.items():
        if termo in k.lower() and isinstance(v, str) and _UUID.match(v):
            return v
    for k, v in obj.items():
        if isinstance(v, dict):
            if termo in k.lower() and isinstance(v.get("id"), str) and _UUID.match(v["id"]):
                return v["id"]
            achado = _uuid_em(v, termo, prof + 1)
            if achado:
                return achado
    return None


def obra_do_item(item: dict) -> dict | None:
    obra_id = next((item[k] for k in ("workId", "work_id", "id") if isinstance(item.get(k), str) and _UUID.match(item[k])), None)
    plano = _uuid_em(item, "planning")
    nome = next((item[k].strip() for k in ("name", "workName", "description") if isinstance(item.get(k), str) and item[k].strip()), "")
    return {"id": obra_id, "plano": plano, "nome": re.sub(r"\s+", " ", nome)} if obra_id and plano and nome else None


def montar_doc(nome: str, orcado: list, etapas_real: list | None, total: dict, sem_estoque: dict | None, pago: dict | None,
               lido_em: str) -> dict:
    """A mesma conta da Gestão de custos (OR-ADO-REALIZADO/src/custos.py, conferida com a tela em 24/12)."""
    et: dict = {}
    for it in orcado or []:
        ind = str(it.get("index") or "").strip()
        if ind and "." not in ind:                      # subitem: já está somado na etapa
            et[ind] = {"nome": str(it.get("name") or it.get("itemName") or "").strip(), "orc": num(it.get("totalPlanned")),
                       "ev": num(it.get("evolution")), "real": 0.0}
    diretos = {str(r.get("index") or "").strip() for r in etapas_real or []}
    for r in etapas_real or []:
        ind = str(r.get("index") or "").strip()
        topo = ind.split(".")[0]
        if not ind or ("." in ind and topo in diretos):
            continue
        e = et.setdefault(topo, {"nome": "(fora do orçamento)", "orc": 0.0, "ev": 0.0, "real": 0.0})
        e["real"] += num(r.get("totalAccomplished")) or sum(num(r.get(t)) for t in TIPOS_ETAPA)

    def soma(d):
        return sum(num((d or {}).get(t)) for t in TIPOS_REAL)
    orc, real = sum(e["orc"] for e in et.values()), soma(total)
    base = soma(sem_estoque) if sem_estoque is not None else real
    ordem = sorted(et, key=lambda i: (0, int(i), "") if i.isdigit() else (1, 0, i))
    com = etapas_real is not None
    doc = {"obra": nome, "lido_em": lido_em, "orcado": r2(orc), "realizado": r2(real), "saldo": r2(orc - real),
           "pago": r2(soma(pago)) if pago is not None else None,
           "estoque": r2(max(0.0, real - base)) if sem_estoque is not None else None,
           "sem_apropriacao": r2(base - sum(e["real"] for e in et.values())) if com else None,
           "evolucao_fisica_pct": r2(sum(e["orc"] * e["ev"] for e in et.values()) / orc) if orc else None,
           "etapas": [{"etapa": (i + " " + et[i]["nome"]).strip(), "orcado": r2(et[i]["orc"]),
                       "realizado": r2(et[i]["real"]) if com else None,
                       "saldo": r2(et[i]["orc"] - et[i]["real"]) if com else None,
                       "evolucao_fisica_pct": r2(et[i]["ev"])} for i in ordem]}
    if not com:
        doc["sem_realizado_por_etapa"] = True
    return doc


# ------------------------------------------------------------------ Mais Controle (só leitura)
def _lista(corpo) -> list:
    if isinstance(corpo, dict):
        corpo = next((corpo[k] for k in ("content", "data", "items", "results") if isinstance(corpo.get(k), list)), None)
    if not isinstance(corpo, list):
        raise ErroLeitura("MC_RESPOSTA_ESTRANHA")
    return [x for x in corpo if isinstance(x, dict)]


class Leitor:
    def __init__(self, aba):
        self.aba = aba

    def _get(self, caminho: str, **q):
        url = LEGACY + caminho + "?" + urllib.parse.urlencode(q)
        for vez in (1, 2):
            st, txt = self.aba.fetch("GET", url, dict(self.aba.cabecalhos(HOST_LEGACY), accept="application/json"))
            if st not in (401, 403) or vez == 2:
                break
            self.aba.capturar(30)                       # a credencial desta parte vale pouco: a tela pega outra
        if st in (401, 403):
            raise ErroLeitura("MC_SEM_PERMISSAO")
        if st >= 300:
            raise ErroLeitura("MC_HTTP_%d" % st)
        return json.loads(txt or "null")

    def _perguntar(self, query: str, spec: dict) -> dict:
        """Pergunta de leitura. A credencial é a mesma do back-end novo (HOST_CORE), sem o "Bearer " na frente."""
        if query not in (QUERY_ORCADO, QUERY_REALIZADO):
            raise ErroLeitura("PERGUNTA_FORA_DA_LISTA")
        cab = self.aba.cabecalhos(HOST_CORE)
        auth = re.sub(r"^bearer\s+", "", cab.get("authorization") or "", flags=re.I)
        envio = {k: v for k, v in {"authorization": auth, "company-id": cab.get("company-id")}.items() if v}
        st, txt = self.aba.fetch("POST", GRAPHQL, envio, {"query": query, "variables": {"specification": spec}})
        if st >= 300:
            raise ErroLeitura("MC_CUSTOS_HTTP_%d" % st)
        j = json.loads(txt or "{}")
        if j.get("errors") or not isinstance(j.get("data"), dict):
            raise ErroLeitura("MC_CUSTOS_RECUSOU")
        return j["data"]

    def obras(self) -> list:
        out, pagina = [], 0
        while pagina < MAX_PAGINAS:
            corpo = self._get("/managements", page=pagina, size=100, sort="name,asc")
            itens = _lista(corpo)
            out += [o for o in map(obra_do_item, itens) if o]
            pagina += 1
            total = corpo.get("totalPages") if isinstance(corpo, dict) else None
            if not itens or (pagina >= total if isinstance(total, int) else len(itens) < 100):
                break
        if not out:
            raise ErroLeitura("MC_SEM_LISTA_DE_OBRAS")
        return out

    def _realizado(self, obra_id: str, tipo: str, estoque: str | None = None) -> dict:
        spec = {"workIds": [obra_id], "type": tipo}
        if estoque:
            spec["inventoryFetchType"] = estoque
        linhas = self._perguntar(QUERY_REALIZADO, spec).get("workAccomplished") or []
        return linhas[0] if linhas else {}

    def _opcional(self, f):
        try:
            return f()
        except Exception as e:      # noqa: BLE001 — complemento: sem ele a conta principal fica
            log("complemento não veio (%s)" % type(e).__name__)
            return None

    def custos(self, obra: dict, agora: str) -> dict:
        etapas = self._opcional(lambda: _lista(self._get("/managements/tasks-with-accomplished", planningId=obra["plano"])))
        orcado = self._perguntar(QUERY_ORCADO, {"planningId": obra["plano"]}).get("planningItems") or []
        total = self._realizado(obra["id"], "ALL", "ALL")
        sem = self._opcional(lambda: self._realizado(obra["id"], "ALL", "EXCEPT_INVENTORY"))
        pago = self._opcional(lambda: self._realizado(obra["id"], "PAID"))
        return montar_doc(obra["nome"], orcado, etapas, total, sem, pago, agora)


def ler(aba, pedido: str) -> dict:
    leitor = Leitor(aba)
    obra, varias = achar_obra(leitor.obras(), pedido)
    if obra is None:
        return {"ok": True, "doc": {"varias": varias[:12]}} if varias else {"ok": False, "erro": "OBRA_NAO_ACHADA"}
    fuso = dt.timezone(dt.timedelta(hours=-3))
    return {"ok": True, "doc": leitor.custos(obra, dt.datetime.now(fuso).isoformat(timespec="seconds"))}


def buscar(pedido: str) -> dict:
    from venda.mc.porteiro import AbaPorteiro, PorteiroErro
    try:
        aba = AbaPorteiro.abrir(espera=30)
    except PorteiroErro as e:
        log(str(e))
        return {"ok": False, "erro": "PORTEIRO_FORA"}
    try:
        return ler(aba, pedido)
    except ErroLeitura as e:
        return {"ok": False, "erro": e.codigo}
    except Exception as e:      # noqa: BLE001
        log("falhou: %s" % type(e).__name__)
        return {"ok": False, "erro": "FALHOU_" + type(e).__name__.upper()[:30]}
    finally:
        try:
            aba.fechar()
        except Exception:       # noqa: BLE001
            pass


def devolver(busca: int, corpo: dict) -> bool:
    import notion_portal
    try:
        return bool(notion_portal.Portal()._pedir("POST", "tj-mc", dict(corpo, id=busca)).get("ok"))
    except Exception as e:      # noqa: BLE001
        log("não consegui devolver ao portal: %s" % type(e).__name__)
        return False


def resumo(r: dict, entregue: bool) -> str:
    return json.dumps({"situacao": "FEITO" if r.get("ok") else "ERRO", "codigo": r.get("erro") or "OK", "devolvido": entregue})


def main(argv=None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--busca", type=int, required=True)
    ap.add_argument("--obra", required=True)
    a = ap.parse_args(argv)
    if a.busca <= 0 or not re.fullmatch(r"[A-Z0-9][A-Z0-9 ]{1,79}", a.obra):
        print(json.dumps({"situacao": "ERRO", "codigo": "PEDIDO_INVALIDO"}))
        return 1

    def estourou():
        r = {"ok": False, "erro": "DEMOROU"}
        print(resumo(r, devolver(a.busca, r)), flush=True)
        os._exit(0)
    vigia = threading.Timer(PRAZO_S, estourou)
    vigia.daemon = True
    vigia.start()
    r = buscar(a.obra)
    vigia.cancel()
    entregue = devolver(a.busca, r)
    print(resumo(r, entregue))
    return 0 if entregue else 1


if __name__ == "__main__":
    sys.exit(main())
