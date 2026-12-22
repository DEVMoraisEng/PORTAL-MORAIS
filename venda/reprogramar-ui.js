/* Novo fluxo depois do contrato, com aditivo (pedido do diretor, 22/12/2026; PORTAL-API 0240, worker/src/reprogramar).
   Na aba Contrato do cartão da unidade do condomínio. As parcelas pagas, pagas em parte, de terceiros (financiamento,
   FGTS) e de permuta ficam travadas; só o saldo em aberto é redistribuído, com as mesmas travas do Alterar fluxo.
   A conta é em valor de contrato (o do Mais Controle, sem correção): o que fica + o novo fluxo = valor da casa, ao centavo.
   O VALOR DA CASA NÃO MUDA. Ao salvar, pergunta "Gerar o aditivo agora?" (o quadro do aditivo sai do portal, não da IA);
   depois de assinado, o robô troca no Mais Controle só as parcelas em aberto.
   Também serve para adiantamento/abatimento: "Adiantar parcelas" junta as escolhidas numa parcela na data do pagamento.
   ReprogramarUI.montar(elemento, pageIdDaLinha)   a cada desenho do cartão */
(function (raiz) {
  "use strict";
  var ESTILO = ".rpg{margin-top:14px;border:1.5px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg2);min-width:0}" +
    ".rpg h4{margin:0 0 8px;font-size:13px;color:var(--azul-esc)}html[data-tema=escuro] .rpg h4{color:var(--teal)}" +
    ".rpg-res{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:8px;margin:6px 0}.rpg-res div{background:var(--sup);border:1px solid var(--border);border-radius:8px;padding:6px 9px;font-size:12px;color:var(--text3);min-width:0}" +
    ".rpg-res b{display:block;font-size:14px;color:var(--text)}.rpg-res .ok b{color:#1E8449}.rpg-res .err b{color:#a12a2a}" +
    ".rpg-wrap{overflow-x:auto;margin-top:6px;border:1px solid var(--border);border-radius:8px;background:var(--sup)}" +
    ".rpg table{border-collapse:collapse;width:100%;font-size:12.5px}.rpg th{font-size:10px;text-transform:uppercase;color:var(--text3);text-align:left;padding:6px 8px;border-bottom:1px solid var(--border);white-space:nowrap}" +
    ".rpg td{padding:5px 8px;border-bottom:1px solid var(--border);white-space:nowrap}.rpg td.n{text-align:right}.rpg tr.trava td{color:var(--text3)}" +
    ".rpg input,.rpg select,.rpg textarea{font:inherit;font-size:13px;padding:6px 8px;border:1px solid var(--border);border-radius:6px;background:var(--sup);color:var(--text);box-sizing:border-box;min-width:0}" +
    ".rpg td input.v{width:110px;text-align:right}.rpg td input.q{width:56px;text-align:right}.rpg td input.d{width:140px}.rpg textarea{width:100%;resize:vertical}" +
    ".rpg label.blk{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.4px;margin-top:10px}" +
    ".rpg-bts{display:flex;gap:8px;flex-wrap:wrap;margin-top:8px}.rpg-nota{font-size:12px;color:var(--text3);margin-top:6px}" +
    ".rpg-st{font-size:11px;font-weight:800;border-radius:20px;padding:3px 9px;white-space:nowrap;background:var(--bg3);color:var(--text2)}" +
    ".rpg-st.ADITIVO{background:#E8F1FB;color:#295778}.rpg-st.ASSINADO,.rpg-st.NO_ROBO{background:#FEF5E7;color:#B7791F}.rpg-st.APLICADO{background:#D5F5E3;color:#1E8449}.rpg-st.ERRO{background:#FBE1E1;color:#a12a2a}" +
    ".rpg-aviso{font-size:13px;padding:8px 10px;border-radius:8px;margin-top:8px}.rpg-aviso:empty{display:none}.rpg-aviso.ok{background:#E8F6EE;color:#1a6b40}.rpg-aviso.err{background:#FBE1E1;color:#a12a2a}.rpg-aviso.at{background:#E8F1FB;color:#295778}" +
    ".rpg-lista{margin:6px 0 0 18px;padding:0;font-size:12.5px}.rpg-conf{margin-top:10px;padding:10px 12px;border:1.5px solid #295778;border-radius:8px;background:#F3F8FD;font-size:13px}" +
    "html[data-tema=escuro] .rpg-conf{background:var(--bg3)}.rpg-adi{margin-top:8px;padding:8px 10px;border:1px dashed var(--border);border-radius:8px;font-size:12.5px}" +
    "@media (max-width:700px){.rpg .cd-bt{min-height:44px}.rpg input,.rpg select,.rpg textarea{font-size:16px;min-height:44px}.rpg-res{grid-template-columns:minmax(0,1fr)}.rpg td input.v{width:120px}.rpg td input.d{width:150px}}";
  var TIPOS = [["sinal", "Sinal"], ["entrada", "Entrada à vista"], ["pre", "Pré-chaves"], ["balao", "Balão"], ["pos", "Pós-chaves"], ["fin", "Financiamento (só baixa)"], ["fgts", "FGTS"]];
  var NOME = { sinal: "Sinal", entrada: "Entrada à vista", pre: "Pré-chaves", balao: "Balão", pos: "Pós-chaves", fin: "Financiamento", fgts: "FGTS", terceiros: "Financiamento/FGTS", outro: "Outra", prereserva: "Reserva" };
  var SIT = { RASCUNHO: "Rascunho salvo", ADITIVO: "Aditivo em andamento", ASSINADO: "Aditivo assinado", NO_ROBO: "No robô do Mais Controle", APLICADO: "Aplicado no Mais Controle", ERRO: "Erro no robô" };
  var ERROS = { AREA_DESLIGADA: "o novo fluxo ainda não está ligado para você", SEM_PERMISSAO: "sem permissão para gravar", SEM_RETRATO: "ainda não li as parcelas desta venda no Mais Controle: toque em Ler do Mais Controle",
    SEM_VALOR_DA_CASA: "a venda está sem VALOR DE VENDA", MC_DIFERENTE_DO_VALOR: "a soma das parcelas no Mais Controle (em valor de contrato) não bate com o valor da casa: acerte o Mais Controle antes",
    NADA_EM_ABERTO: "não há parcela em aberto que possa mudar", VENDA_FORA_DO_MC: "a venda ainda não está no Mais Controle", VENDA_FORA_DO_BANCO: "esta unidade não está no banco de vendas do condomínio",
    RETRATO_VELHO: "as parcelas foram lidas do Mais Controle antes de hoje: toque em Ler do Mais Controle e salve de novo", FALTA_MOTIVO: "escreva o motivo da mudança (pelo menos uma frase)",
    JA_TEM_PLANO: "já existe um novo fluxo com aditivo em andamento para esta venda", CANCELE_O_ADITIVO: "cancele o aditivo primeiro (na lista de aditivos)", JA_ASSINADO: "o aditivo já foi assinado",
    PASSO_INVALIDO: "este passo não vale na situação atual", ROBO_NAO_PEDIDO: "não consegui pedir ao robô, tente de novo", RETRATO_PROCESSANDO: "a leitura do Mais Controle já está em andamento",
    NOTION_OCUPADO: "outra operação desta venda ainda está em andamento: espere um minuto e tente de novo",
    REDE: "sem conexão com o servidor", SEM_RESPOSTA: "o servidor não respondeu" };
  var st = { pid: "", el: null, ligada: null, grava: false, est: null, ed: null, ocupado: "", aviso: "", tipoAviso: "err", conf: null, sim: null, lendo: 0, adi: null, fgts: null };

  function e(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function c2(x) { return Math.round((Number(x) + (x >= 0 ? 1e-9 : -1e-9)) * 100) / 100; }
  function moeda(v) { return "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function numBR(v) { return Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function lerNum(t) {
    var s = String(t == null ? "" : t).trim().replace(/^R\$\s*/, "");
    if (!s) return 0;
    var n = /,/.test(s) ? Number(s.replace(/\./g, "").replace(",", ".")) : Number(s);
    return isFinite(n) ? c2(n) : NaN;
  }
  function dataBR(d) { var m = String(d || "").match(/^(\d{4})-(\d{2})-(\d{2})/); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
  function maisMeses(d, n) {
    if (raiz.FluxoLivre && FluxoLivre.maisMeses) return FluxoLivre.maisMeses(d, n);
    var m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/); if (!m) return "";
    var a = +m[1], me = +m[2] - 1 + n, dia = +m[3]; a += Math.floor(me / 12); me = ((me % 12) + 12) % 12;
    var ult = new Date(Date.UTC(a, me + 1, 0)).getUTCDate();
    return a + "-" + String(me + 1).padStart(2, "0") + "-" + String(Math.min(dia, ult)).padStart(2, "0");
  }
  function hoje() { return new Date(Date.now() - 3 * 3600e3).toISOString().slice(0, 10); }
  function estilo() { if (document.getElementById("rpg-css")) return; var s = document.createElement("style"); s.id = "rpg-css"; s.textContent = ESTILO; document.head.appendChild(s); }
  function erroTxt(r) { var cd = (r && r.erro) || "REDE"; if (cd === "FALHA" && r.detalhe) return "falha no servidor: " + r.detalhe; var t = ERROS[cd] || cd;
    if (cd === "MC_DIFERENTE_DO_VALOR" && r.somaMC != null) t += " (Mais Controle " + moeda(r.somaMC) + ", casa " + moeda(r.valorCasa) + ", " + (r.somaMC > r.valorCasa ? "sobra " : "falta ") + moeda(Math.abs(r.somaMC - r.valorCasa)) + ")";
    return t; }
  function sessao() { try { return (typeof S !== "undefined" && S && S.token) || ""; } catch (x) { return ""; } }
  async function api(acao, corpo, metodo, ms) {
    var ctl = typeof AbortController === "function" ? new AbortController() : null, tm = ctl ? setTimeout(function () { ctl.abort(); }, ms || 45000) : null;
    try {
      var r = await fetch("/api/reprogramar/" + acao, { method: metodo || "POST", cache: "no-store", signal: ctl ? ctl.signal : undefined,
        headers: { "X-Sessao": sessao(), "content-type": "application/json" }, body: metodo === "GET" ? undefined : JSON.stringify(corpo || {}) });
      return (await r.json().catch(function () { return null; })) || { ok: false, erro: "REDE" };
    } catch (x) { return { ok: false, erro: "REDE" }; } finally { if (tm) clearTimeout(tm); }
  }
  // a leitura do Mais Controle é a mesma da antecipação (robô mc-retrato pela fila)
  async function vendaAcao(acao, corpo) {
    try {
      /* 22/12: id do clique, o mesmo na repetição pela AWS; com ele a repetição retoma a trava do pedido que morreu em 503 */
      corpo = Object.assign({ _pedido: Date.now().toString(36) + Math.random().toString(36).slice(2, 12) }, corpo);
      var ir = function (aws) { var h = { "Content-Type": "application/json", "X-Sessao": sessao() }; if (aws) h["X-Motor"] = "aws"; return fetch("/api/venda/" + acao, { method: "POST", headers: h, body: JSON.stringify(corpo), cache: "no-store", credentials: "same-origin" }); };
      var r = await ir(false), o; try { o = await r.json(); } catch (x) { o = null; }
      if (!o && r.status === 503) { r = await ir(true); try { o = await r.json(); } catch (x) { o = null; } }
      return o || { ok: false, erro: "SEM_RESPOSTA" };
    } catch (x) { return { ok: false, erro: "SEM_RESPOSTA" }; }
  }
  function caixa() { var c = st.el; return c && c.isConnected !== false && c.dataset.pid === st.pid ? c : null; }
  function avisar(t, tipo) { st.aviso = t || ""; st.tipoAviso = tipo || "err"; var a = caixa() && caixa().querySelector(".rpg-aviso"); if (a) { a.className = "rpg-aviso " + st.tipoAviso; a.textContent = st.aviso; } }

  async function montar(el, pid) {
    if (!el || !/^[0-9a-f-]{32,36}$/i.test(String(pid || ""))) return;
    estilo();
    var mesma = st.pid === pid;
    st.el = el; el.dataset.pid = pid;
    if (!mesma) { st.pid = pid; st.est = null; st.ed = null; st.aviso = ""; st.conf = null; st.sim = null; st.adi = null; st.fgts = null; }
    if (st.ligada === null) { var l = await api("ligada", null, "GET", 20000); st.ligada = !!(l && l.ok && l.ligada); st.grava = !!(l && l.grava); }
    if (!caixa()) return;
    if (!st.ligada) { el.hidden = true; el.innerHTML = ""; return; }
    el.hidden = false;
    if (!mesma || !st.est) await carregar(); else pintar();
  }
  async function carregar() {
    var pid = st.pid, r = await api("estado", { pageId: pid });
    if (st.pid !== pid) return;
    if (r && r.ok) st.est = r; else { st.est = null; avisar(erroTxt(r)); }
    pintar();
    if (st.est && st.est.base && st.est.base.processando && !st.lendo) acompanhar(18);
  }
  function acompanhar(voltas) {
    st.lendo = voltas;
    setTimeout(async function () {
      if (!caixa()) { st.lendo = 0; return; }
      await carregar();
      var b = st.est && st.est.base;
      if (voltas > 1 && b && b.processando) return acompanhar(voltas - 1);
      st.lendo = 0;
      if (b && b.processando) avisar("A leitura do Mais Controle está demorando. Confira de novo em alguns minutos.", "at");
      else if (b && b.lidoHoje) avisar("Parcelas lidas do Mais Controle agora.", "ok");
      pintar();
    }, 10000);
  }

  // ---------- desenho ----------
  function htmlResumo(b, soma) {
    var dif = soma == null ? null : c2(b.saldo - soma);
    return '<div class="rpg-res"><div>Valor da casa (não muda)<b>' + moeda(b.valorCasa) + "</b></div>" +
      "<div>Fica (pagas, em parte, vencidas)<b>" + moeda(b.fica) + "</b></div>" +
      '<div class="' + (dif == null ? "" : Math.abs(dif) < 0.005 ? "ok" : "err") + '">Saldo a redistribuir<b>' + moeda(b.saldo) + "</b>" +
      (dif == null ? "" : Math.abs(dif) < 0.005 ? "novo fluxo fecha ao centavo" : (dif > 0 ? "faltam " : "sobram ") + moeda(Math.abs(dif))) + "</div></div>";
  }
  function htmlMantidas(b) {
    var ps = (b.mantidas || []).slice().sort(function (a, z) { return String(a.data).localeCompare(String(z.data)); });
    if (!ps.length) return "";
    return '<details><summary class="rpg-nota" style="cursor:pointer">Parcelas que ficam como estão (' + ps.length + ")</summary>" +
      '<div class="rpg-wrap"><table><thead><tr><th>Data</th><th>Tipo</th><th>Valor de contrato</th><th>Situação</th></tr></thead><tbody>' +
      ps.map(function (p) {
        var sit = p.pago ? "paga" : p.parcial || p.recebido > 0 ? "paga em parte" : p.permuta ? "permuta" : b.corte && String(p.data) < b.corte ? "vencida, em aberto" : p.tipo === "terceiros" ? (p.sub || "terceiros") : "fica";
        return '<tr class="trava"><td>' + e(dataBR(p.data)) + "</td><td>" + e(NOME[p.tipo] || p.tipo) + '</td><td class="n">' + e(moeda(p.raw)) + "</td><td>" + e(sit) + "</td></tr>";
      }).join("") + "</tbody></table></div></details>";
  }
  function somaLinhas(ls) {
    return c2((ls || []).reduce(function (s, l) { var n = Math.max(1, l.n | 0), v = lerNum(l.v), u = lerNum(l.u); return s + (isFinite(v) ? v : 0) * (n - (u > 0 ? 1 : 0)) + (u > 0 ? u : 0); }, 0));
  }
  function fatorAtual(b) {
    var f = (b.abertas || []).filter(function (p) { return p.tipo === "pre" || p.tipo === "balao"; }).map(function (p) { return Number(p.fator) || 1; });
    return f.length ? Math.max.apply(null, f) : 1;
  }
  function htmlEditor(b) {
    var ed = st.ed, oc = !!st.ocupado, soma = somaLinhas(ed.linhas);
    var h = htmlResumo(b, soma) + htmlMantidas(b) +
      '<div class="rpg-nota">Novo fluxo do saldo, em valor de contrato (sem correção). Pré-chaves e balão seguem pelo INCC-M e pós-chaves pelo IPCA + 1% desde a data-base do contrato. O financiamento só pode baixar (o banco aprovou menos); a diferença vai para as parcelas do cliente.</div>' +
      '<div class="rpg-wrap"><table><thead><tr><th></th><th>Tipo</th><th>Valor</th><th>Qtde</th><th>1º vencimento</th><th>A cada (meses)</th><th>Última (se diferente)</th><th>Até</th><th></th></tr></thead><tbody>' +
      ed.linhas.map(function (l, i) {
        var n = Math.max(1, l.n | 0), ate = l.d ? dataBR(maisMeses(l.d, (n - 1) * Math.max(1, l.i | 0))) : "";
        return "<tr><td><input type=\"checkbox\" data-rl=\"sel\" data-i=\"" + i + '"' + (l.sel ? " checked" : "") + ' aria-label="Escolher para adiantar"></td>' +
          '<td><select data-rl="t" data-i="' + i + '" aria-label="Tipo">' + TIPOS.map(function (t) { return '<option value="' + t[0] + '"' + (t[0] === l.t ? " selected" : "") + ">" + t[1] + "</option>"; }).join("") + "</select></td>" +
          '<td><input class="v" data-rl="v" data-i="' + i + '" inputmode="decimal" value="' + e(l.v) + '" aria-label="Valor"></td>' +
          '<td><input class="q" data-rl="n" data-i="' + i + '" inputmode="numeric" value="' + e(l.n) + '" aria-label="Quantidade"></td>' +
          '<td><input class="d" type="date" data-rl="d" data-i="' + i + '" value="' + e(l.d) + '" aria-label="Primeiro vencimento"></td>' +
          '<td><input class="q" data-rl="i" data-i="' + i + '" inputmode="numeric" value="' + e(l.i) + '" aria-label="Intervalo em meses"></td>' +
          '<td><input class="v" data-rl="u" data-i="' + i + '" inputmode="decimal" value="' + e(l.u) + '" aria-label="Valor da última"></td>' +
          "<td>" + e(ate) + '</td><td><button type="button" class="cd-bt" data-rpg-tirar="' + i + '" aria-label="Tirar linha">✕</button></td></tr>';
      }).join("") + "</tbody></table></div>" +
      '<div class="rpg-bts"><button type="button" class="cd-bt" data-rpg="maisLinha">+ Linha</button>' +
      '<button type="button" class="cd-bt" data-rpg="adiAbrir">Adiantar / abater…</button>' +
      (b.temFgts && !b.nFgts ? "" : '<button type="button" class="cd-bt" data-rpg="fgtsAbrir">FGTS do contrato da Caixa…</button>') +
      '<button type="button" class="cd-bt" data-rpg="desfazer">Voltar ao fluxo de hoje</button></div>';
    if (st.adi) {
      var f = fatorAtual(b);
      h += '<div class="rpg-adi"><b>Adiantamento ou abatimento</b>' +
        '<div class="rpg-nota">Adiantar: marque as linhas (caixinha à esquerda); elas viram uma parcela de balão na data do pagamento, com o mesmo valor de contrato. O cliente paga o valor corrigido até a data (sem desconto: só deixa de pagar a correção do período adiantado).</div>' +
        '<div class="rpg-bts"><label class="blk" style="margin:0">Data do pagamento<input type="date" id="rpg-adi-data" value="' + e(st.adi.data) + '"></label>' +
        '<button type="button" class="cd-bt" data-rpg="adiantar" style="align-self:flex-end">Adiantar as marcadas</button></div>' +
        '<div class="rpg-nota">Abater: o valor pago (corrigido) vira valor de contrato pelo fator de hoje (' + e(f.toFixed(6).replace(".", ",")) + ") e sai das linhas marcadas, na mesma proporção.</div>" +
        '<div class="rpg-bts"><label class="blk" style="margin:0">Valor pago (R$)<input id="rpg-adi-valor" inputmode="decimal" value="' + e(st.adi.valor) + '"></label>' +
        '<button type="button" class="cd-bt" data-rpg="abater" style="align-self:flex-end">Abater nas marcadas</button>' +
        '<button type="button" class="cd-bt" data-rpg="adiFechar" style="align-self:flex-end">Fechar</button></div></div>';
    }
    if (st.fgts) {
      h += '<div class="rpg-adi"><b>FGTS do contrato da Caixa</b>' +
        '<div class="rpg-nota">Escreva o FGTS que está no contrato. A diferença para o que existe hoje sai das linhas marcadas (sem marcar nenhuma, de todas as pré-chaves), na mesma proporção; se o FGTS baixou, volta para elas. O valor da casa não muda.</div>' +
        '<div class="rpg-bts"><label class="blk" style="margin:0">FGTS no contrato (R$)<input id="rpg-fgts-valor" inputmode="decimal" value="' + e(st.fgts.valor) + '"></label>' +
        '<button type="button" class="cd-bt" data-rpg="fgts" style="align-self:flex-end">Aplicar</button>' +
        '<button type="button" class="cd-bt" data-rpg="fgtsFechar" style="align-self:flex-end">Fechar</button></div></div>';
    }
    if (st.sim) {
      if (st.sim.erros && st.sim.erros.length) h += '<div class="rpg-aviso err"><b>Não fecha:</b><ul class="rpg-lista">' + st.sim.erros.map(function (x) { return "<li>" + e(x) + "</li>"; }).join("") + "</ul></div>";
      else h += '<div class="rpg-aviso ok">Novo fluxo confere: ' + e(moeda(st.sim.soma)) + " redistribuídos e as travas de sempre ok.</div>";
      if (st.sim.avisos && st.sim.avisos.length) h += '<div class="rpg-aviso at"><ul class="rpg-lista">' + st.sim.avisos.map(function (x) { return "<li>" + e(x) + "</li>"; }).join("") + "</ul></div>";
    }
    h += '<label class="blk">Motivo da mudança (vai para o aditivo)<textarea id="rpg-motivo" rows="3" placeholder="Ex.: o cliente pediu para juntar as pré-chaves de 2027 num balão em dezembro de 2027.">' + e(ed.motivo) + "</textarea></label>" +
      '<div class="rpg-bts"><button type="button" class="cd-bt" data-rpg="simular"' + (oc ? " disabled" : "") + ">" + (st.ocupado === "simular" ? "Conferindo…" : "Conferir") + "</button>" +
      (st.grava ? '<button type="button" class="cd-bt pri" data-rpg="salvar"' + (oc ? " disabled" : "") + ">" + (st.ocupado === "salvar" ? "Salvando…" : "Salvar novo fluxo") + "</button>" : "") +
      '<button type="button" class="cd-bt" data-rpg="fecharEd">Cancelar</button></div>';
    return h;
  }
  function htmlPlano(pl, b) {
    var d = pl.dados || {}, oc = !!st.ocupado, sit = pl.situacao;
    var h = '<div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;justify-content:space-between"><div><b>Novo fluxo</b> <small class="rpg-nota">salvo por ' + e(pl.criadoPor) + "</small></div>" +
      '<span class="rpg-st ' + e(sit) + '">' + e(SIT[sit] || sit) + "</span></div>" +
      '<div class="rpg-nota">Motivo: ' + e(d.motivo) + "</div>" + htmlResumo({ valorCasa: d.valorCasa, fica: d.fica, saldo: d.saldo }, null) +
      '<ul class="rpg-lista">' + (d.linhas || []).map(function (l) {
        var ult = maisMeses(l.d, (l.n - 1) * l.i);
        return "<li>" + e(NOME[l.t] || l.t) + ": " + (l.n > 1 ? l.n + "× " + e(moeda(l.v)) + (l.u ? " (última " + e(moeda(l.u)) + ")" : "") + ", " + e(dataBR(l.d)) + " a " + e(dataBR(ult)) : e(moeda(l.v)) + " em " + e(dataBR(l.d))) + "</li>";
      }).join("") + "</ul>";
    var bts = [];
    if (sit === "RASCUNHO" && st.grava) { bts.push(["gerarAditivo", "Gerar o aditivo", "pri"]); bts.push(["editar", "Editar"]); bts.push(["cancelarPlano", "Descartar"]); }
    if (sit === "ADITIVO") h += '<div class="rpg-nota">O aditivo está na lista "Aditivos ao contrato" logo abaixo. Quando todos assinarem, o portal pede ao robô para trocar as parcelas em aberto no Mais Controle.</div>';
    if (sit === "ASSINADO" || sit === "NO_ROBO") {
      h += '<div class="rpg-nota">Aditivo assinado. ' + (sit === "NO_ROBO" ? "O robô do Mais Controle vai trocar só as parcelas em aberto (o computador do servidor precisa estar ligado)." : "Falta pedir ao robô.") + "</div>";
      if (st.est.erroRobo) h += '<div class="rpg-aviso err">Último erro do robô: ' + e(st.est.erroRobo) + "</div>";
      if (st.grava) bts.push(["roboDeNovo", sit === "ASSINADO" ? "Pedir ao robô" : "Pedir ao robô de novo"]);
      bts.push(["ler", "Ler do Mais Controle"]);
    }
    if (bts.length) h += '<div class="rpg-bts">' + bts.map(function (x) { return '<button type="button" class="cd-bt' + (x[2] ? " " + x[2] : "") + '" data-rpg="' + x[0] + '"' + (oc ? " disabled" : "") + ">" + (st.ocupado === x[0] ? "Aguarde…" : x[1]) + "</button>"; }).join("") + "</div>";
    if (st.conf === pl.id) h += '<div class="rpg-conf"><b>Gerar o aditivo agora?</b> A IA redige as cláusulas no padrão do contrato e o portal coloca o quadro do novo fluxo (ANEXO I) com os valores acima. Você revisa antes de gerar o PDF e enviar.' +
      '<div class="rpg-bts"><button type="button" class="cd-bt pri" data-rpg="gerarAditivo">Sim, gerar o aditivo</button><button type="button" class="cd-bt" data-rpg="naoGerar">Depois</button></div></div>';
    return h;
  }
  function pintar() {
    var c = caixa(); if (!c) return;
    var mot = c.querySelector("#rpg-motivo"); if (mot && st.ed) st.ed.motivo = mot.value;
    var est = st.est, b = est && est.base, pl = est && est.plano, h = "";
    if (!est) h = '<div class="rpg-nota">Carregando…</div>';
    else if (pl && !st.ed) h = htmlPlano(pl, b);
    else if (st.ed && b && b.ok) h = htmlEditor(b);
    else {
      var lido = b && b.lido ? "Parcelas lidas do Mais Controle em " + dataBR(b.lido.slice(0, 10)) + " " + b.lido.slice(11, 16) : "Parcelas ainda não lidas do Mais Controle";
      h = '<div class="rpg-nota">Muda o fluxo do saldo depois do contrato, sem mudar o valor da casa: as parcelas pagas ficam, o saldo é redistribuído com as travas do Alterar fluxo, o portal gera o aditivo e, depois de assinado, o Mais Controle é atualizado sozinho.</div>' +
        (b && b.ok ? htmlResumo(b, null) : b && b.erro ? '<div class="rpg-aviso err">' + e(erroTxt(b)) + "</div>" : "") +
        '<div class="rpg-nota">' + e(lido) + (b && b.processando ? " · leitura em andamento…" : "") + "</div>" +
        (est.ultimo ? '<div class="rpg-nota">Último novo fluxo aplicado: ' + e(dataBR(String(est.ultimo.atualizadoEm || "").slice(0, 10))) + "</div>" : "") +
        '<div class="rpg-bts">' + (st.grava && b && b.ok ? '<button type="button" class="cd-bt pri" data-rpg="editar"' + (b.lidoHoje ? "" : ' title="Leia do Mais Controle antes de salvar"') + ">Alterar o fluxo (com aditivo)</button>" : "") +
        '<button type="button" class="cd-bt" data-rpg="ler"' + (st.lendo || (b && b.processando) ? " disabled" : "") + ">" + (st.lendo ? "Lendo… (até 3 min)" : "Ler do Mais Controle") + "</button></div>";
    }
    c.innerHTML = '<div class="rpg"><h4>Novo fluxo depois do contrato</h4>' + h + '<div class="rpg-aviso ' + e(st.tipoAviso) + '" role="status">' + e(st.aviso) + "</div></div>";
    if (!c.dataset.ligado) { c.dataset.ligado = "1"; c.addEventListener("click", clique); c.addEventListener("change", mudou); c.addEventListener("input", digitou); }
  }

  // ---------- editor ----------
  function linhaEd(l) { return { t: l.t, v: numBR(l.v), n: String(l.n || 1), d: String(l.d || "").slice(0, 10), i: String(l.i || 1), u: l.u ? numBR(l.u) : "", sel: false }; }
  function abrirEditor(pl) {
    var b = st.est.base, ls = pl ? pl.dados.linhas : b.linhas;
    st.ed = { linhas: (ls || []).map(linhaEd), motivo: pl ? pl.dados.motivo || "" : "" };
    st.sim = null; st.adi = null; st.fgts = null; st.conf = null; st.aviso = "";
  }
  function linhasPedido() {
    return st.ed.linhas.map(function (l) {
      var u = lerNum(l.u);
      return { t: l.t, v: lerNum(l.v), n: Math.max(1, parseInt(l.n, 10) || 1), d: l.d, i: Math.max(1, parseInt(l.i, 10) || 1), u: u > 0 ? u : 0, x: "" };
    });
  }
  function digitou(ev) {
    var x = ev.target, k = x.dataset && x.dataset.rl; if (!k || !st.ed) return;
    var l = st.ed.linhas[Number(x.dataset.i)]; if (!l) return;
    if (k === "sel") return;
    l[k] = x.value; st.sim = null;
    var c = caixa(), b = st.est && st.est.base, res = c && c.querySelector(".rpg-res");
    if (res && b) res.outerHTML = htmlResumo(b, somaLinhas(st.ed.linhas));
  }
  function mudou(ev) {
    var x = ev.target, k = x.dataset && x.dataset.rl; if (!k || !st.ed) return;
    var l = st.ed.linhas[Number(x.dataset.i)]; if (!l) return;
    if (k === "sel") l.sel = x.checked; else { l[k] = x.value; st.sim = null; if (k === "t") pintar(); }   // 22/12: data digitada não redesenha no meio (o ano "20" virava 0020)
  }
  function adiantar() {
    var c = caixa(), d = (c.querySelector("#rpg-adi-data") || {}).value || "";
    st.adi.data = d;
    var marc = st.ed.linhas.filter(function (l) { return l.sel; });
    if (!marc.length) return avisar("marque as linhas que o cliente vai adiantar");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= hoje()) return avisar("a data do pagamento tem de ser depois de hoje (o Mais Controle cobra a parcela nessa data)");
    var raw = somaLinhas(marc);
    st.ed.linhas = st.ed.linhas.filter(function (l) { return !l.sel; });
    st.ed.linhas.unshift({ t: "balao", v: numBR(raw), n: "1", d: d, i: "1", u: "", sel: false });
    if (!st.ed.motivo) st.ed.motivo = "Adiantamento de parcelas pelo comprador, com pagamento em " + dataBR(d) + ", sem desconto (corrigido pelo índice do contrato até a data do pagamento).";
    st.sim = null; avisar("As " + marc.length + " linhas marcadas viraram 1 parcela de " + moeda(raw) + " (valor de contrato) em " + dataBR(d) + ". Confira e salve.", "ok"); pintar();
  }
  function abater() {
    var c = caixa(), b = st.est.base, d = (c.querySelector("#rpg-adi-data") || {}).value || "", vt = (c.querySelector("#rpg-adi-valor") || {}).value || "";
    st.adi.data = d; st.adi.valor = vt;
    var pago = lerNum(vt), f = fatorAtual(b), marc = st.ed.linhas.filter(function (l) { return l.sel; });
    if (!(pago > 0)) return avisar("escreva o valor que o cliente vai pagar");
    if (!marc.length) return avisar("marque as linhas de onde o valor sai");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || d <= hoje()) return avisar("a data do pagamento tem de ser depois de hoje");
    var raw = c2(pago / f), total = somaLinhas(marc);
    if (raw >= total) return avisar("o valor cobre todas as linhas marcadas: use Adiantar");
    var k = 1 - raw / total;
    marc.forEach(function (l) { var v = lerNum(l.v), u = lerNum(l.u); l.v = numBR(c2(v * k)); if (u > 0) l.u = numBR(c2(u * k)); l.sel = false; });
    // o arredondamento fica na parcela do abatimento: o que as marcadas perderam vira a parcela nova, ao centavo
    var resto = c2(total - somaLinhas(marc));
    st.ed.linhas.unshift({ t: "balao", v: numBR(resto > 0 ? resto : raw), n: "1", d: d, i: "1", u: "", sel: false });
    if (!st.ed.motivo) st.ed.motivo = "Abatimento de " + moeda(pago) + " pago pelo comprador em " + dataBR(d) + ", reduzindo proporcionalmente as parcelas escolhidas, sem desconto.";
    st.sim = null; avisar("Abatimento de " + moeda(pago) + " ≈ " + moeda(resto > 0 ? resto : raw) + " em valor de contrato. As linhas marcadas caíram " + (100 * (1 - k)).toFixed(2).replace(".", ",") + "%. Confira e salve.", "ok"); pintar();
  }

  // FGTS do contrato da Caixa: pelo valor cheio (sem correção); a diferença sai das pré-chaves na mesma proporção
  function incluirFgts() {
    var b = st.est.base, txt = (caixa().querySelector("#rpg-fgts-valor") || {}).value || "";
    st.fgts.valor = txt;
    var v = lerNum(txt), marc = st.ed.linhas.filter(function (l) { return l.sel && l.t !== "fgts" && l.t !== "fin"; });
    if (!marc.length) marc = st.ed.linhas.filter(function (l) { return l.t === "pre"; });
    var lf = st.ed.linhas.filter(function (l) { return l.t === "fgts"; })[0];
    var fin = st.ed.linhas.filter(function (l) { return l.t === "fin"; })[0] || (b.abertas || []).concat(b.mantidas || []).filter(function (p) { return p.sub === "financiamento"; }).map(function (p) { return { d: String(p.data).slice(0, 10) }; })[0];
    if (!(v > 0)) return avisar("escreva o valor do FGTS");
    if (!lf && !fin) return avisar("não achei a data do financiamento: inclua a linha de FGTS à mão");
    var dif = c2(v - (lf ? lerNum(lf.v) : 0)), total = somaLinhas(marc);
    if (!dif) return avisar("o FGTS do novo fluxo já é esse valor", "at");
    if (!marc.length || !(dif < total)) return avisar("a diferença é maior que as linhas de onde ela sairia");
    var k = (total - dif) / total;
    marc.forEach(function (l) { l.v = numBR(c2(lerNum(l.v) * k)); if (lerNum(l.u) > 0) l.u = numBR(c2(lerNum(l.u) * k)); l.sel = false; });
    // os centavos do arredondamento ficam na última parcela da última linha mexida
    var ult = marc[marc.length - 1], resto = c2(total - dif - somaLinhas(marc)), n = Math.max(1, ult.n | 0);
    if (resto) {
      if (n > 1) ult.u = numBR(c2((lerNum(ult.u) > 0 ? lerNum(ult.u) : lerNum(ult.v)) + resto));
      else ult.v = numBR(c2(lerNum(ult.v) + resto));
    }
    if (lf) lf.v = numBR(v); else st.ed.linhas.push({ t: "fgts", v: numBR(v), n: "1", d: fin.d, i: "1", u: "", sel: false });
    if (!st.ed.motivo) st.ed.motivo = "O contrato de financiamento informou FGTS de " + moeda(v) + ", e a diferença de " + moeda(Math.abs(dif)) + (dif > 0 ? " foi abatida das" : " voltou para as") + " parcelas, sem alterar o valor da casa.";
    st.sim = null; st.fgts = null;
    var tm = caixa().querySelector("#rpg-motivo"); if (tm) tm.value = st.ed.motivo;   // pintar() relê o motivo da tela
    avisar("FGTS agora é " + moeda(v) + ". Confira e salve.", "ok"); pintar();
  }

  async function clique(ev) {
    var b = ev.target.closest("button"); if (!b || st.ocupado) return;
    if (b.dataset.rpgTirar != null && st.ed) { st.ed.linhas.splice(Number(b.dataset.rpgTirar), 1); st.sim = null; return pintar(); }
    var a = b.dataset.rpg; if (!a) return;
    var est = st.est, pl = est && est.plano, r;
    if (a === "ler") {
      st.lendo = 18; avisar("Pedindo a leitura das parcelas ao Mais Controle…", "at"); pintar();
      var pid = st.pid;
      for (var v = 0; v < 13; v++) {   // a trava da venda vale 2 min: tenta sozinho em vez de mostrar o erro
        r = await vendaAcao("antecipacaoLer", { action: "antecipacaoLer", pageId: pid });
        if (!r || r.erro !== "NOTION_OCUPADO" || st.pid !== pid || !caixa()) break;
        avisar("Outra operação desta venda está em andamento. Tentando de novo sozinho…", "at");
        await new Promise(function (ok) { setTimeout(ok, 10000); });
      }
      if (st.pid !== pid) return;
      if (r && (r.ok || r.erro === "RETRATO_PROCESSANDO")) { avisar("Lendo o Mais Controle. A tela confere sozinha a cada 10 s.", "at"); return acompanhar(18); }
      st.lendo = 0; avisar(erroTxt(r)); return pintar();
    }
    if (a === "editar") { abrirEditor(pl && pl.situacao === "RASCUNHO" ? pl : null); return pintar(); }
    if (a === "fecharEd") { st.ed = null; st.sim = null; st.adi = null; st.fgts = null; st.aviso = ""; return pintar(); }
    if (a === "desfazer") { abrirEditor(null); return pintar(); }
    if (a === "maisLinha" && st.ed) { st.ed.linhas.push({ t: "pre", v: "", n: "1", d: "", i: "1", u: "", sel: false }); return pintar(); }
    if (a === "fgtsAbrir" && st.ed) { st.fgts = st.fgts ? null : { valor: "" }; return pintar(); }
    if (a === "fgtsFechar") { st.fgts = null; return pintar(); }
    if (a === "fgts" && st.ed) return incluirFgts();
    if (a === "adiAbrir" && st.ed) { st.adi = st.adi ? null : { data: "", valor: "" }; return pintar(); }
    if (a === "adiFechar") { st.adi = null; return pintar(); }
    if (a === "adiantar" && st.ed) return adiantar();
    if (a === "abater" && st.ed) return abater();
    if ((a === "simular" || a === "salvar") && st.ed) {
      var mot = (caixa().querySelector("#rpg-motivo") || {}).value || ""; st.ed.motivo = mot;
      var ls = linhasPedido();
      if (ls.some(function (l) { return !(l.v > 0) || !/^\d{4}-\d{2}-\d{2}$/.test(l.d); })) return avisar("toda linha precisa de valor e 1º vencimento");
      if (a === "salvar" && mot.trim().length < 5) return avisar(ERROS.FALTA_MOTIVO);
      st.ocupado = a; st.aviso = ""; pintar();
      r = await api(a, { pageId: st.pid, linhas: ls, motivo: mot });
      st.ocupado = "";
      if (a === "simular" || (r && r.ok && r.plano && r.plano.erros)) {
        if (r && r.ok) { st.sim = r.plano; avisar(""); } else avisar(erroTxt(r));
        return pintar();
      }
      if (r && r.ok && r.plano) { st.ed = null; st.sim = null; st.conf = r.plano.id; avisar("Novo fluxo salvo.", "ok"); await carregar(); return; }
      avisar(erroTxt(r)); return pintar();
    }
    if (!pl) return;
    if (a === "naoGerar") { st.conf = null; return pintar(); }
    if (a === "gerarAditivo") {
      if (st.conf !== pl.id) { st.conf = pl.id; return pintar(); }
      if (!raiz.AditivosUI || !AditivosUI.doPlano) return avisar("a área de aditivos não está nesta tela");
      st.conf = null; st.ocupado = "gerarAditivo"; avisar("A IA está redigindo o aditivo. Pode levar até 2 minutos.", "at"); pintar();
      r = await AditivosUI.doPlano(pl.id);
      st.ocupado = "";
      if (r && r.ok) { avisar("Aditivo redigido: revise na lista de aditivos abaixo, gere o PDF e envie.", "ok"); return carregar(); }
      avisar(r && r.texto ? r.texto : erroTxt(r)); return pintar();
    }
    if (a === "cancelarPlano") {
      if (!window.confirm("Descartar este novo fluxo? Nada muda no Mais Controle.")) return;
      st.ocupado = a; pintar(); r = await api("cancelar", { id: pl.id }); st.ocupado = "";
      if (r && r.ok) { avisar("Novo fluxo descartado.", "ok"); return carregar(); }
      avisar(erroTxt(r)); return pintar();
    }
    if (a === "roboDeNovo") {
      st.ocupado = a; pintar(); r = await api("roboDeNovo", { id: pl.id }); st.ocupado = "";
      if (r && r.ok) { avisar("Pedido ao robô do Mais Controle. Depois toque em Ler do Mais Controle para conferir.", "ok"); return carregar(); }
      avisar(erroTxt(r)); return pintar();
    }
  }
  raiz.ReprogramarUI = { montar: montar, recarregar: function () { if (caixa()) carregar(); },
    soltar: function () { st.pid = ""; st.el = null; st.est = null; st.ed = null; st.conf = null; st.sim = null; st.adi = null; st.fgts = null; } };
})(window);
