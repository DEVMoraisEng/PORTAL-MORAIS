"""11/12/2026 — "Sair" no endereço novo precisa encerrar o crachá da Cloudflare.

Sem isso, o login.html do endereço novo (entrada única via /api/sessao) religa a
pessoa sozinho no mesmo usuário: o botão parecia sair e não saía.
"""
import json, re, shutil, subprocess, pathlib
import pytest

RAIZ = pathlib.Path(__file__).resolve().parent.parent
NODE = shutil.which("node")


def _sair_js():
    src = (RAIZ / "app.js").read_text(encoding="utf-8")
    m = re.search(r"^function sair\(\)\{.*\}$", src, re.M)
    assert m, "function sair(){...} em uma linha no app.js"
    return src, m.group(0)


def _rodar(host):
    src, sair = _sair_js()
    consts = "\n".join(re.findall(r"^const (?:LOGIN|KEY|SAIR_CLOUDFLARE)\b.*$", src, re.M))
    prog = f"""
const _ls = {{morais_sessao:'x'}}, _ss = {{morais_sessao:'x'}};
const localStorage = {{removeItem:k=>delete _ls[k]}}, sessionStorage = {{removeItem:k=>delete _ss[k]}};
const location = {{hostname:{json.dumps(host)}, href:'', replace(u){{this.href=u}}}};
{consts}
{sair}
sair();
console.log(JSON.stringify({{href:location.href, ls:Object.keys(_ls), ss:Object.keys(_ss)}}));
"""
    out = subprocess.run([NODE, "-e", prog], capture_output=True, text=True, timeout=20)
    assert out.returncode == 0, out.stderr
    return json.loads(out.stdout)


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_endereco_novo_encerra_cracha_da_cloudflare():
    r = _rodar("portal.moraisengenhariaeconstrucao.com")
    assert r["href"] == "/cdn-cgi/access/logout"
    assert r["ls"] == [] and r["ss"] == []


@pytest.mark.skipif(not NODE, reason="node ausente")
def test_endereco_antigo_continua_indo_para_o_login():
    r = _rodar("devmoraiseng.github.io")
    assert r["href"] == "login.html"
    assert r["ls"] == [] and r["ss"] == []


def test_boletos_dentro_do_escritorio_tambem_encerra_o_cracha():
    t = (RAIZ / "boletos-financeiro.html").read_text(encoding="utf-8")
    linha = next(l for l in t.splitlines() if "window.sair = function" in l)
    assert '"/cdn-cgi/access/logout"' in linha and 'portal.moraisengenhariaeconstrucao.com' in linha
