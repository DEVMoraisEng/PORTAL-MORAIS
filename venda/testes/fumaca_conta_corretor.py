# -*- coding: utf-8 -*-
"""Fumaça da aba Contrato da casa de rua (03/12/2026, Juliana): conta sem dados bancários e corretor digitado sem salvar.
Tela de verdade (venda-dossie.js), servidor falso, sem rede. Uso: python venda/testes/fumaca_conta_corretor.py [pasta dos prints]"""
import pathlib
import sys

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(pathlib.Path(__file__).parent))
from fumaca_tela import HTML, PAGINA, RAIZ  # noqa: E402

ESTADO = """() => {
  const A = 'a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1', B = 'b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2', C = 'c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3';
  const conta = { opcoes: [{ id: A, nome: 'CONTA COMPLETA' }, { id: B, nome: 'CONTA DA OBRA SEM BANCO', falta: ['banco', 'agência'] }, { id: C, nome: 'CONTA VAZIA', falta: ['banco'] }], escolhida: null, padrao: B };
  window.corpos = []; const f = window.fetch;
  window.fetch = async (u, o) => { window.corpos.push(JSON.parse(o.body)); return f(u, o); };
  Object.assign(window.respostas, {
    contratoEstado: { ok: true, gerado: false, etapa: 'NENHUM', pre: null, nome: '', url: '', casaDeRua: true, tipoCasa: 'CASA PRONTA', conta: conta,
      intermediador: { modo: 'CORRETOR', escolhido: 'CORRETOR', corretor: 'FULANO NOVO', imobiliaria: 'IMOB TESTE', nome: 'FULANO NOVO', pessoa: '' },
      comissaoCorretor: { pagaPor: 'COMPRADOR', corretor: 'FULANO NOVO', temCadastro: false, campos: [], colunasFaltando: [], forma: '' } },
    gerarPreContrato: { ok: false, erro: 'FALTAM_DADOS', faltas: ['x'], campos: { conta: true, outras: [], grupos: [{ grupo: 'corretor', titulo: 'Corretor', criar: true,
      campos: [{ coluna: 'CRECI', rotulo: 'CRECI', tipo: 'texto' }, { coluna: 'CPF/CNPJ', rotulo: 'CPF/CNPJ', tipo: 'cpfcnpj' }, { coluna: 'E-MAIL', rotulo: 'E-mail', tipo: 'email' }] }] } },
    escolherContaRecebimento: { ok: false, erro: 'CONTA_SEM_DADOS', falta: ['banco', 'agência'] },
    salvarCamposContrato: { ok: true, nome: 'PRÉ.pdf', url: 'https://exemplo.invalid/p.pdf', salvos: ['corretor', 'conta'] } });
}"""


def main() -> int:
    falhas, erros = [], []

    def conf(c, m):
        if not c:
            falhas.append(m)
        print(("ok   " if c else "FALHA ") + m)
    js = (RAIZ / "venda-dossie.js").read_text(encoding="utf-8")
    js = js.replace('var URL_PORTAL_VENDA = "', 'var URL_PORTAL_VENDA = "https://script.google.com/macros/s/FALSO/exec', 1)
    (RAIZ / "_fumaca-dossie2.js").write_text(js, encoding="utf-8")
    v = (RAIZ / "vendas.html").read_text(encoding="utf-8")
    html = HTML.replace('src="venda-dossie.js"', 'src="_fumaca-dossie2.js"').replace("/*CSS_DO_VENDAS*/", v[v.index("<style>") + 7:v.index("</style>")])
    (RAIZ / "_fumaca2.html").write_text(html.replace("width:560px", "max-width:560px"), encoding="utf-8")
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            pg = b.new_page(viewport={"width": 375, "height": 812})
            pg.on("pageerror", lambda e: erros.append(str(e)))
            pg.route("**/*", lambda r: r.continue_() if r.request.url.startswith("file:") else r.abort())
            pg.goto((RAIZ / "_fumaca2.html").as_uri())
            pg.evaluate(ESTADO)
            pg.evaluate("(id) => { OBRA_ABERTA = id; document.getElementById('pn-body').insertAdjacentHTML('beforeend','<div class=\"grp\">x</div>'); }", PAGINA)
            pg.wait_for_selector("select[data-conta]")
            sel = pg.locator("select[data-conta]")
            conf("CONTA VAZIA" not in sel.inner_text(), "conta sem dados não aparece na lista")
            conf("falta banco e agência" in sel.inner_text(), "conta da obra incompleta aparece dizendo o que falta")
            sel.select_option(label="CONTA COMPLETA"); pg.wait_for_timeout(300)   # o servidor falso recusa: mesma resposta de conta sem dados
            conf(pg.locator('[data-conta-campo="banco"]').count() == 1, "conta recusada abre as caixas para digitar")
            conf("Conta não salva" in pg.inner_text("#pn-body"), "a tela diz que NÃO salvou e o que falta")
            if len(sys.argv) > 1:
                pg.locator("select[data-conta]").scroll_into_view_if_needed()
                pg.screenshot(path=str(pathlib.Path(sys.argv[1]) / "conta-375.png"))
            pre = lambda: pg.locator('[data-acao="c-pre"]').first.click()
            tipo = lambda: (pg.wait_for_selector('[data-acao="c-tipo-escolher"]'), pg.locator('[data-acao="c-tipo-escolher"]').first.click(), pg.wait_for_timeout(400))
            pre(); tipo()
            conf(pg.locator('[data-campo="corretor|E-MAIL"]').count() == 1, "cadastro novo do corretor pede o e-mail junto")
            for k, x in (("CRECI", "12.345"), ("CPF/CNPJ", "111.444.777-35"), ("E-MAIL", "fulano@exemplo.test")):
                pg.locator('[data-campo="corretor|%s"]' % k).fill(x)
            for k, x in (("banco", "756"), ("agencia", "1"), ("conta", "2-3")):
                pg.locator('[data-conta-campo="%s"]' % k).fill(x)
            pre(); tipo()   # o botão de cima, sem passar pelo "Salvar dados" nem pelo "Salvar conta"
            u = pg.evaluate("() => window.corpos.filter(c => /gerarPre|salvarCampos/.test(c.action)).pop()")
            conf(u["action"] == "salvarCamposContrato" and u.get("campos", {}).get("corretor", {}).get("E-MAIL") == "fulano@exemplo.test"
                 and (u.get("conta") or {}).get("banco") == "756", "Gerar leva junto o corretor e a conta digitados")
            conf(pg.locator("[data-interm]").count() == 1, "o cartão do corretor continua na tela depois de gerar")
            for lw in (360, 375, 414, 1366, 1920):
                pg.set_viewport_size({"width": lw, "height": 812}); pg.wait_for_timeout(100)
                sw = pg.evaluate("() => document.documentElement.scrollWidth")
                conf(sw <= lw, "cabe em %d px (scrollWidth %d)" % (lw, sw))
            b.close()
    finally:
        for n in ("_fumaca-dossie2.js", "_fumaca2.html"):
            (RAIZ / n).unlink(missing_ok=True)
    print("erros de página:", erros)
    return 1 if falhas or erros else 0


if __name__ == "__main__":
    sys.exit(main())
