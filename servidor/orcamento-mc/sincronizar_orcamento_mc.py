# -*- coding: utf-8 -*-
"""
sincronizar_orcamento_mc.py — portal ⇄ Mais Controle sempre iguais (pedido do dono, 30/11/2026).

Vale para a obra cujo orçamento já foi IMPORTADO no MC pelo robô (envio.sync.ligado). A cada rodada:
  • o robô lê o orçamento do MC e a planilha do portal e compara com o RETRATO da última sincronização (envio.sync);
  • mudou só no portal  → muda no MC  (quantidade: updateItem · item novo: addItem + updateItem · item que saiu: removeTask);
  • mudou só no MC      → muda no portal (quantidade, linha nova marcada "incluído no MC", linha que saiu fica com q 0
                          e a marca "excluído no MC");
  • mudou nos dois      → vale a ÚLTIMA mudança (regra do dono, 30/11). O MC não guarda a hora da mudança do item
                          (só a versão), então: se o portal foi salvo DEPOIS da última passada do robô, o robô não sabe
                          qual veio por último → vale o portal e o aviso fica no relatório.
Comparação pelo CÓDIGO do MC (soma das linhas/itens com o mesmo código).

Comandos do MC (vistos na tela, teste no "sem orça 48" em 30/11/2026, tudo desfeito depois):
  updateItem(command:{isSinapiItem:false organizationUnitId task:{id,index,discriminator:ITEM,name,amount,…} version})
  addItem(command:{organizationUnitId task:{index,discriminator:ITEM,amount,planning:{id}}})  → item em branco
     + updateItem(… inputId | compositionId: id do CATÁLOGO, version 0)                         → liga ao catálogo
  removeTask(taskId)
  catálogo: inputByCode / compositionByCode (GraphQL do catálogo, vxz38jxl8j)

Gravar no MC exige a chave do dono (_central\\ORCAMENTO_APLICAR.txt). Sem ela: só calcula e conta o que faria.
"""
from __future__ import annotations

import datetime as dt
import json
import re

URL_CATALOGO = "https://vxz38jxl8j.execute-api.us-east-1.amazonaws.com/prod/graphql"
ORG_UNIT_PADRAO = "44df06b5-cefd-49c1-ac9c-60340f98ecaf"     # unidade "Morais Engenharia" no MC (visto em 30/11/2026)
TOL = 0.0001
ROBO = "Robô do MC"
SO_PORTAL = "só no portal"       # 01/12: linha que o "ligar" achou só no portal — fica, destacada, até ir ao MC


def agora() -> str:
    return dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds")


def _f(x) -> float:
    try:
        return float(x or 0)
    except (TypeError, ValueError):
        return 0.0


def codigo_item(it: dict) -> str:
    if it.get("code"):
        return str(it["code"])
    x = it.get("item") or {}
    for k in ("composition", "input"):
        c = (x.get(k) or {}).get("code") if isinstance(x.get(k), dict) else None
        if c:
            return str(c)
    return ""


def eh_etapa(it: dict) -> bool:
    return str(it.get("discriminator") or "").upper() == "STAGE"


# ------------------------------------------------------------------------------------------- retratos
def retrato_mc(itens: list) -> dict:
    """{código: {"q": soma, "v": "id:versão|…", "tasks": [itens]}} — a versão do MC sobe a cada mudança do item."""
    out = {}
    for it in itens:
        if eh_etapa(it):
            continue
        c = codigo_item(it)
        if not c:
            continue
        r = out.setdefault(c, {"q": 0.0, "v": [], "tasks": []})
        r["q"] += _f(it.get("amount"))
        r["v"].append("%s:%s" % (it.get("id"), it.get("version")))
        r["tasks"].append(it)
    for r in out.values():
        r["q"] = round(r["q"], 6)
        r["v"] = "|".join(sorted(r["v"]))
    return out


def retrato_portal(linhas: list) -> dict:
    out = {}
    for l in linhas or []:
        c = str(l.get("cod") or "").strip()
        if c:
            out[c] = round(out.get(c, 0.0) + _f(l.get("q")), 6)
    return {c: q for c, q in out.items() if q > TOL}


def guardar(mc_ret: dict, pt_ret: dict) -> dict:
    return {"mc": {c: {"q": r["q"], "v": r["v"]} for c, r in mc_ret.items()}, "portal": dict(pt_ret)}


