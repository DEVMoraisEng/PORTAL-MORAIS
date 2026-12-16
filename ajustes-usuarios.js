"use strict";
/* ===== AJUSTES › USUÁRIOS E ACESSOS (14/12/26, pedido do Morais) ===============================================
 * Criar usuário (convite do login com senha provisória por e-mail), mandar de novo o convite ou uma senha provisória
 * nova, ligar o e-mail de login, mudar o perfil (TIPO) e as páginas (ACESSOS), desativar/reativar. Tudo pelo Worker
 * (PORTAL-API usuarios.js, migration 0080), sem Apps Script e sem workflow. Só ADM e MASTER veem (o servidor confere).
 * Toda mudança pede o motivo e entra no histórico. A senha nunca aparece aqui: a provisória vai por e-mail à pessoa.
 * ajustes.js chama window.AJ_USUARIOS.pintar(dados, ferramentas) depois de carregar.
 * ============================================================================================================= */
(function(){
const $ = s => document.querySelector(s);
const ERROS = {
  SEM_PERMISSAO:"Só ADM e MASTER mexem em usuários.",
  MASTER_NAO_MEXE_EM_ADM:"MASTER não mexe em usuário ADM.",
  NAO_MUDA_PROPRIO_TIPO:"Você não pode mudar o seu próprio perfil.",
  NAO_MEXE_NO_PROPRIO:"Para o seu próprio login, peça a outro ADM.",
  LOGIN_JA_EXISTE:"Já existe alguém com esse login.",
  LOGIN_INVALIDO:"Login: de 2 a 60 letras, números, ponto, hífen ou @ (sem espaço).",
  EMAIL_INVALIDO:"E-mail inválido.",
  EMAIL_JA_USADO:"Esse e-mail já é o login de outra pessoa.",
  EMAIL_DE_OUTRO_LOGIN:"Esse e-mail já é o login de outra pessoa.",
  JA_TEM_EMAIL:"Essa pessoa já tem e-mail de login.",
  JA_ENTROU:"Essa pessoa já entrou no portal com esse e-mail; ele não muda por aqui.",
  MESMO_EMAIL:"Esse já é o e-mail de login dela.",
  SEM_EMAIL:"Ligue um e-mail de login antes de mandar o convite.",
  SEM_CONTA:"Essa pessoa ainda não tem login no portal novo. Mande o convite primeiro.",
  DESATIVADO:"O login está desativado. Reative antes de mandar o convite.",
  SEM_CHAVE:"O portal ainda não tem a chave para falar com o login (Cognito). O cadastro e os acessos funcionam; convites e senhas ainda não.",
  COGNITO:"O login (Cognito) recusou",
  LOGINS_FECHADO:"A gravação dos logins está desligada no momento.",
  FALTA_TIPO:"Escolha o perfil.",
  SEM_MUDANCA:"Nada mudou.",
  SEM_MOTIVO:"Escreva o motivo (fica no histórico).",
  VALOR:"Valor inválido.",
  DATA_INVALIDA:"Escolha o dia e a hora do corte.",
  NO_PASSADO:"Esse horário já passou.",
  LONGE_DEMAIS:"Data longe demais (até 1 ano).",
  JA_AGENDADO:"Essa pessoa já tem um corte agendado. Cancele o atual para marcar outro.",
  NAO_CANCELAVEL:"Esse corte já rodou ou já foi cancelado.",
  NAO_ENCONTRADO:"Não encontrado."
};
const ESTADO = {
  CONFIRMED:["Já entrou", "ok"], FORCE_CHANGE_PASSWORD:["Esperando a 1ª entrada", "at"], RESET_REQUIRED:["Precisa trocar a senha", "at"],
  UNCONFIRMED:["Não confirmado", "at"], EXTERNAL_PROVIDER:["Login externo", ""]
};
const FEITO = { convite:"Convite enviado. A pessoa recebe o e-mail \"Seu acesso ao Portal Morais\" com a senha provisória (vale 7 dias).",
  reenvio:"Convite reenviado com uma senha provisória nova. A anterior deixou de valer.",
  senha:"Senha provisória nova enviada por e-mail. A senha antiga deixou de valer e a pessoa troca na próxima entrada.",
  sem_chave:"Cadastro criado. O convite sai quando o portal tiver a chave do login (Cognito).",
  falhou:"Cadastro criado, mas o convite não saiu. Abra a pessoa e toque em Mandar convite." };
const ACAO = { criar:"Criou", acessos:"Mudou perfil/páginas", email:"Ligou e-mail", convite:"Convite/senha", desativar:"Cortou o acesso", reativar:"Devolveu o acesso",
  "corte-agendado":"Agendou corte", "corte-cancelado":"Cancelou corte", corte:"Corte agendado rodou",
  mc:"Mais Controle", "corte-mc":"Cortado pelo Mais Controle", "mc-email":"E-mail do Mais Controle" };
const MCF = { inativado:"conta inativada no Mais Controle", ativado:"conta ativada no Mais Controle", ja_estava:"já estava assim no Mais Controle",
  nao_achou:"não achou a conta no Mais Controle", mais_de_uma:"mais de uma conta com esse e-mail no Mais Controle",
  admin_nao_mexe:"conta administradora do Mais Controle: não mexe", nao_mudou:"o Mais Controle não aceitou a mudança" };
function mcTxt(l){
  const m = l.mc || {};
  if(!m.email) return "Sem e-mail para achar a conta no Mais Controle.";
  const pedido = m.pedido ? ` Pedido de ${m.pedido === "ativar" ? "ativar" : "inativar"} esperando o robô.` : "";
  if(!m.conta) return `Conta ${m.email}: ${U.mc && U.mc.contas ? "não achada no Mais Controle" : "o robô ainda não leu o Mais Controle"}.${pedido}`;
  return `Conta ${m.email}: ${m.conta.ativo ? "ativa" : "inativa"} no Mais Controle${m.conta.admin ? " (administradora)" : ""}.${pedido}`;
}
const COG = { desativado:"login desativado", reativado:"login reativado", sem_chave:"login: falta a chave", sem_conta:"sem login no portal novo", sem_email:"sem e-mail de login" };
const cogTxt = c => COG[c] || (c ? "login: " + c : "");
const dataHora = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleString("pt-BR", { weekday:"short", day:"2-digit", month:"2-digit", hour:"2-digit", minute:"2-digit" }); };
const corteDe = l => ((U && U.cortes) || []).find(c => !c.feito_em && !c.cancelado_em && String(c.login).toLowerCase() === String(l.login).toLowerCase());
let T = null, U = null, filtro = "";
const esc = window.esc || (s => String(s == null ? "" : s).replace(/[&<>"]/g, c => ({ "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;" }[c])));
const msg = r => (ERROS[r.erro] ? ERROS[r.erro] + (r.codigo ? ` (${r.codigo}).` : "") : T.msg(r.erro));

function estadoDe(l){
  if(l.bloqueado) return ["Acesso cortado", "erro"];
  if(!l.email) return ["Sem e-mail de login", "na"];
  if(!l.conta) return U.cognito === "ok" ? ["Sem login no portal novo", "na"] : ["", ""];
  if(l.conta.ativo === false) return ["Desativado", "erro"];
  return ESTADO[l.conta.estado] || [l.conta.estado, ""];
}

function cartao(l){
  const [et, ec] = estadoDe(l);
  return `<button type="button" class="cart edita" data-id="${esc(l.id)}" aria-label="Abrir ${esc(l.nome || l.login)}">
    <span class="top"><span class="nome">${esc(l.nome || l.login)}</span><span class="tipo ${esc(l.tipo)}">${esc(l.tipo || "—")}</span></span>
    <span class="sub">${esc(l.login)}${l.email ? " · " + esc(l.email) : ""}</span>
    ${et ? `<span class="est ${ec}">${esc(et)}</span>` : ""}${corteDe(l) ? `<span class="est at">Corte ${esc(dataHora(corteDe(l).quando))}</span>` : ""}${l.mc && l.mc.conta && !l.mc.conta.ativo ? '<span class="est erro">Inativo no Mais Controle</span>' : ""}
    <span class="chips">${(l.acessos || []).slice(0, 6).map(a => `<span class="chip">${esc(a)}</span>`).join("")}${(l.acessos || []).length > 6 ? `<span class="chip">+${l.acessos.length - 6}</span>` : ""}</span>
  </button>`;
}

function histTxt(h){
  const d = h.depois || {}, a = d.acao;
  const partes = [];
  if(a === "acessos"){
    const an = d.antes || {};
    if(an.tipo !== d.tipo) partes.push(`Perfil: ${esc(an.tipo || "—")} → <b>${esc(d.tipo || "—")}</b>`);
    if(JSON.stringify(an.acessos || []) !== JSON.stringify(d.acessos || [])) partes.push(`Páginas: <b>${esc((d.acessos || []).join(", ") || "nenhuma")}</b>`);
    if((an.nome || "") !== (d.nome || "")) partes.push(`Nome: <b>${esc(d.nome || "—")}</b>`);
  } else if(a === "criar") partes.push(`Perfil <b>${esc(d.tipo)}</b>${(d.acessos || []).length ? " · " + esc(d.acessos.join(", ")) : ""} · convite: ${esc(d.convite || "—")}`);
  else if(a === "convite") partes.push(d.feito === "senha" ? "Senha provisória nova" : d.feito === "reenvio" ? "Convite reenviado" : "Convite enviado");
  else if(a === "email") partes.push(`E-mail de login: <b>${esc(d.email || "")}</b>`);
  else if(a === "desativar" || a === "reativar") partes.push(esc(a === "desativar" ? "Portal bloqueado" : "Portal liberado") + (d.cognito ? " · " + esc(cogTxt(d.cognito)) : "") + (d.mc === "pedido" ? " · Mais Controle pedido ao robô" : ""));
  else if(a === "corte-agendado" || a === "corte-cancelado") partes.push(`Corte de <b>${esc(dataHora(d.quando))}</b>`);
  else if(a === "mc") partes.push(esc(MCF[d.feito] || d.feito || ""));
  else if(a === "corte-mc") partes.push(esc(d.feito === "adm_nao_cortado" ? "ADM: não cortado no portal (só aviso)" : "portal: " + (d.feito || "—")) + (d.cognito ? " · " + esc(cogTxt(d.cognito)) : ""));
  else if(a === "mc-email") partes.push(`E-mail no Mais Controle: <b>${esc(d.email || "")}</b>`);
  else if(a === "corte") partes.push(["portal: " + (d.portal || "—"), cogTxt(d.cognito), "páginas: " + (d.logins || "—")].filter(Boolean).map(esc).join(" · "));
  return partes.map(x => `<span>${x}</span>`).join("");
}

function lista(){
  const q = filtro.trim().toLowerCase();
  const ls = U.linhas.filter(l => !q || [l.nome, l.login, l.email, l.tipo, (l.acessos || []).join(" ")].join(" ").toLowerCase().includes(q));
  return ls.map(cartao).join("") || '<span class="resumo">Ninguém com esse nome.</span>';
}

function pintar(dados, ferramentas){
  T = ferramentas; U = dados;
  const box = $("#usrBox");
  if(!box) return;
  if(!U){ box.className = "hide"; return; }
  box.className = "painel"; box.style.cssText = "display:flex;flex-direction:column;gap:10px";
  const avisoCog = U.cognito === "ok" ? "" : `<div class="aviso at">${esc(U.cognito === "SEM_CHAVE" ? ERROS.SEM_CHAVE : "O login (Cognito) não respondeu (" + U.cognito + "). Cadastro e acessos funcionam; convites e senhas, não.")}</div>`;
  box.innerHTML = `
    <h2 class="sec-tit">Usuários e acessos</h2>
    <p class="dica">Crie quem vai entrar no portal, mande o convite ou uma senha provisória nova e escolha o perfil e as páginas de cada pessoa. A senha nunca aparece aqui: ela vai por e-mail para a própria pessoa. Mudança de perfil ou páginas vale no próximo login dela (Sair e entrar).</p>
    ${avisoCog}
    <div class="barra"><input type="search" id="uBusca" placeholder="Buscar por nome, login, e-mail ou página" aria-label="Buscar usuário" value="${esc(filtro)}">
      <button type="button" class="btn pri" id="uNovo">+ Novo usuário</button></div>
    ${pendentes().length ? `<div class="cortes"><h3 class="sub-tit">Cortes agendados</h3>${pendentes().map(c => `<div class="corte">
      <span><b>${esc(c.login)}</b> · ${esc(dataHora(c.quando))}<br><span class="resumo">${esc(c.motivo)} · agendado por ${esc(c.criado_por)}</span></span>
      <button type="button" class="btn" data-cancelar="${esc(c.id)}">Cancelar</button></div>`).join("")}</div>` : ""}
    <div class="resumo">${U.linhas.length} logins</div>
    <div class="lista" id="uLista">${lista()}</div>
    <details class="hdet"><summary>Histórico dos usuários (${U.historico.length})</summary>
      <div class="hist" style="margin-top:8px">${U.historico.slice(0, 60).map(h => `<div class="hi">
        <div class="q">${esc(T.quando(h.em))} · <b>${esc(h.quem)}</b> · ${esc(ACAO[(h.depois || {}).acao] || (h.depois || {}).acao || "")} · ${esc(h.alvo)}</div>
        <div class="mud">${histTxt(h)}</div>
        ${h.motivo ? `<div class="m" style="margin-top:4px">Motivo: ${esc(h.motivo)}</div>` : ""}
      </div>`).join("") || '<span class="resumo">Nenhuma mudança ainda.</span>'}</div></details>`;
  const ligar = () => box.querySelectorAll("#uLista .cart").forEach(c => c.onclick = () => abrir(U.linhas.find(l => l.id === c.dataset.id)));
  ligar();
  box.querySelector("#uBusca").oninput = ev => { filtro = ev.target.value; box.querySelector("#uLista").innerHTML = lista(); ligar(); };
  box.querySelector("#uNovo").onclick = novo;
  box.querySelectorAll("[data-cancelar]").forEach(b => b.onclick = () => cancelarCorte(pendentes().find(c => String(c.id) === b.dataset.cancelar)));
}
const pendentes = () => ((U && U.cortes) || []).filter(c => !c.feito_em && !c.cancelado_em);

function cancelarCorte(c){
  if(!c) return;
  const w = janela("Cancelar corte", `<p class="dica">Corte de <b>${esc(c.login)}</b> marcado para <b>${esc(dataHora(c.quando))}</b>. Cancelando, nada é cortado nessa hora.</p>
    <label class="f">Motivo (obrigatório)<textarea id="uMotivo" maxlength="500" placeholder="Ex.: a data mudou"></textarea></label>`,
    `<button type="button" class="btn" data-fechar>Voltar</button><button type="button" class="btn pri" id="uCancCorte">Cancelar o corte</button>`);
  w.q("#uCancCorte").onclick = async () => {
    const motivo = motivoOk(w); if(!motivo) return;
    const r = await enviar(w.q("#uCancCorte"), "corte-cancelar", { corte: c.id, motivo });
    if(!r.ok){ T.toast(msg(r), true); return; }
    w.fechar(); T.toast("Corte cancelado."); await T.recarregar();
  };
}

function janela(titulo, corpo, rodape){
  const fundo = document.createElement("div"); fundo.className = "fundo";
  fundo.innerHTML = `<div class="jan" role="dialog" aria-modal="true" aria-label="${esc(titulo)}">
    <h2><span>${esc(titulo)}</span><button type="button" class="btn" data-fechar aria-label="Fechar">×</button></h2>
    <div class="corpo">${corpo}</div><div class="rod">${rodape}</div></div>`;
  document.body.appendChild(fundo);
  const fechar = () => fundo.remove();
  fundo.querySelectorAll("[data-fechar]").forEach(b => b.onclick = fechar);
  fundo.onclick = ev => { if(ev.target === fundo) fechar(); };
  return { fundo, fechar, q: s => fundo.querySelector(s) };
}
const opcoesTipo = (atual) => {
  const ts = U.opcoes.tipo.slice(); if(atual && !ts.includes(atual)) ts.unshift(atual);
  return ts.map(t => `<option${t === atual ? " selected" : ""}>${esc(t)}</option>`).join("");
};
const chipsAcessos = (marcados) => {
  const todos = U.opcoes.acessos.slice(); (marcados || []).forEach(a => { if(!todos.includes(a)) todos.push(a); });
  return `<div class="acessos">${todos.map(a => { const on = (marcados || []).includes(a);
    return `<label class="ac${on ? " on" : ""}"><input type="checkbox" value="${esc(a)}"${on ? " checked" : ""}> ${esc(a)}</label>`; }).join("")}</div>`;
};
function ligarChips(w){ w.fundo.querySelectorAll(".ac input").forEach(i => i.onchange = () => i.parentNode.classList.toggle("on", i.checked)); }
const marcados = w => [...w.fundo.querySelectorAll(".ac input:checked")].map(i => i.value);
function motivoOk(w){
  const m = w.q("#uMotivo").value.trim();
  if(m.length < 3){ T.toast(ERROS.SEM_MOTIVO, true); w.q("#uMotivo").focus(); return null; }
  return m;
}
async function enviar(bt, caminho, corpo){
  const txt = bt.textContent; bt.disabled = true; bt.textContent = "Enviando…";
  const r = await T.api("/api/ajustes/usuarios/" + caminho, corpo);
  bt.disabled = false; bt.textContent = txt;
  return r;
}

function novo(){
  const w = janela("Novo usuário", `
    <div class="grade">
      <label class="f">Nome<input id="uNome" autocomplete="off" placeholder="Ex.: Joana Silva"></label>
      <label class="f">Login no portal<input id="uLogin" autocomplete="off" autocapitalize="none" placeholder="Ex.: joana"></label>
      <label class="f">E-mail de login<input id="uEmail" type="email" inputmode="email" autocomplete="off" autocapitalize="none" placeholder="nome@empresa.com"></label>
      <label class="f">Perfil<select id="uTipo">${opcoesTipo(U.opcoes.tipo.includes("GERAL") ? "GERAL" : "")}</select></label>
    </div>
    <div class="f">Páginas que a pessoa vê${chipsAcessos([])}</div>
    <hr class="sep">
    <label class="f">Motivo (obrigatório)<textarea id="uMotivo" maxlength="500" placeholder="Ex.: entrou no comercial"></textarea></label>
    <p class="dica">Ao criar, a pessoa recebe o e-mail "Seu acesso ao Portal Morais" com uma senha provisória (vale 7 dias). Na primeira entrada ela cria a senha dela.</p>`,
    `<button type="button" class="btn" data-fechar>Cancelar</button><button type="button" class="btn pri" id="uCriar">Criar e mandar convite</button>`);
  ligarChips(w);
  w.q("#uNome").oninput = () => { const l = w.q("#uLogin"); if(!l.dataset.mexeu) l.value = w.q("#uNome").value.trim().split(/\s+/)[0].normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9._-]/g, ""); };
  w.q("#uLogin").oninput = () => { w.q("#uLogin").dataset.mexeu = "1"; };
  w.q("#uCriar").onclick = async () => {
    const motivo = motivoOk(w); if(!motivo) return;
    const corpo = { nome: w.q("#uNome").value.trim(), login: w.q("#uLogin").value.trim(), email: w.q("#uEmail").value.trim(),
                    tipo: w.q("#uTipo").value, acessos: marcados(w), motivo };
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(corpo.email)){ T.toast(ERROS.EMAIL_INVALIDO, true); w.q("#uEmail").focus(); return; }
    const r = await enviar(w.q("#uCriar"), "criar", corpo);
    if(!r.ok){ T.toast(msg(r), true); return; }
    w.fechar(); T.toast(FEITO[(r.conta || {}).feito] || "Criado.", (r.conta || {}).feito === "falhou"); await T.recarregar();
  };
  setTimeout(() => w.q("#uNome").focus(), 50);
}

function abrir(l){
  if(!l) return;
  const [et] = estadoDe(l);
  const c = l.conta, pendente = c && c.estado === "FORCE_CHANGE_PASSWORD", desativado = c && c.ativo === false;
  const cortado = l.bloqueado || desativado, corte = corteDe(l);
  const trocaEmail = l.email && l.emailDe === "portal" && (!c || pendente);   // 16/12: e-mail errado de quem nunca entrou
  const rotConvite = !c ? "Mandar convite" : pendente ? "Reenviar convite" : "Mandar senha provisória nova";
  const expConvite = !c ? "Cria o login da pessoa e manda o e-mail com a senha provisória."
    : pendente ? "Manda de novo o e-mail com uma senha provisória NOVA (a anterior deixa de valer)."
    : "Para quem esqueceu a senha: a senha atual deixa de valer e a pessoa recebe por e-mail uma provisória.";
  const w = janela(l.nome || l.login, `
    <p class="dica"><b>${esc(l.login)}</b>${l.email ? " · " + esc(l.email) : ""}${et ? " · " + esc(et) : ""}${l.emailDe === "notion" ? " · e-mail vindo do Notion (PESSOA)" : ""}</p>
    <div class="grade">
      <label class="f">Nome<input id="uNome" value="${esc(l.nome)}"></label>
      <label class="f">Perfil<select id="uTipo">${opcoesTipo(l.tipo)}</select></label>
    </div>
    <div class="f">Páginas que a pessoa vê${chipsAcessos(l.acessos)}</div>
    <label class="f">Motivo (obrigatório para qualquer mudança)<textarea id="uMotivo" maxlength="500" placeholder="Ex.: passou a acompanhar as obras"></textarea></label>
    <div class="rod" style="padding:0;border:0"><button type="button" class="btn pri" id="uSalvar">Salvar perfil e páginas</button></div>
    <hr class="sep">
    <h3 class="sub-tit">Login e senha</h3>
    ${l.email ? `<p class="dica">${esc(expConvite)}</p>
      <div class="barra"><button type="button" class="btn" id="uConvite"${desativado || l.bloqueado ? " disabled" : ""}>${esc(rotConvite)}</button></div>
      ${trocaEmail ? `<p class="dica">E-mail errado? Como a pessoa ainda não entrou, dá para trocar. O e-mail antigo fica desativado; depois mande o convite de novo.</p>
      <div class="linha2"><input id="uEmail" type="email" inputmode="email" autocapitalize="none" placeholder="e-mail certo" aria-label="Trocar o e-mail de login">
      <button type="button" class="btn" id="uLigar">Trocar e-mail</button></div>` : ""}`
    : `<p class="dica">Esta pessoa ainda não tem e-mail de login. Ligue o e-mail e depois mande o convite.</p>
      <div class="linha2"><input id="uEmail" type="email" inputmode="email" autocapitalize="none" placeholder="nome@empresa.com" aria-label="E-mail de login">
      <button type="button" class="btn" id="uLigar">Ligar e-mail</button></div>`}
    <hr class="sep">
    <h3 class="sub-tit">Cortar acesso</h3>
    ${cortado ? `<p class="dica">Acesso cortado: a pessoa não entra no portal e quem estava com ele aberto caiu em até 1 minuto.</p>
      <div class="barra"><button type="button" class="btn" id="uAtivo">Devolver o acesso</button></div>`
    : `<p class="dica">Cortar agora: bloqueia o portal na hora (quem estiver com ele aberto cai em até 1 minuto) e desativa o login. Ou agende: no dia e hora marcados o servidor corta sozinho e também tira as páginas do cadastro.</p>
      <div class="barra"><button type="button" class="btn perigo" id="uAtivo">Cortar acesso agora</button></div>
      ${corte ? `<p class="dica">Corte agendado para <b>${esc(dataHora(corte.quando))}</b> (${esc(corte.motivo)}). Para mudar, cancele na lista de cortes agendados.</p>`
      : `<div class="linha2"><input id="uQuando" type="datetime-local" aria-label="Dia e hora do corte">
        <button type="button" class="btn" id="uAgendar">Agendar corte</button></div>`}`}
    <hr class="sep">
    <h3 class="sub-tit">Mais Controle</h3>
    <p class="dica">${esc(mcTxt(l))} Cortar o acesso aqui inativa a conta lá, e devolver ativa de novo. Se alguém for inativado no Mais Controle, o portal corta o acesso dessa pessoa sozinho.</p>
    <div class="linha2"><input id="uMcEmail" type="email" inputmode="email" autocapitalize="none" placeholder="E-mail no Mais Controle, se for outro" aria-label="E-mail no Mais Controle" value="${l.mc && l.mc.ligado ? esc(l.mc.email) : ""}">
      <button type="button" class="btn" id="uMcLigar">Salvar e-mail</button></div>`,
    `<button type="button" class="btn" data-fechar>Fechar</button>`);
  ligarChips(w);
  const depois = async (r, texto) => {
    if(!r.ok){ T.toast(msg(r), true); return; }
    w.fechar(); T.toast(texto); await T.recarregar();
  };
  w.q("#uSalvar").onclick = async () => {
    const motivo = motivoOk(w); if(!motivo) return;
    const r = await enviar(w.q("#uSalvar"), "acessos", { id: l.id, nome: w.q("#uNome").value.trim(), tipo: w.q("#uTipo").value, acessos: marcados(w), motivo });
    depois(r, "Salvo. Vale no próximo login da pessoa.");
  };
  if(w.q("#uConvite")) w.q("#uConvite").onclick = async () => {
    const motivo = motivoOk(w); if(!motivo) return;
    const r = await enviar(w.q("#uConvite"), "convite", { id: l.id, motivo });
    depois(r, FEITO[r.feito] || "Enviado.");
  };
  if(w.q("#uAtivo")) w.q("#uAtivo").onclick = async () => {
    const motivo = motivoOk(w); if(!motivo) return;
    const r = await enviar(w.q("#uAtivo"), "ativo", { id: l.id, ativo: !!cortado, motivo });
    depois(r, (cortado ? "Acesso devolvido." : "Acesso cortado: quem estava com o portal aberto cai em até 1 minuto.")
      + (r.cognito === "sem_chave" ? " O login (Cognito) ainda não tem a chave: só o portal foi bloqueado." : "")
      + (r.mc === "pedido" ? " O Mais Controle muda em alguns minutos (robô do servidor)." : ""));
  };
  w.q("#uMcLigar").onclick = async () => {
    const email = w.q("#uMcEmail").value.trim();
    if(email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ T.toast(ERROS.EMAIL_INVALIDO, true); w.q("#uMcEmail").focus(); return; }
    const motivo = motivoOk(w); if(!motivo) return;
    const r = await enviar(w.q("#uMcLigar"), "mc-email", { id: l.id, email, motivo });
    depois(r, email ? "E-mail do Mais Controle salvo." : "Voltou a usar o e-mail do portal no Mais Controle.");
  };
  if(w.q("#uAgendar")) w.q("#uAgendar").onclick = async () => {
    const v = w.q("#uQuando").value;
    if(!v){ T.toast(ERROS.DATA_INVALIDA, true); w.q("#uQuando").focus(); return; }
    const quando = new Date(v);
    if(isNaN(quando) || quando < new Date()){ T.toast(ERROS.NO_PASSADO, true); return; }
    const motivo = motivoOk(w); if(!motivo) return;
    const r = await enviar(w.q("#uAgendar"), "corte", { id: l.id, quando: quando.toISOString(), motivo });
    depois(r, "Corte agendado para " + dataHora(quando.toISOString()) + ".");
  };
  if(w.q("#uLigar")) w.q("#uLigar").onclick = async () => {
    const motivo = motivoOk(w); if(!motivo) return;
    const email = w.q("#uEmail").value.trim();
    if(!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)){ T.toast(ERROS.EMAIL_INVALIDO, true); w.q("#uEmail").focus(); return; }
    const r = await enviar(w.q("#uLigar"), "email", { id: l.id, email, motivo });
    depois(r, r && r.trocado ? "E-mail trocado. " + (l.bloqueado || desativado ? "Devolva o acesso e mande o convite." : "Agora mande o convite de novo.")
      : "E-mail ligado. Agora é só mandar o convite.");
  };
}

window.AJ_USUARIOS = { pintar };
})();
