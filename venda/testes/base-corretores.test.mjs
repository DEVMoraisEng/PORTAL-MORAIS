/* 08/12/2026 (Gustavo): base de corretores — TIPO, SITUAÇÃO (IMOBILIÁRIA/MERCADO), IMOBILIÁRIA ATUAL. Só dados inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import { tokenDe, PAGE, cenario, tit, sel, rt, rel, CORRETOR, mescla, colunasVenda } from "./contrato-cenario.mjs";

const ESQ = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email",
  "CRECI - DOCUMENTO": "files", TIPO: "select", "SITUAÇÃO": "select", "IMOBILIÁRIA ATUAL": "relation" };
const IMOB_A = { NOME: tit("EXEMPLO IMOVEIS LTDA"), "CPF/CNPJ": rt("11.222.333/0001-81"), APELIDO: rt("EXEMPLO"), TIPO: sel("IMOBILIÁRIA") };
const IMOB_B = { NOME: tit("OUTRA IMOB LTDA"), "CPF/CNPJ": rt("22.333.444/0001-90"), APELIDO: rt("OUTRA") };   /* sem TIPO: vale o CNPJ */
const PESSOA = (extra = {}) => mescla(CORRETOR, Object.assign({ NOME: tit("FULANO DE TAL"), APELIDO: rt("Corretor Teste"), TIPO: sel("CORRETOR") }, extra));
const chamar = (c, x) => c.g.chamar(Object.assign({ token: tokenDe(), pageId: PAGE }, x));

function cen(venda, linhas, esq = ESQ) {
  const colunas = Object.assign(colunasVenda(), { "IMOBILIÁRIA": { tipo: "select", opcoes: ["EXEMPLO", "OUTRA", "MERCADO"] } });
  return cenario({ colunas, venda: Object.assign({ CORRETOR: sel("Corretor Teste") }, venda),
    bases: { "db-corr": structuredClone(linhas) }, esquemas: { "db-corr": esq } });
}
const interm = (c) => c.acao("contratoEstado").intermediador;

test("estado traz as imobiliárias da base (TIPO ou CNPJ), sem corretores", () => {
  const c = cen({}, [PESSOA(), IMOB_A, IMOB_B]);
  assert.deepEqual(interm(c).imobiliarias.map((x) => x.nome), ["EXEMPLO IMOVEIS LTDA", "OUTRA IMOB LTDA"]);
});

test("venda sem imobiliária: sugere a IMOBILIÁRIA ATUAL do corretor (não grava sozinho)", () => {
  const c = cen({}, [PESSOA({ "SITUAÇÃO": sel("IMOBILIÁRIA"), "IMOBILIÁRIA ATUAL": rel("db-corr-linha-1") }), IMOB_A]);
  const im = interm(c);
  assert.equal(im.imobiliaria, "");
  assert.deepEqual(im.sugerida, { id: "db-corr-linha-1", nome: "EXEMPLO IMOVEIS LTDA" });
  assert.equal(c.n.patches.length, 0);
});

test("venda antiga com outra imobiliária: vale a da venda, mesmo o corretor tendo mudado", () => {
  const c = cen({ "IMOBILIÁRIA": sel("OUTRA") }, [PESSOA({ "SITUAÇÃO": sel("IMOBILIÁRIA"), "IMOBILIÁRIA ATUAL": rel("db-corr-linha-1") }), IMOB_A, IMOB_B]);
  const im = interm(c);
  assert.equal(im.imobiliaria, "OUTRA");
  assert.equal(im.sugerida, null);
});

test("MERCADO na venda: modo forçado a CORRETOR mesmo com CORRETOR_MODO antigo", () => {
  const c = cen({ "IMOBILIÁRIA": sel("MERCADO") }, [PESSOA()]);
  c.p["CORRETOR_MODO_" + PAGE.replace(/-/g, "")] = "IMOBILIARIA";
  const im = interm(c);
  assert.equal(im.mercado, true); assert.equal(im.modo, "CORRETOR");
  const r = chamar(c, { action: "escolherCorretorContrato", modo: "AMBOS" });
  assert.equal(r.ok, false); assert.match(r.erros[0], /Mercado/);
});

test("base sem as colunas novas: lista pelo CNPJ e nada quebra", () => {
  const velho = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email" };
  const sem = (l) => { const x = structuredClone(l); delete x.TIPO; return x; };
  const c = cen({}, [sem(PESSOA()), sem(IMOB_A)], velho);
  assert.deepEqual(interm(c).imobiliarias.map((x) => x.nome), ["EXEMPLO IMOVEIS LTDA"]);
  assert.equal(interm(c).sugerida, null);
});
