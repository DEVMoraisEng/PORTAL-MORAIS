"use strict";
/* ===== DISTRATO DO CONDOMÍNIO (Reserva dos Ipês) na área Distratos (22/12/26, desenho aprovado pelo dono) =========
 * Usa o que distratos.js já tem (h, $, api, toast, msgErro, quemAssinaHtml, verPdf, comentar, situacao, abrir...).
 * PORTAL-API: /api/distratos/criarCond | salvar (com o bloco cond) | redigirMotivo (Claude, só o texto do motivo) |
 * concluirCond e /api/venda/distratoDocumento (documento do condomínio). Chave dtCondominio.
 * Regras: retenção LIVRE (valor ou %), corretagem à parte, devolução só quando houver, saldo a pagar pelo comprador
 * (os fiadores só assinam então), trava do contrato do banco (a mesma do cartão em Vendas e de Simulações).
 * Nenhum dado de cliente fica neste arquivo (repositório público).
 * ========================================================================================================== */
const MOTIVOS_COND = { DESISTENCIA: "Desistência do comprador", INADIMPLENCIA: "Inadimplência do comprador", ARREPENDIMENTO: "Arrependimento em 7 dias",
  CREDITO_NEGADO: "Crédito negado sem culpa do comprador", OUTRO: "Outros" };
/* 22/12 (dono): devolução na hora por padrão, com o valor FINAL já atualizado; prazo editável. Sem "culpa da vendedora". */
const PRAZO_COND = "à vista, na assinatura deste distrato";
/* arrependimento (Cláusula 14) e crédito negado (item 13.4): a tela já vem com devolução total, sem retenção (editável) */
const INTEGRAL_COND = ["ARREPENDIMENTO", "CREDITO_NEGADO"];
Object.assign(ERROS, {
  DISTRATO_BLOQUEADO_BANCO: "Distrato bloqueado: o contrato já foi assinado no banco.",
  VENDA_COND_NAO_ACHADA: "Não achei esta venda em VENDAS CONDOMÍNIO.",
  SEM_PROPOSTA: "Esta venda não tem proposta ligada (ID PROPOSTA).",
  SO_NO_OUTROS: "A IA só redige o motivo “Outros”.",
  CHAVE_IA_FALTANDO: "A IA não está configurada no servidor.",
  IA_FALHOU: "A IA não respondeu; tente de novo ou escreva o parágrafo.",
  ASSINE_O_DISTRATO: "O cliente assinou o contrato: o distrato precisa ser assinado antes de concluir.",
  CONFIRMACAO_FALTA: "Confirme antes de continuar.",
  SO_CASA_DE_RUA: "Esta ação é só da casa de rua.",
  DISTRATO_FALHOU: "O distrato não terminou",
});
const condTitulo = (d) => "Reserva dos Ipês · Casa " + String((d.cond || {}).unidade || d.casa || "?");
/* o mesmo conferido pelo Worker antes do PDF (venda/distrato_cond.js faltasCond) */
function faltasCondTela(d) {
  const c = d.cond || {}, f = [], n = (x) => (x == null || x === "" ? null : Number(x));
  if (!MOTIVOS_COND[d.motivoTipo]) f.push("Motivo do distrato");
  if (d.motivoTipo === "OUTRO" && String(c.motivoParagrafo || "").trim().length < 20) f.push("Parágrafo do motivo (escreva ou peça à IA e revise)");
  if (n(d.valorRecebido) === null) f.push("Valor pago pelo comprador");
  if (n(d.valorRetido) === null) f.push("Valor retido (pode ser zero)");
  if (c.retemCorretagem === true && n(c.valorCorretagem) === null) f.push("Valor da corretagem retida");
  if (!["RETER", "DEVOLVER"].includes(d.tratamento)) f.push("Se vai ter devolução");
  if (d.tratamento === "DEVOLVER") {
    if (!(n(d.valorDevolver) > 0)) f.push("Valor a devolver");
    if (String(d.devolucaoForma || "").trim().length < 5) f.push("Conta ou Pix do comprador para a devolução");
  }
  const saldo = (n(c.saldoValor) || 0) > 0;
  if (saldo && !/^\d{4}-\d{2}-\d{2}$/.test(String(c.saldoVencimento || ""))) f.push("Vencimento do saldo a pagar pelo comprador");
  if (saldo && String(c.saldoForma || "").trim().length < 3) f.push("Forma de pagamento do saldo (boleto, Pix…)");
  if (saldo && d.tratamento === "DEVOLVER") f.push("Escolha devolução OU saldo a pagar");
  const sobra = (n(d.valorRecebido) || 0) - (n(d.valorRetido) || 0) - (c.retemCorretagem === true ? n(c.valorCorretagem) || 0 : 0);
  if (d.tratamento === "RETER" && !saldo && n(d.valorRecebido) !== null && n(d.valorRetido) !== null && sobra > 0.005) f.push("O retido é menor que o valor pago e não há devolução: devolva a diferença ou retenha o valor todo");
  return f;
}

