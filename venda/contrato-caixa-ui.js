/* 22/12/2026 (Morais) — CONTRATO DA CAIXA na aba Andamento do cartão da casa de rua (vendas.html), etapa 3. A pessoa sobe o
   PDF; o servidor confere que o contrato é desta casa e deste cliente e só então anexa (coluna CONTRATO DE FINANCIAMENTO) e
   manda ao Mais Controle. O que foi lido (data e valores) aparece para conferir; os campos só são preenchidos no clique,
   pelo mesmo editar() de quem digita. Só no programa novo: /api/venda/contratoCaixa* (PORTAL-API 0273). A caixa só aparece
   quando o servidor responde (a chave pvContratoCaixa* decide quem vê). */
(function () {
  "use strict";
  var TETO = 10 * 1024 * 1024;
  var MSG = { ARQUIVO_GRANDE: "O PDF passa de 10 MB.", SO_PDF: "Escolha o contrato em PDF.", JA_TEM_CONTRATO: "Já há um contrato anexado nesta casa.",
    LEITURA_FALHOU: "Não consegui ler o contrato. Tente de novo.", SEM_PERMISSAO_TESTES: "Perfil TESTES não grava.", MODO_TESTE: "Perfil TESTES não grava.",
    NAO_AUTORIZADO: "A sessão venceu. Entre de novo no portal.", TRAVA_OCUPADA: "Já está sendo conferido. Espere um minuto.",
    MC_PROCESSANDO: "Já está sendo conferido. Espere um minuto.", CHAVE_IA_FALTANDO: "A leitura por IA não está configurada.",
    ARQUIVO_REPETIDO: "Este arquivo já está anexado em outro lugar desta venda." };
  var CAMPOS = [["ASSINOU E ARMAZENOU CONTRATO DO BANCO?", "Assinou e armazenou", function () { return "SIM"; }],
    ["DATA DE ASSINATURA DO CONTRATO", "Data da assinatura", function (l) { return l.data || null; }],
    ["VALOR FINANCIADO", "Financiamento", function (l) { return l.financiado; }],
    ["VALOR DO FGTS", "FGTS", function (l) { return l.fgts; }],
    ["VALOR DO SUBSÍDIO", "Subsídio", function (l) { return l.subsidio; }]];
  var guardado = {};   /* pageId -> {estado, lido, msg, erro}: o painel é redesenhado a cada gravação */
  var ocupado = false;

  async function pedir(caminho, corpo) {
    try {
      var r = await fetch(caminho, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "X-Sessao": (S && S.token) || "" }, body: JSON.stringify(corpo) });
      return await r.json();
    } catch (e) { return { ok: false, erro: "SEM_CONEXAO", mensagem: "Sem conexão com o portal. Tente de novo." }; }
  }
  function html(pageId) {
    if (location.hostname !== "portal.moraisengenhariaeconstrucao.com") return "";
    return '<div id="cx-box" data-pid="' + esc(pageId) + '" hidden></div>';
  }
  function caixa(pageId) { var b = document.getElementById("cx-box"); return b && b.getAttribute("data-pid") === pageId ? b : null; }
  function el(tag, classe, texto) { var e = document.createElement(tag); if (classe) e.className = classe; if (texto != null) e.textContent = texto; return e; }
  function botao(texto, classe, ao) { var b = el("button", classe, texto); b.type = "button"; b.disabled = ocupado; b.addEventListener("click", ao); return b; }
  function br(iso) { return String(iso || "").split("-").reverse().join("/"); }
  function reais(n) { return Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }

  function pintar(pageId) {
    var box = caixa(pageId), g = guardado[pageId];
    if (!box || !g || !g.estado) return;
    var arqs = g.estado.arquivos || [];
    box.hidden = false; box.textContent = "";
    box.appendChild(el("div", "cx-titulo", "Contrato da Caixa"));
    if (arqs.length) {
      var lin = el("div", "cb-lin"); lin.appendChild(el("b", null, "✓ Contrato anexado"));
      arqs.forEach(function (a) {
        if (a.url && /^https:\/\//.test(a.url)) lin.appendChild(botao(a.nome, "cb-ver", function () { abrir(pageId, a.nome); }));
        else lin.appendChild(el("span", null, a.nome));
      });
      box.appendChild(lin);
      if (g.estado.mc) box.appendChild(el("div", "cb-mc", "Mais Controle: " + g.estado.mc));
    }
    if (g.lido && !SO_LEITURA) box.appendChild(quadroLido(pageId, g.lido));
    if (!SO_LEITURA) {
      var bts = el("div", "cb-bts");
      if (!arqs.length) {
        var f = el("input"); f.type = "file"; f.accept = "application/pdf,.pdf"; f.hidden = true;
        f.addEventListener("change", function () { var x = f.files[0]; f.value = ""; subir(pageId, x); });
        bts.appendChild(botao("Subir contrato da Caixa", "cd-bt pri", function () { f.click(); }));
        bts.appendChild(f);
      } else bts.appendChild(botao("Enviar de novo ao Mais Controle", "cd-bt", function () { reenviar(pageId); }));
      box.appendChild(bts);
      if (!arqs.length) box.appendChild(el("div", "cb-nota", "PDF até 10 MB. A IA confere se é desta casa e deste cliente antes de anexar."));
    }
    var m = el("div", "cb-msg" + (g.erro ? " err" : ""), g.msg || ""); m.setAttribute("role", "status"); box.appendChild(m);
  }
  function quadroLido(pageId, lido) {
    var q = el("div", "cx-lido");
    q.appendChild(el("div", null, "Lido no contrato. Confira antes de preencher:"));
    CAMPOS.slice(1).forEach(function (c) {
      var v = c[2](lido);
      q.appendChild(el("div", "cx-lin", c[1] + ": " + (v == null ? "não lido" : (c[0].indexOf("DATA") === 0 ? br(v) : reais(v)))));
    });
    q.appendChild(botao("Preencher os campos", "cd-bt pri", function () { preencher(pageId, lido); }));
    return q;
  }
  function dizer(pageId, texto, erro) { var g = guardado[pageId] || (guardado[pageId] = {}); g.msg = texto || ""; g.erro = !!erro; pintar(pageId); }
  function erroTxt(r) {
    var e = String((r && r.erro) || "");
    if (e === "NAO_CONFERE") return "Não anexei. " + (r.motivos || []).join(" ");
    if (/^COLUNA_FALTANDO/.test(e)) return "Falta criar a coluna CONTRATO DE FINANCIAMENTO na base de vendas.";
    return (r && r.mensagem) || MSG[e] || "Não deu certo" + (e ? " (" + e + ")" : "") + ".";
  }
  /* 22/12 (Morais, "na hora"): o robô responde em instantes; a linha do Mais Controle se atualiza sozinha (até 3 min) */
  async function acompanhar(pageId) {
    for (var i = 0; i < 36; i++) {
      var g = guardado[pageId];
      if (!g || !g.estado || !/^pedido ao robô/.test(g.estado.mc || "")) return;
      await new Promise(function (ok) { setTimeout(ok, 5000); });
      if (!caixa(pageId)) return;
      await ler(pageId);
    }
  }
  async function ler(pageId) {
    var r = await pedir("/api/venda/contratoCaixaEstado", { action: "contratoCaixaEstado", pageId: pageId });
    if (!r || !r.ok) return;   /* desligada para este perfil, outra base ou sem a coluna: a caixa não aparece */
    (guardado[pageId] || (guardado[pageId] = {})).estado = r;
    pintar(pageId);
  }
  function base64(f) {
    return new Promise(function (ok, falha) {
      var rd = new FileReader();
      rd.onload = function () { ok(String(rd.result).split(",")[1]); };
      rd.onerror = falha; rd.readAsDataURL(f);
    });
  }
  async function subir(pageId, f) {
    if (ocupado || !f) return;
    if (!/\.pdf$/i.test(f.name)) return dizer(pageId, MSG.SO_PDF, true);
    if (!f.size) return dizer(pageId, "O arquivo está vazio.", true);
    if (f.size > TETO) return dizer(pageId, MSG.ARQUIVO_GRANDE, true);
    ocupado = true; dizer(pageId, "Conferindo o contrato… pode levar um minuto.");
    var r;
    try {
      r = await pedir("/api/venda/contratoCaixa", { action: "contratoCaixa", pageId: pageId,
        arquivo: { nome: f.name, mime: "application/pdf", base64: await base64(f) } });
    } catch (e) { r = { ok: false, mensagem: "Não consegui ler o arquivo." }; }
    ocupado = false;
    if (!r || !r.ok) return dizer(pageId, erroTxt(r), true);
    var g = guardado[pageId] || (guardado[pageId] = {});
    g.lido = r.lido || null; g.msg = "É o contrato desta casa. Anexado."; g.erro = false;
    await ler(pageId);
    acompanhar(pageId);
  }
  async function reenviar(pageId) {
    if (ocupado) return;
    ocupado = true; dizer(pageId, "Pedindo o envio…");
    var r = await pedir("/api/venda/contratoCaixa", { action: "contratoCaixa", pageId: pageId });
    ocupado = false;
    if (!r || !r.ok) return dizer(pageId, erroTxt(r), true);
    dizer(pageId, "");
    await ler(pageId);
    acompanhar(pageId);
  }
  /* o link vale poucos minutos: pede um novo a cada clique (a janela abre antes, para o navegador não bloquear) */
  async function abrir(pageId, nome) {
    var w = window.open("", "_blank");
    var r = await pedir("/api/venda/contratoCaixaEstado", { action: "contratoCaixaEstado", pageId: pageId });
    var a = ((r && r.arquivos) || []).find(function (x) { return x.nome === nome; });
    if (a && a.url && w) { w.opener = null; w.location.replace(a.url); return; }
    if (w) w.close();
    dizer(pageId, w ? "Não consegui abrir o contrato. Tente de novo." : "O navegador bloqueou a janela. Libere os pop-ups do portal.", true);
  }
  async function preencher(pageId, lido) {
    if (ocupado) return;
    ocupado = true; dizer(pageId, "Preenchendo…");
    var faltou = [];
    for (var i = 0; i < CAMPOS.length; i++) {
      var v = CAMPOS[i][2](lido), c = campoPorNome(CAMPOS[i][0]);
      if (v == null) continue;
      if (!c) { faltou.push(CAMPOS[i][1]); continue; }
      await editar(pageId, c.nome, c.tipo, v);
    }
    ocupado = false;
    var g = guardado[pageId]; if (g) g.lido = null;
    dizer(pageId, faltou.length ? "Preenchido, menos: " + faltou.join(", ") + "." : "Campos preenchidos.", faltou.length > 0);
    await recarregarCamposCasa(pageId);
    pnRedesenhar();
  }
  /* depois que o painel entrou na página */
  function montar(pageId) {
    if (!caixa(pageId)) return;
    pintar(pageId);
    ler(pageId);
  }

  window.ContratoCaixaUI = { html: html, montar: montar };
})();
