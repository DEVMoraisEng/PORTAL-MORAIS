/* Esteira da venda do condomínio, na aba Simulações (24/12/2026, Morais: "cria aqui nessa aba uma esteira igual a do processo
   de venda de casas de rua, bloqueando o envio para a próxima fase só depois que o Hudson preencher e confirmar todos docs,
   cria kanbans também"). Quadro com as fases e, na fase "Documentos e dados", a janela em que o Gestor de Vendas preenche o
   que falta, abre cada documento, confirma um por um e finaliza. Só depois disso o contrato pode ser gerado.
   Servidor: PORTAL-API /api/venda/esteiraCond* (worker/src/venda/esteira_cond.js). Sem a ação ligada, a aba nem aparece.
   Visual: venda/esteira.css (o mesmo da esteira das casas de rua). */
(function (raiz) {
  "use strict";
  var FASES = [
    ["proposta", "Proposta recebida", "Reservar ou negar"], ["documentos", "Documentos e dados", "Gestor de Vendas confere"],
    ["contrato", "Geração do contrato", "Conferir e gerar"], ["assinatura", "Assinatura", "Todos assinarem"],
    ["conformidade", "Documentos e conformidade", "Correspondente e banco"], ["banco", "Contrato do banco", "Assinar e anexar"],
    ["registro", "Taxas, ITBI e registro", "Prefeitura e cartório"], ["entrega", "Vistoria e entrega", "Entregar a casa"]];
  var NOME_FASE = {}; FASES.forEach(function (f) { NOME_FASE[f[0]] = f[1]; });
  /* nome da coluna na proposta quando ele leva acento (o servidor devolve sem) */
  var COLUNA = { "CERTIDOES": "CERTIDÕES", "COMPROVANTE DE ENDERECO": "COMPROVANTE DE ENDEREÇO" };
  var TIPO_CAMPO = { cpf: ["text", "numeric"], tel: ["tel", "tel"], email: ["email", "email"], cep: ["text", "numeric"], dia: ["text", "numeric"] };
  var E = { itens: null, pode: false, busca: "", carregando: false, erro: "", aberto: null, dados: null, item: null, aviso: "", ocupado: false, devolvendo: false, ass: null };

  function e(s) { return String(s == null ? "" : s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;"); }
  function sem(s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase(); }
  function desligado() { return /[?&]teste=1\b/.test(location.search) || location.hostname !== "portal.moraisengenhariaeconstrucao.com"; }
  function token() { var s = typeof raiz.sessao === "function" ? raiz.sessao() : null; return (s && s.token) || ""; }
  async function chamarVenda(acao, corpo, tempo) {
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, tempo || 30000);
    try {
      var r = await fetch("/api/venda/" + acao, { method: "POST", cache: "no-store", signal: ac.signal,
        headers: { "Content-Type": "application/json", "X-Sessao": token() }, body: JSON.stringify(corpo || {}) });
      return await r.json();
    } catch (x) { return { ok: false, erro: "SEM_CONEXAO" }; } finally { clearTimeout(t); }
  }
  /* assinaturas na Clicksign (31/12, Morais: "na parte de assinatura coloca para poder editar os e-mails se necessário").
     Usa as mesmas ações da aba Contrato da casa; a resposta que não é JSON (servidor sem fôlego) repete pelo outro motor. */
  async function chamarAss(acao, corpo) {
    var ac = new AbortController(), t = setTimeout(function () { ac.abort(); }, 90000);
    var ir = function (aws) {
      var h = { "Content-Type": "application/json", "X-Sessao": token() }; if (aws) h["X-Motor"] = "aws";
      return fetch("/api/venda/" + acao, { method: "POST", cache: "no-store", signal: ac.signal, headers: h, body: JSON.stringify(corpo) });
    };
    try {
      var r = await ir(false), o = null; try { o = await r.json(); } catch (x) { /* não era JSON */ }
      if (!o && r.status === 503) { r = await ir(true); try { o = await r.json(); } catch (x) { /* não era JSON */ } }
      return o || { ok: false, erro: "SEM_CONEXAO" };
    } catch (x) { return { ok: false, erro: "SEM_CONEXAO" }; } finally { clearTimeout(t); }
  }
  var MSG_ASS = {
    SEM_ENVELOPE: "O contrato foi gerado, mas ainda não foi enviado para assinatura. Os e-mails são conferidos na hora do envio (aba Vendas › Casas Condomínio).",
    ENVELOPE_NAO_ATIVO: "Este contrato não está mais aguardando assinaturas (foi assinado, cancelado ou não chegou a ser enviado).",
    CONTRATO_ASSINADO: "O contrato já foi assinado por todos.", ASSINATURA_OCUPADA: "Outra pessoa está mexendo nas assinaturas desta venda. Tente de novo em um minuto.",
    EMAIL_INVALIDO: "Esse e-mail não parece válido. Confira e tente de novo.", EMAIL_IGUAL: "Esse já é o e-mail desta pessoa.",
    EMAIL_REPETIDO: "Esse e-mail já é de outra pessoa deste contrato. Cada pessoa precisa de um e-mail.",
    SIGNATARIO_NAO_ACHADO: "Essa pessoa não está mais na lista. Clique em Atualizar.", SIGNATARIO_JA_ASSINOU: "Essa pessoa já assinou: o e-mail dela não muda mais.",
    TROCA_SEM_REQUISITOS: "Este contrato foi enviado antes desta versão e não aceita a troca. Para corrigir, cancele o envio e envie de novo.",
    TROCA_INCOMPLETA: "A troca parou no meio e não deu para desfazer. Cancele o envio do contrato e envie de novo.",
    NINGUEM_PENDENTE: "Todos já assinaram. Não há link para reenviar.", CLICKSIGN_FALHOU: "A Clicksign não respondeu direito agora. Clique em Atualizar e confira antes de tentar de novo.",
    SEM_CONEXAO: "Demorou a responder. Clique em Atualizar e confira antes de tentar de novo."
  };
  function msgAss(r) {
    var c = r && r.erro;
    if (c === "REENVIO_RECENTE") { var m = Number(r.minutos) || 10; return "O link foi reenviado há pouco. Espere " + m + (m === 1 ? " minuto." : " minutos."); }
    return MSG_ASS[c] || motivo(r);
  }
  function assHtml(a) {
    var l = a.lista || [], falta = l.filter(function (s) { return s.situacao === "pendente"; }).length, ass = l.filter(function (s) { return s.assinou; }).length, tr = a.ocupado ? " disabled" : "";
    var h = '<div class="es-bloco es-ass"><h3>Quem assina</h3><p class="es-sub">' + (!a.lista ? (a.ocupado ? "Consultando a Clicksign…" : "") : l.length ? ass + " de " + l.length + (ass === 1 ? " assinou" : " assinaram") + (falta ? ". Dá para corrigir o e-mail de quem ainda não assinou." : ".") : "") + "</p>";
    if (l.length) h += '<div class="es-docs">' + l.map(function (s) {
      var k = s.situacao === "assinou" ? "ok" : s.situacao === "pendente" ? "pend" : "ruim", ed = a.editando === s.id;
      return '<div class="es-doc ' + k + '"><span class="ic" aria-hidden="true">' + (k === "ok" ? "✓" : k === "ruim" ? "✗" : "…") + '</span><div><div class="n">' + e(s.nome || "Signatário") + '</div><div class="r">' + e(s.papel) + (s.email ? " · " + e(s.email) : "") + "</div></div>" +
        '<div class="b">' + (k === "pend" ? (a.ativo && !ed ? '<button type="button" class="es-bt claro" data-esc-mail="' + e(s.id) + '"' + tr + ">Editar e-mail</button>" : '<span class="es-tag am">Não assinou</span>')
          : '<span class="es-tag ' + (k === "ok" ? "ok" : "atr") + '">' + (k === "ok" ? "Assinou" + (s.data ? " " + e(quando(s.data)) : "") : "Recusou") + "</span>") + "</div>" +
        (ed ? '<div style="grid-column:1/-1;min-width:0"><div class="es-c"><label for="esc-mail">E-mail novo</label><input id="esc-mail" type="email" inputmode="email" autocomplete="off" autocapitalize="none" maxlength="200" value="' + e(a.valor) + '"' + tr + '></div>' +
          '<p class="es-sub" style="margin:8px 0 0">O link de assinatura vai para o e-mail novo na hora e o antigo deixa de valer. Quem já assinou não assina de novo.</p>' +
          '<div class="es-ass-bt"><button type="button" class="es-bt claro" data-esc="mail-nao"' + tr + '>Cancelar</button><button type="button" class="es-bt" data-esc="mail-ok"' + tr + ">" + (a.ocupado === "trocar" ? "Trocando…" : "Salvar e enviar o link") + "</button></div></div>" : "") + "</div>";
    }).join("") + "</div>";
    if (a.msg) h += '<div class="es-obs" role="alert">' + e(a.msg) + "</div>";
    if (a.certo) h += '<div class="es-obs es-ok" role="status">' + e(a.certo) + "</div>";
    return h + '<div class="es-ass-bt"><button type="button" class="es-bt claro" data-esc="ass-ler"' + tr + ">" + (a.ocupado === "ler" ? "Atualizando…" : "Atualizar") + "</button>" +
      (a.ativo && falta ? '<button type="button" class="es-bt claro" data-esc="ass-reenviar"' + tr + ">" + (a.ocupado === "reenviar" ? "Reenviando…" : "Reenviar link para quem falta") + "</button>" : "") + "</div></div>";
  }
  async function assPedir(qual, acao, extra) {
    var a = E.ass, id = E.aberto; if (!a || a.ocupado) return null;
    a.ocupado = qual; a.msg = ""; a.certo = ""; janela();
    var r = await chamarAss(acao, Object.assign({ pageId: a.venda }, extra || {}));
    if (E.aberto !== id || E.ass !== a) return null;
    a.ocupado = "";
    if (r && r.signatarios) a.lista = r.signatarios;
    if (!r || !r.ok) a.msg = msgAss(r);
    return r;
  }
  async function assLer() {
    var r = await assPedir("ler", "assinaturaEstado"), a = E.ass; if (!r) return;
    if (r.ok) { a.ativo = !!r.envelope && String(r.situacao || "").toUpperCase() === "ENVIADO"; a.editando = "";
      if (!r.envelope) a.msg = MSG_ASS.SEM_ENVELOPE; else if (!a.ativo) a.msg = MSG_ASS.ENVELOPE_NAO_ATIVO; }
    janela();
  }
  async function assReenviar() {
    var r = await assPedir("reenviar", "assinaturaReenviar"); if (!r) return;
    if (r.ok) E.ass.certo = "Link reenviado para quem ainda não assinou.";
    janela();
  }
  async function assTrocar() {
    var a = E.ass, i = document.getElementById("esc-mail"); if (!a || !i || a.ocupado) return;
    var novo = i.value.trim().toLowerCase(), s = (a.lista || []).find(function (x) { return x.id === a.editando; }); a.valor = novo;
    var ruim = !s ? "SIGNATARIO_NAO_ACHADO" : !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(novo) ? "EMAIL_INVALIDO" : novo === String(s.email || "").toLowerCase() ? "EMAIL_IGUAL" : "";
    if (ruim) { a.msg = MSG_ASS[ruim]; a.certo = ""; return janela(); }
    var r = await assPedir("trocar", "assinaturaTrocarEmail", { signerId: s.id, email: novo }); if (!r) return;
    if (r.ok) { a.editando = ""; a.certo = "E-mail trocado. " + (r.aviso === "NOTIFICACAO_FALHOU" ? "O aviso não saiu: clique em Reenviar link para quem falta." : "O link de assinatura foi para " + novo + ".") + " Corrija também o e-mail no cadastro da venda (aba Vendas › Casas Condomínio)."; }
    janela();
  }
  function motivo(r) {
    if (r && r.mensagem) return r.mensagem;
    var c = r && r.erro;
    return c === "SEM_CONEXAO" ? "Sem conexão. Tente de novo." : c === "SEM_PERMISSAO" ? "Seu usuário não tem acesso a Vendas."
      : c === "SEM_PERMISSAO_TESTES" ? "O perfil de testes não grava." : c === "ACAO_DESLIGADA" ? "A esteira ainda não foi liberada para o seu usuário."
      : "Não deu certo agora. Tente de novo.";
  }
  function quando(iso) {
    var d = new Date(iso); if (!iso || isNaN(d)) return "";
    return d.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
  }
  /* lista curta do que falta (o detalhe fica marcado em vermelho na própria janela) */
  function resumo(f) {
    var t = f.slice(0, 3).map(function (x) { return x.texto; }).join("; ");
    return t + (f.length > 3 ? " e mais " + (f.length - 3) + (f.length - 3 === 1 ? " item" : " itens") + " em vermelho" : "") + ".";
  }
  function dias(desde) {
    if (!desde) return null;
    var t = Date.parse(String(desde).length === 10 ? desde + "T12:00:00" : desde); if (isNaN(t)) return null;
    return Math.max(0, Math.floor((Date.now() - t) / 864e5));
  }

  /* ---------- quadro ---------- */
  function cartao(i) {
    var d = dias(i.desde), atr = d !== null && d > 5 && (i.fase === "proposta" || i.fase === "documentos" || i.fase === "contrato");
    var tags = (i.devolvido ? '<span class="es-tag am">Devolvido</span> ' : "") + (i.ocupada ? '<span class="es-tag am">Unidade já reservada</span> ' : "");
    return '<button type="button" class="es-cart' + (atr ? " atr" : "") + '" data-esc-abrir="' + e(i.id) + '">' +
      '<span class="cs"><span class="e">Unidade ' + e(i.unidade || "-") + '</span>' + (d === null ? "" : '<span class="c">' + (d === 0 ? "hoje" : d + " d") + "</span>") + "</span>" +
      '<span class="ft"><span>' + e(i.cliente || "Sem nome") + "</span>" + (i.corretor ? "<em>" + e(i.corretor) + "</em>" : "") +
      (tags ? '<em>' + tags + "</em>" : "") + ((i.pendencias || []).length ? "<em>" + e(i.pendencias.slice(0, 2).join(" · ")) + (i.pendencias.length > 2 ? " · +" + (i.pendencias.length - 2) : "") + "</em>" : "") + "</span></button>";
  }
  function quadro() {
    var c = document.getElementById("esc-quadro"); if (!c) return;
    if (E.erro) { c.innerHTML = '<div class="es-obs">' + e(E.erro) + ' <button type="button" class="es-bt claro" data-esc="atualizar">Tentar de novo</button></div>'; return; }
    if (!E.itens) { c.innerHTML = '<div class="es-vazio">Carregando a esteira…</div>'; return; }
    var b = sem(E.busca).trim(), itens = E.itens.filter(function (i) { return !b || sem([i.unidade, i.cliente, i.corretor].join(" ")).indexOf(b) >= 0; });
    var h = '<div class="es-kb" role="list">';
    FASES.forEach(function (f) {
      var l = itens.filter(function (i) { return i.fase === f[0]; });
      l.sort(function (a, z) { return String(a.desde || "9").localeCompare(String(z.desde || "9")); });
      h += '<section class="es-col" role="listitem" aria-label="' + e(f[1]) + '"><header><div><div class="t">' + e(f[1]) + '</div><div class="q">' + e(f[2]) + '</div></div><span class="n">' + l.length + "</span></header>" +
        '<div class="es-lista">' + (l.length ? l.map(cartao).join("") : '<div class="es-vazio">Nada aqui.</div>') + "</div></section>";
    });
    c.innerHTML = h + "</div>";
    var t = document.getElementById("esc-tot"); if (t) t.textContent = itens.length + (itens.length === 1 ? " processo" : " processos") + (E.carregando ? " · atualizando…" : "");
  }
  async function carregar() {
    if (E.carregando) return;
    E.carregando = true; E.erro = ""; quadro();
    var r = await chamarVenda("esteiraCondLista", {}, 45000);
    E.carregando = false;
    if (r && r.ok) { E.itens = r.itens || []; E.pode = !!r.podeConferir; } else if (!E.itens) E.erro = motivo(r);
    quadro();
  }

  /* ---------- janela ---------- */
  function ov() {
    var o = document.getElementById("esc-ov");
    if (!o) { o = document.createElement("div"); o.id = "esc-ov"; o.className = "es-ov"; document.body.appendChild(o); }
    return o;
  }
  function fechar() { var o = document.getElementById("esc-ov"); if (o) { o.classList.remove("on"); o.innerHTML = ""; } E.aberto = null; E.dados = null; E.devolvendo = false; E.aviso = ""; E.ass = null; }
  function campoHtml(c, edita) {
    var t = TIPO_CAMPO[c.tipo] || ["text", "text"], falta = !c.valor;
    return '<div class="es-c' + (falta ? " falta" : "") + '"><label for="esc-c-' + e(c.k) + '">' + e(c.rotulo) + "</label>" +
      '<input id="esc-c-' + e(c.k) + '" data-esc-campo="' + e(c.k) + '" type="' + t[0] + '" inputmode="' + t[1] + '" autocomplete="off" maxlength="300" value="' + e(c.valor) + '"' + (edita ? "" : " disabled") + ">" +
      '<span class="es-erro" id="esc-e-' + e(c.k) + '"></span></div>';
  }
  function docHtml(d, edita) {
    var tem = d.arquivos.length, cls = d.confirmado ? "ok" : tem ? "pend" : "falta", ic = d.confirmado ? "✓" : tem ? "!" : "–";
    var b = d.arquivos.map(function (a, n) { return '<button type="button" class="es-bt claro" data-esc-ver="' + e(d.id) + '" data-n="' + n + '">Ver' + (tem > 1 ? " " + (n + 1) : "") + "</button>"; }).join("");
    if (edita) {
      b += '<label class="es-bt claro" style="cursor:pointer">Anexar<input type="file" multiple hidden data-esc-anexar="' + e(d.id) + '"></label>';
      if (tem) b += d.confirmado ? '<button type="button" class="es-bt claro" data-esc-conf="' + e(d.id) + '" data-v="0">Desfazer</button>'
        : '<button type="button" class="es-bt" data-esc-conf="' + e(d.id) + '" data-v="1">Confirmar</button>';
    }
    return '<div class="es-doc ' + cls + '"><span class="ic" aria-hidden="true">' + ic + '</span><div><div class="n">' + e(d.rotulo) + (d.obrigatorio ? "" : ' <span class="es-tag">a mais</span>') + "</div>" +
      '<div class="r">' + (tem ? d.arquivos.map(function (a) { return e(a.nome); }).join(" · ") : "Nenhum arquivo anexado.") + "</div>" +
      (d.mudou ? '<div class="a">Chegou arquivo novo: confira e confirme de novo.</div>' : "") +
      (d.confirmado ? '<div class="r">Confirmado por ' + e(d.confirmado.por) + " em " + e(quando(d.confirmado.em)) + "</div>" : "") + '</div><div class="b">' + b + "</div></div>";
  }
  function janela() {
    var o = ov(), r = E.dados, i = E.item || {};
    var titulo = "Unidade " + e((r && r.unidade) || i.unidade || "-") + " · " + e((r && r.cliente) || i.cliente || "");
    var fase = (r && r.fase) || i.fase, sub = (NOME_FASE[fase] || "") + ((r && r.corretor) || i.corretor ? " · " + e((r && r.corretor) || i.corretor) : "");
    var corpo = "", pe = "";
    if (!r) corpo = '<div class="es-vazio">' + (E.aviso ? e(E.aviso) : "Carregando…") + "</div>";
    else if (r.simples) {
      corpo = '<div class="es-bloco"><h3>' + e(NOME_FASE[fase] || "") + '</h3><p class="es-sub">O que falta nesta fase:</p>' +
        ((i.pendencias || []).length ? "<ul>" + i.pendencias.map(function (p) { return "<li>" + e(p) + "</li>"; }).join("") + "</ul>" : '<div class="es-vazio">Nada pendente anotado.</div>') +
        '<p class="es-sub" style="margin-top:12px">Esta fase é acompanhada nos controles da venda (aba Vendas › Casas Condomínio).</p></div>' + (E.ass ? assHtml(E.ass) : "");
    } else {
      var edita = r.podeConferir && !r.finalizado;
      if (r.finalizado) corpo += '<div class="es-obs es-ok">Documentos e dados conferidos por <b>' + e(r.finalizado.por) + "</b> em " + e(quando(r.finalizado.em)) + ". " + (r.temContrato ? "O contrato já foi gerado." : "O contrato já pode ser gerado.") + "</div>";
      if (r.devolvido) corpo += '<div class="es-obs"><b>Devolvido por ' + e(r.devolvido.por) + "</b> em " + e(quando(r.devolvido.em)) + ": " + e(r.devolvido.motivo) + "</div>";
      if (!r.podeConferir && !r.finalizado) corpo += '<div class="es-obs">Só o Gestor de Vendas confere e finaliza esta fase. Você pode acompanhar por aqui.</div>';
      corpo += '<div class="es-bloco"><h3>Dados para o contrato</h3><p class="es-sub">' + (edita ? "Preencha o que está em vermelho. O que já veio da proposta aparece preenchido." : "Dados que vão para o contrato.") + "</p>" +
        '<div class="es-grade">' + r.campos.map(function (c) { return campoHtml(c, edita); }).join("") + "</div>" +
        (edita ? '<div style="margin-top:12px"><button type="button" class="es-bt az" data-esc="salvar"' + (E.ocupado ? " disabled" : "") + ">Salvar dados</button></div>" : "") + "</div>";
      corpo += '<div class="es-bloco"><h3>Documentos</h3><p class="es-sub">' + (edita ? "Abra cada documento, confira e confirme. Arquivo novo pede confirmação de novo." : "Documentos da proposta e da venda.") + "</p>" +
        '<div class="es-docs">' + (r.docs.length ? r.docs.map(function (d) { return docHtml(d, edita); }).join("") : '<div class="es-vazio">Nenhum documento pedido.</div>') + "</div></div>";
      if (E.devolvendo) corpo += '<div class="es-bloco"><h3>Devolver ao Gestor de Vendas</h3><div class="es-c"><label for="esc-motivo">Motivo (o que precisa ser corrigido)</label>' +
        '<textarea id="esc-motivo" maxlength="280"></textarea></div><div style="margin-top:12px;display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="es-bt verm" data-esc="devolver-ok">Devolver</button>' +
        '<button type="button" class="es-bt claro" data-esc="devolver-nao">Cancelar</button></div></div>';
      var f = r.faltas || [];
      if (E.aviso) pe += '<div class="es-porque" role="status">' + e(E.aviso) + "</div>";
      else if (edita && f.length) pe += '<div class="es-porque">Falta para finalizar: ' + e(resumo(f)) + "</div>";
      if (r.finalizado && !r.temContrato && !E.devolvendo) pe += '<button type="button" class="es-bt verm" data-esc="devolver">Devolver ao Gestor de Vendas</button>';
      if (edita) pe += '<button type="button" class="es-bt' + (f.length ? " trava" : "") + '" data-esc="finalizar"' + (E.ocupado ? " disabled" : "") + ">Finalizar e liberar o contrato</button>";
    }
    pe = '<button type="button" class="es-bt claro" data-esc="proposta">Abrir a proposta</button>' + pe;
    var rol = o.querySelector(".corpo"), topo = rol ? rol.scrollTop : 0, foco = document.activeElement && document.activeElement.id;
    o.innerHTML = '<div class="es-jan" role="dialog" aria-modal="true" aria-label="' + titulo + '"><div class="cab"><div><div class="t">' + titulo + '</div><div class="s">' + sub + "</div></div>" +
      '<button type="button" class="x" data-esc="fechar" aria-label="Fechar">✕</button></div><div class="corpo">' + corpo + '</div><div class="pe">' + pe + "</div></div>";
    o.classList.add("on");
    rol = o.querySelector(".corpo"); if (rol) rol.scrollTop = topo;
    var alvo = foco && document.getElementById(foco); if (alvo) alvo.focus(); else if (!topo) o.querySelector(".x").focus();
  }
  /* o que a pessoa digitou e ainda não salvou não se perde quando a janela é redesenhada */
  function digitado() {
    var o = {}; document.querySelectorAll("#esc-ov [data-esc-campo]").forEach(function (i) { o[i.getAttribute("data-esc-campo")] = i.value; }); return o;
  }
  function receber(r, manter) {
    E.ocupado = false;
    if (!r || !r.ok) { E.aviso = motivo(r); if (r && r.faltas && E.dados) E.dados.faltas = r.faltas; }
    else { if (manter && E.dados) r.campos.forEach(function (c) { if (!c.valor && manter[c.k]) c.valor = manter[c.k]; }); E.dados = r; }
    janela();
    if (r && r.ok && r.erros) Object.keys(r.erros).forEach(function (k) {
      var s = document.getElementById("esc-e-" + k), i = document.getElementById("esc-c-" + k);
      if (s) s.textContent = r.erros[k]; if (i && i.parentNode) i.parentNode.classList.add("ruim");
    });
  }
  async function abrir(id) {
    var i = (E.itens || []).find(function (x) { return x.id === id; }); if (!i) return;
    if (i.fase === "proposta") return irParaProposta(id);
    E.aberto = id; E.item = i; E.dados = null; E.aviso = ""; E.devolvendo = false; E.ocupado = false; E.ass = null;
    if (i.fase !== "documentos" && i.fase !== "contrato") {
      E.dados = { simples: true, fase: i.fase };
      if (i.fase === "assinatura" && i.venda) { E.ass = { venda: i.venda, lista: null, ativo: false, ocupado: "", editando: "", valor: "", msg: "", certo: "" }; return assLer(); }
      return janela();
    }
    janela();
    var r = await chamarVenda("esteiraCondVer", { pageId: id });
    if (E.aberto !== id) return;
    receber(r);
  }
  function irParaProposta(id) {
    fechar();
    if (typeof raiz.trocarTab === "function") raiz.trocarTab("propostas");
    setTimeout(function () { if (typeof raiz.propVer === "function") raiz.propVer(id); }, 250);
  }
  async function acao(nome, extra, manter) {
    if (E.ocupado || !E.aberto) return;
    var id = E.aberto; E.ocupado = true; E.aviso = "";
    var r = await chamarVenda(nome, Object.assign({ pageId: id }, extra || {}), 60000);
    if (E.aberto !== id) return;
    receber(r, manter);
    if (r && r.ok && (nome === "esteiraCondFinalizar" || nome === "esteiraCondDevolver")) { E.devolvendo = false; janela(); carregar(); }
  }
  async function ver(doc, n) {
    var w = raiz.open("", "_blank");
    var r = await chamarVenda("esteiraCondArquivo", { pageId: E.aberto, doc: doc, n: Number(n) || 0 });
    if (r && r.ok && r.url) { if (w) w.location = r.url; else location.href = r.url; return; }
    if (w) w.close();
    E.aviso = motivo(r); janela();
  }
  async function anexar(doc, input) {
    var fs = Array.prototype.slice.call(input.files || []), id = E.aberto; if (!fs.length || !id) return;
    var guardado = digitado();
    if (fs.reduce(function (a, f) { return a + f.size; }, 0) > 18 * 1024 * 1024) { E.aviso = "Arquivos acima de 18 MB: envie em partes."; return janela(); }
    if (typeof raiz.SRV_URL !== "string" && typeof SRV_URL === "undefined") { E.aviso = "Anexe pelo cartão da proposta."; return janela(); }
    E.aviso = "Enviando " + fs.length + " arquivo(s)…"; janela();
    var coluna = COLUNA[doc] || doc;
    try {
      var anexos = await Promise.all(fs.map(function (f) { return new Promise(function (ok, er) { var rd = new FileReader();
        rd.onload = function () { ok({ nome: f.name, tipo: f.type || "application/octet-stream", base64: String(rd.result).split(",")[1], rotulo: coluna }); }; rd.onerror = er; rd.readAsDataURL(f); }); }));
      var resp = await fetch(SRV_URL, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" }, body: JSON.stringify({ acao: "anexarProposta", pageId: id, anexos: anexos }) });
      var x = await resp.json(), n = (x && x.anexosNotion && x.anexosNotion.ok) || 0, falhas = (x && x.anexosNotion && x.anexosNotion.falhas) || [];
      if (E.aberto !== id) return;
      if (!(x && x.ok && n)) { E.aviso = "Não anexou: " + (falhas.join(" · ") || (x && x.erro) || "sem resposta"); return janela(); }
      E.aviso = "";
      receber(await chamarVenda("esteiraCondVer", { pageId: id }), guardado);
    } catch (err) { if (E.aberto === id) { E.aviso = "Não anexou. Tente de novo."; janela(); } }
  }

  document.addEventListener("click", function (ev) {
    var t = ev.target; if (!t.closest) return;
    var a = t.closest("[data-esc-abrir]"); if (a) return abrir(a.getAttribute("data-esc-abrir"));
    var v = t.closest("[data-esc-ver]"); if (v) return ver(v.getAttribute("data-esc-ver"), v.getAttribute("data-n"));
    var c = t.closest("[data-esc-conf]"); if (c) return acao("esteiraCondConfirmar", { doc: c.getAttribute("data-esc-conf"), confirmo: c.getAttribute("data-v") === "1" }, digitado());
    var ml = t.closest("[data-esc-mail]");
    if (ml && E.ass) {
      var sg = (E.ass.lista || []).find(function (x) { return x.id === ml.getAttribute("data-esc-mail"); });
      E.ass.editando = sg ? sg.id : ""; E.ass.valor = sg ? sg.email : ""; E.ass.msg = ""; E.ass.certo = ""; janela();
      var cm = document.getElementById("esc-mail"); if (cm) { cm.focus(); cm.select(); }
      return;
    }
    var b = t.closest("[data-esc]"); if (!b) { if (t.id === "esc-ov") fechar(); return; }
    var q = b.getAttribute("data-esc");
    if (q === "fechar") fechar();
    else if (q === "atualizar") carregar();
    else if (q === "proposta") irParaProposta(E.aberto);
    else if (q === "ass-ler") assLer();
    else if (q === "ass-reenviar") assReenviar();
    else if (q === "mail-ok") assTrocar();
    else if (q === "mail-nao") { E.ass.editando = ""; E.ass.msg = ""; janela(); }
    else if (q === "salvar") acao("esteiraCondSalvar", { campos: digitado() }, digitado());
    else if (q === "finalizar") {
      var f = (E.dados && E.dados.faltas) || [];
      if (f.length) { E.aviso = "Ainda não dá para finalizar. Falta: " + resumo(f); return janela(); }
      acao("esteiraCondFinalizar");
    }
    else if (q === "devolver") { E.devolvendo = true; E.aviso = ""; janela(); var m = document.getElementById("esc-motivo"); if (m) m.focus(); }
    else if (q === "devolver-nao") { E.devolvendo = false; janela(); }
    else if (q === "devolver-ok") {
      var mo = (document.getElementById("esc-motivo") || {}).value || "";
      if (mo.trim().length < 5) { E.aviso = "Escreva o motivo da devolução."; return janela(); }
      acao("esteiraCondDevolver", { motivo: mo });
    }
  });
  document.addEventListener("change", function (ev) {
    var t = ev.target; if (t && t.getAttribute && t.getAttribute("data-esc-anexar")) anexar(t.getAttribute("data-esc-anexar"), t);
  });
  document.addEventListener("input", function (ev) {
    if (ev.target && ev.target.id === "esc-busca") { E.busca = ev.target.value; quadro(); }
    if (ev.target && ev.target.id === "esc-mail" && E.ass) E.ass.valor = ev.target.value;
  });
  document.addEventListener("keydown", function (ev) { if (ev.key === "Enter" && ev.target && ev.target.id === "esc-mail") return assTrocar(); if (ev.key === "Escape" && E.aberto) fechar(); });

  /* a aba só aparece para quem tem a ação ligada (em teste: ADM e MASTER) */
  async function ligar() {
    if (desligado() || !token()) return;
    try {
      var r = await (await fetch("/api/venda/ligadas", { cache: "no-store", headers: { "X-Sessao": token() } })).json();
      if (r && r.ok && (r.acoes || []).indexOf("esteiraCondLista") >= 0) { var b = document.getElementById("tab-bt-esteira"); if (b) b.style.display = ""; }
    } catch (x) { /* sem a resposta, a aba fica escondida */ }
  }
  raiz.EsteiraCondUI = { abrirAba: carregar, ligar: ligar };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", ligar); else ligar();
})(window);