/* ---------------- novo (vem do cartão em Vendas ou de Simulações) ---------------- */
function novoCond(q) {
  ST.d = null; janela(true); carregarLista();
  if (!ST.grava || !ST.cond) { APP.innerHTML = '<div class="aviso at">' + h(ST.cond ? ERROS.SEM_PERMISSAO : ERROS.PASSO_DESLIGADO) + "</div>"; return; }
  const alvo = q.get("cond") ? { linha: q.get("cond") } : { propostaId: q.get("proposta") };
  APP.innerHTML = `<section class="painel" style="display:flex;flex-direction:column;gap:12px">
    <div class="volta"><button type="button" class="btn" id="voltar">← Distratos</button><h2>Novo distrato · Reserva dos Ipês</h2></div>
    <p class="dica">Abre o registro do distrato desta casa com uma cópia de como a venda está agora. <b>Não mexe na venda</b>: ela só sai de VENDAS CONDOMÍNIO e a unidade só volta a disponível quando o distrato for concluído aqui.</p>
    <label class="f">Por que o distrato?
      <select id="n-motivo">${Object.entries(MOTIVOS_COND).map(([k, v]) => `<option value="${k}">${h(v)}</option>`).join("")}</select></label>
    <div class="botoes"><button type="button" class="btn pri" id="n-ok">Abrir o distrato</button></div>
  </section>`;
  $("#voltar").onclick = () => listar();
  montarJanela();
  $("#n-ok").onclick = async () => {
    const bt = $("#n-ok"); bt.disabled = true; bt.textContent = "Abrindo…";
    const r = await api("criarCond", Object.assign({ motivoTipo: $("#n-motivo").value }, alvo));
    if (!r.ok) { bt.disabled = false; bt.textContent = "Abrir o distrato"; toast(r.mensagem || msgErro(r), true); return; }
    toast(r.repetido ? "Esta casa já tinha um distrato aberto." : "Distrato aberto.");
    history.replaceState(null, "", "distratos.html?id=" + r.distrato.id);
    abrir(r.distrato.id, true);
  };
}

