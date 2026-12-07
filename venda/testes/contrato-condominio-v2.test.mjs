/* Contrato do condomínio, versão do advogado de 21/10/2026 (quadro-resumo): tabela das casas, valores
 * do item 4, resumo das parcelas, comissão pela regra, qualificação com e-mail e telefone.
 * Só dados inventados de pessoas — o repositório é público. As áreas são as do memorial de
 * incorporação registrado (dado público do cartório). */
import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const req = createRequire(import.meta.url);
const C = req("../ContratoVenda.js");
const U = req("../UnidadesCondominio.js");

/* 305.000 = sinal 1.000 + 3×3.000 + 10×924,07 + 12×295,49 + balões 8.954,18 e 6.267,88 + crédito 244.800 + FGTS 5.250 + 24×705,89 */
const FLUXO = {
  assinatura: "2026-10-07", diaPagamento: 10, entrega: "2028-12-01", valorVenda: 305000,
  sinalAto: 1000, sinal30: 3000, data30: "2026-11-07", sinal60: 3000, data60: "2026-12-07", sinal90: 3000, data90: "2027-01-07",
  pre1N: 10, pre1Valor: 924.07, pre1Data: "2026-11-10", pre2N: 12, pre2Valor: 295.49, pre2Data: "2027-09-10",
  balao1Valor: 8954.18, balao1Data: "2027-12-10", balao2Valor: 6267.88, balao2Data: "2028-11-10",
  credito: 244800, fgts: 5250, subsidio: 0, posN: 24, posValor: 705.89, posData: "2029-01-10",
};

function fontes({ condominio = {}, venda = {}, corretor = {} } = {}) {
  return {
    venda: Object.assign({
      CLIENTES: "COMPRADORA TESTE", CPF: "529.982.247-25",
      COMPRADOR1: { nacionalidade: "brasileira", estadoCivil: "solteira", profissao: "professora", documento: "RG 1234567 SSP/GO",
                    endereco: "RUA TESTE, 10", email: "compradora@teste.invalid", telefone: "62 90000-0000" },
      COMPRADOR2: { nome: "" }, ENDERECO: "CONDOMÍNIO RESERVA DOS IPÊS", VALOR_CONTRATO: 305000, COMISSAO: 13725, VALOR_NA_MAO: null,
      CORRETOR: "Corretor Teste", COMISSAO_PAGA_POR: "VENDEDOR",
      MATRICULA_INDIVIDUAL: "", CRI: "", ALVARA_NUMERO: "AL-1", ALVARA_DATA: "2026-01-10", PRAZO_CONCLUSAO: "2028-11-30",
    }, venda),
    obra: { proprietario: "SPE TESTE LTDA", obraFinalizada: "NÃO" },
    vendedor: { tipo: "PJ", nome: "SPE TESTE LTDA", cpfCnpj: "00.000.000/0001-91", endereco: "RUA SEDE, 1", representanteNome: "REPRESENTANTE TESTE",
      representanteCpf: "111.444.777-35", representanteRg: "7654321", representanteNacionalidade: "brasileiro", representanteEstadoCivil: "casado",
      banco: "BANCO TESTE", agencia: "0001", conta: "12345-6", pix: "00000000000191" },
    loteamento: { denominacao: "Condomínio Residencial Reserva dos Ipês", municipioUf: "Cidade Teste/GO", matricula: "M-500", cartorio: "Cartório Teste" },
    corretor: Object.assign({ nome: "Corretor Teste", creci: "40167", cpfCnpj: "246.813.579-28", endereco: "AV. DO CORRETOR, 5",
      email: "corretor@teste.invalid", telefone: "62 91111-1111" }, corretor),
    condominio: Object.assign({ nome: "CONDOMÍNIO RESERVA DOS IPÊS", unidade: "13", comissao: 13725,
      fluxo: FLUXO, fiadores: [] }, condominio),
    hojeISO: "2026-10-21", meioPagamento: "",
  };
}
const dados = (o) => C.montarDadosContrato(fontes(o));

