/* 15/12/2026 — pedido do diretor: comprador casado que assina sozinho. Exceção POR VENDA
 * (Propriedade SEM_CONJUGE_VENDAS → condominio.semConjuge): o quadro diz só o estado civil, o cônjuge não é qualificado,
 * não assina e a falta "Cônjuge do comprador 1: nome" não trava. Sem a exceção, nada muda.
 * Só dados inventados — o repositório é público. */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);
const C = req("../ContratoVenda.js");
const CS = req("../ClicksignVenda.js");

const FLUXO = {
  assinatura: "2026-12-04", diaPagamento: 26, entrega: "2028-11-30", valorVenda: 300000,
  sinalAto: 1000, sinal30: 3000, data30: "2027-01-04", sinal60: 3000, data60: "2027-02-04", sinal90: 3000, data90: "2027-03-04",
  pre1N: 20, pre1Valor: 1000, pre1Data: "2027-01-26", credito: 270000, fgts: 0, subsidio: 0, prazoEntrada: 24,
};
const CONJ = { estadoCivil: "CASADA", nome: "CONJUGE TESTE DA SILVA", cpf: "52998224725", email: "conjuge@teste.example", regime: "comunhão parcial de bens" };

function dados(conjugeComprador, extra = {}) {
  return C.montarDadosContrato({
    venda: { CLIENTES: "COMPRADORA TESTE", CPF: "935.411.347-80", COMPRADOR1: { email: "compradora@teste.example", estadoCivil: "CASADA" },
             COMPRADOR2: { nome: "" }, VALOR_CONTRATO: 300000 },
    obra: {}, vendedor: { tipo: "PJ", nome: "SPE TESTE LTDA" }, loteamento: {}, corretor: {},
    condominio: { nome: "CONDOMÍNIO RESERVA TESTE", unidade: "2", fluxo: FLUXO, fiadores: [], conjugeComprador, ...extra },
    hojeISO: "2026-12-15",
  });
}
const papeis = (d) => CS.signatarios(d, CS.montarConfig({})).map((s) => s.papel);

test("sem a exceção: casada com o nome do cônjuge → cônjuge qualificado e assinando (regra do dono, 31/10)", () => {
  const d = dados(CONJ);
  assert.ok(d.condominio.conjugeComprador);
  assert.ok(papeis(d).includes("Cônjuge do comprador 1"));
});

test("com a exceção: o cônjuge sai do quadro e das assinaturas, mesmo com o nome preenchido", () => {
  const d = dados(CONJ, { semConjuge: true });
  assert.equal(d.condominio.semConjuge, true);
  assert.equal(d.condominio.conjugeComprador, undefined);
  assert.equal(d.condominio.conjugeCompradorSemNome, undefined);
  assert.ok(!papeis(d).includes("Cônjuge do comprador 1"));
  assert.ok(papeis(d).includes("Comprador 1"));
  const quadro = C.marcadores(d).COMPRADORES_QUADRO;
  assert.ok(/CASADA/.test(quadro), quadro);
  assert.ok(!/CONJUGE TESTE/.test(quadro), quadro);
});

test("com a exceção e sem o nome do cônjuge: a falta 'Cônjuge do comprador 1: nome' não trava", () => {
  const semNome = { ...CONJ, nome: "", cpf: "" };
  const trava = C.faltasContrato(dados(semNome));
  const livre = C.faltasContrato(dados(semNome, { semConjuge: true }));
  assert.ok(JSON.stringify(trava).includes("Cônjuge do comprador 1: nome"));
  assert.ok(!JSON.stringify(livre).includes("Cônjuge do comprador"));
  assert.equal(dados(semNome, { semConjuge: true }).condominio.conjugeCompradorSemNome, undefined);
  assert.equal(dados(semNome).condominio.conjugeCompradorSemNome, true);
});
