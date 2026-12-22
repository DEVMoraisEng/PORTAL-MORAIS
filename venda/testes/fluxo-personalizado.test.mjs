/* 14/11/2026 (dono): fluxo personalizado sem proposta, só no portal — a conta (venda/fluxo-personalizado.js).
   O fluxo padrão vem do fpcGerar do simulador (cópia em fixtures/fluxo-calc.js) e tem de passar inteiro no
   FluxoLivre.validar; depois de mexer numa linha, o guiar fecha a conta ao centavo. Valores de casa inventados. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
const require = createRequire(import.meta.url);
const F = require("../FluxoLivre.js");
const P = require("../fluxo-personalizado.js");
const { fpcGerar } = require("./fixtures/fluxo-calc.js");

const HOJE = "2026-11-14";
const base = (o = {}) => ({ preco: 305000, aval: 306000, fin: 244800, fgts: 0, sub: 0, sinal: 0, nSinal: 4, prazo: 48,
                            assinatura: HOJE, dia: 10, diluir: [0, 0], ...o });
const gerar = (o, hoje = HOJE) => P.gerar(base(o), hoje, fpcGerar);
const resumo = (L) => L.map((l) => [l.t, l.v, l.n, l.d]);

test("fluxo padrão de 60.200 de entrada: sinal em 4x, 23 pré-chaves a partir de dezembro, balões e 24 pós-chaves", () => {
  const r = gerar();
  assert.equal(r.erro, undefined);
  assert.equal(r.entrada, 60200);
  assert.deepEqual(resumo(r.padrao.linhas), [
    ["sinal", 1000, 1, "2026-11-14"], ["sinal", 3000, 1, "2026-12-14"], ["sinal", 3000, 1, "2027-01-13"], ["sinal", 3000, 1, "2027-02-12"],
    /* 10/12/2026 (r98): em 48x a 1ª parte fica R$ 121,10 abaixo (938,18 → 817,08) e a 2ª parte recebe a diferença */
    ["pre", 817.08, 11, "2026-12-10"], ["pre", 441.01, 12, "2027-11-10"], ["balao", 10000, 1, "2027-12-10"], ["balao", 7000.08, 1, "2028-11-10"],
    ["pos", 788.33, 24, "2028-12-10"], ["fin", 244800, 1, ""]]);
  assert.equal(r.padrao.entrega, "2028-11-10");
  const v = F.validar(r.padrao, r.padrao);
  assert.deepEqual(v.erros, []);
  assert.equal(v.diferenca, 0);
});

test("1ª parcela: no mês da assinatura só se o dia ainda não passou; a pessoa pode escolher o mês seguinte", () => {
  assert.deepEqual(P.opcoesPrimeira(HOJE, HOJE, 20), [{ y: 2026, m: 11 }, { y: 2026, m: 12 }]);
  assert.deepEqual(P.opcoesPrimeira(HOJE, HOJE, 10), [{ y: 2026, m: 12 }, { y: 2027, m: 1 }]);
  const jan = gerar({ primeira: "2027-01" });
  const pres = jan.padrao.linhas.filter((l) => l.t === "pre");
  assert.deepEqual(pres.map((l) => [l.n, l.d]), [[10, "2027-01-10"], [12, "2027-11-10"]]);
  assert.equal(F.validar(jan.padrao, jan.padrao).ok, true);
});

test("varredura: prazo, sinal, FGTS, subsídio, diluição, dia e financiamento menor — tudo passa no validar", () => {
  let n = 0;
  for (const preco of [305000, 335000, 350000, 550000]) for (const prazo of [24, 36, 48]) for (const nSinal of [1, 2, 3, 4])
    for (const fgts of [0, 12345.67]) for (const sub of [0, 8000]) for (const diluir of [[0, 0], [100, 100], [25, 75]])
      for (const dia of [5, 20, 31]) for (const fin of [244800, 150000]) for (const sinal of [0, 25000]) {
        const caso = JSON.stringify({ preco, prazo, nSinal, fgts, sub, diluir, dia, fin, sinal });
        const r = gerar({ preco, prazo, nSinal, fgts, sub, diluir, dia, fin, sinal });
        assert.equal(r.erro, undefined, caso);
        assert.deepEqual(F.validar(r.padrao, r.padrao).erros, [], caso);
        n++;
      }
  assert.equal(n, 6912);
});