test("tabela das casas do Reserva dos Ipês: tipo pelo memorial (casa 62 é tipo 06), áreas e fração", () => {
  assert.deepEqual(U.unidade("RESERVA DOS IPÊS", "13"), {
    numero: 13, tipo: "02", planta: "Tipo 2", areaPrivativaConstruida: 70.27, areaTotalConstruida: 71.97,
    fracaoM2: 257.79, fracaoPct: "1,613", casaModelo: false,
    areaPrivativaTerreno: 180.09, areaPrivativaDescoberta: 109.82, areaComum: 77.7, areaComumConstruida: 1.7,
    areaComumDescoberta: 76, areaTotalUnidade: 257.79 });
  assert.equal(U.unidade("CONDOMÍNIO RESERVA DOS IPÊS", "CASA 01").casaModelo, true);
  assert.equal(U.unidade("reserva dos ipes", "1").fracaoM2, 257.7);
  const tipos = { 6: "01", 7: "02", 18: "02", 19: "03", 30: "03", 31: "04", 39: "04", 40: "02", 51: "02", 52: "05", 61: "05", 62: "06" };
  for (const [n, t] of Object.entries(tipos)) assert.equal(U.unidade("RESERVA DOS IPÊS", n).tipo, t, "casa " + n);
  assert.equal(U.unidade("RESERVA DOS IPÊS", "62").fracaoM2, 257.77);
  assert.equal(U.unidade("RESERVA DOS IPÊS", "55").fracaoM2, 257.76);
  assert.equal(U.unidade("RESERVA DOS IPÊS", "35").fracaoM2, 257.7);
  /* 07/12/2026: memorial R02 cl. 7 — privativo do terreno por tipo + 77,70 m² comuns = fração; somas do memorial */
  const priv = { 1: 180, 31: 180, 7: 180.09, 19: 180.09, 40: 180.09, 52: 180.06, 62: 180.07 };
  for (const [n, p] of Object.entries(priv)) assert.equal(U.unidade("RESERVA DOS IPÊS", n).areaPrivativaTerreno, p, "casa " + n);
  let somaPriv = 0, somaComum = 0;
  for (let n = 1; n <= 62; n++) {
    const u = U.unidade("RESERVA DOS IPÊS", String(n));
    assert.equal(Math.round((u.areaPrivativaTerreno + u.areaComum) * 100) / 100, u.fracaoM2, "casa " + n + ": privativo + comum = fração");
    assert.equal(Math.round((u.areaPrivativaConstruida + u.areaPrivativaDescoberta) * 100) / 100, u.areaPrivativaTerreno, "casa " + n);
    somaPriv += u.areaPrivativaTerreno; somaComum += u.areaComum;
  }
  assert.equal(Math.round(somaPriv * 100) / 100, 11163.91, "total das frações privativas do memorial");
  assert.equal(Math.round(somaComum * 100) / 100, 4817.4, "área comum total do memorial");
  assert.equal(U.unidade("RESERVA DOS IPÊS", "63"), null);
  assert.equal(U.unidade("OUTRO CONDOMÍNIO", "1"), null);
});

test("28/10 (dono): comissão pelo PRAZO DA ENTRADA — 24x 5%, 36x 4,75%, 48x 4,5%; prazo gravado com mês a menos vale a faixa", () => {
  assert.equal(C.comissaoPctPelaRegra(24), 0.05);
  assert.equal(C.comissaoPctPelaRegra(23), 0.05);
  assert.equal(C.comissaoPctPelaRegra(36), 0.0475);
  assert.equal(C.comissaoPctPelaRegra(35), 0.0475);
  assert.equal(C.comissaoPctPelaRegra(48), 0.045);
  assert.equal(C.comissaoPctPelaRegra(60), null);
  /* sem prazo gravado (venda antiga): pela tabela do simulador, 0/12/24 pós-chaves = 24/36/48x */
  assert.equal(C.comissaoPctPelaRegra(null, 0), 0.05);
  assert.equal(C.comissaoPctPelaRegra(null, 12), 0.0475);
  assert.equal(C.comissaoPctPelaRegra(null, 24), 0.045);
  assert.equal(C.comissaoPctPelaRegra(null, 6), null);
});

