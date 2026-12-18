/* 18/12/2026 (dono): fluxos simulados registrados na proposta (venda/fluxos-simulados.js). Valores inventados. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const F = require("../FluxoLivre.js");
const P = require("../fluxo-personalizado.js");
const S = require("../fluxos-simulados.js");
const { fpcGerar } = require("./fixtures/fluxo-calc.js");

const gerar = (o = {}) => P.gerar({ preco: 305000, aval: 306000, fin: 244800, fgts: 7000, sub: 0, sinal: 0, nSinal: 4, prazo: 48,
                                    assinatura: "2026-12-18", dia: 10, diluir: [0, 0], ...o }, "2026-12-18", fpcGerar);

test("resumo do fluxo: entrada paga, sinal com e sem o FGTS e o texto curto", () => {
  const sem = S.resumoDe(gerar().padrao);
  assert.equal(sem.entrada, 53200); assert.equal(sem.sinal, 10000); assert.equal(sem.fgtsNoSinal, false);
  assert.match(sem.texto, /^sinal R\$ 10\.000,00 · \d+ pré-chaves · 2 balões · 24 pós-chaves$/);
  const com = S.resumoDe(gerar({ fgtsNoSinal: true }).padrao);
  assert.equal(com.entrada, 53200); assert.equal(com.sinalDinheiro, 3000); assert.equal(com.sinal, 10000); assert.equal(com.fgtsNoSinal, true);
  assert.match(com.texto, /^sinal R\$ 3\.000,00 \+ FGTS R\$ 7\.000,00/);
});

test("código do PDF: o texto do PDF (com quebras no meio) vira o código guardado; PDF sem código dá o erro de sempre", () => {
  const f = gerar().padrao, cod = F.codigoFluxo(f, { unidade: "22", gerado: "2026-12-18" });
  const texto = "Reserva do Ipês\nCódigo do fluxo: " + cod.slice(0, 30) + "\n" + cod.slice(30) + "\nfim";
  const r = S.codigoDoTexto(texto);
  assert.equal(r.codigo, cod);
  assert.equal(r.lido.unidade, "22"); assert.equal(r.lido.valor, 305000);
  assert.match(S.codigoDoTexto("um PDF qualquer").erro, /não tem o código do fluxo/);
});
