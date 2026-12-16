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


# ---- 16/12/26: o botão do aviso no WhatsApp abre vendas.html?esteira=<venda>; sem sessão, o login devolve para a venda ----
VENDAS = (RAIZ / "vendas.html").read_text(encoding="utf-8")
APP = (RAIZ / "app.js").read_text(encoding="utf-8")
VENDA = "vendas.html?esteira=437c5ab532d381c1a56ed86fb6213b09"


def abrir_link(caminho, guardado=None):
    """Abre o link sem sessão. O vendas.html é só o trecho real da sessão (do comentário do link até a limpeza) e o real de app.js."""
    i = VENDAS.index("/* 16/12/26 — o botão do aviso no WhatsApp")
    trecho = VENDAS[i:VENDAS.index("\n", VENDAS.index('removeItem("morais_voltar")', i))]
    a = APP[APP.index("function sessao(){"):APP.index("function exigirSessao(){")] + \
        APP[APP.index("function exigirSessao(){"):].split("\n")[0]
    pagina = ("<title>VENDAS</title><script>const LOGIN='login.html',KEY='morais_sessao';" + a + "\n" + trecho + "</script>").encode()
    with sync_api.sync_playwright() as pw:
        try:
            nav = pw.chromium.launch()
        except Exception as e:
            pytest.skip("chromium indisponível: %s" % e)
        ctx = nav.new_context()

        def servir(route):
            c = route.request.url.split("?")[0][len(NOVO):]
            if c == "/api/sessao":
                return route.fulfill(status=200, content_type="application/json", body=json.dumps(
                    {"ok": True, "token": token(int(time.time() * 1000) + 3600e3), "sessao": {"login": "x"}}))
            corpo = {"/PORTAL-MORAIS/login.html": LOGIN, "/PORTAL-MORAIS/vendas.html": pagina,
                     "/PORTAL-MORAIS/index.html": b"<title>INDEX</title>"}.get(c)
            return route.fulfill(status=200 if corpo else 404, content_type="text/html; charset=utf-8", body=corpo or b"")

        ctx.route("**/*", servir)
        pg = ctx.new_page()
        if guardado is not None:
            pg.goto(NOVO + "/PORTAL-MORAIS/index.html")
            pg.evaluate("v => sessionStorage.setItem('morais_voltar', v)", guardado)
        pg.goto(NOVO + "/PORTAL-MORAIS/" + caminho)
        pg.wait_for_timeout(1500)
        r = pg.url, pg.evaluate("sessionStorage.getItem('morais_voltar')")
        nav.close()
    return r


def test_link_do_aviso_volta_para_a_venda_depois_do_login():
    assert abrir_link(VENDA) == (NOVO + "/PORTAL-MORAIS/" + VENDA, None)
    assert abrir_link("vendas.html?esteira=todas") == (NOVO + "/PORTAL-MORAIS/vendas.html?esteira=todas", None)


def test_sem_link_de_venda_o_login_segue_para_o_portal():
    assert abrir_link("vendas.html")[0].endswith("/index.html")
    for ruim in ("https://exemplo.com/", "//exemplo.com", "vendas.html?esteira=1&x=2", "javascript:alert(1)"):
        assert abrir_link("login.html", guardado=ruim)[0] == NOVO + "/PORTAL-MORAIS/index.html"
