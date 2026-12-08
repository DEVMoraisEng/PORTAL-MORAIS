/* 08/12/2026 (Gustavo): "SEMPRE que selecionar o corretor ou imobiliária ou corretor/imobiliária, traz os campos de dados
 * que irão para contrato (cpf e/ou cnpj; email) para ela confirmar e/ou preencher". Só dados inventados — repositório público. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { tokenDe, PAGE, cenario, tit, sel, rt, MODELO_OBRA, CORRETOR, mescla, colunasVenda } from "./contrato-cenario.mjs";
const require = createRequire(import.meta.url);
const D = require("../../venda-dossie.js");

const MODELO_CORRETOR = [...MODELO_OBRA, "c) Corretor: {{CORRETOR_NOME}}, CRECI nº {{CORRETOR_CRECI}}, CPF nº {{CORRETOR_DOC}}"];
const drive = { modelos: { "modelo-obra": MODELO_CORRETOR, "modelo-pronto": ["MODELO PRONTO", ...MODELO_CORRETOR] } };
const EXEMPLO = { NOME: tit("EXEMPLO IMOVEIS LTDA"), CRECI: rt("CRECI-J 77"), "CPF/CNPJ": rt("11.222.333/0001-81"),
  "E-MAIL": { email: "imob@exemplo.com" }, APELIDO: rt("IVAN IMÓVEIS") };
const PESSOA = mescla(CORRETOR, { NOME: tit("FULANO DE TAL"), APELIDO: rt("Corretor Teste") });

function cenarioImob(modo, linhas = [PESSOA, EXEMPLO]) {
  const colunas = Object.assign(colunasVenda(), { "IMOBILIÁRIA": { tipo: "select", opcoes: ["IVAN IMÓVEIS"] } });
  const ESQ = { NOME: "title", CRECI: "rich_text", "CPF/CNPJ": "rich_text", APELIDO: "rich_text", "E-MAIL": "email" };
  const c = cenario({ drive, colunas, venda: { CORRETOR: sel("Corretor Teste"), "IMOBILIÁRIA": sel("IVAN IMÓVEIS") },
    bases: { "db-corr": structuredClone(linhas) }, esquemas: { "db-corr": ESQ } });   /* cópia: o Notion falso grava nos objetos */
  if (modo) c.r = c.g.chamar({ action: "escolherCorretorContrato", token: tokenDe(), pageId: PAGE, modo });
  return c;
}
const estado = (c) => c.acao("contratoEstado").comissaoCorretor;

test("servidor: o estado do corretor traz os dados de quem vai no contrato, mesmo completos", () => {
  const e = estado(cenarioImob(null));
  assert.equal(e.modo, "CORRETOR");
  assert.deepEqual(e.faltaDados, []);
  assert.equal(e.dados["CPF/CNPJ"], "000.000.003-53");
  assert.ok(e.dados.CRECI && e.dados["E-MAIL"], JSON.stringify(e.dados));
  assert.equal(e.pessoa, undefined);
});

test("servidor: escolher a imobiliária devolve na hora os dados dela (CNPJ, CRECI, e-mail)", () => {
  const c = cenarioImob("IMOBILIARIA");
  assert.equal(c.r.ok, true, JSON.stringify(c.r));
  assert.equal(c.r.comissaoCorretor.modo, "IMOBILIARIA");
  assert.deepEqual(c.r.comissaoCorretor.dados, { "CRECI": "CRECI-J 77", "CPF/CNPJ": "11.222.333/0001-81", "E-MAIL": "imob@exemplo.com" });
});

test("servidor: a imobiliária e o corretor — dados da imobiliária + CRECI/CPF do corretor que vai junto", () => {
  const e = cenarioImob("AMBOS").r.comissaoCorretor;
  assert.equal(e.modo, "AMBOS");
  assert.equal(e.dados["CPF/CNPJ"], "11.222.333/0001-81");
  assert.deepEqual([e.pessoa.nome, e.pessoa.temCadastro, e.pessoa.cpfCnpj], ["FULANO DE TAL", true, "000.000.003-53"]);
});

test("servidor: imobiliária sem cadastro — dados vazios e as três faltas, nada trava", () => {
  const c = cenarioImob("IMOBILIARIA", [PESSOA]);
  const e = c.r.comissaoCorretor;
  assert.deepEqual(e.dados, { "CRECI": "", "CPF/CNPJ": "", "E-MAIL": "" });
  assert.deepEqual(e.faltaDados, ["CRECI", "CPF/CNPJ", "E-MAIL"]);
});

