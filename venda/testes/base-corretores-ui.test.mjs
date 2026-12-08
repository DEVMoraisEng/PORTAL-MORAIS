/* 08/12/2026 (Gustavo): base de corretores — bloco "Imobiliária" na aba Contrato da casa de rua. Só dados inventados. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import fs from "node:fs";
const D = createRequire(import.meta.url)("../../venda-dossie.js");
const base = { modo: "CORRETOR", corretor: "Corretor Teste", imobiliaria: "", nome: "Corretor Teste", pessoa: "", mercado: false,
  situacao: "", imobiliariaAtual: null, sugerida: null, duplicado: false,
  imobiliarias: [{ id: "i1", nome: "EXEMPLO IMOVEIS LTDA" }, { id: "i2", nome: "OUTRA IMOB LTDA" }] };
const h = (x, u = {}) => D.htmlIntermediador(Object.assign({}, base, x), u, "");

test("sem imobiliária na venda o bloco aparece com a lista, Mercado e nova", () => {
  const s = h({});
  assert.match(s, /data-imob/); assert.match(s, /EXEMPLO IMOVEIS LTDA/); assert.match(s, /value="MERCADO"/); assert.match(s, /value="__NOVA__"/);
  assert.doesNotMatch(s, /data-interm/, "sem imobiliária não há escolha de quem vai no contrato");
});
test("sugerida vem marcada com botão Confirmar", () => {
  const s = h({ sugerida: { id: "i2", nome: "OUTRA IMOB LTDA" } });
  assert.match(s, /<option value="i2" selected/); assert.match(s, /data-acao="c-imob-confirmar"/); assert.match(s, /sugerida/i);
});
test("Mercado esconde as opções de imobiliária no contrato", () => {
  const s = h({ imobiliaria: "MERCADO", mercado: true });
  assert.match(s, /<option value="MERCADO" selected/); assert.doesNotMatch(s, /data-interm/); assert.match(s, /só o corretor/i);
});
test("venda com imobiliária mostra quem vai no contrato com os 3 modos", () => {
  const s = h({ imobiliaria: "EXEMPLO", modo: "IMOBILIARIA" });
  assert.match(s, /data-interm/); assert.match(s, /value="AMBOS"/); assert.match(s, /Quem vai no contrato/);
});
test("nova imobiliária abre as 4 caixas com 16px e botão de 44px", () => {
  const s = h({}, { imobNova: true });
  ["NOME", "CPF/CNPJ", "CRECI", "E-MAIL"].forEach((k) => assert.ok(s.includes('data-campo="imobNova|' + k + '"'), k));
  assert.match(s, /data-acao="c-imob-nova-salvar"[^>]*min-height:44px/);
  assert.match(s, /font-size:16px[^>]*width:100%;box-sizing:border-box/);
});
test("nome com < é escapado", () => {
  assert.doesNotMatch(h({ imobiliarias: [{ id: "x", nome: "<b>X" }] }), /<b>X/);
});
test("ocupado salvando desabilita o seletor", () => {
  assert.match(h({}, { ocupadoContrato: "imobiliaria" }), /data-imob[^>]*disabled/);
});
test("a tela do contrato (casa de rua, cartões) mostra o bloco quando o estado traz intermediador com imobiliárias", () => {
  const e = { gerado: false, conta: null, intermediador: D.intermediadorDoEstado ? D.intermediadorDoEstado(base) : base };
  const t = D.htmlContrato(e, { rascunho: {}, testes: false, cartoes: true });
  assert.match(t, /data-imob/); assert.match(t, /EXEMPLO IMOVEIS LTDA/);
  assert.match(D.htmlContrato(e, { rascunho: {}, testes: false }), /data-imob/);
});
test("intermediadorDoEstado copia os campos novos e descarta lixo", () => {
  assert.equal(typeof D.intermediadorDoEstado, "function");
  const im = D.intermediadorDoEstado(Object.assign({}, base, { sugerida: { id: "i2", nome: "OUTRA" }, mercado: true, imobiliarias: [{ id: "a", nome: "A" }, null, { nome: "sem id" }] }));
  assert.equal(im.mercado, true); assert.deepEqual(im.sugerida, { id: "i2", nome: "OUTRA" }); assert.equal(im.imobiliarias.length, 1);
});
test("as caixas imobNova| não vão para o salvarCamposContrato", () => {
  const l = [{ chave: "imobNova|NOME", valor: "X", orig: null }, { chave: "corretor|CRECI", valor: "1", orig: null }];
  assert.deepEqual(D.entradasMexidas(l).map((x) => x.chave), ["corretor|CRECI"]);
});
test("ligação: change de [data-imob] e cliques dos 2 botões chamam aoEscolherImobiliaria; versões subidas", () => {
  const js = fs.readFileSync(new URL("../../venda-dossie.js", import.meta.url), "utf8");
  assert.match(js, /hasAttribute\("data-imob"\)\) aoEscolherImobiliaria\(/);
  assert.match(js, /acao === "c-imob-confirmar"/); assert.match(js, /acao === "c-imob-nova-salvar"/);
  assert.match(js, /action: "escolherImobiliariaVenda"/);
  for (const f of ["vendas.html", "simulacoes.html"]) assert.match(fs.readFileSync(new URL("../../" + f, import.meta.url), "utf8"), /venda-dossie\.js\?v=112/);
  assert.match(fs.readFileSync(new URL("../../sw.js", import.meta.url), "utf8"), /CACHE = "portal-morais-v492"/);
});
test("voltar para o escolha com as caixas abertas fecha as caixas; outras decisões", () => {
  assert.equal(D.decisaoImobiliaria("", null, true), "FECHAR_NOVA");
  assert.equal(D.decisaoImobiliaria("", null, false), "NADA");
  assert.equal(D.decisaoImobiliaria("__NOVA__", null, false), "ABRIR_NOVA");
  assert.equal(D.decisaoImobiliaria("i1", null, true), "GRAVAR");
  assert.equal(D.decisaoImobiliaria("", { NOME: "X" }, true), "GRAVAR");
});
test("a opção marcada é a do imobiliariaId (não o começo do título)", () => {
  const s = h({ imobiliaria: "EXEMPLO", imobiliariaId: "b", imobiliarias: [{ id: "a", nome: "EXEMPLO UM" }, { id: "b", nome: "EXEMPLO DOIS" }] });
  assert.equal((s.match(/ selected/g) || []).length, 2, "uma opção da imobiliária + o quem-vai-no-contrato");
  assert.ok(s.includes('<option value="b" selected')); assert.ok(!s.includes('<option value="a" selected'));
});
test("sem imobiliariaId (nome não resolve): '(como está na venda)', nenhuma da lista marcada", () => {
  const s = h({ imobiliaria: "EXEMPLO", imobiliarias: [{ id: "a", nome: "EXEMPLO UM" }] });
  assert.match(s, /EXEMPLO \(como está na venda\)/); assert.ok(!s.includes('<option value="a" selected'));
});
test("intermediadorDoEstado carrega o imobiliariaId", () => {
  assert.equal(D.intermediadorDoEstado(Object.assign({}, base, { imobiliariaId: "i2" })).imobiliariaId, "i2");
  assert.equal(D.intermediadorDoEstado(base).imobiliariaId, "");
});
/* 08/12/2026 (Gustavo): caixas do corretor no celular — 16 px (sem zoom no iPhone) e 44 px de alvo de toque */
test("caixas do corretor (modo IMOBILIARIA): 16px e 44px por regra de CSS que alcança cada corretor|", () => {
  const cc = { corretor: "Corretor Teste", modo: "IMOBILIARIA", pagaPor: "COMPRADOR", campos: [], colunasFaltando: [], duplicado: false,
    dados: { CRECI: "", "CPF/CNPJ": "11.222.333/0001-81", "E-MAIL": "" }, faltaDados: ["CRECI", "E-MAIL"] };
  const s = D.htmlComissaoCorretor(cc, {}, "");
  const campos = s.split("<input").filter((x) => x.includes('data-campo="corretor|'));
  assert.equal(campos.length, 4, "NOME, CRECI, CPF/CNPJ e E-MAIL");
  assert.ok(s.includes('<select data-com-pagapor>') && s.includes('data-acao="c-com-rua-salvar"'));
  /* a regra (só CSS, o HTML do bloco não muda) existe no CSS do dossiê e mira esses atributos */
  const js = fs.readFileSync(new URL("../../venda-dossie.js", import.meta.url), "utf8");
  const i = js.indexOf('[data-campo^="corretor"]');
  assert.ok(i > 0, "seletor dos corretor| no CSS");
  const regra = js.slice(i, js.indexOf("font-size:16px;min-height:44px", i) + 40);
  assert.ok(regra.includes('[data-com-pagapor]') && regra.includes('[data-acao="c-com-rua-salvar"]'), "paga por e Salvar");
  assert.ok(regra.includes("font-size:16px;min-height:44px"));
});
test("ligação: sucesso limpa o rascunho imobNova depois do pintar", () => {
  const js = fs.readFileSync(new URL("../../venda-dossie.js", import.meta.url), "utf8");
  const f = js.slice(js.indexOf("async function aoEscolherImobiliaria"), js.indexOf("async function aoEscolherConta"));
  assert.ok(f.indexOf("if (r.ok) Object.keys(uiC.rascunho)") > f.lastIndexOf("      pintar();"), "a limpeza vem depois do último pintar");
});
