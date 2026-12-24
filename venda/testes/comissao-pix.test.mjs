/* 07/12/2026: "Cadastrar chave Pix" da comissão do corretor (ComissaoMC.gs, ação mcComissaoPix).
 * Grava CHAVE PIX (e o CPF/CNPJ que faltar) na linha do corretor em CORRETORES – CONTRATO. Nunca troca documento.
 * Dados inventados — o repositório é público. */
import test from "node:test";
import assert from "node:assert/strict";
import { criarGas, notionFalso, assinar, texto, COLUNAS_REAIS, PAGE_ID_PADRAO } from "./fakes.mjs";

const DIA = 86400000, COND = "db-cond";
const tokenDe = (t = "ADM") => assinar({ u: "ana.teste", t, a: ["VENDAS"], exp: Date.now() + DIA });
const PROPS = { NOTION_TOKEN: "ntn-teste", SESSION_SECRET: "segredo-de-teste", DB_VENDAS: "db-vendas", DB_VENDAS_COND: COND,
                DB_FILA_ROBO: "db-fila", DB_CORRETORES: "db-corr" };
const COLS = Object.assign({}, COLUNAS_REAIS, { "MC - VENDA ID": "rich_text", "MC - COMISSÃO": "rich_text", " COMISSÃO ": "number",
  CORRETOR: { tipo: "select", opcoes: ["CORRETOR TESTE"] } });
const ESQ = { NOME: "title", "CPF/CNPJ": "rich_text", "CHAVE PIX": "rich_text", APELIDO: "rich_text" };
const tit = (s) => ({ title: [{ plain_text: s, text: { content: s } }] });
const rt = (s) => ({ rich_text: s ? [{ plain_text: s, text: { content: s } }] : [] });
const CPF = "529.982.247-25";   /* válido e inventado */

function montar({ linhas = [{ NOME: tit("CORRETOR TESTE"), "CPF/CNPJ": rt(""), "CHAVE PIX": rt(""), APELIDO: rt("") }], dbId = COND } = {}) {
  const n = notionFalso({ colunas: COLS, valores: { CORRETOR: { select: { name: "CORRETOR TESTE" } } }, dbId,
                          bases: { "db-corr": JSON.parse(JSON.stringify(linhas)) }, esquemas: { "db-corr": ESQ } });
  const g = criarGas({ props: Object.assign({}, PROPS), rotas: (url, opt) => n.rota(url, opt) });
  const chamar = (x, perfil = "ADM") => g.chamar(Object.assign({ action: "mcComissaoPix", token: tokenDe(perfil), pageId: PAGE_ID_PADRAO }, x));
  const val = (i, col) => ((n.bases["db-corr"][i][col] || {}).rich_text || []).map((t) => t.plain_text || t.text.content).join("");
  return { g, n, chamar, val };
}

test("validar: cada tipo de chave", () => {
  const { g } = montar();
  const v = g.ctx.comissaoPixValidar;
  assert.deepEqual(JSON.parse(JSON.stringify(v("CPF", CPF, ""))), { ok: true, chave: "CPF: 52998224725", documento: "" });   /* outro realm (vm) */
  assert.equal(v("CPF", "529.982.247-00").erro, "PIX_CPF_INVALIDO");
  assert.equal(v("CNPJ", "00.000.000/0001-91").chave, "CNPJ: 00000000000191");
  assert.equal(v("CELULAR", "+55 (62) 99999-0000").chave, "CELULAR: 62999990000");
  assert.equal(v("CELULAR", "1234").erro, "PIX_CELULAR_INVALIDO");
  assert.equal(v("E-MAIL", "Fulano@Teste.Example").chave, "E-MAIL: fulano@teste.example");
  assert.equal(v("ALEATÓRIA", "123e4567-e89b-12d3-a456-426614174000").chave, "ALEATÓRIA: 123e4567-e89b-12d3-a456-426614174000");
  assert.equal(v("ALEATÓRIA", "xyz").erro, "PIX_ALEATORIA_INVALIDA");
  assert.equal(v("BOLETO", "1").erro, "PIX_TIPO_INVALIDO");
  assert.equal(v("CPF", CPF, "111").erro, "DOCUMENTO_INVALIDO");
});

test("grava chave e CPF/CNPJ vazio na linha do corretor; log sem a chave", () => {
  const c = montar();
  const r = c.chamar({ tipo: "CPF", chave: CPF, documento: CPF });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(c.val(0, "CHAVE PIX"), "CPF: 52998224725");
  assert.equal(c.val(0, "CPF/CNPJ"), "529.982.247-25");
  assert.doesNotMatch(c.g.logs.join("\n"), /52998224725|529\.982/);
});

