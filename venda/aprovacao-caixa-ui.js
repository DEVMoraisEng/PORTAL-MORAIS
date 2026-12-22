/* 22/12/2026 (Morais) — APROVAÇÃO DA CAIXA A CONFERIR, na proposta (simulacoes.html). Quando o sistema não lê a parcela,
   o corretor digita o valor e a proposta entra com "CONFERIR APROVAÇÃO" nas observações. Ela só vira reserva ou venda
   depois de CONFERIDO aqui, ou de um arquivo novo em que a leitura ache a parcela. O servidor guarda quem e quando e
   também recusa (PORTAL-API venda/aprovacao_caixa.js, 0277). Sem resposta do servidor = não deixa seguir. */
(function (raiz) {
  "use strict";
  var MARCA = /CONFERIR APROVA[CÇ][AÃ]O/i, COLUNA = "PRINT APROVACAO CAIXA", TETO = 9 * 1024 * 1024;
  var SEM_CONFERIR = "A aprovação da CAIXA desta proposta ainda não foi conferida. Marque CONFERIDO ou troque o arquivo.";
  var ERROS = { SEM_PARCELA: "O arquivo foi anexado, mas a leitura não achou a parcela. Confira o arquivo e marque CONFERIDO, ou anexe outro.",
    LEITURA_FALHOU: "O arquivo foi anexado, mas a leitura não respondeu. Tente de novo ou marque CONFERIDO.",
    ARQUIVO_NAO_LEGIVEL: "Use um print (JPG, PNG) ou PDF.", SEM_PERMISSAO: "Sem permissão para conferir.",
    SEM_PERMISSAO_TESTES: "Perfil TESTES não grava.", NAO_AUTORIZADO: "A sessão venceu. Entre de novo no portal." };

  function precisa(p) { return MARCA.test(String((p && p.observacoes) || "")); }
  function valorDigitado(p) { var m = /CONFERIR APROVA[CÇ][AÃ]O:[^|]*?(R\$\s*[\d.]+,\d{2})/i.exec(String((p && p.observacoes) || "")); return m ? m[1] : ""; }
  async function pedir(acao, corpo) {
    if (location.hostname !== HOST_PROGRAMA_NOVO) return { ok: false, mensagem: "A conferência só funciona no endereço novo do portal." };
    try {
      var s = sessao(); corpo.action = acao;
      var r = await fetch("/api/venda/" + acao, { method: "POST", cache: "no-store",
        headers: { "Content-Type": "application/json", "X-Sessao": (s && s.token) || "" }, body: JSON.stringify(corpo) });
      return await r.json();
    } catch (e) { return { ok: false, mensagem: "Sem resposta do servidor. Tente de novo." }; }
  }
  function msg(r) { return (r && (r.mensagem || ERROS[r.erro])) || "Não consegui conferir agora. Tente de novo."; }

  /* "" = pode reservar/vender; senão o motivo para mostrar */
  async function trava(p) {
    if (!precisa(p)) return "";
    var r = await pedir("aprovacaoEstado", { pageId: p.id });
    if (r && r.ok) return r.liberada ? "" : SEM_CONFERIR;
    return "Não consegui conferir a aprovação da CAIXA. Nada foi feito; tente de novo.";
  }

  function el(id) { return document.getElementById(id); }
  function bloco(p, podeGravar) {
    if (!precisa(p)) return "";
    setTimeout(function () { atualizar(p.id); }, 0);
    var v = valorDigitado(p);
    return '<div id="ac-box" data-id="' + esc(p.id) + '" style="margin-top:14px;border:1px solid #E7C56A;background:#FFFBEF;color:#4a3a12;border-radius:8px;padding:11px 13px;font-size:13px">' +
      '<div id="ac-titulo" style="font-weight:800">⚠ Aprovação da CAIXA a conferir</div>' +
      '<div id="ac-texto" style="margin-top:4px">O sistema não leu a parcela no arquivo.' + (v ? " O corretor digitou <b>" + esc(v) + "</b>." : "") +
      ' Sem a conferência, a proposta não vira reserva nem venda.</div>' +
      (podeGravar ? '<div id="ac-botoes" style="display:flex;gap:8px;flex-wrap:wrap;margin-top:8px">' +
        '<button type="button" class="bt az" style="min-height:44px" onclick="AprovacaoCaixaUI.conferir(\'' + esc(p.id) + '\')">Marcar CONFERIDO</button>' +
        '<label class="bt" style="min-height:44px;display:inline-flex;align-items:center;border:1px solid #c9b27a;background:#fff">Trocar arquivo e ler de novo' +
        '<input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp" style="display:none" onchange="AprovacaoCaixaUI.trocar(\'' + esc(p.id) + '\',this)"></label></div>' : "") +
      '<div id="ac-msg" role="status" style="margin-top:6px"></div></div>';
  }
  function caixa(id) { var b = el("ac-box"); return b && b.getAttribute("data-id") === id ? b : null; }
  function dizer(id, t, erro) { if (!caixa(id)) return; var m = el("ac-msg"); m.textContent = t || ""; m.style.color = erro ? "#a3271b" : "inherit"; }
  function pronto(id, r) {
    if (!caixa(id)) return;
    el("ac-box").style.borderColor = "#9dd3b4"; el("ac-box").style.background = "#e7f5ec"; el("ac-box").style.color = "#14532d";
    el("ac-titulo").textContent = "✓ Aprovação da CAIXA conferida";
    el("ac-texto").textContent = (r.modo === "LIDO" ? "Arquivo novo lido, parcela " + r.parcela + ". Enviado por " : "Marcada como CONFERIDO por ") + r.quem + " em " + r.em + ".";
    var bt = el("ac-botoes"); if (bt) bt.remove();
    dizer(id, "");
    /* o aviso de "não conferida" que ficou nos botões some */
    ["prop-detAviso", "prop-siAviso"].forEach(function (i) { var a = el(i); if (a && /foi conferida/.test(a.textContent)) { a.textContent = ""; a.className = "sim-aviso"; } });
  }
  async function atualizar(id) {
    var r = await pedir("aprovacaoEstado", { pageId: id });
    if (r && r.ok) { if (r.liberada && r.modo) pronto(id, r); }
    else dizer(id, msg(r), true);
  }
  async function conferir(id) {
    if (!confirm("Marcar a aprovação da CAIXA como CONFERIDA?\n\nConfirme só depois de abrir o arquivo e ver a parcela.")) return;
    dizer(id, "Gravando…");
    var r = await pedir("aprovacaoConferir", { pageId: id });
    if (r && r.ok) pronto(id, r); else dizer(id, msg(r), true);
  }
  function base64(blob) {
    return new Promise(function (ok, erro) { var rd = new FileReader(); rd.onload = function () { ok(String(rd.result).split(",")[1]); }; rd.onerror = erro; rd.readAsDataURL(blob); });
  }
  /* foto grande vira JPEG de até 1800 px; PDF e imagem pequena vão como estão */
  async function preparar(f) {
    var ehPdf = f.type === "application/pdf" || /\.pdf$/i.test(f.name);
    if (!ehPdf && f.size > 1500 * 1024 && window.createImageBitmap) {
      try {
        var img = await createImageBitmap(f), s = Math.min(1, 1800 / Math.max(img.width, img.height)), c = document.createElement("canvas");
        c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext("2d").drawImage(img, 0, 0, c.width, c.height);
        return { nome: f.name.replace(/\.[^.]+$/, "") + ".jpg", mime: "image/jpeg", base64: c.toDataURL("image/jpeg", 0.85).split(",")[1] };
      } catch (e) { /* formato que o navegador não abre: vai como está e o servidor recusa */ }
    }
    return { nome: f.name, mime: ehPdf ? "application/pdf" : f.type, base64: await base64(f) };
  }
  async function trocar(id, input) {
    var f = input.files && input.files[0]; input.value = "";
    if (!f) return;
    if (f.size > TETO) return dizer(id, "O arquivo passa de 9 MB.", true);
    dizer(id, "Anexando o arquivo…");
    var arq;
    try {
      arq = await preparar(f);
      var resp = await fetch(SRV_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
        body: JSON.stringify({ acao: "anexarProposta", pageId: id, anexos: [{ nome: arq.nome, tipo: arq.mime, base64: arq.base64, rotulo: COLUNA }] }) });
      var x = await resp.json();
      if (!(x && x.ok && x.anexosNotion && x.anexosNotion.ok)) return dizer(id, "Não anexou. Nada mudou; tente de novo.", true);
    } catch (e) { return dizer(id, "Não anexou. Nada mudou; tente de novo.", true); }
    dizer(id, "Lendo o arquivo…");
    var r = await pedir("aprovacaoLer", { pageId: id, arquivo: arq });
    if (!caixa(id)) return;
    if (r && r.ok) pronto(id, r); else dizer(id, msg(r), true);
    if (typeof propCarregarDetalhe === "function") propCarregarDetalhe(id);
  }
  raiz.AprovacaoCaixaUI = { precisa: precisa, bloco: bloco, trava: trava, conferir: conferir, trocar: trocar };
})(window);