/* ---------------- um distrato do condomínio ---------------- */
/* o que mudou na tela e ainda não foi salvo (troca de motivo, devolução etc. repinta a tela antes do Salvar) */
function pendCond(mud) {
  if (!ST.pend || ST.pend.id !== ST.d.id) ST.pend = { id: ST.d.id, mud: {} };
  if (mud) { const c = Object.assign({}, ST.pend.mud.cond || {}, mud.cond || {}); Object.assign(ST.pend.mud, mud); if (Object.keys(c).length) ST.pend.mud.cond = c; }
  return ST.pend.mud;
}
/* devolução total, sem retenção (arrependimento e crédito negado); só na tela, salva no Salvar */
function integralCond() {
  const d = ST.d, c = (d.cond = Object.assign({}, d.cond || {})), m = { tratamento: "DEVOLVER", valorRetido: 0, cond: { retemCorretagem: false } };
  d.tratamento = "DEVOLVER"; d.valorRetido = 0; c.retemCorretagem = false;
  if (d.valorRecebido != null) { d.valorDevolver = Number(d.valorRecebido); m.valorDevolver = d.valorDevolver; }
  ["retencaoPct", "saldoValor", "saldoVencimento", "saldoForma"].forEach((k) => { if (c[k] != null) { delete c[k]; m.cond[k] = null; } });
  pendCond(m);
}
function pintarDistratoCond() {
  const d = ST.d, edita = ST.grava && ["RASCUNHO", "DOCUMENTO"].includes(d.situacao);
  if (edita && INTEGRAL_COND.includes(d.motivoTipo) && !d.tratamento) integralCond();
  const c = d.cond || {};
  const f = faltasCondTela(d), dis = edita ? "" : " disabled", eventos = (d.eventos || []).slice().reverse();
  const pctMode = c.retencaoPct != null;
  const vt = (v) => h(valorTela(v));
  const sel = (id, ops, v) => `<select id="${id}"${dis}>${ops.map(([o, n]) => `<option value="${o}"${String(o) === String(v) ? " selected" : ""}>${h(n)}</option>`).join("")}</select>`;
  const encerrado = ["CONCLUIDO", "CANCELADO"].includes(d.situacao);
  const podeSemDoc = !c.contratoAssinado && ["RASCUNHO", "DOCUMENTO"].includes(d.situacao);
  APP.innerHTML = `
  <section class="painel" style="display:flex;flex-direction:column;gap:10px">
    <div class="volta"><button type="button" class="btn" id="voltar">← Distratos</button><h2>${h(condTitulo(d))}</h2><span class="selo ${h(d.situacao)}">${h(SITU[d.situacao] || d.situacao)}</span></div>
    <div class="resumo">${h(d.clientes || "sem cliente")} · aberto por ${h(d.criadoPor || "-")} em ${h(dataHora(d.criadoEm))}${c.contratoAssinado ? " · contrato assinado pelo cliente" : " · cliente não assinou o contrato"}</div>
  </section>
  ${d.semDocumento ? `<section class="painel grupo"><h3>Documento para o cliente</h3><p class="dica">Arquivado sem documento: o cliente não chegou a assinar o contrato.</p></section>` : `
  <section class="painel grupo">
    <h3>Documento para o cliente</h3>
    ${!encerrado && ["RASCUNHO", "DOCUMENTO"].includes(d.situacao) && f.length ? `<div class="aviso at">Antes de gerar, falta:<ul class="faltam">${f.map((x) => `<li>${h(x)}</li>`).join("")}</ul></div>` : ""}
    <div class="botoes">
      ${edita ? `<button type="button" class="btn pri" id="gerar"${f.length ? " disabled" : ""}>${d.temDocumento ? "Gerar de novo" : "Gerar o documento"}</button>` : ""}
      ${d.temDocumento ? '<button type="button" class="btn" data-pdf="documento">Ver o documento</button>' : ""}
      ${d.assinado ? '<button type="button" class="btn" data-pdf="assinado">Ver o assinado</button>' : ""}
    </div>
    <p class="dica">Distrato do instrumento de promessa de compra e venda do condomínio, com as partes como no contrato. Confira o PDF antes de enviar. O texto é minuta: vale a revisão do advogado.</p>
  </section>`}
  ${quemAssinaHtml(d, edita)}
  ${ST.clicksign && ST.grava && d.situacao === "DOCUMENTO" ? `<section class="painel grupo"><h3>Assinatura na Clicksign</h3>
    ${!d.vendaLimpaEm ? '<p class="dica">Ao enviar, o portal tira a venda sozinho, mesmo que você feche a tela, sem esperar as assinaturas: os boletos em aberto são cancelados, as parcelas em aberto são apagadas no Mais Controle (as recebidas ficam) e a unidade volta a <b>DISPONÍVEL</b>. Se o cliente não assinar, o contrato continua valendo e as parcelas precisam ser lançadas de novo; a cópia fica no histórico.</p>' : ""}
    <div class="botoes"><button type="button" class="btn pri" id="cs-enviar">${d.vendaLimpaEm ? "Enviar para assinatura" : "Enviar e tirar a venda"}</button></div></section>` : ""}
  ${ST.grava && d.situacao === "ENVIADO" && !d.vendaLimpaEm ? `<section class="painel grupo"><h3>Tirar a venda</h3>
    <p class="dica">A unidade volta a <b>DISPONÍVEL</b> e as parcelas em aberto são apagadas no Mais Controle (as recebidas ficam). O distrato continua em assinatura.</p>
    ${avisoSozinho(d)}
    <div class="botoes"><button type="button" class="btn perigo" id="cc-tirar">Tirar a venda e apagar as parcelas</button></div><p class="dica" id="cc-tirar-nota" role="status"></p></section>` : ""}
  ${d.vendaLimpaEm && !["CONCLUIDO", "CANCELADO"].includes(d.situacao) ? `<section class="painel resumo">Venda tirada em ${h(dataHora(d.vendaLimpaEm))}: a unidade voltou para venda. A cópia da venda e das parcelas está no histórico.</section>` : ""}
  ${ST.grava && (d.situacao === "ASSINADO" || podeSemDoc) ? `<section class="painel grupo"><h3>${d.situacao === "ASSINADO" ? "Concluir o distrato" : "Cliente não assinou o contrato?"}</h3>
    <p class="dica">${d.vendaLimpaEm ? "A venda já saiu no envio. Concluir só fecha o distrato.</p>" : `${d.situacao === "ASSINADO" ? "O distrato foi assinado. Concluir" : "Sem contrato assinado não precisa de documento. Arquivar"} copia a venda (com os arquivos) para <b>DISTRATOS CONDOMÍNIO</b>, deixa no Mais Controle só as parcelas recebidas, tira a linha de VENDAS CONDOMÍNIO, volta a unidade a <b>DISPONÍVEL</b> e marca a proposta como DISTRATO. Não tem como desfazer pelo site.</p>`}
    <label class="ac"><input type="checkbox" id="cc-ciente"> Entendi que não tem como desfazer pelo site</label>
    <div class="botoes"><button type="button" class="btn perigo" id="cc-ok" disabled>${d.situacao === "ASSINADO" ? "Concluir o distrato" : "Arquivar sem documento"}</button></div></section>` : ""}
  <section class="painel grupo">
    <h3>Motivo</h3>
    <div class="grade" id="campos">
      <label class="f">Por que o distrato?${sel("cc-motivoTipo", Object.entries(MOTIVOS_COND), d.motivoTipo)}</label>
      ${d.motivoTipo === "OUTRO" ? `<label class="f" style="grid-column:1/-1">O que aconteceu (vai só este texto para a IA, sem dados do cliente)<textarea id="cc-motivo" rows="2"${dis}>${h(d.motivo || "")}</textarea></label>
      ${edita ? '<div class="botoes" style="grid-column:1/-1"><button type="button" class="btn" id="cc-ia">Redigir o parágrafo com a IA</button></div>' : ""}
      <label class="f" style="grid-column:1/-1">Parágrafo do motivo no documento (revise antes de gerar)<textarea id="cc-paragrafo" rows="4"${dis}>${h(c.motivoParagrafo || "")}</textarea></label>` : ""}
    </div>
  </section>
  <section class="painel grupo">
    <h3>Valores</h3>
    <div class="aviso">${INTEGRAL_COND.includes(d.motivoTipo) ? (d.motivoTipo === "ARREPENDIMENTO" ? "Arrependimento em 7 dias (Cláusula 14): devolução imediata e integral, com o valor atualizado, inclusive a corretagem." : "Crédito negado sem culpa do comprador (item 13.4): devolução total, inclusive a corretagem, sem retenção.") + " Os campos já vêm assim e continuam editáveis."
      : "O contrato prevê (item 9.2): reter até <b>50%</b> do valor pago (a vendedora tem patrimônio de afetação), mais a corretagem. O campo é livre. Se reter menos que isso, o documento diz que a vendedora retém somente esse valor e abre mão do excedente por mera liberalidade."}</div>
    <div class="grade">
      <div style="display:flex;flex-direction:column;gap:6px;min-width:0"><label class="f">Valor pago pelo comprador<input type="text" inputmode="decimal" id="cc-valorRecebido" value="${vt(d.valorRecebido)}" placeholder="0,00"${dis}></label>
      ${edita ? `<button type="button" class="btn" id="cc-puxar">Puxar do Mais Controle</button><span class="dica" id="cc-pago-nota" role="status">${h(notaPago())}</span>` : ""}</div>
      <label class="f">Reter em${sel("cc-retModo", [["valor", "Valor (R$)"], ["pct", "Percentual do pago"]], pctMode ? "pct" : "valor")}</label>
      <label class="f" id="cc-retPctL"${pctMode ? "" : ' style="display:none"'}>Percentual retido (%)<input type="text" inputmode="decimal" id="cc-retencaoPct" value="${h(c.retencaoPct == null ? "" : String(c.retencaoPct).replace(".", ","))}"${dis}></label>
      <label class="f">Valor retido<input type="text" inputmode="decimal" id="cc-valorRetido" value="${vt(d.valorRetido)}" placeholder="0,00"${dis}${pctMode ? " readonly" : ""}></label>
      <label class="f">Retém a corretagem?${sel("cc-retemCorretagem", [["nao", "Não"], ["sim", "Sim"]], c.retemCorretagem ? "sim" : "nao")}</label>
      ${c.retemCorretagem ? `<label class="f">Valor da corretagem<input type="text" inputmode="decimal" id="cc-valorCorretagem" value="${vt(c.valorCorretagem)}" placeholder="0,00"${dis}></label>` : ""}
      <label class="f">Vai ter devolução?${sel("cc-tratamento", [["", "— escolher —"], ["RETER", "Não"], ["DEVOLVER", "Sim"]], d.tratamento || "")}</label>
      ${d.tratamento === "DEVOLVER" ? `<label class="f">Valor a devolver (final, já atualizado)<input type="text" inputmode="decimal" id="cc-valorDevolver" value="${vt(d.valorDevolver)}" placeholder="0,00"${dis}></label>
      <label class="f" style="grid-column:1/-1">Conta ou Pix do comprador<input type="text" id="cc-devolucaoForma" value="${h(d.devolucaoForma || "")}" autocomplete="off"${dis}></label>
      <label class="f" style="grid-column:1/-1">Prazo da devolução (como sai no documento)<textarea id="cc-devolucaoPrazoTexto" rows="3"${dis}>${h(c.devolucaoPrazoTexto || PRAZO_COND)}</textarea></label>` : ""}
      ${d.tratamento === "RETER" ? `<label class="f">Saldo a pagar pelo comprador<input type="text" inputmode="decimal" id="cc-saldoValor" value="${vt(c.saldoValor)}" placeholder="0,00"${dis}></label>
      <label class="f">Vencimento do saldo<input type="date" id="cc-saldoVencimento" value="${h(c.saldoVencimento || "")}"${dis}></label>
      <label class="f" style="grid-column:1/-1">Forma de pagamento do saldo (como sai no documento)<input type="text" id="cc-saldoForma" value="${h(c.saldoForma || "")}" placeholder="por boleto bancário" autocomplete="off"${dis}></label>` : ""}
    </div>
    <p class="dica" id="cc-conta"></p>
    ${d.tratamento === "RETER" ? '<p class="dica">Com saldo a pagar, o documento diz que a vendedora retém o valor pago e que fica devido o saldo, com a forma de pagamento, multa de 2% e juros de 1% ao mês por atraso. Os fiadores assinam e a fiança continua até a quitação. Sem saldo, eles ficam de fora.</p>' : ""}
    ${edita ? '<div class="botoes"><button type="button" class="btn pri" id="salvar">Salvar</button></div>' : ""}
  </section>
  <section class="painel grupo">
    <h3>Comentários</h3>
    ${ST.grava && d.situacao !== "CANCELADO" ? '<textarea id="com-txt" rows="2" placeholder="Escreva um comentário…" aria-label="Comentário"></textarea><div class="botoes"><button type="button" class="btn" id="com-ok">Comentar</button></div>' : ""}
    <div class="evs">${eventos.length ? eventos.map((e) => `<div class="ev ${h(e.tipo)}"><span class="q">${h(e.autor || "-")} · ${h(dataHora(e.quando))}${e.tipo === "HISTORICO" ? " · histórico" : ""}</span>${h(e.texto)}</div>`).join("") : '<span class="resumo">Nenhum comentário.</span>'}</div>
  </section>
  ${ST.grava && ["RASCUNHO", "DOCUMENTO"].includes(d.situacao) ? `<section class="painel grupo"><h3>Cancelar</h3>
    <label class="f">Motivo do cancelamento<textarea id="sit-txt" rows="2"></textarea></label>
    <div class="botoes"><button type="button" class="btn perigo" id="cancelar">Cancelar o distrato</button></div></section>` : ""}`;
  $("#voltar").onclick = () => listar();
  APP.querySelectorAll("[data-pdf]").forEach((b) => b.onclick = () => verPdf(b.dataset.pdf, b));
  const g = $("#gerar"); if (g) g.onclick = gerarCond;
  const s = $("#salvar"); if (s) s.onclick = salvarCond;
  if (edita) ["cc-motivoTipo", "cc-tratamento", "cc-retemCorretagem", "cc-retModo"].forEach((id) => { const el = $("#" + id); if (el) el.onchange = () => { coletarCond(true); if (id === "cc-motivoTipo" && INTEGRAL_COND.includes(ST.d.motivoTipo)) integralCond(); pintarDistratoCond(); }; });
  ["cc-valorRecebido", "cc-retencaoPct", "cc-valorRetido", "cc-valorCorretagem", "cc-valorDevolver", "cc-saldoValor"].forEach((id) => { const el = $("#" + id); if (el) el.addEventListener("input", contaCond); });
  const ia = $("#cc-ia"); if (ia) ia.onclick = redigirIA;
  const px = $("#cc-puxar"); if (px) px.onclick = () => puxarPago(true);
  if (edita && d.valorRecebido == null && ST.pagoAuto !== d.id) { ST.pagoAuto = d.id; puxarPago(false); }
  const co = $("#com-ok"); if (co) co.onclick = comentar;
  const qs = $("#qa-salvar"); if (qs) qs.onclick = salvarQuemAssina;
  ligarTroca();
  const ce = $("#cs-enviar"); if (ce) ce.onclick = enviarCs;
  const ca2 = $("#cs-atualizar"); if (ca2) ca2.onclick = () => lerAssinaturas(true);
  const rv = $("#cs-reenviar"); if (rv) rv.onclick = reenviarCs;
  const ck = $("#cc-ciente"); if (ck) ck.onchange = () => { $("#cc-ok").disabled = !ck.checked; };
  const cok = $("#cc-ok"); if (cok) cok.onclick = () => concluirCond();
  const ct = $("#cc-tirar"); if (ct) ct.onclick = () => tirarVenda();
  const ca = $("#cancelar"); if (ca) ca.onclick = () => situacao("CANCELADO");
  contaCond();
  $("#rodape").textContent = "Distrato " + d.id.slice(0, 8) + " · condomínio";
  montarJanela();
}
/* 22/12 (dono: "no condomínio tem que puxar automático o valor que a cliente pagou"): soma o recebido no Mais Controle
   (retrato das parcelas); se o retrato não é de hoje, pede ao robô uma leitura nova (até 3 min) */
