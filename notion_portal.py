# -*- coding: utf-8 -*-
"""Robôs do servidor lendo e GRAVANDO pelo portal (banco), sem esperar o Notion (13/12/2026).

Hoje os robôs (robo_mc_*, fila de vendas) falam com a API do Notion. O que eles gravam leva de 13 a 22 minutos para
aparecer no portal (Notion -> espelho). Com ROBOS_FONTE=banco, os pedidos de PÁGINA às bases liberadas passam a ir
ao Worker do portal, com o token de serviço da Cloudflare Access:

  POST /databases/<id>/query   -> GET  /api/servico/base/<id>          (espelho, já no formato do Notion)
  GET  /pages/<id>             -> GET  /api/servico/base/pagina/<id> + a base
  PATCH /pages/<id>            -> POST /api/servico/base/<base> {operacao: atualizar | arquivar}
  POST /pages (parent = base)  -> POST /api/servico/base/<base> {operacao: criar}  (id local-<uuid> até a fila copiar)

  GET  /databases/<id>         -> GET  /api/servico/base/<id>          (23/12: colunas e opções, sem baixar as páginas)
  PATCH /databases/<id> só com listas de opções -> POST /api/servico/base/opcoes/<id>  (PORTAL-API 0304)

O portal grava no banco (aparece na hora) e a fila copia para o Notion. Outra mudança de ESQUEMA (/databases, /blocks) e
página com "children" continuam indo ao Notion (atender devolve None).

22/12 (PORTAL-API 0276): os anexos que os robôs baixam (contratos e comprovantes) vêm do Storage do portal, com link
assinado. 23/12: se o portal ainda não tiver a cópia de algum, o pedido falha (nada de buscar no Notion). O robô também
ENVIA arquivo pelo portal (enviar_arquivo).

DESLIGADO por padrão. Liga por robô: ROBOS_FONTE=banco no ambiente da tarefa. ROBOS_BANCO_BASES (ids separados por
vírgula) limita as bases; sem ela, valem todas as que o token lê no portal (portal_api.servico_leitura/escrita).
Uma base liberada lê E grava pelo portal: ler de um lado e gravar do outro faria o robô repetir trabalho.
Credencial: PORTAL_ROBOS_ID/PORTAL_ROBOS_SEGREDO ou o cofre do Windows ROBOS_PORTAL_COFRE (padrão "agua-energia-portal",
o token "robo-agua-energia" do servidor). Falha FECHADA: erro do portal vira exceção, nunca cai no Notion calado.
"""
from __future__ import annotations

import datetime as dt
import json
import os
import re
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request

import acesso_portal

URL = "https://portal.moraisengenhariaeconstrucao.com/api/servico/base/"
ID_RE = re.compile(r"^[0-9a-f]{32}$")
LOCAL_RE = re.compile(r"^local-[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$")


class ErroPortal(RuntimeError):
    pass


def ativo(env=os.environ) -> bool:
    return (env.get("ROBOS_FONTE") or "").strip().lower() == "banco"


def _limpo(i) -> str:
    s = str(i or "").strip()
    return s if s.startswith("local-") else s.replace("-", "").lower()


def _hifens(i) -> str:
    i = _limpo(i)
    return f"{i[:8]}-{i[8:12]}-{i[12:16]}-{i[16:20]}-{i[20:]}" if ID_RE.match(i) else i


# a mesma regra da portal_api.coluna_sensivel (documento pessoal do comprador: o portal não entrega e nenhum robô baixa)
_SENSIVEL = re.compile(r"(^|[^A-Z0-9_])(SENHA|CLIENTE|COMPRADOR|NOME DO CLIENTE|NOME DO COMPRADOR|CPF|CNPJ|RG|IDENTIDADE"
                       r"|TELEFONE|CELULAR|WHATSAPP|CONTATO|E-MAIL|EMAIL|AGENCIA|CONTA CORRENTE|PIX"
                       r"|NASCIMENTO|ESTADO CIVIL|PROFISSAO|ENDERECO DO CLIENTE|ENDERECO RESIDENCIAL)S?([^A-Z0-9_]|$)")