test("condomínio completo: sem faltas; comissão do COMPRADOR DENTRO do valor de venda (dono 22/10); marcadores do quadro-resumo", () => {
  const d = dados();
  assert.equal(d.modelo, "CONDOMINIO");
  assert.deepEqual(C.faltasContrato(d), []);
  assert.deepEqual(C.avisosContrato(d), []);
  assert.equal(d.comissao.pagaPor, "COMPRADOR");
  const m = C.marcadores(d);
  assert.equal(m.COMPRADORES_QUADRO, "COMPRADORA TESTE, BRASILEIRA, solteira, professora, RG nº 1234567 SSP/GO, CPF nº 529.982.247-25, " +
    "residente e domiciliado(a) à RUA TESTE, 10, e-mail compradora@teste.invalid, telefone (62) 90000-0000");
  assert.equal(m.CORRETOR_QUADRO, "Corretor Teste, CRECI nº 40167, CPF nº 246.813.579-28, residente e domiciliado(a) à AV. DO CORRETOR, 5, " +
    "e-mail corretor@teste.invalid, telefone (62) 91111-1111");
  assert.equal(m.CASA_NUMERO, "13");
  assert.equal(m.CASA_TIPO, "02");
  assert.equal(m.CASA_PLANTA, "Tipo 2");
  assert.equal(m.CASA_MODELO_FRASE, "");
  assert.equal(m.AREA_PRIVATIVA_CONSTRUIDA, "70,27");
  assert.equal(m.AREA_TOTAL_CONSTRUIDA, "71,97");
  assert.equal(m.FRACAO_IDEAL_M2, "257,79");
  assert.equal(m.FRACAO_IDEAL_PCT, "1,613");
  assert.equal(m.AREA_PRIVATIVA_TERRENO, "180,09");
  assert.equal(m.AREA_PRIVATIVA_DESCOBERTA, "109,82");
  assert.equal(m.AREA_COMUM, "77,70");
  assert.equal(m.AREA_COMUM_CONSTRUIDA, "1,70");
  assert.equal(m.AREA_COMUM_DESCOBERTA, "76,00");
  assert.equal(m.AREA_TOTAL_UNIDADE, "257,79");
  assert.equal(m.VALOR_OPERACAO_EXTENSO, "R$ 305.000,00 (trezentos e cinco mil reais)");
  assert.equal(m.VALOR_IMOVEL_EXTENSO, "R$ 291.275,00 (duzentos e noventa e um mil duzentos e setenta e cinco reais)", "305.000 − 13.725");
  assert.equal(m.COMISSAO_EXTENSO, "R$ 13.725,00 (treze mil setecentos e vinte e cinco reais)");
  assert.equal(m.SINAL_EXTENSO, "R$ 10.000,00 (dez mil reais)", "ato + 30/60/90");
  assert.equal(m.SINAL_VENCIMENTO, "07/10/2026 (R$ 1.000,00), 07/11/2026 (R$ 3.000,00), 07/12/2026 (R$ 3.000,00) e 07/01/2027 (R$ 3.000,00)");
  assert.equal(m.ENTRADA_TOTAL, "54.950,00");
  assert.equal(m.ENTRADA_PCT, "14,15", "04/11 (advogado): (entrada − comissão) ÷ preço do imóvel = 41.225 ÷ 291.275");
  assert.equal(m.ENTRADA_IMOVEL, "41.225,00", "parte da entrada que paga o imóvel");
  assert.equal(m.ENTRADA_COMISSAO, "13.725,00", "parte da entrada que é a comissão");
  assert.equal(m.ENTRADA_SALDO, "44.950,00", "entrada − sinal");
  assert.equal(m.FINANCIAMENTO_VALOR, "250.050,00");
  assert.equal(m.FINANCIAMENTO_PCT, "85,85", "250.050 ÷ 291.275; com a entrada do imóvel fecha 100%");
  assert.equal(m.FINANCIAMENTO_FRASE, ", incluídos os recursos do FGTS e/ou subsídio, quando houver");
  assert.equal(m.COMISSAO_PCT, "4,5");
  assert.equal(m.COMISSAO_VALOR, "13.725,00");
  assert.equal(m.CORRETOR_DOC_ROTULO, "CPF nº 246.813.579-28");
  assert.equal(m.MEIO_PAGAMENTO, "sinal (item 4.1.3) por PIX; parcelas da entrada por boleto bancário");   // 27/10: sem proposta = sinal por PIX
  assert.equal(m.CIDADE_DATA, "Goiânia, 7 de outubro de 2026", "condomínio: a data da assinatura, não a de hoje");
});

