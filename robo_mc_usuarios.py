# -*- coding: utf-8 -*-
"""Usuários do Mais Controle ligados ao portal (16/12/2026, pedido do Morais: "cancelar um acesso em um lugar e
cancelar em todos de uma vez"). Roda no SERVIDOR, pela aba do porteiro (MC_VIA=porteiro, conta administradora).

1. Pega no portal os pedidos pendentes (GET /api/servico/mc-usuarios, token de serviço do Access).
2. No MC (de dentro da aba, com os cabeçalhos que o próprio app usa): GET /users/all, acha a conta pelo e-mail
   (username), GET /users/{id} e PUT /users/{id} com active=false (inativar) ou true (ativar) — é o que a tela
   "Editar usuário" faz. Nunca apaga (DELETE) e nunca mexe em conta administradora.
3. Devolve o resultado de cada pedido (POST .../feito) e o retrato das contas: só e-mail, ativo e admin
   (POST .../contas). No portal, conta que estava ativa e ficou inativa no MC corta o acesso da pessoa.

Uso: python robo_mc_usuarios.py            (pedidos + retrato)
     python robo_mc_usuarios.py --ver      (só lê e mostra os números; não grava nada nem manda retrato)
Log curto: só números e códigos — nunca nome ou e-mail."""
from __future__ import annotations

import json
import os
import sys
import urllib.error
import urllib.request

import acesso_portal

LEGACY = "https://legacy-api.maiscontroleerp.com.br/maiscontrole/services"
PORTAL = "https://portal.moraisengenhariaeconstrucao.com/api/servico/base/mc-usuarios"
CABECALHOS_MC = {"authorization", "organization-unit-id", "user-id", "company-id", "accept"}


def log(msg):
    print(msg, flush=True)


# ------------------------------------------------------------------ portal ----
def credencial():
    """(id, segredo) ou None. 22/12: sem o cofre "portal-acesso", vale o token de serviço que os robôs do servidor já
    usam para /api/servico/base/* (cofre ROBOS_PORTAL_COFRE, o mesmo do notion_portal.py)."""
    return acesso_portal.credenciais() or acesso_portal.credenciais(
        "PORTAL_ROBOS_ID", "PORTAL_ROBOS_SEGREDO", (os.environ.get("ROBOS_PORTAL_COFRE") or "agua-energia-portal").strip())


class SemToken(RuntimeError):
    """16/12: credencial do Access ausente. Erro comum (não SystemExit) para não derrubar a rodada da fila."""


def portal(metodo, caminho="", corpo=None, timeout=60):
    cred = credencial()
    if not cred:
        raise SemToken("sem o token de serviço do portal (cofre 'portal-acesso' ou PORTAL_ACESSO_ID/SEGREDO)")
    dados = json.dumps(corpo).encode("utf-8") if corpo is not None else None
    rq = urllib.request.Request(PORTAL + caminho, data=dados, method=metodo, headers={
        "CF-Access-Client-Id": cred[0], "CF-Access-Client-Secret": cred[1], "Content-Type": "application/json",
        "User-Agent": "Mozilla/5.0 (robo morais)"})
    abridor = urllib.request.build_opener(acesso_portal._SemRedirecionar())
    try:
        with abridor.open(rq, timeout=timeout) as r:
            return json.loads(r.read().decode("utf-8") or "null")
    except urllib.error.HTTPError as e:
        try:
            return json.loads(e.read().decode("utf-8") or "null") or {"erro": "HTTP %d" % e.code}
        except ValueError:
            return {"erro": "HTTP %d" % e.code}


# ---------------------------------------------------------------------- MC ----
def capturar_cabecalhos(page):
    """Abre a tela de usuários e copia os cabeçalhos que o app manda para /users/all."""
    with page.expect_request(lambda r: "legacy-api." in r.url and "/users/all" in r.url, timeout=60000) as ri:
        page.evaluate("() => { location.hash = '#/user-account' }")
    h = {k: v for k, v in ri.value.all_headers().items() if k.lower() in CABECALHOS_MC}
    if not any(k.lower() == "authorization" for k in h):
        raise SystemExit("MC: a tela de usuários não mandou o cabeçalho de acesso")
    return h