def _baixavel(coluna) -> bool:
    """Colunas de arquivo que os robôs BAIXAM (a mesma regra da portal_servico_arquivos)."""
    n = "".join(c for c in unicodedata.normalize("NFD", str(coluna or "")) if not unicodedata.combining(c)).upper().strip()
    return (n.startswith("CONTRATO") or "COMPROVANTE" in n) and not _SENSIVEL.search(n)


def _nomes_do_registro(arqs):
    """Nome de cada arquivo de UMA coluna como o portal registra: repetido ganha " (2)" (espelho/arquivos.py)."""
    usados, out = set(), []
    for f in arqs:
        nome = final = str(f.get("name") or "arquivo")
        base, ponto, ext = nome.rpartition(".")
        k = 1
        while final in usados:
            k += 1
            final = "%s (%d).%s" % (base, k, ext) if ponto and base else "%s (%d)" % (nome, k)
        usados.add(final)
        out.append(final)
    return out


def bases_liberadas(env=os.environ):
    """None = todas as que o token alcança; senão o conjunto de ids."""
    v = (env.get("ROBOS_BANCO_BASES") or "").strip()
    return {_limpo(x) for x in v.split(",") if x.strip()} if v else None


# ------------------------------------------------------------------ espelho -> formato do Notion
def _rich(s):
    if s in (None, ""):
        return []
    return [{"type": "text", "plain_text": s, "text": {"content": s, "link": None}, "href": None,
             "annotations": {"bold": False, "italic": False, "strikethrough": False, "underline": False,
                             "code": False, "color": "default"}}]


def _tipo_do_valor(v):
    if isinstance(v, bool):
        return "boolean"
    if isinstance(v, (int, float)):
        return "number"
    if isinstance(v, dict) and "start" in v:
        return "date"
    if isinstance(v, list):
        return "array"
    return "string"


def _calculado(v):
    t = _tipo_do_valor(v)
    if t == "array":
        return {"type": "array", "array": [_calculado(x) for x in v]}
    return {"type": t, t: v}


def propriedade(tipo, v):
    """Valor do espelho (espelho/simplificar.py do PORTAL-API) -> propriedade como a API do Notion devolve.
    Mesma conversão do clientes/portal_banco.py do PORTAL-API."""
    if tipo in ("title", "rich_text"):
        return {"type": tipo, tipo: _rich(v)}
    if tipo in ("number", "checkbox", "url", "email", "phone_number", "created_time", "last_edited_time"):
        return {"type": tipo, tipo: v}
    if tipo in ("select", "status"):
        return {"type": tipo, tipo: {"name": v} if v is not None else None}
    if tipo == "multi_select":
        return {"type": tipo, tipo: [{"name": n} for n in v or []]}
    if tipo == "date":
        return {"type": tipo, tipo: ({"start": v.get("start"), "end": v.get("end"), "time_zone": None}
                                     if isinstance(v, dict) else None)}
    if tipo == "people":
        return {"type": tipo, tipo: [{"object": "user", "id": p.get("id"), "name": p.get("nome")} for p in v or []]}
    if tipo in ("created_by", "last_edited_by"):
        return {"type": tipo, tipo: {"object": "user", "id": v.get("id"), "name": v.get("nome")} if v else None}
    if tipo == "relation":
        return {"type": tipo, tipo: [{"id": _hifens(r)} for r in v or []], "has_more": False}
    if tipo == "files":
        return {"type": tipo, tipo: [({"name": a.get("nome"), "type": "external", "external": {"url": a["url"]}}
                                      if a.get("url") else {"name": a.get("nome"), "type": "file", "file": {"url": None}})
                                     for a in v or []]}
    if tipo in ("formula", "rollup"):
        return {"type": tipo, tipo: _calculado(v) if v is not None else None}
    if tipo == "unique_id":
        return {"type": tipo, tipo: v}
    return {"type": tipo or "desconhecido", tipo or "desconhecido": v}