test("resumo das parcelas antes das chaves: sem os sinais (vão no 4.1.3), séries por dia de vencimento, balões; INCC-M no fim", () => {
  assert.equal(C.marcadores(dados()).PARCELAS_PRE_CHAVES,
    "10 parcelas mensais e sucessivas de R$ 924,07 (novecentos e vinte e quatro reais e sete centavos) cada, vencendo todo dia 10, a primeira em 10/11/2026; " +
    "12 parcelas mensais e sucessivas de R$ 295,49 (duzentos e noventa e cinco reais e quarenta e nove centavos) cada, vencendo todo dia 10, a primeira em 10/09/2027; " +
    "1 parcela intermediária de R$ 8.954,18 (oito mil novecentos e cinquenta e quatro reais e dezoito centavos), com vencimento em 10/12/2027; e " +
    "1 parcela intermediária de R$ 6.267,88 (seis mil duzentos e sessenta e sete reais e oitenta e oito centavos), com vencimento em 10/11/2028 " +
    "ou na data da entrega das chaves, o que ocorrer primeiro; todas corrigidas pelo INCC-M, nos termos do item 6.1.");
  const so1 = C.marcadores(dados({ condominio: { fluxo: { ...FLUXO, pre2N: 0, pre2Valor: 0, balao1Valor: 0, balao2Valor: 0,
    valorVenda: 305000 - 12 * 295.49 - 8954.18 - 6267.88 } } })).PARCELAS_PRE_CHAVES;
  assert.equal(so1, "10 parcelas mensais e sucessivas de R$ 924,07 (novecentos e vinte e quatro reais e sete centavos) cada, vencendo todo dia 10, " +
    "a primeira em 10/11/2026; todas corrigidas pelo INCC-M, nos termos do item 6.1.");
  /* só o sinal no ato: o vencimento é a data da assinatura, sem lista */
  const soAto = C.marcadores(dados({ condominio: { fluxo: { ...FLUXO, sinal30: 0, sinal60: 0, sinal90: 0, pre1Valor: 924.07 + 900 } } }));
  assert.equal(soAto.SINAL_VENCIMENTO, "07/10/2026");
  assert.equal(soAto.SINAL_EXTENSO, "R$ 1.000,00 (mil reais)");
  const nada = { pre1N: 0, pre1Valor: 0, pre2N: 0, pre2Valor: 0, balao1Valor: 0, balao2Valor: 0 };
  assert.equal(C.marcadores(dados({ condominio: { fluxo: { ...FLUXO, ...nada } } })).PARCELAS_PRE_CHAVES, "não há.");
});

test("resumo das parcelas depois das chaves; sem pós-chaves 'não há.' e comissão de 5%", () => {
  assert.equal(C.marcadores(dados()).PARCELAS_POS_CHAVES,
    "24 parcelas mensais e sucessivas de R$ 705,89 (setecentos e cinco reais e oitenta e nove centavos) cada, vencendo todo dia 10, " +
    "a primeira em 10/01/2029, corrigidas pelo IPCA/IBGE, acrescido de juros remuneratórios de 1% (um por cento) ao mês, nos termos do item 6.1.");
  const semPos = dados({ condominio: { comissao: 15250,
    fluxo: { ...FLUXO, posN: 0, posValor: 0, posData: "", pre1Valor: 924.07 + 24 * 705.89 / 10 } } });
  const m = C.marcadores(semPos);
  assert.equal(m.PARCELAS_POS_CHAVES, "não há.");
  assert.equal(m.COMISSAO_PCT, "5");
  assert.equal(m.COMISSAO_VALOR, "15.250,00");
});

