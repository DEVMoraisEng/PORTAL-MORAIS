/* AMBIENTE DE TESTE da reserva do condomínio — 18/12/2026 (Morais: "faça um ambiente para testar essa parte de reservar,
   gerar pix, gerar fluxo e tals. segunda vou fazer vários testes com o Hudson").

   Só liga com simulacoes.html?teste=1 (no endereço novo do portal). A tela é a MESMA de Simulações › Propostas, mas:
   - a lista mostra SÓ propostas de teste, criadas aqui com cliente fictício (＋ SUBIR PASTA / ＋ Fazer simulação);
   - Reservar / Negar / Vendida, Alterar unidade e valores, Alterar fluxo e a observação gravam no banco de TESTE
     (PORTAL-API 0216, src/ambiente_teste.js), nunca no Notion, no mapa real, em e-mail, na Clicksign ou no Mais Controle;
   - o mapa é o de verdade, com as reservas do teste por cima (só nesta tela);
   - o Pix é SIMULADO por padrão ("Simular pagamento"); dá para gerar um Pix REAL de R$ 1 a R$ 10 na conta da Reserva dos Ipês;
   - o termo de reserva não é gerado (usa a venda real e a Clicksign).
   Trava: enquanto o modo teste está ligado, TODA gravação que não seja do teste é recusada aqui mesmo, antes de sair do
   navegador (chamar, _chamarDireto e fetch). Os caches da tela ficam só na memória (não se misturam com os de verdade). */
