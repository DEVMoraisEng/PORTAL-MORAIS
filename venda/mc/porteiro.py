# -*- coding: utf-8 -*-
"""Mais Controle pela aba do Chrome do PORTEIRO (servidor do escritório) — sem login nenhum.

Regra do dono (14/10/2026): o ERP é acessado SEMPRE pelo Chrome do app. No servidor, o porteiro
(`python -m erp.porteiro`, no app) mantém um Chrome logado com o usuário do robô e com o aparelho
já confiável. Aqui só se abre uma ABA nova nesse Chrome (CDP em 127.0.0.1), copia-se a autenticação
do tráfego da própria tela e faz-se `fetch` de dentro da página. O ERP aceita uma sessão por usuário:
quem derruba é o LOGIN, não a aba — por isso nada aqui loga.

Liga com MC_VIA=porteiro (o robô do servidor põe sozinho). Porta: MC_PORTEIRO_PORTA (padrão 9230,
a do acesso "principal" do acessos.json do porteiro).
"""
from __future__ import annotations

import json
import os
import re
import time

URL_CAPTURA = "https://acessar.maiscontroleerp.com.br/#/payable-installments"
HOST_LEGACY = "legacy-api.maiscontroleerp.com.br"
HOST_CORE = "prod-erp-api.maiscontroleerp.com.br"
CHAVES = ("authorization", "company-id", "user-id", "organization-unit-id")

# fetch de dentro da página: devolve status e texto (o corpo da recusa diz o campo que falta)
_JS_FETCH = """async ([metodo, url, cab, corpo]) => {
  const op = {method: metodo, headers: cab};   // igual ao erp/pagina.py do app (provado em produção)
  if (corpo !== null) { op.body = corpo; op.headers = Object.assign({"content-type": "application/json"}, cab); }
  const r = await fetch(url, op);
  return {status: r.status, texto: await r.text()};
}"""


class PorteiroErro(Exception):
    pass


def _host(url: str) -> str:
    u = url.split("://", 1)[-1]
    return u.split("/", 1)[0].split("?", 1)[0].lower()


def _rota(url: str) -> str:
    """Só o caminho, sem host nem query (a query de /participants leva o CPF)."""
    u = url.split("://", 1)[-1]
    caminho = "/" + u.split("/", 1)[1] if "/" in u else "/"
    return re.sub(r"\d{5,}", "#", caminho.split("?", 1)[0])[:80]


def _msg_segura(e: Exception) -> str:
    linhas = [x.strip() for x in str(e).splitlines() if x.strip()]
    m = linhas[0] if linhas else ""
    m = re.sub(r"https?://\S+", "<url>", m)
    return re.sub(r"\d{5,}", "#", m)[:160]