test("uma parcela só: frase no singular", () => {
  const m = C.marcadores(dados({ condominio: { fluxo: { ...FLUXO, pre1N: 1, pre1Valor: 9240.7 } } }));
  assert.ok(m.PARCELAS_PRE_CHAVES.includes("1 parcela de R$ 9.240,70 (nove mil duzentos e quarenta reais e setenta centavos), com vencimento em 10/11/2026;"), m.PARCELAS_PRE_CHAVES);
});

test("Casa 01: frase da Casa Modelo; sem FGTS/subsídio a frase do financiamento some", () => {
  const m = C.marcadores(dados({ condominio: { unidade: "01", fluxo: { ...FLUXO, fgts: 0, credito: 250050 } } }));
  assert.equal(m.CASA_NUMERO, "01");
  assert.equal(m.CASA_TIPO, "01");
  assert.equal(m.CASA_MODELO_FRASE, " Unidade correspondente à “Casa Modelo” (Casa 01), sujeita às condições específicas previstas neste instrumento.");
  assert.equal(m.FRACAO_IDEAL_M2, "257,70");
  assert.equal(m.FINANCIAMENTO_FRASE, "");
});

test("31/10: comissão sai do fluxo sozinha — sem pós 24x 5%; pré + pós até 36 = 4,75%; acima 4,5%; a da linha não manda", () => {
  const pct = (f) => C.marcadores(dados({ condominio: { fluxo: { ...FLUXO, ...f } } })).COMISSAO_PCT;
  assert.equal(pct({ posN: 0, posValor: 0 }), "5");
  assert.equal(pct({ pre1N: 12, pre2N: 12, posN: 12 }), "4,75");
  assert.equal(pct({ pre1N: 12, pre2N: 12, posN: 24 }), "4,5");
  /* comissão gravada errada e PRAZO ENTRADA antigo não travam nem mandam */
  const d = dados({ condominio: { comissao: 15250, fluxo: { ...FLUXO, prazoEntrada: 24 } } });
  assert.ok(!C.faltasContrato(d).some((f) => /Comiss|Prazo da entrada/.test(f)), C.faltasContrato(d).join(" | "));
  assert.equal(C.marcadores(d).COMISSAO_VALOR, "13.725,00");
});

test("casa fora da tabela: tipo e áreas em branco viram aviso, não travam", () => {
  const d = dados({ condominio: { nome: "CONDOMÍNIO OUTRO TESTE" } });
  assert.deepEqual(C.faltasContrato(d), []);
  assert.ok(C.avisosContrato(d).includes("Em branco no contrato: tipo e áreas da casa (casa fora da tabela do condomínio)"));
  const m = C.marcadores(d);
  for (const k of ["CASA_TIPO", "CASA_PLANTA", "AREA_PRIVATIVA_CONSTRUIDA", "AREA_TOTAL_CONSTRUIDA", "FRACAO_IDEAL_M2", "FRACAO_IDEAL_PCT",
                   "AREA_PRIVATIVA_TERRENO", "AREA_PRIVATIVA_DESCOBERTA", "AREA_COMUM", "AREA_COMUM_CONSTRUIDA",
                   "AREA_COMUM_DESCOBERTA", "AREA_TOTAL_UNIDADE"])
    assert.equal(m[k], "____", k);
});

test("dois compradores: qualificação dos dois no quadro, CNPJ do corretor com rótulo próprio, meio de pagamento da Propriedade", () => {
  const f = fontes({ venda: { CLIENTES: "COMPRADORA TESTE E COMPRADOR DOIS TESTE",
    COMPRADOR2: { nome: "COMPRADOR DOIS TESTE", cpf: "111.444.777-35", nacionalidade: "brasileiro", documento: "RG 7654321",
                  endereco: "RUA DOIS, 2", email: "dois@teste.invalid", telefone: "" } },
    corretor: { cpfCnpj: "11.222.333/0001-81", endereco: "", telefone: "" } });
  f.meioPagamento = "boleto bancário";
  const m = C.marcadores(C.montarDadosContrato(f));
  assert.ok(m.COMPRADORES_QUADRO.endsWith("; e COMPRADOR DOIS TESTE, BRASILEIRO, RG nº 7654321, CPF nº 111.444.777-35, " +
    "residente e domiciliado(a) à RUA DOIS, 2, e-mail dois@teste.invalid"), m.COMPRADORES_QUADRO);
  assert.equal(m.CORRETOR_QUADRO, "Corretor Teste, CRECI nº 40167, CNPJ nº 11.222.333/0001-81, e-mail corretor@teste.invalid");
  assert.equal(m.CORRETOR_DOC_ROTULO, "CNPJ nº 11.222.333/0001-81");
  assert.equal(m.MEIO_PAGAMENTO, "boleto bancário");
});

