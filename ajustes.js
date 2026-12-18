"use strict";
/* ===== AJUSTES › COMERCIAL (11/12/26, pedido do dono) =========================================================
 * Diretores e o gerente comercial editam configurações do comercial pelo portal, SEM Apps Script: tudo fica no banco
 * do portal novo (PORTAL-API, migration 0023) e passa pelo Worker:
 *   GET  /api/ajustes/comercial            -> { papel, empreendimentos, historico }
 *   POST /api/ajustes/comercial/<id>       -> { campos, versao, motivo }
 * Começa pelo prazo da reserva: por condomínio (Reserva dos Ipês: 5 dias, termo de pré-reserva, aviso, adiar,
 * reabrir) e por loteamento de casa de rua (24 h; o dono decidiu em 11/12 que só DIRETOR muda).
 * A trava de verdade é no servidor (papel pela sessão, versão contra sobrescrever, motivo obrigatório).
 * Só funciona no endereço novo; desligada até a virada (tela "ajustes" em portal_tela).
 * ============================================================================================================= */
(function(){
const HOST_NOVO = "portal.moraisengenhariaeconstrucao.com";
const SESS = exigirSessao();
const $ = s => document.querySelector(s);
const APP = $("#app");
const ST = { aba:"comercial", D:null, M:null, U:null };
async function carregarUsuarios(){
  const u = await api("/api/ajustes/usuarios");
  ST.U = u.ok ? u : ST.U;
  window.AJ_USUARIOS && window.AJ_USUARIOS.pintar(ST.U, { api, toast, msg, quando, recarregar: carregarUsuarios });
  return u;
}
const ROTULO = { prazo_reserva_dias:"Prazo (dias)", prazo_reserva_horas:"Prazo (horas)", termo_define_limite:"Termo de pré-reserva manda no prazo",
                 aviso_antes_horas:"Aviso antes (horas)", adiar_max_dias:"Adiar até (dias)", reabrir_dias:"Reabrir até (dias)" };
const ERROS = {
  NAO_AUTORIZADO:"Sua sessão venceu. Entre de novo.",
  SEM_PERMISSAO:"Só os diretores e o gerente comercial mexem nos Ajustes.",
  SO_DIRETOR:"O prazo da casa de rua só um diretor muda.",
  TRAVADA:"Este item está travado e não pode ser mudado por aqui.",
  VERSAO:"Alguém mudou este item antes de você. Recarreguei com o valor novo: confira e salve de novo.",
  SEM_MOTIVO:"Escreva o motivo da mudança (fica no histórico).",
  SEM_MUDANCA:"Nada mudou.",
  VALOR:"Valor fora do permitido. Prazo: 1 a 60 dias ou 1 a 720 horas; aviso: 0 a 168 h; adiar: 1 a 90 dias; reabrir: 0 a 30 dias.",
  CAMPO:"Campo que não pode ser mudado aqui.",
  MODO_TESTE:"Login de TESTES não grava.",
  DESLIGADO:"Os Ajustes ainda estão desligados. Eles ligam na virada do portal.",
  NAO_ENCONTRADO:"Não encontrei este item.",
  SEM_CONEXAO:"Sem conexão com o servidor. Tente de novo."
};
const msg = c => ERROS[c] || ("Não deu certo (" + String(c||"erro") + ").");
let _tt = null;
function toast(t, erro){
  let e = $(".toast"); if(!e){ e = document.createElement("div"); e.className = "toast"; e.setAttribute("role","status"); document.body.appendChild(e); }
  e.textContent = t; e.classList.toggle("erro", !!erro); e.classList.remove("hide"); clearTimeout(_tt); _tt = setTimeout(() => e.classList.add("hide"), erro ? 6500 : 2600);
}
async function api(caminho, corpo){
  try{
    const r = await fetch(caminho, { method: corpo ? "POST" : "GET", cache:"no-store", credentials:"same-origin", redirect:"manual",
      headers: Object.assign({ "X-Sessao": SESS.token }, corpo ? { "Content-Type":"application/json" } : {}),
      body: corpo ? JSON.stringify(corpo) : undefined });
    let j = null; try{ j = await r.json(); }catch(e){}
    if(!r.ok) return Object.assign({ ok:false, erro:(j && j.erro) || ("HTTP " + r.status) }, j || {});
    return j || { ok:false, erro:"SEM_CONEXAO" };
  }catch(e){ return { ok:false, erro:"SEM_CONEXAO" }; }
}
const quando = iso => { try{ return new Date(iso).toLocaleString("pt-BR", { timeZone:"America/Sao_Paulo", day:"2-digit", month:"2-digit", year:"numeric", hour:"2-digit", minute:"2-digit" }); }catch(e){ return iso; } };
const prazoTxt = e => e.prazo_reserva_dias ? `${e.prazo_reserva_dias} dia${e.prazo_reserva_dias === 1 ? "" : "s"}` : `${e.prazo_reserva_horas} h`;
const papelTxt = p => p === "diretor" ? "diretor(a)" : p === "gerente_comercial" ? "gerente comercial" : "";
const podeEditar = e => !!ST.D && e.editavel && (!e.so_diretor || ST.D.papel === "diretor");

async function carregar(){
  if(location.hostname !== HOST_NOVO){
    APP.innerHTML = `<div class="aviso at">Os Ajustes só funcionam no endereço novo do portal (${esc(HOST_NOVO)}).</div>`; return;
  }
  const [r, m, u] = await Promise.all([api("/api/ajustes/comercial"), api("/api/ajustes/motor"), api("/api/ajustes/usuarios")]);
  APP.innerHTML = `<div id="motorBox" class="hide"></div><div id="usrBox" class="hide"></div><div id="ctaBox" class="hide"></div><div id="comBox" style="display:flex;flex-direction:column;gap:14px;min-width:0"></div>`;
  ST.M = m.ok ? m : null; pintarMotor();
  ST.U = u.ok ? u : null; window.AJ_USUARIOS && window.AJ_USUARIOS.pintar(ST.U, { api, toast, msg, quando, recarregar: carregarUsuarios });
  window.AJ_CONTAS && window.AJ_CONTAS.carregar({ api, toast, quando });   /* 18/12: Ajustes › Contas (Pix Sicoob), só ADM/MASTER */
  if(!r.ok){
    /* quem só mexe no motor ou nos usuários (ADM sem papel no comercial) não vê o erro do comercial */
    if(!((ST.M || ST.U) && (r.erro === "SEM_PERMISSAO" || r.erro === "DESLIGADO")))
      $("#comBox").innerHTML = `<div class="aviso ${r.erro === "DESLIGADO" ? "at" : "erro"}">${esc(msg(r.erro))}</div>`;
    return;
  }
  ST.D = r; pintar();
}

/* ===== AJUSTES › MOTOR (13/12/26) ============================================================================
 * Onde rodam as ações pesadas (contrato, pré-reserva, conferência… da Secretaria e as vendas/reservas da Reserva dos
 * Ipês): GET/POST /api/ajustes/motor (PORTAL-API motor_pesado.js). Só diretor ou ADM/MASTER (o servidor confere).
 *   cloudflare  como hoje (padrão)
 *   aws         tudo o que é pesado vai para a reserva na AWS (Lambda em São Paulo, mesmo programa)
 *   auto        roda na Cloudflare e, se ela recusar por excesso de processamento, a tela repete uma vez na AWS
 * ============================================================================================================= */
const MODOS = [
  { id:"cloudflare", nome:"Cloudflare", sub:"Padrão. Tudo roda no servidor de sempre." },
  { id:"auto", nome:"Automático", sub:"Cloudflare; se ela recusar, repete na AWS." },
  { id:"aws", nome:"AWS", sub:"As ações pesadas rodam na reserva da AWS." }];
const ERROS_MOTOR = { AWS_NAO_CONFIGURADA:"A reserva na AWS ainda não foi instalada. Só dá para usar a Cloudflare.",
                      SEM_PERMISSAO:"Só diretor ou ADM muda onde rodam as ações pesadas." };
function pintarMotor(){
  const box = $("#motorBox"), M = ST.M;
  if(!box) return;
  if(!M){ box.className = "hide"; return; }
  box.className = "painel"; box.style.cssText = "display:flex;flex-direction:column;gap:10px";
  const nome = (MODOS.find(x => x.id === M.modo) || MODOS[0]).nome;
  box.innerHTML = `
    <h2 class="sec-tit">Onde rodam as ações pesadas</h2>
    <p class="dica">Contrato, pré-reserva, conferência e o resto da secretaria que roda pelo programa copiado (${esc(M.pesadas && M.pesadas.venda)} ações) e as vendas/reservas da Reserva dos Ipês (${esc(M.pesadas && M.pesadas.reserva)}). Se a Cloudflare começar a recusar por excesso de processamento, troque aqui. Dinheiro e o resto do portal não mudam.</p>
    <div class="motor" role="radiogroup" aria-label="Onde rodam as ações pesadas">${MODOS.map(x => {
      const off = x.id !== "cloudflare" && !M.aws;
      return `<button type="button" class="mot${x.id === M.modo ? " on" : ""}" role="radio" aria-checked="${x.id === M.modo}" data-modo="${x.id}"${off ? " disabled" : ""}>
        <span class="mn">${esc(x.nome)}</span><span class="ms">${esc(x.sub)}</span></button>`; }).join("")}</div>
    <p class="dica">Agora: <b>${esc(nome)}</b>${M.por ? ` · mudado por <b>${esc(M.por)}</b> em ${esc(quando(M.em))}${M.motivo ? " · " + esc(M.motivo) : ""}` : ""}${M.aws ? "" : " · a reserva na AWS ainda não foi instalada"}</p>`;
  box.querySelectorAll(".mot:not(.on):not([disabled])").forEach(b => b.onclick = () => trocarMotor(b.dataset.modo));
}
function trocarMotor(modo){
  const alvo = MODOS.find(x => x.id === modo);
  const fundo = document.createElement("div"); fundo.className = "fundo";
  fundo.innerHTML = `<div class="jan" role="dialog" aria-modal="true" aria-label="Trocar para ${esc(alvo.nome)}">
    <h2><span>Trocar para ${esc(alvo.nome)}</span><button type="button" class="btn" id="fechar" aria-label="Fechar">×</button></h2>
    <div class="corpo">
      <p class="dica">${esc(alvo.sub)} Vale na hora para todo mundo; telas já abertas passam a seguir na próxima ação (ou ao recarregar).</p>
      <label class="f">Motivo (obrigatório)<textarea id="iMotivo" maxlength="300" placeholder="Ex.: Cloudflare recusando o contrato"></textarea></label>
    </div>
    <div class="rod"><button type="button" class="btn" id="cancelar">Cancelar</button><button type="button" class="btn pri" id="salvar">Trocar</button></div>
  </div>`;
  document.body.appendChild(fundo);
  const fechar = () => fundo.remove();
  fundo.querySelector("#fechar").onclick = fechar; fundo.querySelector("#cancelar").onclick = fechar;
  fundo.onclick = ev => { if(ev.target === fundo) fechar(); };
  fundo.querySelector("#salvar").onclick = async () => {
    const motivo = fundo.querySelector("#iMotivo").value.trim();
    if(motivo.length < 3){ toast(msg("SEM_MOTIVO"), true); fundo.querySelector("#iMotivo").focus(); return; }
    const bt = fundo.querySelector("#salvar"); bt.disabled = true; bt.textContent = "Trocando…";
    const r = await api("/api/ajustes/motor", { modo, motivo });
    bt.disabled = false; bt.textContent = "Trocar";
    if(!r.ok){ toast(ERROS_MOTOR[r.erro] || msg(r.erro), true); return; }
    fechar(); toast("Pronto: " + alvo.nome + ".");
    const m = await api("/api/ajustes/motor"); ST.M = m.ok ? m : ST.M; pintarMotor();
  };
  setTimeout(() => fundo.querySelector("#iMotivo").focus(), 50);
}

function cartao(e){
  const ed = podeEditar(e);
  const linhas = e.tipo === "condominio" ? [
    `Termo de pré-reserva: <b>${e.termo_define_limite ? "manda no prazo" : "não muda o prazo"}</b>`,
    `Aviso ao corretor: <b>${e.aviso_antes_horas ? e.aviso_antes_horas + " h antes" : "sem aviso"}</b>`,
    `Adiar: <b>até ${e.adiar_max_dias} dias</b>`, `Reabrir: <b>até ${e.reabrir_dias} dias depois de cair</b>`] : [];
  const selo = !e.editavel ? `<span class="tipo">travado</span>` : e.so_diretor ? `<span class="tipo">só diretor</span>` : "";
  return `<${ed ? "button type=\"button\"" : "div"} class="cart${ed ? " edita" : ""}" data-id="${esc(e.id)}"${ed ? ` aria-label="Editar ${esc(e.nome)}"` : ""}>
    <span class="top"><span class="nome">${esc(e.nome)}</span>${selo}</span>
    <span class="prazo">${esc(prazoTxt(e))}</span>
    ${linhas.length ? `<span class="linhas">${linhas.map(x => `<span>${x}</span>`).join("")}</span>` : ""}
    <span class="sub">${e.atualizado_por ? `Mudado por <b>${esc(e.atualizado_por)}</b> em ${esc(quando(e.versao))}` : "Valor de hoje do sistema antigo"}${ed && e.tipo === "condominio" ? " · toque para editar" : ""}</span>
  </${ed ? "button" : "div"}>`;
}

function mudancas(h){
  const a = h.antes || {}, d = h.depois || {};
  const v = (k, x) => x == null ? "—" : k === "termo_define_limite" ? (x ? "sim" : "não") : String(x);
  return Object.keys(ROTULO).filter(k => JSON.stringify(a[k]) !== JSON.stringify(d[k]))
    .map(k => `<span>${esc(ROTULO[k])}: ${h.antes ? esc(v(k, a[k])) + " → " : ""}<b>${esc(v(k, d[k]))}</b></span>`).join("");
}

function pintar(){
  const D = ST.D, nomes = {};
  D.empreendimentos.forEach(e => nomes[e.id] = e.nome);
  const cond = D.empreendimentos.filter(e => e.tipo === "condominio");
  const rua = D.empreendimentos.filter(e => e.tipo === "casa_de_rua");
  $("#comBox").innerHTML = `
  <section class="painel"><div class="abas" role="tablist">
    <button type="button" class="aba on" role="tab" aria-selected="true">Comercial</button>
  </div>
  <p class="dica" style="margin-top:8px">Você entra como <b>${esc(papelTxt(D.papel))}</b>. Toda mudança pede o motivo e fica no histórico, com quem mudou e quando.</p></section>

  <section class="painel" style="display:flex;flex-direction:column;gap:10px">
    <h2 class="sec-tit">Prazo da reserva · condomínios</h2>
    <p class="dica">Conta a partir da reserva da proposta. Sem o contrato gerado até o fim do prazo, a reserva cai sozinha e a unidade volta à venda.</p>
    <div class="lista">${cond.map(cartao).join("") || '<span class="resumo">Nenhum condomínio.</span>'}</div>
  </section>

  <section class="painel" style="display:flex;flex-direction:column;gap:10px">
    <h2 class="sec-tit">Prazo da reserva · casas de rua</h2>
    <p class="dica">Vale para a reserva manual (RESERVADA = SIM no portal), contada da DATA DA RESERVA. Casa com cliente e sem contrato armazenado continua reservada sem prazo. Só diretor muda.</p>
    <div class="lista mini">${rua.map(cartao).join("") || '<span class="resumo">Nenhum loteamento.</span>'}</div>
  </section>

  <section class="painel" style="display:flex;flex-direction:column;gap:10px">
    <h2 class="sec-tit">Histórico</h2>
    <div class="hist">${D.historico.length ? D.historico.map(h => `<div class="hi">
      <div class="q">${esc(quando(h.em))} · <b>${esc(h.quem)}</b>${h.papel ? " (" + esc(papelTxt(h.papel)) + ")" : ""} · ${esc(nomes[h.alvo] || h.alvo)}</div>
      <div class="mud">${mudancas(h) || "<span>sem mudança de valor</span>"}</div>
      ${h.motivo ? `<div class="m" style="margin-top:4px">Motivo: ${esc(h.motivo)}</div>` : ""}
    </div>`).join("") : '<span class="resumo">Nenhuma mudança ainda.</span>'}</div>
  </section>`;
  $("#comBox").querySelectorAll(".cart.edita").forEach(c => c.onclick = () => abrir(D.empreendimentos.find(e => e.id === c.dataset.id)));
}

function abrir(e){
  const emDias = !!e.prazo_reserva_dias;
  const fundo = document.createElement("div"); fundo.className = "fundo";
  fundo.innerHTML = `<div class="jan" role="dialog" aria-modal="true" aria-label="Editar ${esc(e.nome)}">
    <h2><span>${esc(e.nome)}</span><button type="button" class="btn" id="fechar" aria-label="Fechar">×</button></h2>
    <div class="corpo">
      <div class="duas">
        <label class="f">Prazo da reserva<input id="iPrazo" type="number" inputmode="numeric" min="1" max="${emDias ? 60 : 720}" value="${esc(emDias ? e.prazo_reserva_dias : e.prazo_reserva_horas)}"></label>
        <label class="f">Em<select id="iUn"><option value="dias"${emDias ? " selected" : ""}>dias corridos</option><option value="horas"${emDias ? "" : " selected"}>horas</option></select></label>
      </div>
      ${e.tipo === "condominio" ? `
      <label class="chk"><input type="checkbox" id="iTermo"${e.termo_define_limite ? " checked" : ""}> Com termo de pré-reserva, a data limite do termo manda no prazo</label>
      <div class="grade">
        <label class="f">Aviso ao corretor antes de cair (horas, 0 = sem aviso)<input id="iAviso" type="number" inputmode="numeric" min="0" max="168" value="${esc(e.aviso_antes_horas)}"></label>
        <label class="f">Adiar a reserva até (dias à frente)<input id="iAdiar" type="number" inputmode="numeric" min="1" max="90" value="${esc(e.adiar_max_dias)}"></label>
        <label class="f">Reabrir reserva que caiu até (dias)<input id="iReabrir" type="number" inputmode="numeric" min="0" max="30" value="${esc(e.reabrir_dias)}"></label>
      </div>` : ""}
      <hr class="sep">
      <label class="f">Motivo da mudança (obrigatório)<textarea id="iMotivo" maxlength="500" placeholder="Ex.: feirão de dezembro, pedido da diretoria"></textarea></label>
      <p class="dica">Vale para as reservas novas. A reserva que já está correndo mantém o prazo com que começou.</p>
    </div>
    <div class="rod"><button type="button" class="btn" id="cancelar">Cancelar</button><button type="button" class="btn pri" id="salvar">Salvar</button></div>
  </div>`;
  document.body.appendChild(fundo);
  const fechar = () => fundo.remove();
  fundo.querySelector("#fechar").onclick = fechar; fundo.querySelector("#cancelar").onclick = fechar;
  fundo.onclick = ev => { if(ev.target === fundo) fechar(); };
  const un = fundo.querySelector("#iUn"), pz = fundo.querySelector("#iPrazo");
  un.onchange = () => { pz.max = un.value === "dias" ? 60 : 720; };
  fundo.querySelector("#salvar").onclick = async () => {
    const n = id => { const el = fundo.querySelector(id); return el ? Number(el.value) : undefined; };
    const campos = {}, p = n("#iPrazo");
    if(un.value === "dias"){ campos.prazo_reserva_dias = p; campos.prazo_reserva_horas = null; }
    else { campos.prazo_reserva_horas = p; campos.prazo_reserva_dias = null; }
    if(e.tipo === "condominio"){
      campos.termo_define_limite = fundo.querySelector("#iTermo").checked;
      campos.aviso_antes_horas = n("#iAviso"); campos.adiar_max_dias = n("#iAdiar"); campos.reabrir_dias = n("#iReabrir");
    }
    if(Object.keys(campos).some(k => typeof campos[k] === "number" && !Number.isInteger(campos[k]))){ toast(msg("VALOR"), true); return; }
    const motivo = fundo.querySelector("#iMotivo").value.trim();
    if(motivo.length < 3){ toast(msg("SEM_MOTIVO"), true); fundo.querySelector("#iMotivo").focus(); return; }
    const bt = fundo.querySelector("#salvar"); bt.disabled = true; bt.textContent = "Salvando…";
    const r = await api("/api/ajustes/comercial/" + encodeURIComponent(e.id), { campos, versao: e.versao, motivo });
    bt.disabled = false; bt.textContent = "Salvar";
    if(!r.ok){
      toast(msg(r.erro), true);
      if(r.erro === "VERSAO"){ fechar(); await carregar(); }
      return;
    }
    fechar(); toast("Salvo. Vale para as próximas reservas."); await carregar();
  };
  setTimeout(() => pz.focus(), 50);
}

carregar();
})();