test("tela: as três caixas aparecem sempre, preenchidas, com rótulo de CNPJ para a imobiliária", () => {
  const cc = D.comissaoDoEstado({ corretor: "EXEMPLO IMOVEIS LTDA", modo: "IMOBILIARIA", faltaDados: ["E-MAIL"], campos: [],
    dados: { CRECI: "CRECI-J 77", "CPF/CNPJ": "11.222.333/0001-81", "E-MAIL": "" } });
  const h = D.htmlComissaoCorretor(cc, { rascunho: {} }, "");
  assert.match(h, /CNPJ da imobiliária<\/label><input type="text"[^>]*data-campo="corretor\|CPF\/CNPJ" data-orig="11\.222\.333\/0001-81"[^>]*value="11\.222\.333\/0001-81"/);
  assert.match(h, /CRECI da imobiliária/);
  assert.match(h, /E-mail da imobiliária \(recebe a assinatura\) <span class="dz-falta">\(falta\)<\/span>/);
  assert.match(h, /type="email"[^>]*data-campo="corretor\|E-MAIL"/);
  assert.match(h, /Dados que vão no contrato/);
});

test("tela: corretor pede CPF; o rascunho digitado vale sobre o cadastro", () => {
  const cc = D.comissaoDoEstado({ corretor: "FULANO", modo: "CORRETOR", faltaDados: [], campos: [],
    dados: { CRECI: "123", "CPF/CNPJ": "000.000.003-53", "E-MAIL": "f@exemplo.com" } });
  const h = D.htmlComissaoCorretor(cc, { rascunho: { "corretor|E-MAIL": "novo@exemplo.com" } }, "");
  assert.match(h, /CPF do corretor \(ou CNPJ, se for empresa\)/);
  assert.match(h, /data-campo="corretor\|E-MAIL" data-orig="f@exemplo\.com"[^>]*value="novo@exemplo\.com"/);
  assert.doesNotMatch(h, /dz-falta/);
});

test("tela: a imobiliária e o corretor abre também CRECI e CPF do corretor que vai junto, editáveis", () => {
  const ok = D.htmlComissaoCorretor(D.comissaoDoEstado({ corretor: "EXEMPLO IMOVEIS LTDA", modo: "AMBOS", faltaDados: [], campos: [],
    dados: { CRECI: "1", "CPF/CNPJ": "11.222.333/0001-81", "E-MAIL": "i@exemplo.com" },
    pessoa: { nome: "FULANO DE TAL", temCadastro: true, creci: "123", cpfCnpj: "000.000.003-53" } }), { rascunho: {} }, "");
  assert.match(ok, /Corretor que vai junto e assina pela imobiliária — FULANO DE TAL/);
  assert.match(ok, /CRECI do corretor<\/label><input type="text"[^>]*data-campo="corretorPessoa\|CRECI" data-orig="123"[^>]*value="123"/);
  assert.match(ok, /CPF do corretor<\/label><input[^>]*data-campo="corretorPessoa\|CPF\/CNPJ" data-orig="000\.000\.003-53"/);
  const falta = D.htmlComissaoCorretor(D.comissaoDoEstado({ corretor: "EXEMPLO IMOVEIS LTDA", modo: "AMBOS", faltaDados: [], campos: [],
    dados: { CRECI: "1", "CPF/CNPJ": "x", "E-MAIL": "i@exemplo.com" }, pessoa: { nome: "BELTRANO", temCadastro: false } }), { rascunho: {} }, "");
  assert.match(falta, /CRECI do corretor <span class="dz-falta">\(falta\)<\/span>/);
  assert.match(falta, /BELTRANO ainda não tem cadastro .* cria o cadastro dele/);
  assert.match(falta, /data-acao="c-corretor-salvar"/);
  assert.match(falta, /vem preenchido nos próximos contratos/);
});

test("só o que ela mudou é gravado: caixa preenchida e intocada não vai, mexida vai, caixa sem orig vai", () => {
  const l = D.entradasMexidas([
    { chave: "corretor|CRECI", valor: "123", orig: "123" },
    { chave: "corretor|CPF/CNPJ", valor: " 11.222.333/0001-81 ", orig: "11.222.333/0001-81" },
    { chave: "corretor|E-MAIL", valor: "novo@exemplo.com", orig: "velho@exemplo.com" },
    { chave: "vendedor|RG", valor: "9", orig: null }]);
  assert.deepEqual(l.map((x) => x.chave), ["corretor|E-MAIL", "vendedor|RG"]);
  assert.equal(D.temDigitado(D.entradasMexidas([{ chave: "corretor|CRECI", valor: "1", orig: "1" }]), null, null), false);
});