test("fora do condomínio os marcadores novos saem vazios e o carimbo dos contratos de rua não muda", () => {
  const rua = C.montarDadosContrato({ ...fontes(), condominio: null });
  const m = C.marcadores(rua);
  for (const k of ["COMPRADORES_QUADRO", "CASA_TIPO", "PARCELAS_PRE_CHAVES", "ENTRADA_TOTAL", "COMISSAO_PCT"]) assert.equal(m[k], "", k);
  assert.equal("telefone" in rua.comprador1, false, "telefone só entra nos dados do condomínio");
});

test("reserva paga (31/10): 1ª parcela do sinal, abatida do ato e depois do 30 dias; sem pagamento, nada muda", () => {
  const m = C.marcadores(dados({ condominio: { preReserva: { assinado: true, valor: 3000 } } }));
  assert.equal(m.SINAL_VENCIMENTO, "07/10/2026 (R$ 3.000,00, já paga a título de reserva — Termo de Reserva), " +
    "07/11/2026 (R$ 1.000,00), 07/12/2026 (R$ 3.000,00) e 07/01/2027 (R$ 3.000,00)");
  const pago = C.marcadores(dados({ condominio: { preReserva: { valor: 2500, dataPagamento: "2026-10-02" } } }));
  assert.equal(pago.SINAL_VENCIMENTO, "02/10/2026 (R$ 2.500,00, já paga a título de reserva — Termo de Reserva), " +
    "07/11/2026 (R$ 1.500,00), 07/12/2026 (R$ 3.000,00) e 07/01/2027 (R$ 3.000,00)");
  assert.equal(C.marcadores(dados({ condominio: { preReserva: { valor: 2500, dataPagamento: "" } } })).SINAL_VENCIMENTO,
    "07/10/2026 (R$ 1.000,00), 07/11/2026 (R$ 3.000,00), 07/12/2026 (R$ 3.000,00) e 07/01/2027 (R$ 3.000,00)", "sem data e sem termo assinado = não paga");
  assert.equal(C.marcadores(dados({ condominio: { preReserva: { assinado: false, valor: 3000 } } })).SINAL_VENCIMENTO,
    "07/10/2026 (R$ 1.000,00), 07/11/2026 (R$ 3.000,00), 07/12/2026 (R$ 3.000,00) e 07/01/2027 (R$ 3.000,00)");
});

test("27/10 (dono): meio de pagamento — sinal por PIX ou abatido pelo valor para entrada da proposta; parcelas por boleto", () => {
  const co = (vpe) => ({ fluxo: { sinalAto: 1000, sinal30: 3000, sinal60: 3000, sinal90: 3000 }, valorParaEntrada: vpe });
  assert.equal(C.meioPagamentoCondominio(co(null)), "sinal (item 4.1.3) por PIX; parcelas da entrada por boleto bancário");
  assert.equal(C.meioPagamentoCondominio(co(20000)), "sinal (item 4.1.3) quitado com o valor para entrada informado na proposta, mantida sua natureza de sinal e princípio de pagamento; parcelas da entrada por boleto bancário");
  assert.equal(C.meioPagamentoCondominio(co(4000)),
    "sinal (item 4.1.3): R$ 4.000,00 (quatro mil reais) quitados com o valor para entrada informado na proposta, mantida sua natureza de sinal e princípio de pagamento, e R$ 6.000,00 (seis mil reais) por PIX; parcelas da entrada por boleto bancário");
  assert.equal(C.meioPagamentoCondominio({ fluxo: {} }), "parcelas da entrada por boleto bancário");
});

