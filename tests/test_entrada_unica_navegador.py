"""Entrada única no endereço novo: login.html pega a sessão em /api/sessao (crachá da Cloudflare) sem pedir senha.

Navegador real (Chromium headless) com o site servido por interceptação no host verdadeiro, porque a regra
depende do nome do host. Prova: com crachá entra direto; sem cadastro mostra o formulário; ?manual=1 e o
endereço antigo nunca chamam /api/sessao; sessão salva válida não chama; sessão vencida chama."""
import base64
import json
import time
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")

RAIZ = Path(__file__).resolve().parent.parent
LOGIN = (RAIZ / "login.html").read_bytes()
NOVO = "https://portal.moraisengenhariaeconstrucao.com"
ANTIGO = "https://devmoraiseng.github.io"


def token(exp_ms):
    p = base64.urlsafe_b64encode(json.dumps({"u": "x", "exp": exp_ms}).encode()).decode()
    return p + ".assinatura"


def rodar(host, api_status=200, query="", salvo=None):
    chamadas = []
    with sync_api.sync_playwright() as pw:
        try:
            nav = pw.chromium.launch()
        except Exception as e:  # sem Chromium instalado
            pytest.skip("chromium indisponível: %s" % e)
        ctx = nav.new_context()

        def servir(route):
            url = route.request.url
            caminho = url.split("?")[0][len(host):]
            if caminho == "/api/sessao":
                chamadas.append(url)
                corpo = ({"ok": True, "token": token(int(time.time() * 1000) + 3600e3),
                          "sessao": {"login": "gdias", "pessoa": "p", "nome": "G", "tipo": "ADM", "acessos": ["RAS OBRAS"]}}
                         if api_status == 200 else {"ok": False, "erro": "SEM_CADASTRO"})
                return route.fulfill(status=api_status, content_type="application/json", body=json.dumps(corpo))
            if caminho.endswith("/login.html"):
                return route.fulfill(status=200, content_type="text/html; charset=utf-8", body=LOGIN)
            if caminho.endswith("/index.html"):
                return route.fulfill(status=200, content_type="text/html", body="<title>INDEX</title>INDEX")
            return route.fulfill(status=404, body="")

        ctx.route(host + "/**", servir)
        pg = ctx.new_page()
        if salvo is not None:
            pg.goto(host + "/PORTAL-MORAIS/index.html")
            pg.evaluate("s => localStorage.setItem('morais_sessao', JSON.stringify({token: s}))", salvo)
        pg.goto(host + "/PORTAL-MORAIS/login.html" + query)
        pg.wait_for_timeout(1500)
        final = pg.url
        guardado = pg.evaluate("localStorage.getItem('morais_sessao')")
        form_visivel = pg.is_visible("#login") if "login.html" in final else False
        nav.close()
    return final, chamadas, guardado, form_visivel


def test_com_cracha_entra_direto_e_guarda_a_sessao():
    final, chamadas, guardado, _ = rodar(NOVO)
    assert final.endswith("/PORTAL-MORAIS/index.html")
    assert len(chamadas) == 1
    s = json.loads(guardado)
    assert s["login"] == "gdias" and s["tipo"] == "ADM" and s["token"].count(".") == 1


def test_sem_cadastro_mostra_o_formulario_e_nao_guarda_nada():
    final, chamadas, guardado, form = rodar(NOVO, api_status=403)
    assert final.endswith("/login.html") and form
    assert len(chamadas) == 1 and guardado is None


def test_manual_e_endereco_antigo_nunca_chamam_a_api():
    for host, q in ((NOVO, "?manual=1"), (ANTIGO, "")):
        final, chamadas, guardado, form = rodar(host, query=q)
        assert chamadas == [] and "/login.html" in final and form and guardado is None


def test_sessao_salva_valida_nao_chama_e_vencida_chama():
    agora = int(time.time() * 1000)
    final, chamadas, _, _ = rodar(NOVO, salvo=token(agora + 3600e3))
    assert final.endswith("/index.html") and chamadas == []
    final, chamadas, guardado, _ = rodar(NOVO, salvo=token(agora - 1000))
    assert final.endswith("/index.html") and len(chamadas) == 1
    assert json.loads(guardado)["login"] == "gdias"