(function (raiz) {
  "use strict";
  if (!/(?:^|[?&])teste=1(?:&|$)/.test(raiz.location.search.slice(1))) return;
  raiz.AMBIENTE_TESTE = true;

  // ações que seguem para o servidor de verdade: sessão, leituras e o Pix (que reconhece a proposta de teste)
  var PASSA = { me: 1, renovarSessao: 1, aoVivoConfig: 1, opStatus: 1, simsUnidades: 1, pixDinLista: 1, pixDinGerar: 1, pixDinConferir: 1,
    propFluxoLista: 1, propFluxoRegistrar: 1, propFluxoEscolher: 1, propFluxoTirar: 1 };
  var MSG_BLOQ = "Isto não roda no ambiente de teste (iria para o Notion, e-mail, Clicksign ou Mais Controle).";
  var origDireto = raiz._chamarDireto;
  var IDS = {};            // ids das propostas de teste da última leitura
  var ESTADOS = {};        // unidade -> RESERVADA | VENDIDA no teste

  function bloq(acao) { return { ok: false, erro: "AMBIENTE_TESTE", mensagem: MSG_BLOQ, acao: acao || "" }; }
  function idDe(x) { return String(x || "").replace(/-/g, "").toLowerCase(); }
  function ehTeste(id) { return !!IDS[idDe(id)]; }
  function token() { try { var s = typeof sessao === "function" ? sessao() : null; return s && s.token; } catch (e) { return null; } }

  // ---------------------------------------------------------------- trava de rede (antes de tudo)
  var fetchOrig = raiz.fetch.bind(raiz);
  function acaoDoCorpo(b) { try { return typeof b === "string" ? (JSON.parse(b) || {}).action || (JSON.parse(b) || {}).acao || "" : ""; } catch (e) { return ""; } }
  function liberado(url, metodo, corpo) {
    if (metodo === "GET" || metodo === "HEAD") return true;
    if (url.origin === raiz.location.origin) {
      var m = url.pathname.match(/^\/api\/acao\/([A-Za-z0-9_]+)$/);
      if (m) return /^ambTeste/.test(m[1]) || !!PASSA[m[1]];
      return /^\/api\/sessao/.test(url.pathname);
    }
    if (/(^|\.)script\.google(usercontent)?\.com$/.test(url.hostname)) return !!PASSA[acaoDoCorpo(corpo)];
    return false;
  }
  raiz.fetch = function (input, init) {
    var url, metodo, corpo;
    try {
      url = new URL(typeof input === "string" ? input : (input && input.url) || String(input), raiz.location.href);
      metodo = String((init && init.method) || (input && input.method) || "GET").toUpperCase();
      corpo = init && init.body;
    } catch (e) { return fetchOrig(input, init); }
    if (liberado(url, metodo, corpo)) return fetchOrig(input, init);
    try { console.warn("[ambiente de teste] bloqueado:", metodo, url.pathname); } catch (e) {}
    return Promise.resolve(new Response(JSON.stringify(bloq(acaoDoCorpo(corpo))), { status: 200, headers: { "content-type": "application/json" } }));
  };
  if (raiz.navigator && raiz.navigator.sendBeacon) raiz.navigator.sendBeacon = function () { return false; };

  // caches da tela só na memória (o localStorage de verdade não recebe nada do teste)
  var MEM = {};
  raiz.storeLer = function (k) { return MEM["s" + k] || null; };
  raiz.storeGravar = function (k, v) { var o = { t: Date.now(), v: v }; MEM["s" + k] = o; return o; };
  raiz.storeInvalidar = function () { for (var i = 0; i < arguments.length; i++) delete MEM["s" + arguments[i]]; };
  raiz.cacheSet = function (k, v) { MEM["c" + k] = { t: Date.now(), v: v }; };
  raiz.cacheGet = function (k) { return MEM["c" + k] || null; };

  // ---------------------------------------------------------------- servidor do teste
  async function api(acao, corpo, ms) {
    var tk = token(); if (!tk) return { ok: false, erro: "SEM_SESSAO" };
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, ms || 45000);
    try {
      var r = await fetchOrig("/api/acao/" + acao, { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": tk },
        body: JSON.stringify(Object.assign({ action: acao }, corpo || {})), signal: ctrl.signal, credentials: "same-origin", cache: "no-store" });
      var j = null; try { j = await r.json(); } catch (e) { j = null; }
      return j || { ok: false, erro: "HTTP " + r.status };
    } catch (e) { return { ok: false, erro: e && e.name === "AbortError" ? "TEMPO_ESGOTADO" : "SEM_CONEXAO" }; }
    finally { clearTimeout(t); }
  }
  async function dados() {
    var r = await api("ambTesteDados", {}, 30000);
    if (r && r.ok) {
      IDS = {}; (r.propostas || []).forEach(function (p) { IDS[idDe(p.id)] = 1; });
      ESTADOS = r.unidades || {};
    }
    return r;
  }
  // o mapa de verdade com as reservas do teste por cima
  async function unidades(payload, ms) {
    var r = await origDireto(Object.assign({}, payload), ms || 60000);
    if (!r || !r.ok) return r;
    await dados();
    r = Object.assign({}, r, { unidades: (r.unidades || []).map(function (u) {
      var e = ESTADOS[String(u.unidade)]; if (!e) return u;
      return Object.assign({}, u, { disponivel: false, reservado: e === "RESERVADA", vendido: e === "VENDIDA", vendidaCru: e === "VENDIDA" ? "SIM" : "RESERVADA",
        statusInterno: "", observacao: "AMBIENTE DE TESTE" });
    }) });
    return r;
  }
  function unidadeDe(n) { try { return (typeof UNS !== "undefined" ? UNS : []).filter(function (u) { return String(u.unidade) === String(n); })[0] || null; } catch (e) { return null; } }

  async function rotear(payload, ms) {
    payload = payload || {};
    var a = String(payload.action || "");
    switch (a) {
      case "simsPropostas": { var d = await dados(); return d && d.ok ? { ok: true, propostas: d.propostas, lidoEm: d.lidoEm, baseId: "teste" } : d; }
      case "simsUnidades": return unidades(payload, ms);
      case "simsPropostaStatus":
        if (!ehTeste(payload.pageId)) return bloq(a);
        if (payload.alerta) return { ok: true, teste: true };
        return api("ambTesteDecidir", { pageId: payload.pageId, status: payload.status });
      case "simsPropostaAlterar": {
        if (!ehTeste(payload.pageId)) return bloq(a);
        var u = payload.unidadeNova ? unidadeDe(payload.unidadeNova) : null;
        return api("ambTesteAlterar", { tipo: "alterar", pageId: payload.pageId, unidadeNova: payload.unidadeNova || "", venda: payload.venda || {},
          unidadeDados: u ? { valorVenda: u.valorVenda, avaliacao: u.avaliacao, tipo: u.tipo } : null });
      }
      case "simsPropostaFluxo":
        if (!ehTeste(payload.pageId)) return bloq(a);
        return api("ambTesteAlterar", { tipo: "fluxo", pageId: payload.pageId, esquema: payload.esquema, anterior: payload.anterior });
      case "simsPropostaObsNova":
        if (!ehTeste(payload.pageId)) return bloq(a);
        return api("ambTesteAlterar", { tipo: "obs", pageId: payload.pageId, entrada: payload.entrada });
      case "simsDetalheRapido": case "simsPropostaDetalhe":
        if (!ehTeste(payload.pageId)) return bloq(a);
        return { ok: true, teste: true, campos: {}, pendencias: { campos: [], documentos: [] }, anexos: [],
          historicoEmail: { assunto: "Ambiente de teste", mensagens: [{ de: "Ambiente de teste", data: new Date().toISOString(), resumo: "No ambiente de teste nenhum e-mail é enviado ao corretor." }] } };
      case "simsLista": return { ok: true, simulacoes: [], teste: true };
      case "simsVendasCond": return { ok: true, linhas: [], colunas: [], teste: true };
      case "pixDinLista": case "pixDinGerar":
        if (!ehTeste(payload.pageId)) return bloq(a);
        return origDireto(Object.assign({}, payload), ms);
      case "ambTestePixFicticio":
        if (!ehTeste(payload.pageId)) return bloq(a);
        return api(a, payload, ms);
      case "ambTestePixSimular": return api(a, payload, ms);
      // fluxos exportados registrados na proposta (PORTAL-API 0143): só banco, por proposta; na de teste segue igual
      case "propFluxoLista": case "propFluxoRegistrar": case "propFluxoEscolher": case "propFluxoTirar":
        if (!ehTeste(payload.pageId)) return bloq(a);
        return origDireto(Object.assign({}, payload), ms);
      default:
        if (PASSA[a]) return origDireto(Object.assign({}, payload), ms);
        return bloq(a);
    }
  }
  raiz._chamarDireto = function (payload, ms) { return rotear(payload, ms); };
  raiz.chamar = function (payload, ms) { return rotear(payload, ms); };
  raiz.AmbienteTeste = { api: api, ehTeste: ehTeste };

  // ---------------------------------------------------------------- tela
  var CSS = ".amb-selo{position:fixed;left:8px;bottom:8px;z-index:9700;pointer-events:none;background:#E67E22;color:#fff;font-size:11px;font-weight:800;letter-spacing:.5px;padding:4px 10px;border-radius:20px;box-shadow:0 2px 6px rgba(0,0,0,.25)}" +
    ".amb-faixa{position:relative;background:#E67E22;color:#fff;padding:9px 14px;display:flex;flex-wrap:wrap;gap:8px 14px;align-items:center;font-size:13px;line-height:1.35;box-shadow:0 2px 6px rgba(0,0,0,.15)}" +
    ".amb-faixa b{font-size:14px;letter-spacing:.3px}.amb-faixa span{flex:1 1 260px;min-width:0}.amb-faixa .bt{background:#fff;color:#B85B0E;border:0;font-weight:700}" +
    ".amb-fundo{position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9400;display:flex;align-items:flex-start;justify-content:center;overflow:auto;padding:24px 12px}" +
    ".amb-cx{background:var(--card,#fff);color:var(--text,#1f2328);border-radius:12px;max-width:620px;width:100%;padding:16px 18px;box-shadow:0 10px 30px rgba(0,0,0,.25);min-width:0}" +
    ".amb-cx h3{margin:0 0 4px;font-size:15px;color:var(--azul-esc)}html[data-tema=escuro] .amb-cx h3{color:var(--teal)}.amb-cx .sub{font-size:12px;color:var(--text3);margin-bottom:10px}" +
    ".amb-gr{display:grid;grid-template-columns:repeat(auto-fill,minmax(170px,1fr));gap:10px}.amb-gr label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.4px;min-width:0}" +
    ".amb-gr input,.amb-gr select{font:inherit;font-size:14px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--sup);color:var(--text);width:100%;min-width:0}" +
    ".amb-prev{margin-top:10px;font-size:12.5px;border:1px solid var(--border);border-radius:8px;padding:8px 10px;background:var(--bg2);max-height:200px;overflow:auto}" +
    ".amb-bts{display:flex;gap:9px;flex-wrap:wrap;justify-content:flex-end;margin-top:12px}" +
    "body.amb-teste .tabs .tab:not([data-tab=propostas]){display:none}body.amb-teste a[href*='tabela.html']{display:none}" +
    "@media (max-width:600px){.amb-faixa{padding:8px 10px;font-size:12px}.amb-faixa .bt{flex:1 1 auto;padding:8px 10px}.amb-faixa .bt,.amb-cx .bt{min-height:44px}.amb-gr{grid-template-columns:1fr}.amb-gr input,.amb-gr select{font-size:16px;min-height:44px}.amb-fundo{padding:10px 8px}}";
  function brl(v) { return "R$ " + (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function moeda(s) { s = String(s || "").replace(/[^\d,.-]/g, ""); if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", "."); var n = Number(s); return isFinite(n) ? Math.round(n * 100) / 100 : 0; }
  function e(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function nomeSessao() { try { var s = sessao() || {}; return s.nome || s.n || s.usuario || s.u || ""; } catch (x) { return ""; } }

  function faixa() {
    if (document.getElementById("amb-faixa")) return;
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    document.body.classList.add("amb-teste");
    var f = document.createElement("div"); f.id = "amb-faixa"; f.className = "amb-faixa";
    f.innerHTML = "<b>AMBIENTE DE TESTE</b><span>Propostas de mentira. Nada vai para o mapa real, o Notion, e-mail, Clicksign ou Mais Controle. Pix simulado por padrão.</span>" +
      '<button type="button" class="bt" id="amb-nova">＋ Proposta de teste</button><button type="button" class="bt" id="amb-zerar">Zerar teste</button>' +
      '<a class="bt" href="simulacoes.html" style="text-decoration:none">Sair do teste</a>';
    document.body.insertBefore(f, document.body.firstChild);
    var selo = document.createElement("div"); selo.className = "amb-selo"; selo.textContent = "AMBIENTE DE TESTE"; document.body.appendChild(selo);
    document.getElementById("amb-nova").onclick = function () { if (typeof novoEscolherUn === "function") novoEscolherUn("prop"); };
    document.getElementById("amb-zerar").onclick = zerar;
    document.title = "TESTE · " + document.title;
  }
  async function zerar() {
    if (!confirm("Apagar TODAS as propostas de teste e os Pix simulados?\n\nNada de verdade é apagado. Pix real de teste (R$ 1 a R$ 10) continua no histórico.")) return;
    var r = await api("ambTesteZerar", {}, 30000);
    alert(r && r.ok ? "Teste zerado: " + r.propostas + " proposta(s) apagada(s)." : "Não zerou: " + ((r && (r.mensagem || r.erro)) || "sem resposta"));
    recarregar();
  }
  function recarregar() {
    try { if (typeof UNS !== "undefined") UNS = []; } catch (x) {}
    try { if (typeof propCarregar === "function") propCarregar(true); } catch (x) {}
    try { if (typeof simCarregarUnidades === "function") simCarregarUnidades(true); } catch (x) {}
  }

  // nova proposta de teste: mesma conta do simulador (fpcGerar) para o fluxo padrão da unidade
  async function formulario(tipo, unidade) {
    var u = unidadeDe(unidade);
    if (!u) { alert("Escolha uma unidade disponível."); return; }
    try { if (typeof altCarregarCalc === "function") await altCarregarCalc(); } catch (x) {}
    var aval = Number(u.avaliacao) || 0, preco = Number(u.valorVenda) || 0;
    var fundo = document.createElement("div"); fundo.className = "amb-fundo";
    fundo.innerHTML = '<div class="amb-cx" role="dialog" aria-modal="true"><h3>Proposta de teste · Unidade ' + e(u.unidade) + (u.tipo ? " · Tipo " + e(u.tipo) : "") + "</h3>" +
      '<div class="sub">Valor ' + brl(preco) + " · avaliação " + brl(aval) + ". Cliente fictício: não use dados de cliente de verdade.</div>" +
      '<div class="amb-gr">' +
      '<label>Cliente<input id="amb-cli" value="CLIENTE TESTE"></label>' +
      '<label>Corretor<input id="amb-cor" value="' + e(nomeSessao() || "CORRETOR TESTE") + '"></label>' +
      '<label>Imobiliária<input id="amb-imo" value="TESTE"></label>' +
      '<label>Crédito aprovado na Caixa?<select id="amb-cred"><option value="SIM">Sim</option><option value="NAO">Não</option></select></label>' +
      '<label>Valor financiado (R$)<input id="amb-fin" inputmode="decimal" value="' + e((aval * 0.8).toLocaleString("pt-BR", { minimumFractionDigits: 2 })) + '"></label>' +
      '<label>FGTS (R$)<input id="amb-fgts" inputmode="decimal" value="0,00"></label>' +
      '<label>Subsídio (R$)<input id="amb-sub" inputmode="decimal" value="0,00"></label>' +
      '<label>Valor para o sinal (R$)<input id="amb-inf" inputmode="decimal" placeholder="mínimo"></label>' +
      '<label>Sinal em<select id="amb-ns"><option value="4">4 vezes</option><option value="3">3 vezes</option><option value="2">2 vezes</option><option value="1">1 vez</option></select></label>' +
      '<label>Prazo da entrada<select id="amb-pz"><option value="48">48 meses</option><option value="36">36 meses</option><option value="24">24 meses</option></select></label>' +
      "</div>" +
      '<div class="amb-prev" id="amb-prev"></div><div id="amb-av" class="sim-aviso" style="margin-top:8px"></div>' +
      '<div class="amb-bts"><button type="button" class="bt ghost" data-amb="fechar">Cancelar</button><button type="button" class="bt verde" data-amb="criar">Criar proposta de teste</button></div></div>';
    document.body.appendChild(fundo);
    var $ = function (id) { return document.getElementById(id); };
    function conta() {
      var fin = Math.min(moeda($("amb-fin").value), aval * 0.8 || Infinity);
      var o = { preco: preco, financiado: fin, fgts: moeda($("amb-fgts").value), subsidio: moeda($("amb-sub").value), nSinal: Number($("amb-ns").value) || 4,
        prazoEntrada: Number($("amb-pz").value) || 48, ano: new Date().getFullYear(), mes: new Date().getMonth() + 1, primeira: "", informado: moeda($("amb-inf").value) };
      if (typeof fpcGerar !== "function") return { o: o, g: null };
      return { o: o, g: fpcGerar(o) };
    }
    function prever() {
      var k = conta(), g = k.g;
      if (!g) { $("amb-prev").textContent = "A conta do fluxo não carregou; a proposta sai sem o fluxo."; return k; }
      $("amb-prev").innerHTML = "<b>Fluxo da entrada</b> · sinal mínimo " + brl(g.sinalMinimo) + " · entrada " + brl(g.total) + "<br>" +
        (g.fluxo || []).map(function (x) { return e(x[0]) + ": " + brl(x[1]) + " (" + e(x[2]) + ")"; }).join("<br>");
      return k;
    }
    fundo.addEventListener("input", prever); fundo.addEventListener("change", prever);
    prever();
    fundo.addEventListener("click", async function (ev) {
      var b = ev.target.closest("[data-amb]");
      if (!b && ev.target !== fundo) return;
      if (!b || b.dataset.amb === "fechar") { fundo.remove(); return; }
      var k = prever(), g = k.g, o = k.o, av = $("amb-av");
      var esquema = g ? (g.fluxo || []).map(function (x) { return x[0] + ": " + brl(x[1]) + " (" + x[2] + ")"; }).join("; ") : "";
      var cred = $("amb-cred").value;
      var d = { cliente: $("amb-cli").value, vendedor: $("amb-cor").value, imobiliaria: $("amb-imo").value, tipo: u.tipo, preco: preco, avaliacao: aval,
        creditoAprovadoCaixa: cred, creditoAprovado: cred === "SIM" ? o.financiado : 0, valorFinanciado: o.financiado, financiado: o.financiado,
        saldoFgts: o.fgts, subsidio: o.subsidio, valorEntrada: g ? Math.max(o.informado, g.sinalMinimo) : o.informado, sinalParcelas: o.nSinal,
        prazoEntrada: o.prazoEntrada, esquema: esquema, entradaTotal: g ? g.total : 0, sinal: g ? g.sinaisTotal : 0, devolucao: g ? g.devolucao : 0 };
      b.disabled = true; av.className = "sim-aviso ok"; av.textContent = "Criando…";
      var r = await api("ambTesteIncluir", { unidade: String(u.unidade), dados: d }, 30000);
      b.disabled = false;
      if (!r || !r.ok) { av.className = "sim-aviso err"; av.textContent = "Não criou: " + ((r && (r.mensagem || r.erro)) || "sem resposta"); return; }
      fundo.remove();
      try { storeInvalidar("sims_propostas"); } catch (x) {}
      try { if (typeof trocarTab === "function") trocarTab("propostas"); } catch (x) {}
      try { if (typeof propCarregar === "function") await propCarregar(true); } catch (x) {}
      setTimeout(function () { try { if (typeof propVer === "function") propVer(r.id); } catch (x) {} }, 300);
    });
  }

  // troca, depois que a página declarou as funções dela, o que não pode ir para o de verdade
  function instalar() {
    faixa();
    raiz.novoAbrir = function (tipo, unidade) { try { novoFecharUn(); } catch (x) {} formulario(tipo, unidade); };
    raiz.novoNovaAba = function () {};
    // termo: usa a venda real e a Clicksign -> no teste só avisa e segue para o Pix (mesma ordem da tela de verdade)
    raiz.propOferecerTermo = async function (id) {
      var quer = typeof propSimNao === "function" ? await propSimNao("Reserva feita (teste). Gerar o termo de reserva agora?") : false;
      if (quer) alert("No ambiente de teste o termo de reserva não é gerado: ele usa a venda de verdade e a Clicksign.\n\nSeguindo para o Pix.");
      if (typeof propOferecerPix === "function") propOferecerPix(id);
    };
    raiz.propAbrirPreReserva = function () { alert("No ambiente de teste o termo de reserva não é gerado."); };
    raiz.propPreReservaDaUnidade = raiz.propAbrirPreReserva;
    // abre direto na aba Propostas quando o conteúdo aparecer
    var n = 0, t = setInterval(function () {
      var c = document.getElementById("conteudo");
      if ((c && !c.classList.contains("hide")) || ++n > 120) { clearInterval(t); try { trocarTab("propostas"); } catch (x) {} }
    }, 250);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", instalar); else instalar();
})(typeof window !== "undefined" ? window : this);