const notaPago = () => (ST.pagoNota && ST.d && ST.pagoNota.id === ST.d.id ? ST.pagoNota.txt : "");
async function puxarPago(forcar) {
  const id = ST.d.id;
  if (ST.pagoLendo === id) return;
  ST.pagoLendo = id;
  const aqui = () => ST.d && ST.d.id === id && $("#cc-valorRecebido");
  const nota = (txt) => { ST.pagoNota = { id, txt }; const el = aqui() && $("#cc-pago-nota"); if (el) el.textContent = txt; };
  try {
    nota("Lendo o Mais Controle…");
    let r = await api("lerPago", { id });
    if (!r.ok) return nota("Não li o Mais Controle: " + msgErro(r) + " Preencha à mão.");
    if (!r.temVendaMC) return nota("Esta venda não está lançada no Mais Controle: preencha o valor à mão.");
    if (forcar || !r.lidoHoje) {
      const antes = r.lido;
      const p = await post("/api/venda/antecipacaoLer", { action: "antecipacaoLer", pageId: r.linhaId });
      if (!p.ok && p.erro !== "RETRATO_PROCESSANDO") return nota("Não consegui pedir a leitura ao Mais Controle. Preencha à mão ou tente de novo.");
      nota("Pedi ao robô do Mais Controle (até 3 minutos)…");
      let pronto = false;
      for (let i = 0; i < 18 && aqui(); i++) {
        await new Promise((ok) => setTimeout(ok, 10000));
        r = await api("lerPago", { id });
        if (r.ok && !r.processando && (r.lido !== antes || r.erroRobo)) { pronto = true; break; }
      }
      if (!pronto || r.erroRobo) return nota("O Mais Controle não respondeu" + (r.erroRobo ? ": " + r.erroRobo : "") + ". Preencha à mão ou toque em Puxar de novo.");
    }
    if (r.pago == null || !aqui()) return nota("Ainda não li as parcelas desta venda. Toque em Puxar de novo.");
    if (!forcar && $("#cc-valorRecebido").value.trim()) return nota("No Mais Controle: " + moeda(r.pago) + " recebidos.");
    coletarCond(true);
    const dados = { valorRecebido: r.pago };
    if (INTEGRAL_COND.includes(ST.d.motivoTipo) && ST.d.tratamento === "DEVOLVER" && (ST.d.valorDevolver == null || forcar)) dados.valorDevolver = r.pago;
    const sv = await api("salvar", { id, dados });
    if (!sv.ok) return nota("No Mais Controle: " + moeda(r.pago) + ", mas não salvei: " + msgErro(sv));
    Object.assign(ST.d, dados);
    if (ST.pend && ST.pend.id === id) Object.keys(dados).forEach((k) => delete ST.pend.mud[k]);
    ST.pagoNota = { id, txt: (r.pago > 0 ? "Recebido no Mais Controle: " + moeda(r.pago) : "Nada recebido no Mais Controle.") + (r.permuta > 0 ? " (inclui " + moeda(r.permuta) + " de permuta)" : "") + ". Confira." };
    if (aqui()) pintarDistratoCond();
  } finally { if (ST.pagoLendo === id) ST.pagoLendo = null; }
}
/* a conta mostrada embaixo dos valores (e o retido quando é percentual) */
function contaCond() {
  const v = (id) => { const el = $("#" + id); return el ? numDt(el.value) : null; };
  const pago = v("cc-valorRecebido"), pct = $("#cc-retModo") && $("#cc-retModo").value === "pct" ? v("cc-retencaoPct") : null;
  if (pct != null && pago != null && $("#cc-valorRetido")) $("#cc-valorRetido").value = valorTela(Math.round(pago * pct) / 100);
  const ret = v("cc-valorRetido") || 0, cor = v("cc-valorCorretagem") || 0, el = $("#cc-conta");
  if (!el || pago == null) { if (el) el.textContent = ""; return; }
  const sobra = Math.round((pago - ret - cor) * 100) / 100;
  el.textContent = sobra > 0 ? "Pela conta, sobram " + moeda(sobra) + " para devolver (pago − retido − corretagem)."
    : sobra < 0 ? "Pela conta, faltam " + moeda(-sobra) + " (retido + corretagem passam do que foi pago): seria o saldo a pagar pelo comprador."
    : "Pela conta, nada a devolver e nada a pagar.";
}
/* lê a tela; local=true só guarda no ST.d */
function coletarCond(local) {
  const d = ST.d, c = d.cond || {}, mud = {}, cm = {};
  const val = (id) => { const el = $("#" + id); return el && !el.disabled ? el.value.trim() : undefined; };
  const num = (x) => (x === "" ? null : x);
  const put = (k, v, ant, ehValor) => { if (v === undefined) return; const igual = ehValor ? (v == null ? ant == null : ant != null && numDt(v) === Number(ant)) : String(v ?? "") === String(ant ?? ""); if (!igual) mud[k] = v; };
  const putC = (k, v, ant, ehValor) => { if (v === undefined) return; const igual = ehValor ? (v == null ? ant == null : ant != null && numDt(v) === Number(ant)) : String(v ?? "") === String(ant ?? ""); if (!igual) cm[k] = v; };
  put("motivoTipo", val("cc-motivoTipo"), d.motivoTipo);
  put("motivo", val("cc-motivo"), d.motivo || "");
  putC("motivoParagrafo", val("cc-paragrafo"), c.motivoParagrafo || "");
  put("valorRecebido", val("cc-valorRecebido") === undefined ? undefined : num(val("cc-valorRecebido")), d.valorRecebido, true);
  put("valorRetido", val("cc-valorRetido") === undefined ? undefined : num(val("cc-valorRetido")), d.valorRetido, true);
  const modo = val("cc-retModo");
  if (modo === "valor" && c.retencaoPct != null) cm.retencaoPct = null;
  else if (modo === "pct") putC("retencaoPct", val("cc-retencaoPct") === undefined ? undefined : num(val("cc-retencaoPct")), c.retencaoPct, true);
  const rc = val("cc-retemCorretagem"); if (rc !== undefined && (rc === "sim") !== !!c.retemCorretagem) cm.retemCorretagem = rc === "sim";
  putC("valorCorretagem", val("cc-valorCorretagem") === undefined ? undefined : num(val("cc-valorCorretagem")), c.valorCorretagem, true);
  put("tratamento", val("cc-tratamento"), d.tratamento || "");
  put("valorDevolver", val("cc-valorDevolver") === undefined ? undefined : num(val("cc-valorDevolver")), d.valorDevolver, true);
  put("devolucaoForma", val("cc-devolucaoForma"), d.devolucaoForma || "");
  putC("devolucaoPrazoTexto", val("cc-devolucaoPrazoTexto"), c.devolucaoPrazoTexto || (d.tratamento === "DEVOLVER" ? "" : PRAZO_COND));
  putC("saldoValor", val("cc-saldoValor") === undefined ? undefined : num(val("cc-saldoValor")), c.saldoValor, true);
  putC("saldoVencimento", val("cc-saldoVencimento") === undefined ? undefined : (val("cc-saldoVencimento") || null), c.saldoVencimento || null);
  putC("saldoForma", val("cc-saldoForma"), c.saldoForma || "");
  // trocar para devolução apaga o saldo (e vice-versa não precisa: os campos de devolução só valem com DEVOLVER)
  if (mud.tratamento === "DEVOLVER" && c.saldoValor != null) { cm.saldoValor = null; cm.saldoVencimento = null; cm.saldoForma = null; }
  if (Object.keys(cm).length) mud.cond = cm;
  if (local) pendCond(mud);
  else { const p = pendCond(), pc = Object.assign({}, p.cond || {}, mud.cond || {}); Object.assign(mud, Object.assign({}, p, mud)); if (Object.keys(pc).length) mud.cond = pc; else delete mud.cond; }
  if (local) {
    Object.entries(mud).forEach(([k, v]) => { if (k !== "cond") d[k] = ["valorRecebido", "valorRetido", "valorDevolver"].includes(k) && v != null ? numDt(v) : v; });
    d.cond = Object.assign({}, c);
    Object.entries(cm).forEach(([k, v]) => { if (v === null) delete d.cond[k]; else d.cond[k] = ["retencaoPct", "valorCorretagem", "saldoValor"].includes(k) ? numDt(v) : v; });
    if (modo === "pct" && d.cond.retencaoPct == null) d.cond.retencaoPct = 0;
  }
  return mud;
}
async function salvarCond() {
  const mud = coletarCond(false);
  if (!Object.keys(mud).length) { toast("Nada mudou."); return true; }
  const bt = $("#salvar"); if (bt) { bt.disabled = true; bt.textContent = "Salvando…"; }
  const r = await api("salvar", { id: ST.d.id, dados: mud });
  if (!r.ok) { if (bt) { bt.disabled = false; bt.textContent = "Salvar"; } toast(msgErro(r), true); return false; }
  ST.pend = null; ST.d = Object.assign(ST.d, r.distrato); pintarDistratoCond(); toast("Salvo."); return true;
}
async function gerarCond() {
  if (Object.keys(coletarCond(false)).length && !(await salvarCond())) return;
  if (faltasCondTela(ST.d).length) return;
  const bt = $("#gerar"); bt.disabled = true; bt.textContent = "Gerando o PDF…";
  const r = await post("/api/venda/distratoDocumento", { pageId: ST.d.vendaPagina, id: ST.d.id });
  if (!r.ok) { bt.disabled = false; bt.textContent = ST.d.temDocumento ? "Gerar de novo" : "Gerar o documento"; toast(r.mensagem || msgErro(r), true); return; }
  toast("Documento gerado. Confira o PDF antes de enviar.");
  await abrir(ST.d.id, true);
  const v = APP.querySelector('[data-pdf="documento"]'); if (v) verPdf("documento", v);
}
async function redigirIA() {
  const t = ($("#cc-motivo") || {}).value || "";
  if (t.trim().length < 5) { toast("Escreva primeiro o que aconteceu.", true); return; }
  const bt = $("#cc-ia"); bt.disabled = true; bt.textContent = "Redigindo…";
  const r = await api("redigirMotivo", { id: ST.d.id, texto: t.trim() });
  bt.disabled = false; bt.textContent = "Redigir o parágrafo com a IA";
  if (!r.ok) { toast(msgErro(r), true); return; }
  const p = $("#cc-paragrafo"); p.value = r.paragrafo; p.classList.add("alterado"); p.focus();
  toast("Revise o parágrafo e salve.");
}
/* 22/12 (dono): com venda no Mais Controle, o robô tira de lá as parcelas em aberto (fica só o recebido) ANTES de o
   portal limpar a venda; a tela chama de novo com a marca até ele terminar (pode levar alguns minutos) */
