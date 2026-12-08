/* 08/12/2026 (Gustavo): "acrescente a possibilidade de corrigir o nome da imobiliária" e "anexar e ler o creci pj e creci pf".
 * Só dados inventados — repositório público. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tokenDe, PAGE, cenario, tit, sel, rt, MODELO_OBRA, CORRETOR, mescla, colunasVenda } from "./contrato-cenario.mjs";
const require = createRequire(import.meta.url);
const D = require("../../venda-dossie.js");

const MODELO_CORRETOR = [...MODELO_OBRA, "c) Corretor: {{CORRETOR_NOME}}, CRECI nº {{CORRETOR_CRECI}}, CPF nº {{CORRETOR_DOC}}"];
const drive = { modelos: { "modelo-obra": MODELO_CORRETOR, "modelo-pronto": ["MODELO PRONTO", ...MODELO_CORRETOR] } };
const ESQ = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email", "CRECI - DOCUMENTO": "files" };
const EXEMPLO = { NOME: tit("EXEMPLO IMOVEIS LTDA"), CRECI: rt("CRECI-J 77"), "CPF/CNPJ": rt("11.222.333/0001-81"),
  "E-MAIL": { email: "imob@exemplo.com" }, APELIDO: rt("IVAN IMÓVEIS") };
const PESSOA = mescla(CORRETOR, { NOME: tit("FULANO DE TAL"), APELIDO: rt("Corretor Teste"), CRECI: rt("") });
const chamar = (c, x) => c.g.chamar(Object.assign({ token: tokenDe(), pageId: PAGE }, x));
const texto = (c) => c.d.estado.salvos[c.d.estado.copias.at(-1).id].pars.join("\n");
const linhaCorretor = (c) => texto(c).split("\n").find((l) => /^c\) Corretor:/.test(l));

function cenarioImob(modo, linhas = [PESSOA, EXEMPLO], extra = {}) {
  const colunas = Object.assign(colunasVenda(), { "IMOBILIÁRIA": { tipo: "select", opcoes: ["IVAN IMÓVEIS"] } });
  const c = cenario(Object.assign({ drive, colunas, venda: { CORRETOR: sel("Corretor Teste"), "IMOBILIÁRIA": sel("IVAN IMÓVEIS") },
    bases: { "db-corr": structuredClone(linhas) }, esquemas: { "db-corr": ESQ } }, extra));
  if (modo) assert.equal(chamar(c, { action: "escolherCorretorContrato", modo }).ok, true);
  return c;
}
const estado = (c) => c.acao("contratoEstado").comissaoCorretor;
const salvar = (c, campos) => chamar(c, { action: "salvarCamposContrato", soCadastro: true, campos });

test("nome: imobiliária sem cadastro — o nome corrigido vira o título e o nome da venda vira apelido", () => {
  const c = cenarioImob("IMOBILIARIA", [PESSOA]);
  const s = salvar(c, { corretor: { NOME: "Adao Imobiliaria Ltda", CRECI: "CRECI-J 5" } });
  assert.equal(s.ok, true, JSON.stringify(s));
  const p = c.n.escritas.find((e) => e.metodo === "POST").props;
  assert.equal(p.NOME.title[0].text.content, "ADAO IMOBILIARIA LTDA");
  assert.equal(p.APELIDO.rich_text[0].text.content, "IVAN IMÓVEIS");
  assert.equal(s.comissaoCorretor.corretor, "ADAO IMOBILIARIA LTDA");
  assert.equal(estado(c).dados.CRECI, "CRECI-J 5", "a venda acha a linha nova pelo apelido");
  assert.equal(c.acao("gerarPreContrato").ok, true);
  assert.match(linhaCorretor(c), /^c\) Corretor: ADAO IMOBILIARIA LTDA, CRECI nº CRECI-J 5/);
});

test("nome: cadastro existente — troca o título e guarda o antigo no apelido (sem repetir)", () => {
  const c = cenarioImob("IMOBILIARIA");
  const s = salvar(c, { corretor: { NOME: "EXEMPLO NOVO NEGOCIOS LTDA" } });
  assert.equal(s.ok, true, JSON.stringify(s));
  const p = c.n.escritas.find((e) => e.metodo === "PATCH").props;
  assert.equal(p.NOME.title[0].text.content, "EXEMPLO NOVO NEGOCIOS LTDA");
  assert.equal(p.APELIDO.rich_text[0].text.content, "IVAN IMÓVEIS; EXEMPLO IMOVEIS LTDA");
  assert.equal(estado(c).corretor, "EXEMPLO NOVO NEGOCIOS LTDA");
  assert.equal(estado(c).dados.CRECI, "CRECI-J 77", "continua a mesma linha");
});

test("nome: igual ao atual não regrava título nem apelido", () => {
  const c = cenarioImob("IMOBILIARIA");
  const s = salvar(c, { corretor: { NOME: "exemplo imoveis ltda", CRECI: "CRECI-J 78" } });
  assert.equal(s.ok, true, JSON.stringify(s));
  const p = c.n.escritas.find((e) => e.metodo === "PATCH").props;
  assert.equal(p.NOME, undefined); assert.equal(p.APELIDO, undefined);
});

test("nome do corretor (sem imobiliária) também corrige, e a venda continua achando", () => {
  const c = cenarioImob(null);
  const s = salvar(c, { corretor: { NOME: "FULANO DE TAL JUNIOR" } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(estado(c).corretor, "FULANO DE TAL JUNIOR");
});

/* ---- documento PJ / PF ---- */
function comIA(modo, leitura, linhas) {
  const rotaExtra = (url) => url.startsWith("https://api.openai.com/") ? { json: { status: "completed", usage: { input_tokens: 1, output_tokens: 1 },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(leitura) }] }] } } : null;
  return cenarioImob(modo, linhas, { props: { OPENAI_API_KEY: "sk-teste" }, rotaExtra });
}
const subir = (c, alvo) => chamar(c, { action: "lerCreciCorretor", arquivo: Buffer.from("x").toString("base64"), mime: "application/pdf", nomeArquivo: "d.pdf", alvo });
const CRECI_PF = { tipo_documento: "CRECI", tipo: "PF", nome: "Fulano de Tal", nome_fantasia: "", creci: "12.345-F", cpf_cnpj: "", email: "", validade: "", uf: "GO" };

