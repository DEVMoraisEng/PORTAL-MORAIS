/* 03/12/2026 (Gustavo): "esse processo não pode atrapalhar a geração do contrato; deixa ela digitar e gerar o pré-contrato" e
 * "os dados dos corretores (PJ ou PF): deixa subir doc e preenche automático". Só dados inventados — repositório público. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { MODELO_OBRA, CV, tokenDe, PAGE, sel, cenario } from "./contrato-cenario.mjs";
const require = createRequire(import.meta.url);
const D = require("../../venda-dossie.js");
const ESQ = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "CRECI - DOCUMENTO": "files", "E-MAIL": "email" };
const chamar = (c, x) => c.g.chamar(Object.assign({ token: tokenDe(), pageId: PAGE }, x));
const texto = (c) => c.d.estado.salvos[c.d.estado.copias.at(-1).id].pars.join("\n");
const MODELO_CORRETOR = [...MODELO_OBRA, "c) Corretor: {{CORRETOR_NOME}}, CRECI nº {{CORRETOR_CRECI}}, CPF nº {{CORRETOR_DOC}}"];
const drive = { modelos: { "modelo-obra": MODELO_CORRETOR, "modelo-pronto": ["MODELO PRONTO", ...MODELO_CORRETOR] } };
const novo = (extra = {}) => cenario(Object.assign({ drive, venda: { CORRETOR: sel("Fulano Novo") }, esquemas: { "db-corr": ESQ } }, extra));
const CERTO = { CRECI: "12.345", "CPF/CNPJ": "111.444.777-35", "E-MAIL": "fulano@exemplo.test" };

test("corretor sem nada: o pré sai com o nome da venda e ____; o estado lista o que falta e não diz que está velho", () => {
  const c = novo(), r = c.acao("gerarPreContrato");
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.pendentes, ["Corretor: cadastro em CORRETORES – CONTRATO"]);
  assert.match(texto(c), /Corretor: Fulano Novo, CRECI nº ____/);
  const e = c.acao("contratoEstado");
  assert.equal(e.pre.desatualizado, false);
  assert.deepEqual(e.pre.pendentes, r.pendentes);
  assert.deepEqual(e.comissaoCorretor.faltaDados, ["CRECI", "CPF/CNPJ", "E-MAIL"]);
});

test("o FINAL não sai com pendência; preenchido e gerado de novo, sai", () => {
  const c = novo();
  c.acao("gerarPreContrato");
  assert.equal(c.acao("aprovarPreContrato").erro, "FALTAM_DADOS");
  const s = chamar(c, { action: "salvarCamposContrato", campos: { corretor: CERTO } });
  assert.equal(s.ok, true, JSON.stringify(s)); assert.equal(s.pendentes, undefined);
  assert.deepEqual(s.comissaoCorretor.faltaDados, []);
  assert.doesNotMatch(texto(c), /____/);
  const f = c.acao("aprovarPreContrato");
  assert.equal(f.ok, true, JSON.stringify(f));
});

test("CPF do corretor digitado errado não segura: grava o resto, avisa e gera", () => {
  const c = novo();
  const s = chamar(c, { action: "salvarCamposContrato", campos: { corretor: Object.assign({}, CERTO, { "CPF/CNPJ": "111.111.111-99" }) } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(s.naoSalvos.length, 1); assert.match(s.naoSalvos[0], /^Corretor — .*CPF inválido/);
  assert.deepEqual(s.pendentes, ["Corretor: CPF/CNPJ"]);
  assert.deepEqual(s.comissaoCorretor.faltaDados, ["CPF/CNPJ"]);
});

test("conta digitada pela metade: gera com o que foi digitado, ____ no resto; o final cobra", () => {
  const c = cenario({});
  const s = chamar(c, { action: "salvarCamposContrato", campos: {}, conta: { banco: "756", agencia: "", conta: "", pix: "" } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.match(texto(c), /Banco: 756 – Agência: ____ –.*Conta ____/);
  assert.deepEqual(s.pendentes, ["Vendedor: agência", "Vendedor: conta"]);
  assert.equal(c.acao("aprovarPreContrato").erro, "FALTAM_DADOS");
});

test("falta de outra coisa (comprador, imóvel, vendedor) continua segurando, e o condomínio não muda", () => {
  assert.deepEqual(CV.separarFaltasDoPre(["Corretor: CRECI", "Vendedor: banco", "Vendedor: nome", "Comprador 1: CPF"], {}),
    { travam: ["Vendedor: nome", "Comprador 1: CPF"], pendentes: ["Corretor: CRECI", "Vendedor: banco"] });
  assert.deepEqual(CV.separarFaltasDoPre(["Corretor: CRECI"], { condominio: {} }).travam, ["Corretor: CRECI"]);
});

/* ---- documento do corretor ---- */
function comIA(leitura, extra = {}) {
  const rotaExtra = (url) => url.startsWith("https://api.openai.com/") ? { json: { status: "completed", usage: { input_tokens: 1, output_tokens: 1 },
    output: [{ type: "message", content: [{ type: "output_text", text: JSON.stringify(leitura) }] }] } } : null;
  const c = novo(Object.assign({ props: { OPENAI_API_KEY: "sk-teste" }, rotaExtra }, extra));
  c.subir = (x) => chamar(c, Object.assign({ action: "lerCreciCorretor", arquivo: Buffer.from("x").toString("base64"), mime: "application/pdf", nomeArquivo: "d.pdf" }, x));
  return c;
}
const CNPJ = { tipo_documento: "CNPJ", tipo: "PJ", nome: "Exemplar Negocios Imobiliarios Ltda", nome_fantasia: "EXEMPLAR IMOVEIS", creci: "", cpf_cnpj: "11222333000181", email: "Contador@exemplo.test", validade: "", uf: "" };

