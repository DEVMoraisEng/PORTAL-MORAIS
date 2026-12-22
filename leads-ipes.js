/* ===== LEADS DA RESERVA DOS IPÊS — painel das imobiliárias (15/12/2026) =====================================
 * Usado em dois lugares, com o MESMO código:
 *  - leads-ipes.html?c=<código do link>: link de cada imobiliária, SEM LOGIN (endereço público mapas.);
 *  - aba "Leads Ipês" da analise-marketing.html: link da Morais, colado uma vez por aparelho.
 * Segurança (o repositório é público): aqui só existe a chave PÚBLICA (anon) do Supabase. As tabelas ipes_* têm RLS
 * ligado e nenhuma política: o navegador não lê nem grava nelas direto. Tudo passa pelas funções ipes_* (RPC), que
 * conferem o código do link e só mostram/gravam o que é da imobiliária dele (o código da Morais vê tudo).
 * SQL: supabase/ipes_painel.sql. Tempo real: o banco manda um aviso "mudou" (sem dado) no canal "ipes"; a tela relê
 * pela função. Se o aviso falhar, relê sozinha a cada 60 s.
 * Trocar o atendente NÃO manda mensagem ao novo atendente (decisão do Felipe, 15/12/2026).
 * 16/12/2026 (Felipe): Finalizar pelo link da imobiliária vira PEDIDO de finalização (aba "Pedidos de finalização");
 * só o link da Morais confirma, devolve ao corretor ou reabre. O porquê é obrigatório sempre.
 * 16/12/2026 (Felipe): pesquisa do cliente 3 h depois (fluxos [Ipês] Pesquisa - relógio / do cliente). Só o link da
 * Morais recebe os campos pesq_* (quadro no cartão + filtros "Cliente sem contato" e "Pesquisa sem resposta").
 * Trocar atendente pelo link da Morais pode passar para outra imobiliária e mostra a mensagem do lead para copiar.
 * ========================================================================================================== */