def como_notion(pagina, esquema, base_id):
    props = {}
    for nome, e in (esquema or {}).items():          # coluna vazia no espelho = vazia no Notion (a chave existe)
        if nome not in (pagina.get("props") or {}):
            props[nome] = propriedade((e or {}).get("tipo"), None)
    for nome, v in (pagina.get("props") or {}).items():
        tipo = ((esquema or {}).get(nome) or {}).get("tipo") or _tipo_do_valor(v)
        props[nome] = propriedade(tipo, v)
    return {"object": "page", "id": _hifens(pagina["id"]), "url": "https://www.notion.so/" + _limpo(pagina["id"]),
            "created_time": pagina.get("criado_em"),
            "last_edited_time": pagina.get("editado_em"), "archived": False, "in_trash": False,
            "parent": {"type": "database_id", "database_id": _hifens(base_id)}, "properties": props}


# ------------------------------------------------------------------ filtro e ordem do /query (o que os robôs usam)
def _simples(prop):
    """Propriedade no formato do Notion -> valor simples para comparar."""
    if not prop:
        return None
    t = prop.get("type")
    v = prop.get(t)
    if t in ("title", "rich_text"):
        return "".join(x.get("plain_text", "") for x in v or [])
    if t in ("select", "status"):
        return (v or {}).get("name") if v else None
    if t == "multi_select":
        return [o.get("name") for o in v or []]
    if t == "date":
        return (v or {}).get("start") if v else None
    if t == "relation":
        return [_limpo(r.get("id")) for r in v or []]
    if t in ("formula", "rollup"):
        return (v or {}).get((v or {}).get("type")) if v else None
    return v


def _vazio(x) -> bool:
    return x is None or x == "" or x == []


def _data(x):
    s = str(x or "")
    try:
        d = dt.datetime.fromisoformat(s.replace("Z", "+00:00"))
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=dt.timezone.utc)


def _cond(pg, f) -> bool:
    if "and" in f:
        return all(_cond(pg, x) for x in f["and"])
    if "or" in f:
        return any(_cond(pg, x) for x in f["or"])
    if "timestamp" in f:
        raise ErroPortal("filtro por timestamp não suportado pelo adaptador")
    nome = f.get("property")
    if nome is None:
        raise ErroPortal("filtro sem property")
    prop = (pg.get("properties") or {}).get(nome)
    tipos = [k for k in f if k != "property"]
    if len(tipos) != 1:
        raise ErroPortal("filtro inesperado")
    regra = f[tipos[0]] or {}
    valor = _simples(prop)
    for op, alvo in regra.items():
        if op == "is_empty":
            ok = _vazio(valor)
        elif op == "is_not_empty":
            ok = not _vazio(valor)
        elif op == "equals":
            ok = (alvo in valor) if isinstance(valor, list) else (valor == alvo)
        elif op == "does_not_equal":
            ok = not ((alvo in valor) if isinstance(valor, list) else (valor == alvo))
        elif op == "contains":
            ok = (_limpo(alvo) in valor) if tipos[0] == "relation" else (
                (alvo in valor) if isinstance(valor, list) else str(alvo).lower() in str(valor or "").lower())
        elif op == "does_not_contain":
            ok = not ((alvo in valor) if isinstance(valor, list) else str(alvo).lower() in str(valor or "").lower())
        elif op in ("before", "after", "on_or_before", "on_or_after"):
            a, b = _data(valor), _data(alvo)
            if a is None or b is None:
                ok = False
            else:
                ok = {"before": a < b, "after": a > b, "on_or_before": a <= b, "on_or_after": a >= b}[op]
        elif op in ("greater_than", "less_than", "greater_than_or_equal_to", "less_than_or_equal_to"):
            if valor is None:
                ok = False
            else:
                ok = {"greater_than": valor > alvo, "less_than": valor < alvo,
                      "greater_than_or_equal_to": valor >= alvo, "less_than_or_equal_to": valor <= alvo}[op]
        else:
            raise ErroPortal("filtro %r não suportado pelo adaptador" % op)
        if not ok:
            return False
    return True