# ------------------------------------------------------------------------------------------- o que fazer
def plano(snap: dict, mc_ret: dict, pt_ret: dict, portal_depois_da_passada: bool) -> dict:
    """{"no_mc": [(cod, q_alvo|None)], "no_portal": [(cod, q_alvo|None)], "conflitos": [cod]}"""
    s_mc, s_pt = snap.get("mc") or {}, snap.get("portal") or {}
    no_mc, no_pt, conflitos = [], [], []
    for c in sorted(set(mc_ret) | set(pt_ret) | set(s_mc) | set(s_pt)):
        m0, m1 = s_mc.get(c), mc_ret.get(c)
        p0, p1 = s_pt.get(c), pt_ret.get(c)
        mc_mudou = (m0 or {}).get("v") != (m1 or {}).get("v") or abs(_f((m0 or {}).get("q")) - _f((m1 or {}).get("q"))) > TOL
        pt_mudou = abs(_f(p0) - _f(p1)) > TOL
        q_mc, q_pt = (m1 or {}).get("q"), p1
        if abs(_f(q_mc) - _f(q_pt)) <= TOL:
            continue                                   # já estão iguais
        if pt_mudou and mc_mudou:
            conflitos.append(c)
            # a última vence: sem hora no MC, portal salvo depois da última passada = não dá para saber → vale o portal
            if portal_depois_da_passada:
                no_mc.append((c, q_pt))
            else:
                no_pt.append((c, q_mc))
        elif pt_mudou:
            no_mc.append((c, q_pt))
        elif mc_mudou:
            no_pt.append((c, q_mc))
        # nenhum lado mudou desde a última sincronização: diferença antiga (ex.: ligada à mão) — fica como está
    return {"no_mc": no_mc, "no_portal": no_pt, "conflitos": conflitos}


# ------------------------------------------------------------------------------------------- MC
class EditorMC:
    def __init__(self, mc, planning_id: str, log=print):
        self.mc, self.pid, self.log = mc, planning_id, log
        self.org = (mc.cab or {}).get("organization-unit-id") or ORG_UNIT_PADRAO
        self._cat = {}

    def catalogo(self, codigos: list) -> dict:
        """{código: ("INPUT"|"COMPOSITION", id do catálogo)}"""
        falta = [c for c in codigos if c not in self._cat]
        if falta:
            for tipo, campo in (("INPUT", "inputByCode"), ("COMPOSITION", "compositionByCode")):
                q = "query($c:[String],$o:Uuid!){%s(codes:$c,organizationUnitId:$o){id code}}" % campo
                d = self._q(URL_CATALOGO, q, {"c": falta, "o": self.org})
                for x in d.get(campo) or []:
                    if x.get("code") and x.get("id") and x["code"] not in self._cat:
                        self._cat[str(x["code"])] = (tipo, x["id"])
        return {c: self._cat[c] for c in codigos if c in self._cat}

    def _q(self, url: str, consulta: str, variaveis: dict) -> dict:
        if url != URL_CATALOGO:
            return self.mc.q(consulta, variaveis)
        st, txt = self.mc.aba.fetch("POST", url, dict(self.mc.cab, accept="application/json"),
                                    {"query": consulta, "variables": variaveis})
        if st >= 300:
            raise RuntimeError("catálogo do MC HTTP %s: %s" % (st, (txt or "")[:200]))
        j = json.loads(txt or "{}")
        if j.get("errors"):
            raise RuntimeError("catálogo do MC recusou: %s" % json.dumps(j["errors"], ensure_ascii=False)[:300])
        return j.get("data") or {}

    def _task(self, t: dict, amount: float) -> dict:
        p = t.get("prices") if isinstance(t.get("prices"), dict) else {}
        pr = {k: (p.get(k) if k in p else t.get(k)) for k in ("manpowerCost", "productCost", "equipmentCost", "otherCost",
                                                              "bdi", "manpowerBdi", "productBdi", "equipmentBdi", "otherBdi")}
        cal = t.get("calendar") if isinstance(t.get("calendar"), dict) else {}
        return {"id": t["id"], "index": t["index"], "discriminator": "ITEM", "name": t.get("name"), "amount": amount,
                "calculationMemory": t.get("calculationMemory"), "executionType": t.get("executionType"),
                "calendar": {"expectedTimeInDays": cal.get("expectedTimeInDays", t.get("expectedTimeInDays")) or 0,
                             "organizationUnitId": self.org},
                "prices": pr, "planning": {"id": self.pid},
                "calculationMemoryItems": t.get("calculationMemoryItems") or []}

    def mudar(self, t: dict, amount: float) -> None:
        q = ("mutation($i:_TaskInputType,$v:Int,$s:Boolean,$o:Uuid!){updateItem(command:{isSinapiItem:$s "
             "organizationUnitId:$o task:$i version:$v}){statusId}}")
        d = self.mc.q(q, {"i": self._task(t, amount), "v": int(t.get("version") or 0), "s": False, "o": self.org})
        if not (d.get("updateItem") or {}).get("statusId"):
            raise RuntimeError("o MC não aceitou mudar a quantidade de %s" % t.get("index"))

    def excluir(self, t: dict) -> None:
        d = self.mc.q("mutation($t:Uuid!){removeTask(taskId:$t)}", {"t": t["id"]})
        if d.get("removeTask") is not True:
            raise RuntimeError("o MC não aceitou excluir %s" % t.get("index"))

    def incluir(self, indice: str, cod: str, amount: float) -> dict:
        cat = self.catalogo([cod]).get(cod)
        if not cat:
            raise RuntimeError("o código %s não está no catálogo do MC" % cod)
        d = self.mc.q("mutation($i:_TaskInputType,$o:Uuid!){addItem(command:{organizationUnitId:$o task:$i}){statusId task{id version index}}}",
                      {"i": {"index": indice, "discriminator": "ITEM", "amount": amount, "planning": {"id": self.pid}}, "o": self.org})
        t = (d.get("addItem") or {}).get("task") or {}
        if not t.get("id"):
            raise RuntimeError("o MC não criou o item %s" % indice)
        campo = "inputId" if cat[0] == "INPUT" else "compositionId"
        q = ("mutation($i:_TaskInputType,$v:Int,$s:Boolean,$o:Uuid!,$c:Uuid){updateItem(command:{isSinapiItem:$s "
             "organizationUnitId:$o task:$i version:$v %s:$c}){statusId}}" % campo)
        try:
            d2 = self.mc.q(q, {"i": {"id": t["id"], "index": t.get("index") or indice, "discriminator": "ITEM", "amount": amount,
                                     "planning": {"id": self.pid}}, "v": int(t.get("version") or 0), "s": False, "o": self.org, "c": cat[1]})
            if not (d2.get("updateItem") or {}).get("statusId"):
                raise RuntimeError("sem statusId")
        except Exception as e:
            try:
                self.excluir({"id": t["id"], "index": indice})      # não deixa item em branco no MC
            except Exception:
                pass
            raise RuntimeError("o MC criou o item %s mas não ligou ao catálogo (%s) — desfeito" % (indice, str(e)[:150]))
        return t


