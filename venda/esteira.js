/* Esteira da venda na Gestão de Vendas (15/12/2026, pedido do Morais): botão CRIAR VENDA + (até 16/12 CASA VENDIDA) na planilha do Gestor de
   Vendas, formulário do Hudson, sirene das vendas fora do prazo e o kanban (Hudson e Juliana). O servidor é o PORTAL-API
   (/api/esteira/*); chave desligada, endereço antigo ou sem internet = ATIVA fica false e a tela é a de sempre. */
(function (raiz) {
  "use strict";
  var F = raiz.EsteiraForm, esc = F ? F.esc : String;
  var HOST = "portal.moraisengenhariaeconstrucao.com";
  var norm = function (s) { return String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim(); };
  var semT = function (x) { return String(x || "").replace(/-/g, "").toLowerCase(); };

  // ---------- puro: em que etapa a venda está, o que falta nela (testado em tests/test_esteira_etapas.py) ----------
  var ETAPAS = [
    ["formulario", "Processo iniciado (formulário)", "Gestor de Vendas e corretor"],
    ["contrato", "Geração do contrato", "Secretaria de Vendas"],
    ["assinatura", "Contrato pendente de assinatura", "Secretaria de Vendas"],
    ["conformidade", "Documentos e conformidade", "Secretaria de Vendas e correspondente"],
    ["banco", "Contrato do banco", "Secretaria de Vendas e correspondente"],
    ["registro", "Taxas, ITBI e registro", "Secretaria de Vendas"],
    ["entrega", "Vistoria e entrega da casa", "Secretaria de Vendas e obra"]];
  // pendências de cada etapa: [coluna (como começa, sem acento), o que mostrar]
  var PENDENCIAS = {
    conformidade: [["EMITIU RCPM", "Emitir RCPM"], ["MANDOU TODOS OS DOC", "Mandar todos os documentos ao correspondente"], ["MANDOU P/ CONFORMIDADE", "Mandar para conformidade"], ["PROCESSO CONFORME", "Processo conforme"]],
    banco: [["ASSINOU E ARMAZENOU CONTRATO DO BANCO", "Assinar e armazenar o contrato do banco"]],
    registro: [["RECEBEU TAXA VISTORIA", "Receber a taxa de vistoria"], ["TEM NUMERO DE CADASTRO", "Número de cadastro na prefeitura"], ["ITBI GERADO", "Gerar o ITBI"], ["ITBI PAGO", "Pagar o ITBI"],
      ["DEU ENTRADA NO CARTORIO", "Dar entrada no cartório"], ["FICOU PRONTO O REGISTRO", "Registro pronto"]],
    entrega: [["DEVOLVEU NO BANCO", "Devolver o contrato registrado ao banco"], ["RECEBEU?", "Receber do banco"], ["TEM MANUAL DE OBRA", "Manual da casa"], ["CASA APTA", "Casa apta para a vistoria"],
      ["AGENDOU PRE VISTORIA", "Agendar a pré-vistoria"], ["REPAROS PRE VISTORIA", "Reparos da pré-vistoria"], ["ENTREGOU A CASA", "Entregar a casa e pegar o termo"]]
  };
  function lerCol(valores, inicio) {
    for (var k in valores) { var n = norm(k); if (n === inicio || (inicio.slice(-1) !== "?" && n.indexOf(inicio) === 0)) return { tem: true, v: valores[k] }; }
    return { tem: false, v: null };
  }
  var sim = function (valores, ini) { return norm(lerCol(valores, ini).v) === "SIM"; };
  /* d = { valores, cliente: bool, geradoPorFora: bool, processo: item da lista do servidor ou null } -> { etapa, pendencias } | null */
  function etapaDe(d) {
    var v = d.valores || {}, p = d.processo, arm = norm(lerCol(v, "ARMAZENOU CONTRATO COMPRA").v);
    var guardado = arm === "SIM" || arm === "AGIO" || !!(p && p.assinadoEm);
    if (p && p.situacao === "ABERTO") return { etapa: "formulario", pendencias: (p.faltas || []).length ? p.faltas.map(function (f) { return (f.quem === "HUDSON" ? "Gestor de Vendas: " : "Corretor: ") + f.texto; }) : ["Gestor de Vendas: conferir e finalizar"] };
    if (!p && !d.cliente && !guardado) return null;
    if (sim(v, "ENTREGOU A CASA") || sim(v, "ENTEGOU A CASA")) return null;                    // entregue: saiu da esteira
    if (!guardado) {
      var g = (p && p.contratoEm) || d.geradoPorFora;
      return g ? { etapa: "assinatura", pendencias: ["Todos assinarem o contrato"] } : { etapa: "contrato", pendencias: ["Conferir os documentos e gerar o contrato"] };
    }
    var e = !sim(v, "PROCESSO CONFORME") ? "conformidade" : !sim(v, "ASSINOU E ARMAZENOU CONTRATO DO BANCO") ? "banco" : !sim(v, "FICOU PRONTO O REGISTRO") ? "registro" : "entrega";
    return { etapa: e, pendencias: PENDENCIAS[e].filter(function (x) { var c = lerCol(v, x[0]); return c.tem && norm(c.v) !== "SIM"; }).map(function (x) { return x[1]; }) };
  }
  /* Desde quando está na etapa (pedido do Morais, 15/12): o servidor registra cada passagem [etapa, desde, exata, visto, saiu].
     exata = false: data aproximada (venda anterior ao registro); desde nula: já estava na etapa quando o registro começou. */
  var DIA = 864e5, diaSP = function (ms) { return Math.floor((ms - 108e5) / DIA); };          // Brasília = UTC-3
  function dm(ms, agora) { var i = new Date(ms - 108e5).toISOString(); return i.slice(8, 10) + "/" + i.slice(5, 7) + (i.slice(0, 4) !== new Date(agora - 108e5).toISOString().slice(0, 4) ? "/" + i.slice(0, 4) : ""); }
  function duracao(ini, fim) {
    var d = diaSP(fim) - diaSP(ini), h = Math.floor((fim - ini) / 36e5);
    return h < 1 ? "menos de 1 h" : h < 24 ? h + " h" : Math.max(d, 1) + (d > 1 ? " dias" : " dia");
  }
  function naEtapa(passagens, etapa, proc, agora) {
    var l = passagens || [], u = l[l.length - 1], ini;
    if (u && !u[4] && u[0] === etapa) {
      if (!u[1]) { var v = Date.parse(u[3]), n = diaSP(agora) - diaSP(v); return { data: "antes de " + dm(v, agora), tempo: n > 0 ? "há mais de " + n + (n > 1 ? " dias" : " dia") : "", dias: n }; }
      ini = Date.parse(u[1]);
      if (!u[2]) { var k = diaSP(agora) - diaSP(ini); return { data: "em " + dm(ini, agora) + " (aprox.)", tempo: k > 0 ? "há " + k + (k > 1 ? " dias" : " dia") : "", dias: k }; }
    } else {                                                  // acabou de mudar: o servidor registra em até 5 min
      ini = proc && Date.parse(etapa === "formulario" ? proc.iniciadoEm : etapa === "contrato" ? proc.finalizadoEm : "");
      if (!ini) ini = agora;
    }
    ini = Math.min(ini, agora);
    return { data: "em " + dm(ini, agora), tempo: "há " + duracao(ini, agora), dias: diaSP(agora) - diaSP(ini) };
  }
  function passou(passagens, etapa, agora) {                   // etapa já vencida: "15/12 a 18/12, 3 dias"
    var l = (passagens || []).filter(function (x) { return x[0] === etapa && x[4]; }), u = l[l.length - 1];
    if (!u) return "";
    var f = Date.parse(u[4]), i = u[1] ? Date.parse(u[1]) : 0;
    return i ? (dm(i, agora) === dm(f, agora) ? dm(f, agora) : dm(i, agora) + " a " + dm(f, agora)) + ", " + duracao(i, f) : "até " + dm(f, agora);
  }
  var AUTOMATICAS = ["CLIENTES", "CPF", "Nº WHATSAPP", "EMAIL", "DATA DA VENDA"].map(norm);
  var api = { ETAPAS: ETAPAS, etapaDe: etapaDe, naEtapa: naEtapa, passou: passou, AUTOMATICAS: AUTOMATICAS };
  if (typeof module !== "undefined" && module.exports) { module.exports = api; return; }

  // ---------- servidor ----------
  var ATIVA = false, MAPA = {}, PASSAGENS = {}, TOKEN = function () { var s = typeof S !== "undefined" ? S : null; return s && s.token; };
  async function pedir(acao, corpo) {
    try {
      var r = await fetch("/api/esteira/" + acao, { method: corpo ? "POST" : "GET", headers: Object.assign({ "X-Sessao": TOKEN() || "" }, corpo ? { "Content-Type": "application/json" } : {}),
        body: corpo ? JSON.stringify(corpo) : undefined, cache: "no-store", credentials: "same-origin", redirect: "manual" });
      return await r.json();
    } catch (e) { return { ok: false, erro: "REDE" }; }
  }
  async function carregar() {
    if (location.hostname !== HOST && !raiz.ESTEIRA_TESTE) return;
    if (!TOKEN()) return;
    var r = await pedir("lista");
    if (!r || !r.ok) return;                                  // desligada ou sem rede: fica como estava
    PASSAGENS = r.etapas || {}; MAPA = {}; r.processos.forEach(function (p) { MAPA[semT(p.pageId)] = p; });
    var nova = !ATIVA; ATIVA = true;
    repintar(nova);
    if (nova) abrirPeloLink();
  }
  /* vendas.html?esteira=<venda> (botão "Ver agora" da sirene na entrada do portal): abre a aba do Hudson já na esteira e,
     com o id de uma venda, o formulário dela. O endereço é limpo para o F5 não reabrir. */
  function abrirPeloLink() {
    var id = new URLSearchParams(location.search).get("esteira"); if (!id) return;
    history.replaceState(null, "", location.pathname + location.hash);
    var p = procDe(id); if (p) id = p.pageId;                     // o link da atividade vem sem hífens
    var juliana = !!p && p.situacao !== "ABERTO";   // 16/12: a atividade "gerar o contrato" abre do lado da Secretaria
    abrirSetor(juliana ? "Secretaria de Vendas" : "Gestor de Vendas"); abaSetor("esteira");
    if (p && vendaPorId(id)) { if (juliana) abrirCartao(id); else clicar(id); }
  }
  var procDe = function (id) { return MAPA[semT(id)] || null; };
  function guardar(pageId, e) {                               // resposta do formulário atualiza botão, sirene e kanban na hora
    if (!e || !e.ok) return;
    if (e.cancelado) delete MAPA[semT(pageId)];
    else MAPA[semT(pageId)] = { pageId: pageId, situacao: e.situacao, venceEm: e.venceEm, atrasado: e.atrasado, iniciadoEm: e.iniciadoEm, finalizadoEm: e.finalizadoEm,
      faltas: e.situacao === "ABERTO" ? e.faltas : [], devolvido: e.devolvidoMotivo, devolvidoPor: e.devolvidoPor, devolvidoEm: e.devolvidoEm, contratoEm: e.contratoEm, assinadoEm: e.assinadoEm };
    repintar(false);
  }

  // ---------- planilha ----------
  var armazenado = function (rec) { var a = norm(lerCol((rec && rec.valores) || {}, "ARMAZENOU CONTRATO COMPRA").v); return a === "SIM" || a === "AGIO"; };
  function botao(rec) {
    var p = procDe(rec.id), id = esc(rec.id);
    if (armazenado(rec) || (p && p.assinadoEm) || (!p && temCliente(rec))) return '<span class="es-vendida">VENDIDA</span>';
    if (p) {
      var dica = p.situacao === "ABERTO" ? (p.atrasado ? "Passou das 24 h: abra e veja o que falta" : "Abrir o formulário da venda") : "Formulário finalizado: aguardando o contrato";
      return '<button type="button" class="es-btcasa ' + (p.atrasado ? "atr" : "and") + '" data-esteira="' + id + '" title="' + dica + '">' + (p.atrasado ? "🚨 " : "") + "Processo da venda iniciado</button>";
    }
    return '<button type="button" class="es-btcasa" data-esteira="' + id + '" title="Começar o processo da venda desta casa">Criar venda +</button>';
  }
  function naPlanilha(ctx) { return ATIVA && ctx === "set" && SETOR_ATUAL === "Gestor de Vendas"; }
  /* cliente, documento, contatos e data da venda vêm do formulário e do contrato: livres só na venda que já existia */
  function travado(nome, pageId) {
    if (!ATIVA || AUTOMATICAS.indexOf(norm(nome)) < 0) return false;
    var p = procDe(pageId), rec = typeof vendaPorId === "function" ? vendaPorId(pageId) : null;
    if (p) return !p.assinadoEm;
    return !!rec && !temCliente(rec) && !armazenado(rec);
  }
  /* só a reserva manual vence em 24 h; a do processo da venda vale até o contrato ser armazenado (REGRAS-TRAVADAS.md) */
  function semPrazo(emCurso, valores) {
    var a = norm(lerCol(valores || {}, "ARMAZENOU CONTRATO COMPRA").v), c = norm(lerCol(valores || {}, "PROCESSO DA VENDA").v);
    return a !== "SIM" && a !== "AGIO" && (!!emCurso || c === "INICIADO" || c === "FINALIZADO");
  }
  function reservaSemPrazo(pageId, valores) { var p = procDe(pageId); return semPrazo(p && !p.assinadoEm, valores); }
  var AVISO_TRAVA = "Preenchido pelo formulário da venda";
  // 17/12: a data da compra e venda não é do formulário: é o dia em que o contrato é gerado
  function avisoTrava(nome) { return norm(nome) === "DATA DA VENDA" ? "Preenchida quando o contrato é gerado" : AVISO_TRAVA; }
  function clicar(pageId) {
    if (procDe(pageId)) return procDe(pageId).situacao === "ABERTO" ? abrirFormulario(pageId) : abrirCartao(pageId);
    var rec = vendaPorId(pageId), nome = nomeCasa(rec);
    janela({ titulo: nome, sub: "Começar o processo da venda", corpo: '<div class="es-bloco"><h3>Esta casa foi vendida?</h3><div class="es-passos"><div><span>1</span><span>Ela fica <b>reservada no mapa</b>, sem prazo, até o contrato ser assinado. Aí vira VENDIDA.</span></div>' +
      '<div><span>2</span><span>Abre o formulário da venda. Você preenche a sua parte e manda o link para o corretor.</span></div><div><span>3</span><span>Se o formulário não for finalizado em <b>24 horas</b>, você começa a receber alertas. A reserva não cai.</span></div></div><p class="es-erro" id="es-ini-erro" role="alert" style="color:#C0392B;font-weight:600"></p></div>',
      pe: '<button type="button" class="es-bt claro" data-ac="fechar">Voltar</button><button type="button" class="es-bt" data-ac="iniciar">Sim, criar venda</button>',
      acoes: { iniciar: async function (b) {
        b.disabled = true; var r = await pedir("iniciar", { pageId: pageId });
        if (!r || !r.ok) { b.disabled = false; document.getElementById("es-ini-erro").textContent = F.erroTxt(r && r.erro); return; }
        guardar(pageId, r); abrirFormulario(pageId, r);
      } } });
  }
  function nomeCasa(rec) { var v = (rec && rec.valores) || {}, c = getV(v, "CASA"); return String(getV(v, "ENDEREÇO") || "Casa").trim() + (c != null && c !== "" ? " · CASA " + c : ""); }

  // ---------- janela (uma só) ----------
  var JAN = null, VOLTA = null;
  function janela(op) {
    var ov = document.getElementById("es-ov");
    if (!ov) {
      ov = document.createElement("div"); ov.id = "es-ov"; ov.className = "es-ov"; document.body.appendChild(ov);
      ov.addEventListener("click", function (ev) {
        if (ev.target === ov) return fechar();
        var b = ev.target.closest("[data-ac]"); if (!b || b.disabled) return;
        if (b.dataset.ac === "fechar") return fechar();
        if (JAN && JAN.acoes && JAN.acoes[b.dataset.ac]) JAN.acoes[b.dataset.ac](b);
      });
      document.addEventListener("keydown", function (ev) {
        if (!ov.classList.contains("on")) return;
        if (ev.key === "Escape" && !ov.querySelector(".es-ops:not([hidden])")) { ev.stopPropagation(); fechar(); }
        if (ev.key === "Tab") { var l = [].filter.call(ov.querySelectorAll("button,input,textarea,a[href],select"), function (x) { return !x.disabled && x.offsetParent; }); if (!l.length) return;
          if (ev.shiftKey && document.activeElement === l[0]) { ev.preventDefault(); l[l.length - 1].focus(); } else if (!ev.shiftKey && document.activeElement === l[l.length - 1]) { ev.preventDefault(); l[0].focus(); } }
      }, true);
    }
    if (!ov.classList.contains("on")) VOLTA = document.activeElement;
    JAN = op;
    ov.innerHTML = '<div class="es-jan" role="dialog" aria-modal="true" aria-label="' + esc(op.titulo) + '"><div class="cab"><div><div class="t">' + esc(op.titulo) + '</div><div class="s">' + esc(op.sub || "") + '</div></div><button type="button" class="x" data-ac="fechar" aria-label="Fechar">✕</button></div><div class="corpo">' + op.corpo + '</div><div class="pe">' + (op.pe || "") + "</div></div>";
    ov.classList.add("on"); document.body.style.overflow = "hidden"; ov.querySelector(".x").focus();
    return ov.querySelector(".corpo");
  }
  function fechar() {
    var ov = document.getElementById("es-ov"); if (!ov || !ov.classList.contains("on")) return;
    var f = JAN && JAN.aoFechar; JAN = null; ov.classList.remove("on"); ov.innerHTML = ""; document.body.style.overflow = "";
    if (VOLTA && VOLTA.isConnected) VOLTA.focus(); VOLTA = null; if (f) f();
  }
  var quando = function (iso) { return iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""; };
  // 17/12 (dono): "deixa escrito quem devolveu"
  function quemDevolveu(x) { return "Devolvida" + (x.devolvidoPor ? " por " + x.devolvidoPor : "") + (x.devolvidoEm ? ", " + quando(x.devolvidoEm).replace(",", "") : ""); }
  function textoPrazo(p) {
    if (!p || p.situacao !== "ABERTO") return "";
    var h = Math.round((Date.parse(p.venceEm) - Date.now()) / 36e5), a = Math.abs(h);
    return h < 0 || p.atrasado ? "Atrasado há " + (a >= 48 ? Math.round(a / 24) + " dias" : Math.max(a, 1) + " h") : h < 1 ? "Falta menos de 1 h para finalizar" : "Faltam " + h + " h para finalizar";
  }

  function porque(x) {
    var f = (x.faltas || []).map(function (y) { return y.texto; });
    return "Não dá para finalizar. " + (f.length === 1 ? "Falta: " : "Faltam " + f.length + " itens: ") + f.slice(0, 3).join(", ") + (f.length > 3 ? " e mais " + (f.length - 3) : "") + ".";
  }

  // ---------- formulário do Hudson ----------
  async function abrirFormulario(pageId, pronto) {
    var rec = vendaPorId(pageId), nome = nomeCasa(rec), form = null, sub, pe, rodape;
    var corpo = janela({ titulo: nome, sub: "Formulário da venda", corpo: '<span class="es-lendo">Carregando…</span>', pe: "", aoFechar: function () { if (typeof recarregarCamposCasa === "function") recarregarCamposCasa(pageId); }, acoes: {
      copiar: async function (b) { var i = document.getElementById("es-link-i"); try { await navigator.clipboard.writeText(i.value); } catch (x) { i.select(); document.execCommand("copy"); } b.textContent = "Copiado"; setTimeout(function () { b.textContent = "Copiar link"; }, 1800); },
      novo: async function (b) { if (!confirm("Criar um link novo? O link antigo para de funcionar na hora.")) return; b.disabled = true; var r = await pedir("link", { pageId: pageId, novo: true }); b.disabled = false; if (r.ok) document.getElementById("es-link-i").value = r.link; else toast(F.erroTxt(r.erro)); },
      finalizar: async function (b) {
        // 17/12 (dono): faltando informação não finaliza, e diz o que falta
        if (form) { await form.esperar(); if (!form.estado().podeFinalizar) { form.apontar(); toast(porque(form.estado())); return; } b = document.querySelector("#es-ov [data-ac=finalizar]") || b; }
        b.disabled = true; b.textContent = "Finalizando…"; var r = await pedir("finalizar", { pageId: pageId });
        if (r && r.erro === "FALTA_PREENCHER" && form) { var n = await pedir("ver", { pageId: pageId }); if (n && n.ok) { guardar(pageId, n); form.atualizar(n); rodape(n); form.apontar(); toast(porque(n)); return; } }
        if (!r || !r.ok) { b.textContent = "Finalizar"; b.disabled = false; toast(F.erroTxt(r && r.erro)); return; }
        guardar(pageId, r); fechar(); toast("Venda finalizada ✓ A Secretaria de Vendas já pode gerar o contrato.");
      },
      trocar: async function (b) { b.disabled = true; if (form) await form.esperar(); trocarCasa(pageId); },
      pix: async function () { if (form) await form.esperar(); pixSinal(pageId, function () { abrirFormulario(pageId); }); },
      cancelar: function () { pedirMotivo(pageId, "Cancelar a venda", "A casa volta a ficar disponível no mapa e tudo o que foi preenchido e anexado nesta venda é limpo da planilha.", "cancelar", "Cancelar a venda"); } } });
    var e = pronto || await pedir("ver", { pageId: pageId });
    if (!JAN || !corpo.isConnected) return;
    if (!e || !e.ok) { corpo.innerHTML = '<div class="es-bloco">' + esc(F.erroTxt(e && e.erro)) + "</div>"; return; }
    var aberto = e.situacao === "ABERTO";
    corpo.innerHTML = (e.devolvidoMotivo ? '<div class="es-obs" style="margin:0"><b>' + esc(quemDevolveu(e)) + ':</b> ' + esc(e.devolvidoMotivo) + "</div>" : "") +
      (aberto ? '<section class="es-bloco es-casa"><div><h3>Casa da venda</h3><p>' + esc(nome) + '</p></div><button type="button" class="es-bt claro" data-ac="trocar">Trocar a casa</button></section>' +
        '<section class="es-bloco"><h3>Link do corretor</h3><p class="es-sub">Copie e mande ao corretor. Ele só vê a parte dele e não precisa de login.</p><div class="es-link"><input id="es-link-i" readonly aria-label="Link do corretor" value="Gerando…"><button type="button" class="es-bt" data-ac="copiar">Copiar link</button><button type="button" class="es-bt claro" data-ac="novo">Link novo</button></div></section>' : "") +
      // 17/12/2026 (Morais): o Pix do sinal sai daqui, do formulário da venda
      '<section class="es-bloco es-casa"><div><h3>Pix do sinal</h3><p class="es-sub" style="font-weight:400">QR Code e copia e cola para o comprador mandar o sinal.</p></div><button type="button" class="es-bt" data-ac="pix">Gerar Pix do sinal</button></section>' +
      '<div id="es-form"></div>';
    sub = document.querySelector("#es-ov .cab .s"); pe = document.querySelector("#es-ov .pe");
    rodape = function (x) {
      if (!pe.isConnected) return; sub.textContent = "Formulário da venda" + (textoPrazo(procDe(pageId)) ? " · " + textoPrazo(procDe(pageId)) : "");
      pe.innerHTML = x.situacao !== "ABERTO" ? '<button type="button" class="es-bt claro" data-ac="fechar">Fechar</button>' :
        (x.podeFinalizar ? "" : '<div class="es-porque" role="status">' + esc(porque(x)) + "</div>") +
        '<button type="button" class="es-bt claro" data-ac="cancelar">Cancelar a venda</button><button type="button" class="es-bt' + (x.podeFinalizar ? "" : " trava") + '" data-ac="finalizar">Finalizar</button>';
    };
    guardar(pageId, e); rodape(e);
    form = F.montar(document.getElementById("es-form"), { estado: e, interno: true, chamar: function (a, c) { return pedir(a, Object.assign({ pageId: pageId }, c)); },
      aoMudar: function (x) { guardar(pageId, x); rodape(x); }, verArquivo: function (esp, n) { verArquivo(pageId, esp, n); } });
    if (aberto) pedir("link", { pageId: pageId }).then(function (r) { var i = document.getElementById("es-link-i"); if (i) i.value = r && r.ok ? r.link : "Não consegui gerar o link agora"; });
    // o corretor preenche ao mesmo tempo: atualiza de minuto em minuto enquanto a janela está aberta
    var t = setInterval(async function () { if (!document.getElementById("es-form")) return clearInterval(t); if (document.visibilityState !== "visible") return; var r = await pedir("ver", { pageId: pageId }); if (r && r.ok && document.getElementById("es-form")) { form.atualizar(r); guardar(pageId, r); rodape(r); } }, 60000);
  }
  /* 17/12/2026 (dono): "em vez de ter que gerar tudo novamente, ele só muda a casa e já transfere tudo para lá". Só entram as casas
     que hoje mostram o botão "Criar venda +"; quem confere de verdade é o servidor. */
  function casasLivres(menos) {
    var base = typeof DADOS !== "undefined" ? (DADOS.hub && DADOS.hub.length ? DADOS.hub : DADOS.set) || [] : [];
    return base.filter(function (r) { return semT(r.id) !== semT(menos) && !procDe(r.id) && !temCliente(r) && !armazenado(r) && String(getV(r.valores, "ENDEREÇO") || "").trim(); })
      .map(function (r) { return { id: r.id, nome: nomeCasa(r), reservada: norm(getV(r.valores, "RESERVADA")) === "SIM" }; })
      .sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR", { numeric: true }); });
  }
  function trocarCasa(pageId) {
    var de = nomeCasa(vendaPorId(pageId)), livres = casasLivres(pageId), MAX = 40;
    var voltar = '<button type="button" class="es-bt claro" data-ac="voltar">Voltar ao formulário</button>';
    function escolher() {
      var corpo = janela({ titulo: "Trocar a casa", sub: "Hoje a venda é da " + de, corpo: '<div class="es-bloco"><div class="es-c"><label for="es-busca">Para qual casa?</label><input id="es-busca" type="search" placeholder="Digite o endereço" autocomplete="off"></div><div class="es-casas" id="es-lista"></div></div>', pe: voltar,
        acoes: { voltar: function () { abrirFormulario(pageId); } } });
      var l = corpo.querySelector("#es-lista"), i = corpo.querySelector("#es-busca");
      function listar() {
        var q = norm(i.value).split(" ").filter(Boolean), achou = livres.filter(function (c) { var n = norm(c.nome); return q.every(function (p) { return n.indexOf(p) >= 0; }); });
        l.innerHTML = achou.slice(0, MAX).map(function (c) { return '<button type="button" data-para="' + esc(c.id) + '"><span>' + esc(c.nome) + "</span>" + (c.reservada ? "<small>Reservada</small>" : "") + "</button>"; }).join("") +
          (achou.length > MAX ? '<div class="es-vazio">Mais ' + (achou.length - MAX) + " casas: digite parte do endereço.</div>" : !achou.length ? '<div class="es-vazio">Nenhuma casa disponível com esse endereço.</div>' : "");
      }
      i.oninput = listar; l.onclick = function (ev) { var b = ev.target.closest("[data-para]"); if (b) confirmar(livres.find(function (c) { return c.id === b.dataset.para; })); };
      listar(); i.focus();
    }
    function confirmar(c) {
      janela({ titulo: "Trocar a casa", sub: "Confira antes de trocar", corpo: '<div class="es-bloco"><div class="es-dados"><div><small>Sai de</small><span>' + esc(de) + "</span></div><div><small>Vai para</small><span>" + esc(c.nome) + "</span></div></div>" +
        (c.reservada ? '<div class="es-obs">A ' + esc(c.nome) + " está marcada como reservada. Confirme se a reserva é deste cliente.</div>" : "") +
        '<div class="es-passos" style="margin-top:14px"><div><span>1</span><span>Vai tudo junto: dados, documentos, dados do corretor, observações e o prazo.</span></div><div><span>2</span><span>O link do corretor continua o mesmo.</span></div>' +
        "<div><span>3</span><span>A " + esc(de) + " volta a ficar disponível no mapa e a " + esc(c.nome) + " fica reservada.</span></div></div>" +
        '<div class="es-obs">Confira se a aprovação da Caixa e o valor do sinal valem para a casa nova.</div><p class="es-erro" id="es-troca-erro" role="alert" style="color:#C0392B;font-weight:600"></p></div>',
        pe: '<button type="button" class="es-bt claro" data-ac="voltar">Escolher outra</button><button type="button" class="es-bt" data-ac="ok">Trocar a casa</button>',
        acoes: { voltar: escolher, ok: async function (b) {
          b.disabled = true; b.textContent = "Trocando…"; var r = await pedir("trocar", { pageId: pageId, para: c.id });
          if (!r || !r.ok) { b.disabled = false; b.textContent = "Trocar a casa"; var er = document.getElementById("es-troca-erro"); if (er) er.textContent = F.erroTxt(r && r.erro); return; }
          delete MAPA[semT(pageId)]; guardar(c.id, r); toast("Casa trocada ✓ Tudo foi para a " + c.nome + ".");
          if (typeof carregarPlanilha === "function") carregarPlanilha("set");
          if (document.getElementById("es-ov").classList.contains("on")) abrirFormulario(c.id, r);
        } } });
    }
    escolher();
  }
  function pedirMotivo(pageId, titulo, texto, acao, botaoTxt) {
    janela({ titulo: titulo, sub: nomeCasa(vendaPorId(pageId)), corpo: '<div class="es-bloco"><p style="margin:0 0 12px">' + esc(texto) + '</p><div class="es-c"><label for="es-motivo">Motivo</label><input id="es-motivo" maxlength="280" autocomplete="off"><span class="es-erro" role="alert"></span></div></div>',
      pe: '<button type="button" class="es-bt claro" data-ac="fechar">Voltar</button><button type="button" class="es-bt verm" data-ac="ok">' + esc(botaoTxt) + "</button>",
      acoes: { ok: async function (b) {
        var m = document.getElementById("es-motivo"), er = m.parentNode.querySelector(".es-erro");
        if (m.value.trim().length < 5) { er.textContent = "Escreva o motivo."; m.focus(); return; }
        b.disabled = true; var r = await pedir(acao, { pageId: pageId, motivo: m.value.trim() });
        if (!r || !r.ok) { b.disabled = false; er.textContent = F.erroTxt(r && r.erro); return; }
        guardar(pageId, r); fechar(); toast(acao === "cancelar" ? "Venda cancelada ✓" : "Devolvido ao Gestor de Vendas ✓");
        if (acao === "cancelar" && typeof carregarPlanilha === "function") carregarPlanilha("set");
      } } });
    document.getElementById("es-motivo").focus();
  }
  async function verArquivo(pageId, esp, n) {
    var w = window.open("", "_blank");                       // aberto no clique: o navegador do celular bloqueia depois do await
    var r = await pedir("arquivo", { pageId: pageId, espaco: esp, n: n });
    if (!r || !r.ok) { if (w) w.close(); toast(F.erroTxt(r && r.erro)); return; }
    if (w) { w.opener = null; w.location.replace(r.url); } else location.href = r.url;
  }

  // ---------- sirene ----------
  function sirene() {
    var alvo = document.getElementById("es-sirene"); if (!alvo) return;
    var l = ATIVA && SETOR_ATUAL === "Gestor de Vendas" ? Object.keys(MAPA).map(function (k) { return MAPA[k]; }).filter(function (p) { return p.atrasado; }) : [];
    if (!l.length) { alvo.innerHTML = ""; return; }
    var nomes = l.map(function (p) { return nomeCasa(vendaPorId(p.pageId)); });
    alvo.innerHTML = '<div class="es-sirene" role="alert"><span class="luz" aria-hidden="true"><svg viewBox="0 0 48 48"><g class="giro"><path d="M24 3v7M7.500 9.500l5 5M40.500 9.500l-5 5M2 26h6M40 26h6" stroke="#FFD34D" stroke-width="3.500" stroke-linecap="round"/><path d="M12 36V28a12 12 0 0 1 24 0v8z" fill="#FF5A47"/></g><path d="M24 20a8 8 0 0 0-8 8v5" stroke="#fff" stroke-width="2.500" fill="none" stroke-linecap="round"/><rect x="8" y="36" width="32" height="8" rx="3" fill="#fff"/></svg></span>' +
      '<div class="tx"><div class="t">' + (l.length === 1 ? "1 processo de venda em atraso" : l.length + " processos de venda em atraso") + '</div><div class="l">Verifique imediatamente: ' + esc(nomes.slice(0, 4).join(", ")) + (nomes.length > 4 ? " e mais " + (nomes.length - 4) : "") + '</div></div><button type="button" class="es-bt" id="es-sirene-bt">Ver agora</button></div>';
    document.getElementById("es-sirene-bt").onclick = function () { if (l.length === 1) abrirFormulario(l[0].pageId); else abaSetor("esteira"); };
  }

  // ---------- kanban ----------
  var BUSCA = "", ATV = "[]";
  function cartoes() {
    var base = (DADOS.hub && DADOS.hub.length ? DADOS.hub : DADOS.set) || [], out = {};
    ETAPAS.forEach(function (x) { out[x[0]] = []; });
    var b = norm(BUSCA);
    base.forEach(function (rec) {
      var p = procDe(rec.id), cg = getV(rec.valores, "CONTRATO GERADO"), sens = rec.sens || {}, ks = Object.keys(sens).find(function (k) { return norm(k) === "CONTRATO GERADO"; });
      var e = etapaDe({ valores: rec.valores, cliente: temCliente(rec), processo: p, geradoPorFora: (Array.isArray(cg) ? cg.length > 0 : !!cg) || !!(ks && sens[ks]) });
      if (!e) return;
      var nome = nomeCasa(rec); if (b && norm(nome + " " + (getV(rec.valores, "SETOR") || "") + " " + (getV(rec.valores, "CORRETOR") || "")).indexOf(b) < 0) return;
      var sit = !p || p.situacao !== "ABERTO" ? corSituacao(rec.valores) : "", dv = getV(rec.valores, "DATA DA VENDA");
      out[e.etapa].push({ id: rec.id, end: String(getV(rec.valores, "ENDEREÇO") || "Casa").trim(), casa: String(getV(rec.valores, "CASA") == null ? "" : getV(rec.valores, "CASA")), dv: dv ? dm(Date.parse(String(dv).slice(0, 10) + "T12:00:00Z"), Date.now()) : "", na: naEtapa(PASSAGENS[semT(rec.id)], e.etapa, p, Date.now()), nome: nome, p: p, pend: e.pendencias, atrasado: !!(p && p.atrasado) || (sit === "sit2" || sit === "sit3") && e.etapa !== "formulario", sit: sit,
        dias: dv ? Math.max(0, Math.floor((Date.now() - Date.parse(String(dv).slice(0, 10) + "T12:00:00Z")) / 864e5)) : null });
    });
    Object.keys(out).forEach(function (k) { out[k].sort(function (a, c) { return (c.atrasado - a.atrasado) || ((c.dias || 0) - (a.dias || 0)); }); });
    return out;
  }
  /* atividade da Juliana (16/12): do formulário finalizado até o contrato de compra e venda ser gerado. Sai da situação da
     venda, então some sozinha na devolução e volta quando o Hudson finaliza de novo. A do Hudson fica na página Atividades. */
  function atividades(setor) {
    if (!ATIVA || setor !== "Secretaria de Vendas") return [];
    return Object.keys(MAPA).map(function (k) { return MAPA[k]; }).filter(function (p) { return p.situacao === "FINALIZADO" && !p.contratoEm && !p.assinadoEm; }).map(function (p) {
      var rec = vendaPorId(p.pageId), cg = rec && getV(rec.valores, "CONTRATO GERADO");
      if (!rec || armazenado(rec) || (Array.isArray(cg) && cg.some(function (f) { return /^CONTRATO - /i.test(String((f && (f.name || f.nome)) || "")); }))) return null;
      return { id: "esteira" + semT(p.pageId), esteira: true, obraId: rec.id, tipo: "GERAR CONTRATO DE COMPRA E VENDA", nome: "Conferir e gerar o contrato: " + nomeCasa(rec), dataInicial: p.finalizadoEm, criado: p.finalizadoEm, dataFinal: new Date(Date.parse(p.finalizadoEm) + 864e5).toISOString() };
    }).filter(Boolean);
  }
  function kanban() {
    var alvo = document.getElementById("es-kanban"); if (!alvo || !ATIVA) return;
    if (!document.getElementById("es-kb")) {
      alvo.innerHTML = '<div class="es-kb-topo"><input class="busca" type="search" id="es-kb-q" placeholder="Buscar casa, setor ou corretor" autocomplete="off" aria-label="Buscar no quadro"><span class="es-tot" id="es-tot"></span></div><div class="es-kb" id="es-kb" tabindex="0" aria-label="Esteira de vendas"></div>';
      document.getElementById("es-kb-q").oninput = function () { BUSCA = this.value; pintarKb(); };
      document.getElementById("es-kb").onclick = function (ev) { var c = ev.target.closest(".es-cart"); if (c) abrirCartao(c.dataset.id); };
    }
    pintarKb();
  }
  function pintarKb() {
    var c = cartoes(), total = 0, atr = 0, kb = document.getElementById("es-kb"), x = kb.scrollLeft;
    kb.innerHTML = ETAPAS.map(function (et) {
      var l = c[et[0]], a = l.filter(function (k) { return k.atrasado; }).length; total += l.length; atr += a;
      return '<section class="es-col"><header><div><div class="t">' + esc(et[1]) + '</div><div class="q">' + esc(et[2]) + '</div></div><span class="n' + (a ? " atr" : "") + '" title="' + (a ? a + " em atraso" : "") + '">' + l.length + '</span></header><div class="es-lista">' +
        (l.length ? l.map(function (k) {
          // três blocos (pedido do Morais, 15/12): a casa | o que falta na etapa | as datas
          var t = textoPrazo(k.p), na = k.na, devolvida = k.p && k.p.devolvido && k.p.situacao === "ABERTO";
          var data = function (rot, dia, tempo, cor) { return '<span class="dt"><small>' + rot + "</small><span>" + esc(dia) + "</span>" + (tempo ? '<b class="' + cor + '">' + esc(tempo) + "</b>" : "") + "</span>"; };
          return '<button type="button" class="es-cart' + (k.atrasado ? " atr" : "") + '" data-id="' + esc(k.id) + '"><span class="cs"><span class="e">' + esc(k.end) + "</span>" + (k.casa ? '<span class="c">Casa ' + esc(k.casa) + "</span>" : "") + '</span><span class="ft"><small>' + (k.pend.length ? "Falta" : "Nesta etapa") + (devolvida ? '<span class="es-tag am">Devolvida</span>' : "") + "</small><span>" +
            (k.pend.length ? esc(k.pend[0]) : "Nada pendente") + "</span>" + (k.pend.length > 1 ? "<em>mais " + (k.pend.length - 1) + (k.pend.length > 2 ? " pendências" : " pendência") + "</em>" : "") + (devolvida ? "<em>" + esc(quemDevolveu(k.p)) + "</em>" : "") + '</span><span class="ds">' +
            data("Entrou na etapa", na.data.replace(/^em /, "").replace(/ \(aprox\.\)$/, " aprox."), na.tempo.replace("há menos", "menos").replace("há mais", "mais"), "") +
            (t ? data("Prazo", quando(k.p.venceEm).replace(",", ""), t.replace(" para finalizar", ""), k.atrasado ? "atr" : "am")
              : k.dv ? data("Vendida em", k.dv, k.dias === 0 ? "hoje" : "há " + k.dias + (k.dias === 1 ? " dia" : " dias"), k.sit === "sit3" || k.sit === "sit2" ? "atr" : k.sit === "sit1" ? "am" : "") : "") + "</span></button>"; }).join("") : '<div class="es-vazio">Nenhuma casa nesta etapa</div>') + "</div></section>";
    }).join("");
    kb.scrollLeft = x; document.getElementById("es-tot").textContent = total + (total === 1 ? " venda em andamento" : " vendas em andamento") + (atr ? ", " + atr + " em atraso" : "");
  }
  // ---------- Pix do sinal (17/12, pedido do Morais): QR Code e copia e cola para o comprador mandar o sinal ----------
  // O servidor (pixSinalPrevia/pixSinalGerar, PORTAL-API 0185) monta o BR Code do Banco Central com a chave Pix da conta
  // da obra (ou do vendedor), o valor, a casa e o nome do comprador, e guarda cada Pix gerado. Aqui só desenha o QR.
  function qrSvg(txt) {
    if (typeof qrcode !== "function") return "";
    var q = qrcode(0, "M"); q.addData(txt); q.make();
    return q.createSvgTag({ cellSize: 6, margin: 4, scalable: true });
  }
  async function pixSinal(pageId, voltar) {
    var rec = vendaPorId(pageId), nome = nomeCasa(rec), pe0 = '<button type="button" class="es-bt claro" data-ac="voltar">Voltar</button>';
    var acoes = { voltar: voltar, gerar: async function (b) {
      var v = moedaParse(document.getElementById("es-pix-valor").value);
      if (!(v > 0)) { toast("Digite o valor do sinal."); return; }
      b.disabled = true; b.textContent = "Gerando…";
      var g = await chamar({ action: "pixSinalGerar", pageId: pageId, valor: v });
      b.disabled = false; b.textContent = "Gerar Pix";
      if (!g || !g.ok) { toast("Não gerou: " + erroTexto((g && g.erro) || "REDE")); return; }
      mostrarQr(g);
    } };
    var corpo = janela({ titulo: nome, sub: "Pix do sinal", corpo: '<span class="es-lendo">Carregando…</span>', pe: pe0, acoes: acoes });
    var r = await chamar({ action: "pixSinalPrevia", pageId: pageId });
    if (!document.body.contains(corpo)) return;
    if (!r || !r.ok) { corpo.innerHTML = '<div class="es-obs" style="margin:0">Não consegui ler a venda agora (' + esc((r && r.erro) || "REDE") + ").</div>"; return; }
    // 17/12 (Morais): confere a chave, o banco e a conta antes de gerar
    var dia = function (x) { return x ? " (" + new Date(x).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) + ")" : ""; };
    var ct = r.conta || {}, onde = ct.origem === "contrato" ? "Último contrato assinado do vendedor" + dia(ct.data) : ct.origem === "obra" ? "Conta da obra (Contas bancárias)"
      : ct.origem === "venda" ? "Alterado só para esta venda" + dia(ct.data) : ct.origem === "cadastro" ? "Cadastro do vendedor, alterado no portal" + (ct.por ? " por " + ct.por : "") + dia(ct.data) : "";
    var dados = [["Comprador", r.comprador], ["Casa", r.casa], ["Obra", r.obra], ["Recebe", ct.nome], ["Banco", ct.banco],
      ["Agência e conta", [ct.agencia ? "Ag. " + ct.agencia : "", ct.operacao ? "Op. " + ct.operacao : "", ct.numero ? "Conta " + ct.numero : ""].filter(Boolean).join(" · ")],
      ["Chave Pix", ct.chave ? ct.chave + (ct.tipoChave ? " (" + ({ cpf: "CPF", cnpj: "CNPJ", email: "e-mail", telefone: "telefone", aleatoria: "aleatória" }[ct.tipoChave] || ct.tipoChave) + ")" : "") : ""], ["Veio de", onde]].filter(function (x) { return x[1]; });
    corpo.innerHTML = (r.falta.length ? '<section class="es-bloco es-falta"><h3>Falta para gerar o Pix</h3><ul>' + r.falta.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul></section>" : "") +
      '<section class="es-bloco" id="es-pix-dados"><h3>Dados do Pix</h3><div class="es-dados" style="margin-top:10px">' + dados.map(function (x) { return "<div><small>" + esc(x[0]) + "</small><span>" + esc(x[1]) + "</span></div>"; }).join("") + "</div>" +
      // 18/12 (Morais): "Alterar dados" antes de gerar, com a pergunta "só para esta venda ou para todos" e o registro de quem alterou
      '<div class="es-pix-alt"><button type="button" class="es-bt claro" data-ac="alterar">Alterar dados</button>' +
      (r.alteracoes && r.alteracoes.length ? '<small class="es-quem">' + r.alteracoes.slice(0, 3).map(function (a) { return "Alterado " + esc(quando(a.em)) + " por " + esc(a.por) + (a.escopo === "todos" ? " (para todos)" : " (só esta venda)"); }).join("<br>") + "</small>" : "") + "</div>" +
      '<label class="es-pix-v"><small>Valor do sinal (R$)</small><input id="es-pix-valor" inputmode="decimal" value="' + esc(r.valor ? F.brl(r.valor) : "") + '" placeholder="0,00"></label>' +
      '<p class="es-sub">Confira a chave e a conta acima antes de gerar. O comprador vê a mensagem com a casa e o nome dele na hora de pagar. Alguns bancos não mostram essa mensagem no extrato.</p></section>' +
      '<div id="es-pix-qr"></div>' +
      (r.gerados.length ? '<section class="es-bloco"><h3>Pix já gerados</h3><div class="es-dados" style="margin-top:10px">' + r.gerados.map(function (g) { return "<div><small>" + esc(quando(g.criado_em)) + " por " + esc(g.criado_por) + "</small><span>R$ " + esc(F.brl(g.valor)) + (g.recebido_em ? " · recebido" + (g.recebido_data ? " em " + esc(String(g.recebido_data).slice(0, 10).split("-").reverse().join("/")) : "") : "") + "</span></div>"; }).join("") + "</div></section>" : "");
    var pe = corpo.parentNode.querySelector(".pe");
    pe.innerHTML = pe0 + (r.falta.length ? "" : '<button type="button" class="es-bt" data-ac="gerar">Gerar Pix</button>');
    acoes.alterar = function () { editarConta(); };
    function editarConta() {
      var sec = document.getElementById("es-pix-dados"); if (!sec) return;
      var esc0 = "", campo = function (k, rot, v, extra) { return '<div class="es-c"><label for="es-pa-' + k + '">' + rot + '</label><input id="es-pa-' + k + '" value="' + esc(v || "") + '"' + (extra || "") + "></div>"; };
      sec.innerHTML = "<h3>Alterar dados do Pix</h3>" +
        '<div class="es-grade" style="margin-top:10px">' + campo("titular_nome", "Recebe (titular)", ct.nome || r.vendedor) + campo("banco", "Banco", ct.banco) + campo("agencia", "Agência", ct.agencia, ' inputmode="numeric"') +
        campo("operacao", "Operação", ct.operacao, ' inputmode="numeric"') + campo("conta", "Conta", ct.numero) + campo("pix_chave", "Chave Pix", ct.chave, ' autocapitalize="off" spellcheck="false"') + "</div>" +
        '<div class="es-c" style="margin-top:12px"><span class="es-rot">Vale para</span><div class="es-op es-pix-esc"><button type="button" data-esc="venda">Só para esta venda</button><button type="button" data-esc="todos">Para todas as vendas deste vendedor</button></div>' +
        '<small class="es-quem">"Para todas" muda o cadastro do vendedor. Fica registrado quem alterou e quando.</small></div>';
      sec.onclick = function (ev) { var b = ev.target.closest("[data-esc]"); if (!b) return; esc0 = b.dataset.esc; [].forEach.call(sec.querySelectorAll("[data-esc]"), function (x) { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", x === b ? "true" : "false"); }); };
      pe.innerHTML = '<button type="button" class="es-bt claro" data-ac="cancelarAlt">Cancelar</button><button type="button" class="es-bt" data-ac="salvarAlt">Salvar</button>';
      acoes.cancelarAlt = function () { pixSinal(pageId, voltar); };
      acoes.salvarAlt = async function (b) {
        if (!esc0) { toast("Escolha: só para esta venda ou para todas as vendas deste vendedor."); return; }
        var dadosNovos = {}; ["titular_nome", "banco", "agencia", "operacao", "conta", "pix_chave"].forEach(function (k) { dadosNovos[k] = document.getElementById("es-pa-" + k).value.trim(); });
        if (!dadosNovos.banco) { toast("Preencha o banco."); return; }
        if (!dadosNovos.pix_chave && !dadosNovos.conta) { toast("Preencha a chave Pix ou a conta."); return; }
        b.disabled = true; b.textContent = "Salvando…";
        var g = await chamar({ action: "pixContaAlterar", pageId: pageId, escopo: esc0, dados: dadosNovos });
        b.disabled = false; b.textContent = "Salvar";
        if (!g || !g.ok) { toast("Não salvou: " + ({ CHAVE_INVALIDA: "a chave Pix não é um CPF, CNPJ, e-mail, telefone ou chave aleatória válida", FALTA_BANCO: "preencha o banco", FALTA_CHAVE_OU_CONTA: "preencha a chave Pix ou a conta", SEM_VENDEDOR: "a venda não tem vendedor no cadastro; use só para esta venda" }[g && g.erro] || erroTexto((g && g.erro) || "REDE"))); return; }
        toast(esc0 === "todos" ? "Alterado no cadastro do vendedor." : "Alterado só para esta venda.");
        pixSinal(pageId, voltar);
      };
      var i = document.getElementById("es-pa-banco"); if (i) i.focus();
    }
    function mostrarQr(g) {
      var alvo = document.getElementById("es-pix-qr"); if (!alvo) return;
      alvo.innerHTML = '<section class="es-bloco es-pix"><h3>Pix de R$ ' + esc(F.brl(g.valor)) + (g.novo ? "" : " (o mesmo de antes)") + '</h3>' +
        '<div class="es-pix-qr" id="es-pix-img">' + qrSvg(g.payload) + "</div>" +
        '<div class="es-link"><input id="es-pix-cc" readonly aria-label="Pix copia e cola" value="' + esc(g.payload) + '"><button type="button" class="es-bt" data-pix="copiar">Copiar</button><button type="button" class="es-bt claro" data-pix="baixar">Baixar QR</button></div></section>';
      alvo.onclick = async function (ev) {
        var b = ev.target.closest("[data-pix]"); if (!b) return;
        if (b.dataset.pix === "copiar") { var i = document.getElementById("es-pix-cc"); try { await navigator.clipboard.writeText(i.value); } catch (x) { i.select(); document.execCommand("copy"); } b.textContent = "Copiado"; setTimeout(function () { b.textContent = "Copiar"; }, 1800); }
        else baixarQr(g);
      };
      alvo.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
    function baixarQr(g) {
      var svg = document.querySelector("#es-pix-img svg"); if (!svg) return;
      var img = new Image(), url = URL.createObjectURL(new Blob([new XMLSerializer().serializeToString(svg)], { type: "image/svg+xml" }));
      img.onload = function () {
        var c = document.createElement("canvas"); c.width = c.height = 600; var x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, 600, 600); x.drawImage(img, 0, 0, 600, 600); URL.revokeObjectURL(url);
        var a = document.createElement("a"); a.download = "pix-sinal-" + String(g.casa || "casa").replace(/[^\w]+/g, "-") + ".png"; a.href = c.toDataURL("image/png"); a.click();
      };
      img.src = url;
    }
  }

  // ---------- assinaturas da Clicksign no cartão (pedido do Morais, 21/12) ----------
  // Etapa "Contrato pendente de assinatura": quem já assinou e quem falta, e "Reenviar link" para quem falta.
  // Usa as mesmas ações da aba Contrato da casa (assinaturaEstado / assinaturaReenviar em /api/venda/); o servidor
  // segura o reenvio repetido (REENVIO_RECENTE) e manda só para quem ainda não assinou.
  async function vendaAcao(acao, corpo, ms) {
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, ms || 90000);
    try {
      var ir = function (aws) { var h = { "Content-Type": "application/json", "X-Sessao": TOKEN() || "" }; if (aws) h["X-Motor"] = "aws"; return fetch("/api/venda/" + acao, { method: "POST", headers: h, body: JSON.stringify(corpo), signal: ctrl.signal, cache: "no-store", credentials: "same-origin" }); };
      var r = await ir(false), o; try { o = await r.json(); } catch (x) { o = null; }
      if (!o && r.status === 503) { r = await ir(true); try { o = await r.json(); } catch (x) { o = null; } }   // Cloudflare sem fôlego: repete na AWS (igual à aba Contrato)
      if (!o) return { ok: false, erro: "RESPOSTA_INVALIDA (" + r.status + ")" };
      if (o.usarAntigo) return { ok: false, erro: "ABRA_A_CASA" };
      return o;
    } catch (x) { return { ok: false, erro: "SEM_RESPOSTA" }; }
    finally { clearTimeout(t); }
  }
  var ASS_MSG = {
    SEM_ENVELOPE: "Este contrato ainda não foi enviado pela Clicksign.", NINGUEM_PENDENTE: "Todos já assinaram. Não há link para reenviar.",
    ENVELOPE_NAO_ATIVO: "O envelope não está aguardando assinaturas (foi assinado, cancelado ou é rascunho).", ASSINATURA_OCUPADA: "Outra pessoa está mexendo nas assinaturas desta venda. Tente de novo em instantes.",
    SEM_RESPOSTA: "A Clicksign demorou a responder. Tente de novo.", ABRA_A_CASA: "Abra a casa (aba Contrato) para ver as assinaturas.", SEM_PERMISSAO: "Você não tem acesso às assinaturas desta venda."
  };
  function assMsg(r) {
    var e = String((r && r.erro) || "");
    if (e === "REENVIO_RECENTE") { var m = Number(r.minutos) || 10; return "O link foi reenviado há pouco. Espere " + m + " minuto" + (m === 1 ? "" : "s") + " para reenviar de novo."; }
    return ASS_MSG[e] || "Não consegui ler as assinaturas (" + e + ").";
  }
  function assData(d) { var t = Date.parse(d || ""); if (!t) return ""; var x = new Date(t); return ("0" + x.getDate()).slice(-2) + "/" + ("0" + (x.getMonth() + 1)).slice(-2) + " " + ("0" + x.getHours()).slice(-2) + "h" + ("0" + x.getMinutes()).slice(-2); }
  async function assinaturas(pageId, corpo) {
    var alvo = document.getElementById("es-cart-ass"); if (!alvo) return;
    var est = { sig: null, msg: "", ok: "", ocupado: "ler" };
    var pintar = function () {
      if (!alvo.isConnected) return;
      var l = est.sig || [], falta = l.filter(function (s) { return s.situacao === "pendente"; }).length, ass = l.filter(function (s) { return s.situacao === "assinou"; }).length;
      alvo.innerHTML = '<section class="es-bloco es-ass"><h3>Assinaturas na Clicksign</h3>' +
        (est.sig ? '<p class="es-sub">' + (l.length ? ass + " de " + l.length + " assinaram" + (falta ? ". Falta" + (falta === 1 ? " 1 pessoa" : "m " + falta + " pessoas") + "." : ".") : "Nenhum signatário no envelope.") + "</p>" : "") +
        (est.ocupado === "ler" && !est.sig ? '<p class="es-sub">Consultando a Clicksign…</p>' : "") +
        (l.length ? '<div class="es-docs">' + l.map(function (s) {
          var k = s.situacao === "assinou" ? "ok" : s.situacao === "recusou" ? "ruim" : "pend";
          return '<div class="es-doc ' + k + '"><span class="ic" aria-hidden="true">' + (k === "ok" ? "✓" : k === "ruim" ? "✗" : "…") + '</span><div style="min-width:0"><div class="n">' + esc(s.nome || "Signatário") + '</div><div class="r">' + esc(s.papel || "") + (s.email ? " · " + esc(s.email) : "") + "</div></div>" +
            '<div class="b"><span class="es-tag ' + (k === "ok" ? "ok" : k === "ruim" ? "atr" : "am") + '">' + (k === "ok" ? "Assinou" + (s.data ? " " + esc(assData(s.data)) : "") : k === "ruim" ? "Recusou" : "Não assinou") + "</span></div></div>";
        }).join("") + "</div>" : "") +
        (est.msg ? '<div class="es-obs" role="alert">' + esc(est.msg) + "</div>" : "") + (est.ok ? '<div class="es-obs es-ok" role="status">' + esc(est.ok) + "</div>" : "") +
        '<div class="es-ass-bt"><button type="button" class="es-bt claro" data-as="ler"' + (est.ocupado ? " disabled" : "") + ">" + (est.ocupado === "ler" ? "Atualizando…" : "Atualizar") + "</button>" +
        (falta ? '<button type="button" class="es-bt" data-as="reenviar"' + (est.ocupado ? " disabled" : "") + ">" + (est.ocupado === "reenviar" ? "Reenviando…" : "Reenviar link para quem falta") + "</button>" : "") + "</div></section>";
    };
    var ler = async function () {
      est.ocupado = "ler"; est.msg = ""; pintar();
      var r = await vendaAcao("assinaturaEstado", { pageId: pageId });
      if (!alvo.isConnected) return;
      est.ocupado = "";
      if (r && r.ok) { est.sig = r.signatarios || []; if (!r.envelope) est.msg = ASS_MSG.SEM_ENVELOPE; } else est.msg = assMsg(r);
      pintar();
    };
    alvo.onclick = async function (ev) {
      var b = ev.target.closest("[data-as]"); if (!b || est.ocupado) return;
      est.ok = "";
      if (b.dataset.as === "ler") return ler();
      var n = (est.sig || []).filter(function (s) { return s.situacao === "pendente"; }).length;
      if (!confirm("Reenviar o link de assinatura? " + (n === 1 ? "A pessoa que ainda não assinou recebe" : "As " + n + " pessoas que ainda não assinaram recebem") + " de novo o e-mail da Clicksign.")) return;
      est.ocupado = "reenviar"; est.msg = ""; pintar();
      var r = await vendaAcao("assinaturaReenviar", { pageId: pageId });
      if (!alvo.isConnected) return;
      est.ocupado = "";
      if (r && r.signatarios) est.sig = r.signatarios;
      if (r && r.ok) { var p = Number(r.pendentes) || 0; est.ok = "Link reenviado. " + (p === 1 ? "1 pessoa recebe" : p + " pessoas recebem") + " o e-mail da Clicksign de novo."; }
      else est.msg = assMsg(r);
      pintar();
    };
    await ler();
  }

  async function abrirCartao(pageId) {
    var rec = vendaPorId(pageId); if (!rec) return;
    var p = procDe(pageId), cg = getV(rec.valores, "CONTRATO GERADO"), ks = Object.keys(rec.sens || {}).find(function (k) { return norm(k) === "CONTRATO GERADO"; });
    var e = etapaDe({ valores: rec.valores, cliente: temCliente(rec), processo: p, geradoPorFora: (Array.isArray(cg) && cg.length > 0) || !!(ks && rec.sens[ks]) }) || { etapa: "", pendencias: [] };
    var i = ETAPAS.findIndex(function (x) { return x[0] === e.etapa; }), sit = p && p.situacao === "ABERTO" ? "" : corSituacao(rec.valores);
    var atraso = p && p.atrasado ? "O formulário passou das 24 horas." : sit === "sit3" ? "Mais de 45 dias e ainda não recebeu do banco." : sit === "sit2" ? "Tempo corrido maior que 45 dias." : sit === "sit1" ? "Tempo corrido maior que 20 dias." : "";
    var pas = PASSAGENS[semT(pageId)], na = i >= 0 ? naEtapa(pas, e.etapa, p, Date.now()) : null;
    var val = function (n, data) { var v = getV(rec.valores, n); if (v == null || v === "") return ""; return data ? String(v).slice(0, 10).split("-").reverse().join("/") : v; };
    var din = function (n) { var v = getV(rec.valores, n); return v ? "R$ " + F.brl(v) : ""; };
    var linhas = [["Data da venda", val("DATA DA VENDA", true)], ["Valor do contrato", din("VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)")], ["Valor financiado", din("VALOR FINANCIADO")], ["Corretor", val("CORRETOR")], ["Imobiliária", val("IMOBILIÁRIA")], ["Correspondente", val("CORRESPONDENTE")], ["Banco", val("BANCO")], ["Setor", val("SETOR")]].filter(function (x) { return x[1]; });
    var gestor = SETOR_ATUAL === "Gestor de Vendas";
    var corpo = janela({ titulo: nomeCasa(rec), sub: i >= 0 ? "Etapa " + (i + 1) + " de " + ETAPAS.length + ": " + ETAPAS[i][1] : "Venda",
      corpo: (atraso ? '<div class="es-obs" style="margin:0"><b>Em atraso:</b> ' + esc(atraso) + "</div>" : "") +
        (p && p.devolvido && p.situacao === "ABERTO" ? '<div class="es-obs" style="margin:0"><b>' + esc(quemDevolveu(p)) + ":</b> " + esc(p.devolvido) + "</div>" : "") +
        '<section class="es-bloco es-falta' + (e.pendencias.length ? "" : " pronto") + '"><h3>' + (e.pendencias.length ? "O que falta nesta etapa" : "Nada pendente nesta etapa") + "</h3>" + (i >= 0 ? "Responsável: " + esc(ETAPAS[i][2]) + (textoPrazo(p) ? ". " + esc(textoPrazo(p)) : "") + "." : "") + (na ? "<br>Entrou " + esc(na.data) + (na.tempo ? ", <b>" + esc(na.tempo) + "</b> nesta etapa" : "") + "." : "") + (e.pendencias.length ? "<ul>" + e.pendencias.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>" : "") + "</section>" +
        '<div id="es-cart-docs"></div>' + (linhas.length ? '<section class="es-bloco"><h3>Dados da venda</h3><div class="es-dados" style="margin-top:10px">' + linhas.map(function (x) { return "<div><small>" + esc(x[0]) + "</small><span>" + esc(x[1]) + "</span></div>"; }).join("") + "</div></section>" : "") +
        (e.etapa === "assinatura" ? '<div id="es-cart-ass"></div>' : "") +
        '<section class="es-bloco"><h3>Esteira</h3><div class="es-passos" style="margin-top:8px">' + ETAPAS.map(function (x, n) { return '<div class="' + (n < i ? "ok" : n === i ? "agora" : "dep") + '"><span>' + (n < i ? "✓" : n === i ? "➜" : "○") + "</span><span>" + esc(x[1]) + (n === i && na ? "<small>entrou " + esc(na.data) + (na.tempo ? ", " + esc(na.tempo) : "") + "</small>" : n < i && passou(pas, x[0], Date.now()) ? "<small>" + esc(passou(pas, x[0], Date.now())) + "</small>" : "") + "</span></div>"; }).join("") + "</div></section>",
      pe: (p && p.situacao === "ABERTO" ? '<button type="button" class="es-bt" data-ac="form">Abrir o formulário</button>' : "") +
        (p && p.situacao === "FINALIZADO" && !p.contratoEm && !p.assinadoEm ? '<button type="button" class="es-bt claro" data-ac="devolver">Devolver ao Gestor de Vendas</button>' : "") +
        '<button type="button" class="es-bt claro" data-ac="pix">Gerar Pix do sinal</button>' +
        '<button type="button" class="es-bt az" data-ac="casa">' + (e.etapa === "contrato" && !gestor ? "Conferir e gerar o contrato" : "Abrir a casa") + "</button>",
      acoes: { form: function () { abrirFormulario(pageId); }, pix: function () { pixSinal(pageId, function () { abrirCartao(pageId); }); }, casa: function () { VOLTA = null; fechar(); abrirObra(pageId); if (e.etapa === "contrato" && !gestor) setTimeout(function () { pnTrocarAba("contrato"); }, 50); },
        devolver: function () { pedirMotivo(pageId, "Devolver ao Gestor de Vendas", "Escreva o que está errado. O Gestor de Vendas recebe este texto no WhatsApp e o corretor lê no link dele. O formulário reabre e as 24 horas recomeçam.", "devolver", "Devolver"); } } });
    if (e.etapa === "assinatura") assinaturas(pageId, corpo);
    if (!p) return;
    var r = await pedir("ver", { pageId: pageId }), alvo = document.getElementById("es-cart-docs");
    if (!alvo || !corpo.isConnected || !r || !r.ok) return;
    var c = r.corretor || {}, docs = (r.docs || []).filter(function (d) { return d.ok; });
    var dados = [["Celular do comprador 1", c.telefone], ["E-mail do comprador 1", c.email], ["Celular do comprador 2", c.telefone2], ["E-mail do comprador 2", c.email2], ["Corretor", c.nome], ["Permuta confirmada com o Júlio", r.veiculo && r.hudson && r.hudson.julio ? quando(r.hudson.julioEm) + " por " + (r.hudson.julioPor || "") : ""], ["Celular do corretor", c.telefoneCorretor], ["Iniciado", quando(r.iniciadoEm) + " por " + (r.iniciadoPor || "")], ["Finalizado", r.finalizadoEm ? quando(r.finalizadoEm) + " por " + (r.finalizadoPor || "") : ""]].filter(function (x) { return x[1]; });
    var obs = r.hudson && r.hudson.observacoes;
    alvo.innerHTML = (obs ? '<section class="es-bloco" style="margin-bottom:14px"><h3>Observações do Gestor de Vendas</h3><div class="es-texto" style="margin-top:6px">' + esc(obs) + "</div></section>" : "") + '<section class="es-bloco"><h3>Documentos conferidos</h3><div class="es-docs" style="margin-top:8px">' + (docs.length ? docs.map(function (d) {
      return '<div class="es-doc ok"><span class="ic" aria-hidden="true">✓</span><div style="min-width:0"><div class="n">' + esc(d.rotulo) + '</div><div class="r">' + esc(d.resumo) + "</div>" + (d.avisos || []).map(function (a) { return '<div class="a">' + esc(a) + "</div>"; }).join("") + F.quemConferiu(d) + (d.duvidas || []).map(function (x) { return '<div class="a">A IA leu com dúvida: ' + esc(x.rotulo) + " (" + esc(x.valor) + ")" + (x.motivo ? ". " + esc(x.motivo) : "") + "</div>"; }).join("") + '</div><div class="b">' + d.arquivos.map(function (a, n) { return '<button type="button" class="es-bt az" data-esp="' + d.espaco + '" data-n="' + n + '">Ver' + (d.arquivos.length > 1 ? " " + (n + 1) : "") + "</button>"; }).join("") + "</div></div>"; }).join("") : '<div class="es-vazio">Nenhum documento aceito ainda</div>') +
      '</div></section><section class="es-bloco" style="margin-top:14px"><h3>Contatos e processo</h3><div class="es-dados" style="margin-top:10px">' + dados.map(function (x) { return "<div><small>" + esc(x[0]) + "</small><span>" + esc(x[1]) + "</span></div>"; }).join("") + "</div>" + (r.veiculo ? '<div class="es-obs">' + esc(r.obsVeiculo) + "</div>" : "") + "</section>";
    alvo.onclick = function (ev) { var b = ev.target.closest("[data-esp]"); if (b) verArquivo(pageId, b.dataset.esp, Number(b.dataset.n)); };
  }

  // ---------- liga na tela ----------
  function repintar(nova) {
    var ab = document.querySelector('#view-setor .tab[data-t="esteira"]');
    if (nova && ab && typeof SETOR_ATUAL !== "undefined" && SETOR_ATUAL && typeof abasDoSetor === "function") {
      var l = abasDoSetor(SETOR_ATUAL), k = l.indexOf("esteira");
      if (k >= 0) { ab.style.display = ""; var prox = document.querySelector('#view-setor .tab[data-t="' + l[k + 1] + '"]'); if (prox) prox.parentNode.insertBefore(ab, prox); }
      if (DADOS.set && DADOS.set.length && naPlanilha("set")) { renderTabela("set"); aplicarFiltros("set"); }
    }
    document.querySelectorAll("#set-wrap td.es-td").forEach(function (td) { var r = vendaPorId(td.parentNode.dataset.id); if (r) { var h = botao(r); if (td.dataset.h !== h) { td.innerHTML = h; td.dataset.h = h; } } });
    if (typeof atualizarBadgesSetores === "function") atualizarBadgesSetores();
    if (typeof repintarAtividades === "function" && SETOR_ATUAL === "Secretaria de Vendas") { var sg = JSON.stringify(atividades(SETOR_ATUAL)); if (sg !== ATV) { ATV = sg; repintarAtividades(); } }
    sirene(); if (document.getElementById("es-kb") && document.getElementById("st-esteira").style.display !== "none") pintarKb();
  }
  async function distrato(pageId, motivo) { if (!ATIVA || !procDe(pageId)) return; var r = await pedir("distrato", { pageId: pageId, motivo: motivo, confirmado: true }); if (r && r.ok) { delete MAPA[semT(pageId)]; repintar(false); } }
  raiz.Esteira = Object.assign(api, { ativa: function () { return ATIVA; }, carregar: carregar, botao: botao, naPlanilha: naPlanilha, travado: travado, reservaSemPrazo: reservaSemPrazo, avisoTrava: avisoTrava, clicar: clicar, sirene: sirene, kanban: kanban, distrato: distrato, abrirCartao: abrirCartao, formulario: abrirFormulario, pixSinal: pixSinal, atividades: atividades });
  setInterval(function () { if (ATIVA && document.visibilityState === "visible") carregar(); }, 120000);
})(typeof window !== "undefined" ? window : this);