def _chave_ordem(pg, s):
    if s.get("timestamp"):
        v = pg.get(s["timestamp"])
    else:
        v = _simples((pg.get("properties") or {}).get(s.get("property")))
    if isinstance(v, list):
        v = ",".join(map(str, v))
    return (v is None, v if v is not None else "")


def consultar_local(paginas, corpo):
    """Aplica filter/sorts/page_size/start_cursor do corpo do /query às páginas já no formato do Notion."""
    corpo = corpo or {}
    out = [p for p in paginas if not corpo.get("filter") or _cond(p, corpo["filter"])]
    for s in reversed(corpo.get("sorts") or []):
        vazios = [p for p in out if _chave_ordem(p, s)[0]]
        cheios = sorted((p for p in out if not _chave_ordem(p, s)[0]), key=lambda p: _chave_ordem(p, s)[1],
                        reverse=s.get("direction") == "descending")
        out = cheios + vazios                     # o Notion põe os vazios no fim
    ini = int(corpo.get("start_cursor") or 0) if str(corpo.get("start_cursor") or "0").isdigit() else 0
    tam = int(corpo.get("page_size") or 100)
    fatia = out[ini:ini + tam]
    mais = ini + tam < len(out)
    return {"object": "list", "results": fatia, "has_more": mais, "next_cursor": str(ini + tam) if mais else None}


# ------------------------------------------------------------------ o Worker
def so_leitura(env=os.environ) -> bool:
    """22/12/2026, publicação do site (pages.yml): ROBOS_SO_LEITURA=1 = tudo sai do banco e NADA volta para o Notion.
    Gravação é recusada, o esquema também vem do banco e cada base é baixada uma vez só."""
    return (env.get("ROBOS_SO_LEITURA") or "").strip() == "1"


def esquema_notion(base, esquema):
    """Esquema do espelho -> resposta do GET /databases/{id} (tipo, opções e formato do número)."""
    props = {}
    for nome, e in (esquema or {}).items():
        t = (e or {}).get("tipo")
        corpo = {}
        if t in ("select", "status", "multi_select"):
            corpo["options"] = [{"name": o} for o in (e.get("opcoes") or [])]
        if t == "number":
            corpo["format"] = e.get("formato")
        props[nome] = {"name": nome, "type": t, t: corpo}
    return {"object": "database", "id": _hifens(base), "properties": props}


def _so_opcoes(corpo):
    """{coluna: [nomes]} quando o PATCH /databases só troca listas de opções; senão None."""
    props = (corpo or {}).get("properties")
    if not isinstance(props, dict) or not props or set(corpo) != {"properties"}:
        return None
    out = {}
    for coluna, d in props.items():
        t = next(iter(d)) if isinstance(d, dict) and len(d) == 1 else None
        ops = (d[t] or {}).get("options") if t in ("select", "multi_select") else None
        if not ops:
            return None
        out[coluna] = [o["name"] for o in ops]
    return out


