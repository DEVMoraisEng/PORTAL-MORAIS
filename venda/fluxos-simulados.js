/* FluxosSimulados — 18/12/2026 (dono): "sempre que ele exportar um pdf, registrar na proposta os fluxos feitos? alguns
 * clientes pedem vários fluxos, depois a opção de subir o pdf do fluxo escolhido OU selecionar os fluxos simulados".
 *
 * Cada PDF do Fluxo personalizado aberto numa proposta fica registrado no servidor (PORTAL-API 0143, ações propFluxo*)
 * com o código do fluxo (o mesmo do rodapé do PDF). No cartão da proposta, o painel lista os fluxos simulados e deixa
 * marcar o ESCOLHIDO pelo cliente ou subir o PDF dele. O Alterar fluxo da venda do condomínio carrega um deles
 * (venda-dossie.js, vendaFluxosSimulados). Nada disto muda a proposta nem a venda no Notion.
 * Precisa de FluxoLivre (lerCodigoFluxo, moeda, dataBR). */
var FluxosSimulados = (function () {
  function FL() { return typeof FluxoLivre !== "undefined" ? FluxoLivre : require("./FluxoLivre.js"); }
  function c(v) { return Math.round((Number(v) || 0) * 100); }
  function esc(s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (ch) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]; }); }

  /* o resumo que vai junto do código (para a lista): valor, entrada paga à incorporadora, sinal (com o FGTS quando abate),
     sinal em dinheiro e um texto curto das linhas */
  function resumoDe(fluxo) {
    var F = FL(), T = F.TIPOS, L = (fluxo && fluxo.linhas) || [];
    var soma = function (t) { return L.reduce(function (s, l) { return s + (l.t === t ? c(F.totalLinha(l)) : 0); }, 0) / 100; };
    var pago = L.filter(function (l) { return !(T[l.t] || {}).terceiro; }).reduce(function (s, l) { return s + c(F.totalLinha(l)); }, 0) / 100;
    var din = soma("sinal") + soma("prereserva"), fgts = soma("fgts"), com = !!(fluxo && fluxo.fgtsNoSinal) && fgts > 0;
    var conta = {}; L.forEach(function (l) { if (!(T[l.t] || {}).terceiro && l.t !== "sinal") conta[l.t] = (conta[l.t] || 0) + (parseInt(l.n, 10) || 0); });
    var partes = ["sinal " + F.moeda(din) + (com ? " + FGTS " + F.moeda(fgts) : "")];
    if (conta.entrada) partes.push(conta.entrada + "× entrada à vista");
    if (conta.pre) partes.push(conta.pre + " pré-chaves");
    if (conta.balao) partes.push(conta.balao + (conta.balao > 1 ? " balões" : " balão"));
    if (conta.pos) partes.push(conta.pos + " pós-chaves");
    if (conta.permuta) partes.push("permuta");
    return { valor: Number(fluxo && fluxo.valor) || 0, entrada: pago, sinal: com ? din + fgts : din, sinalDinheiro: din, fgts: fgts,
             fgtsNoSinal: com, linhas: L.length, texto: partes.join(" · ") };
  }

  /* pdf.js (a mesma versão do venda-dossie), só quando alguém sobe um PDF */
  var PDFJS = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs", PDFJS_W = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs", lib = null;
  async function textoDoPdf(arq) {
    if (!lib) { lib = import(PDFJS).then(function (m) { m.GlobalWorkerOptions.workerSrc = PDFJS_W; return m; }); lib.catch(function () { lib = null; }); }
    var m = await lib, doc = await m.getDocument({ data: new Uint8Array(await arq.arrayBuffer()) }).promise, partes = [];
    for (var p = 1; p <= Math.min(doc.numPages, 20); p++) partes.push((await (await doc.getPage(p)).getTextContent()).items.map(function (it) { return it.str || ""; }).join("\n"));
    return partes.join("\n");
  }
  /* o código do PDF → o código guardado (só o trecho [[FXP1:…:FXP1]], sem espaços) ou { erro } */
  function codigoDoTexto(texto) {
    var t = String(texto || "").replace(/\s+/g, ""), a = t.indexOf("[[FXP1:"), b = a < 0 ? -1 : t.indexOf(":FXP1]]", a);
    var lido = FL().lerCodigoFluxo(texto);
    if (lido.erro) return lido;
    return { codigo: t.slice(a, b + 7), lido: lido };
  }
  function dataHora(s) {
    var d = new Date(s); if (isNaN(d)) return "";
    var p = function (n) { return ("0" + n).slice(-2); };
    return p(d.getDate()) + "/" + p(d.getMonth() + 1) + "/" + d.getFullYear() + " " + p(d.getHours()) + ":" + p(d.getMinutes());
  }
  var CSS = ".fxs-box{border:1px solid var(--border);border-radius:10px;padding:12px 14px;margin:12px 0;background:var(--sup)}" +
    ".fxs-tit{font-weight:800;font-size:13px;margin:0 0 8px;display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between}" +
    ".fxs-rol{overflow-x:auto;min-width:0}.fxs-tab{border-collapse:collapse;width:100%;font-size:13px}" +
    ".fxs-tab th{text-align:left;font-size:11px;text-transform:uppercase;letter-spacing:.3px;color:var(--text3);padding:6px;border-bottom:1px solid var(--border);white-space:nowrap}" +
    ".fxs-tab td{padding:6px;border-bottom:1px solid var(--border2);vertical-align:top}.fxs-n{text-align:right;white-space:nowrap;font-variant-numeric:tabular-nums}" +
    ".fxs-card{border:1px solid var(--border2);border-radius:8px;padding:10px 12px;margin:8px 0;background:var(--bg)}.fxs-esc{border-color:var(--verde,#2f9e6e);background:rgba(129,201,192,.14)}" +
    ".fxs-cab{display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center}.fxs-cab .fxs-n{margin-left:auto}.fxs-txt{margin:6px 0 2px;font-size:13.5px}" +
    ".fxs-bts{display:flex;flex-wrap:wrap;gap:8px;margin-top:8px}.fxs-rol .fxs-tab{margin-top:8px}.fxs-selo{display:inline-block;font-size:11px;font-weight:800;border-radius:6px;padding:2px 7px;background:var(--verde,#2f9e6e);color:#fff;white-space:nowrap}" +
    ".fxs-bt{min-height:44px;white-space:nowrap}.fxs-pdf{cursor:pointer;display:inline-flex;align-items:center;min-height:44px;box-sizing:border-box}" +
    ".fxs-min{font-size:11.5px;color:var(--text3)}.fxs-parc{margin-top:8px;border-top:1px solid var(--border2);padding-top:6px;font-size:13px}.fxs-parc>div{padding:4px 0;border-bottom:1px solid var(--border2)}";

  /* el = onde desenhar; o = { pageId, proposta, unidade, chamar(payload) -> resposta, podeGravar } */
  function painel(el, o) {
    if (!el) return;
    if (typeof document !== "undefined" && !document.getElementById("fxs-css")) {
      var st = document.createElement("style"); st.id = "fxs-css"; st.textContent = CSS; document.head.appendChild(st);
    }
    var fluxos = null, msg = "", aberto = null, ocupado = false;
    function pintar() {
      var F = FL(), h = '<div class="fxs-box"><div class="fxs-tit"><span>Fluxos simulados' + (fluxos ? " (" + fluxos.length + ")" : "") + "</span>" +
        (o.podeGravar ? '<label class="bt ghost fxs-pdf">📄 Subir o PDF do fluxo escolhido<input type="file" accept="application/pdf,.pdf" data-fxs="pdf" style="display:none"></label>' : "") + "</div>";
      if (fluxos === null) h += '<div class="fxs-min">Carregando…</div>';
      else if (!fluxos.length) h += '<div class="fxs-min">Nenhum ainda. Cada PDF exportado no Fluxo personalizado desta proposta aparece aqui.</div>';
      else {
        /* um cartão por fluxo (cabe no celular sem rolar para o lado) */
        fluxos.forEach(function (f) {
          var r = f.resumo || {};
          h += '<div class="fxs-card' + (f.escolhido ? " fxs-esc" : "") + '"><div class="fxs-cab">' + (f.escolhido ? '<span class="fxs-selo">✓ ESCOLHIDO</span>' : "") +
            '<span class="fxs-min">' + esc(dataHora(f.criado_em)) + " · " + esc(f.criado_por || "") + (f.origem === "pdf" ? " · PDF subido" : "") + "</span>" +
            '<b class="fxs-n">Entrada ' + F.moeda(r.entrada || 0) + "</b></div>" +
            '<div class="fxs-txt">' + esc(r.texto || "") + "</div>" +
            (f.escolhido && f.escolhido_por ? '<div class="fxs-min">marcado por ' + esc(f.escolhido_por) + " em " + esc(dataHora(f.escolhido_em)) + "</div>" : "") +
            '<div class="fxs-bts"><button type="button" class="bt ghost fxs-bt" data-fxs="ver" data-id="' + esc(f.id) + '">' + (aberto === f.id ? "Fechar" : "Ver as parcelas") + "</button>" +
            (o.podeGravar ? '<button type="button" class="bt ' + (f.escolhido ? "ghost" : "verde") + ' fxs-bt" data-fxs="' + (f.escolhido ? "desmarcar" : "escolher") + '" data-id="' + esc(f.id) + '">' +
              (f.escolhido ? "Desmarcar" : "Marcar como escolhido") + "</button>" +
              '<button type="button" class="bt ghost fxs-bt" data-fxs="tirar" data-id="' + esc(f.id) + '" aria-label="Tirar da lista" title="Tirar da lista">✕</button>' : "") + "</div>" +
            (aberto === f.id ? detalhe(f) : "") + "</div>";
        });
      }
      if (msg) h += '<div class="sim-aviso" style="margin-top:8px">' + esc(msg) + "</div>";
      el.innerHTML = h + "</div>";
    }
    function detalhe(f) {
      var F = FL(), lido = F.lerCodigoFluxo(f.codigo);
      if (lido.erro) return esc(lido.erro);
      var T = F.TIPOS, h = '<div class="fxs-parc">';
      F.ordenar(lido.linhas).forEach(function (l) {
        var ult = l.n > 1 ? F.maisMeses(l.d, (l.n - 1) * (l.i || 1)) : "";
        h += "<div><b>" + esc((T[l.t] || { nome: l.t }).nome) + (l.x ? " — " + esc(l.x) : "") + "</b> " + (l.n > 1 ? l.n + " × " : "") + F.moeda(l.v) +
          (l.u ? ' <span class="fxs-min">(última ' + F.moeda(l.u) + ")</span>" : "") + (l.d ? ' <span class="fxs-min">· ' + F.dataBR(l.d) + (ult ? " a " + F.dataBR(ult) : "") + "</span>" : "") + "</div>";
      });
      return h + '</div><div class="fxs-min" style="margin-top:4px">Valor da casa ' + F.moeda(lido.valor) + (f.unidade ? " · unidade " + esc(f.unidade) : "") + "</div>";
    }
    async function rodar(payload) {
      if (ocupado) return null;
      ocupado = true; msg = ""; 
      try {
        var r = await o.chamar(Object.assign({ pageId: o.pageId }, payload));
        if (!r || !r.ok) { msg = "Não consegui " + (payload.action === "propFluxoLista" ? "ler" : "gravar") + " os fluxos simulados agora" + (r && r.erro ? " (" + r.erro + ")" : "") + "."; return null; }
        if (Array.isArray(r.fluxos)) fluxos = r.fluxos;
        return r;
      } catch (e) { msg = "Não consegui falar com o servidor agora."; return null; }
      finally { ocupado = false; pintar(); }
    }
    el.addEventListener("click", async function (e) {
      var b = e.target.closest("button[data-fxs]"); if (!b || !el.contains(b)) return;
      var a = b.getAttribute("data-fxs"), id = b.getAttribute("data-id");
      if (a === "ver") { aberto = aberto === id ? null : id; pintar(); return; }
      if (a === "escolher") await rodar({ action: "propFluxoEscolher", id: id });
      else if (a === "desmarcar") await rodar({ action: "propFluxoEscolher", id: null });
      else if (a === "tirar" && confirm("Tirar este fluxo da lista da proposta?")) await rodar({ action: "propFluxoTirar", id: id });
    });
    el.addEventListener("change", async function (e) {
      var inp = e.target; if (inp.getAttribute("data-fxs") !== "pdf") return;
      var arq = inp.files && inp.files[0]; inp.value = ""; if (!arq) return;
      msg = "Lendo o PDF…"; pintar();
      var cod;
      try { cod = codigoDoTexto(await textoDoPdf(arq)); } catch (err) { cod = { erro: "Não consegui abrir o PDF." }; }
      if (cod.erro) { msg = cod.erro; pintar(); return; }
      var F = FL();
      var f = { valor: cod.lido.valor, linhas: cod.lido.linhas, fgtsNoSinal: false };
      var r = await rodar({ action: "propFluxoRegistrar", proposta: o.proposta || "", unidade: cod.lido.unidade || o.unidade || "", codigo: cod.codigo,
                            resumo: resumoDe(f), origem: "pdf", escolher: true });
      if (r) { msg = "Fluxo do PDF" + (cod.lido.gerado ? " de " + F.dataBR(cod.lido.gerado) : "") + " marcado como o escolhido."; pintar(); }
    });
    pintar();
    rodar({ action: "propFluxoLista" });
    return { recarregar: function () { return rodar({ action: "propFluxoLista" }); } };
  }

  return { resumoDe: resumoDe, codigoDoTexto: codigoDoTexto, painel: painel, textoDoPdf: textoDoPdf };
})();
if (typeof module !== "undefined" && module.exports) module.exports = FluxosSimulados;
