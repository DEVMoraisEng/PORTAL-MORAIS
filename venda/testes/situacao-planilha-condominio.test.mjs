/* 08/12/2026 (Gustavo): na Planilha Casas Condomínio a ETAPA virou três colunas curtas logo depois da UNIDADE —
 * CONTRATO, MC e COMISSÃO (uma bolinha por parcela) — e, depois, PROPONENTE · CPF · MC · COMISSÃO · CORRETOR · IMOBILIÁRIA. Tudo em CAIXA ALTA.
 * A regra do mapa (condEtapas(l).atual < 0) não muda. Só dados inventados — repositório público. */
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
  vendas.match(/const cdNorm=.*;/)[0],
  vendas.match(/const COND_FRENTE=.*;/)[0],
  "function esc(s){ return String(s==null?'':s); }",
  ...["function cdVal(l,nome)", "function cdTemArq(v)", "function cdSit(l,col)", "function condUsaPreReserva(l)",
      "function condEtapas(l)", "function condEtapaTexto(x)", "function cdComissaoGerada(l)",
      "function condSituacaoTds(l)", "function condContratoSelo(e,ass)", "function condMcMarca(e,ass)",
      "function condComissaoParcelas(t)", "function condComissaoCelula(l,ass)", "function condOrdemFrente(cols)", "function condPosMcComissao(cols)", "function condSituacaoPartes(l)"].map(f => trecho(vendas, f))
].join("\n"), ctx);

const linha = v => ({ id: "x", v: Object.assign({ "CONDOMÍNIO": "RESERVA DOS IPÊS", "UNIDADE": "15", "COMISSÃO": 1000 }, v) });
const tds = l => [...ctx.condSituacaoTds(l).matchAll(/<td[^>]*>([\s\S]*?)<\/td>/g)].map(m => m[1]);
const txt = h => h.replace(/<[^>]+>/g, "").replace(/\s+/g, " ").trim();
const bolinhas = h => [...h.matchAll(/<i class="(p?)"><\/i>/g)].map(m => m[1] ? "●" : "○").join("");
const ASS = { "ASSINATURA - SITUAÇÃO": "ASSINADO" };
const MC = Object.assign({ "MC - VENDA ID": "123" }, ASS);

test("antes de assinar: CONTRATO diz o que falta; MC e COMISSÃO ficam em —", () => {
  const [c, mc, com] = tds(linha({ "CONTRATO GERADO": [{ name: "c.pdf" }] }));
  assert.equal(txt(c), "⚠ PENDENTE ENVIO P/ ASSINATURA");
  assert.equal(txt(mc), "—");
  assert.equal(txt(com), "—");
});

test("assinando: FALTAM n DE t com um tracinho por assinatura", () => {
  const [c] = tds(linha({ "ASSINATURA - SITUAÇÃO": "ENVIADO", "ASSINATURA - PROGRESSO": "3 de 6" }));
  assert.equal(txt(c), "⚠ FALTAM 3 DE 6");
  assert.equal((c.match(/<i class="f">/g) || []).length, 3);
  assert.equal(txt(tds(linha({ "ASSINATURA - SITUAÇÃO": "ENVIADO", "ASSINATURA - PROGRESSO": "5 de 6" }))[0]), "⚠ FALTA 1 DE 6");
});

test("recusado sai em vermelho, sem contagem", () => {
  const [c] = tds(linha({ "ASSINATURA - SITUAÇÃO": "RECUSADO" }));
  assert.match(c, /cd-etapa erro/);
  assert.equal(txt(c), "ASSINATURA RECUSADA");
});

test("assinado: ✓ ASSINADO; MC ✗ até lançar, … lançando, ✓ lançada", () => {
  const [c, mc] = tds(linha(ASS));
  assert.equal(txt(c), "✓ ASSINADO");
  assert.equal(txt(mc), "✗");
  assert.equal(txt(tds(linha(Object.assign({ "MC - SITUAÇÃO": "PROCESSANDO (lançamento)" }, ASS)))[1]), "…");
  assert.equal(txt(tds(linha(MC))[1]), "✓");
});

test("comissão: não lançada, lançada sem leitura, e uma bolinha por parcela", () => {
  const com = v => tds(linha(Object.assign(v, MC)))[2];
  assert.equal(txt(com({})), "✗ NÃO LANÇADA");
  assert.equal(txt(com({ "MC - COMISSÃO": "LANÇADA | título 9 | R$ 1.000,00 | x" })), "LANÇADA · AGUARDANDO LEITURA");
  const casos = [
    ["sim, parcela única - em aberto", "○", "ÚNICA · EM ABERTO"],
    ["sim, parcela única - paga em 01/12/2026", "●", "ÚNICA · PAGA"],
    ["sim, 2 parcelas - nenhuma paga", "○○", "2 PARCELAS · NENHUMA PAGA"],
    ["sim, 3 parcelas - 1 paga em 26/11/2026", "●○○", "1 DE 3 PAGA"],
    ["sim, 3 parcelas - 2 pagas, a última em 30/11/2026", "●●○", "2 DE 3 PAGAS"],
    ["sim, 3 parcelas - todas pagas", "●●●", "TODAS PAGAS"],
  ];
  for (const [frase, b, t] of casos) {
    const h = com({ "MC - COMISSÃO SITUAÇÃO": frase });
    assert.equal(bolinhas(h), b, frase);
    assert.equal(txt(h), t, frase);
  }
});

test("venda sem comissão: —", () => {
  assert.equal(txt(tds(linha(Object.assign({ "COMISSÃO": null }, MC)))[2]), "—");
});

test("frente da planilha: UNIDADE · PROPONENTE · CPF · CORRETOR · IMOBILIÁRIA, e MC/COMISSÃO entram depois do CPF", () => {
  const c = n => ({ nome: n, tipo: "rich_text" });
  const cols = ctx.condOrdemFrente([c("UNIDADE"), c("CORRETOR"), c("Email"), c("PROPONENTE"), c("DATA DA VENDA"), c("IMOBILIÁRIA"), c("CPF PROPONENTE")]);
  assert.deepEqual([...cols.map(x => x.nome)], ["UNIDADE", "PROPONENTE", "CPF PROPONENTE", "CORRETOR", "IMOBILIÁRIA", "Email", "DATA DA VENDA"]);
  assert.equal(ctx.condPosMcComissao(cols), 2);
  assert.equal(ctx.condPosMcComissao([c("UNIDADE"), c("PROPONENTE")]), 1);
  assert.equal(ctx.condPosMcComissao([c("UNIDADE"), c("Email")]), 0);
  assert.deepEqual([...ctx.condOrdemFrente([c("UNIDADE"), c("Email")]).map(x => x.nome)], ["UNIDADE", "Email"]);
});

test("CONTRATO vai junto da UNIDADE e MC + COMISSÃO num bloco à parte", () => {
  const [a, b] = ctx.condSituacaoPartes(linha(ASS));
  assert.equal((a.match(/<td/g) || []).length, 1);
  assert.equal((b.match(/<td/g) || []).length, 2);
});

test("a frase do robô continua em CAIXA ALTA", () => {
  assert.equal(ctx.cdComissaoGerada(linha({})), "NÃO");
  assert.equal(ctx.cdComissaoGerada(linha({ "MC - COMISSÃO SITUAÇÃO": "sim, parcela única - em aberto" })), "SIM, PARCELA ÚNICA - EM ABERTO");
});