class MC:
    def __init__(self, page, cab):
        self.page, self.cab = page, cab

    def _req(self, metodo, caminho, corpo=None):
        cab = dict(self.cab, **({"content-type": "application/json"} if corpo is not None else {}))
        r = self.page.request.fetch(LEGACY + caminho, method=metodo, headers=cab,
                                    data=json.dumps(corpo) if corpo is not None else None, timeout=60000)
        if not r.ok:
            raise RuntimeError("MC %s %s: HTTP %d" % (metodo, caminho.split("/")[1], r.status))
        t = r.text()
        return json.loads(t) if t else None

    def contas(self):
        lista = self._req("GET", "/users/all") or []
        return lista if isinstance(lista, list) else (lista.get("content") or lista.get("items") or [])

    def usuario(self, id_):
        return self._req("GET", "/users/%s" % id_)

    def alterar(self, id_, obj):
        return self._req("PUT", "/users/%s" % id_, obj)


def email_de(c):
    return str((c or {}).get("username") or "").strip().lower()


def ativo_de(c):
    """A lista (/users/all) traz isActive; o detalhe (/users/{id}) traz active."""
    c = c or {}
    return bool(c["active"] if "active" in c else c.get("isActive"))


def atender(api, contas, pedido):
    """Devolve o resultado a mandar ao portal: {id, acao, ok, feito, codigo}."""
    res = {"id": pedido["id"], "acao": pedido["acao"], "ok": False}
    quer = pedido["acao"] == "ativar"
    achadas = [c for c in contas if email_de(c) == str(pedido.get("email") or "").lower()]
    if not achadas:
        return dict(res, feito="nao_achou")
    if len(achadas) > 1:
        return dict(res, feito="mais_de_uma")
    c = achadas[0]
    if c.get("isAdmin"):
        return dict(res, feito="admin_nao_mexe")
    if ativo_de(c) == quer:
        return dict(res, ok=True, feito="ja_estava")
    obj = api.usuario(c["id"])
    if not isinstance(obj, dict) or str(obj.get("id") or c["id"]) != str(c["id"]):
        return dict(res, feito="leitura_estranha")
    if obj.get("isAdmin") or obj.get("admin"):
        return dict(res, feito="admin_nao_mexe")
    obj["active"] = quer
    api.alterar(c["id"], obj)
    depois = api.usuario(c["id"])
    if ativo_de(depois) != quer:
        return dict(res, feito="nao_mudou")
    return dict(res, ok=True, feito="ativado" if quer else "inativado")


def retrato(contas):
    return [{"email": email_de(c), "ativo": ativo_de(c), "admin": bool(c.get("isAdmin"))} for c in contas if email_de(c)]


def main(argv=None) -> int:
    so_ver = "--ver" in (argv if argv is not None else sys.argv[1:])
    pedidos = [] if so_ver else (portal("GET").get("pedidos") or [])
    log("pedidos do portal: %d" % len(pedidos))
    import robo_mc_comum as mc
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        nav, page = mc.abrir(p)
        try:
            mc.login(page)
            api = MC(page, capturar_cabecalhos(page))
            contas = api.contas()
            log("contas no MC: %d (%d ativas)" % (len(contas), sum(1 for c in contas if ativo_de(c))))
            if so_ver:
                return 0
            erro = 0
            for ped in pedidos:
                try:
                    r = atender(api, contas, ped)
                except Exception as e:      # o pedido volta a ser pego em 20 min
                    log("pedido %s: falhou (%s)" % (ped.get("id"), type(e).__name__))
                    erro = 1
                    continue
                log("pedido %s: %s %s" % (ped["id"], ped["acao"], r["feito"]))
                ok = portal("POST", "/feito", r)
                if not (ok or {}).get("ok"):
                    log("pedido %s: o portal não aceitou o resultado (%s)" % (ped["id"], (ok or {}).get("erro", "?")))
            if pedidos:
                contas = api.contas()       # o retrato já com o que este robô mudou
            r = portal("POST", "/contas", {"contas": retrato(contas)})
            log("retrato: %s" % ({k: r.get(k) for k in ("ok", "gravadas", "caiu", "erro")} if isinstance(r, dict) else r))
            return erro
        finally:
            try:
                nav.close()
            except Exception:
                pass


if __name__ == "__main__":
    sys.exit(main())
