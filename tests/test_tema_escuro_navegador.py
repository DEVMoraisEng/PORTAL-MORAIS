"""Tema claro não pode ficar misturado com o escuro (print do Morais em 23/12: filtros, cartões e planilha escuros com a
página clara). Navegador real (Chromium headless); precisa do pacote playwright com Chromium (senão o teste é pulado)."""
from pathlib import Path

import pytest

sync_api = pytest.importorskip("playwright.sync_api")

JS = (Path(__file__).resolve().parent.parent / "tema-escuro.js").read_text(encoding="utf-8")
LINHAS = "".join("<tr>" + "<td class=c>x</td>" * 12 + "</tr>" for _ in range(400))
PAGINA = ('<!doctype html><html data-tema="claro"><head><style>.c{background:#fff;color:#1a3347}</style></head>'
          "<body><table><tbody>" + LINHAS + "</tbody></table></body></html>")
ESCUROS = "[...document.querySelectorAll('.c')].filter(e=>getComputedStyle(e).backgroundColor!=='rgb(255, 255, 255)').length"


@pytest.fixture()
def pagina():
    with sync_api.sync_playwright() as pw:
        try:
            nav = pw.chromium.launch()
        except Exception as e:  # sem Chromium instalado
            pytest.skip("chromium indisponível: %s" % e)
        pg = nav.new_page()
        pg.set_content(PAGINA)
        pg.add_script_tag(content=JS)
        yield pg
        nav.close()


def tema(pg, t):
    pg.evaluate("t => { document.documentElement.dataset.tema = t }", t)


def test_voltar_para_o_claro_com_a_passada_no_meio(pagina):
    # a passada começa 220 ms depois de escolher o escuro e anda em pedaços
    pagina.evaluate("""() => new Promise(r => { document.documentElement.dataset.tema = 'escuro';
      setTimeout(() => { document.documentElement.dataset.tema = 'claro'; r() }, 245) })""")
    pagina.wait_for_timeout(5000)
    assert pagina.evaluate(ESCUROS) == 0


def test_linha_guardada_fora_da_tela_volta_clara(pagina):
    tema(pagina, "escuro")
    pagina.wait_for_function(ESCUROS + " === 4800", timeout=30000)
    pagina.evaluate("window.g = document.querySelector('tr'); g.remove()")
    tema(pagina, "claro")
    pagina.wait_for_timeout(300)
    pagina.evaluate("document.querySelector('tbody').prepend(g)")
    pagina.wait_for_timeout(300)
    assert pagina.evaluate(ESCUROS) == 0