def proximo_indice(itens: list, pai: str) -> str | None:
    """Próximo índice livre dentro da etapa `pai` do MC (ex.: "3.2" → "3.2.7"). None se a etapa não existe no MC."""
    if not any(eh_etapa(i) and str(i.get("index")) == pai for i in itens):
        return None
    n = 0
    for i in itens:
        ix = str(i.get("index") or "")
        if ix.startswith(pai + ".") and "." not in ix[len(pai) + 1:]:
            try:
                n = max(n, int(ix[len(pai) + 1:]))
            except ValueError:
                pass
    return "%s.%d" % (pai, n + 1)


def etapa_revit(itens: list) -> str | None:
    for i in itens:
        if eh_etapa(i) and "." not in str(i.get("index") or "") and "do revit" in str(i.get("name") or "").lower():
            return str(i["index"])
    return None


def aplicar_no_mc(ed: EditorMC, itens: list, mc_ret: dict, linhas: list, acoes: list, gravar: bool) -> tuple[list, list]:
    """Devolve (feitos, avisos). Sem `gravar`, só descreve."""
    feitos, avisos = [], []
    # 01/12/2026: primeiro muda quantidades, depois inclui e só no fim exclui — excluir pode renumerar os índices do MC
    # e o updateItem manda o índice do item; o addItem usa o próximo índice livre da etapa.
    acoes = sorted(acoes, key=lambda a: 2 if not a[1] or a[1] <= TOL else (0 if a[0] in mc_ret else 1))
    for cod, alvo in acoes:
        r = mc_ret.get(cod)
        nome = next((str(l.get("nome")) for l in linhas if str(l.get("cod")) == cod), (r or {}).get("tasks", [{}])[0].get("name", cod) if r else cod)
        try:
            if not alvo or alvo <= TOL:                                   # saiu do portal → exclui no MC
                if r:
                    for t in r["tasks"]:
                        if gravar:
                            ed.excluir(t)
                    feitos.append("excluído no MC: %s" % nome[:40])
            elif r:                                                       # quantidade nova
                ts = r["tasks"]
                outros = sum(_f(t.get("amount")) for t in ts[1:])
                q1 = round(alvo - outros, 6)
                if q1 <= TOL:
                    avisos.append("%s: aparece %d vezes no MC e a quantidade nova (%g) não cabe na primeira — ajuste à mão" % (nome[:40], len(ts), alvo))
                    continue
                if gravar:
                    ed.mudar(ts[0], q1)
                feitos.append("quantidade no MC: %s %g → %g" % (nome[:40], r["q"], alvo))
            else:                                                         # item novo
                l = next((l for l in linhas if str(l.get("cod")) == cod), {})
                pai = str(l.get("etapa") or "")
                if not re.match(r"^\d+(\.\d+)*$", pai):
                    pai = etapa_revit(itens) or ""
                ix = proximo_indice(itens, pai) if pai else None
                onde = pai
                if not ix and pai:                    # 01/12: etapa da linha não existe no MC → a etapa-mãe mais próxima
                    partes = pai.split(".")
                    while len(partes) > 1 and not ix:
                        partes = partes[:-1]
                        onde = ".".join(partes)
                        ix = proximo_indice(itens, onde)
                if not ix:
                    avisos.append("%s: a etapa %s não existe no orçamento do MC — inclua à mão" % (nome[:40], pai or "(sem etapa)"))
                    continue
                if gravar:
                    t = ed.incluir(ix, cod, alvo)
                    itens.append({"id": t.get("id"), "index": ix, "discriminator": "ITEM"})
                else:
                    itens.append({"id": "", "index": ix, "discriminator": "ITEM"})
                feitos.append("incluído no MC: %s (%g) em %s%s" % (nome[:40], alvo, ix,
                                                                     "" if onde == pai else " (a etapa %s não existe no MC)" % pai))
        except Exception as e:
            avisos.append("%s: %s" % (nome[:40], str(e)[:200]))
    return feitos, avisos


