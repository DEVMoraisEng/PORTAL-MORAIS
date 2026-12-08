/* 07/12/2026 (Gustavo): na coluna ETAPA da Planilha Casas Condomínio, contrato assinado deixa de ser "Concluída" e vira
 * CONTRATOS ASSINADOS + o indicador da venda no Mais Controle + o da comissão do corretor; tudo em CAIXA ALTA, também na
 * coluna "Comissão gerada?". A regra do mapa (condEtapas(l).atual < 0) não muda. Só dados inventados — repositório público. */
import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const vendas = fs.readFileSync(path.join(RAIZ, "vendas.html"), "utf8");

function trecho(src, ini) {
  const i = src.indexOf(ini); assert.ok(i >= 0, "não achei " + ini);
  let p = src.indexOf("{", i), n = 0, j = p;
  for (; j < src.length; j++) { if (src[j] === "{") n++; else if (src[j] === "}" && --n === 0) break; }
  return src.slice(i, j + 1);
}
const ctx = {};
vm.createContext(ctx);
vm.runInContext([
  vendas.match(/const cdNormK=.*;/)[0],
  "function esc(s){ return String(s==null?'':s); }",
  ...["function cdVal(l,nome)", "function cdTemArq(v)", "function cdSit(l,col)", "function condUsaPreReserva(l)",
      "function condEtapas(l)", "function condEtapaTag(l)", "function condIndicadoresPosVenda(l,e)",
      "function condComissaoIndicador(l)", "function condEtapaTexto(x)", "function cdComissaoGerada(l)",
      "function cdComissaoPaga(t)"].map(f => trecho(vendas, f))
].join("\n"), ctx);

const linha = v => ({ id: "x", v: Object.assign({ "CONDOMÍNIO": "RESERVA DOS IPÊS", "UNIDADE": "15", "COMISSÃO": 1000 }, v) });
const textos = html => [...html.matchAll(/<span class="cd-etapa[^"]*"[^>]*>([^<]*)<\/span>/g)].map(m => m[1]);
const ASS = { "ASSINATURA - SITUAÇÃO": "ASSINADO" };

test("antes das assinaturas o selo segue o mesmo, agora em CAIXA ALTA", () => {
  assert.deepEqual(textos(ctx.condEtapaTag(linha({ "CONTRATO GERADO": [{ name: "c.pdf" }] }))), ["⚠ PENDENTE ENVIO P/ ASSINATURA"]);
  assert.deepEqual(textos(ctx.condEtapaTag(linha({ "ASSINATURA - SITUAÇÃO": "ENVIADO", "ASSINATURA - PROGRESSO": "2 de 5" }))),
                   ["⚠ PENDENTE ASSINATURA · 2 DE 5"]);
});

test("assinado sem MC e sem comissão: CONTRATOS ASSINADOS + VENDA PENDENTE MC + COMISSÃO PENDENTE", () => {
  assert.deepEqual(textos(ctx.condEtapaTag(linha(ASS))), ["CONTRATOS ASSINADOS", "⚠ VENDA PENDENTE MC", "⚠ COMISSÃO PENDENTE"]);
});

test("os indicadores vão seguindo: lançando, no MC, comissão a pagar e paga", () => {
  assert.deepEqual(textos(ctx.condEtapaTag(linha(Object.assign({ "MC - SITUAÇÃO": "PROCESSANDO (lançamento)" }, ASS))))[1], "LANÇANDO NO MC…");
  const noMc = Object.assign({ "MC - VENDA ID": "123" }, ASS);
  assert.deepEqual(textos(ctx.condEtapaTag(linha(Object.assign({ "MC - COMISSÃO": "LANÇADA | título 9 | R$ 1.000,00 | x" }, noMc)))),
                   ["CONTRATOS ASSINADOS", "VENDA NO MC", "⚠ COMISSÃO A PAGAR"]);
  assert.deepEqual(textos(ctx.condEtapaTag(linha(Object.assign({ "MC - COMISSÃO SITUAÇÃO": "sim, 2 parcelas - 1 paga em 26/11/2026" }, noMc))))[2],
                   "⚠ COMISSÃO A PAGAR");
  assert.deepEqual(textos(ctx.condEtapaTag(linha(Object.assign({ "MC - COMISSÃO SITUAÇÃO": "sim, 2 parcelas - todas pagas" }, noMc))))[2],
                   "COMISSÃO PAGA");
  assert.deepEqual(textos(ctx.condEtapaTag(linha(Object.assign({ "MC - COMISSÃO SITUAÇÃO": "sim, parcela única - paga em 01/12/2026" }, noMc))))[2],
                   "COMISSÃO PAGA");
});

test("venda sem comissão não mostra indicador de comissão", () => {
  assert.deepEqual(textos(ctx.condEtapaTag(linha(Object.assign({ "COMISSÃO": null }, ASS)))), ["CONTRATOS ASSINADOS", "⚠ VENDA PENDENTE MC"]);
});

test("Comissão gerada? em CAIXA ALTA", () => {
  assert.equal(ctx.cdComissaoGerada(linha({})), "NÃO");
  assert.equal(ctx.cdComissaoGerada(linha({ "MC - COMISSÃO": "LANÇADA | título 9 | R$ 1,00 | x" })), "SIM (PAGAMENTO AINDA NÃO LIDO)");
  assert.equal(ctx.cdComissaoGerada(linha({ "MC - COMISSÃO SITUAÇÃO": "sim, parcela única - em aberto" })), "SIM, PARCELA ÚNICA - EM ABERTO");
});

test("a regra do mapa não mudou: Concluída só com assinado + venda no MC", () => {
  assert.equal(ctx.condEtapas(linha(ASS)).atual >= 0, true);
  assert.equal(ctx.condEtapas(linha(Object.assign({ "MC - VENDA ID": "1" }, ASS))).atual, -1);
});
