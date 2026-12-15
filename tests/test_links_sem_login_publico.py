"""Virada 11/12/2026: os links sem login (Serviços do pós obra e Demandas do mês) gerados no endereço novo apontam
para o endereço PÚBLICO (mapas.), porque portal.<DOMINIO> fica atrás do Access e o funcionário em campo não tem login.
No endereço antigo (github.io) continuam no próprio site. As duas telas estão na lista fechada do público."""
import re
import subprocess
import sys
from pathlib import Path

RAIZ = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(RAIZ / "nuvem"))
import montar_site  # noqa: E402

CASOS = (("pos-obra.html", "servicos.html"), ("documentos.html", "demandas.html"))


def _expressao(arq, tela):
    txt = (RAIZ / arq).read_text(encoding="utf-8")
    m = re.search(r"const url\s*=\s*(\(.*?\))\s*\+\s*\"" + re.escape(tela) + r"\?k=\"", txt, re.S)
    assert m, arq
    return m.group(1)


def _avaliar(expr, href):
    js = ("const location = new URL(%r);" % href) + "console.log(" + expr + ");"
    return subprocess.run(["node", "-e", js], capture_output=True, text=True, check=True).stdout.strip()


def test_endereco_novo_gera_link_no_publico():
    for arq, tela in CASOS:
        e = _expressao(arq, tela)
        assert _avaliar(e, "https://portal.moraisengenhariaeconstrucao.com/PORTAL-MORAIS/" + arq) == \
            "https://mapas.moraisengenhariaeconstrucao.com/PORTAL-MORAIS/", arq


def test_endereco_antigo_continua_no_proprio_site():
    for arq, tela in CASOS:
        e = _expressao(arq, tela)
        assert _avaliar(e, "https://devmoraiseng.github.io/PORTAL-MORAIS/" + arq + "?x=1") == \
            "https://devmoraiseng.github.io/PORTAL-MORAIS/", arq
        assert _avaliar(e, "http://localhost:8000/" + arq) == "http://localhost:8000/", arq


def test_telas_sem_login_e_o_que_elas_carregam_estao_no_publico():
    for tela in ("servicos.html", "demandas.html", "leads-ipes.html", "venda-corretor.html"):
        assert tela in montar_site.PUBLICO_PORTAL
        html = (RAIZ / tela).read_text(encoding="utf-8")
        for ref in re.findall(r'<(?:script|link)[^>]*?(?:src|href)="([^"#?]+)', html):
            if ref.startswith(("http", "//", "data:")):
                continue
            assert ref in montar_site.PUBLICO_PORTAL, (tela, ref)


def test_icone_do_celular_no_portal():
    """11/12/2026: atrás do Access o iPhone instalava com a letra "M"; a página de entrada declara o ícone."""
    for tela in ("index.html", "login.html"):
        html = (RAIZ / tela).read_text(encoding="utf-8")
        assert '<link rel="apple-touch-icon" href="img/logo-192.png">' in html, tela
    assert (RAIZ / "img/logo-192.png").is_file()