class AbaPorteiro:
    """Uma aba no Chrome do porteiro. `cabecalhos(host)` = autenticação capturada; `fetch` = pedido pela página."""

    def __init__(self, page, fechar=None):
        self._page = page
        self._fechar = fechar
        self._cab: dict[str, dict] = {}
        self._vistos: dict[str, str] = {}   # 03/11: rota -> URL do 1º GET que a PRÓPRIA tela fez (parâmetros dela)
        page.on("request", self._ouvir)

    @classmethod
    def abrir(cls, porta: int | None = None, espera: float = 90.0) -> "AbaPorteiro":
        from playwright.sync_api import sync_playwright   # só no servidor
        porta = int(porta or os.environ.get("MC_PORTEIRO_PORTA") or 9230)
        pw = sync_playwright().start()
        try:
            nav = pw.chromium.connect_over_cdp("http://127.0.0.1:%d" % porta, timeout=15000)
        except Exception as e:
            pw.stop()
            raise PorteiroErro("o Chrome do porteiro não responde na porta %d (%s) — o porteiro está ligado?"
                               % (porta, type(e).__name__)) from None
        ctx = nav.contexts[0] if nav.contexts else nav.new_context()
        page = ctx.new_page()
        from venda.mc import registro_aba
        registro = registro_aba.registrar(page, porta)   # 06/11/26: robô morto → a faxina do porteiro fecha

        def fechar():
            try:
                page.close()
            finally:
                registro_aba.desregistrar(registro)
                pw.stop()          # só desconecta: o Chrome do porteiro continua aberto
        aba = cls(page, fechar)
        try:
            aba.capturar(espera)
        except Exception:
            aba.fechar()
            raise
        return aba

    def _ouvir(self, req) -> None:
        try:
            host = _host(req.url)
            if host not in (HOST_LEGACY, HOST_CORE):
                return
            cab = {k.lower(): v for k, v in (req.headers or {}).items() if k.lower() in CHAVES and v}
        except Exception:
            return                     # ouvinte nunca derruba a aba
        if "authorization" in cab:
            self._cab[host] = cab
        try:
            if host == HOST_LEGACY and str(getattr(req, "method", "GET") or "GET").upper() == "GET":
                rota = req.url.split("://", 1)[-1].split("/", 1)[-1].split("?", 1)[0]
                if rota not in self._vistos and len(self._vistos) < 80:
                    self._vistos[rota] = req.url      # só a URL (nunca cabeçalho): é o pedido da tela, igualzinho
        except Exception:
            pass

    def capturar(self, espera: float = 90.0) -> None:
        """Abre a tela e espera ela chamar os dois back-ends (é dali que sai a autenticação)."""
        self._cab.clear()
        self._abrir_tela()
        limite = time.monotonic() + espera
        while time.monotonic() < limite:
            if HOST_LEGACY in self._cab and HOST_CORE in self._cab:
                return
            if "#/login" in (self._page.url or "") or "#/mfa" in (self._page.url or ""):
                break
            self._page.wait_for_timeout(250)
        raise PorteiroErro("o Chrome do porteiro não está logado no Mais Controle — o porteiro precisa entrar "
                           "(python -m erp.porteiro estado, no servidor)")

    def _abrir_tela(self) -> None:
        """23/12 (casos reais: baixa do Pix da 46 e troca de parcelas da 13): a tela do Mais Controle às vezes não
        abre a tempo e o robô parava com "TimeoutError", sem ter lido nem gravado nada. Abrir a tela é só leitura:
        tenta 3 vezes (pausa de 5 s e de 15 s). Depois disso o robô lê o Mais Controle normalmente, antes de gravar."""
        for tentativa in (1, 2, 3):
            try:
                self._page.goto(URL_CAPTURA, wait_until="domcontentloaded", timeout=60000)
                return
            except Exception as e:   # noqa: BLE001 — erro do Playwright
                if tentativa == 3:
                    raise PorteiroErro("o Mais Controle não abriu no Chrome do porteiro em 3 tentativas (%s); "
                                       "nada foi lido nem gravado" % type(e).__name__) from None
                time.sleep(5 if tentativa == 1 else 15)

    def pedido_da_tela(self, trecho: str, espera: float = 20.0) -> str | None:
        """URL do primeiro GET que a tela fez numa rota que contém `trecho` (espera a tela pedir, até `espera` s).
        Ex.: a lista Financeiro › Pagamentos pede /payable-installments/paginated-result com os filtros dela
        (centro de custo, datas, situação) — o robô copia esses parâmetros em vez de adivinhar."""
        limite = time.monotonic() + espera
        while True:
            for rota, url in self._vistos.items():
                if trecho in rota:
                    return url
            if time.monotonic() >= limite:
                return None
            self._page.wait_for_timeout(250)

    def cabecalhos(self, host: str) -> dict:
        return dict(self._cab.get(host) or {})

    def fetch(self, metodo: str, url: str, cabecalhos: dict, corpo=None) -> tuple[int, str]:
        """13/12 (caso real da LT 12): o evaluate falhava com um playwright Error sem dizer em qual pedido. Agora:
        GET tenta mais uma vez (leitura, sem risco de duplicar); se falhar de novo, ou se for gravação, vira
        PorteiroErro com o MÉTODO, a ROTA (sem a query, que pode ter CPF) e a 1ª linha do erro (números longos
        mascarados). Gravação (POST/PUT) nunca repete: pode ter chegado ao ERP."""
        metodo = metodo.upper()
        args = [metodo, url, cabecalhos, None if corpo is None else json.dumps(corpo)]
        # 16/12: GET tenta 3 vezes (pausa de 2 s e de 5 s): duas prévias seguidas da mesma venda caíram na 2ª tentativa
        for tentativa in (1, 2, 3):
            try:
                r = self._page.evaluate(_JS_FETCH, args)
                return int(r["status"]), str(r.get("texto") or "")
            except Exception as e:   # noqa: BLE001 — erro do Playwright/da página
                if metodo == "GET" and tentativa < 3:
                    time.sleep(2 if tentativa == 1 else 5)
                    continue
                raise PorteiroErro("fetch %s %s falhou na aba (%s): %s"
                                   % (metodo, _rota(url), type(e).__name__, _msg_segura(e))) from None
        raise PorteiroErro("fetch sem resposta")   # inalcançável

    def fechar(self) -> None:
        if self._fechar:
            f, self._fechar = self._fechar, None
            f()