test("CRECI PF com alvo PESSOA grava na linha do corretor que vai junto, não na da imobiliária", () => {
  const c = comIA("AMBOS", CRECI_PF), r = subir(c, "PESSOA");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.comissaoCorretor.pessoa.creci, "12.345-F");
  assert.equal(r.comissaoCorretor.dados.CRECI, "CRECI-J 77");
});

test("alvo PESSOA sem \"a imobiliária e o corretor\" é recusado", () => {
  const r = subir(comIA("IMOBILIARIA", CRECI_PF), "PESSOA");
  assert.equal(r.erro, "CAMPOS_INVALIDOS");
});

test("CRECI PJ da imobiliária sem cadastro cria a linha com a razão social lida (corrige o nome) e o apelido da venda", () => {
  const PJ = { tipo_documento: "CRECI", tipo: "PJ", nome: "Ivan Imoveis Exemplo Ltda", nome_fantasia: "IVAN IMÓVEIS", creci: "J-999", cpf_cnpj: "11222333000181", email: "", validade: "", uf: "GO" };
  const c = comIA("IMOBILIARIA", PJ, [PESSOA]), r = subir(c, "PARTE");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.equal(r.comissaoCorretor.corretor, "IVAN IMOVEIS EXEMPLO LTDA");
  assert.equal(r.comissaoCorretor.dados.CRECI, "J-999");
});

/* ---- tela ---- */
const cc = (modo, extra = {}) => D.comissaoDoEstado(Object.assign({ corretor: "EXEMPLO IMOVEIS LTDA", modo, faltaDados: [], campos: [],
  dados: { CRECI: "1", "CPF/CNPJ": "11.222.333/0001-81", "E-MAIL": "i@exemplo.com" } }, extra));
test("tela: o nome abre para corrigir, com rótulo pela escolha", () => {
  const h = D.htmlComissaoCorretor(cc("IMOBILIARIA"), { rascunho: {} }, "");
  assert.match(h, /Nome \(razão social\) da imobiliária<\/label><input type="text"[^>]*data-campo="corretor\|NOME" data-orig="EXEMPLO IMOVEIS LTDA"/);
  assert.match(D.htmlComissaoCorretor(cc("CORRETOR"), { rascunho: {} }, ""), /Nome do corretor<\/label>/);
});
test("tela: botões PJ/PF pela escolha", () => {
  const alvos = (h) => [...h.matchAll(/data-creci-alvo="([A-Z]*)"[^>]*>([^<]*)</g)].map((m) => m[1] + ":" + m[2]);
  assert.deepEqual(alvos(D.htmlComissaoCorretor(cc("IMOBILIARIA"), { rascunho: {} }, "")), ["PARTE:Subir CRECI da imobiliária (PJ)"]);
  assert.deepEqual(alvos(D.htmlComissaoCorretor(cc("CORRETOR"), { rascunho: {} }, "")), ["PARTE:Subir CRECI do corretor (PF)"]);
  assert.deepEqual(alvos(D.htmlComissaoCorretor(cc("AMBOS", { pessoa: { nome: "FULANO", temCadastro: true } }), { rascunho: {} }, "")),
    ["PARTE:Subir CRECI da imobiliária (PJ)", "PESSOA:Subir CRECI do corretor (PF)"]);
});