def limpar_so_portal(linhas: list, mc_ret: dict) -> tuple[list, int]:
    """01/12: a linha marcada "só no portal" cujo código já está no MC perde a marca. Devolve (linhas, quantas)."""
    n, out = 0, []
    for l in linhas or []:
        if l.get("mc") == SO_PORTAL and str(l.get("cod") or "") in mc_ret:
            l = dict(l)
            l.pop("mc", None)
            n += 1
        out.append(l)
    return out, n


def aplicar_no_portal(linhas: list, mc_ret: dict, acoes: list) -> tuple[list, list]:
    """Devolve (linhas novas, feitos). Linha que saiu no MC fica com q 0 e marcada (a pessoa vê e decide)."""
    novas = [dict(l) for l in linhas]
    feitos = []
    for cod, alvo in acoes:
        ls = [l for l in novas if str(l.get("cod")) == cod]
        r = mc_ret.get(cod)
        if ls:
            outros = sum(_f(l.get("q")) for l in ls[1:])
            q1 = max(0.0, round((alvo or 0) - outros, 6))
            if not alvo:
                for l in ls:
                    l["q"] = 0
                    l["mc"] = "excluído no MC"
                feitos.append("excluído no MC → portal com 0: %s" % str(ls[0].get("nome"))[:40])
            else:
                antes = ls[0].get("q")
                ls[0]["q"] = q1
                ls[0]["mc"] = "quantidade mudada no MC"
                feitos.append("quantidade no portal: %s %s → %g" % (str(ls[0].get("nome"))[:40], antes, q1))
        elif r and alvo:
            t = r["tasks"][0]
            ix = str(t.get("index") or "")
            pai = ix.rsplit(".", 1)[0] if "." in ix else ""
            custo = round(_f(t.get("totalCost")) / _f(t.get("amount")), 4) if _f(t.get("amount")) else 0
            un = ""
            for k in ("input", "composition"):
                x = (t.get("item") or {}).get(k)
                if isinstance(x, dict) and isinstance(x.get("unit"), dict):
                    un = x["unit"].get("name") or ""
            novas.append({"idx": "", "etapa": pai, "cod": cod, "nome": t.get("itemName") or t.get("name") or cod,
                          "un": un, "q": alvo, "custo": custo, "mc": "incluído no MC"})
            feitos.append("incluído no portal (veio do MC): %s" % str(t.get("itemName") or t.get("name") or cod)[:40])
    return novas, feitos
