/* 08/12/2026 (Gustavo): base de corretores — TIPO, SITUAÇÃO (IMOBILIÁRIA/MERCADO), IMOBILIÁRIA ATUAL. Só dados inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tokenDe, PAGE, cenario, tit, sel, rt, rel, CORRETOR, mescla, colunasVenda, MODELO_OBRA } from "./contrato-cenario.mjs";

const D = createRequire(import.meta.url)("../../venda-dossie.js");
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

/* ---- Task 3: escolherImobiliariaVenda ---- */
const escolher = (c, imobiliaria) => chamar(c, { action: "escolherImobiliariaVenda", imobiliaria });
const escritaCorretor = (c) => c.n.escritas.filter((e) => e.base === "db-corr" && e.linha === 0).at(-1);

test("escolher imobiliária da base: grava na venda (apelido) e no corretor (situação + atual)", () => {
  const c = cen({}, [PESSOA(), IMOB_A]);
  const r = escolher(c, { id: "db-corr-linha-1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "EXEMPLO");
  const p = escritaCorretor(c).props;
  assert.equal(p["SITUAÇÃO"].select.name, "IMOBILIÁRIA");
  assert.deepEqual(p["IMOBILIÁRIA ATUAL"].relation, [{ id: "db-corr-linha-1" }]);
  assert.equal(r.intermediador.imobiliaria, "EXEMPLO");
});

test("Mercado: venda = MERCADO, corretor SITUAÇÃO MERCADO e atual vazia, modo volta a CORRETOR", () => {
  const c = cen({ "IMOBILIÁRIA": sel("EXEMPLO") }, [PESSOA({ "IMOBILIÁRIA ATUAL": rel("db-corr-linha-1") }), IMOB_A]);
  chamar(c, { action: "escolherCorretorContrato", modo: "IMOBILIARIA" });
  const r = escolher(c, "MERCADO");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "MERCADO");
  const p = escritaCorretor(c).props;
  assert.equal(p["SITUAÇÃO"].select.name, "MERCADO");
  assert.deepEqual(p["IMOBILIÁRIA ATUAL"].relation, []);
  assert.equal(r.intermediador.modo, "CORRETOR");
});

test("imobiliária nova: cria linha TIPO IMOBILIÁRIA com o nome e liga o corretor nela", () => {
  const c = cen({}, [PESSOA()]);
  const r = escolher(c, { nova: { NOME: "Imob Nova Ltda", "CPF/CNPJ": "11.444.777/0001-61", "E-MAIL": "a@exemplo.com" } });
  assert.equal(r.ok, true, JSON.stringify(r));
  const nova = c.n.escritas.find((e) => e.metodo === "POST").props;
  assert.equal(nova.NOME.title[0].text.content, "IMOB NOVA LTDA");
  assert.equal(nova.TIPO.select.name, "IMOBILIÁRIA");
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "IMOB NOVA LTDA");
});

test("corretor sem cadastro: cria a linha dele (TIPO CORRETOR) ao escolher", () => {
  const c = cen({ CORRETOR: sel("Sem Cadastro") }, [IMOB_A]);
  const r = escolher(c, { id: "db-corr-linha-0" });
  assert.equal(r.ok, true, JSON.stringify(r));
  const criada = c.n.escritas.find((e) => e.metodo === "POST").props;
  assert.equal(criada.NOME.title[0].text.content, "Sem Cadastro");
  assert.equal(criada.TIPO.select.name, "CORRETOR");
  assert.deepEqual(criada["IMOBILIÁRIA ATUAL"].relation, [{ id: "db-corr-linha-0" }]);
});

test("corretor duplicado: grava só a venda e avisa", () => {
  const c = cen({}, [PESSOA(), PESSOA({ NOME: tit("OUTRO FULANO") }), IMOB_A]);
  const r = escolher(c, { id: "db-corr-linha-2" });
  assert.equal(r.ok, true);
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "EXEMPLO");
  assert.equal(c.n.escritas.length, 0);
  assert.match(r.avisos[0], /duplicado/);
});

