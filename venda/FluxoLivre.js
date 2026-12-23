/* FluxoLivre — "Alterar fluxo" da venda do condomínio (pedido do diretor, 29/10/2026).
 *
 * O simulador grava o fluxo em "gavetas" fixas (sinal ato/30/60/90, pré-chaves em 2 partes, 2 balões, pós-chaves,
 * FGTS, financiamento). Para exceções na mesa, a venda pode ter um FLUXO PERSONALIZADO: uma lista livre de linhas
 * { t: tipo, v: valor de cada, n: quantidade, d: 1ª data ISO, i: a cada quantos meses, x: descrição, u: última diferente }.
 * O TIPO decide o reajuste e o inciso do contrato; o resto é livre. Regra do dono: enquanto a soma não bater com o
 * valor da casa AO CENTAVO, não salva. Contrato e Mais Controle leem a mesma lista (etapas 2 e 3).
 *
 * Puro (sem Notion, sem DOM): roda no Apps Script, no navegador (venda-dossie.js) e no node (testes). */
var FluxoLivre = (function () {
  var TIPOS = {
    /* 31/10/2026 (dono): a pré-reserva paga é a 1ª parcela do sinal, já recebida — fixa no Alterar fluxo */
    prereserva: { nome: "Reserva (paga)", inciso: 1, reajuste: "",           terceiro: false, fixo: true },
    sinal:    { nome: "Sinal",          inciso: 1, reajuste: "",               terceiro: false },
    entrada:  { nome: "Entrada à vista", inciso: 2, reajuste: "",              terceiro: false },
    pre:      { nome: "Pré-chaves",     inciso: 2, reajuste: "INCC-M",         terceiro: false },
    balao:    { nome: "Balão",          inciso: 3, reajuste: "INCC-M",         terceiro: false },
    /* fixo (dono 29/10): financiamento, FGTS e subsídio só aparecem — não mudam no Alterar fluxo */
    fin:      { nome: "Financiamento",  inciso: 4, reajuste: "",               terceiro: true, fixo: true },
    fgts:     { nome: "FGTS",           inciso: 4, reajuste: "",               terceiro: true, fixo: true },
    subsidio: { nome: "Subsídio",       inciso: 4, reajuste: "",               terceiro: true, fixo: true },
    pos:      { nome: "Pós-chaves",     inciso: 5, reajuste: "IPCA + 1% a.m.", terceiro: false },
    permuta:  { nome: "Permuta",        inciso: 6, reajuste: "",               terceiro: false }
  };
  var ORDEM = ["prereserva", "sinal", "entrada", "pre", "balao", "pos", "permuta", "fin", "fgts", "subsidio"];
  var MAX_LINHAS = 40, MAX_N = 600, MAX_INTERVALO = 24, MAX_DESC = 120, MAX_MOTIVO = 300;
  /* pós-chaves (regras do simulador, proposta.html): só 0, 12 ou 24 parcelas — é o prazo da entrada (24, 36 ou 48
     meses), e a comissão do corretor sai dele; a parcela base é 24 × R$ 788,33 e nunca sobe acima disso. */
  var POS_TETO = 788.33;
  /* 10/12/2026 (dono, r98 do simulador): a parcela pós-chaves passa a ser proporcional ao preço — R$ 788,33 na casa de
     R$ 305.000 e, nas demais, na proporção do valor; o teto acompanha (nunca abaixo de R$ 788,33). O aumento do pós sai
     das parcelas pré-chaves e, em 48x, a 1ª parte fica R$ 121,10 abaixo da conta anterior (fluxo-calc.js, fpcGerar). */
  var POS_REF_PRECO = 305000, RED_1A_48 = 121.10;
  function tetoPosCasa(valor) { var v = Number(valor) || 0; return Math.max(POS_TETO, Math.round(POS_TETO * v / POS_REF_PRECO * 100) / 100); }
  var RE_ISO = /^\d{4}-\d{2}-\d{2}$/;
  var LIMITE_PRE_CHAVES = "2028-11-30";   /* 31/10/2026 (dono): fim das pré-chaves e balões do Reserva dos Ipês */
  /* 07/11/2026 (dono): "não posso ter mais parcelas do que meses" — as PARCELAS mensais pré-chaves são uma por mês
     e só mensais. 23/11/2026 (financeiro, unidade 30): a última mensal pode cair no mesmo mês do balão da entrega —
     terminam até 30/11/2028, como os balões (antes: outubro/2028) */
  var FIM_PARCELAS_PRE = LIMITE_PRE_CHAVES;

  function c(v) { return Math.round((Number(v) || 0) * 100); }
  function positivo(v) { return typeof v === "number" && isFinite(v) && v > 0; }
  function isoValida(s) {
    if (!RE_ISO.test(String(s || ""))) return false;
    var p = s.split("-").map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2]));
    return d.getUTCFullYear() === p[0] && d.getUTCMonth() === p[1] - 1 && d.getUTCDate() === p[2];
  }
  /* iso + meses, no mesmo dia (dia 29/30/31 num mês curto cai no último dia, como o simulador) */
  function maisMeses(iso, meses) {
    var p = String(iso).split("-").map(Number), t = p[0] * 12 + (p[1] - 1) + meses;
    var a = Math.floor(t / 12), m = t % 12, ult = new Date(Date.UTC(a, m + 1, 0)).getUTCDate();
    return a + "-" + ("0" + (m + 1)).slice(-2) + "-" + ("0" + Math.min(p[2], ult)).slice(-2);
  }
  function maisDias(iso, dias) {
    var p = String(iso).split("-").map(Number), d = new Date(Date.UTC(p[0], p[1] - 1, p[2] + dias));
    return d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2);
  }
  /* 14/11/2026 (dono, unidade 40 — o sinal de 10 mil ficou em 90 dias, fev/2027, com o 30 e o 60 vazios): "sinal sempre é
     0+30+60+90 (ou só até 60, ou só até 30); sempre que tiver somente duas parcelas é 0+30". As parcelas do sinal ocupam
     os prazos EM ORDEM, sem pular: 1 = ato; 2 = ato + 30; 3 = ato + 30 + 60; 4 = ato + 30 + 60 + 90. Com reserva paga
     (que entra no lugar do ato), o restante pode começar no prazo seguinte, mas também sem pular.
     Prazos = os da proposta (padrao.prazosSinal: assinatura e as datas de 30/60/90 da venda) ou assinatura + 30/60/90 dias;
     sem assinatura conhecida, conta a partir da 1ª parcela do sinal (com 3 dias de folga).
     → { prazos, erradas: [{ k, j, d, certa }] (k = linha, j = parcela dentro da linha), demais: bool } */
  function sinalNosPrazos(f, padrao) {
    var linhas = f.linhas || [], P = [];
    linhas.forEach(function (l, k) {
      if (l.t !== "sinal" || !isoValida(l.d)) return;
      for (var j = 0; j < Math.max(1, l.n | 0) && j < 12; j++) P.push({ k: k, j: j, d: maisMeses(l.d, j * (l.i || 1)) });
    });
    P.sort(function (a, b) { return a.d < b.d ? -1 : a.d > b.d ? 1 : a.k - b.k || a.j - b.j; });
    if (!P.length) return { prazos: [], erradas: [], demais: false };
    var pz = (padrao && padrao.prazosSinal) || f.prazosSinal || null;
    /* a conta aceita 3 dias de folga, com ou sem os prazos da venda: 30/60/90 dias × 1/2/3 meses diferem até 2 dias,
       e o vencimento que cai em feriado/fim de semana anda um ou dois dias (25/11/2026, financeiro: 25/12 é Natal).
       Pular um prazo (30 dias) nunca passa — é isso que a regra do dono trava */
    function longe(a, b) { return Math.abs(Date.parse(a + "T00:00:00Z") - Date.parse(b + "T00:00:00Z")) > 3 * 864e5; }
    if (!pz) {
      var ass = isoValida(f.assinatura) ? f.assinatura : (padrao && isoValida(padrao.assinatura) ? padrao.assinatura : P[0].d);
      pz = [ass, maisDias(ass, 30), maisDias(ass, 60), maisDias(ass, 90)];
    }
    var temPR = linhas.some(function (l) { return l.t === "prereserva"; }), ini = 0;
    if (temPR) {
      /* a reserva entra no lugar do ato: o restante pode começar em 30 dias — ou onde começa o da proposta, se a reserva cobriu mais */
      var maxIni = 1, sP = ((padrao && padrao.linhas) || []).filter(function (l) { return l.t === "sinal" && isoValida(l.d); })
        .map(function (l) { return l.d; }).sort();
      if (sP.length) maxIni = Math.max(1, pz.indexOf(sP[0]));
      /* 25/11/2026 (financeiro, reserva paga na véspera e 30 dias num feriado): o prazo do restante é o mais perto
         da 1ª parcela, com a mesma folga de 3 dias — antes só valia o dia exato, e 24/12 (25/12 é Natal) caía no ato */
      var q = -1;
      pz.forEach(function (d, i) { if (q < 0 && !longe(P[0].d, d)) q = i; });
      if (q > 0 && q <= maxIni && q + P.length <= 4) ini = q;
    }
    var erradas = [];
    P.forEach(function (x, n) {
      var certa = pz[ini + n] || "";
      if (certa && longe(x.d, certa)) erradas.push({ k: x.k, j: x.j, d: x.d, certa: certa });
    });
    return { prazos: pz, erradas: erradas, demais: ini + P.length > 4 };
  }
  /* 25/11/2026 (financeiro): "dia 25/12 é feriado" — o Corrigir datas não põe parcela do sinal em sábado, domingo ou
     feriado fixo (nacionais, Goiás 26/07, Goiânia 24/05 e 24/10, 31/12 sem banco): volta para o dia útil anterior,
     dentro da folga de 3 dias. Feriados móveis (Carnaval, Sexta Santa, Corpus Christi) ficam de fora. */
  var FERIADOS_FIXOS = ["01-01", "04-21", "05-01", "05-24", "07-26", "09-07", "10-12", "10-24", "11-02", "11-15", "11-20", "12-25", "12-31"];
  function diaUtilAntes(iso) {
    for (var g = 0; g < 3; g++) {
      var p = String(iso).split("-").map(Number), w = new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay();
      if (w !== 0 && w !== 6 && FERIADOS_FIXOS.indexOf(iso.slice(5)) < 0) return iso;
      iso = maisDias(iso, -1);
    }
    return iso;
  }
  function dataBR(iso) { var p = String(iso || "").split("-"); return p.length === 3 ? p[2] + "/" + p[1] + "/" + p[0] : ""; }
  function moeda(v) {
    var s = (Math.abs(c(v)) / 100).toFixed(2).split("."), i = s[0].replace(/\B(?=(\d{3})+(?!\d))/g, ".");
    return (c(v) < 0 ? "-" : "") + "R$ " + i + "," + s[1];
  }

  /* ---- 03/11/2026 (dono): dados do bem da PERMUTA ----
   * "quando tiver permuta, hora que salvar, pede para quem tiver preenchendo colocar as informações da permuta; se for
   * automóvel, colocar os dados básicos que um contrato de permuta pede". A linha de permuta ganha l.b (o bem):
   *   veículo: { tipo: "veiculo", marca, modelo, anoFab, anoModelo, cor, placa, renavam, chassi, propNome, propDoc,
   *              situacao: "quitado" | "alienado", credor, saldo, quitaPor, obs }
   *   imóvel:  { tipo: "imovel", endereco, matricula, cartorio, propNome, propDoc, onus }
   *   outro:   { tipo: "outro", descricao }
   * A data da entrega do bem é a 1ª data da própria linha (l.d) — a mesma do lançamento de entrada no Mais Controle.
   * l.x continua existindo e passa a ser o RESUMO do bem (gerado aqui): a tela, o quadro do pro soluto e o comentário
   * "Permuta - …" do Mais Controle (venda/mc/condominio.py) leem l.x como antes.
   * Fluxo antigo: linha de permuta SEM l.b que já estava gravada igual (valor, quantidade, data e descrição) continua
   * salvando; permuta nova ou mexida exige o bem completo (validar, 3º argumento = o fluxo gravado antes). */
  var TIPOS_BEM = { veiculo: "veículo", imovel: "imóvel", outro: "outro" };
  var QUITA_PADRAO = "o COMPRADOR, antes da entrega";
  var RE_PLACA = /^[A-Z]{3}[0-9][A-Z0-9][0-9]{2}$/, RE_CHASSI = /^[A-HJ-NPR-Z0-9]{17}$/;
  function so(v, max) { return String(v === null || v === undefined ? "" : v).replace(/\s+/g, " ").trim().slice(0, max || 120); }
  function digitos(v) { return String(v === null || v === undefined ? "" : v).replace(/\D/g, ""); }
  function todosIguais(d) { return /^(\d)\1*$/.test(d); }
  function cpfOk(d) {
    if (d.length !== 11 || todosIguais(d)) return false;
    for (var t = 9; t < 11; t++) {
      var s = 0;
      for (var i = 0; i < t; i++) s += Number(d.charAt(i)) * (t + 1 - i);
      if ((s * 10 % 11) % 10 !== Number(d.charAt(t))) return false;
    }
    return true;
  }
  function cnpjOk(d) {
    if (d.length !== 14 || todosIguais(d)) return false;
    var p1 = [5, 4, 3, 2, 9, 8, 7, 6, 5, 4, 3, 2], p2 = [6].concat(p1);
    function dv(pesos) { var s = 0; pesos.forEach(function (p, i) { s += Number(d.charAt(i)) * p; }); var r = s % 11; return r < 2 ? 0 : 11 - r; }
    return dv(p1) === Number(d.charAt(12)) && dv(p2) === Number(d.charAt(13));
  }
  /* CPF (11) ou CNPJ (14), pelos dígitos verificadores */
  function docValido(v) { var d = digitos(v); return d.length === 11 ? cpfOk(d) : d.length === 14 ? cnpjOk(d) : false; }
  function docFormatado(v) {
    var d = digitos(v);
    if (d.length === 11) return d.slice(0, 3) + "." + d.slice(3, 6) + "." + d.slice(6, 9) + "-" + d.slice(9);
    if (d.length === 14) return d.slice(0, 2) + "." + d.slice(2, 5) + "." + d.slice(5, 8) + "/" + d.slice(8, 12) + "-" + d.slice(12);
    return d;
  }
  /* RENAVAM: 11 dígitos (o antigo, de 9, com zeros à esquerda); dígito = (soma dos 10 primeiros × 3,2,9,8,7,6,5,4,3,2) × 10 mod 11, 10 vira 0 */
  /* mais de 11 dígitos não é cortado: fica como veio (até 20) e a validação recusa */
  function renavamNormal(v) { var d = digitos(v); return d.length === 9 || d.length === 10 ? ("00" + d).slice(-11) : d.slice(0, 20); }
  function renavamValido(v) {
    var d = renavamNormal(v);
    if (d.length !== 11) return false;
    var pesos = [3, 2, 9, 8, 7, 6, 5, 4, 3, 2], s = 0;
    for (var i = 0; i < 10; i++) s += Number(d.charAt(i)) * pesos[i];
    return (s * 10) % 11 % 10 === Number(d.charAt(10));
  }
  /* placa e chassi: maiúsculas, sem traço/espaço; o excesso NÃO é cortado (fica até 10/25 e a validação recusa) */
  function placaNormal(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 10); }
  function placaValida(v) { return RE_PLACA.test(placaNormal(v)); }
  function chassiNormal(v) { return String(v || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 25); }
  function chassiValido(v) { return RE_CHASSI.test(chassiNormal(v)); }
  function inteiro(v) { var d = digitos(v); return d ? Number(d) : null; }
  /* bem de fora (tela ou Notion) → limpo; só os campos do tipo; null se não veio nada */
  function normalizarBem(b) {
    if (!b || typeof b !== "object") return null;
    var tipo = String(b.tipo || "");
    if (!TIPOS_BEM.hasOwnProperty(tipo)) return { tipo: so(tipo, 20) };
    var o = { tipo: tipo };
    if (tipo === "veiculo") {
      o.marca = so(b.marca, 40); o.modelo = so(b.modelo, 60);
      o.anoFab = inteiro(String(b.anoFab || "").slice(0, 4)) || 0; o.anoModelo = inteiro(String(b.anoModelo || "").slice(0, 4)) || 0;
      o.cor = so(b.cor, 30); o.placa = placaNormal(b.placa); o.renavam = renavamNormal(b.renavam); o.chassi = chassiNormal(b.chassi);
      /* dono 03/11: sem quilometragem — o km de um bem gravado antes é ignorado */
      o.propNome = so(b.propNome, 120); o.propDoc = digitos(b.propDoc).slice(0, 14);
      o.situacao = b.situacao === "quitado" || b.situacao === "alienado" ? b.situacao : "";
      if (o.situacao === "alienado") {
        o.credor = so(b.credor, 120);
        o.saldo = Math.round((Number(b.saldo) || 0) * 100) / 100;
        o.quitaPor = so(b.quitaPor, 120) || QUITA_PADRAO;
      }
      o.obs = so(b.obs, 300);
    } else if (tipo === "imovel") {
      o.endereco = so(b.endereco, 300); o.matricula = so(b.matricula, 40); o.cartorio = so(b.cartorio, 120);
      o.propNome = so(b.propNome, 120); o.propDoc = digitos(b.propDoc).slice(0, 14); o.onus = so(b.onus, 300) || "nenhum";
    } else {
      o.descricao = so(b.descricao, 600);
    }
    return o;
  }
  /* o que falta ou está errado no bem (já normalizado): [texto curto] */
  function faltasBem(b) {
    if (!b || !TIPOS_BEM.hasOwnProperty(b.tipo)) return ["escolha o tipo do bem (veículo, imóvel ou outro)"];
    var f = [];
    function prop() {
      if (!b.propNome) f.push("nome do proprietário atual");
      if (!b.propDoc) f.push("CPF ou CNPJ do proprietário");
      else if (!docValido(b.propDoc)) f.push("CPF ou CNPJ do proprietário inválido");
    }
    if (b.tipo === "veiculo") {
      var hoje = new Date().getFullYear();
      if (!b.marca) f.push("marca");
      if (!b.modelo) f.push("modelo");
      if (!b.anoFab) f.push("ano de fabricação");
      else if (b.anoFab < 1950 || b.anoFab > hoje + 1) f.push("ano de fabricação inválido");
      if (!b.anoModelo) f.push("ano do modelo");
      else if (b.anoFab && (b.anoModelo < b.anoFab || b.anoModelo > b.anoFab + 1)) f.push("ano do modelo: o de fabricação ou o seguinte");
      if (!b.cor) f.push("cor");
      if (!b.placa) f.push("placa");
      else if (!RE_PLACA.test(b.placa)) f.push("placa inválida (ABC1234 ou ABC1D23)");
      if (!b.renavam) f.push("RENAVAM");
      else if (!renavamValido(b.renavam)) f.push("RENAVAM inválido (11 dígitos, confira o último)");
      if (!b.chassi) f.push("chassi");
      else if (!RE_CHASSI.test(b.chassi)) f.push("chassi com 17 letras e números, sem I, O e Q");
      prop();
      if (!b.situacao) f.push("situação: quitado ou alienado/financiado");
      if (b.situacao === "alienado") {
        if (!b.credor) f.push("instituição credora");
        if (!positivo(b.saldo)) f.push("saldo devedor estimado");
      }
    } else if (b.tipo === "imovel") {
      if (b.endereco.length < 10) f.push("endereço completo do imóvel");
      if (!b.matricula) f.push("matrícula");
      if (!b.cartorio) f.push("cartório de registro de imóveis (CRI)");
      prop();
    } else if (b.descricao.length < 20) f.push("descrição detalhada do bem (no mínimo 20 letras)");
    return f;
  }
  /* o fluxo sem os dados do bem (fica o resumo em x) — para o histórico, que não guarda CPF/RENAVAM/chassi */
  function semDadosDoBem(f) {
    f = normalizar(f);
    f.linhas = f.linhas.map(function (l) {
      if (!l.b) return l;
      var x = {}; Object.keys(l).forEach(function (k) { if (k !== "b") x[k] = l[k]; }); return x;
    });
    return f;
  }
  /* resumo curto (até MAX_DESC): "Hyundai HB20 2019/2020 placa ABC1D23" — descrição da linha e comentário do Mais Controle */
  function resumoBem(b) {
    if (!b || !TIPOS_BEM.hasOwnProperty(b.tipo)) return "";
    var s = "";
    if (b.tipo === "veiculo") {
      var ano = b.anoFab ? (b.anoModelo && b.anoModelo !== b.anoFab ? b.anoFab + "/" + b.anoModelo : String(b.anoFab)) : "";
      s = [b.marca, b.modelo, ano].filter(function (x) { return x; }).join(" ") + (b.placa ? " placa " + b.placa : "");
    } else if (b.tipo === "imovel") {
      s = b.matricula || b.endereco ? "imóvel" + (b.matricula ? " matrícula " + b.matricula : "") + (b.endereco ? " (" + b.endereco + ")" : "") : "";
    } else s = b.descricao;
    s = s.replace(/\s+/g, " ").trim();
    return s.length > MAX_DESC ? s.slice(0, MAX_DESC - 1).trim() + "…" : s;
  }

  /* ---- 03/11/2026 (dono): "podia ser mais esperto e já adicionar campo para colocar o CRLV" ----
   * crlvDaLeitura: a resposta da IA (esquema "crlv" dos leitores) → os campos do veículo, já limpos e SEMPRE como texto
   * (RENAVAM, CPF/CNPJ, placa, chassi e anos nunca viram número: zero à esquerda não se perde). Valor lido que não passa na
   * regra (placa, RENAVAM, chassi, CPF/CNPJ, ano) volta VAZIO: a pessoa digita, em vez de entrar um valor errado.
   * Situação (dono, teste com CRLV-e real): OBSERVAÇÕES DO VEÍCULO só "SEM RESERVA DE DOMINIO" = quitado; qualquer outra
   * coisa (alienação, restrição, gravame, credor) = a pessoa escolhe.
   * Nunca lança: lixo vira { ok: false, erro: NAO_E_CRLV | CRLV_ILEGIVEL }. Roda no servidor (lerCrlv). */
  function textoLido(v, max) { return typeof v === "string" || (typeof v === "number" && isFinite(v)) ? so(v, max) : ""; }
  function anoLido(v) {
    var d = digitos(textoLido(v, 10));
    if (d.length !== 4) return "";
    var n = Number(d), hoje = new Date().getFullYear();
    return n >= 1950 && n <= hoje + 1 ? d : "";
  }
  /* CPF/CNPJ: como texto, só os dígitos. A IA devolveu NÚMERO (o zero da frente some): completa com zeros até 11 (CPF)
     ou 14 (CNPJ) se os dígitos verificadores conferirem. Texto curto não é completado (pode ser dígito lido a menos). */
  function docLido(v) {
    var d = digitos(textoLido(v, 30));
    if (docValido(d)) return d;
    if (typeof v === "number" && d && d.length < 14) {
      if (d.length < 11 && docValido(("00000000000" + d).slice(-11))) return ("00000000000" + d).slice(-11);
      if (docValido(("00000000000000" + d).slice(-14))) return ("00000000000000" + d).slice(-14);
    }
    return "";
  }
  /* "SEM RESERVA DE DOMÍNIO" sem olhar acento, caixa, espaço e pontuação; nada mais junto */
  function semReserva(t) {
    var s = String(t || "").normalize ? String(t || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "") : String(t || "");
    return s.toUpperCase().replace(/[^A-Z0-9]+/g, " ").trim() === "SEM RESERVA DE DOMINIO";
  }
  function crlvDaLeitura(l) {
    if (!l || typeof l !== "object" || Array.isArray(l) || l.tipo_documento !== "CRLV") return { ok: false, erro: "NAO_E_CRLV" };
    var marca = textoLido(l.marca, 40), modelo = textoLido(l.modelo, 60);
    if (!marca && /^[^/]{1,30}\/\S/.test(modelo)) {   /* "VW/GOL 1.0": o CRLV imprime MARCA/MODELO num campo só */
      marca = modelo.slice(0, modelo.indexOf("/")).trim(); modelo = modelo.slice(modelo.indexOf("/") + 1).trim();
    }
    /* RENAVAM de 9/10 dígitos (antigo, ou número sem o zero da frente) ganha zeros — só fica se o dígito conferir */
    var placa = placaNormal(textoLido(l.placa, 20)), renavam = renavamNormal(textoLido(l.renavam, 30)), chassi = chassiNormal(textoLido(l.chassi, 40));
    var obs = textoLido(l.observacoes, 300);
    var c = {
      marca: marca, modelo: modelo, anoFabricacao: anoLido(l.ano_fabricacao), anoModelo: anoLido(l.ano_modelo), cor: textoLido(l.cor, 30),
      placa: RE_PLACA.test(placa) ? placa : "", renavam: renavamValido(renavam) ? renavam : "", chassi: RE_CHASSI.test(chassi) ? chassi : "",
      proprietarioNome: textoLido(l.proprietario_nome, 120), proprietarioDoc: docLido(l.proprietario_doc),
      observacoes: obs, situacao: semReserva(obs) ? "quitado" : ""
    };
    var algum = Object.keys(c).some(function (k) { return k !== "observacoes" && k !== "situacao" && c[k] !== ""; });
    return algum ? { ok: true, crlv: c } : { ok: false, erro: "CRLV_ILEGIVEL" };
  }
  /* preencherBemCrlv: põe o que o CRLV leu SÓ nos campos vazios do bem (nunca troca o que a pessoa digitou).
   * Devolve { b: o bem novo (cópia), preenchidos: [campos], diferentes: [campos digitados que o CRLV diz diferente] }.
   * CPF/CNPJ vai formatado (000.000.000-00 / 00.000.000/0000-00). Situação: só "quitado" (CRLV sem reserva de domínio);
   * alienado, credor e saldo nunca vêm do CRLV. */
  var CRLV_PARA_BEM = [["marca", "marca"], ["modelo", "modelo"], ["anoFab", "anoFabricacao"], ["anoModelo", "anoModelo"], ["cor", "cor"],
                       ["placa", "placa"], ["renavam", "renavam"], ["chassi", "chassi"], ["propNome", "proprietarioNome"], ["propDoc", "proprietarioDoc"],
                       ["situacao", "situacao"]];
  function comparavel(campo, v) {
    var s = v === null || v === undefined ? "" : String(v);
    if (campo === "placa") return placaNormal(s);
    if (campo === "renavam") return renavamNormal(s);
    if (campo === "chassi") return chassiNormal(s);
    if (campo === "propDoc" || campo === "anoFab" || campo === "anoModelo") return digitos(s);
    return so(s, 200).toUpperCase();
  }
  function preencherBemCrlv(b, crlv) {
    var o = {}, preenchidos = [], diferentes = [];
    if (b && typeof b === "object") Object.keys(b).forEach(function (k) { o[k] = b[k]; });
    if (o.tipo !== "veiculo") o.tipo = "veiculo";
    function por(campo, valor) {
      var lido = valor === null || valor === undefined ? "" : String(valor);
      if (!lido) return;
      var atual = comparavel(campo, o[campo]);
      if (!atual || (atual === "0" && campo !== "propDoc")) { o[campo] = campo === "propDoc" ? docFormatado(lido) : lido; preenchidos.push(campo); }
      else if (atual !== comparavel(campo, lido)) diferentes.push(campo);
    }
    crlv = crlv || {};
    CRLV_PARA_BEM.forEach(function (x) { por(x[0], x[0] === "situacao" && crlv.situacao !== "quitado" ? "" : crlv[x[1]]); });
    return { b: o, preenchidos: preenchidos, diferentes: diferentes };
  }

  /* total de uma linha em centavos: (n-1) × v + última (u, se houver; senão v) */
  function totalLinhaC(l) {
    var n = l.n | 0;
    if (n <= 0) return 0;
    var u = (n > 1 && positivo(l.u)) ? l.u : l.v;
    return c(l.v) * (n - 1) + c(u);
  }
  function somaC(linhas) { return (linhas || []).reduce(function (s, l) { return s + totalLinhaC(l); }, 0); }

  /* Dado de fora (tela ou Notion) → { valor, entrega, linhas } limpo; campos estranhos somem. */
  function normalizar(o) {
    o = o || {};
    var linhas = (Array.isArray(o.linhas) ? o.linhas : []).slice(0, MAX_LINHAS + 1).map(function (l) {
      l = l || {};
      var x = { t: String(l.t || ""), v: Math.round((Number(l.v) || 0) * 100) / 100, n: parseInt(l.n, 10) || 0,
                d: String(l.d || "").slice(0, 10), i: parseInt(l.i, 10) || 1, x: String(l.x || "").replace(/\s+/g, " ").trim() };
      var u = Math.round((Number(l.u) || 0) * 100) / 100;
      if (u > 0 && x.n > 1) x.u = u;
      /* 03/11: o bem da permuta (só em linha de permuta); a descrição passa a ser o resumo dele */
      if (x.t === "permuta" && l.b) {
        x.b = normalizarBem(l.b);
        var rs = resumoBem(x.b);
        if (rs) x.x = rs;
      }
      return x;
    });
    var out = { valor: Math.round((Number(o.valor) || 0) * 100) / 100, entrega: String(o.entrega || "").slice(0, 10), linhas: linhas };
    if (isoValida(o.assinatura)) out.assinatura = o.assinatura;   /* 31/10: início dos prazos do sinal (não é gravado) */
    if (Array.isArray(o.prazosSinal) && o.prazosSinal.length === 4 && o.prazosSinal.every(isoValida)) out.prazosSinal = o.prazosSinal.slice();   /* 14/11: prazos do sinal (ato/30/60/90) da venda — não é gravado */
    if (isoValida(o.hoje)) out.hoje = o.hoje;   /* 07/11: data de hoje de quem chama (tela/servidor), para travar vencimento no passado */
    if (o.semComissao === true) out.semComissao = true;   /* 30/10: desconto "isentar a comissão" = venda direta */
    /* 27/11/2026 (dono): exceção à regra do sinal (ato/30/60/90) autorizada para ESTA venda — quem autorizou; gravado */
    var sx = String(o.sinalExcecao || "").replace(/\s+/g, " ").trim().slice(0, 120);
    if (sx) out.sinalExcecao = sx;
    /* 23/12/2026 (Morais): sinal já pago por Pix — posto só pelo servidor (o que a tela mandar é jogado fora) e gravado */
    var pg = (Array.isArray(o.pago) ? o.pago : []).filter(function (x) { return x && Number(x.v) > 0 && isoValida(x.d); })
      .map(function (x) { return { v: Math.round(Number(x.v) * 100) / 100, d: x.d }; });
    if (pg.length) out.pago = pg;
    if (o.fgtsNoSinal === true) out.fgtsNoSinal = true;   /* 09/12/2026 (Gustavo): "Usar FGTS para abater sinal" — o FGTS conta no mínimo do sinal; gravado */
    /* 14/11/2026 (dono): sinal mínimo autorizado para ESTA venda (coluna SINAL MÍNIMO AUTORIZADO; só vem na proposta, não é gravado) */
    if (Number(o.sinalMinimo) > 0) out.sinalMinimo = Math.round(Number(o.sinalMinimo) * 100) / 100;
    return out;
  }

  /* 07/11/2026 (dono): "a data de vencimento não pode ser uma data passada" e "em todos os locais, sempre que a data do
     vencimento for anterior à data atual, trava e calcula o fluxo certo". Referência = a MAIOR entre a assinatura e
     hoje (hoje só quando quem chama manda f.hoje / padrao.hoje); pré-chaves, balão e pós-chaves vencem DEPOIS dela. */
  function refVencimento(f, padrao) {
    var ass = isoValida(f && f.assinatura) ? f.assinatura : (padrao && isoValida(padrao.assinatura) ? padrao.assinatura : "");
    var hoje = isoValida(f && f.hoje) ? f.hoje : (padrao && isoValida(padrao.hoje) ? padrao.hoje : "");
    if (hoje && (!ass || hoje > ass)) return { d: hoje, de: "de hoje" };
    return { d: ass, de: ass ? "da assinatura" : "" };
  }
  /* "Corrigir datas": cada linha de pré-chaves, balão ou pós-chaves com a 1ª data na referência ou antes vai para o
     1º mês que pode, no MESMO dia. Pré-chaves e balões não passam de 30/11/2028: se a série estourar, perde as parcelas
     que não cabem e o total da linha é repartido nas que ficaram (o fluxo continua fechando com o valor da casa).
     { linhas, mudou: [índices] } ou { erro } */
  function corrigirDatas(f, padrao) {
    f = normalizar(f);
    var ref = refVencimento(f, padrao).d, mudou = [];
    if (!ref) return { erro: "Falta a data de assinatura" };
    /* 14/11/2026 (dono): o sinal vai para os prazos em ordem (ato, 30, 60, 90). Linha de sinal com mais de uma parcela
       vira uma linha por parcela, porque 30/60/90 dias não é "mesmo dia do mês seguinte". Os valores não mudam. */
    var sp = sinalNosPrazos(f, padrao ? normalizar(padrao) : null), certaDe = {};
    sp.erradas.forEach(function (e) { certaDe[e.k + ":" + e.j] = diaUtilAntes(e.certa); });
    var abertas = [], andou = [];
    f.linhas.forEach(function (l, k) {
      var n = Math.max(1, l.n | 0), tem = false;
      for (var j = 0; j < n; j++) if (certaDe[k + ":" + j]) tem = true;
      if (l.t !== "sinal" || !tem) { abertas.push(l); return; }
      for (var j2 = 0; j2 < n; j2++) {
        abertas.push({ t: "sinal", v: (j2 === n - 1 && n > 1 && positivo(l.u)) ? l.u : l.v, n: 1,
                       d: certaDe[k + ":" + j2] || maisMeses(l.d, j2 * (l.i || 1)), i: 1, x: l.x });
        andou.push(abertas.length - 1);
      }
    });
    f = { valor: f.valor, entrega: f.entrega, assinatura: f.assinatura, hoje: f.hoje, linhas: abertas };
    mudou = andou;
    var linhas = f.linhas.map(function (l, k) {
      if (!(l.t === "pre" || l.t === "balao" || l.t === "pos") || !isoValida(l.d) || l.d > ref) return l;
      var d = l.d, g = 0;
      while (d <= ref && g++ < 600) d = maisMeses(l.d, g);
      var nova = { t: l.t, v: l.v, n: l.n, d: d, i: l.i, x: l.x };
      if (l.u) nova.u = l.u;
      if (l.t !== "pos") {
        var n = Math.max(1, l.n);
        var lim = l.t === "pre" ? FIM_PARCELAS_PRE : LIMITE_PRE_CHAVES;
        while (n > 1 && maisMeses(d, (n - 1) * l.i) > lim) n--;
        if (n !== Math.max(1, l.n)) nova = comTotal({ t: l.t, n: n, d: d, i: l.i, x: l.x }, totalLinhaC(l));
      }
      mudou.push(k);
      return nova;
    });
    /* 07/11: a parte que andou não pode cair no mês da outra — a de antes encurta (o total dela não muda) */
    var enc = encaixarPre({ valor: f.valor, entrega: f.entrega, linhas: linhas }, null);
    enc.mudou.forEach(function (k) { if (mudou.indexOf(k) < 0) mudou.push(k); });
    return { linhas: enc.linhas, mudou: mudou.sort(function (a, b) { return a - b; }) };
  }

  /* ---- 07/11/2026 (dono): pré-chaves MÊS A MÊS — "se eu tenho 2 pré-chaves de 12, não pode deixar eu aumentar uma
     para 13". Uma parcela por mês, só mensais, a última até novembro/2028. ---- */
  function mesNum(iso) { var p = String(iso).split("-").map(Number); return p[0] * 12 + (p[1] - 1); }
  function mesBR(n) { return ("0" + (n % 12 + 1)).slice(-2) + "/" + Math.floor(n / 12); }
  function ultimoMesPre() { return mesNum(FIM_PARCELAS_PRE); }
  /* índices das pré-chaves mensais com data, pela 1ª data */
  function presOrdenadas(linhas) {
    return linhas.map(function (l, k) { return k; })
      .filter(function (k) { var l = linhas[k]; return l.t === "pre" && isoValida(l.d) && l.n >= 1 && (l.i || 1) === 1; })
      .sort(function (a, b) { return mesNum(linhas[a].d) - mesNum(linhas[b].d) || a - b; });
  }
  /* quantas parcelas cabem na pré-chaves k: da 1ª data dela até a véspera da próxima parte (ou novembro/2028) */
  function cabemPre(f, k) {
    var linhas = normalizar(f).linhas, l = linhas[k];
    if (!l || l.t !== "pre" || !isoValida(l.d)) return null;
    var ini = mesNum(l.d), fim = ultimoMesPre();
    presOrdenadas(linhas).forEach(function (j) { var m = mesNum(linhas[j].d); if (j !== k && m > ini && m - 1 < fim) fim = m - 1; });
    return Math.max(0, fim - ini + 1);
  }
  /* Encaixa as partes da pré-chaves mês a mês (o total de cada linha não muda; o centavo vai na última parcela).
     fixo = índice da linha que a pessoa mexeu: ela fica como está; as partes DEPOIS dela começam no mês seguinte ao fim
     dela e encurtam até caber em novembro/2028; as de ANTES encurtam para terminar antes dela. Sem fixo: cada parte encurta
     para não chegar na próxima nem passar de novembro/2028. { linhas, mudou: [índices] } */
  function encaixarPre(f, fixo) {
    f = normalizar(f);
    var linhas = f.linhas.slice(), mudou = [], ord = presOrdenadas(linhas), fim = ultimoMesPre();
    function marca(k) { if (mudou.indexOf(k) < 0) mudou.push(k); }
    function encurtar(k, n) {
      var l = linhas[k]; n = Math.max(1, n);
      if (n >= l.n) return;
      linhas[k] = comTotal({ t: l.t, n: n, d: l.d, i: 1, x: l.x }, totalLinhaC(l)); marca(k);
    }
    function mover(k, mes) {
      var l = linhas[k], delta = mes - mesNum(l.d);
      if (delta <= 0) return;
      var nova = { t: l.t, v: l.v, n: l.n, d: maisMeses(l.d, delta), i: 1, x: l.x };
      if (l.u) nova.u = l.u;
      linhas[k] = nova; marca(k);
    }
    var pf = fixo === null || fixo === undefined ? -1 : ord.indexOf(Number(fixo));
    if (pf >= 0) {
      for (var a = pf + 1; a < ord.length; a++) {
        var ant = linhas[ord[a - 1]];
        mover(ord[a], mesNum(ant.d) + ant.n);
        var la = linhas[ord[a]], prox = a + 1 < ord.length ? Math.min(mesNum(linhas[ord[a + 1]].d) - 1, fim) : fim;
        encurtar(ord[a], prox - mesNum(la.d) + 1);
      }
      for (var b = pf - 1; b >= 0; b--) {
        var lb = linhas[ord[b]], seg = mesNum(linhas[ord[b + 1]].d);
        if (mesNum(lb.d) + lb.n > seg) encurtar(ord[b], seg - mesNum(lb.d));
      }
    } else {
      ord.forEach(function (k, a) {
        var l = linhas[k], teto = a + 1 < ord.length ? Math.min(mesNum(linhas[ord[a + 1]].d) - 1, fim) : fim;
        if (mesNum(l.d) + l.n - 1 > teto) encurtar(k, teto - mesNum(l.d) + 1);
      });
    }
    /* 08/11/2026 (dono, bug: 1ª parte 12/2026–10/2027 e 2ª a partir de 12/2027 deixavam 11/2027 sem parcela):
       "a primeira parcela da segunda parte tem de ser o mês seguinte da última parcela da primeira" — mês vazio ENTRE
       duas partes: a parte de DEPOIS volta para o mês seguinte ao fim da de antes e mantém o último mês dela (ganha
       parcelas; o total não muda, cada parcela baixa). Se a de depois é a que a pessoa mexeu (fixo), a de antes estica. */
    ord.forEach(function (k, a) {
      if (a + 1 >= ord.length) return;
      var l = linhas[k], kp = ord[a + 1], lp = linhas[kp];
      var fimAnt = mesNum(l.d) + l.n - 1, iniProx = mesNum(lp.d);
      if (iniProx <= fimAnt + 1) return;
      if (kp !== Number(fixo)) {
        var volta = iniProx - (fimAnt + 1), fimProx = Math.min(mesNum(lp.d) + lp.n - 1, fim);
        var n2 = fimProx - (fimAnt + 1) + 1;
        if (n2 >= 1 && totalLinhaC(lp) >= n2) {
          linhas[kp] = comTotal({ t: lp.t, n: n2, d: maisMeses(lp.d, -volta), i: 1, x: lp.x }, totalLinhaC(lp)); marca(kp);
        }
      } else if (k !== Number(fixo)) {
        var n = Math.min(iniProx - 1, fim) - mesNum(l.d) + 1;
        if (n > l.n && totalLinhaC(l) >= n) { linhas[k] = comTotal({ t: l.t, n: n, d: l.d, i: 1, x: l.x }, totalLinhaC(l)); marca(k); }
      }
    });
    return { linhas: linhas, mudou: mudou.sort(function (x, y) { return x - y; }) };
  }

  /* 25/11/2026 (Gustavo, financeiro): "quando eu ajustar uma data de vcto pra frente, calcule a quantidade de meses até a
     parcela final padrão e ajuste a quantidade de meses, já ajustando o valor da parcela". A pré-chaves k ainda com a
     data ANTIGA em f; novaData = a 1ª data nova. A última parcela fica no mesmo mês de antes (ex.: a 1ª parte termina em
     11/2027), a quantidade vira os meses da data nova até ela e o total da linha não muda (cada parcela sobe ou baixa;
     o centavo vai na última). Vale também para trás (mais parcelas, cada uma menor). Data nova depois do último mês, ou
     linha que não é mensal: só a data muda, como antes. Depois encaixa as outras partes (encaixarPre com a linha fixa).
     { linhas, mudou: [índices], n: quantidade nova } */
  function novaDataPre(f, k, novaData) {
    f = normalizar(f);
    var linhas = f.linhas.slice(), l = linhas[k];
    if (!l) return { linhas: linhas, mudou: [], n: 0 };
    var nova = { t: l.t, v: l.v, n: l.n, d: String(novaData || "").slice(0, 10), i: l.i, x: l.x };
    if (l.u) nova.u = l.u;
    if (l.b) nova.b = l.b;
    if (l.t === "pre" && isoValida(l.d) && isoValida(nova.d) && (l.i || 1) === 1 && l.n >= 1) {
      var fimMes = mesNum(l.d) + l.n - 1, n = fimMes - mesNum(nova.d) + 1;
      if (n >= 1 && n !== l.n && totalLinhaC(l) >= 100 * n) nova = comTotal({ t: l.t, n: n, d: nova.d, i: 1, x: l.x }, totalLinhaC(l));
    }
    linhas[k] = nova;
    var mudou = [];
    if (l.t === "pre") {
      var en = encaixarPre({ valor: f.valor, entrega: f.entrega, linhas: linhas }, k);
      linhas = en.linhas; mudou = en.mudou.filter(function (j) { return j !== k; });
    }
    return { linhas: linhas, mudou: mudou, n: linhas[k].n };
  }

  /* 25/11/2026 (Gustavo, financeiro): "subir um pdf e ele alterar o fluxo de acordo com o pdf (podemos gerar mais de um e
     o cliente decidir qual ele quer)". O PDF do Fluxo personalizado leva no rodapé um código com as linhas do fluxo:
     [[FXP1:<base64url de JSON>:FXP1]]. Ler o texto de um PDF e remontar a tabela não é confiável; o código é exato.
     O leitor junta o texto do PDF inteiro e tira os espaços/quebras de linha entre as marcas (base64url não tem espaço). */
  var COD_INI = "[[FXP1:", COD_FIM = ":FXP1]]";
  function b64(txt) {
    var bin = unescape(encodeURIComponent(txt));
    var s = typeof btoa === "function" ? btoa(bin) : Buffer.from(bin, "binary").toString("base64");
    return s.replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function deB64(s) {
    s = String(s).replace(/-/g, "+").replace(/_/g, "/");
    while (s.length % 4) s += "=";
    var bin = typeof atob === "function" ? atob(s) : Buffer.from(s, "base64").toString("binary");
    return decodeURIComponent(escape(bin));
  }
  /* f = { valor, entrega, linhas }; extra = { unidade, gerado (AAAA-MM-DD) } → o código para imprimir */
  function codigoFluxo(f, extra) {
    f = normalizar(f); extra = extra || {};
    var o = { u: String(extra.unidade || "").slice(0, 20), g: isoValida(extra.gerado) ? extra.gerado : "", v: f.valor, e: f.entrega,
              L: f.linhas.map(function (l) { var a = [l.t, l.v, l.n, l.d, l.i, l.x || ""]; if (l.u) a.push(l.u); return a; }) };
    return COD_INI + b64(JSON.stringify(o)) + COD_FIM;
  }
  /* texto do PDF → { unidade, gerado, valor, entrega, linhas } ou { erro }. Com mais de um código, vale o primeiro. */
  function lerCodigoFluxo(texto) {
    var t = String(texto || "").replace(/\s+/g, ""), a = t.indexOf(COD_INI);   /* a quebra de linha pode cair dentro da marca */
    if (a < 0) return { erro: "Este PDF não tem o código do fluxo. Use o PDF do Fluxo personalizado gerado a partir de hoje (25/11/2026)." };
    var b = t.indexOf(COD_FIM, a + COD_INI.length);
    if (b < 0) return { erro: "O código do fluxo está cortado neste PDF — gere o PDF de novo." };
    var o;
    try { o = JSON.parse(deB64(t.slice(a + COD_INI.length, b))); }
    catch (e) { return { erro: "Não consegui ler o código do fluxo deste PDF — gere o PDF de novo." }; }
    if (!o || !Array.isArray(o.L) || !o.L.length) return { erro: "O código do fluxo deste PDF está vazio." };
    var f = normalizar({ valor: o.v, entrega: o.e, linhas: o.L.map(function (a) {
      return Array.isArray(a) ? { t: a[0], v: a[1], n: a[2], d: a[3], i: a[4], x: a[5], u: a[6] } : {};
    }) });
    if (f.linhas.some(function (l) { return !TIPOS[l.t]; })) return { erro: "O código do fluxo deste PDF tem um tipo de linha desconhecido." };
    return { unidade: String(o.u || ""), gerado: isoValida(o.g) ? o.g : "", valor: f.valor, entrega: f.entrega, linhas: f.linhas };
  }

  /* { ok, diferenca, erros: [texto], porLinha: { índice: [texto] }, avisos: [texto] } — diferenca = valor − soma
     (positivo = falta). Regra do dono: só a CONTA trava (e linha sem valor/data/tipo); data fora da entrega é AVISO. */
  /* anterior (03/11) = o fluxo gravado antes (FLUXO PERSONALIZADO): a permuta antiga, só com a descrição, continua
     valendo se a linha não mudou. porBem: { índice: [o que falta no bem] }; errosBem: os textos desses erros (também em
     erros) — a tela não trava o botão Salvar por eles: ao salvar, abre o formulário do bem. */
  function validar(f, padrao, anterior) {
    f = normalizar(f);
    /* 23/12/2026 (Morais): a linha do sinal que já foi paga (mesmo valor e data) pode estar no passado e não conta nas 4 */
    var abertos = ((padrao && padrao.pago) || f.pago || []).slice(), pagas = {}, nPagas = 0;
    f.linhas.forEach(function (l, k) {
      if (l.t !== "sinal" || l.n !== 1) return;
      for (var i = 0; i < abertos.length; i++)
        if (c(abertos[i].v) === c(l.v) && abertos[i].d === l.d) { abertos.splice(i, 1); pagas[k] = true; nPagas++; return; }
    });
    var nSinais = f.linhas.reduce(function (s, l) { return s + (l.t === "sinal" ? Math.max(0, l.n) : 0); }, 0);
    var erros = [], porLinha = {}, avisos = [], porBem = {}, errosBem = [];
    var antigas = {};
    (anterior ? normalizar(anterior).linhas : []).forEach(function (l) {
      /* multiconjunto: cada permuta gravada libera UMA linha igual (duas cópias de uma antiga = a 2ª pede o bem) */
      if (l.t === "permuta" && !l.b && l.x) { var ch = [c(l.v), l.n, l.d, l.i, l.x].join("|"); antigas[ch] = (antigas[ch] || 0) + 1; }
    });
    function erroBem(k, faltas, msg) {
      porBem[k] = faltas;
      var t = "Linha " + (k + 1) + ": " + msg;
      erros.push(t); errosBem.push(t);
    }
    function erroLinha(k, msg) { (porLinha[k] = porLinha[k] || []).push(msg); erros.push("Linha " + (k + 1) + ": " + msg); }
    if (!positivo(f.valor)) erros.push("Falta o valor da casa");
    if (!f.linhas.length) erros.push("O fluxo não tem nenhuma linha");
    if (f.linhas.length > MAX_LINHAS) erros.push("No máximo " + MAX_LINHAS + " linhas");
    var entrega = isoValida(f.entrega) ? f.entrega : "";
    /* 07/11/2026 (dono): "a data de vencimento não pode ser uma data passada" — pré-chaves, balão e pós-chaves
       vencem DEPOIS da assinatura (o sinal tem a regra própria do ato/30/60/90) */
    var assV = refVencimento(f, padrao), hojeV = isoValida(f.hoje) ? f.hoje : (padrao && isoValida(padrao.hoje) ? padrao.hoje : "");
    f.linhas.slice(0, MAX_LINHAS).forEach(function (l, k) {
      var tp = TIPOS[l.t];
      if (!tp) { erroLinha(k, "tipo inválido"); return; }
      if (!positivo(l.v)) erroLinha(k, "valor tem de ser maior que zero");
      if (l.n < 1 || l.n > MAX_N) erroLinha(k, "quantidade de 1 a " + MAX_N);
      if (l.i < 1 || l.i > MAX_INTERVALO) erroLinha(k, "intervalo de 1 a " + MAX_INTERVALO + " meses");
      if (l.x.length > MAX_DESC) erroLinha(k, "descrição com até " + MAX_DESC + " caracteres");
      if (l.t === "permuta") {
        if (l.b) {
          var fb = faltasBem(l.b);
          if (fb.length) erroBem(k, fb, "dados da permuta incompletos — " + fb.slice(0, 4).join(", ") + (fb.length > 4 ? "…" : ""));
        } else if (antigas[[c(l.v), l.n, l.d, l.i, l.x].join("|")] > 0) {
          antigas[[c(l.v), l.n, l.d, l.i, l.x].join("|")]--;   /* fluxo antigo, linha igual à gravada: segue só com a descrição */
        } else erroBem(k, ["tipo do bem e os dados dele"], "faltam os dados do bem da permuta (veículo, imóvel ou outro)");
      }
      if (!isoValida(l.d)) { if (!tp.terceiro) erroLinha(k, "falta a 1ª data"); return; }
      var ultima = maisMeses(l.d, (Math.max(1, l.n) - 1) * l.i);
      if (assV.d && (l.t === "pre" || l.t === "balao" || l.t === "pos") && l.d <= assV.d)
        erroLinha(k, tp.nome.toLowerCase() + " vence em " + dataBR(l.d) + ": tem de vencer depois " + assV.de + " (" + dataBR(assV.d) + ") — use Corrigir datas");
      /* 07/11 (dono): "sempre que a data do vencimento for anterior à data atual, trava" — o sinal também (a pré-reserva já paga não) */
      if (hojeV && (l.t === "sinal" || l.t === "entrada") && l.d < hojeV && !pagas[k])
        erroLinha(k, tp.nome.toLowerCase() + " vence em " + dataBR(l.d) + ", antes de hoje — atualize a data de assinatura");
      /* 31/10/2026 (dono): pré-chaves e balões terminam SEMPRE até 30/11/2028 — passar disso trava */
      if (l.t === "pre" && l.i !== 1) erroLinha(k, "pré-chaves só mensais (intervalo 1): uma parcela por mês");
      else if (l.t === "pre" && ultima > FIM_PARCELAS_PRE)
        erroLinha(k, "pré-chaves vence em " + dataBR(ultima) + ": as parcelas terminam até novembro/2028 — a partir de " +
          mesBR(mesNum(l.d)) + " cabem " + Math.max(0, ultimoMesPre() - mesNum(l.d) + 1));
      else if (l.t === "balao" && ultima > LIMITE_PRE_CHAVES)
        erroLinha(k, tp.nome.toLowerCase() + " vence em " + dataBR(ultima) + ": pré-chaves e balões terminam até " + dataBR(LIMITE_PRE_CHAVES));
      if (entrega && (l.t === "pre" || l.t === "balao") && ultima > entrega)
        avisos.push("Linha " + (k + 1) + ": " + tp.nome.toLowerCase() + " vence depois da entrega das chaves (" + dataBR(ultima) + ")");
      if (entrega && l.t === "pos" && l.d <= entrega) avisos.push("Linha " + (k + 1) + ": pós-chaves vence antes da entrega das chaves");
    });
    /* 14/11/2026 (dono): sinal sempre 0+30+60+90, sem pular prazo (duas parcelas = ato + 30) */
    var sp = sinalNosPrazos(f, padrao ? normalizar(padrao) : null);
    sp.erradas.forEach(function (e) {
      /* 27/11/2026 (dono): exceção autorizada para esta venda — o prazo do sinal vira aviso, não trava */
      if (f.sinalExcecao) { avisos.push("Linha " + (e.k + 1) + ": sinal vence em " + dataBR(e.d) + " fora do ato + 30 + 60 + 90 — exceção autorizada: " + f.sinalExcecao); return; }
      erroLinha(e.k, "sinal vence em " + dataBR(e.d) + ": o sinal é ato + 30 + 60 + 90 dias, sem pular prazo — esta parcela vence em " + dataBR(e.certa) + " — use Corrigir datas");
    });
    /* 08/12/2026 (financeiro, un45: sinal 0/30/60/90/120 de 2 mil, "é exceção, pode fazer"): com a exceção autorizada,
       a 5ª parcela em diante também vira aviso — sem exceção, continua no máximo 4 */
    if (sp.demais && !(nPagas && nSinais - nPagas <= 4)) {
      if (f.sinalExcecao) avisos.push("O sinal passa de 4 parcelas — exceção autorizada: " + f.sinalExcecao);
      else erros.push("O sinal vai em no máximo 4 parcelas (ato, 30, 60 e 90 dias)");
    }
    /* 07/11/2026 (dono): uma parcela pré-chaves por mês e um balão por mês.
       08/11/2026 (dono, duas partes de 11 deixavam um mês sem parcela): mês sem parcela no meio não salva mais */
    var ocup = {}, bal = {}, minM = null, maxM = null;
    f.linhas.slice(0, MAX_LINHAS).forEach(function (l, k) {
      if (!isoValida(l.d)) return;
      if (l.t === "pre" && l.i === 1) {
        for (var q = 0; q < Math.max(1, l.n); q++) {
          var m = mesNum(l.d) + q;
          if (ocup[m] !== undefined && ocup[m] !== k) {
            erroLinha(k, "já tem parcela pré-chaves em " + mesBR(m) + " (linha " + (ocup[m] + 1) + ") — uma por mês: use Encaixar as pré-chaves");
            break;
          }
          ocup[m] = k;
          if (minM === null || m < minM) minM = m;
          if (maxM === null || m > maxM) maxM = m;
        }
      }
      if (l.t === "balao") {
        var mb = mesNum(l.d);
        if (bal[mb] !== undefined) erroLinha(k, "já tem balão em " + mesBR(mb) + " (linha " + (bal[mb] + 1) + ") — um balão por mês");
        else bal[mb] = k;
      }
    });
    if (minM !== null) {
      var buracos = [];
      for (var mm = minM; mm <= maxM; mm++) if (ocup[mm] === undefined) buracos.push(mesBR(mm));
      if (buracos.length) erros.push("pré-chaves sem parcela em " + buracos.slice(0, 4).join(", ") + (buracos.length > 4 ? "…" : "") + " — não pode ficar mês sem parcela: use Encaixar as pré-chaves");
    }
    /* regras que dependem da proposta (dono 29/10): financiamento/FGTS/subsídio iguais aos da proposta; pós-chaves com
       0, 12 ou 24 no total (o prazo pode mudar — 31/10), parcela até o teto e sem começar antes da proposta */
    if (padrao) {
      padrao = normalizar(padrao);
      /* 05/11/2026 (dono): "alguns preferem reduzir o valor a financiar (nunca pode ser maior que o valor da carta de
         aprovação)" — o financiamento pode BAIXAR (> 0 e até o da proposta = VALOR DO CRÉDITO, a carta), na mesma
         quantidade de linhas; reserva, FGTS e subsídio continuam iguais aos da proposta */
      var fixos = function (ls) {
        return ls.filter(function (l) { return TIPOS[l.t] && TIPOS[l.t].fixo && l.t !== "fin"; })
          .map(function (l) { return l.t + ":" + totalLinhaC(l); }).sort().join("|");
      };
      var nFin = function (ls) { return ls.filter(function (l) { return l.t === "fin"; }).length; };
      if (fixos(f.linhas) !== fixos(padrao.linhas) || nFin(f.linhas.slice(0, MAX_LINHAS)) !== nFin(padrao.linhas))
        erros.push("Reserva paga, financiamento, FGTS e subsídio não mudam — ficam como na proposta" +
          (nFin(padrao.linhas) ? " (o financiamento só pode baixar o valor)" : ""));
      else {
        var carta = tetoFinanciamento(padrao), finF = 0, kFin = -1;
        f.linhas.slice(0, MAX_LINHAS).forEach(function (l, k) { if (l.t === "fin") { finF += totalLinhaC(l); if (kFin < 0) kFin = k; } });
        if (finF > c(carta)) {
          var mc = "O financiamento não pode passar do valor aprovado na carta: " + moeda(carta);
          (porLinha[kFin] = porLinha[kFin] || []).push(mc); erros.push(mc);
        }
      }
      /* 31/10 (dono): com pré-reserva, o restante do sinal se divide livre, mas só nos prazos do sinal (ato/30/60/90,
         no máximo 4 parcelas até 3 meses da assinatura) e sem baixar o sinal da proposta (o mínimo de hoje) */
      var temPR = padrao.linhas.some(function (l) { return l.t === "prereserva"; });
      if (temPR) {
        var sinaisP = padrao.linhas.filter(function (l) { return l.t === "sinal" && isoValida(l.d); }).map(function (l) { return l.d; }).sort();
        var ass = padrao.assinatura || sinaisP[0] || "", limite = ass ? maisMeses(ass, 3) : "";
        var totSinal = function (ls) { return ls.reduce(function (s, l) { return s + (l.t === "sinal" || l.t === "prereserva" || l.t === "permuta" ? totalLinhaC(l) : 0); }, 0); }; /* 03/11 (dono): "o carro entra como sinal/entrada" */
        var nSinal = 0;
        f.linhas.slice(0, MAX_LINHAS).forEach(function (l, k) {
          if (l.t !== "sinal") return;
          nSinal += Math.max(0, l.n);
          var ult = isoValida(l.d) ? maisMeses(l.d, (Math.max(1, l.n) - 1) * l.i) : "";
          if (ass && isoValida(l.d) && (l.d < ass || ult > limite) && !(f.sinalExcecao && l.d >= ass) && !pagas[k])
            erroLinha(k, "sinal só nos prazos do sinal: de " + dataBR(ass) + " a " + dataBR(limite) + " (ato, 30, 60 e 90 dias)");
        });
        if (nSinal - nPagas > 4 && !f.sinalExcecao) erros.push("O restante do sinal vai em no máximo 4 parcelas (ato, 30, 60 e 90 dias)");
      }
      /* 08/11/2026 (dono): "o sinal sempre tem que ser >= que o mínimo" — o mínimo é o da casa de agora (unidade 13, que veio
         da 11, mais cara: 10 mil), com ou sem reserva paga; o sinal da proposta não entra na conta */
      var pisoSinal = c(sinalMinimoCasa(f, padrao));
      var sinalAgora = sinalComC(f, false), comFgts = sinalComC(f, true);
      if ((f.fgtsNoSinal ? comFgts : sinalAgora) < pisoSinal)
        erros.push("O sinal (com a reserva e a permuta" + (f.fgtsNoSinal ? " e o FGTS" : "") + ") não pode ficar abaixo do mínimo: " + moeda(pisoSinal / 100) +
          (!f.fgtsNoSinal && comFgts > sinalAgora && comFgts >= pisoSinal ? " — ou marque Usar FGTS para abater o sinal" : ""));
      var qtd = function (ls) { return ls.reduce(function (s, l) { return s + (l.t === "pos" ? Math.max(0, l.n) : 0); }, 0); };
      /* 31/10/2026 (dono): o prazo pode mudar no Alterar fluxo (cliente de 24x para 36x) — pós-chaves só 0, 12 ou 24
         parcelas; a comissão e o fiador seguem o prazo novo (ContratoVenda.planoDoFluxo / comPosChaves, PR #35) */
      var qP = qtd(padrao.linhas), q = qtd(f.linhas), pN = prazoDasLinhas(f.linhas), pP = prazoDasLinhas(padrao.linhas);
      if (pN === null) erros.push("Pós-chaves: só 0, 12 ou 24 parcelas no total (prazo de 24, 36 ou 48 meses) — hoje " + q);
      else if (pN !== pP && pP !== null)
        avisos.push("prazo da entrada muda de " + pP + "x para " + pN + "x — a comissão segue o prazo novo" + (!qP && q ? " e a venda passa a ter fiador" : ""));
      var tetoPos = tetoPosCasa(f.valor), iniPos = "";
      padrao.linhas.forEach(function (l) {
        if (l.t !== "pos") return;
        tetoPos = Math.max(tetoPos, l.v, l.u || 0);
        if (isoValida(l.d) && (!iniPos || l.d < iniPos)) iniPos = l.d;
      });
      f.linhas.slice(0, MAX_LINHAS).forEach(function (l, k) {
        if (l.t !== "pos") return;
        if (c(l.v) > c(tetoPos) || c(l.u || 0) > c(tetoPos)) erroLinha(k, "parcela pós-chaves acima do teto de " + moeda(tetoPos));
        if (iniPos && isoValida(l.d) && l.d < iniPos) erroLinha(k, "pós-chaves não pode começar antes de " + dataBR(iniPos));
      });
    }
    var dif = c(f.valor) - somaC(f.linhas);
    if (dif !== 0) erros.unshift((dif > 0 ? "Faltam " : "Sobram ") + moeda(Math.abs(dif) / 100) + " para fechar com o valor da casa");
    return { ok: !erros.length, diferenca: dif / 100, erros: erros, porLinha: porLinha, avisos: avisos, porBem: porBem, errosBem: errosBem };
  }

  /* 09/12/2026 (Gustavo): o que conta como sinal no mínimo — sinal, reserva paga e permuta; com fgts = true, também o
     FGTS (só vale quando a venda marca "Usar FGTS para abater o sinal", f.fgtsNoSinal). Em centavos. */
  function sinalComC(f, fgts) {
    return f.linhas.reduce(function (s, l) {
      return s + (l.t === "sinal" || l.t === "prereserva" || l.t === "permuta" || (fgts && l.t === "fgts") ? totalLinhaC(l) : 0);
    }, 0);
  }
  function sinalCom(f) { f = normalizar(f); return sinalComC(f, !!f.fgtsNoSinal) / 100; }

  /* 05/11/2026: o financiamento aprovado na carta = o da proposta (gavetas: VALOR DO CRÉDITO); 0 sem financiamento */
  function tetoFinanciamento(padrao) {
    return somaC((padrao && Array.isArray(padrao.linhas) ? normalizar(padrao).linhas : []).filter(function (l) { return l.t === "fin"; })) / 100;
  }

  /* Atalho "Redistribuir": a linha k absorve a diferença inteira; os centavos que sobram vão na última parcela dela.
     { linhas } ou { erro }. */
  function redistribuir(f, k) {
    f = normalizar(f);
    var l = f.linhas[k];
    if (!l) return { erro: "Linha inexistente" };
    var alvo = c(f.valor) - (somaC(f.linhas) - totalLinhaC(l));
    if (alvo < Math.max(1, l.n)) return { erro: "Essa linha ficaria zerada ou negativa — ajuste outra linha" };
    var linhas = f.linhas.slice();
    linhas[k] = comTotal(l, alvo);
    return { linhas: linhas };
  }

  /* ---- 31/10/2026 (dono): trocar o prazo da entrada (24x/36x/48x) e sugerir valores enquanto monta ----
   * A conta é a do SIMULADOR (fpcGerar, Código.js): o fluxo padrão de R$ 60.200 (sinal 10.000; 12 × 860; 12 × 330;
   * balões 10.000 e 7.000; 24 × 788,33 de pós-chaves) é a régua. Com pós-chaves, a parte do meio (pré-chaves + balões)
   * encolhe para caber o pós; o que passa da régua aumenta só o meio. 10/12/2026 (r98): depois, o pós-chaves vai para a
   * proporção do preço (R$ 788,33 na casa de R$ 305 mil), o aumento sai das pré-chaves e, em 48x, a 1ª parte cai R$ 121,10.
   * Sinal, entrada à vista, permuta, financiamento, FGTS e subsídio ficam; pré-chaves, balões e pós-chaves são refeitos. */
  var PRAZOS = { 24: 0, 36: 12, 48: 24 };                       /* prazo da entrada → parcelas pós-chaves */
  var SIM_POS_UNIT = 788.3332806666667, SIM_M1 = 12 * 860, SIM_M13 = 12 * 330, SIM_B1 = 10000, SIM_B2 = 7000;
  var SIM_MEIO = SIM_B1 + SIM_B2 + SIM_M1 + SIM_M13, SIM_CHEIA = 10000 + SIM_MEIO + 24 * SIM_POS_UNIT;   /* 31.280 e 60.200 */
  /* prazo pela quantidade de pós-chaves das linhas (0/12/24 → 24/36/48); null fora disso */
  function prazoDasLinhas(linhas) {
    var n = (linhas || []).reduce(function (s, l) { return s + (l.t === "pos" ? Math.max(0, l.n | 0) : 0); }, 0);
    for (var p in PRAZOS) if (PRAZOS[p] === n) return Number(p);
    return null;
  }
  function porData(a, b) { return String(a.d || "9999").localeCompare(String(b.d || "9999")); }
  /* { linhas } ou { erro } */
  /* 1ª parcela pós-chaves (31/10/2026, teste na unidade 61: 36x → 24x → 36x mudava a data): NUNCA sai das linhas de
     agora. Se a proposta tem pós-chaves, a data da proposta; senão, o mês seguinte à entrega no dia de pagamento das
     parcelas (o da 1ª pré-chaves); e nunca antes do mês seguinte ao último balão. */
  function inicioPos(f, padrao, pres, ultBal) {
    var ini = "";
    (padrao && padrao.linhas || []).forEach(function (l) { if (l.t === "pos" && isoValida(l.d) && (!ini || l.d < ini)) ini = l.d; });
    if (ini) return ini;
    var dia = pres[0] && isoValida(pres[0].d) ? Number(pres[0].d.slice(8, 10)) : (isoValida(ultBal) ? Number(ultBal.slice(8, 10)) : 0);
    var cand = "";
    if (isoValida(f.entrega) && dia) cand = maisMeses(f.entrega.slice(0, 8) + ("0" + Math.min(dia, 28)).slice(-2), 1).slice(0, 8) + ("0" + dia).slice(-2);
    if (cand && !isoValida(cand)) cand = maisMeses(f.entrega.slice(0, 8) + "28", 1);   /* dia 29/30/31 num mês curto */
    var depoisBal = isoValida(ultBal) ? maisMeses(ultBal, 1) : "";
    if (!cand) return depoisBal;
    return depoisBal && depoisBal > cand ? depoisBal : cand;
  }
  function mudarPrazo(f, prazo, padrao) {
    f = normalizar(f);
    prazo = Number(prazo);
    if (!PRAZOS.hasOwnProperty(prazo)) return { erro: "Prazo da entrada só 24, 36 ou 48 meses" };
    var refaz = { pre: 1, balao: 1, pos: 1 }, ficam = f.linhas.filter(function (l) { return !refaz[l.t]; });
    var R = c(f.valor) - somaC(ficam);
    if (R <= 0) return { erro: "Sinal e financiamento já cobrem o valor da casa — não sobra entrada para parcelar" };
    var pres = f.linhas.filter(function (l) { return l.t === "pre"; }).sort(porData);
    var bals = f.linhas.filter(function (l) { return l.t === "balao"; }).sort(porData);
    var poss = f.linhas.filter(function (l) { return l.t === "pos"; }).sort(porData);
    var nPos = PRAZOS[prazo], basePos = nPos * SIM_POS_UNIT, baseMeio = SIM_CHEIA - 10000 - basePos, k = baseMeio / SIM_MEIO;
    var r = R / 100, g, tpos;
    if (r <= baseMeio + basePos + 0.01) { g = r / (baseMeio + basePos); tpos = basePos * g; }
    else { g = (r - basePos) / baseMeio; tpos = basePos; }
    var n1 = pres[0] && pres[0].n > 0 ? pres[0].n : 12, n2 = pres[1] && pres[1].n > 0 ? pres[1].n : 12;
    function r2(v) { return Math.round(v * 100) / 100; }
    /* 10/12/2026 (r98): pós-chaves proporcional ao preço; o aumento sai das pré-chaves; 48x: 1ª parte − R$ 121,10 */
    var t12 = SIM_M1 * k * g, t1324 = SIM_M13 * k * g, t12Antes = t12, valorCasa = c(f.valor) / 100;
    if (nPos && tpos > 0.005 && valorCasa > 0) {
      var preAntes = t12 + t1324, aum = Math.min(tpos * valorCasa / POS_REF_PRECO - tpos, preAntes), fatia1 = preAntes ? t12 / preAntes : 0;
      tpos += aum; t12 = (preAntes - aum) * fatia1; t1324 = (preAntes - aum) - t12;
    }
    if (nPos === 24 && t12Antes > 0.005) {
      var preTot = t12 + t1324;
      t12 = Math.min(preTot, Math.max(0, t12Antes / n1 - RED_1A_48) * n1); t1324 = preTot - t12;
    }
    var novas = [
      { t: "pre", v: r2(t12 / n1), n: n1, d: pres[0] ? pres[0].d : "", i: pres[0] ? pres[0].i : 1, x: pres[0] ? pres[0].x : "" },
      { t: "pre", v: r2(t1324 / n2), n: n2, d: pres[1] ? pres[1].d : "", i: pres[1] ? pres[1].i : 1, x: pres[1] ? pres[1].x : "" },
      { t: "balao", v: r2(SIM_B1 * k * g), n: 1, d: bals[0] ? bals[0].d : "", i: 1, x: bals[0] ? bals[0].x : "" },
      { t: "balao", v: r2(SIM_B2 * k * g), n: 1, d: bals[1] ? bals[1].d : "", i: 1, x: bals[1] ? bals[1].x : "" }
    ];
    if (nPos) {
      var ultBal = novas[3].d || novas[2].d;
      novas.push({ t: "pos", v: r2(tpos / nPos), n: nPos, d: inicioPos(f, padrao ? normalizar(padrao) : null, pres, ultBal), i: 1, x: "" });
    }
    /* os centavos fecham no último balão, como no simulador */
    var dif = c(f.valor) - somaC(ficam.concat(novas));
    novas[3].v = (c(novas[3].v) + dif) / 100;
    if (novas[3].v <= 0) return { erro: "Não coube o fluxo de " + prazo + "x — ajuste as linhas à mão" };
    /* a ordem da tela: o que fica, na posição de antes; pré-chaves, balões e pós-chaves no lugar do primeiro refeito */
    var linhas = [], pos = -1;
    f.linhas.forEach(function (l) { if (refaz[l.t]) { if (pos < 0) pos = linhas.length; } else linhas.push(l); });
    if (pos < 0) pos = linhas.length;
    linhas.splice.apply(linhas, [pos, 0].concat(novas));
    /* 08/11: as quantidades vêm das linhas de antes — sem mês vazio entre as partes da pré-chaves */
    return { linhas: encaixarPre({ valor: f.valor, entrega: f.entrega, linhas: linhas }, null).linhas };
  }
  /* 08/11/2026 (bug no editor da venda): o fluxo gravado antes (FLUXO PERSONALIZADO) não tinha a reserva paga e o sinal
     da proposta de hoje — "Reserva paga, financiamento, FGTS e subsídio não mudam" e "O sinal não pode ficar abaixo"
     travavam o Salvar sem jeito de consertar na tela. Traz da proposta a reserva paga, o FGTS, o subsídio e (se o de
     agora for menor) o sinal; o financiamento fica o de agora se a quantidade de linhas bate (pode ter baixado); a
     diferença vai para as pré-chaves e os balões (Distribuir). { linhas, mudou: [textos] } ou { erro }. */
  /* 08/11/2026 — sinal mínimo do fluxo padrão para a casa de agora (a conta do simulador, fpcGerar/sinalDe):
     entrada = valor − financiamento − FGTS − subsídio; até R$ 60.200 o sinal é R$ 10.000; acima, cresce na proporção. */
  function sinalMinimoCasa(f, padrao) {
    f = normalizar(f);
    /* 14/11/2026 (dono): "tá autorizado fazer com a entrada de 10.000,00" — a exceção da venda vale no lugar da conta */
    var aut = padrao ? Number(normalizar(padrao).sinalMinimo) : 0;
    if (aut > 0) return aut;
    /* com a proposta, vale o financiamento dela (a carta): reduzir o financiamento joga a diferença nas parcelas e não sobe o sinal (dono 05/11) */
    var base = padrao ? normalizar(padrao).linhas : f.linhas;
    var B0 = (c(f.valor) - somaC(base.filter(function (l) { return l.t === "fin" || l.t === "fgts" || l.t === "subsidio"; }))) / 100;
    var nPos = PRAZOS[prazoDasLinhas(f.linhas) || 48], basePos = nPos * SIM_POS_UNIT, baseMeio = SIM_CHEIA - 10000 - basePos;
    var T = Math.max(B0, 10000);
    if (T <= SIM_CHEIA + 0.01) return 10000;
    return Math.round((1000 + 9000 * (T - 1000 - basePos) / (9000 + baseMeio)) * 100) / 100;
  }
  function alinharComProposta(f, padrao) {
    f = normalizar(f);
    if (!padrao) return { erro: "Sem o fluxo da proposta" };
    var P = normalizar(padrao).linhas, L = f.linhas.slice(), mudou = [];
    var tot = function (ls, tipos) { return ls.reduce(function (s, l) { return s + (tipos.indexOf(l.t) >= 0 ? totalLinhaC(l) : 0); }, 0); };
    var de = function (ls, tipos) { return ls.filter(function (l) { return tipos.indexOf(l.t) >= 0; }); };
    function trocar(tipos, rotulo) {
      var novas = de(P, tipos).map(function (l) { return JSON.parse(JSON.stringify(l)); }), pos = -1, fica = [];
      L.forEach(function (l) { if (tipos.indexOf(l.t) >= 0) { if (pos < 0) pos = fica.length; } else fica.push(l); });
      if (pos < 0) pos = 0;
      fica.splice.apply(fica, [pos, 0].concat(novas));
      L = fica; mudou.push(rotulo);
    }
    /* a reserva paga entrou antes como 1ª parcela do sinal (mesmo valor): vira a linha da reserva, sem contar duas vezes */
    var prP = tot(P, ["prereserva"]);
    if (prP && !de(L, ["prereserva"]).length) {
      var kS = L.findIndex(function (l) { return l.t === "sinal" && totalLinhaC(l) === prP; });
      if (kS >= 0) L.splice(kS, 1);
    }
    ["prereserva", "fgts", "subsidio"].forEach(function (t) {
      var a = de(L, [t]).map(function (l) { return totalLinhaC(l); }).sort().join("|"), b = de(P, [t]).map(function (l) { return totalLinhaC(l); }).sort().join("|");
      if (a !== b) trocar([t], { prereserva: "reserva paga", fgts: "FGTS", subsidio: "subsídio" }[t]);
    });
    if (de(L, ["fin"]).length !== de(P, ["fin"]).length || tot(L, ["fin"]) > tot(P, ["fin"])) trocar(["fin"], "financiamento");
    var sinaisAgora = tot(L, f.fgtsNoSinal ? ["sinal", "prereserva", "permuta", "fgts"] : ["sinal", "prereserva", "permuta"]),
        sinaisProp = c(sinalMinimoCasa({ valor: f.valor, entrega: f.entrega, linhas: L }, padrao));   /* 08/11 (dono): o mínimo da casa de agora */
    if (sinaisAgora < sinaisProp) {
      /* o sinal da proposta, menos a reserva paga (que já entrou acima); a permuta de agora fica e abate */
      var falta = sinaisProp - tot(L, ["prereserva", "permuta"]), sinaisP = de(P, ["sinal"]);
      var base = tot(sinaisP, ["sinal"]);
      L = L.filter(function (l) { return l.t !== "sinal"; });
      var pos = L.findIndex(function (l) { return l.t !== "prereserva"; }); if (pos < 0) pos = L.length;
      var novas = [], dado = 0;
      sinaisP.forEach(function (l, j) {
        var alvo = j === sinaisP.length - 1 ? falta - dado : Math.round(falta * totalLinhaC(l) / (base || 1));
        dado += alvo; if (alvo > 0) novas.push(comTotal(l, alvo));
      });
      L.splice.apply(L, [pos, 0].concat(novas));
      mudou.push("sinal");
    }
    if (!mudou.length) return { linhas: f.linhas, mudou: [] };
    var ds = distribuir({ valor: f.valor, entrega: f.entrega, linhas: L });
    if (ds.erro) return { erro: "Trouxe " + mudou.join(", ") + " da proposta, mas: " + ds.erro };
    return { linhas: ds.linhas, mudou: mudou };
  }
  /* 08/11/2026 (dono): "perguntar se já foi pago e, se sim, ignorar a data do sinal" (unidade 13: tiveram de mudar a data
     do sinal porque travava). A reserva continua sendo parte do sinal: o valor pago vira a linha da reserva, que não trava
     por data, e é descontado das outras parcelas do sinal, da mais antiga para a mais nova. O que ainda vai ser pago segue
     a data que está no fluxo; se ela for anterior a hoje, o validar trava ("só não pode ter data anterior à data atual").
     O total do fluxo não muda. pr = { valor, data }; ref = { assinatura, hoje } só para a devolução sem parcela de sinal.
     { linhas, mudou: [textos] } ou { erro } */
  function reservaNoFluxo(f, pr, ref) {
    f = normalizar(f);
    var pago = c(pr.valor), dPago = isoValida(pr.data) ? pr.data : "", dRef = refVencimento(ref || {}).d;
    var jaC = 0, jaD = "";
    f.linhas.forEach(function (l) { if (l.t === "prereserva") { jaC += totalLinhaC(l); jaD = l.d; } });
    var falta = pago - jaC;
    if (falta === 0 && jaD === dPago) return { linhas: f.linhas, mudou: [] };
    var sinais = [], pos = -1, fica = [];
    f.linhas.forEach(function (l) {
      if (l.t !== "sinal" && l.t !== "prereserva") { fica.push(l); return; }
      if (pos < 0) pos = fica.length;
      if (l.t === "prereserva") return;
      for (var j = 0; j < Math.max(1, l.n); j++) {
        var vC = j === l.n - 1 && l.n > 1 && positivo(l.u) ? c(l.u) : c(l.v);
        sinais.push({ t: "sinal", vC: vC, n: 1, d: isoValida(l.d) ? maisMeses(l.d, j * l.i) : l.d, i: 1, x: l.x });
      }
    });
    if (pos < 0) pos = 0;
    sinais.sort(function (a, b) { return String(a.d) < String(b.d) ? -1 : String(a.d) > String(b.d) ? 1 : 0; });
    /* reserva corrigida para menos: a diferença volta para a 1ª parcela do sinal, que mantém a data */
    /* 26/11: reserva não paga (valor 0) que tinha engolido o ato inteiro — o valor volta como o ato, na data da assinatura,
       para o sinal seguir 0+30+60+90 (somar na parcela de 30 dias quebraria a ordem) */
    var assR = ref && isoValida(ref.assinatura) ? ref.assinatura : "";
    if (falta < 0 && pago === 0 && assR && sinais.length && sinais[0].d > assR) sinais.unshift({ t: "sinal", vC: -falta, n: 1, d: assR, i: 1, x: "" });
    else if (falta < 0) { if (sinais.length) sinais[0].vC += -falta; else sinais.push({ t: "sinal", vC: -falta, n: 1, d: dRef || dPago, i: 1, x: "" }); }
    var resto = Math.max(0, falta);
    sinais = sinais.filter(function (s) {
      var usa = Math.min(resto, s.vC);
      s.vC -= usa; resto -= usa;
      return s.vC > 0;
    });
    if (resto > 0) return { erro: "A reserva paga (" + moeda(pago / 100) + ") passa do sinal do fluxo — confira o valor" };
    /* 26/11: valor 0 = reserva não paga — a linha sai e o valor volta para a 1ª parcela do sinal */
    var mudou = [pago > 0 ? "reserva de " + moeda(pago / 100) + " paga em " + dataBR(dPago) + " registrada como parte do sinal"
                          : "reserva de " + moeda(jaC / 100) + " não paga: o valor voltou para o sinal"];
    var novas = pago > 0 ? [{ t: "prereserva", v: pago / 100, n: 1, d: dPago, i: 1, x: "" }] : [];
    sinais.forEach(function (s) {
      novas.push({ t: "sinal", v: s.vC / 100, n: 1, d: s.d, i: 1, x: s.x });
    });
    fica.splice.apply(fica, [pos, 0].concat(novas));
    return { linhas: fica, mudou: mudou };
  }
  /* Sugestão "Distribuir": a diferença (falta ou sobra) vai proporcional ao total de cada pré-chaves e balão; os centavos
     no maior. Sinal, pós-chaves e o resto não mudam. { linhas } ou { erro }. */
  function distribuir(f) {
    f = normalizar(f);
    var D = c(f.valor) - somaC(f.linhas);
    if (!D) return { linhas: f.linhas };
    var alvos = [];
    f.linhas.forEach(function (l, k) { if ((l.t === "pre" || l.t === "balao") && totalLinhaC(l) > 0) alvos.push(k); });
    var base = alvos.reduce(function (s, k) { return s + totalLinhaC(f.linhas[k]); }, 0);
    if (!base) return { erro: "Não há pré-chaves nem balões para distribuir — use o ↻ de uma linha" };
    if (base + D <= 0) return { erro: "A sobra é maior que as pré-chaves e os balões juntos" };
    var add = {}, dado = 0, maior = alvos[0];
    alvos.forEach(function (k) {
      var t = totalLinhaC(f.linhas[k]);
      if (t > totalLinhaC(f.linhas[maior])) maior = k;
      add[k] = Math.trunc(D * t / base); dado += add[k];
    });
    add[maior] += D - dado;
    var linhas = f.linhas.slice(), erro = "";
    alvos.forEach(function (k) {
      var alvo = totalLinhaC(linhas[k]) + add[k];
      if (alvo < Math.max(1, linhas[k].n)) erro = "Uma linha ficaria zerada — ajuste à mão";
      else linhas[k] = comTotal(linhas[k], alvo);
    });
    return erro ? { erro: erro } : { linhas: linhas };
  }

  /* ---- 04/11/2026 (dono): "os fluxos que fazemos à mão devem seguir o princípio do simulador — tirei das primeiras
   * parcelas pré-chaves, sobe automaticamente o valor do primeiro balão, ou pelo menos um campo de sugestão" ----
   * guiar(f, travadas, padrao): a diferença (valor − soma) vai para as linhas de pré-chaves, balões e pós-chaves que NÃO
   * estão travadas (travadas = índices que a pessoa mexeu: [k] ou { k: true }), proporcional à régua do simulador:
   *   1ª pré-chaves (por data) 860 por parcela, as outras 330; 1º balão 10.000, os outros 7.000; pós-chaves 788,33.
   * Pós-chaves nunca passa do teto (o da proposta, se maior). Nenhuma linha fica abaixo de R$ 1,00 por parcela: o que não
   * cabe numa linha vai para as outras. Quantidade e datas ficam; só o valor de cada muda. Os centavos fecham no último
   * balão (como o simulador). Sinal, entrada, permuta, financiamento, FGTS, subsídio e pré-reserva nunca mudam.
   * { linhas, mudou: [k], sugestao: null } ou, quando não dá com as travas, { linhas (sem mudança), mudou: [], erro,
   * sugestao: { k: valor de cada }, sugestaoUltima: { k: última, quando diferente } } = o que cada linha precisaria (guiar sem travas), ou sugestao null se nem assim. */
  var GUIA = { pre: 1, balao: 1, pos: 1 };
  function guiar(f, travadas, padrao) {
    f = normalizar(f);
    var trava = {};
    if (Array.isArray(travadas)) travadas.forEach(function (k) { trava[Number(k)] = true; });
    else if (travadas && typeof travadas === "object") Object.keys(travadas).forEach(function (k) { if (travadas[k]) trava[Number(k)] = true; });
    var D = c(f.valor) - somaC(f.linhas);
    if (!D) return { linhas: f.linhas, mudou: [], sugestao: null };
    var teto = tetoPosCasa(f.valor);
    (padrao ? normalizar(padrao).linhas : []).forEach(function (l) { if (l.t === "pos") teto = Math.max(teto, l.v, l.u || 0); });
    /* o papel de cada linha na régua: ordem por data dentro do tipo (todas, travadas também — o papel não muda ao travar) */
    var papel = {};
    ["pre", "balao"].forEach(function (t) {
      f.linhas.map(function (l, k) { return { l: l, k: k }; }).filter(function (x) { return x.l.t === t; })
        .sort(function (a, b) { return porData(a.l, b.l) || a.k - b.k; }).forEach(function (x, j) { papel[x.k] = j; });
    });
    var itens = [];
    f.linhas.forEach(function (l, k) {
      if (!GUIA[l.t] || trava[k] || l.n < 1) return;
      var w = l.t === "pre" ? (papel[k] === 0 ? 860 : 330) * l.n : l.t === "balao" ? (papel[k] === 0 ? SIM_B1 : SIM_B2) * l.n : SIM_POS_UNIT * l.n;
      itens.push({ k: k, w: w, atual: totalLinhaC(l), min: 100 * l.n, max: l.t === "pos" ? c(teto) * l.n : Infinity, pos: l.t === "pos" });
    });
    function semJeito(msg) {
      var s = null, su = null;
      if (Object.keys(trava).length) {
        var g = guiar(f, [], padrao);
        if (g.linhas && !g.erro) {
          s = {}; su = {};
          g.mudou.forEach(function (k) { s[k] = g.linhas[k].v; if (g.linhas[k].u) su[k] = g.linhas[k].u; });
        }
      }
      /* sugestaoUltima { k: última parcela } só quando a última é diferente (os centavos) */
      return { linhas: f.linhas, mudou: [], sugestao: s, sugestaoUltima: su, erro: msg };
    }
    if (!itens.length) return semJeito(Object.keys(trava).length ? "Todas as pré-chaves, balões e pós-chaves estão travados (🔒) — destrave uma linha ou aplique a sugestão"
                                                                   : "Não há pré-chaves, balões nem pós-chaves para ajustar — ajuste à mão");
    /* proporcional ao peso; linha que bate no limite (R$ 1,00 por parcela ou o teto do pós-chaves) para ali e o resto
       volta para as outras (repete até ninguém passar) */
    var alvo = {}, ativos = itens.slice(), resto = D;
    itens.forEach(function (it) { alvo[it.k] = it.atual; });
    while (ativos.length && Math.abs(resto) > 1e-6) {
      var W = ativos.reduce(function (s, it) { return s + it.w; }, 0);
      var passou = ativos.filter(function (it) { var p = alvo[it.k] + resto * it.w / W; return p < it.min || p > it.max; });
      if (!passou.length) { ativos.forEach(function (it) { alvo[it.k] += resto * it.w / W; }); resto = 0; break; }
      passou.forEach(function (it) {
        var lim = alvo[it.k] + resto * it.w / W < it.min ? it.min : it.max;
        resto -= lim - alvo[it.k]; alvo[it.k] = lim;
      });
      ativos = ativos.filter(function (it) { return passou.indexOf(it) < 0; });
    }
    if (Math.abs(resto) >= 0.5) return semJeito(D > 0 ? "Não coube: pós-chaves já no teto e o resto travado — destrave uma linha ou aplique a sugestão"
                                                        : "Não coube: as linhas soltas chegariam a R$ 1,00 por parcela — destrave uma linha ou aplique a sugestão");
    /* centavos: pós-chaves com parcela igual (múltiplo de n, nunca acima do teto); o resto do arredondamento no último
       balão solto (senão a última pré-chaves solta) */
    var fecho = null;
    itens.forEach(function (it) {
      var l = f.linhas[it.k];
      if (it.pos) { alvo[it.k] = Math.max(it.min, Math.floor(Math.round(alvo[it.k]) / l.n) * l.n); return; }
      alvo[it.k] = Math.round(alvo[it.k]);
      var rank = (l.t === "balao" ? 2 : 1) * 1e6 + (papel[it.k] || 0);
      if (!fecho || rank >= fecho.rank) fecho = { k: it.k, rank: rank };
    });
    var linhas = f.linhas.slice(), mudou = [];
    itens.forEach(function (it) { linhas[it.k] = comTotal(f.linhas[it.k], alvo[it.k]); });
    var dif = c(f.valor) - somaC(linhas);
    if (dif) {
      var kf = fecho ? fecho.k : itens[itens.length - 1].k, lf = f.linhas[kf];
      alvo[kf] += dif;
      if (alvo[kf] < 100 * lf.n) return semJeito("Não coube nos centavos — ajuste à mão");
      linhas[kf] = comTotal(lf, alvo[kf]);
      if (lf.t === "pos" && (c(linhas[kf].v) > c(teto) || c(linhas[kf].u || 0) > c(teto))) return semJeito("Não coube no teto do pós-chaves — ajuste à mão");
    }
    itens.forEach(function (it) {
      var a = f.linhas[it.k], b = linhas[it.k];
      if (c(a.v) !== c(b.v) || c(a.u || 0) !== c(b.u || 0)) mudou.push(it.k); else linhas[it.k] = a;
    });
    return { linhas: linhas, mudou: mudou, sugestao: null };
  }

  /* ---- 30/10: desconto no "Alterar fluxo" (decisões do dono, arquivo 17 item 1) ----
   * Quem dá o desconto (FLUXO_PRECO_USUARIOS) escolhe de onde ele sai:
   *   "entrada": proporcional nas linhas da entrada (Entrada à vista, pré-chaves, balões e pós-chaves);
   *   "baloes":  dos balões primeiro, do último para o primeiro; o que sobrar sai das pré-chaves (também da última);
   *   "pre":     proporcional nas pré-chaves.
   * Sinal, financiamento, FGTS, subsídio e permuta não mudam. O valor da casa cai o mesmo tanto, então a soma continua
   * batendo ao centavo. Uma linha que o desconto zera inteira sai da lista (um balão que some, por exemplo).
   * { valor, linhas } ou { erro }. */
  var DESCONTO_DE = { entrada: ["entrada", "pre", "balao", "pos"], baloes: ["balao", "pre"], pre: ["pre"] };
  /* a linha com outro total (centavos): a cada parcela igual, o resto vai na última (como o Redistribuir) */
  function comTotal(l, alvo) {
    var n = Math.max(1, l.n), cada = Math.floor(alvo / n), resto = alvo - cada * n;
    var nova = { t: l.t, v: cada / 100, n: n, d: l.d, i: l.i, x: l.x };
    if (l.b) nova.b = l.b;
    if (resto && n > 1) nova.u = (cada + resto) / 100;
    else if (resto) nova.v = (cada + resto) / 100;
    return nova;
  }
  function aplicarDesconto(f, valorDesconto, de) {
    f = normalizar(f);
    var D = c(valorDesconto), tipos = DESCONTO_DE[de];
    if (!tipos) return { erro: "Escolha de onde sai o desconto" };
    if (D <= 0) return { erro: "Informe o desconto (maior que zero)" };
    if (D >= c(f.valor)) return { erro: "O desconto não pode ser maior que o valor da casa" };
    var alvos = [];
    f.linhas.forEach(function (l, k) { if (tipos.indexOf(l.t) >= 0 && totalLinhaC(l) > 0) alvos.push(k); });
    var cabe = alvos.reduce(function (s, k) { return s + totalLinhaC(f.linhas[k]); }, 0);
    var nomes = { entrada: "nas parcelas da entrada", baloes: "nos balões e nas pré-chaves", pre: "nas pré-chaves" }[de];
    if (D > cabe) return { erro: "O desconto (" + moeda(D / 100) + ") passa do que existe " + nomes + " (" + moeda(cabe / 100) + ")" };
    var corte = {};                                   /* índice da linha → centavos que saem dela */
    if (de === "baloes") {
      /* do último para o primeiro: balões por data (mais tarde primeiro), depois as pré-chaves também de trás para frente */
      var ult = function (k) { var l = f.linhas[k]; return isoValida(l.d) ? maisMeses(l.d, (Math.max(1, l.n) - 1) * l.i) : ""; };
      var ordem = alvos.slice().sort(function (a, b) {
        var ta = f.linhas[a].t === "balao" ? 0 : 1, tb = f.linhas[b].t === "balao" ? 0 : 1;
        return ta - tb || ult(b).localeCompare(ult(a)) || b - a;
      });
      var falta = D;
      ordem.forEach(function (k) { var s = Math.min(falta, totalLinhaC(f.linhas[k])); if (s) corte[k] = s; falta -= s; });
    } else {
      /* proporcional ao total de cada linha; os centavos do arredondamento saem da maior */
      var dado = 0, maior = alvos[0];
      alvos.forEach(function (k) {
        var t = totalLinhaC(f.linhas[k]);
        if (t > totalLinhaC(f.linhas[maior])) maior = k;
        corte[k] = Math.floor(D * t / cabe); dado += corte[k];
      });
      corte[maior] += D - dado;
    }
    var linhas = [];
    f.linhas.forEach(function (l, k) {
      if (!corte[k]) { linhas.push(l); return; }
      var alvo = totalLinhaC(l) - corte[k];
      if (alvo <= 0) return;                          /* zerou: a linha sai */
      if (alvo < Math.max(1, l.n)) { linhas.push({ t: l.t, v: alvo / 100, n: 1, d: l.d, i: l.i, x: l.x }); return; }
      linhas.push(comTotal(l, alvo));
    });
    return { valor: (c(f.valor) - D) / 100, linhas: linhas };
  }
  /* quanto é o desconto em R$: { modo: "rs" | "pct" | "isentar", valor (R$ ou %), comissao (R$, para isentar) } sobre o
     valor da casa. { valor } ou { erro }. */
  function valorDoDesconto(valorCasa, o) {
    o = o || {};
    if (o.modo === "isentar") {
      if (!positivo(o.comissao)) return { erro: "Esta venda não tem comissão para isentar" };
      return { valor: c(o.comissao) / 100 };
    }
    var n = Number(o.valor) || 0;
    if (!(n > 0)) return { erro: "Informe o desconto (maior que zero)" };
    if (o.modo === "pct") {
      if (n >= 100) return { erro: "Percentual de desconto tem de ser menor que 100%" };
      return { valor: Math.round(c(valorCasa) * n / 100) / 100 };
    }
    if (o.modo === "rs") return { valor: c(n) / 100 };
    return { erro: "Escolha R$, % ou isentar a comissão" };
  }

  /* 31/10 (dono): a pré-reserva paga abate o sinal — sai do ato, depois do 30, 60 e 90 dias (parcela zerada some).
     valores = [ato, 30, 60, 90] → { valores, abatido }; abatido < pr = a reserva passou do sinal. */
  function abaterSinal(valores, pr) {
    var falta = c(pr), out = (valores || []).map(function (v) {
      var x = positivo(v) ? c(v) : 0, s = Math.min(falta, x);
      falta -= s;
      return x - s > 0 ? (x - s) / 100 : 0;
    });
    return { valores: out, abatido: (c(pr) - falta) / 100 };
  }

  /* Gavetas do simulador (fluxo como o GerarContrato lê) → lista. excedente = parte do VALOR PARA ENTRADA da
     proposta que passa do sinal (paga na assinatura, sem correção — ContratoVenda.parcelasPreChaves).
     pr = { valor, data } da reserva paga (ContratoVenda.preReservaPaga) ou null. */
  function doPadrao(fl, excedente, pr) {
    fl = fl || {};
    var L = [], ass = isoValida(fl.assinatura) ? fl.assinatura : "";
    var sv = [fl.sinalAto, fl.sinal30, fl.sinal60, fl.sinal90];
    if (pr && positivo(pr.valor)) {
      var ab = abaterSinal(sv, pr.valor);
      sv = ab.valores;
      if (ab.abatido > 0) L.push({ t: "prereserva", v: ab.abatido, n: 1, d: isoValida(pr.data) ? pr.data : ass, i: 1, x: "" });
    }
    function um(t, v, d) { if (positivo(v)) L.push({ t: t, v: v, n: 1, d: isoValida(d) ? d : "", i: 1, x: "" }); }
    function serie(t, n, v, d) { if (positivo(n) && positivo(v)) L.push({ t: t, v: v, n: n | 0, d: isoValida(d) ? d : "", i: 1, x: "" }); }
    um("sinal", sv[0], ass);
    um("sinal", sv[1], fl.data30);
    um("sinal", sv[2], fl.data60);
    um("sinal", sv[3], fl.data90);
    um("entrada", excedente, ass);
    serie("pre", fl.pre1N, fl.pre1Valor, fl.pre1Data);
    serie("pre", fl.pre2N, fl.pre2Valor, fl.pre2Data);
    um("balao", fl.balao1Valor, fl.balao1Data);
    um("balao", fl.balao2Valor, fl.balao2Data);
    serie("pos", fl.posN, fl.posValor, fl.posData);
    um("fin", fl.credito, "");
    um("fgts", fl.fgts, "");
    um("subsidio", fl.subsidio, "");
    var out = { valor: positivo(fl.valorVenda) ? fl.valorVenda : 0, entrega: isoValida(fl.entrega) ? fl.entrega : "", linhas: L };
    if (ass) out.assinatura = ass;
    if (ass && isoValida(fl.data30) && isoValida(fl.data60) && isoValida(fl.data90)) out.prazosSinal = [ass, fl.data30, fl.data60, fl.data90];
    return out;
  }

  /* Cada parcela, em ordem de vencimento: [{ tipo, rotulo, valor, data, reajuste, descricao }] (prévia e robô). */
  function expandir(linhas) {
    var out = [];
    (linhas || []).forEach(function (l) {
      var tp = TIPOS[l.t], n = l.n | 0;
      if (!tp || n <= 0) return;
      for (var j = 0; j < n; j++) {
        var v = (j === n - 1 && n > 1 && positivo(l.u)) ? l.u : l.v;
        out.push({ tipo: l.t, rotulo: n > 1 ? tp.nome + " " + (j + 1) + "/" + n : tp.nome, valor: v,
                   data: isoValida(l.d) ? maisMeses(l.d, j * (l.i || 1)) : "", reajuste: tp.reajuste, descricao: l.x || "" });
      }
    });
    return out.sort(function (a, b) { return (a.data || "9999").localeCompare(b.data || "9999"); });
  }

  /* Texto curto e estável para gravar no Notion (e comparar): só valor, entrega e linhas, chaves curtas. */
  function serializar(f) {
    f = normalizar(f);
    var o = { v: 1, valor: f.valor, entrega: f.entrega, linhas: f.linhas };
    if (f.semComissao) o.semComissao = true;
    if (f.sinalExcecao) o.sinalExcecao = f.sinalExcecao;
    if (f.fgtsNoSinal) o.fgtsNoSinal = true;
    if (f.pago) o.pago = f.pago;
    return JSON.stringify(o);
  }
  function ler(s) {
    if (!s || typeof s !== "string") return null;
    try { var o = JSON.parse(s); return o && Array.isArray(o.linhas) ? normalizar(o) : null; } catch (e) { return null; }
  }
  /* ordem de exibição sugerida (a tela mantém a ordem da pessoa; isto é para "Voltar ao fluxo da proposta") */
  function ordenar(linhas) {
    return (linhas || []).slice().sort(function (a, b) {
      var x = ORDEM.indexOf(a.t) - ORDEM.indexOf(b.t);
      return x || String(a.d || "").localeCompare(String(b.d || ""));
    });
  }

  return { TIPOS: TIPOS, ORDEM: ORDEM, MAX_LINHAS: MAX_LINHAS, MAX_MOTIVO: MAX_MOTIVO, POS_TETO: POS_TETO, tetoPosCasa: tetoPosCasa, LIMITE_PRE_CHAVES: LIMITE_PRE_CHAVES,
           PRAZOS: PRAZOS, TIPOS_BEM: TIPOS_BEM, QUITA_PADRAO: QUITA_PADRAO, normalizarBem: normalizarBem, faltasBem: faltasBem, semDadosDoBem: semDadosDoBem, resumoBem: resumoBem,
           crlvDaLeitura: crlvDaLeitura, preencherBemCrlv: preencherBemCrlv,
           docValido: docValido, docFormatado: docFormatado, renavamValido: renavamValido, placaValida: placaValida, chassiValido: chassiValido, prazoDasLinhas: prazoDasLinhas, mudarPrazo: mudarPrazo, distribuir: distribuir, guiar: guiar, tetoFinanciamento: tetoFinanciamento,
           normalizar: normalizar, validar: validar, corrigirDatas: corrigirDatas, refVencimento: refVencimento, encaixarPre: encaixarPre, novaDataPre: novaDataPre, codigoFluxo: codigoFluxo, lerCodigoFluxo: lerCodigoFluxo, reservaNoFluxo: reservaNoFluxo, alinharComProposta: alinharComProposta, sinalMinimoCasa: sinalMinimoCasa, sinalCom: sinalCom, cabemPre: cabemPre, FIM_PARCELAS_PRE: FIM_PARCELAS_PRE, redistribuir: redistribuir, aplicarDesconto: aplicarDesconto, valorDoDesconto: valorDoDesconto, doPadrao: doPadrao, abaterSinal: abaterSinal, expandir: expandir,
           serializar: serializar, ler: ler, ordenar: ordenar, totalLinha: function (l) { return totalLinhaC(normalizar({ linhas: [l] }).linhas[0] || {}) / 100; },
           soma: function (linhas) { return somaC(normalizar({ linhas: linhas }).linhas) / 100; }, maisMeses: maisMeses, moeda: moeda, dataBR: dataBR };
})();
if (typeof module !== "undefined" && module.exports) module.exports = FluxoLivre;