/* 22/12: o ERP não mexe em venda com boleto não cancelado. Em vez do erro cru, o aviso e a lista que o robô leu. */
const AVISO_BOLETOS = "Há boletos em aberto no Mais Controle";
function avisoSozinho(d) {
  const a = d.cond && d.cond.auto;
  if (!a) return "";
  const t = a.parou ? textoBoletos(a.parou, "Nada foi tirado do portal.") || "O portal parou de tentar sozinho: " + a.parou
    : "O portal está tirando a venda sozinho (leva até uns 20 minutos). Pode fechar a tela.";
  return `<p class="dica" style="white-space:pre-line">${h(t)}</p>`;
}
function textoBoletos(texto, rodape) {
  const t = String(texto || "");
  if (!/boletos (em aberto|n[aã]o cancelados)/i.test(t)) return "";
  const lista = t.includes(AVISO_BOLETOS) ? t.slice(t.indexOf(AVISO_BOLETOS)).split(" | ").slice(1) : [];
  return AVISO_BOLETOS + (lista.length ? ":\n" + lista.map((l) => "• " + l).join("\n") : ".") +
    (/cancelamento pedido ao banco/i.test(t) ? "\nO robô já pediu o cancelamento ao banco e o portal tenta de novo sozinho. "
      : "\nCancele os boletos no Mais Controle e toque de novo. ") + rodape;
}
async function concluirCond(marca, desde) {
  const bt = $("#cc-ok"); if (!bt) return;
  bt.disabled = true; bt.textContent = marca ? "Mais Controle: tirando as parcelas em aberto…" : "Fazendo o distrato…";
  const r = await api("concluirCond", Object.assign({ id: ST.d.id, confirmar: "DISTRATAR" }, marca ? { marca } : {}));
  if (r.ok && r.aguardandoMc) {
    const t0 = desde || Date.now();
    if (Date.now() - t0 > 25 * 60 * 1000) { bt.disabled = false; bt.textContent = "Concluir o distrato"; toast("O robô do Mais Controle ainda não respondeu. Tente concluir de novo daqui a pouco.", true); return; }
    const av = $("#cc-mc") || Object.assign(document.createElement("p"), { id: "cc-mc", className: "dica" });
    av.textContent = "O robô do Mais Controle está deixando na venda só as parcelas recebidas (sem nada recebido, a venda sai do Mais Controle). Depois disso o portal conclui sozinho. Pode levar alguns minutos; deixe esta tela aberta.";
    if (!av.parentNode) bt.closest(".botoes").after(av);
    setTimeout(() => concluirCond(r.marca, t0), 10000);
    return;
  }
  const boletos = !r.ok && r.erro === "MC_PAROU" ? textoBoletos(r.texto, "Nada foi limpo no portal.") : "";
  if (boletos) {
    bt.disabled = false; bt.textContent = "Concluir o distrato";
    const av = $("#cc-mc") || Object.assign(document.createElement("p"), { id: "cc-mc", className: "dica" });
    av.style.whiteSpace = "pre-line"; av.textContent = boletos;
    if (!av.parentNode) bt.closest(".botoes").after(av);
    toast(AVISO_BOLETOS + ".", true); return;
  }
  if (!r.ok && r.erro === "MC_PAROU") { bt.disabled = false; bt.textContent = "Concluir o distrato"; toast("O Mais Controle não fez o distrato: " + String(r.texto || "").slice(0, 300) + " Nada foi limpo no portal.", true); return; }
  if (!r.ok) { bt.disabled = false; bt.textContent = ST.d.situacao === "ASSINADO" ? "Concluir o distrato" : "Arquivar sem documento"; toast(r.mensagem || (msgErro(r) + (r.detalhe ? ": " + r.detalhe : "")), true); return; }
  toast(r.semDocumento ? "Arquivado sem documento. Unidade disponível." : "Distrato concluído. Unidade disponível.");
  abrir(ST.d.id, true);
}

