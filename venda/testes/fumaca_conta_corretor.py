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
      comissaoCorretor: { pagaPor: 'COMPRADOR', corretor: 'FULANO NOVO', temCadastro: false, faltaDados: ['CRECI', 'CPF/CNPJ', 'E-MAIL'], campos: [], colunasFaltando: [], forma: '' } },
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
            conf(pg.locator('[data-campo="corretor|E-MAIL"]').count() == 1, "CRECI, CPF/CNPJ e e-mail já abertos, antes de gerar")
            # documento do corretor (PJ): de outro nome pergunta; confirmado, preenche e sugere o e-mail
            pg.evaluate("""() => { const f0 = window.fetch; window.leituras = 0;
              window.fetch = async (u, o) => { const b = JSON.parse(o.body);
                if (b.action === 'lerCreciCorretor') { window.leituras++; window.corpos.push(b);
                  const cc = Object.assign({}, window.respostas.contratoEstado.comissaoCorretor, { faltaDados: ['CRECI', 'E-MAIL'], temCadastro: true });
                  if (b.confirmarNome) window.respostas.contratoEstado.comissaoCorretor = cc;
                  const r = b.confirmarNome ? { ok: true, preenchidos: ['CPF/CNPJ'], divergencias: [], descartados: [], guardado: true, linhaNova: true, emailSugerido: 'lido@exemplo.test', comissaoCorretor: cc }
                    : { ok: false, erro: 'DOC_DE_OUTRO_NOME', lido: 'EXEMPLAR LTDA', corretor: 'FULANO NOVO' };
                  return { ok: true, status: 200, json: async () => r, text: async () => JSON.stringify(r) }; }
                return f0(u, o); }; }""")
            pg.evaluate("() => { window.perguntas = []; window.confirm = (m) => { window.perguntas.push(m); return true; }; }")
            pg.locator('[data-campo="corretor|CRECI"]').fill("77.777")
            with pg.expect_file_chooser() as fc:
                pg.locator('[data-acao="c-creci-subir"]').click()
            fc.value.set_files({"name": "cnpj.pdf", "mimeType": "application/pdf", "buffer": b"%PDF-1.4 falso"})
            pg.wait_for_selector("[data-creci-msg]"); pg.wait_for_timeout(300)
            conf(any("EXEMPLAR LTDA" in q for q in pg.evaluate("() => window.perguntas")), "documento de outro nome: pergunta antes")
            conf(pg.locator('[data-campo="corretor|CPF/CNPJ"]').count() == 0, "o que o documento preencheu some das caixas")
            conf(pg.input_value('[data-campo="corretor|E-MAIL"]') == "lido@exemplo.test", "e-mail do documento vem na caixa para conferir")
            conf(pg.input_value('[data-campo="corretor|CRECI"]') == "77.777", "o que já estava digitado não se perde")
            if len(sys.argv) > 1:
                pg.locator('[data-acao="c-creci-subir"]').scroll_into_view_if_needed()
                pg.screenshot(path=str(pathlib.Path(sys.argv[1]) / "corretor-375.png"))
            # só o CRECI digitado: gera assim mesmo e lista o que o final ainda cobra
            pg.locator('[data-campo="corretor|E-MAIL"]').fill("")
            pg.evaluate("""() => { window.respostas.salvarCamposContrato = { ok: true, nome: 'PRÉ.pdf', url: 'https://exemplo.invalid/p.pdf', salvos: ['corretor'], pendentes: ['Corretor: E-MAIL'],
              comissaoCorretor: Object.assign({}, window.respostas.contratoEstado.comissaoCorretor, { faltaDados: ['E-MAIL'] }) }; }""")
            pg.locator('select[data-conta]').select_option(label="Digitar outra conta")
            pre(); tipo()
            conf("ainda falta" in pg.inner_text("#pn-body") and pg.locator('[data-acao="c-ver-pre"]').count() == 1, "pré-contrato sai e a tela lista o que falta só para o final")
            conf(pg.locator('[data-acao="c-aprovar"]').count() == 0, "com pendência não aparece o Conferi")
            if len(sys.argv) > 1:
                pg.locator('[data-acao="c-ver-pre"]').scroll_into_view_if_needed()
                pg.screenshot(path=str(pathlib.Path(sys.argv[1]) / "pendente-375.png"))
            pg.evaluate("() => { window.respostas.salvarCamposContrato = { ok: true, nome: 'PRÉ.pdf', url: 'https://exemplo.invalid/p.pdf', salvos: ['corretor', 'conta'] }; }")
            for k, x in (("E-MAIL", "fulano@exemplo.test"),):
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
