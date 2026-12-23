/* Aditivos do contrato do condomínio (pedido do diretor, 19/12/2026; PORTAL-API 0228, worker/src/aditivos).
   Na aba Contrato do cartão da unidade: escreve o motivo, o Claude redige no estilo dos nossos contratos, dá para
   ajustar à mão ou pedir ajuste à IA, gerar o PDF, enviar à Clicksign (mesmos signatários do contrato) e ver o
   assinado. Tudo fica guardado junto da venda. Sem a chave vendaAditivos ligada para a pessoa, nada aparece.
   AditivosUI.montar(elemento, pageIdDaLinha, { unidade, condominio })   a cada desenho do cartão */
(function (raiz) {
  "use strict";
  var ESTILO = ".adt{margin-top:14px;border:1.5px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg2);min-width:0}" +
    ".adt h4{margin:0 0 8px;font-size:13px;color:var(--azul-esc)}html[data-tema=escuro] .adt h4{color:var(--teal)}" +
    ".adt-it{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;border-top:1px solid var(--border);padding:7px 0;font-size:13px}" +
    ".adt-it small{color:var(--text3);font-size:12px}.adt-st{font-size:11px;font-weight:800;border-radius:20px;padding:3px 9px;white-space:nowrap}" +
    ".adt-st.RASCUNHO{background:var(--bg3);color:var(--text2)}.adt-st.GERADO{background:#E8F1FB;color:#295778}.adt-st.ENVIADO{background:#FEF5E7;color:#B7791F}" +
    ".adt-st.ASSINADO{background:#D5F5E3;color:#1E8449}.adt-st.CANCELADO{background:var(--bg3);color:var(--text3);text-decoration:line-through}" +
    ".adt-bts{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}" +
    ".adt label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.4px;margin-top:10px}" +
    ".adt textarea,.adt input,.adt select{font:inherit;font-size:13px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--sup);color:var(--text);width:100%;min-width:0;box-sizing:border-box;text-transform:none;letter-spacing:0;font-weight:400}" +
    ".adt textarea{resize:vertical;line-height:1.45}.adt textarea.txt{min-height:320px;font-family:Georgia,'Times New Roman',serif;font-size:13px}" +
    ".adt-obs{margin-top:10px;padding:8px 10px;border-radius:8px;background:#FEF5E7;color:#7A4A16;font-size:12.5px}.adt-obs ul{margin:4px 0 0 18px;padding:0}" +
    ".adt-sig{display:grid;grid-template-columns:minmax(0,1.4fr) minmax(0,1.4fr) minmax(0,1fr) minmax(0,.9fr) auto;gap:6px;align-items:center;margin-top:6px}" +
    ".adt-sig>*{min-width:0;overflow-wrap:anywhere}" +
    ".adt-sig .cab{font-size:10.5px;font-weight:700;color:var(--text3);text-transform:uppercase}" +
    ".adt-aviso{font-size:13px;padding:8px 10px;border-radius:8px;margin-top:8px}.adt-aviso:empty{display:none}.adt-aviso.ok{background:#E8F6EE;color:#1a6b40}.adt-aviso.err{background:#FBE1E1;color:#a12a2a}.adt-aviso.at{background:#E8F1FB;color:#295778}" +
    ".adt-prev{width:100%;height:520px;border:1px solid var(--border);border-radius:8px;background:#fff;margin-top:10px}" +
    ".adt-conf{margin-top:10px;padding:10px 12px;border:1.5px solid #B7791F;border-radius:8px;background:#FFFBF2;font-size:13px;color:#5b3a10}.adt-conf ul{margin:6px 0 0 18px;padding:0}" +
    ".adt-nota{font-size:12px;color:var(--text3);margin-top:6px}.adt-tirar{display:none}" +
    ".adt-ass{margin-top:12px;font-size:13px}.adt-ass ul{list-style:none;padding:0;margin:6px 0 0}.adt-ass li{display:flex;flex-wrap:wrap;gap:4px 10px;justify-content:space-between;align-items:center;padding:8px 0;border-top:1px solid var(--border)}" +
    ".adt-ass li>div{flex:1 1 200px;min-width:0;overflow-wrap:anywhere}.adt-ass small{display:block;color:var(--text3);font-size:12px}.adt-ass li>span{font-weight:700}.adt-ass .ok{color:#1E8E4E}.adt-ass .pend{color:#B7791F}.adt-ass .rec{color:#C0392B}" +
    "@media (max-width:700px){.adt .cd-bt{min-height:44px}.adt textarea,.adt input,.adt select,.adt textarea.txt{font-size:16px;min-height:44px}" +
    ".adt textarea.txt{min-height:360px}.adt-sig{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.adt-sig .cab{display:none}.adt-sig>*:nth-child(5n+1),.adt-sig>*:nth-child(5n+2),.adt-sig>*:nth-child(5n){grid-column:1/-1}.adt-sig>*:nth-child(5n){margin-bottom:8px}.adt-prev{height:420px}.adt-tirar{display:inline}}";
  var ERROS = { AREA_DESLIGADA: "os aditivos ainda não estão ligados para você", SEM_PERMISSAO: "sem permissão para gravar", FALTA_MOTIVO: "escreva o motivo do aditivo (pelo menos uma frase)",
    VENDA_FORA_DO_BANCO: "esta unidade não está no banco de vendas do condomínio", MODELO_NAO_CONFIGURADO: "o modelo de contrato do condomínio não está no portal",
    CHAVE_IA_FALTANDO: "a IA não está configurada no servidor", IA_FALHOU: "a IA não respondeu direito, tente de novo", IA_OCUPADA: "a IA está ocupada, tente de novo em 1 minuto",
    IA_RECUSOU: "a IA recusou este pedido, reescreva o motivo", IA_INCOMPLETA: "o texto ficou grande demais, divida o pedido", ADITIVO_OCUPADO: "este aditivo já está sendo processado, aguarde",
    JA_ENVIADO: "o aditivo já foi enviado e não muda mais", GERE_O_PDF: "gere o PDF antes de enviar", FALTAM_DADOS: "falta", PDF_TROCADO: "o PDF mudou depois de gerado, gere de novo",
    CLICKSIGN_FALHOU: "a Clicksign recusou", JA_ASSINADO: "já está assinado", EMAIL_INVALIDO: "e-mail inválido", FALTA_NOME_SIGNATARIO: "falta o nome de um signatário",
    PDF_NAO_CONFIGURADO: "o gerador de PDF não está configurado", PDF_LIMITE: "o gerador de PDF está no limite, tente em 1 minuto", SEM_PDF: "ainda não há PDF", REDE: "sem conexão com o servidor",
    PLANO_NAO_ENCONTRADO: "o novo fluxo não foi encontrado", PLANO_JA_TEM_ADITIVO: "o novo fluxo já tem aditivo" };
  var AVISOS = { CONTRATO_SEM_ENVELOPE: "O contrato desta unidade não tem envelope na Clicksign: inclua os signatários à mão.",
    SIGNATARIOS_NAO_LIDOS: "Não consegui ler os signatários do contrato na Clicksign: inclua à mão.", NOTIFICACAO_FALHOU: "Enviado, mas o aviso por e-mail falhou: reenvie pela Clicksign.",
    ASSINADO_SEM_PDF: "Assinado, mas não consegui baixar o PDF assinado: clique em Atualizar de novo." };
  var PAPEIS = [["buyer", "Comprador(a)"], ["seller", "Vendedora"], ["witness", "Testemunha"], ["party", "Parte"], ["intervening", "Interveniente"], ["guarantor", "Fiador(a)"], ["real_estate_broker", "Corretor(a)"]];
  var SIT = { RASCUNHO: "Rascunho", GERADO: "PDF gerado", ENVIADO: "Aguardando assinaturas", ASSINADO: "Assinado", CANCELADO: "Cancelado" };
  var st = { pid: "", el: null, info: {}, lista: [], doc: null, novo: false, ocupado: "", aviso: "", tipoAviso: "", grava: false, ligada: null, conf: false, prev: "" };

  function e(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function quando(x) { return x ? new Date(x).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", year: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""; }
  function estilo() { if (document.getElementById("adt-css")) return; var s = document.createElement("style"); s.id = "adt-css"; s.textContent = ESTILO; document.head.appendChild(s); }
  function erroTxt(r) {
    var c = (r && r.erro) || "REDE", t = ERROS[c] || c;
    if (r && r.faltam && r.faltam.length) t += ": " + r.faltam.join(", ");
    if (r && r.passo) t += " no passo " + r.passo + (r.detalhe ? " (" + r.detalhe + ")" : "");
    if (r && r.nome) t += " (" + r.nome + ")";
    if (r && r.erro === "FALHA" && r.detalhe) t = "falha no servidor: " + r.detalhe;   // 22/12: sem o detalhe não dá para saber o que houve
    return t;
  }
  function sessao() { try { return (typeof S !== "undefined" && S && S.token) || ""; } catch (x) { return ""; } }
  async function api(acao, corpo, metodo, ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null, tm = ctl ? setTimeout(function () { ctl.abort(); }, ms || 60000) : null;
    try {
      var r = await fetch("/api/aditivos/" + acao, { method: metodo || "POST", cache: "no-store", signal: ctl ? ctl.signal : undefined,
        headers: { "X-Sessao": sessao(), "content-type": "application/json" }, body: metodo === "GET" ? undefined : JSON.stringify(corpo || {}) });
      return (await r.json().catch(function () { return null; })) || { ok: false, erro: "REDE" };
    } catch (x) { return { ok: false, erro: "REDE" }; } finally { if (tm) clearTimeout(tm); }
  }
  function caixa() { var c = st.el; return c && c.isConnected !== false && c.dataset.pid === st.pid ? c : null; }
  function avisar(t, tipo) { st.aviso = t || ""; st.tipoAviso = tipo || "err"; var a = caixa() && caixa().querySelector(".adt-aviso"); if (a) { a.className = "adt-aviso " + st.tipoAviso; a.textContent = st.aviso; } }

  async function montar(el, pid, info) {
    if (!el || !/^[0-9a-f-]{32,36}$/i.test(String(pid || ""))) return;
    estilo();
    var mesma = st.pid === pid;
    st.el = el; el.dataset.pid = pid; st.info = info || {};
    if (!mesma) { st.pid = pid; st.lista = []; st.doc = null; st.novo = false; st.aviso = ""; st.conf = false; st.prev = ""; }
    // 22/12: falha de conexão aqui escondia a lista até recarregar o portal (no celular); só guarda a resposta que veio do servidor
    if (st.ligada === null) {
      var l = await api("ligada", null, "GET", 20000);
      if (l && l.ok) { st.ligada = !!l.ligada; st.grava = !!l.grava; }
      else if (l && l.erro === "REDE") {
        if (!caixa() || st.ligada !== null) return;
        el = st.el; el.hidden = false;
        el.innerHTML = '<div class="adt"><div class="adt-aviso err">Não consegui carregar os aditivos (conexão).</div><div class="adt-bts"><button type="button" class="cd-bt" data-adt-denovo>Tentar de novo</button></div></div>';
        el.querySelector("[data-adt-denovo]").addEventListener("click", function (ev) { ev.target.disabled = true; montar(el, st.pid, st.info); });
        return;
      }
    }
    if (!caixa()) return;
    if (!st.ligada) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    if (!mesma || !st.lista.length) await carregar(); else pintar();
  }
  async function carregar() {
    var r = await api("listar", { pageId: st.pid }, "POST", 30000);
    if (!caixa()) return;
    if (r && r.ok) { st.lista = r.aditivos || []; anotar(st.pid, st.lista); } else avisar(erroTxt(r));
    pintar();
  }
  async function abrir(id) {
    st.ocupado = "abrir"; pintar();
    var r = await api("abrir", { id: id }, "POST", 30000);
    st.ocupado = ""; st.conf = false; st.prev = "";
    if (r && r.ok) { st.sujo = false; st.ass = null; st.doc = r.doc; st.novo = false; st.aviso = "";
      // 23/12: mostra já a última leitura guardada no servidor e confere de novo por trás
      var g = r.assinaturas; if (g) conferirAssinaturas(r.doc.id, g.signatarios, g.em); } else avisar(erroTxt(r));
    pintar();
  }

  function htmlLista() {
    if (!st.lista.length) return '<div class="adt-nota">Nenhum aditivo ainda.</div>';
    return st.lista.map(function (d) {
      return '<div class="adt-it"><div><b>' + e(d.titulo) + '</b><br><small>criado ' + e(quando(d.criadoEm)) + " por " + e(d.criadoPor) +
        (d.assinadoEm ? " · assinado " + e(quando(d.assinadoEm)) : d.enviadoEm ? " · enviado " + e(quando(d.enviadoEm)) : "") + "</small></div>" +
        '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap"><span class="adt-st ' + e(d.situacao) + '">' + e(SIT[d.situacao] || d.situacao) + "</span>" +
        (d.temAssinado ? '<button type="button" class="cd-bt" data-adt-pdf="' + e(d.id) + '" data-assinado="1">PDF assinado</button>' : "") +
        '<button type="button" class="cd-bt" data-adt-abrir="' + e(d.id) + '">Abrir</button></div></div>';
    }).join("");
  }
  function htmlNovo() {
    return '<label>Motivo do aditivo<textarea id="adt-motivo" rows="5" placeholder="Ex.: o cliente pediu para mudar o dia de vencimento das parcelas pré-chaves do dia 10 para o dia 20, a partir de janeiro de 2027, sem mudar valores."></textarea></label>' +
      '<div class="adt-nota">Escreva com as suas palavras: o que muda, desde quando e o que fica igual. A IA redige no padrão dos nossos contratos e você revisa antes de gerar.</div>' +
      '<div class="adt-bts"><button type="button" class="cd-bt pri" data-adt="redigir"' + (st.ocupado ? " disabled" : "") + ">" + (st.ocupado === "redigir" ? "Redigindo… (até 2 min)" : "Redigir com IA") + "</button>" +
      '<button type="button" class="cd-bt" data-adt="fechar">Cancelar</button></div>';
  }
  function linhaSig(s, i, edita) {
    var papel = PAPEIS.map(function (p) { return '<option value="' + p[0] + '"' + (p[0] === s.role ? " selected" : "") + ">" + p[1] + "</option>"; }).join("");
    if (!edita) return "<div>" + e(s.nome) + "</div><div>" + e(s.email) + "</div><div>" + e(s.papel) + "</div><div>" + (s.cpf ? "CPF ok" : "") + "</div><div></div>";
    return '<input data-sig="nome" data-i="' + i + '" value="' + e(s.nome) + '" aria-label="Nome">' +
      '<input data-sig="email" data-i="' + i + '" type="email" value="' + e(s.email) + '" aria-label="E-mail">' +
      '<select data-sig="role" data-i="' + i + '" aria-label="Papel">' + papel + "</select>" +
      '<input data-sig="cpf" data-i="' + i + '" inputmode="numeric" value="' + e(s.cpf) + '" placeholder="CPF" aria-label="CPF">' +
      '<button type="button" class="cd-bt" data-adt-tirar="' + i + '" aria-label="Tirar signatário">✕<span class="adt-tirar"> Tirar</span></button>';
  }
  function quandoAss(x) { return Date.parse(x || "") ? new Date(x).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""; }
  function conferirAssinaturas(id, lista, em) {
    st.ass = { id: id, lista: lista || null, em: em || 0, msg: "", ok: "", ocupado: "ler" }; setTimeout(lerAssinaturas, 0);
  }
  function htmlAssinaturas(a) {
    var l = a.lista || [], falta = l.filter(function (x) { return x.situacao === "pendente"; }).length, ok = l.filter(function (x) { return x.situacao === "assinou"; }).length;
    var h = '<div class="adt-ass"><b>Assinaturas na Clicksign</b>';
    if (a.lista) h += '<div class="adt-nota">' + ok + " de " + l.length + " assinaram" + (falta ? ". Falta" + (falta === 1 ? " 1 pessoa." : "m " + falta + " pessoas.") : ".") + "</div>";
    if (a.ocupado === "ler") h += '<div class="adt-nota">' + (a.lista ? (a.em ? "Situação de " + quandoAss(new Date(a.em).toISOString()) + ". " : "") + "Conferindo na Clicksign…" : "Consultando a Clicksign…") + "</div>";
    if (l.length) h += "<ul>" + l.map(function (x) {
      var k = x.situacao === "assinou" ? ["ok", "✓ assinou " + quandoAss(x.data)] : x.situacao === "recusou" ? ["rec", "✗ recusou"] : ["pend", "⏳ falta assinar"];
      return '<li><div><b>' + e(x.nome) + "</b> (" + e(x.papel) + ")<small>" + e(x.email) + '</small></div><span class="' + k[0] + '">' + e(k[1]) + "</span></li>";
    }).join("") + "</ul>";
    if (a.msg) h += '<div class="adt-aviso err">' + e(a.msg) + "</div>";
    if (a.ok) h += '<div class="adt-aviso ok">' + e(a.ok) + "</div>";
    if (a.msg) h += '<div class="adt-bts"><button type="button" class="cd-bt" data-adt="lerAss">Tentar de novo</button></div>';
    if (st.grava && st.doc.situacao === "ENVIADO" && falta) h += '<div class="adt-bts"><button type="button" class="cd-bt" data-adt="reenviar"' + (a.ocupado ? " disabled" : "") + ">" +
      (a.ocupado === "reenviar" ? "Reenviando…" : "Reenviar link para quem falta") + "</button></div>";
    return h + "</div>";
  }
  async function lerAssinaturas() {
    var a = st.ass; if (!a) return;
    var r = await api("assinaturas", { id: a.id }, "POST", 60000);
    if (st.ass !== a) return;
    a.ocupado = "";
    if (r && r.ok) { a.lista = r.signatarios || []; a.em = 0; a.msg = ""; } else a.msg = "Não consegui ler as assinaturas: " + erroTxt(r);
    if (caixa()) pintar();
  }
  async function reenviar() {
    var a = st.ass; if (!a || a.ocupado) return;
    if (!window.confirm("Reenviar o link de assinatura? Quem ainda não assinou recebe de novo o e-mail da Clicksign.")) return;
    a.ocupado = "reenviar"; a.msg = ""; a.ok = ""; pintar();
    var r = await api("reenviar", { id: a.id }, "POST", 90000);
    if (st.ass !== a) return;
    a.ocupado = "";
    if (r && r.signatarios) a.lista = r.signatarios;
    if (r && r.ok) a.ok = "Link reenviado para quem falta.";
    else a.msg = r && r.erro === "REENVIO_RECENTE" ? "O link foi reenviado há pouco. Espere " + (r.minutos || 10) + " min." : "Não consegui reenviar: " + erroTxt(r);
    if (caixa()) pintar();
  }
  function htmlDoc() {
    var d = st.doc, dd = d.dados || {}, edita = st.grava && (d.situacao === "RASCUNHO" || d.situacao === "GERADO"), oc = !!st.ocupado;
    var sigs = dd.signatarios || [], obs = dd.observacoes || [];
    var h = '<div class="adt-it" style="border-top:0"><div><b>' + e(d.titulo) + "</b><br><small>Motivo: " + e(motivoLimpo(dd.motivo)) + "</small></div>" +
      '<span class="adt-st ' + e(d.situacao) + '">' + e(SIT[d.situacao] || d.situacao) + "</span></div>";
    if (obs.length && edita) h += '<div class="adt-obs"><b>Para conferir (observações da IA)</b><ul>' + obs.map(function (o) { return "<li>" + e(o) + "</li>"; }).join("") + "</ul></div>";
    if (edita) {
      h += '<label>Título<input id="adt-titulo" value="' + e(d.titulo) + '"></label>' +
        '<label>Texto do aditivo<textarea id="adt-texto" class="txt">' + e((dd.linhas || []).join("\n\n")) + "</textarea></label>" +
        '<div class="adt-nota">Um parágrafo por bloco (linha em branco entre eles). "# " no começo = título centralizado, "## " = título de cláusula, **assim** = negrito. As assinaturas o portal coloca no fim.</div>' +
        '<label>Pedir ajuste à IA<input id="adt-instr" placeholder="Ex.: inclua que a multa da cláusula quarta continua valendo"></label>' +
        '<div class="adt-bts"><button type="button" class="cd-bt" data-adt="ajustar"' + (oc ? " disabled" : "") + ">" + (st.ocupado === "ajustar" ? "Ajustando… (até 2 min)" : "Ajustar com IA") + "</button></div>";
    }
    // 22/12: depois de enviado, quem assinou e quem falta, como no contrato
    var enviado = d.situacao === "ENVIADO" || d.situacao === "ASSINADO", ass = enviado && st.ass && st.ass.id === d.id ? st.ass : null;
    if (enviado && !ass) { conferirAssinaturas(d.id, null, 0); ass = st.ass; }
    if (enviado) h += htmlAssinaturas(ass);
    if (!enviado || (ass.msg && !ass.lista)) h += "<label>Signatários (os mesmos do contrato)</label>" +
      '<div class="adt-sig"><span class="cab">Nome</span><span class="cab">E-mail</span><span class="cab">Papel</span><span class="cab">CPF</span><span class="cab"></span>' +
      sigs.map(function (s, i) { return linhaSig(s, i, edita); }).join("") + "</div>" +
      (edita ? '<div class="adt-bts"><button type="button" class="cd-bt" data-adt="maisSig">+ Signatário</button></div>' : "");
    var b = [];
    if (edita) { b.push(["salvar", "Salvar"]); b.push(["previa", st.prev ? "Fechar prévia" : "Ver prévia"]); b.push(["gerar", d.situacao === "GERADO" ? "Gerar PDF de novo" : "Gerar PDF", "pri"]); }
    if (d.temPdf || d.pdfCaminho) b.push(["verPdf", "Ver PDF"]);
    if (st.grava && d.situacao === "GERADO") b.push(["confEnviar", "Enviar para assinatura", "pri"]);
    if (d.situacao === "ENVIADO") b.push(["atualizar", "Atualizar situação"]);
    if (d.temAssinado || d.assinadoCaminho) b.push(["verAssinado", "PDF assinado", "pri"]);
    if (st.grava && ["RASCUNHO", "GERADO", "ENVIADO"].indexOf(d.situacao) >= 0) b.push(["cancelar", "Cancelar aditivo"]);
    b.push(["voltar", "Voltar à lista"]);
    h += '<div class="adt-bts">' + b.map(function (x) { return '<button type="button" class="cd-bt' + (x[2] ? " " + x[2] : "") + '" data-adt="' + x[0] + '"' + (oc ? " disabled" : "") + ">" +
      (st.ocupado === x[0] ? "Aguarde…" : x[1]) + "</button>"; }).join("") + "</div>";
    if (st.conf) h += '<div class="adt-conf"><b>Enviar para assinatura na Clicksign?</b> Cada pessoa recebe um e-mail para assinar:<ul>' +
      sigs.map(function (s) { return "<li>" + e(s.nome) + " — " + e(s.email) + " (" + e(s.papel) + ")</li>"; }).join("") + "</ul>" +
      '<div class="adt-bts"><button type="button" class="cd-bt pri" data-adt="enviar"' + (oc ? " disabled" : "") + ">" + (st.ocupado === "enviar" ? "Enviando…" : "Sim, enviar") + "</button>" +
      '<button type="button" class="cd-bt" data-adt="naoEnviar">Não</button></div></div>';
    if (st.prev) h += '<iframe class="adt-prev" title="Prévia do aditivo" sandbox srcdoc="' + e(st.prev) + '"></iframe>';
    return h;
  }
  function pintar() {
    var c = caixa(); if (!c) return;
    var corpo;
    if (st.doc) corpo = htmlDoc();
    else if (st.novo) corpo = htmlNovo();
    else corpo = htmlLista() + (st.grava ? '<div class="adt-bts"><button type="button" class="cd-bt pri" data-adt="novo">+ Novo aditivo</button></div>' : "");
    var motivo = c.querySelector("#adt-motivo"), mv = motivo ? motivo.value : "";
    c.innerHTML = '<div class="adt"><h4>Aditivos ao contrato</h4>' + corpo + '<div class="adt-aviso ' + e(st.tipoAviso) + '" role="status">' + e(st.aviso) + "</div></div>";
    var m2 = c.querySelector("#adt-motivo"); if (m2 && mv) m2.value = mv;
    if (!c.dataset.ligado) { c.dataset.ligado = "1"; c.addEventListener("click", clique); }
  }
  // aditivo escrito antes de 22/12 guardou junto a instrução que ia para a IA: mostra só o que a pessoa escreveu
  function motivoLimpo(m) {
    var x = /^Alteração do fluxo de pagamento[\s\S]*?Motivo: ([\s\S]*?)\.? O novo fluxo vai no ANEXO I/.exec(String(m || ""));
    return x ? x[1] : String(m || "");
  }
  function lerEditor() {
    var c = caixa(), d = st.doc; if (!c || !d) return null;
    var sigs = (d.dados.signatarios || []).map(function (s, i) {
      var v = function (k) { var x = c.querySelector('[data-sig="' + k + '"][data-i="' + i + '"]'); return x ? x.value.trim() : s[k] || ""; };
      var role = v("role"); return { nome: v("nome"), email: v("email"), cpf: v("cpf").replace(/\D/g, ""), role: role, papel: role === s.role && s.papel ? s.papel : (PAPEIS.find(function (p) { return p[0] === role; }) || [0, s.papel])[1] };
    });
    var t = c.querySelector("#adt-texto"), ti = c.querySelector("#adt-titulo");
    return { id: d.id, titulo: ti ? ti.value : d.titulo, texto: t ? t.value : undefined, signatarios: sigs };
  }
  async function trocar(r, okTxt) {
    if (r && r.ok && r.doc) { var antes = st.ass; st.ass = null; if (antes && antes.lista && antes.id === r.doc.id) conferirAssinaturas(antes.id, antes.lista, antes.em); st.sujo = false; st.doc = Object.assign({}, st.doc || {}, r.doc); avisar(r.aviso ? AVISOS[r.aviso] || r.aviso : okTxt || "", r.aviso ? "at" : "ok"); }
    else avisar(erroTxt(r));
    var l = await api("listar", { pageId: st.pid }, "POST", 30000); if (l && l.ok) { st.lista = l.aditivos || []; anotar(st.pid, st.lista); }
    pintar();
  }
  async function linkPdf(id, assinado) {
    var r = await api("pdf", { id: id, assinado: !!assinado });
    if (r && r.ok && r.url) window.open(r.url, "_blank", "noopener"); else avisar(erroTxt(r));
  }
  async function clique(ev) {
    var b = ev.target.closest("button"); if (!b || st.ocupado) return;
    if (b.dataset.adtAbrir) return abrir(b.dataset.adtAbrir);
    if (b.dataset.adtPdf) return linkPdf(b.dataset.adtPdf, b.dataset.assinado === "1");
    if (b.dataset.adtTirar != null && st.doc) { var ed = lerEditor(); ed.signatarios.splice(Number(b.dataset.adtTirar), 1); st.doc.dados.signatarios = ed.signatarios; guardarTexto(ed); return mexeuNaLista(); }
    var a = b.dataset.adt; if (!a) return;
    var d = st.doc, x, r;
    if (a === "reenviar") return reenviar();
    if (a === "lerAss") { if (st.ass) conferirAssinaturas(st.ass.id, st.ass.lista, st.ass.em); return pintar(); }
    if (a === "novo") { st.novo = true; st.aviso = ""; return pintar(); }
    if (a === "fechar" || a === "voltar") { st.novo = false; st.doc = null; st.sujo = false; st.conf = false; st.prev = ""; st.aviso = ""; return carregar(); }
    if (a === "redigir") {
      var mot = (caixa().querySelector("#adt-motivo") || {}).value || "";
      if (mot.trim().length < 10) return avisar(ERROS.FALTA_MOTIVO);
      st.ocupado = "redigir"; avisar("A IA está redigindo no padrão do contrato. Pode levar até 2 minutos.", "at"); pintar();
      r = await api("redigir", { pageId: st.pid, motivo: mot, unidade: st.info.unidade || "", condominio: st.info.condominio || "" }, "POST", 200000);
      st.ocupado = "";
      if (r && r.ok) { st.novo = false; return trocar(r, "Rascunho pronto. Revise o texto e os signatários."); }
      avisar(erroTxt(r)); return pintar();
    }
    if (!d) return;
    if (a === "maisSig") { x = lerEditor(); x.signatarios.push({ nome: "", email: "", cpf: "", role: "buyer", papel: "Comprador(a)" }); st.doc.dados.signatarios = x.signatarios; guardarTexto(x); return mexeuNaLista(); }
    if (a === "previa") { if (st.prev) { st.prev = ""; return pintar(); } st.ocupado = "previa"; pintar(); x = await salvarSeMudou(); if (x) { r = await api("previa", { id: d.id }); if (r && r.ok) st.prev = '<!doctype html><html><head><meta charset="utf-8"><style>body{margin:24px}' + r.css + "</style></head><body>" + r.html + "</body></html>"; else avisar(erroTxt(r)); } st.ocupado = ""; return pintar(); }
    if (a === "salvar") { st.ocupado = "salvar"; pintar(); x = lerEditor(); r = await api("salvar", x); st.ocupado = ""; return trocar(r, "Salvo."); }
    if (a === "ajustar") {
      var ins = (caixa().querySelector("#adt-instr") || {}).value || "";
      if (ins.trim().length < 5) return avisar("escreva o ajuste que a IA deve fazer");
      st.ocupado = "ajustar"; avisar("A IA está ajustando o texto. Pode levar até 2 minutos.", "at"); pintar();
      x = await salvarSeMudou(); if (!x) { st.ocupado = ""; return pintar(); }
      r = await api("redigir", { id: d.id, instrucao: ins }, "POST", 200000); st.ocupado = ""; return trocar(r, "Texto ajustado. Revise antes de gerar.");
    }
    if (a === "gerar") { st.ocupado = "gerar"; pintar(); x = await salvarSeMudou(); if (!x) { st.ocupado = ""; return pintar(); } r = await api("gerar", { id: d.id }, "POST", 90000); st.ocupado = ""; return trocar(r, "PDF gerado."); }
    if (a === "verPdf") return linkPdf(d.id, false);
    if (a === "verAssinado") return linkPdf(d.id, true);
    if ((a === "confEnviar" || a === "enviar") && mudouSemSalvar()) { st.conf = false; return avisar("Você mudou o aditivo ou os signatários: toque em Gerar PDF de novo antes de enviar."); }
    if (a === "confEnviar") { st.conf = true; return pintar(); }
    if (a === "naoEnviar") { st.conf = false; return pintar(); }
    if (a === "enviar") { st.ocupado = "enviar"; pintar(); r = await api("enviar", { id: d.id }, "POST", 200000); st.ocupado = ""; st.conf = false; return trocar(r, "Enviado para assinatura."); }
    if (a === "atualizar") { st.ocupado = "atualizar"; pintar(); r = await api("atualizar", { id: d.id }, "POST", 90000); st.ocupado = ""; if (r && r.reprogramacao) avisarReprog(); return trocar(r, r && r.situacaoClicksign === "running" ? "Ainda aguardando assinaturas." : r && r.reprogramacao === "PEDIDO_AO_ROBO" ? "Assinado. O robô vai trocar as parcelas em aberto no Mais Controle." : r && r.reprogramacao ? "Assinado, mas o pedido ao robô falhou: use Pedir ao robô de novo no Novo fluxo." : "Situação atualizada."); }
    if (a === "cancelar") {
      var mt = window.prompt("Motivo do cancelamento do aditivo:");
      if (mt === null) return;
      st.ocupado = "cancelar"; pintar(); r = await api("cancelar", { id: d.id, motivo: mt }); st.ocupado = ""; avisarReprog(); return trocar(r, "Aditivo cancelado.");
    }
  }
  // o redesenho do editor (mais/menos signatário) não perde o texto digitado
  function guardarTexto(ed) { if (!st.doc || !ed) return; if (ed.texto !== undefined) st.doc.dados.linhas = ed.texto.split(/\n\s*\n/); if (ed.titulo) st.doc.titulo = ed.titulo; }
  // 22/12: o ✕ e o "+ Signatário" mudam a lista na tela antes de salvar; comparar só com st.doc deixava a prévia, o PDF
  // e o envio com a lista antiga (saíam os signatários tirados). st.sujo marca isso até o servidor confirmar.
  function mexeuNaLista() { st.sujo = true; st.prev = ""; st.conf = false; pintar(); }
  function mudouSemSalvar() {
    var d = st.doc; if (!d || !(d.situacao === "RASCUNHO" || d.situacao === "GERADO") || !st.grava) return false;
    var x = lerEditor(), sg = function (l) { return (l || []).map(function (s) { return [s.nome || "", s.email || "", String(s.cpf || "").replace(/\D/g, ""), s.role || ""]; }); };
    return !!st.sujo || JSON.stringify([d.titulo, (d.dados.linhas || []).join("\n\n"), sg(d.dados.signatarios)]) !== JSON.stringify([x.titulo, x.texto, sg(x.signatarios)]);
  }
  async function salvarSeMudou() {
    var d = st.doc; if (!mudouSemSalvar()) return d;
    var r = await api("salvar", lerEditor());
    if (r && r.ok) { st.sujo = false; st.doc = Object.assign({}, d, r.doc); return st.doc; }
    avisar(erroTxt(r)); return null;
  }
  // 22/12: aditivo do novo fluxo (venda/reprogramar-ui.js): o quadro sai do plano salvo; a IA só redige as cláusulas
  async function doPlano(planoId) {
    if (!caixa() || st.ocupado) return { ok: false, erro: "REDE" };
    st.doc = null; st.novo = false; st.ocupado = "redigir"; avisar("A IA está redigindo o aditivo do novo fluxo. Pode levar até 2 minutos.", "at"); pintar();
    var r = await api("redigir", { pageId: st.pid, reprogramacao: planoId, unidade: st.info.unidade || "", condominio: st.info.condominio || "" }, "POST", 200000);
    st.ocupado = "";
    if (r && r.ok) await trocar(r, "Rascunho do aditivo pronto, com o quadro do novo fluxo no ANEXO I. Revise o texto e os signatários.");
    else { avisar(erroTxt(r)); pintar(); }
    if (r && !r.ok) r.texto = erroTxt(r);
    return r;
  }
  function avisarReprog() { if (raiz.ReprogramarUI) ReprogramarUI.recarregar(); }
  // ---------- aditivo na coluna CONTRATO da lista de vendas do condomínio (23/12): quem tem aditivo e se já está todo assinado ----------
  var col = { mapa: null, ass: {}, lido: 0, lendo: false, pintar: null };
  function chave(x) { return String(x || "").replace(/-/g, "").toLowerCase(); }
  function redesenhar() { if (col.pintar) col.pintar(); }
  // o cartão da venda já leu a lista daquela unidade: a coluna acompanha sem pedir de novo
  function anotar(pid, lista) {
    if (!col.mapa) return;
    col.mapa[chave(pid)] = lista.filter(function (d) { return d.situacao !== "CANCELADO"; });
    lista.forEach(function (d) { delete col.ass[d.id]; });
    lerAssinaturasColuna().then(redesenhar);
  }
  // quantos já assinaram cada aditivo enviado (um pedido por vez à Clicksign; vale 5 min)
  async function lerAssinaturasColuna() {
    var enviados = [];
    Object.keys(col.mapa || {}).forEach(function (k) { col.mapa[k].forEach(function (d) { if (d.situacao === "ENVIADO") enviados.push(d.id); }); });
    for (var i = 0; i < enviados.length; i++) {
      var id = enviados[i], x = col.ass[id];
      if (x && Date.now() - x.em < 300000) continue;
      col.ass[id] = { em: Date.now(), ok: x ? x.ok : 0, total: x ? x.total : 0 };
      var r = await api("assinaturas", { id: id }, "POST", 60000);
      if (r && r.ok) {
        var l = r.signatarios || [];
        col.ass[id] = { em: Date.now(), total: l.length, ok: l.filter(function (s) { return s.situacao === "assinou"; }).length, recusou: l.some(function (s) { return s.situacao === "recusou"; }) };
        redesenhar();
      }
    }
  }
  async function carregarColuna(pintarLista, forcar) {
    col.pintar = pintarLista;
    if (col.lendo || (!forcar && col.mapa && Date.now() - col.lido < 60000)) return;
    col.lendo = true;
    try {
      var r = await api("resumo", {}, "POST", 30000);   // AREA_DESLIGADA: a coluna não aparece
      if (!r || !r.ok) return;
      var m = {};
      (r.aditivos || []).forEach(function (d) { (m[chave(d.vendaPagina)] = m[chave(d.vendaPagina)] || []).push(d); });
      col.mapa = m; col.lido = Date.now(); estilo(); redesenhar();
      await lerAssinaturasColuna();
    } finally { col.lendo = false; }
  }
  // 23/12 (dono): o aditivo fica na MESMA coluna do contrato, separado por uma divisória; sem aditivo não aparece nada.
  // Com mais de um, o que pede ação vem primeiro: aguardando assinatura, depois o não enviado, por último o assinado
  function selo(pid) {
    var l = (col.mapa && col.mapa[chave(pid)]) || [];
    if (!l.length) return "";
    var ordem = { ENVIADO: 0, RASCUNHO: 1, GERADO: 1, ASSINADO: 2 };
    var d = l.slice().sort(function (a, b) { return ordem[a.situacao] - ordem[b.situacao]; })[0];
    var h, dica;
    if (d.situacao === "ASSINADO") { h = '<span class="cd-etapa ass">✓ ADITIVO</span>'; dica = "Aditivo assinado por todos"; }
    else if (d.situacao !== "ENVIADO") { h = '<span class="cd-etapa">⚠ ADITIVO NÃO ENVIADO</span>'; dica = "Aditivo escrito, ainda não enviado para assinatura"; }
    else {
      var a = col.ass[d.id];
      if (a && a.recusou) { h = '<span class="cd-etapa erro">✗ ADITIVO RECUSADO</span>'; dica = "Alguém recusou a assinatura"; }
      else if (a && a.total && a.ok < a.total) {
        var falta = a.total - a.ok;
        h = '<span class="cd-etapa">⚠ ADITIVO: FALTA' + (falta > 1 ? "M " : " ") + falta + " DE " + a.total + '<span class="prog">' +
          Array.from({ length: Math.min(a.total, 12) }, function (_, k) { return '<i class="' + (k < a.ok ? "f" : "") + '"></i>'; }).join("") + "</span></span>";
        dica = a.ok + " de " + a.total + " assinaturas feitas";
      } else { h = '<span class="cd-etapa">⚠ ADITIVO AGUARDANDO ASSINATURA</span>'; dica = "Enviado para assinatura"; }
    }
    if (l.length > 1) { h += ' <small>+' + (l.length - 1) + "</small>"; dica += " · " + l.length + " aditivos nesta unidade"; }
    return '<span class="cd-adt" data-adt-un="' + e(pid) + '" title="' + e(dica + " (toque para abrir)") + '">' + h + "</span>";
  }

  raiz.AditivosUI = { coluna: { carregar: carregarColuna, selo: selo }, montar: montar, doPlano: doPlano, soltar: function () { st.pid = ""; st.el = null; st.doc = null; st.novo = false; } };
})(window);
