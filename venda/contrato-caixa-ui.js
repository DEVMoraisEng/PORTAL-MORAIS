/* 22/12/2026 (Morais) — CONTRATO DA CAIXA na aba Andamento do cartão da casa de rua (vendas.html), etapa 3. A pessoa sobe o
   PDF; o servidor confere que o contrato é desta casa e deste cliente e só então anexa (coluna CONTRATO DE FINANCIAMENTO) e
   manda ao Mais Controle. O que foi lido (data e valores) fica guardado e aparece ao lado do que está nos campos; só
   é preenchido quando a pessoa confirma (23/12), pelo mesmo editar() de quem digita. Só no programa novo: /api/venda/contratoCaixa* (PORTAL-API 0273). A caixa só aparece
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
    ["VALOR DO SUBSÍDIO", "Subsídio", function (l) { return l.subsidio; }],
    ["VALOR DA PARCELA", "Parcela", function (l) { return l.parcela; }],
    ["TEVE FGTS?", "Teve FGTS", function (l) { return l.fgts > 0 ? "SIM" : null; }],
    ["AGÊNCIA", "Agência", function (l) { return l.agencia; }]];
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
    if (g.estado.lido && !SO_LEITURA) box.appendChild(quadroLido(pageId, g.estado.lido));
    if (!SO_LEITURA) {
      var bts = el("div", "cb-bts");
      if (!arqs.length) {
        var f = el("input"); f.type = "file"; f.accept = "application/pdf,.pdf"; f.hidden = true;
        f.addEventListener("change", function () { var x = f.files[0]; f.value = ""; subir(pageId, x); });
        bts.appendChild(botao("Subir contrato da Caixa", "cd-bt pri", function () { f.click(); }));
        bts.appendChild(f);
      } else {
        if (!g.estado.lido) bts.appendChild(botao("Ler os valores do contrato", "cd-bt pri", function () { lerValores(pageId); }));
        bts.appendChild(botao("Enviar de novo ao Mais Controle", "cd-bt", function () { reenviar(pageId); }));
      }
      box.appendChild(bts);
      if (!arqs.length) box.appendChild(el("div", "cb-nota", "PDF até 10 MB. A IA confere se é desta casa e deste cliente antes de anexar."));
    }
    var m = el("div", "cb-msg" + (g.erro ? " err" : ""), g.msg || ""); m.setAttribute("role", "status"); box.appendChild(m);
  }
  function atual(pageId, campo) {
    var rec = vendaPorId(pageId), V = rec && rec.valores ? rec.valores : PN_V;
    return V && campo ? getV(V, campo.nome) : null;
  }
  function igual(nome, a, b) {
    if (a == null || a === "") return false;
    if (nome.indexOf("DATA") === 0) return String(a).slice(0, 10) === b;
    if (typeof b === "number") return Math.abs(Number(a) - b) < 0.005;
    return String(a).toUpperCase() === String(b).toUpperCase();
  }
  function mostrarValor(nome, v) {
    if (v == null || v === "") return "vazio";
    if (nome.indexOf("DATA") === 0) return br(String(v).slice(0, 10));
    if (nome === "AGÊNCIA" || typeof v !== "number") return String(v);
    return reais(v);
  }
  /* o que foi lido x o que está nos campos; "falta" = o que o botão vai gravar */
  function comparar(pageId, lido) {
    return CAMPOS.map(function (c) {
      var v = c[2](lido), campo = campoPorNome(c[0]), hoje = atual(pageId, campo);
      return { nome: c[0], rotulo: c[1], lido: v, campo: campo, hoje: hoje, ok: v != null && igual(c[0], hoje, v) };
    });
  }
  function quadroLido(pageId, lido) {
    var q = el("div", "cx-lido"), linhas = comparar(pageId, lido);
    var falta = linhas.filter(function (l) { return l.lido != null && !l.ok; });
    q.appendChild(el("div", null, falta.length ? "Lido no contrato. Confira antes de confirmar:" : "✓ Os campos estão iguais ao contrato."));
    linhas.forEach(function (l) {
      if (l.lido == null) { if (l.nome !== "TEVE FGTS?") q.appendChild(el("div", "cx-lin", l.rotulo + ": não lido")); return; }
      var t = l.rotulo + ": " + mostrarValor(l.nome, l.lido);
      t += l.ok ? " ✓" : " (hoje no campo: " + mostrarValor(l.nome, l.hoje) + ")";
      q.appendChild(el("div", "cx-lin", t));
    });
    if (falta.length) q.appendChild(botao("Confirmar e preencher", "cd-bt pri", function () { preencher(pageId, lido); }));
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
    g.msg = "É o contrato desta casa. Anexado."; g.erro = false;
    await ler(pageId);
    acompanhar(pageId);
  }
  async function lerValores(pageId) {
    if (ocupado) return;
    ocupado = true; dizer(pageId, "Lendo o contrato… pode levar um minuto.");
    var r = await pedir("/api/venda/contratoCaixa", { action: "contratoCaixa", pageId: pageId, ler: true });
    ocupado = false;
    if (!r || !r.ok) return dizer(pageId, r && r.erro === "NAO_CONFERE" ? "Não li os valores. " + (r.motivos || []).join(" ") : erroTxt(r), true);
    dizer(pageId, "");
    await ler(pageId);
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
    var faltou = [], linhas = comparar(pageId, lido), mudouValor = false, robo = "";
    for (var i = 0; i < linhas.length; i++) {
      var l = linhas[i];
      if (l.lido == null || l.ok) continue;
      if (!l.campo) { faltou.push(l.rotulo); continue; }
      await editar(pageId, l.campo.nome, l.campo.tipo, l.lido);
      if (/^VALOR (FINANCIADO|DO FGTS|DO SUBSÍDIO)$/.test(l.nome)) mudouValor = true;
    }
    /* 23/12: o que o envio da aba Recebimentos fazia — o robô acerta as parcelas no Mais Controle com os valores novos */
    if (mudouValor) {
      var m = await pedir("/api/venda/recebimentoMC", { action: "recebimentoMC", pageId: pageId });
      if (m && m.ok) robo = " Pedi ao robô para conferir as parcelas no Mais Controle.";
    }
    ocupado = false;
    dizer(pageId, (faltou.length ? "Preenchido, menos: " + faltou.join(", ") + "." : "Campos preenchidos.") + robo, faltou.length > 0);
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