(function () {
  "use strict";
  var SB_URL = "https://mgxjmqanrpomvqkzulbe.supabase.co";
  var SB_ANON = "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6Im1neGptcWFucnBvbXZxa3p1bGJlIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODgyNjI5MzYsImV4cCI6MjEwMzgzODkzNn0.L2wnAhwFjqBDW8GxVxES3DxMvr21hMHz3Gc3f51ZdkU";
  var SB_JS = "https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2.45.4/dist/umd/supabase.min.js";

  var ERROS = {
    LINK_INVALIDO: "Este link não vale mais. Peça um link novo à Morais Engenharia.",
    LEAD_NAO_ENCONTRADO: "Esse lead não está mais na sua lista. Atualize a tela.",
    QUEM_INVALIDO: "Seu nome não está mais ativo na equipe. Escolha de novo quem é você.",
    STATUS_INVALIDO: "Escolha o andamento.",
    TEXTO_VAZIO: "Escreva o que aconteceu.",
    LEAD_FINALIZADO: "Esse lead já foi finalizado.",
    ATENDENTE_INVALIDO: "Escolha alguém ativo da equipe.",
    GESTOR_INVALIDO: "Escolha o gestor.",
    NOME_VAZIO: "Escreva o nome.",
    WHATSAPP_INVALIDO: "WhatsApp inválido. Use DDD e número, por exemplo 62 98888-7777.",
    JA_CADASTRADO: "Esse WhatsApp já está cadastrado na equipe.",
    MOTIVO_INVALIDO: "Escolha o motivo.",
    OBS_OBRIGATORIA: "Escreva o porquê.",
    LEAD_ABERTO: "Esse lead já está aberto.",
    PEDIDO_JA_FEITO: "Já existe um pedido de finalização para esse lead. A Morais vai conferir.",
    SO_MORAIS: "Só a Morais pode fazer isso.",
    SEM_PEDIDO: "Esse lead não tem pedido de finalização. Atualize a tela."
  };
  var MOTIVO_ROT = {
    "comprou": "Comprou", "comprou com outra empresa": "Comprou com outra empresa", "desistiu": "Desistiu",
    "sem contato": "Sem contato", "duplicado": "Duplicado", "outro": "Outro", "marcou visita": "Marcou visita",
    "vai pensar": "Vai pensar"
  };
  var TIPO_ROT = { retorno: "Retorno", troca_atendente: "Troca de atendente", finalizado: "Finalizado", reaberto: "Reaberto",
    pedido_finalizacao: "Pedido de finalização", pedido_devolvido: "Pedido devolvido pela Morais" };
  var ORIGEM_ROT = { diario: "pelo #diário", painel: "pelo painel", planilha: "da planilha" };

  /* ---------------- utilidades ---------------- */
  function esc(t) {
    return String(t == null ? "" : t).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function norm(s) { return String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase(); }
  function digitos(v) { return String(v == null ? "" : v).replace(/\D/g, ""); }
  function fmtTel(v) {
    var d = digitos(v);
    if (d.length > 11 && d.indexOf("55") === 0) d = d.slice(2);
    if (d.length === 11) return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
    if (d.length === 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    return String(v || "");
  }
  function zap(v) { var d = digitos(v); if (d.length === 10 || d.length === 11) d = "55" + d; return d ? "https://wa.me/" + d : ""; }
  var FMT = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  function quando(iso) { if (!iso) return ""; try { return FMT.format(new Date(iso)).replace(",", ""); } catch (e) { return ""; } }
  function ha(horas) {
    if (horas < 1) return "há menos de 1 h";
    if (horas < 48) return "há " + Math.floor(horas) + " h";
    return "há " + Math.floor(horas / 24) + " dias";
  }

  async function rpc(fn, args) {
    var r, d = null;
    try {
      r = await fetch(SB_URL + "/rest/v1/rpc/" + fn, {
        method: "POST", cache: "no-store",
        headers: { apikey: SB_ANON, Authorization: "Bearer " + SB_ANON, "Content-Type": "application/json" },
        body: JSON.stringify(args)
      });
    } catch (e) { var x = new Error("Sem conexão. Confira a internet e tente de novo."); x.codigo = "REDE"; throw x; }
    try { d = await r.json(); } catch (e) { d = null; }
    if (!r.ok) {
      var cod = (d && d.message) || "";
      var err = new Error(ERROS[cod] || ("Não deu certo agora (" + (cod || r.status) + "). Tente de novo."));
      err.codigo = cod; throw err;
    }
    return d;
  }

  /* ---------------- estilo (prefixo ipl-, usa as cores do portal se existirem) ---------------- */
  var CSS = [
    ".ipl{--ipl-az:var(--azul,#295778);--ipl-azE:var(--azul-esc,#1e3f58);--ipl-vd:var(--verde,#2a9d5c);--ipl-bg2:var(--bg2,#F5F9FA);",
    "--ipl-bg3:var(--bg3,#dceaef);--ipl-bd:var(--border,#b8d0da);--ipl-bd2:var(--border2,#d0e4ec);--ipl-tx:var(--text,#1a3347);",
    "--ipl-tx3:var(--text3,#5a8099);--ipl-sup:var(--sup,#fff);--ipl-rv:var(--div,#b3261e);--ipl-rvbg:var(--div-bg,#fdecea);",
    "--ipl-ok:var(--ok,#1a6b40);--ipl-okbg:var(--ok-bg,#e6f6ec);--ipl-at:var(--at,#8a5a00);--ipl-atbg:var(--at-bg,#fff4d6);",
    "color:var(--ipl-tx);font-size:15px;line-height:1.45;min-width:0}",
    ".ipl *{box-sizing:border-box}",
    ".ipl-topo{display:flex;gap:10px 16px;align-items:center;flex-wrap:wrap;margin-bottom:12px}",
    ".ipl-imob{font-family:'Barlow Condensed',Inter,sans-serif;font-size:26px;font-weight:800;text-transform:uppercase;letter-spacing:.4px;line-height:1.1;color:var(--ipl-azE)}",
    "html[data-tema=escuro] .ipl-imob{color:var(--ipl-tx)}",
    ".ipl-sub{font-size:13px;color:var(--ipl-tx3);font-weight:600}",
    ".ipl-vivo{display:inline-block;width:8px;height:8px;border-radius:50%;background:#9aa;margin-right:6px;vertical-align:1px}",
    ".ipl-vivo.on{background:#2fbf5f}",
    ".ipl-eu{margin-left:auto;display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:14px}",
    ".ipl-btn{font:inherit;font-weight:700;font-size:14px;border-radius:10px;border:1px solid var(--ipl-bd);background:var(--ipl-bg2);color:var(--ipl-tx);",
    "padding:0 14px;min-height:44px;cursor:pointer;display:inline-flex;align-items:center;justify-content:center;gap:6px;text-decoration:none;white-space:nowrap}",
    ".ipl-btn:hover{border-color:var(--ipl-az)}",
    ".ipl-btn.pri{background:var(--ipl-vd);border-color:var(--ipl-vd);color:#fff}",
    ".ipl-btn.rv{background:var(--ipl-rvbg);border-color:var(--ipl-rv);color:var(--ipl-rv)}",
    ".ipl-btn.lnk{background:none;border-color:transparent;color:var(--ipl-az);text-decoration:underline;text-underline-offset:3px;padding:0 6px}",
    "html[data-tema=escuro] .ipl-btn.lnk{color:var(--teal,#79c8bf)}",
    ".ipl-btn:disabled{opacity:.55;cursor:default}",
    ".ipl-chips{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:10px}",
    ".ipl-chip{font:inherit;font-size:14px;font-weight:700;border:1px solid var(--ipl-bd);background:var(--ipl-sup);color:var(--ipl-tx);border-radius:99px;",
    "padding:0 14px;min-height:44px;cursor:pointer;display:inline-flex;align-items:center;gap:8px}",
    ".ipl-chip b{font-family:'Barlow Condensed',Inter,sans-serif;font-size:20px}",
    ".ipl-chip[aria-pressed=true]{border-color:var(--ipl-az);background:var(--ipl-az);color:#fff}",
    ".ipl-chip.pd b{color:var(--ipl-at)}.ipl-chip.pd[aria-pressed=true]{background:var(--ipl-at);border-color:var(--ipl-at)}.ipl-chip.pd[aria-pressed=true] b{color:#fff}",
    ".ipl-card.ped{border-left-color:var(--ipl-at)}.ipl-tag.ped{background:var(--ipl-atbg);color:var(--ipl-at)}",
    ".ipl-ult.ped{background:var(--ipl-atbg);border-color:var(--ipl-at)}",
    ".ipl-pesq{margin-top:8px;border:1px dashed var(--ipl-bd);border-radius:10px;padding:8px 12px;font-size:14px}",
    ".ipl-pesq b.t{display:block;margin-bottom:2px}.ipl-pesq.rv{border:1px solid var(--ipl-rv);background:var(--ipl-rvbg)}",
    ".ipl-pesq.pd{border:1px solid var(--ipl-at);background:var(--ipl-atbg)}.ipl-pesq small{display:block;opacity:.75;font-size:12px}",
    ".ipl-copia{width:100%;min-height:210px;font:inherit;font-size:14px}",
    ".ipl-chip.rv b{color:var(--ipl-rv)}.ipl-chip.rv[aria-pressed=true]{background:var(--ipl-rv);border-color:var(--ipl-rv)}.ipl-chip.rv[aria-pressed=true] b{color:#fff}",
    ".ipl-filtros{display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:14px}",
    ".ipl-filtros input,.ipl-filtros select,.ipl-form input,.ipl-form select,.ipl-form textarea{font:inherit;font-size:16px;border:1px solid var(--ipl-bd);",
    "border-radius:10px;background:var(--ipl-sup);color:var(--ipl-tx);padding:9px 12px;min-height:44px;max-width:100%}",
    ".ipl-filtros input{flex:1 1 200px;min-width:0}.ipl-filtros select{flex:0 1 220px;min-width:0}",
    ".ipl-lista{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,360px),1fr));gap:12px}",
    ".ipl-card{background:var(--ipl-sup);border:1px solid var(--ipl-bd2);border-left:6px solid var(--ipl-az);border-radius:12px;padding:14px;min-width:0;",
    "box-shadow:0 2px 6px rgba(20,40,55,.06);display:flex;flex-direction:column;gap:8px}",
    ".ipl-card.atr{border-left-color:var(--ipl-rv);background:linear-gradient(var(--ipl-rvbg),var(--ipl-rvbg)) top/100% 4px no-repeat,var(--ipl-sup)}",
    ".ipl-card.fin{border-left-color:var(--ipl-tx3);opacity:.92}",
    ".ipl-l1{display:flex;align-items:center;gap:8px;flex-wrap:wrap}",
    ".ipl-cod{font-family:'Barlow Condensed',Inter,sans-serif;font-weight:800;font-size:17px;letter-spacing:.4px;color:var(--ipl-tx3)}",
    ".ipl-tag{display:inline-block;border-radius:99px;padding:2px 10px;font-size:12px;font-weight:800;white-space:nowrap}",
    ".ipl-tag.atr{background:var(--ipl-rv);color:#fff}.ipl-tag.ok{background:var(--ipl-okbg);color:var(--ipl-ok)}",
    ".ipl-tag.fin{background:var(--ipl-bg3);color:var(--ipl-tx3)}.ipl-tag.tst{background:var(--ipl-atbg);color:var(--ipl-at);border:1px dashed var(--ipl-at)}",
    ".ipl-l1 .ipl-tag:last-child{margin-left:auto}",
    ".ipl-cli{font-size:19px;font-weight:800;line-height:1.2;overflow-wrap:anywhere}",
    ".ipl-tel{display:flex;gap:8px;flex-wrap:wrap;align-items:center;font-size:15px}",
    ".ipl-tel a{color:var(--ipl-az);font-weight:700}",
    "html[data-tema=escuro] .ipl-tel a{color:var(--teal,#79c8bf)}",
    ".ipl-dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:3px 10px;margin:0;font-size:14px}",
    ".ipl-dl dt{color:var(--ipl-tx3);font-weight:600}.ipl-dl dd{margin:0;overflow-wrap:anywhere}",
    ".ipl-ult{background:var(--ipl-bg2);border:1px solid var(--ipl-bd2);border-radius:10px;padding:9px 11px;font-size:14px;overflow-wrap:anywhere}",
    ".ipl-ult.nada{color:var(--ipl-rv);font-weight:700;background:var(--ipl-rvbg);border-color:transparent}",
    ".ipl-ult small{display:block;color:var(--ipl-tx3);font-size:12.5px;margin-top:2px}",
    ".ipl-acoes{display:flex;gap:8px;flex-wrap:wrap;margin-top:2px}.ipl-acoes .ipl-btn{flex:1 1 auto}",
    ".ipl-hist{border-top:1px dashed var(--ipl-bd);padding-top:8px;display:flex;flex-direction:column;gap:8px;font-size:14px}",
    ".ipl-hist .h{overflow-wrap:anywhere}.ipl-hist .h small{color:var(--ipl-tx3);display:block;font-size:12.5px}",
    ".ipl-vazio{grid-column:1/-1;background:var(--ipl-sup);border:1px dashed var(--ipl-bd);border-radius:12px;padding:26px 16px;text-align:center;color:var(--ipl-tx3);font-weight:600}",
    ".ipl-aviso{border-radius:10px;padding:12px 14px;font-size:15px;font-weight:600;background:var(--ipl-rvbg);color:var(--ipl-rv);margin-bottom:12px}",
    ".ipl-carr{padding:40px 10px;text-align:center;color:var(--ipl-tx3);font-weight:600}",
    ".ipl-fundo{position:fixed;inset:0;background:rgba(10,20,30,.55);z-index:90;display:flex;align-items:flex-start;justify-content:center;padding:5vh 12px;overflow-y:auto}",
    ".ipl-jan{background:var(--ipl-sup);color:var(--ipl-tx);border-radius:14px;box-shadow:0 18px 50px rgba(0,0,0,.3);width:min(520px,100%);padding:16px;min-width:0}",
    ".ipl-jan h2{font-family:'Barlow Condensed',Inter,sans-serif;font-size:22px;text-transform:uppercase;letter-spacing:.4px;margin:0 0 4px;color:var(--ipl-azE)}",
    "html[data-tema=escuro] .ipl-jan h2{color:var(--ipl-tx)}",
    ".ipl-jan .sub{color:var(--ipl-tx3);font-size:14px;margin-bottom:12px;overflow-wrap:anywhere}",
    ".ipl-form{display:flex;flex-direction:column;gap:12px}",
    ".ipl-form label{display:flex;flex-direction:column;gap:5px;font-weight:700;font-size:14px}",
    ".ipl-form textarea{min-height:96px;resize:vertical;width:100%}.ipl-form input,.ipl-form select{width:100%}",
    ".ipl-ops{display:flex;flex-wrap:wrap;gap:8px}",
    ".ipl-op{position:relative}.ipl-op input{position:absolute;opacity:0;width:1px;height:1px}",
    ".ipl-op span{display:inline-flex;align-items:center;min-height:44px;padding:0 14px;border:1px solid var(--ipl-bd);border-radius:10px;background:var(--ipl-bg2);font-weight:700;cursor:pointer}",
    ".ipl-op input:checked+span{background:var(--ipl-az);border-color:var(--ipl-az);color:#fff}",
    ".ipl-op input:focus-visible+span{outline:2px solid var(--ipl-vd);outline-offset:2px}",
    ".ipl-nota{font-size:13px;color:var(--ipl-tx3);font-weight:600}",
    ".ipl-erro{color:var(--ipl-rv);font-weight:700;font-size:14px}",
    ".ipl-rod{display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap;margin-top:4px}.ipl-rod .ipl-btn{flex:1 1 140px}",
    ".ipl-pessoas{display:flex;flex-direction:column;gap:6px}",
    ".ipl-pes{display:flex;gap:8px;align-items:center;justify-content:space-between;border:1px solid var(--ipl-bd2);border-radius:10px;padding:8px 10px;flex-wrap:wrap}",
    ".ipl-pes small{color:var(--ipl-tx3)}",
    ".ipl-grp{font-size:12px;font-weight:800;text-transform:uppercase;letter-spacing:.5px;color:var(--ipl-tx3);margin-top:6px}",
    "@media(max-width:600px){.ipl-imob{font-size:22px}.ipl-eu{margin-left:0;width:100%}.ipl-filtros select{flex:1 1 100%}.ipl-filtros .ipl-btn{flex:1 1 40%}.ipl-jan{padding:13px 12px}.ipl-fundo{padding:10px 8px}}"
  ].join("\n");
  function estilo() {
    if (document.getElementById("ipl-css")) return;
    var s = document.createElement("style"); s.id = "ipl-css"; s.textContent = CSS; document.head.appendChild(s);
  }

  /* ---------------- janela (modal) ---------------- */
  function janela(titulo, sub, corpo, salvarRot, aoSalvar) {
    var f = document.createElement("div");
    f.className = "ipl-fundo ipl";
    f.innerHTML = '<div class="ipl-jan" role="dialog" aria-modal="true" aria-label="' + esc(titulo) + '">' +
      "<h2>" + esc(titulo) + "</h2>" + (sub ? '<div class="sub">' + sub + "</div>" : "") +
      '<form class="ipl-form" novalidate>' + corpo + '<div class="ipl-erro" role="alert"></div>' +
      '<div class="ipl-rod"><button type="button" class="ipl-btn" data-x>' + (salvarRot ? "Cancelar" : "Fechar") + "</button>" +
      (salvarRot ? '<button type="submit" class="ipl-btn pri">' + esc(salvarRot) + "</button>" : "") + "</div></form></div>";
    var antes = document.activeElement;
    function fechar() { f.remove(); document.removeEventListener("keydown", tecla); try { antes && antes.focus(); } catch (e) {} }
    function tecla(e) { if (e.key === "Escape") fechar(); }
    document.addEventListener("keydown", tecla);
    f.addEventListener("click", function (e) { if (e.target === f || e.target.hasAttribute("data-x")) fechar(); });
    var form = f.querySelector("form"), erro = f.querySelector(".ipl-erro");
    form.addEventListener("submit", async function (e) {
      e.preventDefault();
      if (!aoSalvar) { fechar(); return; }
      var bt = form.querySelector("button[type=submit]");
      erro.textContent = ""; bt.disabled = true; var rot = bt.textContent; bt.textContent = "Gravando…";
      try { var ok = await aoSalvar(form, fechar); if (ok !== false) fechar(); }
      catch (x) { erro.textContent = x.message || String(x); }
      finally { bt.disabled = false; bt.textContent = rot; }
    });
    document.body.appendChild(f);
    var foco = form.querySelector("input:not([type=radio]),textarea,select,input[type=radio]") || form.querySelector("button");
    try { foco && foco.focus(); } catch (e) {}
    return { el: f, fechar: fechar, form: form, erro: erro };
  }
  function opcoes(nome, lista, rotulo) {
    return '<div class="ipl-ops" role="radiogroup">' + lista.map(function (v) {
      return '<label class="ipl-op"><input type="radio" name="' + nome + '" value="' + esc(v) + '"><span>' + esc(rotulo ? rotulo(v) : v) + "</span></label>";
    }).join("") + "</div>";
  }
  function marcado(form, nome) { var x = form.querySelector('input[name="' + nome + '"]:checked'); return x ? x.value : ""; }

  /* ---------------- o painel ---------------- */
  function Painel(el, codigo, opts) {
    this.el = el; this.codigo = codigo; this.opts = opts || {};
    this.d = null; this.skew = 0; this.filtro = "abertos"; this.busca = ""; this.fAt = ""; this.fImob = "";
    this.hist = {}; this.vivo = false; this.timer = null; this.debounce = null; this.canal = null;
    this.chaveQuem = "ipes_quem_" + codigo.slice(-10);
    /* 22/12/2026 (Felipe): ordem da lista. Padrão = mais recentes primeiro; dá para trocar (fica guardado no aparelho). */
    var o = ""; try { o = localStorage.getItem("ipes_ordem") || ""; } catch (e) {}
    this.ordem = (o === "antigos" || o === "atrasados") ? o : "recentes";
  }
  Painel.prototype.agora = function () { return Date.now() + this.skew; };
  Painel.prototype.pessoa = function (id) {
    var e = (this.d && this.d.equipe) || [];
    for (var i = 0; i < e.length; i++) if (e[i].id === id) return e[i];
    return null;
  };
  Painel.prototype.imobNome = function (id) {
    var m = (this.d && this.d.imobiliarias) || [];
    for (var i = 0; i < m.length; i++) if (m[i].id === id) return m[i].nome;
    return "";
  };
  Painel.prototype.horas = function (l) { return (this.agora() - Date.parse(l.ultimo_retorno_em || l.criado_em)) / 3600000; };
  Painel.prototype.quem = function () {
    var id = Number(localStorage.getItem(this.chaveQuem) || 0), p = this.pessoa(id);
    return p && p.ativo ? p : null;
  };
  Painel.prototype.podeSerQuem = function () {
    var imb = this.d.imobiliaria.id;
    return this.d.equipe.filter(function (p) { return p.ativo && p.imobiliaria_id === imb; });
  };

  Painel.prototype.carregar = async function (silencioso) {
    var self = this;
    if (!silencioso && !this.d) this.el.innerHTML = '<div class="ipl"><div class="ipl-carr">Carregando os leads…</div></div>';
    try {
      var d = await rpc("ipes_painel", { p_codigo: this.codigo });
      this.skew = Date.parse(d.agora) - Date.now();
      this.d = d;
      if (this.opts.aoCarregar) this.opts.aoCarregar(d);
      this.desenhar();
    } catch (e) {
      if (e.codigo === "LINK_INVALIDO") {
        this.parar();
        this.el.innerHTML = '<div class="ipl"><div class="ipl-aviso">' + esc(e.message) + "</div></div>";
        if (this.opts.aoLinkInvalido) this.opts.aoLinkInvalido();
        return;
      }
      if (!this.d) {
        this.el.innerHTML = '<div class="ipl"><div class="ipl-aviso">' + esc(e.message) + '</div><button class="ipl-btn" type="button">🔄 Tentar de novo</button></div>';
        this.el.querySelector("button").onclick = function () { self.carregar(); };
      }
    }
  };

  Painel.prototype.lista = function () {
    var self = this, d = this.d, b = norm(this.busca.trim());
    var ls = d.leads.filter(function (l) {
      if (self.fAt && String(l.atendente_id) !== self.fAt) return false;
      if (self.fImob && String(l.imobiliaria_id) !== self.fImob) return false;
      if (b) {
        var at = self.pessoa(l.atendente_id), gs = self.pessoa(l.gestor_id), nb = digitos(self.busca);
        var txt = norm([l.codigo, l.cliente_nome, at && at.nome, gs && gs.nome].join(" "));
        var porTel = nb.length >= 3 && digitos(l.cliente_telefone).indexOf(nb) >= 0;
        if (txt.indexOf(b) < 0 && !porTel) return false;
      }
      return true;
    });
    return ls;
  };

  Painel.prototype.desenhar = function () {
    var self = this, d = this.d, eu = this.quem(), veTudo = d.imobiliaria.ve_tudo;
    var base = this.lista();
    var abertos = base.filter(function (l) { return !l.finalizado; });
    var atr = abertos.filter(function (l) { return !l.pedido_fim && self.horas(l) > 24; });
    var peds = abertos.filter(function (l) { return l.pedido_fim; });
    var fins = base.filter(function (l) { return l.finalizado; });
    /* pesquisa do cliente (3 h): só a Morais recebe esses campos */
    var semCont = veTudo ? abertos.filter(function (l) { return l.pesq_contato === "nao"; }) : [];
    var semResp = veTudo ? abertos.filter(function (l) { return l.pesq_enviada_em && !l.pesq_respondida_em; }) : [];
    if (!veTudo && (this.filtro === "semcontato" || this.filtro === "semresp")) this.filtro = "abertos";
    var mostra = this.filtro === "atrasados" ? atr : this.filtro === "pedidos" ? peds : this.filtro === "finalizados" ? fins : this.filtro === "todos" ? base :
      this.filtro === "semcontato" ? semCont : this.filtro === "semresp" ? semResp : abertos;
    var ord = this.ordem;
    mostra = mostra.slice().sort(function (a, b) {
      if (a.finalizado !== b.finalizado) return a.finalizado ? 1 : -1;
      if (a.finalizado) {
        var fa = Date.parse(a.finalizado_em || a.criado_em || 0), fb = Date.parse(b.finalizado_em || b.criado_em || 0);
        return ord === "antigos" ? fa - fb : fb - fa;
      }
      if (ord === "atrasados") {   /* jeito antigo: quem está sem retorno há +24 h vem primeiro, o mais atrasado no topo */
        var ha_ = !a.pedido_fim && self.horas(a) > 24, hb = !b.pedido_fim && self.horas(b) > 24;
        if (ha_ !== hb) return ha_ ? -1 : 1;
        if (ha_) return self.horas(b) - self.horas(a);
      }
      return ord === "antigos" ? Date.parse(a.criado_em) - Date.parse(b.criado_em) : Date.parse(b.criado_em) - Date.parse(a.criado_em);
    });

    var atendentes = d.equipe.filter(function (p) { return d.leads.some(function (l) { return l.atendente_id === p.id; }); })
      .sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); });

    var foco = document.activeElement && document.activeElement.id && this.el.contains(document.activeElement) ? document.activeElement.id : "";
    var selIni = foco === "ipl-busca" ? document.activeElement.selectionStart : null;

    var h = '<div class="ipl">' +
      '<div class="ipl-topo"><div style="min-width:0"><div class="ipl-imob">' + esc(veTudo ? "Leads Ipês · todas as imobiliárias" : d.imobiliaria.nome) + "</div>" +
      '<div class="ipl-sub"><span class="ipl-vivo' + (this.vivo ? " on" : "") + '" title="' + (this.vivo ? "Atualiza sozinho na hora" : "Atualiza a cada 1 minuto") + '"></span>' +
      "Reserva dos Ipês · " + (this.vivo ? "ao vivo" : "atualiza a cada minuto") + "</div></div>" +
      '<div class="ipl-eu">' + (eu ? "Você: <b>" + esc(eu.nome) + '</b><button type="button" class="ipl-btn lnk" data-a="quem">trocar</button>'
        : '<button type="button" class="ipl-btn" data-a="quem">👤 Quem é você?</button>') + "</div></div>" +
      '<div class="ipl-chips" role="group" aria-label="Filtro">' +
      chip("abertos", "Abertos", abertos.length, "") + chip("atrasados", "Sem retorno +24 h", atr.length, "rv") +
      chip("pedidos", "Pedidos de finalização", peds.length, "pd") +
      (veTudo ? chip("semcontato", "Cliente sem contato", semCont.length, "rv") + chip("semresp", "Pesquisa sem resposta", semResp.length, "pd") : "") +
      chip("finalizados", "Finalizados", fins.length, "") + chip("todos", "Todos", base.length, "") + "</div>" +
      '<div class="ipl-filtros"><input type="search" id="ipl-busca" placeholder="Buscar cliente, código, telefone ou corretor" aria-label="Buscar" value="' + esc(this.busca) + '">' +
      (veTudo ? '<select id="ipl-fimob" aria-label="Imobiliária"><option value="">Todas as imobiliárias</option>' +
        d.imobiliarias.map(function (m) { return '<option value="' + m.id + '"' + (String(m.id) === self.fImob ? " selected" : "") + ">" + esc(m.nome) + "</option>"; }).join("") + "</select>" : "") +
      '<select id="ipl-fat" aria-label="Atendente"><option value="">Todos os atendentes</option>' +
      atendentes.map(function (p) { return '<option value="' + p.id + '"' + (String(p.id) === self.fAt ? " selected" : "") + ">" + esc(p.nome) + "</option>"; }).join("") + "</select>" +
      '<select id="ipl-ord" aria-label="Ordem da lista">' +
      [["recentes", "Mais recentes primeiro"], ["antigos", "Mais antigos primeiro"], ["atrasados", "Mais atrasados primeiro"]].map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === self.ordem ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select>" +
      '<button type="button" class="ipl-btn" data-a="equipe">👥 Equipe</button>' +
      '<button type="button" class="ipl-btn pri" data-a="cadastrar">＋ Cadastrar corretor</button></div>' +
      '<div class="ipl-lista">' + (mostra.length ? mostra.map(function (l) { return self.cartao(l); }).join("") :
        '<div class="ipl-vazio">' + (this.filtro === "atrasados" ? "Nenhum lead sem retorno há mais de 24 h. 👏" :
          this.filtro === "pedidos" ? "Nenhum pedido de finalização esperando a Morais." :
          this.filtro === "semcontato" ? "Nenhum cliente disse que está sem contato. 👏" :
          this.filtro === "semresp" ? "Nenhuma pesquisa esperando resposta do cliente." : "Nenhum lead aqui.") + "</div>") +
      "</div></div>";
    this.el.innerHTML = h;

    function chip(v, rot, n, cls) {
      return '<button type="button" class="ipl-chip ' + cls + '" data-f="' + v + '" aria-pressed="' + (self.filtro === v) + '">' + esc(rot) + " <b>" + n + "</b></button>";
    }
    if (foco) { var f = this.el.querySelector("#" + foco); if (f) { f.focus(); if (selIni != null) try { f.setSelectionRange(selIni, selIni); } catch (e) {} } }
  };

  Painel.prototype.cartao = function (l) {
    var at = this.pessoa(l.atendente_id), gs = this.pessoa(l.gestor_id), hrs = this.horas(l), atras = !l.finalizado && !l.pedido_fim && hrs > 24, ped = !l.finalizado && !!l.pedido_fim, veTudo = this.d.imobiliaria.ve_tudo;
    var ret = (l.historico || []).filter(function (x) { return x.tipo === "retorno" || x.tipo === "pedido_devolvido"; })[0];
    var sit = l.finalizado ? '<span class="ipl-tag fin">Finalizado</span>'
      : ped ? '<span class="ipl-tag ped">⏳ Aguardando a Morais finalizar</span>'
      : atras ? '<span class="ipl-tag atr">⚠ Sem retorno ' + esc(ha(hrs)) + "</span>"
        : '<span class="ipl-tag ok">' + (l.ultimo_retorno_em ? "Retorno " + esc(ha(hrs)) : "Chegou " + esc(ha(hrs))) + "</span>";
    var tel = fmtTel(l.cliente_telefone), wa = zap(l.cliente_telefone), dt = digitos(l.cliente_telefone);
    if (dt.length === 10 || dt.length === 11) dt = "55" + dt;
    var linhas = [];
    if (this.d.imobiliaria.ve_tudo) linhas.push(["Imobiliária", this.imobNome(l.imobiliaria_id)]);
    linhas.push(["Gestor", gs ? gs.nome : "—"]);
    linhas.push(["Atendente", at ? at.nome + (at.ativo ? "" : " (inativo)") : "—"]);
    linhas.push(["Chegou", quando(l.criado_em)]);
    if (l.visita) linhas.push(["Visita", l.visita]);
    if (l.dados_preenchidos) linhas.push(["Dados", l.dados_preenchidos]);
    if (l.origem) linhas.push(["Como chegou", l.origem]);
    if (l.observacoes) linhas.push(["Observações", l.observacoes]);
    var ult = l.finalizado
      ? '<div class="ipl-ult"><b>Finalizado: ' + esc(MOTIVO_ROT[l.motivo_final] || l.motivo_final || "") + "</b>" + (l.motivo_obs ? " — " + esc(l.motivo_obs) : "") +
        "<small>" + esc(quando(l.finalizado_em)) + "</small></div>"
      : ped ? '<div class="ipl-ult ped"><b>Pedido de finalização: ' + esc(MOTIVO_ROT[l.pedido_motivo] || l.pedido_motivo || "") + "</b>" + (l.pedido_obs ? " — " + esc(l.pedido_obs) : "") +
        "<small>" + esc(l.pedido_por || "") + " · " + esc(quando(l.pedido_em)) + " · a Morais confere e finaliza</small></div>"
      : ret ? '<div class="ipl-ult">' + (ret.tipo === "pedido_devolvido" ? "Pedido devolvido pela Morais" : "Último retorno: <b>" + esc(ret.status || "") + "</b>") + (ret.texto ? " — " + esc(ret.texto) : "") +
        "<small>" + esc(ret.quem || "") + " · " + esc(quando(ret.em)) + " · " + esc(ORIGEM_ROT[ret.origem] || "") + "</small></div>"
        : '<div class="ipl-ult nada">Ainda sem nenhum retorno</div>';
    /* pesquisa do cliente (só a Morais recebe os campos pesq_*) */
    var pesq = "";
    if (veTudo && l.pesq_enviada_em) {
      var sn = function (v) { return v === "sim" ? "Sim" : v === "nao" ? "Não" : v ? v : "—"; };
      if (!l.pesq_respondida_em) {
        pesq = '<div class="ipl-pesq pd"><b class="t">📋 Pesquisa do cliente: falta a resposta do cliente</b><small>Enviada ' + esc(quando(l.pesq_enviada_em)) + "</small></div>";
      } else if (l.pesq_contato === "nao") {
        pesq = '<div class="ipl-pesq rv"><b class="t">⚠ Cliente diz que ninguém entrou em contato (3 h)</b><small>Respondeu ' +
          esc(quando(l.pesq_respondida_em)) + (l.pesq_aviso_em ? " · corretor avisado no WhatsApp " + esc(quando(l.pesq_aviso_em)) : "") + "</small></div>";
      } else {
        pesq = '<div class="ipl-pesq"><b class="t">📋 Pesquisa do cliente</b>Corretor entrou em contato: <b>' + esc(sn(l.pesq_contato)) + "</b>" +
          "<br>Recebeu todas as orientações: <b>" + esc(sn(l.pesq_orientacoes)) + "</b>" +
          "<br>Já marcou a visita ao decorado: <b>" + esc(sn(l.pesq_visita)) + "</b>" +
          (l.pesq_porque ? "<br>Por que não marcou: " + esc(l.pesq_porque) : "") +
          (!l.pesq_orientacoes || !l.pesq_visita || (l.pesq_visita === "nao" && !l.pesq_porque) ? "<br><i>Parou no meio da pesquisa.</i>" : "") +
          "<small>Última resposta " + esc(quando(l.pesq_respondida_em)) + "</small></div>";
      }
    }
    var nh = (l.historico || []).length, aberto = !!this.hist[l.codigo];
    var c = esc(l.codigo), acoes;
    if (l.finalizado) acoes = veTudo ? '<button type="button" class="ipl-btn" data-a="reabrir" data-l="' + c + '">↩ Reabrir</button>' : "";
    else {
      acoes = '<button type="button" class="ipl-btn pri" data-a="retorno" data-l="' + c + '">💬 Dar retorno</button>' +
        '<button type="button" class="ipl-btn" data-a="trocar" data-l="' + c + '">🔁 Trocar atendente</button>';
      if (ped && veTudo) acoes += '<button type="button" class="ipl-btn pri" data-a="finalizar" data-l="' + c + '">✔ Confirmar finalização</button>' +
        '<button type="button" class="ipl-btn rv" data-a="devolver" data-l="' + c + '">↩ Devolver ao corretor</button>';
      else if (!ped) acoes += '<button type="button" class="ipl-btn" data-a="finalizar" data-l="' + c + '">✔ Finalizar</button>';
      if (veTudo) acoes += '<button type="button" class="ipl-btn" data-a="copiar" data-l="' + c + '">📋 Copiar dados</button>';
    }
    acoes += '<button type="button" class="ipl-btn lnk" data-a="hist" data-l="' + esc(l.codigo) + '" aria-expanded="' + aberto + '">' +
      (aberto ? "Esconder histórico" : "Histórico (" + nh + ")") + "</button>";
    return '<article class="ipl-card' + (atras ? " atr" : "") + (ped ? " ped" : "") + (l.finalizado ? " fin" : "") + '">' +
      '<div class="ipl-l1"><span class="ipl-cod">' + esc(l.codigo) + "</span>" + (l.teste ? '<span class="ipl-tag tst">TESTE</span>' : "") + sit + "</div>" +
      '<div class="ipl-cli">' + esc(l.cliente_nome || "Sem nome") + "</div>" +
      (tel ? '<div class="ipl-tel">📞 <a href="tel:+' + esc(dt) + '">' + esc(tel) + "</a>" +
        (wa ? '<a href="' + esc(wa) + '" target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>' : "") + "</div>" : "") +
      '<dl class="ipl-dl">' + linhas.map(function (x) { return "<dt>" + esc(x[0]) + "</dt><dd>" + esc(x[1]) + "</dd>"; }).join("") + "</dl>" +
      ult + pesq + '<div class="ipl-acoes">' + acoes + "</div>" +
      (aberto ? '<div class="ipl-hist">' + (nh ? l.historico.map(function (x) {
        var st = /^(finalizado|pedido_)/.test(x.tipo) ? (MOTIVO_ROT[x.status] || x.status) : x.status;
        return '<div class="h"><b>' + esc(TIPO_ROT[x.tipo] || x.tipo) + (st ? ": " + esc(st) : "") + "</b>" + (x.texto ? " — " + esc(x.texto) : "") +
          "<small>" + esc(x.quem || "") + " · " + esc(quando(x.em)) + " · " + esc(ORIGEM_ROT[x.origem] || "") + "</small></div>";
      }).join("") : '<div class="h">Nada ainda.</div>') + "</div>" : "") +
      "</article>";
  };

  Painel.prototype.lead = function (cod) {
    for (var i = 0; i < this.d.leads.length; i++) if (this.d.leads[i].codigo === cod) return this.d.leads[i];
    return null;
  };

  /* pede "quem é você" antes de gravar; devolve a pessoa (ou null se cancelou) */
  Painel.prototype.exigirQuem = function () {
    var self = this, eu = this.quem();
    if (eu) return Promise.resolve(eu);
    return new Promise(function (ok) {
      self.escolherQuem(function (p) { ok(p); }, function () { ok(null); });
    });
  };
  Painel.prototype.escolherQuem = function (depois, cancelou) {
    var self = this, gente = this.podeSerQuem().sort(function (a, b) { return a.nome.localeCompare(b.nome, "pt-BR"); });
    var escolheu = false;
    var j = janela("Quem é você?", "Fica guardado neste aparelho. Seu nome vai junto com o que você gravar.",
      gente.length ? opcoes("quem", gente.map(function (p) { return String(p.id); }), function (id) {
        var p = self.pessoa(Number(id)); return p.nome + (p.papel === "gestor" ? " (gestor)" : "");
      }) : '<div class="ipl-nota">Ninguém ativo na equipe desta imobiliária. Cadastre um corretor primeiro.</div>',
      gente.length ? "Sou eu" : "", function (form) {
        var id = marcado(form, "quem");
        if (!id) throw new Error("Toque no seu nome.");
        localStorage.setItem(self.chaveQuem, id); escolheu = true;
        self.desenhar();
        if (depois) depois(self.pessoa(Number(id)));
      });
    var eu = this.quem(); if (eu) { var r = j.form.querySelector('input[value="' + eu.id + '"]'); if (r) r.checked = true; }
    var fecharOrig = j.el.remove.bind(j.el);
    j.el.remove = function () { fecharOrig(); if (!escolheu && cancelou) cancelou(); };
  };

  Painel.prototype.depoisDeGravar = async function (msg) {
    await this.carregar(true);
    if (this.opts.toast) this.opts.toast(msg);
  };

  Painel.prototype.acao = async function (a, cod) {
    var self = this, d = this.d;
    if (a === "quem") { this.escolherQuem(); return; }
    if (a === "hist") { this.hist[cod] = !this.hist[cod]; this.desenhar(); return; }
    if (a === "equipe") { this.verEquipe(); return; }
    if (a === "copiar") { var lc = this.lead(cod); if (lc) this.mensagemCopiar(lc, null); return; }
    var eu = await this.exigirQuem(); if (!eu) return;
    var l = cod ? this.lead(cod) : null;
    var sub = l ? esc(l.codigo) + " · <b>" + esc(l.cliente_nome || "Sem nome") + "</b>" : "";

    if (a === "retorno") {
      janela("Dar retorno", sub, "<div><b>Como está?</b></div>" + opcoes("st", d.status) +
        '<label>O que aconteceu?<textarea name="tx" maxlength="1000" placeholder="Ex.: liguei, ele vem visitar sábado às 10h"></textarea></label>',
        "Gravar retorno", async function (form) {
          var st = marcado(form, "st"), tx = form.tx.value.trim();
          if (!st) throw new Error(ERROS.STATUS_INVALIDO); if (!tx) throw new Error(ERROS.TEXTO_VAZIO);
          await rpc("ipes_dar_retorno", { p_codigo: self.codigo, p_lead: l.codigo, p_quem_id: eu.id, p_status: st, p_texto: tx });
          self.depoisDeGravar("Retorno gravado.");
        });
    } else if (a === "trocar") {
      /* Morais (ve_tudo): pode passar para alguém de OUTRA imobiliária; depois mostra a mensagem pronta para copiar */
      var atual = l.atendente_id, todas = d.imobiliaria.ve_tudo;
      var gente = d.equipe.filter(function (p) { return p.ativo && p.id !== atual && (todas || p.imobiliaria_id === l.imobiliaria_id); })
        .sort(function (x, y) {
          var ox = x.imobiliaria_id === l.imobiliaria_id ? 0 : 1, oy = y.imobiliaria_id === l.imobiliaria_id ? 0 : 1;
          return (ox - oy) || self.imobNome(x.imobiliaria_id).localeCompare(self.imobNome(y.imobiliaria_id), "pt-BR") || x.nome.localeCompare(y.nome, "pt-BR");
        });
      var atp = this.pessoa(atual);
      janela("Trocar atendente", sub + "<br>Hoje com: <b>" + esc(atp ? atp.nome : "—") + "</b>" + (todas ? " (" + esc(self.imobNome(l.imobiliaria_id)) + ")" : ""),
        gente.length ? '<label>Passar para<select name="at"><option value="">Escolha…</option>' + gente.map(function (p) {
          return '<option value="' + p.id + '">' + esc(p.nome) + (p.papel === "gestor" ? " (gestor)" : "") +
            (todas ? " — " + esc(self.imobNome(p.imobiliaria_id)) : "") + "</option>";
        }).join("") + "</select></label>" +
          (todas ? '<div class="ipl-nota">Escolhendo alguém de outra imobiliária, o lead muda de imobiliária e sai do painel da antiga. Depois aparece a mensagem pronta para você copiar e mandar no WhatsApp do corretor.</div>'
            : '<div class="ipl-nota">⚠ O novo atendente não recebe mensagem automática: avise ele.</div>')
          : '<div class="ipl-nota">Não há outra pessoa ativa nesta imobiliária. Cadastre um corretor primeiro.</div>',
        gente.length ? "Trocar" : "", async function (form) {
          var id = Number(form.at.value); if (!id) throw new Error("Escolha para quem passar.");
          var r = await rpc("ipes_trocar_atendente", { p_codigo: self.codigo, p_lead: l.codigo, p_atendente_id: id, p_quem_id: eu.id });
          self.depoisDeGravar(r && r.mudou_imobiliaria ? "Lead passado para " + (r.imobiliaria || "outra imobiliária") + "." : "Atendente trocado.");
          if (todas) setTimeout(function () { self.mensagemCopiar(l, self.pessoa(id)); }, 50);
        });
    } else if (a === "finalizar") {
      var morais = d.imobiliaria.ve_tudo, temPed = !!l.pedido_fim;
      var jf = janela(morais ? (temPed ? "Confirmar finalização" : "Finalizar lead") : "Pedir finalização", sub +
        (temPed ? "<br>Pedido de <b>" + esc(l.pedido_por || "") + "</b>: " + esc(MOTIVO_ROT[l.pedido_motivo] || l.pedido_motivo || "") +
          (l.pedido_obs ? " — " + esc(l.pedido_obs) : "") : ""),
        (morais ? "" : '<div class="ipl-nota">O lead não fecha na hora: vai para a Morais, que confere o motivo e finaliza. Até lá ele continua na sua lista.</div>') +
        "<div><b>Motivo</b></div>" + opcoes("mt", d.motivos, function (m) { return MOTIVO_ROT[m] || m; }) +
        '<label>Por quê? <span class="ipl-nota">(obrigatório)</span><textarea name="ob" maxlength="500" placeholder="Ex.: falei com ele, comprou na planta em outro condomínio"></textarea></label>',
        morais ? "Finalizar" : "Enviar para a Morais", async function (form) {
          var mt = marcado(form, "mt"), ob = form.ob.value.trim();
          if (!mt) throw new Error(ERROS.MOTIVO_INVALIDO); if (ob.length < 2) throw new Error(ERROS.OBS_OBRIGATORIA);
          var r = await rpc("ipes_finalizar_lead", { p_codigo: self.codigo, p_lead: l.codigo, p_motivo: mt, p_obs: ob, p_quem_id: eu.id });
          self.depoisDeGravar(r && r.pedido ? "Pedido enviado. A Morais confere e finaliza." : "Lead finalizado.");
        });
      if (temPed) {
        var rm = jf.form.querySelector('input[name="mt"][value="' + String(l.pedido_motivo || "").replace(/"/g, "") + '"]');
        if (rm) rm.checked = true;
        jf.form.ob.value = l.pedido_obs || "";
      }
    } else if (a === "devolver") {
      janela("Devolver ao corretor", sub + "<br>Pedido de <b>" + esc(l.pedido_por || "") + "</b>: " + esc(MOTIVO_ROT[l.pedido_motivo] || l.pedido_motivo || "") +
        (l.pedido_obs ? " — " + esc(l.pedido_obs) : ""),
        '<div class="ipl-nota">O lead continua aberto com o corretor e a contagem de 24 h recomeça. O corretor vê o porquê no histórico.</div>' +
        '<label>Por quê? <span class="ipl-nota">(obrigatório)</span><textarea name="ob" maxlength="500" placeholder="Ex.: ligar de novo, ele pediu contato em janeiro"></textarea></label>',
        "Devolver", async function (form) {
          var ob = form.ob.value.trim(); if (ob.length < 2) throw new Error(ERROS.OBS_OBRIGATORIA);
          await rpc("ipes_devolver_pedido", { p_codigo: self.codigo, p_lead: l.codigo, p_obs: ob, p_quem_id: eu.id });
          self.depoisDeGravar("Pedido devolvido ao corretor.");
        });
    } else if (a === "reabrir") {
      janela("Reabrir lead", sub, '<div class="ipl-nota">O lead volta para a lista de abertos.</div>', "Reabrir", async function () {
        await rpc("ipes_reabrir_lead", { p_codigo: self.codigo, p_lead: l.codigo, p_quem_id: eu.id });
        self.depoisDeGravar("Lead reaberto.");
      });
    } else if (a === "cadastrar") {
      var gestores = d.equipe.filter(function (p) { return p.ativo && p.papel === "gestor" && (d.imobiliaria.ve_tudo || p.imobiliaria_id === d.imobiliaria.id); })
        .sort(function (x, y) { return (self.imobNome(x.imobiliaria_id) + x.nome).localeCompare(self.imobNome(y.imobiliaria_id) + y.nome, "pt-BR"); });
      var euGestor = gestores.filter(function (g) { return g.id === eu.id; })[0];
      janela("Cadastrar corretor", "Entra como atendente, na imobiliária do gestor escolhido.",
        '<label>Nome<input name="nm" maxlength="80" autocomplete="off"></label>' +
        '<label>WhatsApp (com DDD)<input name="wa" type="tel" inputmode="tel" placeholder="62 98888-7777" autocomplete="off"></label>' +
        '<label>Gestor<select name="gs"><option value="">Escolha…</option>' + gestores.map(function (g) {
          return '<option value="' + g.id + '"' + (euGestor && g.id === euGestor.id ? " selected" : "") + ">" + esc(g.nome) + (d.imobiliaria.ve_tudo ? " · " + esc(self.imobNome(g.imobiliaria_id)) : "") + "</option>";
        }).join("") + "</select></label>",
        "Cadastrar", async function (form) {
          var nm = form.nm.value.trim(), wa = digitos(form.wa.value), gs = Number(form.gs.value);
          if (!nm) throw new Error(ERROS.NOME_VAZIO);
          if (wa.length < 10 || wa.length > 13) throw new Error(ERROS.WHATSAPP_INVALIDO);
          if (!gs) throw new Error(ERROS.GESTOR_INVALIDO);
          await rpc("ipes_cadastrar_corretor", { p_codigo: self.codigo, p_nome: nm, p_whatsapp: wa, p_gestor_id: gs, p_quem_id: eu.id });
          self.depoisDeGravar(nm + " cadastrado.");
        });
    }
  };

  /* mensagem do lead (mesmo formato do aviso automático ao corretor), pronta para copiar */
  Painel.prototype.mensagemCopiar = function (l, p) {
    var tel = fmtTel(l.cliente_telefone) || l.cliente_telefone || "não informou";
    var txt = "Novo lead do Reserva dos Ipês 🏡\n\n" +
      "Cliente: " + (l.cliente_nome || "não informou") + "\n" +
      "Telefone: " + tel + "\n" +
      (l.dados_preenchidos ? "Dados: " + l.dados_preenchidos + "\n" : "") +
      "Visita: " + (l.visita || "não marcou") + "\n" +
      "Código do lead: " + l.codigo + "\n\n" +
      "Para atualizar o andamento, mande #diário aqui.";
    var para = p ? esc(p.nome) + (p.whatsapp ? " · " + esc(fmtTel(p.whatsapp)) : "") : "";
    var j = janela("Mensagem para o corretor", (para ? "Para: <b>" + para + "</b><br>" : "") + "Copie e mande no WhatsApp do corretor.",
      '<textarea class="ipl-copia" name="msg" rows="10" style="min-height:230px" readonly>' + esc(txt) + "</textarea>", "📋 Copiar", async function (form) {
        var ok = false;
        try { await navigator.clipboard.writeText(txt); ok = true; } catch (e) {
          try { form.msg.focus(); form.msg.select(); ok = document.execCommand("copy"); } catch (e2) {}
        }
        if (!ok) throw new Error("Não consegui copiar sozinho: selecione o texto e copie.");
        var bt = form.querySelector("button[type=submit]");
        setTimeout(function () { bt.textContent = "✔ Copiada"; }, 0);
        return false;
      });
    return j;
  };

  Painel.prototype.verEquipe = function () {
    var self = this, d = this.d;
    var grupos = d.imobiliaria.ve_tudo ? d.imobiliarias : [d.imobiliaria];
    var h = grupos.map(function (m) {
      var gente = d.equipe.filter(function (p) { return p.imobiliaria_id === m.id; })
        .sort(function (a, b) { return (a.ativo === b.ativo ? 0 : a.ativo ? -1 : 1) || (a.papel === b.papel ? 0 : a.papel === "gestor" ? -1 : 1) || a.nome.localeCompare(b.nome, "pt-BR"); });
      if (!gente.length) return "";
      return '<div class="ipl-grp">' + esc(m.nome) + '</div><div class="ipl-pessoas">' + gente.map(function (p) {
        var g = p.gestor_id ? self.pessoa(p.gestor_id) : null;
        return '<div class="ipl-pes"><span><b>' + esc(p.nome) + "</b> <small>" + (p.papel === "gestor" ? "gestor" : "atendente" + (g ? " de " + esc(g.nome) : "")) +
          (p.ativo ? "" : " · inativo") + "</small></span><small>" + esc(fmtTel(p.whatsapp)) + "</small></div>";
      }).join("") + "</div>";
    }).join("");
    janela("Equipe", "Quem está cadastrado. Para tirar alguém, fale com a Morais.", h || '<div class="ipl-nota">Ninguém cadastrado.</div>', "", null);
  };

  Painel.prototype.ligar = function () {
    var self = this;
    this.el.addEventListener("click", function (e) {
      var f = e.target.closest("[data-f]"); if (f && self.el.contains(f)) { self.filtro = f.getAttribute("data-f"); self.desenhar(); return; }
      var b = e.target.closest("[data-a]"); if (b && self.el.contains(b)) self.acao(b.getAttribute("data-a"), b.getAttribute("data-l"));
    });
    this.el.addEventListener("input", function (e) {
      if (e.target.id === "ipl-busca") { self.busca = e.target.value; clearTimeout(self._bt); self._bt = setTimeout(function () { self.desenhar(); }, 200); }
    });
    this.el.addEventListener("change", function (e) {
      if (e.target.id === "ipl-fat") { self.fAt = e.target.value; self.desenhar(); }
      if (e.target.id === "ipl-fimob") { self.fImob = e.target.value; self.desenhar(); }
      if (e.target.id === "ipl-ord") {
        self.ordem = e.target.value; try { localStorage.setItem("ipes_ordem", self.ordem); } catch (x) {}
        self.desenhar();
      }
    });
    /* sem aviso ao vivo: relê a cada 60 s; e o "há X h" anda sozinho */
    this.timer = setInterval(function () {
      if (document.hidden) return;
      if (!self.vivo) self.carregar(true); else if (self.d) self.desenhar();
    }, 60000);
    this._vis = function () { if (!document.hidden && self.d) self.carregar(true); };
    document.addEventListener("visibilitychange", this._vis);
    this.aoVivo();
  };
  Painel.prototype.aoVivo = function () {
    var self = this;
    function liga() {
      try {
        var sb = window.supabase.createClient(SB_URL, SB_ANON, { auth: { persistSession: false, autoRefreshToken: false } });
        self.canal = sb.channel("ipes").on("broadcast", { event: "mudou" }, function () {
          clearTimeout(self.debounce);
          self.debounce = setTimeout(function () { self.carregar(true); }, 700);
        }).subscribe(function (st) {
          var v = st === "SUBSCRIBED"; if (v !== self.vivo) { self.vivo = v; if (self.d) self.desenhar(); }
        });
      } catch (e) { self.vivo = false; }
    }
    if (window.supabase && window.supabase.createClient) return liga();
    var s = document.createElement("script"); s.src = SB_JS; s.async = true; s.onload = liga; document.head.appendChild(s);
  };
  Painel.prototype.parar = function () {
    clearInterval(this.timer);
    if (this._vis) document.removeEventListener("visibilitychange", this._vis);
    try { this.canal && this.canal.unsubscribe(); } catch (e) {}
  };

  /* código do link: o "c" de um endereço colado, ou o próprio código (só letras a-f e números) */
  function codigoDe(txt) {
    var s = String(txt || "").trim(), m = s.match(/[?&]c=([a-f0-9]+)/i);
    var c = (m ? m[1] : s).replace(/[^a-f0-9]/gi, "").toLowerCase();
    return c.length >= 24 ? c : "";
  }

  window.IpesPainel = {
    montar: function (el, codigo, opts) {
      estilo();
      var p = new Painel(el, codigo, opts);
      p.ligar(); p.carregar();
      return p;
    },
    codigoDe: codigoDe,
    testar: async function (codigo) { return rpc("ipes_painel", { p_codigo: codigo }); }
  };
})();