test("recusa: financiamento acima de 80% da avaliação, entrada abaixo do sinal mínimo, assinatura no passado", () => {
  const acima = gerar({ fin: 250000 });
  assert.match(acima.erro, /80% da avaliação/);
  assert.equal(acima.finMax, 244800);
  const curta = gerar({ fgts: 55000 });
  assert.match(curta.erro, /sinal mínimo é R\$ 10\.000,00/);
  assert.equal(curta.finMax, 240000);
  assert.match(gerar({ assinatura: "2026-11-13" }).erro, /anterior a hoje/);
  assert.match(P.gerar(base(), HOJE, null).erro, /não carregou/);
});

test("pós-chaves nasce travado: baixar a 1ª pré-chaves sobe a outra parte e os balões e não mexe na parcela pós-chaves", () => {
  const r = gerar({ preco: 335000 });
  const f = JSON.parse(JSON.stringify(r.padrao));
  const travas = P.travasIniciais(f.linhas);
  const kPos = f.linhas.findIndex((l) => l.t === "pos"), kPre = f.linhas.findIndex((l) => l.t === "pre");
  assert.deepEqual(travas, { [kPos]: true });
  f.linhas[kPre].v = 1000; delete f.linhas[kPre].u; travas[kPre] = true;
  const g = F.guiar(f, travas, r.padrao);
  assert.equal(g.erro, undefined);
  f.linhas = g.linhas;
  assert.equal(f.linhas[kPos].v, r.padrao.linhas[kPos].v);
  assert.equal(f.linhas[kPre].v, 1000);
  assert.deepEqual(F.validar(f, r.padrao).erros, []);
});

test("balão novo de 5 mil com o pós-chaves travado: sai das pré-chaves e dos outros balões, e o fluxo continua fechando", () => {
  const r = gerar({ preco: 335000 });
  const f = JSON.parse(JSON.stringify(r.padrao));
  const kPos = f.linhas.findIndex((l) => l.t === "pos");
  f.linhas.splice(kPos, 0, { t: "balao", v: 5000, n: 1, d: "2027-06-10", i: 1, x: "" });
  const g = F.guiar(f, { [kPos]: true, [kPos + 1]: true }, r.padrao);
  assert.equal(g.erro, undefined);
  f.linhas = g.linhas;
  assert.equal(f.linhas[kPos + 1].v, 865.87, "10/12/2026 (r98): pós-chaves proporcional — casa de 335 mil");
  assert.deepEqual(F.validar(f, r.padrao).erros, []);
});

test("coluna Última: vencimento da última parcela; vazio em linha de uma parcela", () => {
  assert.equal(P.ultimaData({ t: "pre", v: 100, n: 11, d: "2026-12-10", i: 1 }), "2027-10-10");
  assert.equal(P.ultimaData({ t: "balao", v: 100, n: 1, d: "2027-12-10", i: 1 }), "");
  assert.equal(P.ultimaData({ t: "pos", v: 100, n: 24, d: "", i: 1 }), "");
});

test("texto para o cliente: só unidade, valores e datas — nenhum campo de pessoa", () => {
  const r = gerar();
  const t = P.resumo(r.padrao, "Unidade 99 · Tipo 2", "14/11/2026").texto;
  assert.match(t, /\*Reserva do Ipês — Unidade 99 · Tipo 2\*/);
  assert.match(t, /Pré-chaves: 11 × R\$ 817,08 — de 10\/12\/2026 a 10\/10\/2027/);
  assert.match(t, /Financiamento: R\$ 244\.800,00/);
  assert.doesNotMatch(t, /CPF|cliente:|nome/i);
});

