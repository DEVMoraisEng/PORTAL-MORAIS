/* 03/12/2026 (Juliana): "não aceita pôr o banco, não salva" e "corretor: preenche certinho e no final não gera contrato".
 * Só dados inventados — o repositório é público. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { CV, tokenDe, PAGE, tit, rt, sel, cenario } from "./contrato-cenario.mjs";
const D = createRequire(import.meta.url)("../../venda-dossie.js");

const A = "a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1a1", B = "b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2b2", P = "c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3c3";
const T = (s) => Object.assign({ type: "rich_text" }, rt(s));
const linha = (id, nome, banco, ag, num, pix) => ({ id, parent: { database_id: "db-contas" }, properties: {
  Conta: Object.assign({ type: "title" }, tit(nome)), Banco: T(banco), "Agência": T(ag), "Número": T(num), "CHAVE PIX": T(pix) } });
const CONTAS = [linha(A, "COMPLETA", "756", "1", "2-3", ""), linha(B, "SEM BANCO", "", "", "9-9", ""), linha(P, "SO PIX", "", "", "", "pix@exemplo.test")];
const rotaExtra = (url) => {
  if (/\/databases\/db-contas\/query$/.test(url)) return { json: { results: CONTAS, has_more: false } };
  const l = CONTAS.find((x) => url.endsWith("/pages/" + x.id));
  return l ? { json: l } : undefined;
};
const chamar = (c, payload, tok = tokenDe()) => c.g.chamar(Object.assign({ token: tok, pageId: PAGE }, payload));
const comContas = () => cenario({ props: { DB_CONTAS_BANCARIAS: "db-contas" }, rotaExtra });

test("faltaNaConta é a mesma régua do contrato: banco+agência+conta, ou só Pix", () => {
  assert.deepEqual(CV.faltaNaConta({ banco: "756", agencia: "1", conta: "2" }), []);
  assert.deepEqual(CV.faltaNaConta({ pix: "x" }), []);
  assert.deepEqual(CV.faltaNaConta({ conta: "2", pix: "x" }), ["banco", "agência"]);
  assert.deepEqual(CV.faltaNaConta({}), ["banco", "agência", "número da conta"]);
});

test("conta incompleta: a lista diz o que falta e escolher NÃO grava (antes dizia salva e o contrato recusava)", () => {
  const c = comContas();
  const ops = c.acao("contratoEstado").conta.opcoes;
  assert.deepEqual(ops.find((o) => o.id === A), { id: A, nome: "COMPLETA" });
  assert.deepEqual(ops.find((o) => o.id === B).falta, ["banco", "agência"]);
  assert.equal(ops.find((o) => o.id === P).falta, undefined);
  assert.doesNotMatch(JSON.stringify(ops), /9-9|pix@/, "a lista continua sem dado bancário");
  assert.deepEqual(chamar(c, { action: "escolherContaRecebimento", conta: { id: B } }), { ok: false, erro: "CONTA_SEM_DADOS", falta: ["banco", "agência"] });
  assert.equal(c.acao("contratoEstado").conta.escolhida, null);
  assert.equal(chamar(c, { action: "escolherContaRecebimento", conta: { id: P } }).ok, true);
  assert.equal(chamar(c, { action: "escolherContaRecebimento", conta: { id: A } }).ok, true);
});

test("tela: conta incompleta some da lista, menos a que está em uso (com aviso)", () => {
  const ops = [{ id: A, nome: "COMPLETA" }, { id: B, nome: "SEM BANCO", falta: ["banco", "agência"] }];
  const h = D.htmlConta(D.contaDoEstado({ opcoes: ops, escolhida: null, padrao: "" }), {}, "");
  assert.match(h, /COMPLETA/); assert.doesNotMatch(h, /SEM BANCO/); assert.match(h, /Não achou a conta\?/);
  const u = D.htmlConta(D.contaDoEstado({ opcoes: ops, escolhida: null, padrao: B }), {}, "");
  assert.match(u, /SEM BANCO \(conta da obra\) — falta banco e agência/); assert.match(u, /class="dz-aviso">A conta SEM BANCO está sem banco e agência/);
  assert.match(D.mensagemContrato({ erro: "CONTA_SEM_DADOS", falta: ["banco", "agência"] }), /^Conta não salva: no cadastro ela está sem banco e agência\./);
  assert.match(D.htmlConta(D.contaDoEstado({ opcoes: ops, escolhida: null, padrao: "" }), { msgConta: "Conta de recebimento salva." }, ""), /role="status">Conta de recebimento salva\./);
});

test("corretor sem cadastro na casa de rua: o e-mail é pedido junto com CRECI e CPF/CNPJ; no condomínio não", () => {
  const cols = (m) => CV.camposAbertos(["Corretor: cadastro em CORRETORES – CONTRATO"], { modelo: m }).grupos[0].campos.map((x) => x.coluna);
  assert.deepEqual(cols("PRONTO"), ["CRECI", "CPF/CNPJ", "E-MAIL"]);
  assert.deepEqual(cols("CONSTRUCAO"), ["CRECI", "CPF/CNPJ", "E-MAIL"]);
  assert.deepEqual(cols("CONDOMINIO"), ["CRECI", "CPF/CNPJ"]);
});

test("corretor novo: preencher o formulário UMA vez gera o pré-contrato", () => {
  const c = cenario({ venda: { CORRETOR: sel("Fulano Novo") },
    esquemas: { "db-corr": { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", "E-MAIL": "email" } } });
  c.acao("gerarPreContrato");
  const r = c.acao("aprovarPreContrato");
  const g = r.campos.grupos.find((x) => x.grupo === "corretor");
  const valores = { CRECI: "12.345", "CPF/CNPJ": "111.444.777-35", "E-MAIL": "fulano@exemplo.test" };
  const campos = { corretor: Object.fromEntries(g.campos.map((x) => [x.coluna, valores[x.coluna]])) };
  const s = chamar(c, { action: "salvarCamposContrato", campos });
  assert.equal(s.ok, true, JSON.stringify(s));
});

test("Gerar com algo digitado e não salvo = salvar antes; nada digitado ou conta igual à gravada = só gerar", () => {
  const conta = { banco: "756", agencia: "1", conta: "2", pix: "" };
  assert.equal(D.temDigitado([{ chave: "corretor|CRECI", valor: "" }], null, null), false);
  assert.equal(D.temDigitado([{ chave: "corretor|CRECI", valor: "1" }], null, null), true);
  assert.equal(D.temDigitado([], conta, null), true);
  assert.equal(D.temDigitado([], conta, Object.assign({ operacao: "" }, conta)), false);
  assert.equal(D.temDigitado([], conta, { id: A }), true);
});
