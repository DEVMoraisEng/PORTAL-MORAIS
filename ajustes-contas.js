"use strict";
/* ===== AJUSTES › CONTAS (18/12/26, pedido do Morais) ===========================================================
 * "Ajustes > Contas: lista todas as contas, aperto nas que eu quero editar, e lá dentro vou digitar esses dados."
 * Lista a tabela única de contas (portal_api.conta_bancaria): por padrão as das empresas/obras e as que já têm Sicoob;
 * "Mostrar todas" traz também as de clientes/corretores. Tocar abre a conta e o bloco "Pix dinâmico Sicoob": chave Pix,
 * client_id do aplicativo do Sicoob, certificado A1 (.pfx) + senha e os empreendimentos que recebem por ela.
 * Salvar manda à reserva na AWS (PORTAL-API pix_sicoob.js, 0211), que cifra o certificado, grava e testa a conexão
 * (e cadastra o aviso de pagamento). O certificado e a senha nunca voltam à tela. Só ADM/MASTER (o servidor confere).
 * ajustes.js chama window.AJ_CONTAS.carregar(ferramentas) depois de montar a página.
 * ============================================================================================================= */
(function(){
const ERROS = {
  SEM_PERMISSAO:"Só ADM e MASTER mexem nas contas.", MODO_TESTE:"O perfil TESTES não grava.",
  FALTA_CLIENT_ID:"Preencha o client_id do aplicativo do Sicoob.", FALTA_CHAVE:"Preencha a chave Pix da conta.",
  CHAVE_INVALIDA:"A chave Pix não é um CPF, CNPJ, e-mail, telefone ou chave aleatória válida.",
  FALTA_CERTIFICADO:"Anexe o certificado (.pfx) da empresa dona da conta.", FALTA_SENHA:"Digite a senha do certificado.",
  CERTIFICADO_INVALIDO:"Esse arquivo não parece um certificado .pfx.", CERTIFICADO_OU_SENHA:"O certificado não abriu: confira o arquivo e a senha.",
  SEM_CHAVE_CIFRA:"A reserva na AWS ainda não tem a chave que protege os certificados (PIX_CERT_CHAVE).",
  MOTOR_AWS_INDISPONIVEL:"A reserva na AWS não respondeu. Tente de novo em instantes.", SO_NA_AWS:"O teste só roda na reserva na AWS.",
  SENHA_ERRADA:"A senha não abre este certificado. Confira a senha do .pfx (maiúsculas e minúsculas contam).",
  CERT_INVALIDO:"Este arquivo não abriu como certificado A1 (.pfx). Exporte o certificado de novo, com a chave privada.",
  CERT_RECUSADO:"O certificado abriu, mas o Sicoob recusou na conexão. Confira, no portal de desenvolvedores do Sicoob, se este mesmo certificado foi enviado no aplicativo deste client_id.",
  TOKEN:"O Sicoob recusou o client_id. Confira o client_id e se o aplicativo tem a API Pix liberada.",
  DEVEDOR_INVALIDO:"Para o Pix nominal, digite o nome e um CPF válido.",
  SEM_CONEXAO:"Sem conexão com o Sicoob.", SICOOB_RECUSOU:"O Sicoob recusou", CONTA_NAO_ACHADA:"Conta não encontrada."
};
let F = null, ST = { contas:[], emps:[], todas:false, busca:"" };
const $ = s => document.querySelector(s);
const e = s => (typeof esc === "function" ? esc(String(s == null ? "" : s)) : String(s == null ? "" : s).replace(/[&<>"']/g, c => "&#" + c.charCodeAt(0) + ";"));
const sem = s => String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
const nomeDe = c => c.obra_opcao || c.titular_nome || "(sem nome)";
const msgDe = r => (ERROS[r && r.erro] || ("Não deu certo (" + ((r && r.erro) || "erro") + ")")) + (r && r.mensagem ? ": " + r.mensagem : "") + (r && r.status ? " [" + r.status + "]" : "");
// "SENHA_ERRADA · mac verify failure" (como o servidor grava o último teste) -> frase da tela + o detalhe técnico
const msgGravada = t => { const p = String(t || "falhou").split(" · "); return ERROS[p[0]] ? ERROS[p[0]] + (p.length > 1 ? " (" + p.slice(1).join(" · ") + ")" : "") : String(t || "falhou"); };
const VALIDADES = [[1,"1 hora"],[2,"2 horas"],[6,"6 horas"],[12,"12 horas"],[24,"24 horas"],[48,"2 dias"],[72,"3 dias"],[120,"5 dias"],[168,"7 dias"]];
const acao = (nome, corpo) => F.api("/api/acao/" + nome, Object.assign({ action:nome }, corpo || {}));

function selo(c){
  const s = c.sicoob || {};
  if(!s.client_id && !s.tem_certificado) return "";
  if(!s.ativo) return '<span class="est">Sicoob desligado</span>';
  if(s.teste_ok === true) return '<span class="est ok">Pix Sicoob ligado</span>';
  if(s.teste_ok === false) return '<span class="est erro">Sicoob com erro</span>';
  return '<span class="est at">Sicoob sem teste</span>';
}
async function carregar(ferr){
  F = ferr || F;
  const box = $("#ctaBox"); if(!box) return;
  const r = await acao("pixContaLista", { todas: ST.todas });
  if(!r.ok){ box.className = "hide"; return; }
  ST.contas = r.contas || []; ST.emps = r.empreendimentos || [];
  pintar();
}
function pintar(){
  const box = $("#ctaBox");
  box.className = "painel"; box.style.cssText = "display:flex;flex-direction:column;gap:10px";
  const q = sem(ST.busca);
  const lista = ST.contas.filter(c => !q || sem([nomeDe(c), c.titular_nome, c.banco, c.agencia, c.conta, c.pix_chave].join(" ")).includes(q));
  box.innerHTML = `
    <h2 class="sec-tit">Contas</h2>
    <p class="dica">Todas as contas bancárias do portal, numa base só. Toque numa conta para ver os dados e ligar o <b>Pix dinâmico do Sicoob</b>: a chave Pix, o client_id do aplicativo, o certificado da empresa e os empreendimentos que recebem por ela.</p>
    <div class="barra"><input type="search" id="ctaBusca" placeholder="Buscar conta, banco, chave…" value="${e(ST.busca)}" aria-label="Buscar conta">
      <label class="chk"><input type="checkbox" id="ctaTodas"${ST.todas ? " checked" : ""}> Mostrar todas (inclui clientes e corretores)</label></div>
    <div class="lista" id="ctaLista">${lista.map(c => `<button type="button" class="cart edita" data-id="${e(c.id)}">
      <div class="top"><span class="nome">${e(nomeDe(c))}</span>${selo(c)}</div>
      <div class="sub">${e([c.banco, c.agencia ? "Ag. " + c.agencia : "", c.conta ? "Conta " + c.conta : ""].filter(Boolean).join(" · ") || "sem banco")}</div>
      ${c.pix_chave ? `<div class="sub">Pix: ${e(c.pix_chave)}</div>` : ""}
    </button>`).join("") || '<span class="resumo">Nenhuma conta.</span>'}</div>
    <p class="resumo">${lista.length} de ${ST.contas.length} conta(s)</p>`;
  const bi = box.querySelector("#ctaBusca");
  bi.oninput = () => { ST.busca = bi.value; clearTimeout(pintar._t); pintar._t = setTimeout(() => { pintar(); const n = $("#ctaBusca"); if(n){ n.focus(); n.setSelectionRange(n.value.length, n.value.length); } }, 250); };
  box.querySelector("#ctaTodas").onchange = ev => { ST.todas = ev.target.checked; carregar(); };
  box.querySelectorAll(".cart.edita").forEach(b => b.onclick = () => abrir(ST.contas.find(c => c.id === b.dataset.id)));
}
function lerArquivo(arq){
  return new Promise((ok, falha) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^,]*,/, "")); r.onerror = falha; r.readAsDataURL(arq); });
}
function abrir(c){
  if(!c) return;
  const s = c.sicoob || {}, emps = s.empreendimentos || [];
  const fundo = document.createElement("div"); fundo.className = "fundo";
  const dado = (r, v) => v ? `<div><small class="resumo">${e(r)}</small><div style="overflow-wrap:anywhere">${e(v)}</div></div>` : "";
  fundo.innerHTML = `<div class="jan" role="dialog" aria-modal="true" aria-label="${e(nomeDe(c))}">
    <h2><span>${e(nomeDe(c))}</span><button type="button" class="btn" id="fechar" aria-label="Fechar">×</button></h2>
    <div class="corpo">
      <div class="grade">${dado("Titular", c.titular_nome)}${dado("Banco", c.banco)}${dado("Agência", c.agencia)}${dado("Conta", [c.conta, c.operacao ? "op. " + c.operacao : ""].filter(Boolean).join(" "))}${dado("Chave Pix", c.pix_chave)}</div>
      <hr class="sep">
      <h3 class="sub-tit">Pix dinâmico do Sicoob</h3>
      <p class="dica">Com isto, a proposta reservada do condomínio gera QR Code do Sicoob com valor e o portal confirma sozinho quando o cliente paga. O aplicativo e o certificado têm de ser do mesmo CNPJ dono da conta.</p>
      <label class="chk"><input type="checkbox" id="sAtivo"${s.ativo || !s.tem_certificado ? " checked" : ""}> Ligado</label>
      <div class="grade">
        <label class="f">Chave Pix desta conta<input id="sChave" value="${e(c.pix_chave)}" autocapitalize="off" spellcheck="false" placeholder="CNPJ, e-mail, telefone ou aleatória"></label>
        <label class="f">client_id do aplicativo (portal de desenvolvedores do Sicoob)<input id="sCli" value="${e(s.client_id)}" autocapitalize="off" spellcheck="false" autocomplete="off"></label>
        <label class="f">Certificado A1 (.pfx)<input type="file" id="sPfx" accept=".pfx,.p12,application/x-pkcs12"></label>
        <label class="f">Senha do certificado<input type="password" id="sSenha" autocomplete="new-password"></label>
      </div>
      ${s.tem_certificado ? `<p class="dica">Certificado já guardado${s.por ? " por <b>" + e(s.por) + "</b>" : ""}${s.em ? " em " + e(F.quando(s.em)) : ""}. Anexe outro só para trocar (ex.: quando vencer).</p>` : ""}
      <label class="f">Validade padrão do QR (dá para trocar na hora de gerar)<select id="sValid">${VALIDADES.map(v => `<option value="${v[0]}"${v[0] === (Number(s.validade_h) || 24) ? " selected" : ""}>${v[1]}</option>`).join("")}</select></label>
      <div class="f">Empreendimentos que recebem Pix por esta conta<div class="acessos" style="margin-top:4px">${ST.emps.map(x => `<label class="ac${emps.includes(x.id) ? " on" : ""}"><input type="checkbox" value="${e(x.id)}"${emps.includes(x.id) ? " checked" : ""}> ${e(x.nome)}</label>`).join("") || '<span class="resumo">Nenhum empreendimento.</span>'}</div></div>
      ${s.teste_ok ? `<div class="f" id="sPixT"><h3 class="sub-tit" style="margin:0 0 4px">Pix de teste de R$ 1,00</h3><span class="dica" style="display:block;margin-bottom:6px">Para conferir a conta de ponta a ponta: outra pessoa paga pelo app do banco e o "Recebido" aparece aqui. Não usa proposta. Nome e CPF são opcionais (Pix nominal: o QR mostra o devedor; o CPF vai só ao Sicoob, não fica guardado).</span><div class="grade"><label class="f">Nome do devedor<input id="sPixTNome" autocomplete="off"></label><label class="f">CPF do devedor<input id="sPixTCpf" inputmode="numeric" autocomplete="off"></label><label class="f">Vale por<select id="sPixTVal">${VALIDADES.map(v => `<option value="${v[0]}">${v[1]}</option>`).join("")}</select></label></div><button type="button" class="btn" id="sPixTBt">Gerar Pix de teste de R$ 1,00</button><div id="sPixTRes"></div></div>` : ""}
      <div id="sTeste">${s.testado_em ? `<div class="aviso ${s.teste_ok ? "" : "erro"}" style="${s.teste_ok ? "background:var(--ok-bg);color:var(--ok)" : ""}">Último teste ${e(F.quando(s.testado_em))}: ${e(s.teste_ok ? "conexão e aviso de pagamento ok" : msgGravada(s.teste_msg))}</div>` : ""}</div>
    </div>
    <div class="rod">${s.tem_certificado ? '<button type="button" class="btn" id="sTestar">Testar de novo</button>' : ""}<button type="button" class="btn" id="cancelar">Cancelar</button><button type="button" class="btn pri" id="salvar">Salvar e testar</button></div>
  </div>`;
  document.body.appendChild(fundo);
  const fechar = () => fundo.remove();
  fundo.querySelector("#fechar").onclick = fechar; fundo.querySelector("#cancelar").onclick = fechar;
  fundo.onclick = ev => { if(ev.target === fundo) fechar(); };
  fundo.querySelectorAll(".ac input").forEach(i => i.onchange = () => i.parentNode.classList.toggle("on", i.checked));
  const mostrarTeste = t => { const d = fundo.querySelector("#sTeste"); if(!t) { d.innerHTML = ""; return; }
    d.innerHTML = t.ok ? '<div class="aviso" style="background:var(--ok-bg);color:var(--ok)">✓ Conexão com o Sicoob ok e aviso de pagamento cadastrado.</div>' : `<div class="aviso erro">${e(msgDe(t))}</div>`; };
  // Pix de teste (R$ 1,00): QR do Sicoob + confere a cada 10 s enquanto a janela estiver aberta (até 1 h)
  const btP = fundo.querySelector("#sPixTBt");
  if(btP) btP.onclick = async () => {
    btP.disabled = true; btP.textContent = "Gerando…";
    const r = await acao("pixContaPixTeste", { id:c.id, valor:1, devedorNome: fundo.querySelector("#sPixTNome").value.trim(), devedorCpf: fundo.querySelector("#sPixTCpf").value.trim(), expiraHoras: Number(fundo.querySelector("#sPixTVal").value) });
    btP.disabled = false; btP.textContent = "Gerar outro Pix de teste";
    const d = fundo.querySelector("#sPixTRes");
    if(!r.ok){ d.innerHTML = `<div class="aviso erro">${e(msgDe(r))}</div>`; return; }
    let svg = ""; try { if(typeof qrcode === "function"){ const q = qrcode(0, "M"); q.addData(r.copiaCola); q.make(); svg = q.createSvgTag({ cellSize:6, margin:3, scalable:true }); } } catch(_){}
    d.innerHTML = `<div style="display:flex;gap:12px;flex-wrap:wrap;align-items:flex-start;margin-top:8px">
      ${svg ? `<div style="width:180px;max-width:100%;background:#fff;border-radius:8px;padding:4px">${svg.replace("<svg", '<svg style="width:100%;height:auto;display:block"')}</div>` : ""}
      <div style="flex:1;min-width:0">${r.devedor ? `<div class="dica" style="margin-bottom:4px">Devedor: <b>${e(r.devedor)}</b></div>` : ""}<div class="dica" style="margin-bottom:4px;word-break:break-all">Identificador no extrato: <b>${e(r.txid)}</b></div><label class="f">Pix copia e cola (R$ 1,00, vale ${e((VALIDADES.find(v => v[0] === Math.round((r.expiraSeg||3600)/3600)) || [0,"1 hora"])[1])})<input readonly value="${e(r.copiaCola)}" id="sPixTCod"></label>
      <div id="sPixTSit" class="aviso" style="margin-top:6px">Aguardando o pagamento…</div>
      <button type="button" class="btn" id="sPixTConf" style="margin-top:6px">Conferir agora</button></div></div>`;
    const sit = d.querySelector("#sPixTSit"), cod = d.querySelector("#sPixTCod");
    cod.onclick = () => { cod.select(); try { navigator.clipboard.writeText(r.copiaCola); F.toast("Código copiado."); } catch(_){} };
    const fim = Date.now() + Math.min(r.expiraSeg || 3600, 7200) * 1000;
    const conferir = async () => {
      if(!document.body.contains(fundo)) return true;
      const x = await acao("pixDinConferir", { txid:r.txid });
      if(x && x.status === "CONCLUIDA"){ sit.textContent = "✓ Recebido: o Sicoob confirmou o Pix de teste."; sit.style.background = "var(--ok-bg)"; sit.style.color = "var(--ok)"; return true; }
      if(x && x.status && x.status !== "ATIVA"){ sit.textContent = "A cobrança foi encerrada sem pagamento (" + x.status + ")."; return true; }
      if(x && !x.ok && x.erro) sit.textContent = "Ainda aguardando (" + msgDe(x) + ")";
      return Date.now() > fim;
    };
    d.querySelector("#sPixTConf").onclick = () => conferir();
    const laco = async () => { if(!(await conferir())) setTimeout(laco, 10000); };
    setTimeout(laco, 10000);
  };
  const bt = fundo.querySelector("#salvar"), btT = fundo.querySelector("#sTestar");
  if(btT) btT.onclick = async () => {
    btT.disabled = true; btT.textContent = "Testando…";
    const r = await acao("pixContaTestar", { id:c.id });
    btT.disabled = false; btT.textContent = "Testar de novo";
    if(!r.ok){ F.toast(msgDe(r), true); return; }
    mostrarTeste(r.teste); carregar();
  };
  bt.onclick = async () => {
    const ativo = fundo.querySelector("#sAtivo").checked, arq = fundo.querySelector("#sPfx").files[0], senha = fundo.querySelector("#sSenha").value;
    const corpo = { id:c.id, ativo, chave: fundo.querySelector("#sChave").value.trim(), clientId: fundo.querySelector("#sCli").value.trim(),
      empreendimentos: [...fundo.querySelectorAll(".ac input:checked")].map(i => i.value), validadeH: Number(fundo.querySelector("#sValid").value) };
    if(ativo && !corpo.clientId){ F.toast(ERROS.FALTA_CLIENT_ID, true); return; }
    if(ativo && !corpo.chave){ F.toast(ERROS.FALTA_CHAVE, true); return; }
    if(ativo && !arq && !s.tem_certificado){ F.toast(ERROS.FALTA_CERTIFICADO, true); return; }
    if(arq){
      if(arq.size > 100000){ F.toast(ERROS.CERTIFICADO_INVALIDO, true); return; }
      if(!senha){ F.toast(ERROS.FALTA_SENHA, true); return; }
      corpo.pfxB64 = await lerArquivo(arq); corpo.senha = senha;
    }
    bt.disabled = true; bt.textContent = "Salvando e testando…";
    const r = await acao("pixContaGravar", corpo);
    bt.disabled = false; bt.textContent = "Salvar e testar";
    fundo.querySelector("#sSenha").value = "";
    if(!r.ok){ F.toast(msgDe(r), true); return; }
    mostrarTeste(r.teste);
    F.toast(r.teste && !r.teste.ok ? "Salvo, mas o teste falhou (veja na janela)." : "Salvo.", !!(r.teste && !r.teste.ok));
    carregar();
  };
}
window.AJ_CONTAS = { carregar };
})();