test("PJ: cartão CNPJ cria o cadastro com a razão social; o e-mail é só sugerido, nunca gravado sozinho", () => {
  const c = comIA(CNPJ, { venda: { CORRETOR: sel("EXEMPLAR") } }), r = c.subir();
  assert.equal(r.ok, true, JSON.stringify(r));
  const p = c.n.escritas.find((e) => e.metodo === "POST").props;
  assert.equal(p.NOME.title[0].text.content, "EXEMPLAR NEGOCIOS IMOBILIARIOS LTDA");
  assert.equal(p["CPF/CNPJ"].rich_text[0].text.content, "11.222.333/0001-81");
  assert.equal(p["E-MAIL"], undefined);
  assert.equal(r.emailSugerido, "contador@exemplo.test");
  assert.deepEqual(r.comissaoCorretor.faltaDados, ["CRECI", "E-MAIL"]);
  assert.ok(D.resumoCreci(r).some((l) => /Confira o e-mail/.test(l.texto)));
});

test("PF: a CNH preenche o CPF", () => {
  const c = comIA({ tipo_documento: "IDENTIDADE", tipo: "PF", nome: "Fulano Novo de Tal", nome_fantasia: "", creci: "", cpf_cnpj: "52998224725", email: "", validade: "", uf: "" });
  const r = c.subir();
  assert.equal(r.ok, true, JSON.stringify(r));
  assert.deepEqual(r.comissaoCorretor.faltaDados, ["CRECI", "E-MAIL"]);
});

test("documento de outro nome: nada é gravado até confirmar", () => {
  const c = comIA(CNPJ), r = c.subir();
  assert.deepEqual([r.ok, r.erro, r.corretor], [false, "DOC_DE_OUTRO_NOME", "Fulano Novo"]);
  assert.equal(c.n.escritas.length, 0);
  assert.equal(c.subir({ confirmarNome: true }).ok, true);
});

test("nomeDoDocumento: palavra comum do ramo e sobrenome muito comum não bastam", () => {
  assert.equal(CV.nomeDoDocumento("IVAN", "Ivan Exemplo da Silva"), true);
  assert.equal(CV.nomeDoDocumento("ABC IMÓVEIS", "XYZ IMOVEIS LTDA"), false);
  assert.equal(CV.nomeDoDocumento("JOÃO SILVA", "MARIA SILVA"), false);
  assert.equal(CV.nomeDoDocumento("JOÃO SILVA", "Joao Silva"), true);
});

test("tela: caixas do corretor já abertas, sem repetir no Faltam dados; pendência troca o Conferi pela lista", () => {
  const cc = D.comissaoDoEstado({ corretor: "FULANO", faltaDados: ["CRECI", "E-MAIL"], campos: [] });
  const h = D.htmlComissaoCorretor(cc, { rascunho: { "corretor|CRECI": "9" } }, "");
  assert.match(h, /data-campo="corretor\|CRECI" value="9"/); assert.match(h, /type="email"[^>]*data-campo="corretor\|E-MAIL"/);
  assert.doesNotMatch(h, /corretor\|CPF/);
  const e = D.estadoContrato({ ok: true, etapa: "PRE", pre: { nome: "p", pendentes: ["Corretor: CRECI"] }, comissaoCorretor: { corretor: "FULANO", faltaDados: ["CRECI"], campos: [] } });
  const campos = CV.camposAbertos(["Corretor: CRECI"], {});
  const t = D.htmlContrato(e, { campos, rascunho: {} });
  assert.equal(t.match(/data-campo="corretor\|CRECI"/g).length, 1);
  assert.match(t, /Para o contrato <b>final<\/b> ainda falta/); assert.doesNotMatch(t, /c-aprovar/);
});
