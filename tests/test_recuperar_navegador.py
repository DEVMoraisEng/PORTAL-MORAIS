"""Caminho inteiro da recuperação, em Chromium headless: pendência no endereço antigo -> cópia baixada pela 404.html ->
recuperar.html no endereço novo -> a tela do site enxerga a pendência. Servidores locais (antigo e novo), sem rede externa."""
import json
import threading
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import urlsplit

import pytest

sync_api = pytest.importorskip("playwright.sync_api")
RAIZ = Path(__file__).resolve().parent.parent
PAGINA_404 = RAIZ.parent / "kit-nuvem" / "endereco-antigo" / "404.html"
if not PAGINA_404.exists():
    pytest.skip("kit-nuvem/endereco-antigo/404.html não está ao lado deste clone", allow_module_level=True)
NOVO = "https://portal.moraisengenhariaeconstrucao.com"
SESSAO = "localStorage.setItem('morais_sessao', JSON.stringify({token:'t',nome:'Teste',tipo:'ADM',acessos:[]}));"


def servidor(resposta):
    class H(BaseHTTPRequestHandler):
        def do_GET(self):
            cod, corpo, tipo = resposta(urlsplit(self.path).path)
            self.send_response(cod)
            self.send_header("Content-Type", tipo)
            self.end_headers()
            self.wfile.write(corpo)

        def log_message(self, *a):
            pass
    s = ThreadingHTTPServer(("127.0.0.1", 0), H)
    threading.Thread(target=s.serve_forever, daemon=True).start()
    return s


def antigo(p):
    if p.endswith("/app.html"):
        return 200, b"<!doctype html><title>x</title>antigo", "text/html"
    return 404, PAGINA_404.read_bytes(), "text/html; charset=utf-8"


def novo_site(p):
    f = RAIZ / p[len("/PORTAL-MORAIS/"):] if p.startswith("/PORTAL-MORAIS/") else None
    if f is None or not f.is_file() or RAIZ not in f.resolve().parents:
        return 404, b"nf", "text/plain"
    tipo = {"html": "text/html", "js": "text/javascript", "css": "text/css", "json": "application/json"}.get(f.suffix[1:], "application/octet-stream")
    return 200, f.read_bytes(), tipo + "; charset=utf-8"


@pytest.fixture
def mundo():
    sa, sn = servidor(antigo), servidor(novo_site)
    with sync_api.sync_playwright() as p:
        try:
            nav = p.chromium.launch()
        except Exception as e:  # noqa: BLE001
            pytest.skip("Chromium do playwright não está instalado: %s" % str(e)[:80])
        ctx = nav.new_context(accept_downloads=True)

        def rota(r):
            h = urlsplit(r.request.url).hostname
            if h == "127.0.0.1":
                r.continue_()
            elif h == "portal.moraisengenhariaeconstrucao.com":      # o "endereço novo" é o servidor local
                try:
                    with urllib.request.urlopen("http://127.0.0.1:%d%s" % (sn.server_port, urlsplit(r.request.url).path)) as x:
                        r.fulfill(status=200, body=x.read(), content_type=x.headers["Content-Type"])
                except Exception:  # noqa: BLE001
                    r.fulfill(status=404, body="nf")
            else:
                r.abort()
        ctx.route("**/*", rota)
        yield ctx, "http://127.0.0.1:%d" % sa.server_port
        nav.close()
    sa.shutdown()
    sn.shutdown()


SEMEAR_ANTIGO = """async () => {
  localStorage.setItem('morais_fila', JSON.stringify([{acao:'a', n:1}, {acao:'b', n:2}]));
  localStorage.setItem('morais_sessao', JSON.stringify({token: 'TOKEN-SECRETO-123'}));
  localStorage.setItem('og_fila_v1', JSON.stringify([{x: 1}]));
  await new Promise(ok => { const r = indexedDB.open('morais_vistorias', 1);
    r.onupgradeneeded = () => { const d = r.result; ['vist','envios','pdfs'].forEach(n => d.createObjectStore(n, {keyPath:'id'})); };
    r.onsuccess = () => { const t = r.result.transaction('envios', 'readwrite');
      t.objectStore('envios').put({id: 7, vendaId: 'v', pdf: new Blob(['FOTO-BINARIA'], {type: 'image/jpeg'})});
      t.oncomplete = () => { r.result.close(); ok(); }; }; });
}"""


