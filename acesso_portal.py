# -*- coding: utf-8 -*-
"""Leitura dos JSON que o portal publica (dist/*.json), pelos robôs, nos dois endereços que convivem.

- Sem credencial: endereço antigo (GitHub Pages), como sempre foi.
- Com credencial: SÓ o endereço novo (portal.moraisengenhariaeconstrucao.com, atrás do Cloudflare Access), com
  CF-Access-Client-Id e CF-Access-Client-Secret, sem seguir redirecionamento (o login do Access é erro, e o segredo
  não acompanha ninguém) e sem nunca voltar ao antigo.
- Credencial: variáveis PORTAL_ACESSO_ID e PORTAL_ACESSO_SEGREDO (GitHub Actions) ou, no servidor, o cofre do
  Windows (keyring, serviço "portal-acesso", usuários client_id e client_secret). Só metade = erro de configuração.
- FALHA FECHADA: resposta que não é JSON válido pelo `validar` de quem chama (login em HTML, página de erro, lista
  vazia) levanta LeituraPortalFalhou. Nunca devolve "vazio" no lugar do erro, e a mensagem nunca leva o segredo.
"""
import json
import os
import urllib.error
import urllib.parse
import urllib.request

BASE_ANTIGA = "https://devmoraiseng.github.io/PORTAL-MORAIS/"
BASE_NOVA = "https://portal.moraisengenhariaeconstrucao.com/PORTAL-MORAIS/"
SERVICO_ACESSO = "portal-acesso"
MAX_BYTES = 50 * 1024 * 1024


class LeituraPortalFalhou(RuntimeError):
    pass


def _ler_cofre(usuario):
    """Valor do cofre do Windows, ou None se não há / o cofre não responde (ex.: GitHub Actions)."""
    try:
        import keyring
        v = keyring.get_password(SERVICO_ACESSO, usuario)
    except Exception:  # noqa: BLE001
        return None
    return v.strip() if v and v.strip() else None


def credenciais():
    """(id, segredo) ou None se não há nenhuma (usa o antigo). Só metade levanta erro."""
    cid = (os.environ.get("PORTAL_ACESSO_ID") or "").strip() or None
    seg = (os.environ.get("PORTAL_ACESSO_SEGREDO") or "").strip() or None
    if not (cid or seg):
        cid, seg = _ler_cofre("client_id"), _ler_cofre("client_secret")
    if cid and seg:
        return cid, seg
    if cid or seg:
        raise LeituraPortalFalhou("credencial do portal incompleta (falta o id ou o segredo do token de serviço)")
    return None


class _SemRedirecionar(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *a, **k):
        return None


def _loopback(url):
    return (urllib.parse.urlsplit(url).hostname or "") in ("127.0.0.1", "localhost", "::1")


def _limpar(texto, cred):
    for s in cred or ():
        texto = texto.replace(s, "***")
    return texto


def ler_json(caminho, validar, *, caminho_robo=None, timeout=60, user_agent="Mozilla/5.0 (robo morais)", consulta=""):
    """GET de <base>/<caminho>; devolve validar(json). `validar` levanta ValueError se o conteúdo não presta.

    Com credencial lê `caminho_robo` (cópia só para robôs, em /PORTAL-MORAIS/robos/..., onde o Access libera o token
    de serviço); sem credencial lê `caminho` (dist/..., endereço antigo)."""
    cred = credenciais()
    base = BASE_NOVA if cred else BASE_ANTIGA
    if cred and caminho_robo:
        caminho = caminho_robo
    url = base + caminho + consulta
    cab = {"User-Agent": user_agent, "Accept": "application/json", "Cache-Control": "no-cache"}
    try:
        if cred:
            if not url.startswith("https://") and not _loopback(url):
                raise ValueError("endereço com token precisa ser https")
            cab["CF-Access-Client-Id"], cab["CF-Access-Client-Secret"] = cred
            abrir = urllib.request.build_opener(_SemRedirecionar).open
        else:
            abrir = urllib.request.urlopen
        with abrir(urllib.request.Request(url, headers=cab), timeout=timeout) as r:
            corpo = r.read(MAX_BYTES + 1)
        if len(corpo) > MAX_BYTES:
            raise ValueError("resposta grande demais")
        try:
            dados = json.loads(corpo.decode("utf-8"))
        except ValueError:
            raise ValueError("resposta não é JSON (login do Access ou página de erro?)") from None
        return validar(dados)
    except urllib.error.HTTPError as e:
        t = "HTTP %d" % e.code + (" (redirecionamento: login do Access?)" if 300 <= e.code < 400 else "")
    except urllib.error.URLError as e:
        t = "conexão: " + type(e.reason).__name__
    except Exception as e:  # noqa: BLE001
        t = str(e)[:120]
    raise LeituraPortalFalhou("%s (%s)" % (caminho, _limpar(t, cred))) from None