test("documento já no cadastro: diferente não é trocado; igual ou em branco segue", () => {
  const linhas = [{ NOME: tit("CORRETOR TESTE"), "CPF/CNPJ": rt("111.444.777-35"), "CHAVE PIX": rt(""), APELIDO: rt("") }];
  let c = montar({ linhas });
  assert.equal(c.chamar({ tipo: "CPF", chave: CPF, documento: CPF }).erro, "DOCUMENTO_DIVERGE");
  assert.equal(c.val(0, "CHAVE PIX"), "");
  c = montar({ linhas });
  assert.equal(c.chamar({ tipo: "CELULAR", chave: "62 99999 0000", documento: "" }).ok, true);
  assert.equal(c.val(0, "CHAVE PIX"), "CELULAR: 62999990000");
  assert.equal(c.val(0, "CPF/CNPJ"), "111.444.777-35");
});

test("sem linha do corretor: cria com o nome da venda; sem documento nenhum, recusa", () => {
  let c = montar({ linhas: [] });
  assert.equal(c.chamar({ tipo: "CPF", chave: CPF, documento: "" }).erro, "DOCUMENTO_FALTANDO");
  const r = c.chamar({ tipo: "CPF", chave: CPF, documento: CPF });
  assert.equal(r.ok, true, JSON.stringify(r)); assert.equal(r.linhaNova, true);
  assert.equal(c.n.bases["db-corr"][0].NOME.title[0].text.content, "CORRETOR TESTE");
});

test("achada pelo APELIDO; só ADM/MASTER; só condomínio", () => {
  const linhas = [{ NOME: tit("NOME COMPLETO"), "CPF/CNPJ": rt(""), "CHAVE PIX": rt(""), APELIDO: rt("CORRETOR TESTE") }];
  const c = montar({ linhas });
  assert.equal(c.chamar({ tipo: "CPF", chave: CPF, documento: CPF }, "GERAL").erro, "SEM_PERMISSAO_PIX");
  assert.equal(c.chamar({ tipo: "CPF", chave: CPF, documento: CPF }, "MASTER").ok, true);
  assert.equal(c.val(0, "CHAVE PIX"), "CPF: 52998224725");
  assert.equal(montar({ dbId: "db-vendas" }).chamar({ tipo: "CPF", chave: CPF, documento: CPF }).erro, "SO_CONDOMINIO");
});

import { createRequire } from "node:module";
const D = createRequire(import.meta.url)("../../venda-dossie.js");
const RECUSA_PIX = "RECUSADO: o favorecido não tem chave Pix (nem no cadastro do Mais Controle nem na CORRETORES – CONTRATO) — use \"Cadastrar chave Pix\" e peça de novo";

test("tela: a recusa por falta de Pix abre o bloco Cadastrar chave Pix; fora disso fica recolhido", () => {
  assert.equal(D.comPixPreciso(RECUSA_PIX), true);
  assert.equal(D.comPixPreciso("RECUSADO: o corretor não está cadastrado no Mais Controle (nem pelo CPF nem pelo e-mail) — use \"Cadastrar chave Pix\""), true);
  assert.equal(D.comPixPreciso("PRÉVIA OK [#1a2b3c4d] | x"), false);
  assert.equal(D.comPixPreciso("RECUSADO: parcelas somam R$ 10,00 e o saldo da comissão é R$ 5,00"), false);
  const e = { comissao: 16000, jaLancado: 0, texto: RECUSA_PIX, corretor: "CORRETOR TESTE" };
  const h = D.htmlComissao(e, { adm: true, hoje: "2026-12-07" });
  assert.match(h, /<details class="dz-linha com com-pix" open>/);
  assert.match(h, /data-com="pix-chave"/); assert.match(h, /data-com="pix-doc"/);
  assert.match(h, /data-acao="com-pix-salvar" disabled/, "sem chave digitada o botão fica desligado");
  assert.match(D.htmlComissao(e, { adm: true, hoje: "2026-12-07", pix: { chave: "x" } }), /data-acao="com-pix-salvar">/);
  const ok = D.htmlComissao(Object.assign({}, e, { texto: "PRÉVIA OK [#1a2b3c4d] | x" }), { adm: true, hoje: "2026-12-07" });
  assert.match(ok, /<details class="dz-linha com com-pix">/);
  assert.match(D.htmlComissao(e, { adm: false, hoje: "2026-12-07", pix: { chave: "x" } }), /data-acao="com-pix-salvar" disabled/);
  assert.match(D.htmlComissao(Object.assign({}, e, { podePix: true }), { adm: false, hoje: "2026-12-07", pix: { chave: "x" } }), /data-acao="com-pix-salvar">/, "24/12: gestor comercial cadastra");
  assert.doesNotMatch(D.htmlComissao(Object.assign({}, e, { jaLancado: 16000 }), { adm: true }), /com-pix/, "comissão já lançada inteira: sem bloco");
});