test("28/10: valor para entrada acima do sinal — o excedente fecha a soma e vai no 4.2.1 c) como pagamento na assinatura", () => {
  const fl = { ...FLUXO, balao2Valor: FLUXO.balao2Valor - 1000 };           // o simulador tirou os R$ 1.000 do fluxo
  const sem = dados({ condominio: { fluxo: fl } });
  assert.ok(C.faltasContrato(sem).some((f) => /soma R\$ 304\.000,00 e não fecha/.test(f)), C.faltasContrato(sem).join(" | "));
  const d = dados({ condominio: { fluxo: fl, valorParaEntrada: 11000 } });
  assert.deepEqual(C.faltasContrato(d), []);
  assert.match(C.marcadores(d).PARCELAS_PRE_CHAVES,
    /^pagamento único de R\$ 1\.000,00 \(mil reais\), na assinatura deste contrato \(parte do valor para entrada informado na proposta que excede o sinal\); 10 parcelas/);
  assert.equal(C.excedenteSinal({ fluxo: FLUXO, valorParaEntrada: 9000 }), 0, "abaixo do sinal não há excedente");
});

test("31/10: reserva paga no 6.1 (inciso I), no meio de pagamento e quando passa do sinal", () => {
  const d = dados({ condominio: { preReserva: { valor: 3000, dataPagamento: "2026-10-02" } } });
  assert.match(C.marcadores(d).FORMA_PAGAMENTO_CONDOMINIO, /a\) R\$ 3\.000,00 \(três mil reais\), já pago em 02\/10\/2026 a título de reserva \(Termo de Reserva\);\nb\) R\$ 1\.000,00/);
  const co = (pr) => ({ fluxo: { sinalAto: 1000, sinal30: 3000, sinal60: 3000, sinal90: 3000 }, preReserva: pr, valorParaEntrada: null });
  assert.equal(C.meioPagamentoCondominio(co({ valor: 3000, data: "2026-10-02" })), "sinal (item 4.1.3) por PIX; parcelas da entrada por boleto bancário");
  assert.deepEqual(C.preReservaPaga({ preReserva: { valor: 3000, dataPagamento: "2026-10-02" } }), { valor: 3000, data: "2026-10-02" });
  assert.equal(C.preReservaPaga({ preReserva: { valor: 3000, dataPagamento: "" } }), null);
  assert.deepEqual(C.preReservaPaga({ preReserva: { valor: 3000, assinado: true } }), { valor: 3000, data: "" });
});

test("31/10/2026 (dono): balão ou pré-chaves do simulador depois de 30/11/2028 vira falta do contrato", () => {
  assert.ok(!C.faltasContrato(dados()).some((f) => /30\/11\/2028/.test(f)), "balão em 10/11/2028 passa");
  const tarde = dados({ condominio: { fluxo: { ...FLUXO, balao2Data: "2028-12-10" } } });
  assert.ok(C.faltasContrato(tarde).some((f) => /balão vence em 10\/12\/2028 — pré-chaves e balões terminam até 30\/11\/2028/.test(f)),
    C.faltasContrato(tarde).join(" | "));
  const pre = dados({ condominio: { fluxo: { ...FLUXO, pre2Data: "2028-01-10" } } });
  assert.ok(C.faltasContrato(pre).some((f) => /pré-chaves vence em 10\/12\/2028/.test(f)));
});

/* 04/11/2026 — contrato revisto pelo advogado depois das perguntas de dois compradores: a entrada se compõe da parte
   que paga o PREÇO DO IMÓVEL e da comissão; os percentuais são sobre o preço do imóvel e fecham 100%. Os valores são os
   das respostas do advogado (sem nome de ninguém). */