def baixar_copia(ctx, base, tmp_path):
    pg = ctx.new_page()
    pg.goto(base + "/PORTAL-MORAIS/app.html")
    pg.evaluate(SEMEAR_ANTIGO)
    pg.goto(base + "/PORTAL-MORAIS/atividades.html")
    pg.wait_for_selector("#baixar", timeout=15000)
    with pg.expect_download() as d:
        pg.click("#baixar")
    arq = tmp_path / "copia.json"
    d.value.save_as(arq)
    pg.close()
    return arq


def test_caminho_inteiro_da_pendencia_no_antigo_ate_a_tela_do_novo(mundo, tmp_path):
    ctx, base = mundo
    arq = baixar_copia(ctx, base, tmp_path)
    texto = arq.read_text(encoding="utf-8")
    assert "TOKEN-SECRETO-123" not in texto and "morais_sessao" not in texto                 # nunca a sessão

    rec = ctx.new_page()
    rec.goto(NOVO + "/PORTAL-MORAIS/recuperar.html")
    rec.set_input_files("#arquivo", str(arq))
    rec.wait_for_selector("#resumo", state="visible")
    resumo = rec.inner_text("#resumo")
    assert "Portal" in resumo and "Mapa de Obras" in resumo and "2" in resumo                  # de qual site e quantos itens
    rec.click("#restaurar")
    rec.wait_for_selector("#resultado", state="visible", timeout=15000)

    # a tela do site (app.js do portal) enxerga a fila recuperada
    tela = ctx.new_page()
    tela.add_init_script(SESSAO)
    tela.goto(NOVO + "/PORTAL-MORAIS/ligacoes.html")
    tela.wait_for_function("typeof fila === 'function'", timeout=15000)
    assert tela.evaluate("fila().length") == 2
    assert tela.evaluate("JSON.parse(localStorage.getItem('og_fila_v1')).length") == 1
    foto = tela.evaluate("""() => new Promise(ok => { const r = indexedDB.open('morais_vistorias');
        r.onsuccess = () => { const q = r.result.transaction('envios').objectStore('envios').get(7);
          q.onsuccess = () => { const b = q.result && q.result.pdf; ok(b instanceof Blob ? [b.size, b.type] : null); }; }; })""")
    assert foto == [len("FOTO-BINARIA"), "image/jpeg"]

    # recuperar de novo não sobrescreve o que já existe
    tela.evaluate("localStorage.setItem('morais_fila', JSON.stringify([{acao:'novo-no-aparelho'}]))")
    rec2 = ctx.new_page()
    rec2.goto(NOVO + "/PORTAL-MORAIS/recuperar.html")
    rec2.set_input_files("#arquivo", str(arq))
    rec2.click("#restaurar")
    rec2.wait_for_selector("#resultado", state="visible")
    assert "já tinha" in rec2.inner_text("#resultado")
    assert rec2.evaluate("JSON.parse(localStorage.getItem('morais_fila'))[0].acao") == "novo-no-aparelho"


@pytest.mark.parametrize("corpo,trecho", [
    ({"formato": "morais-copia-v1", "itens": [], "localStorage": {"morais_sessao": "{\"token\":\"x\"}"}, "indexedDB": {}}, "fora da lista"),
    ({"formato": "morais-copia-v1", "itens": [], "localStorage": {}, "indexedDB": {"banco_estranho/loja": []}}, "fora da lista"),
    ({"formato": "outro", "localStorage": {}}, "não é uma cópia"),
])
def test_nao_aceita_chave_fora_da_lista_nem_arquivo_de_outro_formato(mundo, tmp_path, corpo, trecho):
    ctx, _ = mundo
    f = tmp_path / "x.json"
    f.write_text(json.dumps(corpo), encoding="utf-8")
    rec = ctx.new_page()
    rec.goto(NOVO + "/PORTAL-MORAIS/recuperar.html")
    rec.set_input_files("#arquivo", str(f))
    rec.wait_for_selector("#erro", state="visible")
    assert trecho in rec.inner_text("#erro")
    assert rec.evaluate("localStorage.length") == 0                                           # nada foi gravado
    assert not rec.is_visible("#restaurar")
