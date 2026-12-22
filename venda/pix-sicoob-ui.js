/* Pix DINÂMICO do Sicoob na proposta do condomínio (pedido do Morais, 18/12/2026; PORTAL-API 0210, src/pix_sicoob.js).
   Na Decisão da proposta RESERVADA: "Gerar Pix para Reserva" / "Gerar Pix para Sinal" com o valor digitado. O servidor cria a
   cobrança no Sicoob e devolve o copia e cola; aqui só desenha o QR (venda/qrcode.js) e a lista das cobranças, que mostra
   "Recebido" quando o Sicoob confirma (webhook ou relógio do servidor). Enquanto há cobrança aberta e a janela está aberta,
   relê a lista do banco a cada 15 s (não vai ao Sicoob).
   Sem o Sicoob configurado no servidor, a lista volta configurado:false e nada aparece. */
(function (raiz) {
  "use strict";
  var ESTILO = ".pxd{margin-top:14px;border:1.5px solid var(--border);border-radius:10px;padding:12px 14px;background:var(--bg2);min-width:0}" +
    ".pxd h4{margin:0 0 8px;font-size:13px;color:var(--azul-esc)}html[data-tema=escuro] .pxd h4{color:var(--teal)}" +
    ".pxd-bts{display:flex;gap:9px;flex-wrap:wrap}.pxd-bts .bt{background:#00A091;color:#fff}.pxd-bts .bt.on{outline:3px solid var(--azul);outline-offset:2px}" +
    ".pxd-form{display:flex;gap:9px;flex-wrap:wrap;align-items:flex-end;margin-top:10px}.pxd-form label{display:flex;flex-direction:column;gap:4px;font-size:11px;font-weight:700;color:var(--text3);text-transform:uppercase;letter-spacing:.4px}" +
    ".pxd-form input,.pxd-form select{font:inherit;font-size:14px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--sup);color:var(--text);width:150px;max-width:100%}" +
    ".pxd-qr{display:flex;gap:14px;flex-wrap:wrap;align-items:flex-start;margin-top:12px}.pxd-qr .img{width:200px;max-width:100%;background:#fff;border-radius:8px;padding:4px}.pxd-qr .img svg{width:100%;height:auto;display:block}" +
    ".pxd-qr .cc{flex:1 1 220px;min-width:0;display:flex;flex-direction:column;gap:8px}.pxd-qr .cc input{font:inherit;font-size:12px;padding:8px 10px;border:1px solid var(--border);border-radius:6px;background:var(--sup);color:var(--text);width:100%;min-width:0}" +
    ".pxd-lista{margin-top:12px;display:flex;flex-direction:column;gap:6px}.pxd-it{display:flex;gap:8px;flex-wrap:wrap;align-items:center;justify-content:space-between;border-top:1px solid var(--border);padding-top:6px;font-size:13px}" +
    ".pxd-it small{color:var(--text3);font-size:12px}.pxd-st{font-size:11px;font-weight:800;border-radius:20px;padding:3px 9px;white-space:nowrap}" +
    ".pxd-st.ok{background:#D5F5E3;color:#1E8449}.pxd-st.ab{background:#FEF5E7;color:#B7791F}.pxd-st.fim{background:var(--bg3);color:var(--text3)}" +
    ".pxd-it .bt{font-size:12px;padding:6px 10px}.pxd-nota{font-size:12px;color:var(--text3);margin-top:8px}" +
    "#pxd-aviso:empty{display:none}.pxd .sim-aviso{font-size:13px;padding:8px 10px;border-radius:8px}.pxd .sim-aviso.ok{background:#E8F6EE;color:#1a6b40}.pxd .sim-aviso.err{background:#FBE1E1;color:#a12a2a}" +
    "@media (max-width:600px){.pxd .bt{min-height:44px}.pxd-form input,.pxd-form select{font-size:16px;min-height:44px;width:100%}.pxd-form label{flex:1 1 100%}.pxd-qr .img{width:220px;margin:0 auto}}";
  var estado = {};   // por proposta: {tipo, gerado, timer}
  function estilo() { if (document.getElementById("pxd-css")) return; var s = document.createElement("style"); s.id = "pxd-css"; s.textContent = ESTILO; document.head.appendChild(s); }
  function e(s) { return typeof esc === "function" ? esc(String(s == null ? "" : s)) : String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return "&#" + c.charCodeAt(0) + ";"; }); }
  function brl(v) { return Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function moeda(s) { s = String(s || "").replace(/[^\d,.-]/g, ""); if (s.indexOf(",") >= 0) s = s.replace(/\./g, "").replace(",", "."); var n = Number(s); return isFinite(n) ? Math.round(n * 100) / 100 : NaN; }
  function quando(x) { return x ? new Date(x).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""; }
  function qr(txt) { if (typeof qrcode !== "function") return ""; var q = qrcode(0, "M"); q.addData(txt); q.make(); return q.createSvgTag({ cellSize: 6, margin: 3, scalable: true }); }
  var ERROS = { SICOOB_DESLIGADO: "o Pix do Sicoob ainda não está ligado no portal", NAO_RESERVADA: "reserve a proposta antes de gerar o Pix",
    VALOR_INVALIDO: "digite um valor entre R$ 1,00 e R$ 5.000.000,00", MODO_TESTE: "o perfil TESTES não gera Pix", PROPOSTA_FORA_DO_BANCO: "esta proposta não está no banco da reserva",
    SEM_PERMISSAO: "sem permissão", REDE: "sem conexão" };
  function erroTxt(r) { return (r && (r.mensagem || ERROS[r.erro] || r.erro)) || ERROS.REDE; }
  function situacao(c) {
    if (c.status === "CONCLUIDA") return '<span class="pxd-st ok">✓ Recebido' + (c.pago_valor ? " R$ " + e(brl(c.pago_valor)) : "") + "</span>";
    if (c.status !== "ATIVA") return '<span class="pxd-st fim">Cancelada</span>';
    if (c.expira_em && new Date(c.expira_em).getTime() < Date.now()) return '<span class="pxd-st fim">Venceu</span>';
    return '<span class="pxd-st ab">Aguardando pagamento</span>';
  }
  // baixa no Mais Controle (PORTAL-API 0259): x.mc só vem quando o portal já pediu a baixa ao robô
  var MOTIVOS = { PARECE_BAIXADO_A_MAO: "parece que já foi baixado à mão", HA_BAIXA_A_MAO: "a parcela de sinal já tem baixa feita à mão",
    VALOR_MAIOR_QUE_A_PARCELA: "o valor é maior que o que falta na parcela", SEM_PARCELA_DE_SINAL: "a venda não tem parcela de sinal",
    SINAL_JA_QUITADO: "o sinal já está quitado", CONTA_DO_PIX_NAO_ACHADA: "não achei a conta do Pix no Mais Controle",
    TENTATIVA_ANTERIOR: "uma tentativa anterior não confirmou", NAO_CONFIRMOU: "o Mais Controle não confirmou", ERP_RECUSOU: "o Mais Controle recusou",
    RECEBIDO_SEM_RECIBO: "a parcela tem valor recebido sem recibo", ROBO_FALHOU: "o robô falhou" };
  function baixaMc(x) {
    var m = x && x.mc; if (!m) return "";
    var t = m.situacao === "BAIXADO" || m.situacao === "JA_BAIXADO" ? "✓ baixa dada"
      : m.situacao === "AGUARDANDO" ? "baixa pedida ao robô, aguardando"
      : m.situacao === "PREVIA" ? "só conferido (a baixa está desligada no servidor): dê a baixa à mão"
      : "confira e dê a baixa à mão" + (MOTIVOS[m.codigo] ? " (" + MOTIVOS[m.codigo] + ")" : "");
    return '<br><small class="pxd-mc">Mais Controle: ' + e(t) + "</small>";
  }
  function aberta(c) { return c.status === "ATIVA" && !(c.expira_em && new Date(c.expira_em).getTime() < Date.now()); }

  // validade do QR: o padrão vem da conta (Ajustes › Contas); dá para trocar na hora
  var VALIDADES = [[1, "1 hora"], [2, "2 horas"], [6, "6 horas"], [12, "12 horas"], [24, "24 horas"], [48, "2 dias"], [72, "3 dias"], [120, "5 dias"], [168, "7 dias"]];
  function opcoesValidade(pad) { return VALIDADES.map(function (v) { return '<option value="' + v[0] + '"' + (v[0] === Number(pad) ? " selected" : "") + ">" + v[1] + "</option>"; }).join(""); }
  function botoesProposta(p, o) {
    if (!p || !p.id) return "";
    if (o && o.sempre) (estado[p.id] || (estado[p.id] = {})).sempre = true;   // cartão da venda: lista mesmo depois da reserva
    setTimeout(function () { carregar(p.id); }, 0);
    return '<div class="pxd" id="prop-pixdin" data-pid="' + e(p.id) + '" hidden></div>';
  }
  function caixa(pid) { var c = document.getElementById("prop-pixdin"); return c && c.dataset.pid === pid ? c : null; }

  async function carregar(pid) {
    var c = caixa(pid); if (!c) return;
    estilo();
    var r = null;
    try { r = await chamar({ action: "pixDinLista", pageId: pid }, 20000); } catch (x) { r = null; }
    c = caixa(pid); if (!c) return;
    var st = estado[pid] || (estado[pid] = {});
    var podeGerar = !!(r && r.ok && r.configurado && r.reservada);
    if (r && r.ok) { st.lista = r.cobrancas || []; if (typeof raiz.__pxdAoCarregar === "function") try { raiz.__pxdAoCarregar(pid, st.lista); } catch (x) {} }
    if (!podeGerar && !(st.sempre && r && r.ok && (r.cobrancas || []).length)) { c.hidden = true; c.innerHTML = ""; return; }
    st.info = { unidade: r.unidade || "", comprador: r.comprador || "", conta: r.conta || "" };
    // ambiente de teste (simulacoes.html?teste=1, venda/ambiente-teste.js): Pix simulado por padrão; real só de R$ 1 a R$ 10
    st.teste = !!r.teste; st.contaReal = !!r.contaReal; st.tetoReal = Number(r.tetoReal) || 10;
    var lista = r.cobrancas || [];
    c.hidden = false;
    c.innerHTML = "<h4>Pix pelo Sicoob" + (r.teste ? " — AMBIENTE DE TESTE" : r.ambiente === "sandbox" ? " (TESTE — sandbox)" : "") + "</h4>" +
      (podeGerar ? '<div class="pxd-bts"><button type="button" class="bt' + (st.tipo === "RESERVA" ? " on" : "") + '" data-pxd="RESERVA">Gerar Pix para Reserva</button>' +
      '<button type="button" class="bt' + (st.tipo === "SINAL" ? " on" : "") + '" data-pxd="SINAL">Gerar Pix para Sinal</button></div>' : "") +
      (st.tipo && podeGerar ? '<div class="pxd-form"><label>Valor ' + (st.tipo === "SINAL" ? "do sinal" : "da reserva") + ' (R$)<input id="pxd-valor" inputmode="decimal" placeholder="0,00" value="' + e(st.valor || "") + '"></label>' +
        '<label>Vale por<select id="pxd-prazo">' + opcoesValidade(r.validadeH || 24) + '</select></label>' +
        (r.teste ? '<label>Pix<select id="pxd-modo"><option value="sim">Simulado (sem banco)</option><option value="real"' + (r.contaReal ? "" : " disabled") +
          '>Real, de R$ 1 a R$ ' + e(st.tetoReal) + (r.contaReal ? "" : " (conta não cadastrada)") + "</option></select></label>" : "") +
        '<button type="button" class="bt az" data-pxd-gerar="1">Gerar QR Code</button></div>' : "") +
      '<div id="pxd-aviso" class="sim-aviso" style="margin-top:8px"></div>' +
      '<div id="pxd-qr"></div>' +
      (lista.length ? '<div class="pxd-lista">' + lista.map(function (x) {
        return '<div class="pxd-it"><div><b>' + (x.tipo === "SINAL" ? "Sinal" : "Reserva") + " · R$ " + e(brl(x.valor)) + "</b><br><small>gerado " + e(quando(x.criado_em)) + " por " + e(x.criado_por) +
          (x.status === "CONCLUIDA" && x.pago_em ? " · pago " + e(quando(x.pago_em)) + (x.pagador_nome ? " por " + e(x.pagador_nome) : "") : "") +
          '<br><small style="word-break:break-all">Identificador no extrato: ' + e(x.txid) + "</small></small>" + baixaMc(x) + "</div>" +
          '<div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">' + situacao(x) +
          (aberta(x) ? '<button type="button" class="bt ghost" data-pxd-ver="' + e(x.txid) + '">Ver QR</button>' + (x.ambiente === "sandbox"
            ? '<button type="button" class="bt ghost" data-pxd-simpag="' + e(x.txid) + '">Simular pagamento</button>'
            : '<button type="button" class="bt ghost" data-pxd-conf="' + e(x.txid) + '">Conferir agora</button>') : "") + "</div></div>";
      }).join("") + "</div>" : "") +
      '<div class="pxd-nota">O QR é do Sicoob, com o valor e a unidade. O comprovante e o extrato do Sicoob mostram o "Identificador" (empreendimento, Reserva/Sinal, unidade e comprador), que é o mesmo daqui. Quando o cliente paga, aparece "Recebido" aqui sozinho (em segundos pelo aviso do banco, ou em até 5 min pela conferência do servidor).</div>';
    var prazo = document.getElementById("pxd-prazo"); if (prazo && st.prazo) prazo.value = st.prazo;
    c.onclick = function (ev) { clique(pid, ev, lista); };
    if (st.gerado) mostrarQr(pid, st.gerado);
    // relê enquanto houver cobrança aberta e a janela estiver aberta
    clearTimeout(st.timer);
    if (lista.some(aberta)) st.timer = setTimeout(function () { if (caixa(pid)) carregar(pid); }, 15000);
  }

  async function clique(pid, ev, lista) {
    var st = estado[pid] || (estado[pid] = {}), b;
    if ((b = ev.target.closest("[data-pxd]"))) { st.tipo = st.tipo === b.dataset.pxd ? "" : b.dataset.pxd; st.gerado = null; carregar(pid); return; }
    if ((b = ev.target.closest("[data-pxd-ver]"))) { var x = lista.filter(function (y) { return y.txid === b.dataset.pxdVer; })[0]; if (x) { st.gerado = { valor: x.valor, tipo: x.tipo, copiaCola: x.copia_cola, txid: x.txid, expiraEm: x.expira_em }; mostrarQr(pid, st.gerado); } return; }
    if ((b = ev.target.closest("[data-pxd-copiar]"))) {
      var i = document.getElementById("pxd-cc"); if (!i) return;
      try { await navigator.clipboard.writeText(i.value); b.textContent = "Copiado ✓"; } catch (x) { i.select(); document.execCommand("copy"); b.textContent = "Copiado ✓"; }
      setTimeout(function () { b.textContent = "Copiar código"; }, 2000); return;
    }
    var av = document.getElementById("pxd-aviso");
    if ((b = ev.target.closest("[data-pxd-zap]"))) { if (st.gerado) await compartilhar(pid, st.gerado, av); return; }
    if ((b = ev.target.closest("[data-pxd-simpag]"))) {
      if (!confirm("Simular que o cliente pagou este Pix? (ambiente de teste: nenhum dinheiro se move)")) return;
      b.disabled = true; b.textContent = "Simulando…";
      var rs = await chamar({ action: "ambTestePixSimular", txid: b.dataset.pxdSimpag }, 30000).catch(function () { return null; });
      if (av) { av.className = "sim-aviso " + (rs && rs.ok ? "ok" : "err"); av.textContent = rs && rs.ok ? "✓ Pagamento simulado: o Pix aparece como Recebido." : "Não simulou: " + erroTxt(rs); }
      carregar(pid); return;
    }
    if ((b = ev.target.closest("[data-pxd-conf]"))) {
      b.disabled = true; b.textContent = "Conferindo…";
      var rc = await chamar({ action: "pixDinConferir", txid: b.dataset.pxdConf }, 30000).catch(function () { return null; });
      if (av) { av.className = "sim-aviso " + (rc && rc.ok ? "ok" : "err"); av.textContent = rc && rc.ok ? (rc.status === "CONCLUIDA" ? "✓ Pix recebido." : "Ainda não foi pago.") : "Não conferiu: " + erroTxt(rc); }
      carregar(pid); return;
    }
    if ((b = ev.target.closest("[data-pxd-gerar]"))) {
      var v = moeda((document.getElementById("pxd-valor") || {}).value), h = Number((document.getElementById("pxd-prazo") || {}).value) || 24;
      st.valor = (document.getElementById("pxd-valor") || {}).value; st.prazo = String(h);
      if (!(v >= 1)) { av.className = "sim-aviso err"; av.textContent = "Digite o valor (ex.: 5.000,00)."; return; }
      var simulado = st.teste && ((document.getElementById("pxd-modo") || {}).value || "sim") === "sim";
      if (st.teste && !simulado && v > st.tetoReal) { av.className = "sim-aviso err"; av.textContent = "No teste, o Pix real vai até R$ " + brl(st.tetoReal) + ". Para valores maiores, use o simulado."; return; }
      if (!confirm((simulado ? "Gerar Pix SIMULADO" : st.teste ? "Gerar Pix REAL de teste" : "Gerar Pix") + " de R$ " + brl(v) + " para " + (st.tipo === "SINAL" ? "o SINAL" : "a RESERVA") + "?")) return;
      b.disabled = true; b.textContent = "Gerando…"; av.className = "sim-aviso ok"; av.textContent = simulado ? "Criando o Pix simulado…" : "Criando a cobrança no Sicoob…";
      var r = await chamar({ action: simulado ? "ambTestePixFicticio" : "pixDinGerar", pageId: pid, tipo: st.tipo, valor: v, expiraHoras: h }, 45000).catch(function () { return null; });
      b.disabled = false; b.textContent = "Gerar QR Code";
      if (!r || !r.ok) { av.className = "sim-aviso err"; av.textContent = "Não gerou: " + erroTxt(r); return; }
      st.gerado = r; if (r.expiraSeg) r.expiraEm = new Date(Date.now() + r.expiraSeg * 1000).toISOString(); st.valor = ""; st.tipo = "";
      await carregar(pid);
    }
  }

  function mostrarQr(pid, g) {
    var alvo = document.getElementById("pxd-qr"); if (!alvo || !caixa(pid)) return;
    alvo.innerHTML = '<div class="pxd-qr"><div class="img">' + qr(g.copiaCola) + '</div><div class="cc"><b>' + (g.tipo === "SINAL" ? "Sinal" : "Reserva") + " · R$ " + e(brl(g.valor)) + "</b>" +
      '<input id="pxd-cc" readonly aria-label="Pix copia e cola" value="' + e(g.copiaCola) + '">' +
      '<div style="display:flex;gap:8px;flex-wrap:wrap"><button type="button" class="bt az" data-pxd-copiar="1">Copiar código</button>' +
      '<button type="button" class="bt" data-pxd-zap="1" style="background:#25D366;color:#fff">Enviar pelo WhatsApp</button></div>' +
      (g.txid ? '<small style="color:var(--text3);word-break:break-all">Identificador no extrato: ' + e(g.txid) + "</small>" : "") +
      (/^PIX SIMULADO/.test(String(g.copiaCola || "")) ? '<small style="color:#B85B0E;font-weight:700">Pix simulado: este código não é pago em banco nenhum. Use "Simular pagamento" na lista.</small>' : "") +
      '<small style="color:var(--text3)">"Enviar pelo WhatsApp" manda a imagem do QR Code e o código copia e cola. O cliente paga em qualquer banco.</small></div></div>';
  }

  // ---------------------------------------------------------------- WhatsApp: imagem do QR + copia e cola
  function rotulo(g, info) { return (g.tipo === "SINAL" ? "Sinal" : "Reserva") + (info && info.unidade ? " da unidade " + info.unidade : ""); }
  function pngDoQr(txt, linha1, linha2) {
    return new Promise(function (ok) {
      var q = qrcode(0, "M"); q.addData(txt); q.make();
      var n = q.getModuleCount(), cel = 8, mg = 4 * cel, lado = n * cel + 2 * mg, alto = lado + 78;
      var cv = document.createElement("canvas"); cv.width = lado; cv.height = alto;
      var c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, lado, alto); c.fillStyle = "#000";
      for (var r = 0; r < n; r++) for (var k = 0; k < n; k++) if (q.isDark(r, k)) c.fillRect(mg + k * cel, mg + r * cel, cel, cel);
      c.textAlign = "center"; c.fillStyle = "#1B3A4B";
      c.font = "bold 22px Arial, sans-serif"; c.fillText(linha1, lado / 2, lado + 14, lado - 20);
      c.font = "17px Arial, sans-serif"; c.fillText(linha2, lado / 2, lado + 44, lado - 20);
      cv.toBlob(function (b) { ok(b); }, "image/png");
    });
  }
  async function compartilhar(pid, g, av) {
    var info = (estado[pid] || {}).info || {};
    var rot = rotulo(g, info), venc = g.expiraEm ? "Vale até " + quando(g.expiraEm) : "";
    var texto = "Pix para " + rot + (info.comprador ? " – " + info.comprador : "") + "\nValor: R$ " + brl(g.valor) + (venc ? "\n" + venc : "") +
      "\n\nPague pelo QR Code da imagem ou copie o código abaixo (Pix copia e cola):\n\n" + g.copiaCola;
    var blob = await pngDoQr(g.copiaCola, rot + " · R$ " + brl(g.valor), venc || "Pix pelo Sicoob");
    var arq = null; try { arq = new File([blob], "pix-" + (g.tipo === "SINAL" ? "sinal" : "reserva") + (info.unidade ? "-un" + String(info.unidade).replace(/\W/g, "") : "") + ".png", { type: "image/png" }); } catch (x) { arq = null; }
    // celular: a folha de compartilhar do aparelho (escolhe o WhatsApp e a conversa), com a imagem e o texto
    if (arq && navigator.canShare && navigator.canShare({ files: [arq] })) {
      try { await navigator.share({ files: [arq], text: texto }); return; } catch (x) { if (x && x.name === "AbortError") return; }
    }
    // computador: copia a imagem, baixa o arquivo e abre o WhatsApp com o texto e o código; a imagem é colada (Ctrl+V) na conversa
    var copiou = false;
    try { await navigator.clipboard.write([new ClipboardItem({ "image/png": blob })]); copiou = true; } catch (x) { copiou = false; }
    var a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = arq ? arq.name : "pix.png"; document.body.appendChild(a); a.click();
    setTimeout(function () { URL.revokeObjectURL(a.href); a.remove(); }, 4000);
    window.open("https://wa.me/?text=" + encodeURIComponent(texto), "_blank", "noopener");
    if (av) { av.className = "sim-aviso ok"; av.textContent = "Abri o WhatsApp com o texto e o código. A imagem do QR foi baixada" + (copiou ? " e copiada: na conversa, aperte Ctrl+V para colar." : ": anexe na conversa."); }
  }

  // ---------------------------------------------------------------- pergunta depois do Reservar
  // simulacoes.html chama depois da pergunta do termo: "Gerar o Pix agora?" -> Reserva / Sinal / Agora não.
  async function perguntar(pid) {
    var r = null;
    for (var i = 0; i < 2; i++) {
      try { r = await chamar({ action: "pixDinLista", pageId: pid }, 20000); } catch (x) { r = null; }
      if (r && r.ok && r.configurado && r.reservada) break;
      await new Promise(function (ok) { setTimeout(ok, 3000); });
    }
    if (!r || !r.ok || !r.configurado || !r.reservada) return false;
    var tipo = await new Promise(function (ok) {
      var f = document.createElement("div"); f.className = "sn-fundo";
      f.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.45);z-index:9500;display:flex;align-items:center;justify-content:center;padding:16px";
      var bt = "min-width:96px;min-height:44px;padding:9px 16px;border-radius:8px;border:1px solid var(--borda,#c9d3da);background:var(--card,#fff);color:var(--text,#1f2328);font:inherit;font-weight:600;cursor:pointer";
      var vd = bt + ";background:#00A091;color:#fff;border-color:#00A091";
      f.innerHTML = '<div role="dialog" aria-modal="true" style="background:var(--card,#fff);color:var(--text,#1f2328);border-radius:12px;max-width:440px;width:100%;padding:20px 22px;box-shadow:0 10px 30px rgba(0,0,0,.25)">' +
        '<div style="font-size:15px;font-weight:700;margin-bottom:6px">Gerar o Pix agora?</div>' +
        '<div style="font-size:13px;color:var(--text3);margin-bottom:16px">QR Code do Sicoob com o valor que você digitar. Dá para mandar pelo WhatsApp, e o portal mostra "Recebido" sozinho quando o cliente pagar.</div>' +
        '<div style="display:flex;gap:10px;flex-wrap:wrap;justify-content:flex-end"><button type="button" data-t="RESERVA" style="' + vd + '">Pix da Reserva</button>' +
        '<button type="button" data-t="SINAL" style="' + vd + '">Pix do Sinal</button><button type="button" data-t="" style="' + bt + '">Agora não</button></div></div>';
      var fim = function (v) { document.removeEventListener("keydown", tecla); f.remove(); ok(v); };
      var tecla = function (ev) { if (ev.key === "Escape") fim(""); };
      f.addEventListener("click", function (ev) { var b = ev.target.closest("button[data-t]"); if (b) fim(b.dataset.t); else if (ev.target === f) fim(""); });
      document.addEventListener("keydown", tecla);
      document.body.appendChild(f);
    });
    if (!tipo) return false;
    var st = estado[pid] || (estado[pid] = {}); st.tipo = tipo; st.gerado = null;
    await carregar(pid);
    var c = caixa(pid); if (c) c.scrollIntoView({ behavior: "smooth", block: "center" });
    var v = document.getElementById("pxd-valor"); if (v) setTimeout(function () { v.focus(); }, 350);
    return true;
  }

  // soma do que já foi recebido por Pix de um tipo (o cartão Sinal da venda do condomínio mostra)
  function recebido(pid, tipo) {
    var l = ((estado[pid] || {}).lista || []).filter(function (x) { return x.status === "CONCLUIDA" && (!tipo || x.tipo === tipo); });
    if (!l.length) return null;
    return { valor: l.reduce(function (a, x) { return a + (Number(x.pago_valor || x.valor) || 0); }, 0), em: l.map(function (x) { return x.pago_em; }).sort().pop(), n: l.length };
  }
  raiz.PixSicoobUI = { botoesProposta: botoesProposta, recarregar: carregar, perguntar: perguntar, recebido: recebido, quando: quando, brl: brl, _t: { moeda: moeda, aberta: aberta } };
})(typeof window !== "undefined" ? window : globalThis);
