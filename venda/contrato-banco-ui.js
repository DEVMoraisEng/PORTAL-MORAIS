/* 22/12/2026 (Morais) — CONTRATO DO BANCO na aba Andamento do cartão da casa de condomínio (vendas.html), dentro de BANCO E
   CORRESPONDENTE. O "Assinou e armazenou contrato do banco?" é o campo que já existia. Aqui se anexa o contrato: o portal
   marca SIM, lê a data de assinatura no próprio contrato, mostra quem armazenou e quando, manda ao Mais Controle junto com
   os outros contratos (robô mc-anexos) e BLOQUEIA o Distrato até segunda ordem (o servidor confere de novo).
   Só no programa novo: /api/upload (o arquivo vai direto para o Storage) e /api/venda/contratoBanco* (PORTAL-API 0245). */
(function () {
  "use strict";
  var COL = "CONTRATO DO BANCO", ASSINOU = "ASSINOU E ARMAZENOU CONTRATO DO BANCO?", DATA = "DATA DE ASSINATURA DO CONTRATO NO BANCO";
  var TETO = 20 * 1024 * 1024, TIPOS = { pdf: "application/pdf", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" };
  var MSG = { SEM_CONTRATO_BANCO: "O contrato ainda não foi anexado.", SO_CONDOMINIO: "Só para casa de condomínio.", ARQUIVO_GRANDE: "O arquivo passa de 20 MB.",
    MODO_TESTE: "Perfil TESTES não grava.", SEM_PERMISSAO_TESTES: "Perfil TESTES não grava.", SEM_PERMISSAO: "Sem permissão para gravar.",
    NAO_AUTORIZADO: "A sessão venceu. Entre de novo no portal.", TRAVA_OCUPADA: "Já está sendo enviado. Espere um minuto." };
  var ocupado = false, espera = null, voltas = 0;

  function norm(s) { return String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().replace(/\s+/g, " ").trim(); }
  function temColuna() { return !!(COND && COND.colunas || []).find(function (c) { return norm(c.nome) === COL; }); }
  function linha(id) { return COND && COND.linhas.find(function (l) { return l.id === id; }); }
  function tem(l) { return cdTemArq(cdVal(l, COL)); }

  function dica(l) {
    if (String(cdVal(l, ASSINOU) || "").toUpperCase() !== "SIM") return "";
    if (temColuna() && !tem(l)) return "Falta anexar o contrato do banco.";
    return cdVal(l, DATA) ? "" : "Falta a data da assinatura no banco.";
  }
  function html(l) {
    if (!temColuna()) return "";
    return '<div class="cb-dica" id="cb-dica">' + esc(dica(l)) + '</div><div id="cb-arq">' + htmlArquivo(l) + "</div>";
  }
  function htmlArquivo(l) {
    var ja = tem(l), h = "";
    if (ja) h += '<div class="cb-lin"><b>✓ Contrato do banco armazenado</b><span id="cb-nomes"></span></div><div class="cb-mc" id="cb-mc"></div>';
    if (!SO_LEITURA) {
      h += '<div class="cb-bts"><button type="button" class="cd-bt' + (ja ? "" : " pri") + '" id="cb-anexar">' + (ja ? "Anexar outro contrato" : "Anexar contrato do banco") + "</button>" +
        (ja ? '<button type="button" class="cd-bt" id="cb-reenviar">Enviar de novo ao Mais Controle</button>' : "") +
        '<input type="file" id="cb-file" accept=".pdf,.jpg,.jpeg,.png,.webp" hidden></div>';
    }
    return h + '<div class="cb-nota">' + (ja ? "Distrato bloqueado até segunda ordem." : "PDF ou foto, até 20 MB. A data é lida do contrato, ele vai para o Mais Controle e o Distrato desta unidade fica bloqueado até segunda ordem.") +
      '</div><div class="cb-msg" id="cb-msg" role="status"></div>';
  }
  function dizer(t, erro) { var e = document.getElementById("cb-msg"); if (e) { e.textContent = t || ""; e.className = "cb-msg" + (erro ? " err" : ""); } }
  function erroTxt(r, padrao) { var e = String((r && r.erro) || ""); return (r && r.mensagem) || MSG[e] || (/^COLUNA_FALTANDO/.test(e) ? "Falta criar a coluna CONTRATO DO BANCO na base de vendas." : (padrao || "Não gravou.") + (e ? " (" + e + ")" : "")); }

  async function pedir(caminho, corpo) {
    try {
      var r = await fetch(caminho, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "X-Sessao": (S && S.token) || "" }, body: JSON.stringify(corpo) });
      return await r.json();
    } catch (e) { return { ok: false, erro: "SEM_CONEXAO", mensagem: "Sem conexão com o portal. Tente de novo." }; }
  }
  function nomeArquivo(ext, d) {
    var z = function (n) { return ("0" + n).slice(-2); };
    return "Contrato do banco " + d.getFullYear() + "-" + z(d.getMonth() + 1) + "-" + z(d.getDate()) + " " + z(d.getHours()) + "h" + z(d.getMinutes()) + "." + ext;
  }
  async function subir(id, f, ext) {
    var tipo = TIPOS[ext];
    var a = await pedir("/api/upload/iniciar", { apelido: "venda-cond", pagina: id, coluna: COL, nome: nomeArquivo(ext, new Date()), tamanho: f.size, tipo: tipo });
    if (!a || a.ok !== true || !a.url) return a || { ok: false };
    try {
      var p = await fetch(a.url, { method: "PUT", headers: { "Content-Type": tipo }, body: f });
      if (!p.ok) return { ok: false, erro: "UPLOAD_FALHOU " + p.status };
    } catch (e) { return { ok: false, mensagem: "O envio do arquivo caiu. Nada foi anexado; tente de novo." }; }
    return pedir("/api/upload/concluir", { upload_id: a.upload_id });
  }
  /* o arquivo entrou: a linha local já conta com ele e o Distrato apaga na hora */
  function marcar(id, somar) {
    var l = linha(id); if (!l) return;
    if (somar) { l.v[COL] = (Number(cdVal(l, COL)) || 0) + 1; }
    if (COND_ABERTA !== id) return;
    var cx = document.getElementById("cb-arq"); if (cx) { cx.innerHTML = htmlArquivo(l); ligar(l); }
    distrato(l);
  }
  function distrato(l) { var d = document.querySelector("#cd-card .cd-dist"); if (d) d.outerHTML = condDistratoHtml(l); }
  /* o servidor já gravou: mostra no campo da aba e na linha local */
  function mostrar(id, coluna, valor) {
    var l = linha(id); if (!l) return;
    var c = COND.colunas.find(function (x) { return norm(x.nome) === norm(coluna); }); if (!c) return;
    l.v[c.nome] = valor;
    var el = cdAndAcha("data-and-key", id + "|" + c.nome); if (el) el.value = valor;
    atualizarDica(id);
  }
  function br(iso) { return String(iso || "").split("-").reverse().join("/"); }
  async function lerData(id) {
    var r = await pedir("/api/venda/contratoBancoLer", { action: "contratoBancoLer", pageId: id });
    if (r && r.ok) mostrar(id, DATA, r.data);
    if (COND_ABERTA !== id) return;
    if (r && r.ok) return dizer("Data lida do contrato: " + br(r.data) + (r.antes ? " (antes estava " + br(r.antes) + ")" : "") + ". Confira.");
    if (r && r.erro === "NAO_E_CONTRATO") return dizer("Atenção: este arquivo não parece ser o contrato do banco. Confira o que foi anexado.", true);
    dizer("Não consegui ler a data no contrato. Preencha a data da assinatura no campo acima.", true);
  }
  function atualizarDica(id) { var l = linha(id), e = document.getElementById("cb-dica"); if (l && e && COND_ABERTA === id) { e.textContent = dica(l); distrato(l); } }

  async function mandar(id) {
    voltas = 0;
    var r = await pedir("/api/venda/contratoBanco", { action: "contratoBanco", pageId: id });
    if (r && r.ok) mostrar(id, ASSINOU, "SIM");
    if (COND_ABERTA !== id) return;
    if (!r || !r.ok) return falhaMc("O contrato está armazenado, mas o envio ao Mais Controle não foi pedido: " + erroTxt(r) + " Clique em Enviar de novo.");
    var mc = document.getElementById("cb-mc"); if (mc) mc.textContent = "Mais Controle: " + r.mc;
  }
  function falhaMc(t) { var e = document.getElementById("cb-mc"); if (e) e.textContent = t; }
  function travar(sim) { ocupado = sim; ["cb-anexar", "cb-reenviar"].forEach(function (i) { var b = document.getElementById(i); if (b) b.disabled = sim; }); }
  async function anexar(id, f) {
    if (ocupado || !f) return;
    var ext = (String(f.name).split(".").pop() || "").toLowerCase();
    if (!TIPOS[ext]) return dizer("Escolha um PDF ou uma foto (JPG, PNG ou WEBP).", true);
    if (!f.size) return dizer("O arquivo está vazio.", true);
    if (f.size > TETO) return dizer(MSG.ARQUIVO_GRANDE, true);
    var l = linha(id);
    if (!tem(l) && !confirm("Anexar \"" + f.name + "\" como contrato do banco?\n\nO Distrato desta unidade fica bloqueado até segunda ordem.")) return;
    travar(true); dizer("Enviando o arquivo…");
    try {
      var r = await subir(id, f, ext);
      if (!r || r.ok !== true) return dizer(erroTxt(r, "Não anexou."), true);
      marcar(id, true); travar(true);
      dizer("Armazenado. Lendo a data no contrato…");
      await mandar(id);
      ler(id);
      await lerData(id);
    } finally { travar(false); }
  }
  /* nomes com link e a situação no Mais Controle; só quando há contrato */
  async function ler(id) {
    var r = await pedir("/api/venda/contratoBancoEstado", { action: "contratoBancoEstado", pageId: id });
    if (!r || !r.ok || COND_ABERTA !== id) return;
    var n = document.getElementById("cb-nomes"), mc = document.getElementById("cb-mc");
    if (n) {
      n.textContent = "";
      (r.arquivos || []).forEach(function (a) {
        var e = document.createElement(a.url && /^https:\/\//.test(a.url) ? "button" : "span");
        e.textContent = a.nome;
        if (e.tagName === "BUTTON") { e.type = "button"; e.className = "cb-ver"; e.addEventListener("click", function () { abrir(id, a.nome); }); }
        var li = document.createElement("div"); li.appendChild(e);
        var q = document.createElement("div"); q.className = "cb-quem";
        q.textContent = a.em ? "Armazenado em " + a.em.replace(" ", " às ") + (a.quem ? " por " + a.quem : "") : "Colocado direto no Notion";
        li.appendChild(q); n.appendChild(li);
      });
    }
    if (mc && r.mc) mc.textContent = "Mais Controle: " + r.mc;
    /* 22/12: o envio sai na hora; a situação se atualiza sozinha (até 3 min) */
    clearTimeout(espera);
    if (/^pedido ao robô/.test(r.mc || "") && voltas++ < 36) espera = setTimeout(function () { if (COND_ABERTA === id) ler(id); }, 5000);
  }
  /* o link vale poucos minutos: pede um novo a cada clique (a janela abre antes, para o navegador não bloquear) */
  async function abrir(id, nome) {
    var w = window.open("", "_blank");
    var r = await pedir("/api/venda/contratoBancoEstado", { action: "contratoBancoEstado", pageId: id });
    var a = ((r && r.arquivos) || []).find(function (x) { return x.nome === nome; });
    if (a && a.url && w) { w.opener = null; w.location.replace(a.url); return; }
    if (w) w.close();
    dizer(w ? "Não consegui abrir o contrato. Tente de novo." : "O navegador bloqueou a janela do contrato. Libere os pop-ups do portal.", true);
  }
  function ligar(l) {
    var f = document.getElementById("cb-file"), b = document.getElementById("cb-anexar"), r = document.getElementById("cb-reenviar");
    if (b && f) { b.addEventListener("click", function () { f.click(); });
      f.addEventListener("change", function () { var x = f.files[0]; f.value = ""; anexar(l.id, x); }); }
    if (r) r.addEventListener("click", async function () { if (ocupado) return; travar(true); dizer("Pedindo o envio…"); try { await mandar(l.id); dizer(""); ler(l.id); } finally { travar(false); } });
  }
  /* depois que o cartão entrou na página */
  function montar(l) { if (!temColuna()) return; ligar(l); if (tem(l)) ler(l.id); }

  window.ContratoBancoUI = { html: html, montar: montar, atualizarDica: atualizarDica };
})();