test("servidor anterior (sem dados): a tela continua como antes, só as caixas do que falta", () => {
  const h = D.htmlComissaoCorretor(D.comissaoDoEstado({ corretor: "FULANO", faltaDados: ["CRECI"], campos: [] }), { rascunho: {} }, "");
  assert.match(h, /data-campo="corretor\|CRECI"/);
  assert.doesNotMatch(h, /corretor\|CPF|Dados que vão no contrato/);
});

test("com os dados no bloco do corretor, o Faltam dados não repete as caixas dele", () => {
  const e = D.estadoContrato({ ok: true, etapa: "PRE", pre: { nome: "p", pendentes: [] },
    comissaoCorretor: { corretor: "FULANO", modo: "CORRETOR", faltaDados: [], campos: [], dados: { CRECI: "", "CPF/CNPJ": "1", "E-MAIL": "a@b.co" } } });
  const campos = { grupos: [{ grupo: "corretor", titulo: "Corretor", campos: [{ coluna: "CRECI", rotulo: "CRECI", tipo: "texto" }] }], conta: false, outras: [] };
  const t = D.htmlContrato(e, { campos, rascunho: {} });
  assert.equal(t.match(/data-campo="corretor\|CRECI"/g).length, 1);
});

test("servidor: com a imobiliária escolhida, o e-mail mudado na caixa vai para o cadastro da imobiliária", () => {
  const c = cenarioImob("IMOBILIARIA");
  const s = c.g.chamar({ action: "salvarCamposContrato", token: tokenDe(), pageId: PAGE, campos: { corretor: { "E-MAIL": "nova@exemplo.com" } } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(s.comissaoCorretor.dados["E-MAIL"], "nova@exemplo.com");
  assert.notEqual(estado(c).dados["E-MAIL"], undefined);
  const outra = c.g.chamar({ action: "escolherCorretorContrato", token: tokenDe(), pageId: PAGE, modo: "CORRETOR" }).comissaoCorretor;
  assert.notEqual(outra.dados["E-MAIL"], "nova@exemplo.com");
});

test("servidor: Salvar dados do corretor (soCadastro) grava no cadastro e NÃO gera pré-contrato", () => {
  const c = cenarioImob("IMOBILIARIA");
  const antes = c.d.estado.copias.length;
  const s = c.g.chamar({ action: "salvarCamposContrato", token: tokenDe(), pageId: PAGE, soCadastro: true, campos: { corretor: { CRECI: "CRECI-J 88" } } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.deepEqual(s.salvos, ["corretor"]);
  assert.equal(c.d.estado.copias.length, antes, "não gerou documento");
  assert.equal(s.comissaoCorretor.dados.CRECI, "CRECI-J 88");
  assert.equal(estado(c).dados.CRECI, "CRECI-J 88", "fica no cadastro para os próximos contratos");
  const r = c.g.chamar({ action: "salvarCamposContrato", token: tokenDe(), pageId: PAGE, soCadastro: true, campos: { vendedor: { RG: "1" } } });
  assert.equal(r.erro, "CAMPOS_INVALIDOS");
});

test("servidor: o CPF do corretor que vai junto grava na linha DELE, não na da imobiliária", () => {
  const c = cenarioImob("AMBOS", [mescla(PESSOA, { CRECI: rt("") }), EXEMPLO]);
  const s = c.g.chamar({ action: "salvarCamposContrato", token: tokenDe(), pageId: PAGE, soCadastro: true, campos: { corretorPessoa: { CRECI: "CRECI 999-F" } } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(s.comissaoCorretor.pessoa.creci, "CRECI 999-F");
  assert.equal(s.comissaoCorretor.dados.CRECI, "CRECI-J 77");
});

test("servidor: corretor que vai junto sem cadastro ganha a linha dele com o nome da venda", () => {
  const c = cenarioImob("AMBOS", [EXEMPLO]);
  const s = c.g.chamar({ action: "salvarCamposContrato", token: tokenDe(), pageId: PAGE, soCadastro: true, campos: { corretorPessoa: { "CPF/CNPJ": "52998224725" } } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.equal(s.comissaoCorretor.pessoa.temCadastro, true);
  assert.equal(s.comissaoCorretor.pessoa.cpfCnpj, "529.982.247-25");
});

test("servidor: corretorPessoa fora do modo \"os dois\" não grava e avisa", () => {
  const c = cenarioImob("IMOBILIARIA");
  const s = c.g.chamar({ action: "salvarCamposContrato", token: tokenDe(), pageId: PAGE, soCadastro: true, campos: { corretorPessoa: { CRECI: "1" } } });
  assert.equal(s.ok, true, JSON.stringify(s));
  assert.match(s.naoSalvos[0], /só com "A imobiliária e o corretor"/);
});
