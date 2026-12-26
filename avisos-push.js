/* Avisos do portal no celular e no computador (24/12/2026, pedido do Felipe: "notificação como o WhatsApp").
   Põe um botão 🔔 no cabeçalho (ao lado do nome). A pessoa clica em "Ativar avisos neste aparelho", o navegador pede a
   permissão e o portal passa a avisar de atividade nova, menção e comentário, mesmo com o portal fechado.
   Uso, no fim do <body>:  <script src="avisos-push.js?v=5" defer></script>
   Fala direto com o servidor (/api/acao/push...), com a sessão do app.js. Enquanto o servidor estiver com os avisos
   desligados, o botão não aparece. Não tem chave nem dado de cliente (repositório público): a chave pública do envio vem
   do servidor. Quem mostra o aviso é o sw.js (eventos "push" e "notificationclick"). */
(function () {
  "use strict";
  if (typeof document === "undefined" || !("fetch" in window)) return;
  var est = null, bt = null, cx = null, ocupado = false;
  /* v5 (25/12): chave pessoal para ligar um assistente (Claude, Muse). mcp = o que o servidor diz; mcpNova = a chave recém-gerada,
     que só existe aqui na tela até a caixa fechar (o servidor guarda só o embaralhado). */
  var mcp = null, mcpNova = "";
  var MCP_END = location.protocol + "//" + location.hostname.replace(/^portal\./, "mapas.") + "/api/publico/mcp";
  var IOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  var INSTALADO = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  var SAMSUNG = /SamsungBrowser/i.test(navigator.userAgent);   // v3 (24/12): no navegador da Samsung a ativação não respondeu; no Chrome sim
  var DICA_CHROME = "Neste navegador (Samsung Internet) os avisos podem não ativar. Abra o portal pelo <b>Chrome</b> e ative por lá.";
  var SUPORTA = ("serviceWorker" in navigator) && ("PushManager" in window) && ("Notification" in window);

  function esc(s) { var d = document.createElement("div"); d.textContent = String(s == null ? "" : s); return d.innerHTML; }
  function api(acao, corpo) {
    var s = null; try { s = typeof sessao === "function" ? sessao() : null; } catch (e) { s = null; }
    if (!s || !s.token) return Promise.resolve(null);
    return fetch("/api/acao/" + acao, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json", "X-Sessao": s.token }, body: JSON.stringify(corpo || {}) })
      .then(function (r) { return r.json(); }).catch(function () { return null; });
  }
  function bytes(b64u) {
    var b = String(b64u || "").replace(/-/g, "+").replace(/_/g, "/"), bin = atob(b + "===".slice((b.length + 3) % 4)), u = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
    return u;
  }
  function b64u(buf) {
    var u = new Uint8Array(buf || []), bin = "";
    for (var i = 0; i < u.length; i++) bin += String.fromCharCode(u[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  function aparelho() {
    var ua = navigator.userAgent;
    var so = IOS ? "iPhone/iPad" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "Mac" : /Linux/.test(ua) ? "Linux" : "Aparelho";
    var nav = /Edg\//.test(ua) ? "Edge" : /Firefox\//.test(ua) ? "Firefox" : /Chrome\//.test(ua) ? "Chrome" : /Safari\//.test(ua) ? "Safari" : "navegador";
    return so + " · " + nav + (INSTALADO ? " (app)" : "");
  }
  function registro() { return SUPORTA ? navigator.serviceWorker.ready : Promise.reject(new Error("SEM_SUPORTE")); }
  function inscricao() { return SUPORTA ? registro().then(function (r) { return r.pushManager.getSubscription(); }).catch(function () { return null; }) : Promise.resolve(null); }
  function dadosDe(sub) { var j = sub.toJSON ? sub.toJSON() : {}, k = j.keys || {}; return { endpoint: sub.endpoint, p256dh: k.p256dh || b64u(sub.getKey("p256dh")), auth: k.auth || b64u(sub.getKey("auth")), aparelho: aparelho() }; }
  function mesmaChave(sub, chave) { try { var k = sub.options && sub.options.applicationServerKey; return !k || b64u(k) === chave; } catch (e) { return true; } }

  function estilo() {
    if (document.getElementById("ap-css")) return;
    var s = document.createElement("style"); s.id = "ap-css";
    s.textContent =
      ".ap-bt{border:0;border-radius:20px;padding:6px 11px;font:inherit;font-size:12.5px;font-weight:800;cursor:pointer;background:rgba(255,255,255,.16);color:inherit;margin-right:6px}" +
      ".ap-bt.chama{background:#E67E22;color:#fff}" +
      ".ap-cx{position:fixed;z-index:9991;width:min(380px,94vw);max-height:76vh;overflow:auto;background:var(--sup,#fff);color:var(--text,#1a3347);border:1px solid var(--border2,#d0e4ec);border-radius:12px;box-shadow:0 14px 40px rgba(0,0,0,.28);display:none;padding:14px;font-size:13.5px;line-height:1.45}" +
      ".ap-cx.on{display:block}" +
      ".ap-cx h3{margin:0 0 6px;font-size:15px}" +
      ".ap-cx p{margin:6px 0}" +
      ".ap-cx .ap-ok{color:#1e8449;font-weight:800}" +
      ".ap-cx .ap-aviso{background:rgba(230,126,34,.14);border-radius:8px;padding:8px 10px}" +
      ".ap-cx button{cursor:pointer;border:0;border-radius:8px;padding:9px 12px;font:inherit;font-weight:800;margin:6px 6px 0 0}" +
      ".ap-cx .ap-p{background:#1B5173;color:#fff}" +
      ".ap-cx .ap-s{background:rgba(127,127,127,.18);color:inherit}" +
      ".ap-cx label{display:flex;gap:8px;align-items:center;padding:5px 0;cursor:pointer}" +
      ".ap-cx .ap-hr{border:0;border-top:1px solid var(--border2,#d0e4ec);margin:12px 0 8px}.ap-cx .ap-peq{font-size:12px;color:var(--text3,#5a8099)}" +
      ".ap-cx .ap-in{width:100%;box-sizing:border-box;font:12px ui-monospace,Consolas,monospace;padding:7px 8px;border:1px solid var(--border2,#d0e4ec);border-radius:8px;background:rgba(127,127,127,.10);color:inherit;margin-top:4px}" +
      ".ap-cx .ap-msg{min-height:18px;font-size:12.5px;color:var(--text3,#5a8099)}";
    document.head.appendChild(s);
  }
  function montar() {
    if (bt) return true;
    var alvo = document.querySelector("header .user"); if (!alvo) return false;
    estilo();
    bt = document.createElement("button"); bt.type = "button"; bt.className = "ap-bt"; bt.title = "Avisos no celular e no computador";
    alvo.insertBefore(bt, alvo.firstChild);
    cx = document.createElement("div"); cx.className = "ap-cx"; cx.setAttribute("role", "dialog"); cx.setAttribute("aria-label", "Avisos do portal"); document.body.appendChild(cx);
    bt.addEventListener("click", function (ev) {
      ev.stopPropagation(); var r = bt.getBoundingClientRect();
      cx.style.top = (r.bottom + 8) + "px"; cx.style.right = Math.max(8, innerWidth - r.right) + "px"; cx.classList.toggle("on");
      if (cx.classList.contains("on")) pintar(""); else mcpNova = "";
    });
    document.addEventListener("click", function (ev) { if (cx && !cx.contains(ev.target)) { cx.classList.remove("on"); mcpNova = ""; } });
    return true;
  }
  function pintar(msg) {
    if (!est || !bt) return;
    var perm = SUPORTA ? Notification.permission : "sem";
    var ativo = !!est.este && perm === "granted";
    bt.textContent = ativo ? "🔔" : "🔔 Ativar avisos";
    bt.classList.toggle("chama", !ativo);
    var h = "<h3>Avisos do portal</h3>";
    if (IOS && !INSTALADO) {
      h += '<p class="ap-aviso">No iPhone, o aviso só funciona com o portal instalado: toque em <b>Compartilhar</b> e depois em <b>Adicionar à Tela de Início</b>. Abra o portal pelo ícone novo e volte aqui.</p>';
    } else if (!SUPORTA) {
      h += '<p class="ap-aviso">Este navegador não recebe avisos. Use o Chrome ou o Edge (no iPhone, instale o portal na Tela de Início).</p>';
    } else if (perm === "denied") {
      h += '<p class="ap-aviso">O navegador está <b>bloqueando</b> os avisos do portal. Clique no cadeado ao lado do endereço, em <b>Notificações</b>, e escolha <b>Permitir</b>. Depois recarregue a página.</p>';
    } else if (ativo) {
      h += '<p class="ap-ok">✔ Avisos ativados neste aparelho.</p><p>Você recebe o aviso mesmo com o portal fechado.' + (est.aparelhos > 1 ? " Aparelhos ativados: " + est.aparelhos + "." : "") + "</p>";
      h += "<p><b>Me avisar de:</b></p>";
      (est.tipos || []).forEach(function (t) { h += '<label><input type="checkbox" data-tipo="' + esc(t.tipo) + '" data-canal="push"' + (t.ligado ? " checked" : "") + "> " + esc(t.nome) + "</label>"; });
      h += '<button type="button" class="ap-p" data-a="teste">Enviar um teste</button><button type="button" class="ap-s" data-a="sair">Desativar neste aparelho</button>';
    } else {
      h += "<p>Receba um aviso no celular ou no computador quando criarem uma atividade para você, comentarem ou mencionarem você, mesmo com o portal fechado.</p>";
      h += '<button type="button" class="ap-p" data-a="ativar">Ativar avisos neste aparelho</button>';
      if (SAMSUNG) h += '<p class="ap-aviso">' + DICA_CHROME + "</p>";
      else if (!INSTALADO && !IOS) h += "<p>Dica: instale o portal (ícone de instalar na barra de endereço) para ele abrir em janela própria.</p>";
    }
    /* v4 (24/12): avisos por e-mail. Só aparece quando o servidor liberou; nasce tudo desmarcado; não depende do aparelho. */
    if (est.email) {
      h += '<hr class="ap-hr"><p><b>Receber também por e-mail:</b><br><span class="ap-peq">Vai para o seu e-mail de login. Só o que você marcar.</span></p>';
      (est.tipos || []).forEach(function (t) { h += '<label><input type="checkbox" data-tipo="' + esc(t.tipo) + '" data-canal="email"' + (t.email ? " checked" : "") + "> " + esc(t.nome) + "</label>"; });
      h += '<button type="button" class="ap-s" data-a="testemail">Enviar um e-mail de teste</button>';
    }
    /* v5 (25/12): ligar um assistente. Só aparece quando o servidor liberou para esta pessoa. */
    if (mcp && mcp.ok && !mcp.desligado) {
      h += '<hr class="ap-hr"><p><b>Ligar um assistente (Claude, Muse):</b><br><span class="ap-peq">Ele consulta o portal por você (atividades, alertas e as bases do seu acesso) e cria atividades, sempre perguntando antes de criar. Não muda nem apaga nada.</span></p>';
      if (mcpNova) {
        h += '<p class="ap-aviso">Copie agora. A chave aparece <b>uma vez só</b> e vale como você no portal: não mande para ninguém.</p>';
        h += '<p class="ap-peq">Endereço para colar no assistente (já com a chave):</p><input class="ap-in" readonly data-copia="url" value="' + esc(MCP_END + "/" + mcpNova) + '">';
        h += '<button type="button" class="ap-p" data-a="copiaurl">Copiar o endereço</button>';
        h += '<p class="ap-peq">Se o assistente pedir endereço e chave separados: endereço <b>' + esc(MCP_END) + '</b> e a chave abaixo.</p><input class="ap-in" readonly data-copia="chave" value="' + esc(mcpNova) + '">';
        h += '<button type="button" class="ap-s" data-a="copiachave">Copiar só a chave</button>';
      } else if (mcp.ativa) {
        h += '<p class="ap-ok">✔ Assistente ligado.</p><p class="ap-peq">Chave que termina em <b>' + esc(mcp.fim) + "</b>" + (mcp.usos ? " · usada " + esc(mcp.usos) + (mcp.usos === 1 ? " vez" : " vezes") : " · ainda não usada") + ".</p>";
        h += '<button type="button" class="ap-s" data-a="mcpnova">Gerar chave nova</button><button type="button" class="ap-s" data-a="mcpsair">Desligar o assistente</button>';
      } else {
        h += '<button type="button" class="ap-s" data-a="mcpnova">Gerar a minha chave</button>';
      }
    }
    h += '<p class="ap-msg" aria-live="polite">' + esc(msg || "") + "</p>";
    cx.innerHTML = h;
    Array.prototype.forEach.call(cx.querySelectorAll("button[data-a]"), function (b) { b.onclick = function () { acao(b.getAttribute("data-a")); }; });
    Array.prototype.forEach.call(cx.querySelectorAll("input[data-tipo]"), function (c) {
      c.onchange = function () {
        var tipo = c.getAttribute("data-tipo"), ligado = c.checked, email = c.getAttribute("data-canal") === "email";
        api("pushPref", email ? { tipo: tipo, ligado: ligado, canal: "email" } : { tipo: tipo, ligado: ligado }).then(function (r) {
          if (r && r.ok) { (est.tipos || []).forEach(function (t) { if (t.tipo === tipo) { if (email) t.email = ligado; else t.ligado = ligado; } }); dizer(email && ligado ? "Salvo. Esse aviso passa a ir também para o seu e-mail." : ""); }
          else { c.checked = !ligado; dizer(r && ERROS[r.erro] ? ERROS[r.erro] : "Não consegui salvar. Tente de novo."); }
        });
      };
    });
  }
  function dizer(t) { var m = cx && cx.querySelector(".ap-msg"); if (m) m.textContent = t || ""; }
  var ERROS = { DESLIGADO: "Os avisos ainda não foram liberados.", MODO_TESTE: "O perfil de testes não ativa avisos.", APARELHO_NAO_ACEITO: "Este navegador não é aceito para avisos.",
    AGUARDE_UM_MINUTO: "Já mandei um teste agora há pouco. Espere um minuto.", APARELHO_SAIU_ATIVE_DE_NOVO: "Este aparelho saiu da lista. Ative de novo.",
    NAO_SAIU_TENTE_DE_NOVO: "O teste não saiu agora. Tente de novo em instantes.", SEM_PESSOA: "Seu cadastro não está ligado a uma pessoa. Fale com o ADM.",
    SEM_EMAIL_DE_LOGIN: "Não achei o seu e-mail de login. Fale com o ADM.", EMAIL_NAO_SAIU: "O e-mail não saiu agora. Tente de novo em instantes." };
  function erroDe(r) { return (r && ERROS[r.erro]) || "Não deu certo agora. Tente de novo."; }

  /* v2 (24/12): no celular a tela ficava em "Um instante…" para sempre. Cada passo agora tem prazo e diz onde parou. */
  function comPrazo(p, ms, passo) {
    return new Promise(function (ok, falha) {
      var t = setTimeout(function () { var e = new Error("PRAZO"); e.passo = passo; falha(e); }, ms);
      Promise.resolve(p).then(function (v) { clearTimeout(t); ok(v); }, function (e) { clearTimeout(t); if (e && typeof e === "object" && !e.passo) { try { e.passo = passo; } catch (x) { /* segue */ } } falha(e); });
    });
  }
  function pedirPermissao() {   // aceita o jeito novo (promessa) e o antigo (função de retorno)
    if (Notification.permission === "granted") return Promise.resolve("granted");
    return new Promise(function (ok) { var r; try { r = Notification.requestPermission(ok); } catch (e) { ok("default"); return; } if (r && r.then) r.then(ok, function () { ok("default"); }); });
  }
  function motivoDe(e) {
    var passo = (e && e.passo) || "", prazo = e && e.message === "PRAZO", nome = String((e && e.name) || "").slice(0, 30);
    if (SAMSUNG && (passo === "permissao" || passo === "inscricao")) return "Não deu para ativar neste navegador (Samsung Internet). Abra o portal pelo Chrome e ative por lá.";
    if (passo === "permissao") return "O aparelho não mostrou a pergunta de permissão. Nas configurações do site (cadeado ao lado do endereço, ou Ajustes do celular › Notificações), permita os avisos do portal e tente de novo.";
    if (passo === "registro") return "O portal ainda está se atualizando neste aparelho. Feche o portal, abra de novo e tente outra vez.";
    if (passo === "inscricao") return (prazo ? "O aparelho não respondeu ao pedido de aviso." : "O aparelho recusou o pedido de aviso" + (nome ? " (" + nome + ")." : ".")) + " Confira a internet e se as notificações do navegador estão ligadas nos Ajustes do celular; feche o portal, abra de novo e tente outra vez.";
    if (passo === "servidor") return "O portal demorou para responder. Tente de novo.";
    return "Não consegui ativar neste navegador. Tente de novo.";
  }
  function ativar() {
    return comPrazo(pedirPermissao(), 60000, "permissao").then(function (p) {
      if (p !== "granted") { pintar(p === "denied" ? "" : "Você precisa permitir os avisos para ativar."); return null; }
      return comPrazo(registro(), 12000, "registro").then(function (reg) {
        return comPrazo(reg.pushManager.getSubscription().then(function (sub) {
          if (sub && !mesmaChave(sub, est.chave)) return sub.unsubscribe().then(function () { return null; });
          return sub;
        }).then(function (sub) {
          return sub || reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(est.chave) });
        }), 25000, "inscricao");
      }).then(function (sub) {
        return comPrazo(api("pushInscrever", dadosDe(sub)), 25000, "servidor").then(function (r) {
          if (r && r.ok) { est.este = true; est.aparelhos = r.aparelhos || 1; pintar("Pronto! Clique em “Enviar um teste” para conferir."); }
          else pintar(erroDe(r));
        });
      });
    });
  }
  function acao(qual) {
    if (ocupado) return; ocupado = true; dizer("Um instante…");
    var p;
    if (qual === "ativar") p = ativar();
    else if (qual === "teste") p = comPrazo(api("pushTeste", {}), 30000, "servidor").then(function (r) { dizer(r && r.ok ? "Teste enviado. Deve aparecer em alguns segundos." : erroDe(r)); });
    else if (qual === "testemail") p = comPrazo(api("pushTeste", { canal: "email" }), 30000, "servidor").then(function (r) { dizer(r && r.ok ? "E-mail de teste enviado para " + (r.email || "o seu e-mail") + ". Se não chegar em alguns minutos, olhe o spam." : erroDe(r)); });
    else if (qual === "sair") p = inscricao().then(function (sub) {
      if (!sub) { est.este = false; pintar(""); return null; }
      var ep = sub.endpoint;
      return sub.unsubscribe().catch(function () { return false; }).then(function () { return api("pushSair", { endpoint: ep }); }).then(function () { est.este = false; pintar("Avisos desativados neste aparelho."); });
    });
    else if (qual === "copiaurl" || qual === "copiachave") p = copiar(qual === "copiaurl" ? "url" : "chave");
    else if (qual === "mcpnova") {
      if (mcp && mcp.ativa && !confirm("Gerar uma chave nova cancela a chave atual. O assistente que usa a chave antiga para de funcionar até você colar a nova. Continuar?")) { ocupado = false; dizer(""); return; }
      p = comPrazo(api("mcpChaveCriar", {}), 25000, "servidor").then(function (r) {
        if (r && r.ok && r.chave) { mcpNova = r.chave; mcp = { ok: true, ativa: true, fim: r.fim, usos: 0 }; pintar("Chave gerada. Copie e cole no assistente."); }
        else dizer(erroDe(r));
      });
    }
    else if (qual === "mcpsair") {
      if (!confirm("Desligar o assistente? A chave atual para de funcionar na hora.")) { ocupado = false; dizer(""); return; }
      p = comPrazo(api("mcpChaveRevogar", {}), 25000, "servidor").then(function (r) {
        if (r && r.ok) { mcpNova = ""; mcp = { ok: true, ativa: false }; pintar("Assistente desligado. A chave não funciona mais."); }
        else dizer(erroDe(r));
      });
    }
    Promise.resolve(p).catch(function (e) { pintar(motivoDe(e)); }).then(function () { ocupado = false; });
  }
  function copiar(qual) {
    var campo = cx && cx.querySelector('input[data-copia="' + qual + '"]'); if (!campo) return null;
    var feito = function () { dizer("Copiado. Cole no assistente."); }, naMao = function () { campo.focus(); campo.select(); dizer("Selecionei o texto: aperte Ctrl+C para copiar."); };
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(campo.value).then(feito, naMao);
    naMao(); return null;
  }

  function iniciar() {
    try { if (typeof sessao !== "function" || !sessao()) return; } catch (e) { return; }
    inscricao().then(function (sub) {
      return api("pushEstado", sub ? { endpoint: sub.endpoint } : {}).then(function (r) {
        if (!r || !r.ok || r.desligado || !r.chave) return;
        est = r;
        /* aparelho com permissão dada, mas fora da lista do servidor (trocou de login, ou a inscrição foi renovada pelo navegador): reinscreve sozinho */
        if (sub && !r.este && SUPORTA && Notification.permission === "granted" && mesmaChave(sub, r.chave))
          api("pushInscrever", dadosDe(sub)).then(function (x) { if (x && x.ok) { est.este = true; pintar(""); } });
        if (montar()) pintar("");
        api("mcpChaveEstado", {}).then(function (m) { if (m && m.ok && !m.desligado) { mcp = m; pintar(""); } });
      });
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(iniciar, 3000); }); else setTimeout(iniciar, 3000);
  window.AvisosPush = { iniciar: iniciar };
})();