class Portal:
    def __init__(self, env=os.environ, abrir=None):
        self.so_leitura = so_leitura(env)
        self._lidas = {}
        self.env = env
        self.abrir = abrir or urllib.request.build_opener(acesso_portal._SemRedirecionar).open
        self.url = (env.get("PORTAL_ROBOS_URL") or URL).rstrip("/") + "/"
        self._cred = None
        self.bases = bases_liberadas(env)
        self._base_da_pagina = {}

    def cred(self):
        if self._cred is None:
            c = acesso_portal.credenciais("PORTAL_ROBOS_ID", "PORTAL_ROBOS_SEGREDO",
                                          (self.env.get("ROBOS_PORTAL_COFRE") or "agua-energia-portal").strip())
            if not c:
                raise ErroPortal("sem o token de serviço dos robôs (PORTAL_ROBOS_ID/SEGREDO ou o cofre do Windows)")
            self._cred = c
        return self._cred

    def _pedir(self, metodo, caminho, corpo=None, bruto=None, mime="application/json"):
        url = self.url + caminho
        if not url.startswith("https://") and not acesso_portal._loopback(url):
            raise ErroPortal("endereço com token precisa ser https")
        cid, seg = self.cred()
        dados = bruto if bruto is not None else (json.dumps(corpo).encode("utf-8") if corpo is not None else None)
        req = urllib.request.Request(url, data=dados, method=metodo, headers={
            "CF-Access-Client-Id": cid, "CF-Access-Client-Secret": seg, "Accept": "application/json",
            "Content-Type": mime, "User-Agent": "Mozilla/5.0 (robos Morais pelo portal)"})
        try:
            with self.abrir(req, timeout=300 if bruto is not None else 120) as r:
                txt = r.read().decode("utf-8")
        except urllib.error.HTTPError as e:
            try:
                erro = str(json.loads(e.read().decode("utf-8", "replace")).get("erro", ""))[:40]
            except Exception:  # noqa: BLE001
                erro = ""
            raise ErroPortal("portal %s %s em %s" % (e.code, erro, caminho.split("/")[0][:8])) from None
        except urllib.error.URLError as e:
            raise ErroPortal("portal fora do ar (%s)" % type(e.reason).__name__) from None
        try:
            return json.loads(txt)
        except ValueError:
            raise ErroPortal("resposta do portal não é JSON (login da Access?)") from None

    def assinados(self, pagina) -> list:
        """23/12 (PORTAL-API 0291): termo, aditivo e distrato assinados da página, com link de 15 min."""
        r = self._pedir_de_novo("assinados/" + _limpo(pagina))
        if not isinstance(r.get("docs"), list):
            raise ErroPortal("resposta do portal em formato inesperado")
        return r["docs"]

    def liberada(self, base) -> bool:
        return self.bases is None or _limpo(base) in self.bases

    def _pedir_de_novo(self, caminho, tentativas=3):
        """Só para leitura: portal fora do ar ou 5xx por um instante não derruba a publicação do site."""
        for n in range(tentativas):
            try:
                return self._pedir("GET", caminho)
            except ErroPortal as e:
                if n == tentativas - 1 or not re.search(r"portal (5\d\d |fora do ar)", str(e)):
                    raise
                time.sleep(3 * (n + 1))

    def ler_uma_vez(self, base):
        """(páginas, esquema) da base, guardados: o ler_banco pede de 100 em 100 e cada pedido baixaria a base toda."""
        base = _limpo(base)
        if base not in self._lidas:
            r = self._pedir_de_novo(base)
            if not isinstance(r.get("paginas"), list) or not isinstance(r.get("esquema"), dict):
                raise ErroPortal("resposta do portal em formato inesperado")
            # a mais nova primeiro, como o Notion devolve sem "sorts"
            pags = sorted(r["paginas"], key=lambda p: str(p.get("criado_em") or ""), reverse=True)
            self._lidas[base] = ([como_notion(p, r["esquema"], base) for p in pags], r["esquema"])
            for p in self._lidas[base][0]:
                self._base_da_pagina[_limpo(p["id"])] = base
        return self._lidas[base]

    def _atender_leitura(self, metodo, c, corpo):
        m = re.match(r"^/databases/([0-9a-fA-F-]{32,36})(/query)?$", c)
        if m and metodo == "POST" and m.group(2):
            return consultar_local(self.ler_uma_vez(m.group(1))[0], corpo)
        if m and metodo == "GET" and not m.group(2):
            return esquema_notion(m.group(1), self.ler_uma_vez(m.group(1))[1])
        m = re.match(r"^/pages/([0-9a-fA-F-]{32,36}|local-[0-9a-f-]{36})$", c)
        if m and metodo == "GET":
            pid = _limpo(m.group(1))
            base = self.base_da_pagina(pid)
            pg = next((p for p in self.ler_uma_vez(base)[0] if _limpo(p["id"]) == pid), None) if base else None
            return pg or {"object": "page", "id": _hifens(pid), "parent": {}, "properties": {}}     # apagada: sem nome
        if c == "/search" and metodo == "POST":
            return {"object": "list", "results": [], "has_more": False, "next_cursor": None}
        raise ErroPortal("só leitura: %s não é atendido pelo banco" % metodo)

    def ler(self, base):
        r = self._pedir("GET", _limpo(base))
        if not isinstance(r.get("paginas"), list) or not isinstance(r.get("esquema"), dict):
            raise ErroPortal("resposta do portal em formato inesperado")
        b = r.get("base") or _limpo(base)
        out = [como_notion(p, r["esquema"], b) for p in r["paginas"]]
        for p in out:
            self._base_da_pagina[_limpo(p["id"])] = _limpo(b)
        return out

    def ler_esquema(self, base):
        """23/12: só as colunas e opções. O desde no futuro faz o portal não mandar nenhuma página."""
        r = self._pedir_de_novo(_limpo(base) + "?desde=2999-01-01")
        if not isinstance(r.get("esquema"), dict):
            raise ErroPortal("resposta do portal em formato inesperado")
        return esquema_notion(base, r["esquema"])

    def ler_pagina(self, base, pid):
        """16/12 (PORTAL-API 0180): só a página pedida (?pagina=), sem baixar a base inteira. Um Worker antigo ignora o
        ?pagina= e devolve a base toda: a página é procurada na lista do mesmo jeito."""
        pid = _limpo(pid)
        r = self._pedir("GET", _limpo(base) + "?pagina=" + pid)
        if not isinstance(r.get("paginas"), list) or not isinstance(r.get("esquema"), dict):
            raise ErroPortal("resposta do portal em formato inesperado")
        b = r.get("base") or _limpo(base)
        for p in r["paginas"]:
            if _limpo(p.get("id")) == pid:
                return como_notion(p, r["esquema"], b)
        return None

    def base_da_pagina(self, pid):
        pid = _limpo(pid)
        if pid not in self._base_da_pagina:
            try:
                self._base_da_pagina[pid] = _limpo(self._pedir("GET", "pagina/" + pid).get("base"))
            except ErroPortal as e:
                if " 404 " in str(e) + " ":
                    self._base_da_pagina[pid] = None
                else:
                    raise
        return self._base_da_pagina[pid]

    def gravar(self, base, operacao, pagina, props, origem):
        corpo = {"operacao": operacao, "props": props, "origem": origem[:100]}
        if pagina is not None:
            corpo["pagina"] = _limpo(pagina)
        r = self._pedir("POST", _limpo(base), corpo)
        if not r.get("ok"):
            raise ErroPortal("portal recusou a gravação")
        pid = r.get("pagina_id") or pagina
        self._base_da_pagina[_limpo(pid)] = _limpo(base)
        return pid

    # ---- arquivos (0276)
    def _links_dos_arquivos(self, pid, pg) -> None:
        """Põe o link do portal nos arquivos que os robôs baixam. Falta a cópia de algum = o pedido falha e a próxima
        tentativa pega: o robô não busca no Notion e não segue sem o documento."""
        colunas = [(nome, pr.get("files") or []) for nome, pr in pg["properties"].items()
                   if pr.get("type") == "files" and _baixavel(nome)]
        def falta(f):
            return f.get("type") == "file" and not (f.get("file") or {}).get("url")
        if not any(falta(f) for _, arqs in colunas for f in arqs):
            return
        r = self._pedir("GET", "arquivos/" + _limpo(pid))
        links = {(a.get("coluna"), a.get("nome")): a.get("url") for a in r.get("arquivos") or []}
        for coluna, arqs in colunas:
            for f, registro in zip(arqs, _nomes_do_registro(arqs)):
                if not falta(f):
                    continue
                url = links.get((coluna, registro))
                if not url:
                    raise ErroPortal("o portal ainda não tem a cópia de um arquivo da coluna %s — tente de novo em "
                                     "alguns minutos" % coluna)
                f["file"] = {"url": url}

    def enviar_arquivo(self, base, pid, coluna, nome, mime, conteudo: bytes, origem="robo") -> str:
        """Guarda o arquivo na coluna "IMÓVEL - ..." da venda, pelo portal. Devolve o nome com que ficou."""
        q = urllib.parse.urlencode({"coluna": coluna, "nome": nome, "origem": origem[:100]})
        r = self._pedir("PUT", "arquivo/%s/%s?%s" % (_limpo(base), _limpo(pid), q), bruto=conteudo, mime=mime)
        if not r.get("ok"):
            raise ErroPortal("portal recusou o arquivo")
        return r.get("nome") or nome

    # ---- a fachada "parece Notion": devolve a resposta, ou None = este pedido continua no Notion
    def atender(self, metodo, caminho, corpo=None, origem="robo", sem_arquivos=False):
        metodo = metodo.upper()
        c = "/" + caminho.lstrip("/")
        c = c[3:] if c.startswith("/v1/") else c
        if self.so_leitura:
            return self._atender_leitura(metodo, c, corpo)
        m = re.match(r"^/databases/([0-9a-fA-F-]{32,36})$", c)
        if m:
            base = _limpo(m.group(1))
            if not self.liberada(base):
                return None
            if metodo == "GET":
                return self.ler_esquema(base)
            listas = _so_opcoes(corpo) if metodo == "PATCH" else None
            if not listas:
                return None                # coluna nova, renomeada ou apagada: Notion
            for coluna, nomes in listas.items():
                if not self._pedir("POST", "opcoes/" + base, {"coluna": coluna, "opcoes": nomes}).get("ok"):
                    raise ErroPortal("portal recusou a lista de opções")
            return {"object": "database", "id": _hifens(base), "properties": {}}
        m = re.match(r"^/databases/([0-9a-fA-F-]{32,36})/query$", c)
        if m and metodo == "POST":
            base = _limpo(m.group(1))
            if not self.liberada(base):
                return None
            return consultar_local(self.ler(base), corpo)
        m = re.match(r"^/pages/([0-9a-fA-F-]{32,36}|local-[0-9a-f-]{36})$", c)
        if m:
            pid = _limpo(m.group(1))
            base = self.base_da_pagina(pid)
            if not base or not self.liberada(base):
                return None
            if metodo == "GET":
                pg = self.ler_pagina(base, pid)
                if pg is None:
                    raise ErroPortal("página não está no portal")
                if not sem_arquivos:
                    self._links_dos_arquivos(pid, pg)
                return pg
            if metodo == "PATCH":
                corpo = corpo or {}
                if set(corpo) - {"properties", "archived", "in_trash"}:
                    return None            # ícone, capa...: Notion
                arquivar = bool(corpo.get("archived") or corpo.get("in_trash"))
                if corpo.get("properties"):
                    self.gravar(base, "atualizar", pid, corpo["properties"], origem)
                if arquivar:
                    self.gravar(base, "arquivar", pid, {}, origem)
                return {"object": "page", "id": _hifens(pid), "archived": arquivar,
                        "parent": {"type": "database_id", "database_id": _hifens(base)}, "properties": {}}
            return None
        if c == "/pages" and metodo == "POST":
            corpo = corpo or {}
            base = _limpo(((corpo.get("parent") or {}).get("database_id")) or "")
            if not ID_RE.match(base) or not self.liberada(base) or set(corpo) - {"parent", "properties"}:
                return None
            pid = self.gravar(base, "criar", None, corpo.get("properties") or {}, origem)
            return {"object": "page", "id": _hifens(pid), "archived": False,
                    "parent": {"type": "database_id", "database_id": _hifens(base)}, "properties": {}}
        return None


_PORTAL = None


def portal():
    global _PORTAL
    if _PORTAL is None:
        _PORTAL = Portal()
    return _PORTAL


def no_banco(*bases) -> bool:
    """22/12: True = este robô está ligado no banco E todas estas bases passam por ele (o Notion fica só de cópia)."""
    return ativo() and all(portal().liberada(b) for b in bases)


def atender(metodo, caminho, corpo=None, origem="robo", sem_arquivos=False):
    """Atalho para os clientes do Notion dos robôs: None = siga para o Notion (desligado ou pedido fora do escopo)."""
    if not ativo():
        return None
    return portal().atender(metodo, caminho, corpo, origem=origem, sem_arquivos=sem_arquivos)
