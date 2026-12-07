/* UnidadesCondominio — tipo, planta e áreas de cada casa dos condomínios, para o quadro-resumo do contrato.
 * Arquivo do projeto PORTAL-VENDA (cola como UnidadesCondominio.gs) e testado no node
 * (venda/testes/contrato-condominio-v2.test.mjs). Sem rede, sem Notion.
 *
 * São dados do memorial de incorporação REGISTRADO (público no cartório), não de pessoas: por isso
 * moram aqui e não numa base editável. Fonte do Reserva dos Ipês (21/10/2026): arquivos da obra no
 * Mais Controle — "R01 - QUADROS ABNT" (aba CAPA, resumo de áreas e frações ideais) e a cláusula 7
 * do "R02 - MEMORIAL DE INCORPORAÇÃO". O memorial separa 70,27 m² privativos + 1,70 m² de área comum
 * gourmet/guarita = 71,97 m² construídos por casa; a fração ideal é de 1,613% em todas.
 * Atenção: a base UNIDADES do simulador põe a casa 62 no tipo 5 — o memorial diz tipo 06, e vale ele.
 * 07/12/2026 (contrato do advogado versão 07.12.2026, item 3.b): a cláusula 7 do R02 separa a fração de cada casa em
 * área privativa do terreno (180,00 / 180,09 / 180,06 / 180,07 m², com os 70,27 m² construídos) + área comum de 77,70 m²
 * (1,70 m² construída — gourmet/guarita — e 76,00 m² descoberta). Somas conferem com o memorial: 11.163,91 m² privativos
 * e 4.817,40 m² comuns. Os QUADROS ABNT põem tudo como privativo; para o contrato vale o memorial. */
var UnidadesCondominio = (function () {
  "use strict";

  function chave(s) {
    return String(s === null || s === undefined ? "" : s).toUpperCase().normalize("NFD").replace(/[̀-ͯ]/g, "")
      .replace(/^\s*CONDOMINIO\s+(RESIDENCIAL\s+)?/, "").replace(/\s+/g, " ").trim();
  }

  /* grupos de casas: [primeira, última, tipo, fração ideal em m², área privativa do terreno em m²] */
  var CONDOMINIOS = {
    "RESERVA DOS IPES": {
      areaPrivativaConstruida: 70.27, areaTotalConstruida: 71.97, fracaoPct: "1,613", casaModelo: 1,
      areaComumConstruida: 1.70, areaComumDescoberta: 76.00,
      grupos: [[1, 6, "01", 257.70, 180.00], [7, 18, "02", 257.79, 180.09], [19, 30, "03", 257.79, 180.09],
               [31, 39, "04", 257.70, 180.00], [40, 51, "02", 257.79, 180.09], [52, 61, "05", 257.76, 180.06],
               [62, 62, "06", 257.77, 180.07]]
    }
  };
  function r2(x) { return Math.round(x * 100) / 100; }

  /* { numero, tipo, planta, areaPrivativaConstruida, areaTotalConstruida, fracaoM2, fracaoPct, casaModelo,
       areaPrivativaTerreno, areaPrivativaDescoberta, areaComum, areaComumConstruida, areaComumDescoberta,
       areaTotalUnidade } ou null */
  function unidade(condominio, unidadeTxt) {
    var c = CONDOMINIOS[chave(condominio)];
    var m = /\d+/.exec(String(unidadeTxt === null || unidadeTxt === undefined ? "" : unidadeTxt));
    if (!c || !m) return null;
    var n = Number(m[0]);
    for (var i = 0; i < c.grupos.length; i++) {
      var g = c.grupos[i];
      if (n < g[0] || n > g[1]) continue;
      return { numero: n, tipo: g[2], planta: "Tipo " + Number(g[2]), areaPrivativaConstruida: c.areaPrivativaConstruida,
               areaTotalConstruida: c.areaTotalConstruida, fracaoM2: g[3], fracaoPct: c.fracaoPct, casaModelo: n === c.casaModelo,
               areaPrivativaTerreno: g[4], areaPrivativaDescoberta: r2(g[4] - c.areaPrivativaConstruida),
               areaComum: r2(c.areaComumConstruida + c.areaComumDescoberta), areaComumConstruida: c.areaComumConstruida,
               areaComumDescoberta: c.areaComumDescoberta, areaTotalUnidade: g[3] };
    }
    return null;
  }

  return { unidade: unidade };
})();
if (typeof module !== "undefined" && module.exports) module.exports = UnidadesCondominio;
