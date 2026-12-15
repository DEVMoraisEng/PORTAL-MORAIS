"""15/12/26 — TB 14 QD 45 LT 20: o portal dizia "endereço corrigido" e no Mais Controle estava tudo em branco.
Página de mentira com o comportamento medido no MC: seção "Endereço da obra" fechada (campos escondidos), CEP com
máscara, e o formulário só registra o que foi DIGITADO (o que é escrito pelo DOM aparece na caixa e some ao salvar)."""
import importlib
import os
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
os.environ.setdefault("NOTION_TOKEN", "x")
rmo = importlib.import_module("robo_mc_obras")
sync_playwright = pytest.importorskip("playwright.sync_api").sync_playwright

HTML = """<html><body>
<div role=button tabindex=0 aria-expanded=false id=cab>%s</div>
<div id=bloco style="visibility:hidden;height:0;overflow:hidden">
 <input name="address.zipCode" value="__.___-___"><input name="address.address">
 <input name="address.addressNumber"><input name="address.complement"><input name="address.neighborhood">
 <input id=state value="Goiás"><input id=city value="Senador Canedo"></div>
<script>
 window.form = {};
 cab.onclick = () => { if (window.travada) return; const a = cab.getAttribute('aria-expanded') !== 'true';
   cab.setAttribute('aria-expanded', a); bloco.style.visibility = a ? 'visible' : 'hidden'; bloco.style.height = a ? 'auto' : '0'; };
 document.querySelectorAll('input[name]').forEach(i => i.addEventListener('input', e => {
   let v = i.value;
   if (i.name === 'address.zipCode') { v = v.replace(/\\D/g, '').slice(0, 8);
     const m = v.padEnd(8, '_'); i.value = m.slice(0,2) + '.' + m.slice(2,5) + '-' + m.slice(5);
     i.setSelectionRange(v.length + (v.length > 2) + (v.length > 5), v.length + (v.length > 2) + (v.length > 5));
     if (v.length === 8 && window.autoBairro) setTimeout(() => { const b = document.querySelector("[name='address.neighborhood']");
       b.value = window.autoBairro; form['address.neighborhood'] = window.autoBairro; }, 300); }
   if (e.isTrusted) form[i.name] = v; }));
</script></body></html>"""

OBRA = {"titulo": "TB 14 QD 45 LT 20", "cidade": "Senador Canedo", "setor": "TERRABELA CERRADO"}
CERTO = {"address.zipCode": "75250000", "address.address": "Rua TB 14", "address.addressNumber": "s/n",
         "address.complement": "QD 45 LT 20", "address.neighborhood": "Terrabela Cerrado II"}


@pytest.fixture(scope="module")
def navegador():
    with sync_playwright() as p:
        try:
            b = p.chromium.launch()
        except Exception as e:
            pytest.skip(f"sem Chromium: {str(e)[:60]}")
        yield b
        b.close()


@pytest.fixture
def pagina(navegador, monkeypatch):
    monkeypatch.setattr(rmo, "buscar_cep", lambda *a: None)
    pg = navegador.new_page()
    pg.set_default_timeout(3000)
    yield pg
    pg.close()


@pytest.mark.parametrize("secao", ["Endereço da obra", "Endereço"])
def test_endereco_fica_registrado_no_formulario(pagina, secao):
    pagina.set_content(HTML % secao)
    rmo.preencher_endereco(pagina, dict(OBRA))
    assert pagina.evaluate("form") == CERTO


def test_so_o_cep_e_bairro_trocado_pela_busca_do_mc_volta_ao_certo(pagina):
    pagina.set_content(HTML % "Endereço da obra")
    pagina.evaluate("""() => { const p = {address:'Rua TB 14', addressNumber:'s/n', complement:'QD 45 LT 20', neighborhood:'Terrabela Cerrado II'};
        for (const k in p) document.querySelector(`[name='address.${k}']`).value = p[k]; window.autoBairro = 'Centro'; }""")
    rmo.preencher_endereco(pagina, dict(OBRA), so=["cep"])
    f = pagina.evaluate("form")
    assert f["address.zipCode"] == "75250000" and f["address.neighborhood"] == "Terrabela Cerrado II"


def test_secao_que_nao_abre_vira_erro_e_nao_escreve_escondido(pagina):
    pagina.set_content(HTML % "Endereço da obra")
    pagina.evaluate("window.travada = true")
    with pytest.raises(RuntimeError, match="Endereço da obra"):
        rmo.preencher_endereco(pagina, dict(OBRA))
    assert pagina.evaluate("form") == {}


class _Pg:
    class keyboard:
        press = staticmethod(lambda *a: None)


@pytest.mark.parametrize("cep,ok", [("75250000", True), ("", False)])
def test_confere_o_que_o_mc_guardou(monkeypatch, cep, ok):
    alvo = rmo.endereco_da_obra(OBRA, None)
    monkeypatch.setattr(rmo, "abrir_edicao", lambda page, t: None)
    monkeypatch.setattr(rmo, "ler_endereco_mc", lambda page: dict(alvo, estado="Goiás", cep=cep))
    o = dict(OBRA)
    assert rmo.conferir_endereco_salvo(_Pg, o, alvo) is ok
    assert bool(o.get("_falhas")) is (not ok)


def test_aviso_de_corrigido_so_depois_de_conferir():
    src = Path(rmo.__file__).read_text(encoding="utf-8")
    c = src[src.index("def completar_no_mc("):]
    assert c.index("conferir_endereco_salvo(page, o, endereco_posto)") < c.index("anotar_correcao_mc(o, mudou)")
    assert 'abrir_secao(page, "Endereço")' not in src