/* 22/12 (dono, "Já no envio"): tira a venda e apaga as parcelas em aberto assim que o distrato vai para assinatura. O
   servidor guarda a cópia antes; aqui só se lê o Mais Controle (se preciso) e se espera o robô. */
async function tirarVenda(marca, desde, leu) {
  const id = ST.d.id, bt = $("#cc-tirar");
  if (!bt) return;
  const aqui = () => ST.d && ST.d.id === id && $("#cc-tirar");
  const nota = (txt) => { const el = aqui() && $("#cc-tirar-nota"); if (el) el.textContent = txt; };
  const parar = (txt) => { const b = aqui() && $("#cc-tirar"); if (b) b.disabled = false; nota(txt); toast(txt, true); };
  bt.disabled = true;
  if (!marca) nota("Guardando a cópia da venda…");
  const r = await api("concluirCond", Object.assign({ id, confirmar: "DISTRATAR", noEnvio: true }, marca ? { marca } : {}));
  if (!aqui()) return;
  if (!r.ok && r.erro === "LEIA_O_MC" && !leu) {
    nota("Lendo as parcelas de hoje no Mais Controle (até 3 minutos)…");
    const p = await post("/api/venda/antecipacaoLer", { action: "antecipacaoLer", pageId: r.linhaId });
    if (!p.ok && p.erro !== "RETRATO_PROCESSANDO") return parar("Não consegui pedir a leitura ao Mais Controle. Nada foi apagado.");
    for (let i = 0; i < 18 && aqui(); i++) {
      await new Promise((ok) => setTimeout(ok, 10000));
      const l = await api("lerPago", { id });
      if (l.ok && !l.processando && (l.lidoHoje || l.erroRobo)) break;
    }
    if (aqui()) return tirarVenda(null, null, true);
    return;
  }
  if (r.ok && r.aguardandoMc) {
    const t0 = desde || Date.now();
    if (Date.now() - t0 > 25 * 60 * 1000) return parar("O robô do Mais Controle ainda não respondeu. Toque de novo daqui a pouco.");
    nota("O robô do Mais Controle está apagando as parcelas em aberto. Deixe esta tela aberta.");
    setTimeout(() => tirarVenda(r.marca, t0, leu), 10000);
    return;
  }
  const lista = !r.ok && r.erro === "MC_PAROU" ? textoBoletos(r.texto, "Nada foi tirado do portal.") : "";
  if (lista) { const b = $("#cc-tirar"), el = $("#cc-tirar-nota"); b.disabled = false; el.style.whiteSpace = "pre-line"; el.textContent = lista; toast(AVISO_BOLETOS + ".", true); return; }
  if (!r.ok && r.erro === "MC_PAROU") return parar("O Mais Controle não fez: " + String(r.texto || "").slice(0, 300) + " Nada foi tirado do portal.");
  if (!r.ok) return parar(r.mensagem || (msgErro(r) + (r.detalhe ? ": " + r.detalhe : "")));
  toast("Venda tirada. A unidade voltou para venda.");
  abrir(id, true);
}