test("base sem as colunas novas: grava a venda e avisa que faltam colunas", () => {
  const velho = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email" };
  const c = cen({}, [PESSOA(), IMOB_A], velho);
  const r = escolher(c, { id: "db-corr-linha-1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.match(r.avisos.join(" "), /SITUAÇÃO|IMOBILIÁRIA ATUAL/);
});

test("id que não é imobiliária da base é recusado", () => {
  const c = cen({}, [PESSOA(), IMOB_A]);
  assert.equal(escolher(c, { id: "db-corr-linha-0" }).ok, false);
});

test("corretor com SITUAÇÃO MERCADO e venda sem imobiliária: sugerida = Mercado", () => {
  const c = cen({}, [PESSOA({ "SITUAÇÃO": sel("MERCADO") }), IMOB_A]);
  assert.deepEqual(interm(c).sugerida, { id: "MERCADO", nome: "Mercado" });
});

test("corretor com cadastro duplicado: duplicado = true e sem sugerida", () => {
  const c = cen({}, [PESSOA(), PESSOA({ NOME: tit("OUTRO FULANO") }), IMOB_A]);
  const im = interm(c);
  assert.equal(im.duplicado, true);
  assert.equal(im.sugerida, null);
});

/* ---- Task 5: contrato só com a imobiliária ---- */
const MODELO_CNPJ = [...MODELO_OBRA, "c) Corretor: {{CORRETOR_NOME}}, CRECI nº {{CORRETOR_CRECI}}, CPF nº {{CORRETOR_DOC}}", "Assina: {{CORRETOR_NOME}} CPF nº {{CORRETOR_DOC}}"];
test("só a imobiliária no contrato: nenhum 'CPF nº' com o CNPJ dela", () => {
  const colunas = Object.assign(colunasVenda(), { "IMOBILIÁRIA": { tipo: "select", opcoes: ["EXEMPLO"] } });
  const c = cenario({ colunas, drive: { modelos: { "modelo-obra": MODELO_CNPJ, "modelo-pronto": ["MODELO PRONTO", ...MODELO_CNPJ] } },
    venda: { CORRETOR: sel("Corretor Teste"), "IMOBILIÁRIA": sel("EXEMPLO") },
    bases: { "db-corr": structuredClone([PESSOA(), mescla(IMOB_A, { CRECI: rt("CRECI-J 1"), "E-MAIL": { email: "i@exemplo.com" } })]) }, esquemas: { "db-corr": ESQ } });
  assert.equal(chamar(c, { action: "escolherCorretorContrato", modo: "IMOBILIARIA" }).ok, true);
  assert.equal(c.acao("gerarPreContrato").ok, true);
  const t = c.d.estado.salvos[c.d.estado.copias.at(-1).id].pars.join("\n");
  /* nenhum "CPF nº X" pode ter um documento de 14 dígitos (CNPJ), em qualquer formatação */
  const cpfs = [...t.matchAll(/CPF nº\s*([0-9./-]+)/g)].map((m) => m[1].replace(/\D/g, ""));
  assert.ok(cpfs.every((d) => d.length !== 14), JSON.stringify(cpfs));
  assert.match(t, /CNPJ nº 11\.222\.333\/0001-81/);
  assert.equal(t.replace(/\D/g, "").includes("11222333000181"), true);
  assert.doesNotMatch(t, /CPF nº\s*11\D*222\D*333/);
});

test("contrato final: o que falta da imobiliária aparece em caixa na tela (não manda para o Notion)", () => {
  const c = cen({ "IMOBILIÁRIA": sel("EXEMPLO") }, [PESSOA(), IMOB_A]);   /* IMOB_A sem CRECI e sem e-mail */
  chamar(c, { action: "escolherCorretorContrato", modo: "IMOBILIARIA" });
  const cc = c.acao("contratoEstado").comissaoCorretor;
  assert.equal(cc.dados.CRECI, ""); assert.equal(cc.dados["E-MAIL"], "");
  assert.deepEqual(cc.faltaDados, ["CRECI", "E-MAIL"]);
  /* e a tela desenha as caixas com "(falta)" */
  const h = D.htmlComissaoCorretor(cc, {}, "");
  assert.match(h, /\(falta\)<\/span><\/label><input[^>]*data-campo="corretor\|CRECI"/);
  assert.match(h, /\(falta\)<\/span><\/label><input[^>]*data-campo="corretor\|E-MAIL"/);
  assert.doesNotMatch(h, /\(falta\)<\/span><\/label><input[^>]*data-campo="corretor\|CPF\/CNPJ"/);
});

/* ---- revisão final (08/12/2026): o nome gravado na venda tem que voltar à MESMA linha ---- */
test("apelido de A é título de B: escolher A grava o título de A (o apelido levaria ao cadastro errado)", () => {
  const A = mescla(IMOB_A, { NOME: tit("AAA IMOB LTDA"), APELIDO: rt("XYZ") });
  const B = mescla(IMOB_B, { NOME: tit("XYZ") });
  const c = cen({}, [PESSOA(), A, B]);
  const r = escolher(c, { id: "db-corr-linha-1" });
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(c.n.patches.at(-1)["IMOBILIÁRIA"].select.name, "AAA IMOB LTDA");
  assert.equal(r.intermediador.imobiliariaId, "db-corr-linha-1");
});

test("nem apelido nem título voltam à linha escolhida: recusa com CAMPOS_INVALIDOS e não grava nada", () => {
  const D1 = mescla(IMOB_B, { NOME: tit("REPETIDA IMOB") });
  const D2 = mescla(IMOB_A, { NOME: tit("REPETIDA IMOB"), APELIDO: rt("XYZ") });
  const B = mescla(IMOB_B, { NOME: tit("XYZ") });
  const c = cen({}, [PESSOA(), D1, D2, B]);
  const r = escolher(c, { id: "db-corr-linha-2" });
  assert.equal(r.ok, false); assert.equal(r.erro, "CAMPOS_INVALIDOS");
  assert.match(r.erros[0], /casa com outro cadastro; corrija o apelido\/título/);
  assert.equal(c.n.patches.length, 0); assert.equal(c.n.escritas.length, 0);
});

test("imobiliária nova com vírgula no nome: recusa antes de criar a linha", () => {
  const c = cen({}, [PESSOA()]);
  const r = escolher(c, { nova: { NOME: "Imob, Nova Ltda", "CPF/CNPJ": "11.444.777/0001-61", "E-MAIL": "a@exemplo.com" } });
  assert.equal(r.ok, false); assert.equal(r.erro, "CAMPOS_INVALIDOS");
  assert.match(r.erros[0], /vírgula/);
  assert.equal(c.n.escritas.length, 0);
});

test("venda sem a coluna IMOBILIÁRIA: imobiliária nova não cria linha órfã na base", () => {
  const c = cenario({ colunas: colunasVenda(), venda: { CORRETOR: sel("Corretor Teste") },
    bases: { "db-corr": structuredClone([PESSOA()]) }, esquemas: { "db-corr": ESQ } });
  const r = escolher(c, { nova: { NOME: "Imob Nova Ltda", "CPF/CNPJ": "11.444.777/0001-61", "E-MAIL": "a@exemplo.com" } });
  assert.equal(r.ok, false); assert.equal(r.erro, "COLUNA_FALTANDO");
  assert.equal(c.n.escritas.length, 0);
});

test("estado: imobiliariaId = a linha a que a IMOBILIÁRIA da venda se resolve (apelido ou título)", () => {
  const c = cen({ "IMOBILIÁRIA": sel("EXEMPLO") }, [PESSOA(), IMOB_A, IMOB_B]);
  assert.equal(interm(c).imobiliariaId, "db-corr-linha-1");
  assert.equal(interm(cen({}, [PESSOA(), IMOB_A])).imobiliariaId, "");
});