/* 17/12/2026 (dono): "coloca a opção de usar fgts como parte do sinal" — mesma regra do Alterar fluxo (fgtsNoSinal) */
test("FGTS no sinal: o sinal em dinheiro baixa no valor do FGTS (das últimas parcelas) e o restante vai para as parcelas", () => {
  const sem = gerar({ fin: 244800, fgts: 7000 });
  const com = gerar({ fin: 244800, fgts: 7000, fgtsNoSinal: true });
  assert.equal(com.erro, undefined);
  assert.equal(com.fgtsAbate, 7000);
  assert.equal(com.entrada, sem.entrada);
  const sinais = (r) => r.padrao.linhas.filter((l) => l.t === "sinal").map((l) => [l.v, l.d]);
  const ss = sinais(sem), sc = sinais(com);
  const tot = (xs) => Math.round(xs.reduce((s, x) => s + x[0] * 100, 0)) / 100;
  assert.equal(Math.round((tot(ss) - tot(sc)) * 100) / 100, 7000);
  assert.deepEqual(sc[0], ss[0]);          // o ato fica
  assert.equal(com.padrao.fgtsNoSinal, true);
  assert.equal(com.padrao.linhas.find((l) => l.t === "fgts").x, "abate o sinal");
  const v = F.validar(com.padrao, com.padrao);
  assert.deepEqual(v.erros, []);
  assert.equal(v.diferenca, 0);
  // sem a marca no validar, o sinal em dinheiro fica abaixo do mínimo (a regra de 09/12 é que libera)
  assert.equal(F.validar({ ...com.padrao, fgtsNoSinal: false }, { ...com.padrao, fgtsNoSinal: false }).ok, false);
  // sem FGTS, a marca não muda nada
  assert.deepEqual(gerar({ fgtsNoSinal: true }).padrao.linhas, gerar().padrao.linhas);
});

/* 22/12/2026 (dono): uma parcela de sinal a mais, só no Fluxo personalizado */
test("sinal em 5x: ato + 30/60/90/120, fecha ao centavo e passa só na conta do Fluxo personalizado", () => {
  const r4 = gerar(), r = gerar({ nSinal: 5 });
  assert.equal(r.erro, undefined);
  const s = r.padrao.linhas.filter((l) => l.t === "sinal");
  assert.deepEqual(resumo(s), [["sinal", 1000, 1, "2026-11-14"], ["sinal", 2250, 1, "2026-12-14"], ["sinal", 2250, 1, "2027-01-13"],
    ["sinal", 2250, 1, "2027-02-12"], ["sinal", 2250, 1, "2027-03-14"]]);
  assert.equal(F.soma(r.padrao.linhas), F.soma(r4.padrao.linhas));
  const v = P.validar(r.padrao, r.padrao);
  assert.deepEqual(v.erros, []);
  assert.equal(v.ok, true);
  assert.equal(v.diferenca, 0);
  /* o Alterar fluxo da venda continua em 4 */
  assert.ok(F.validar(r.padrao, r.padrao).erros.some((e) => /no máximo 4 parcelas/.test(e)));
});

test("sinal: a 5ª tem de ser em 120 dias e a 6ª não entra", () => {
  const r = gerar({ nSinal: 5 });
  const fl = JSON.parse(JSON.stringify(r.padrao));
  fl.linhas.filter((l) => l.t === "sinal")[4].d = "2027-05-14";
  assert.ok(P.validar(fl, r.padrao).erros.some((e) => /5ª parcela do sinal vence em 120 dias/.test(e)));
  fl.linhas.splice(5, 0, { t: "sinal", v: 100, n: 1, d: "2027-04-13", i: 1, x: "" });
  assert.ok(P.validar(fl, r.padrao).erros.some((e) => /no máximo 5 parcelas/.test(e)));
});

test("fluxo salvo em outro dia: atualizar as datas leva o sinal para hoje/+30… e continua fechando", () => {
  const r = gerar({ nSinal: 5 });
  const a = P.atualizarDatas(r.padrao, "2027-01-20");
  assert.equal(a.erro, undefined);
  assert.deepEqual(a.fluxo.linhas.filter((l) => l.t === "sinal").map((l) => l.d), ["2027-01-20", "2027-02-19", "2027-03-21", "2027-04-20", "2027-05-20"]);
  assert.equal(F.soma(a.fluxo.linhas), F.soma(r.padrao.linhas));
  assert.deepEqual(P.validar(a.fluxo, { ...r.padrao, assinatura: "2027-01-20", hoje: "2027-01-20" }).erros, []);
});