function caso(valorVenda, credito, fgts) {
  /* 24x (sem pós-chaves): comissão 5% do valor de venda; a entrada é o que não é CAIXA/FGTS */
  const entrada = Math.round((valorVenda - credito - fgts) * 100) / 100;
  const preN = 20, sinal = 1000, preValor = Math.round((entrada - sinal) / preN * 100) / 100;
  const ultima = Math.round((entrada - sinal - preValor * (preN - 1)) * 100) / 100;
  return { ...FLUXO, valorVenda, credito, fgts, subsidio: 0, sinalAto: sinal, sinal30: 0, sinal60: 0, sinal90: 0,
    pre1N: preN - 1, pre1Valor: preValor, pre2N: 1, pre2Valor: ultima, pre2Data: "2028-07-10",
    balao1Valor: 0, balao2Valor: 0, posN: 0, posValor: 0 };
}
test("04/11 (advogado): 305 mil — entrada 40.036,44 = 24.786,44 do imóvel + 15.250,00 de comissão; 8,55% e 91,45%", () => {
  const m = C.marcadores(dados({ condominio: { fluxo: caso(305000, 217833.08, 47130.48) } }));
  assert.equal(m.VALOR_OPERACAO_EXTENSO.slice(0, 13), "R$ 305.000,00");
  assert.equal(m.VALOR_IMOVEL_EXTENSO.slice(0, 13), "R$ 289.750,00");
  assert.equal(m.COMISSAO_PCT, "5");
  assert.equal(m.ENTRADA_TOTAL, "40.036,44");
  assert.equal(m.ENTRADA_IMOVEL, "24.786,44");
  assert.equal(m.ENTRADA_COMISSAO, "15.250,00");
  assert.equal(m.ENTRADA_PCT, "8,55");
  assert.equal(m.FINANCIAMENTO_VALOR, "264.963,56", "CAIXA + FGTS, sem a comissão");
  assert.equal(m.FINANCIAMENTO_PCT, "91,45");
});
test("04/11 (advogado): 350 mil — entrada 96.511,27 = 79.011,27 do imóvel + 17.500,00 de comissão; 23,76% e 76,24%", () => {
  const m = C.marcadores(dados({ condominio: { fluxo: caso(350000, 253488.73, 0) } }));
  assert.equal(m.VALOR_IMOVEL_EXTENSO.slice(0, 13), "R$ 332.500,00");
  assert.equal(m.ENTRADA_TOTAL, "96.511,27");
  assert.equal(m.ENTRADA_IMOVEL, "79.011,27");
  assert.equal(m.ENTRADA_COMISSAO, "17.500,00");
  assert.equal(m.ENTRADA_PCT, "23,76");
  assert.equal(m.FINANCIAMENTO_VALOR, "253.488,73");
  assert.equal(m.FINANCIAMENTO_PCT, "76,24");
});
test("04/11: os dois percentuais sempre fecham 100,00% quando entrada do imóvel + saldo = preço do imóvel", () => {
  for (let i = 0; i < 300; i++) {
    const venda = 250000 + Math.round(Math.random() * 15000000) / 100;
    const credito = Math.round((venda * (0.6 + Math.random() * 0.3)) * 100) / 100;
    const fgts = Math.round(Math.random() * 3000000) / 100;
    const m = C.marcadores(dados({ condominio: { fluxo: caso(venda, credito, fgts) } }));
    const soma = Number(m.ENTRADA_PCT.replace(",", ".")) + Number(m.FINANCIAMENTO_PCT.replace(",", "."));
    assert.equal(soma.toFixed(2), "100.00", JSON.stringify({ venda, credito, fgts, e: m.ENTRADA_PCT, f: m.FINANCIAMENTO_PCT }));
  }
});
test("04/11: nacionalidade do comprador por extenso e em maiúsculas", () => {
  const q = (n) => C.marcadores(dados({ venda: { COMPRADOR1: { nacionalidade: n, estadoCivil: "solteiro", profissao: "x", documento: "RG 1",
    endereco: "RUA", email: "a@teste.invalid", telefone: "" } } })).COMPRADORES_QUADRO.split(", ")[1];
  assert.equal(q("Brasil"), "BRASILEIRO");
  assert.equal(q("brasileiro"), "BRASILEIRO");
  assert.equal(q("BR"), "BRASILEIRO");
  assert.equal(q("Brasileira"), "BRASILEIRA");
  assert.equal(q("portuguesa"), "portuguesa");
});
