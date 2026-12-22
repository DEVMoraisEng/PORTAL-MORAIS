"use strict";
/* ===== DISTRATOS DAS CASAS DE RUA (16/12/26, pedido do dono) =================================================
 * Área do distrato pelo programa novo, sem Apps Script (PORTAL-API /api/distratos, 0125, e a ação de venda
 * distratoDocumento, 0126). Cada distrato guarda: a fotografia da venda antes de limpar, os comentários da negociação
 * (os da página da venda vêm para cá e saem da aba da venda), os valores recebido/retido/devolvido e o documento para
 * o cliente assinar (o mesmo texto dos 43 distratos assinados na Clicksign, com as correções aprovadas).
 * Envio à Clicksign, limpar a venda e o Mais Controle ainda NÃO estão aqui (próximas etapas; envio só com o ok do dono).
 * Quem vê: ADM/MASTER enquanto a chave dtDistratos estiver em teste; depois, quem tem VENDAS. MASTER/TESTES só leem.
 * Nenhum dado de cliente fica neste arquivo (repositório público).
 * ========================================================================================================== */
const SESS = exigirSessao();
const $ = (s) => document.querySelector(s);
const APP = $("#app"), LISTA = $("#lista");   // APP = corpo da janela; LISTA = a tela por trás
const ST = { grava: false, mc: false, limpar: false, clicksign: false, cond: false, lista: [], aba: "abertos", busca: "", tipo: "", jaba: null, d: null, mcEstado: null, plano: null };
const h = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const MOTIVOS = { PRAZO_FINANCIAMENTO: "Financiamento não concluído em 45 dias", DESISTENCIA: "Cliente desistiu", TROCA_UNIDADE: "Troca de unidade", OUTRO: "Outro motivo" };
const TRATAMENTOS = { RETER: "Reter o sinal", DEVOLVER: "Devolver ao cliente", OUTRA_UNIDADE: "Usar o sinal na outra unidade" };
const SITU = { RASCUNHO: "Rascunho", DOCUMENTO: "Documento gerado", ENVIADO: "Enviado p/ assinatura", ASSINADO: "Assinado", CONCLUIDO: "Concluído", CANCELADO: "Cancelado" };
const ABAS = [["abertos", "Em andamento", (d) => !["CONCLUIDO", "CANCELADO"].includes(d.situacao)], ["CONCLUIDO", "Concluídos", (d) => d.situacao === "CONCLUIDO"], ["CANCELADO", "Cancelados", (d) => d.situacao === "CANCELADO"]];
const PRAZO_PADRAO = 30;   // dono, 15/12: "em até 30 dias, podendo ocorrer antes"
const ERROS = {
  PASSO_INVALIDO: "Este distrato não está na situação certa para este passo. Atualize a página e confira a situação no alto.",
  PDF_INVALIDO: "O arquivo anexado não é um PDF.",
  AREA_DESLIGADA: "A área Distratos está desligada para o seu usuário.",
  SEM_PERMISSAO: "Seu usuário só pode ver os distratos (gravar é da Secretaria de vendas ou ADM).",
  VENDA_FORA_DO_ESPELHO: "Não achei esta venda no banco do portal novo.",
  PAGINA_INVALIDA: "Link da venda inválido.",
  MOTIVO_TIPO_FALTA: "Escolha o motivo do distrato.",
  DISTRATO_TRAVADO: "Este distrato já foi enviado ou encerrado e não muda mais.",
  RETIDO_MAIOR_QUE_RECEBIDO: "O valor retido não pode passar do valor recebido.",
  VALOR_INVALIDO: "Valor inválido",
  DATA_INVALIDA: "Data inválida",
  FALTAM_DADOS: "Falta preencher",
  SEM_DOCUMENTO: "Ainda não há documento.",
  TEXTO_VAZIO: "Escreva o comentário.",
  MOTIVO_FALTA: "Escreva o motivo.",
  DISTRATO_DE_OUTRA_VENDA: "Este distrato é de outra venda.",
  ACAO_DESLIGADA: "A geração do documento está desligada para o seu usuário.",
  CONTRATO_FALHOU: "Não consegui ler os dados do contrato desta venda.",
  PDF_FALHOU: "O gerador de PDF falhou; tente de novo em 1 minuto.",
  UPLOAD_FALHOU: "Não consegui guardar o PDF; tente de novo.",
  PASSO_DESLIGADO: "Este passo está desligado para o seu usuário.",
  ENVIO_DESLIGADO: "O envio pela Clicksign ainda está desligado.",
  EMAIL_INVALIDO: "E-mail inválido",
  LISTA_INVALIDA: "Lista de quem assina inválida.",
  LIMPE_A_VENDA: "Limpe a venda antes de arquivar.",
  GERE_O_DOCUMENTO: "Gere o documento antes de limpar a venda.",
  VENDA_JA_LIMPA: "A venda já foi limpa.",
  MC_PENDENTE: "Esta venda foi lançada no Mais Controle. Confirme que o Mais Controle já foi acertado antes de limpar.",
  GRAVACAO_FECHADA: "A gravação na base está fechada no banco; nada mais foi gravado.",
  LIMPAR_FALHOU: "A limpeza parou no meio; veja o histórico e tente de novo.",
  FILA_FECHADA: "A fila do robô está fechada no banco.",
  FILA_FALHOU: "Não consegui pedir ao robô; tente de novo.",
  JA_ENVIADO: "Já foi enviado para assinatura.",
  DISTRATO_OCUPADO: "Já tem um envio em andamento. Aguarde um instante.",
  CLICKSIGN_FALHOU: "A Clicksign recusou",
  PDF_SUMIU: "Não achei o PDF do documento; gere de novo.",
};
function msgErro(r) {
  const c = String((r && r.erro) || "erro");
  let t = ERROS[c] || (typeof erroTexto === "function" ? erroTexto(c) : c);
  if (r && r.faltas && r.faltas.length) t += ": " + r.faltas.join("; ");
  if (r && r.campo) t += " (" + r.campo + ")";
  if (r && r.papel) t += " (" + r.papel + ")";
  if (r && r.passo) t += " no passo " + r.passo + (r.detalhe ? " — " + r.detalhe : "");
  return t;
}
let _tt = null;
function toast(t, erro) { let e = $(".toast"); if (!e) { e = document.createElement("div"); e.className = "toast"; e.setAttribute("role", "status"); document.body.appendChild(e); } e.textContent = t; e.classList.toggle("erro", !!erro); e.classList.remove("hide"); clearTimeout(_tt); _tt = setTimeout(() => e.classList.add("hide"), erro ? 7000 : 2600); }
async function post(url, corpo, metodo) {
  try {
    const r = await fetch(url, { method: metodo || "POST", cache: "no-store", headers: { "X-Sessao": SESS.token, "content-type": "application/json" },
      body: metodo === "GET" ? undefined : JSON.stringify(corpo || {}) });
    const j = await r.json().catch(() => null);
    return j || { ok: false, erro: "Resposta vazia do servidor (" + r.status + ")" };
  } catch (e) { return { ok: false, erro: "Sem conexão com o servidor — tente de novo." }; }
}
const api = (acao, corpo, metodo) => post("/api/distratos/" + acao, corpo, metodo);
const dataBR = (s) => { if (!s) return ""; const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s)); if (m && String(s).length <= 10) return m[3] + "/" + m[2] + "/" + m[1]; const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR"); };
const dataHora = (s) => { const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
const moeda = (n) => n == null || n === "" ? "" : Number(n).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
const nz = (x) => String(x || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
/* valor da fotografia da venda (resolver do Worker: número, texto "R$ 5.000,00" ou lista) -> número ou null */
function numDt(v) {
  if (Array.isArray(v)) v = v[0];
  if (v == null || v === "") return null;
  if (typeof v === "number") return Number.isFinite(v) ? v : null;
  let t = String(v).replace(/R\$|\s/g, "");
  if (/,\d{1,2}$/.test(t)) t = t.replace(/\./g, "").replace(",", ".");
  else if (/^\d{1,3}(\.\d{3})+$/.test(t)) t = t.replace(/\./g, "");
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}
function daVenda(antes, ...nomes) {
  if (!antes) return null;
  const alvo = nomes.map(nz);
  for (const [k, v] of Object.entries(antes)) if (alvo.includes(nz(k))) { const n = numDt(v); if (n != null && n > 0) return n; }
  return null;
}
/* sugestões tiradas da venda: o dono (15/12) — retido é em geral o sinal, a secretaria confirma */
function sugestoes(d) {
  const a = d.vendaAntes || {};
  let sinal = daVenda(a, "CONTRATO - SINAL VALOR");
  if (sinal == null) { const p = ["VALOR SINAL ATO", "VALOR SINAL 30 DIAS", "VALOR SINAL 60 DIAS", "VALOR SINAL 90 DIAS"].map((c) => daVenda(a, c) || 0).reduce((x, y) => x + y, 0); sinal = p || null; }
  return { valorContrato: daVenda(a, "VALOR DE COMPRA E VENDA NO CONTRATO (VENDIDA)", "VALOR DE VENDA"), valorSinal: sinal };
}
/* o mesmo conferido pelo Worker antes do PDF (distrato_rua.js faltas) */
function faltas(d) {
  const f = [], n = (x) => (x == null || x === "" ? null : Number(x));
  if (!d.tratamento) f.push("O que acontece com o valor pago");
  if (d.motivoTipo === "PRAZO_FINANCIAMENTO" && !d.docsEnviadosEm) f.push("Data da entrega dos documentos ao banco");
  if ((d.motivoTipo === "TROCA_UNIDADE" || d.motivoTipo === "OUTRO" || d.tratamento === "OUTRA_UNIDADE") && String(d.motivo || "").trim().length < 5)
    f.push(d.motivoTipo === "OUTRO" ? "Texto do motivo" : "Unidade nova (no campo do motivo)");
  if (d.tratamento === "RETER" && n(d.valorRetido ?? d.valorSinal) === null) f.push("Valor retido (o sinal)");
  if (d.tratamento === "DEVOLVER" && n(d.valorDevolver) === null) f.push("Valor a devolver");
  if (d.tratamento === "OUTRA_UNIDADE" && n(d.valorSinal) === null) f.push("Valor do sinal");
  return f;
}
const titulo = (d) => d.tipoVenda === "CONDOMINIO" ? condTitulo(d) : [d.endereco, d.casa ? "Casa " + String(d.casa).replace(/^casa\s*/i, "") : ""].filter(Boolean).join(" · ") || "(sem endereço)";

/* ---------------- início ---------------- */
async function iniciar() {
  const lig = await api("ligada", null, "GET");
  $("#u-nome").textContent = SESS.n || SESS.u || ""; $("#u-tipo").textContent = SESS.t || "";
  $("#j-fechar").onclick = $("#ov").onclick = () => listar();
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && $("#jan").classList.contains("on") && !$(".fundo")) listar(); });
  if (!lig.ok || !lig.ligada) { LISTA.innerHTML = '<div class="aviso at">' + h(lig.ok ? ERROS.AREA_DESLIGADA : msgErro(lig)) + "</div>"; return; }
  ST.grava = !!lig.grava; ST.mc = !!lig.mc; ST.limpar = !!lig.limpar; ST.clicksign = !!lig.clicksign; ST.cond = !!lig.cond;
  const q = new URLSearchParams(location.search);
  if (q.get("id")) return abrir(q.get("id"));
  if (q.get("venda")) return novo(q.get("venda"));
  if (q.get("cond") || q.get("proposta")) return novoCond(q);   // condomínio (distratos-cond.js)
  listar();
}
window.addEventListener("popstate", () => { const q = new URLSearchParams(location.search); if (q.get("id")) abrir(q.get("id"), true); else listar(true); });
function ir(qs, sem) { if (!sem) history.pushState(null, "", "distratos.html" + (qs ? "?" + qs : "")); }

/* ---------------- lista ---------------- */
function janela(aberta) {
  $("#ov").classList.toggle("on", aberta); $("#jan").classList.toggle("on", aberta);
  document.body.style.overflow = aberta ? "hidden" : "";
}
async function listar(sem) {
  ir("", sem);
  janela(false); ST.d = null;
  if (!ST.lista.length) LISTA.innerHTML = '<div class="carregando">Carregando os distratos…</div>';
  else pintarLista();
  await carregarLista();
}
async function carregarLista() {
  const r = await api("listar", {});
  if (!r.ok) { LISTA.innerHTML = '<div class="aviso erro">' + h(msgErro(r)) + "</div>"; return; }
  ST.lista = r.distratos || [];
  pintarLista();
}
function pintarLista() {
  const b = nz(ST.busca), filtro = ABAS.find((a) => a[0] === ST.aba)[2];
  const doTipo = (d) => !ST.tipo || (d.tipoVenda === "CONDOMINIO" ? "CONDOMINIO" : "RUA") === ST.tipo;
  const lista = ST.lista.filter(filtro).filter(doTipo).filter((d) => !b || nz([d.endereco, d.casa, d.clientes, d.empreendimento].join(" ")).includes(b));
  const foco = document.activeElement && document.activeElement.id === "busca" ? document.activeElement.selectionStart : null;
  LISTA.innerHTML = `
  <div class="tabs-outer"><div class="tabs" role="tablist">${ABAS.map(([k, n, f]) => `<button type="button" role="tab" class="tab${ST.aba === k ? " on" : ""}" aria-selected="${ST.aba === k}" data-aba="${k}">${n} (${ST.lista.filter(f).length})</button>`).join("")}</div></div>
  <div class="toolbar">
    <select id="f-tipo" aria-label="Tipo de venda"><option value="">Casas de rua e condomínio</option><option value="RUA"${ST.tipo === "RUA" ? " selected" : ""}>Casas de rua</option><option value="CONDOMINIO"${ST.tipo === "CONDOMINIO" ? " selected" : ""}>Condomínio</option></select>
    <input type="search" id="busca" placeholder="Buscar por endereço, casa ou cliente…" value="${h(ST.busca)}" autocomplete="off" aria-label="Buscar">
    <span class="count">${lista.length} distrato${lista.length === 1 ? "" : "s"}</span>
  </div>
  <p class="dica">Um distrato novo começa pela venda: em Gestão de Vendas, abra a casa e use <b>Distrato</b>${ST.cond ? " (casa de rua ou condomínio)" : ""}.</p>
  <div class="tabela-wrap">${lista.length ? `<table><thead><tr><th class="stick">Endereço / unidade</th><th>Situação</th><th>Cliente</th><th>Motivo</th><th>Valor recebido</th><th>Retido</th><th>A devolver</th><th>Aberto em</th></tr></thead>
    <tbody>${lista.map((d) => `<tr data-id="${h(d.id)}"><td class="stick"><button type="button" class="abre">${h(titulo(d))}</button></td><td><span class="selo ${h(d.situacao)}">${h(SITU[d.situacao] || d.situacao)}</span></td>
      <td title="${h(d.clientes || "")}">${h(d.clientes || "sem cliente")}</td><td>${h((d.tipoVenda === "CONDOMINIO" ? MOTIVOS_COND : MOTIVOS)[d.motivoTipo] || "")}</td>
      <td class="num">${h(moeda(d.valorRecebido))}</td><td class="num">${h(moeda(d.valorRetido))}</td><td class="num">${h(moeda(d.valorDevolver))}</td><td>${h(dataBR(d.criadoEm))}</td></tr>`).join("")}</tbody></table>`
    : '<div class="carregando">Nenhum distrato aqui.</div>'}</div>
  <p class="count">${ST.lista.length} distratos no portal novo · os antigos ficam na Clicksign e na base DISTRATOS do Notion</p>`;
  LISTA.querySelectorAll(".tab").forEach((x) => x.onclick = () => { ST.aba = x.dataset.aba; pintarLista(); });
  $("#f-tipo").onchange = (e) => { ST.tipo = e.target.value; pintarLista(); };
  const bu = $("#busca"); bu.oninput = () => { ST.busca = bu.value; pintarLista(); };
  if (foco != null) { bu.focus(); bu.setSelectionRange(foco, foco); }
  LISTA.querySelectorAll("tr[data-id]").forEach((c) => c.onclick = () => abrir(c.dataset.id));
}

/* ---------------- a janela do distrato (como a da unidade em Gestão de Vendas) ---------------- */
const JABAS = [["valores", "Valores"], ["doc", "Documento e assinatura"], ["fim", "Venda e encerramento"], ["hist", "Histórico"]];
const ABA_DO_BLOCO = [["valores", /^(valores|motivo)/i], ["doc", /^(documento|contrato não assinado|quem assina|assinatura)/i],
  ["fim", /^(mais controle|limpar|tirar|encerrar|cancelar|concluir|cliente não assinou)/i], ["hist", /^(comentários)/i]];
function etapasDe(d) {
  const enviado = ["ENVIADO", "ASSINADO", "CONCLUIDO"].includes(d.situacao), assinado = d.situacao === "ASSINADO" || (d.situacao === "CONCLUIDO" && !!d.assinado);
  const feitos = [d.situacao !== "RASCUNHO", !!d.temDocumento || enviado, assinado, d.situacao === "CONCLUIDO"];
  const agora = feitos.indexOf(false);
  return [["Dados", "valores"], ["Documento", "doc"], ["Assinatura", "doc"], ["Concluído", "fim"]]
    .map(([n, aba], i) => `<button type="button" class="cd-et${feitos[i] ? " feito" : i === agora && d.situacao !== "CANCELADO" ? " agora" : ""}" data-ir="${aba}"><div class="bol">${feitos[i] ? "✓" : i + 1}</div><b>${n}</b></button>`).join("");
}
/* pega o que a tela pintou em #app e arruma como o cartão da unidade: título no alto, etapas, abas; nada é recriado,
   então os botões e campos continuam ligados */
function montarJanela() {
  const cab = APP.querySelector(":scope > section .volta");
  const sec = cab && cab.closest("section");
  const selo = sec && sec.querySelector(".selo"), resumo = sec && sec.querySelector(".resumo");
  $("#j-tit").textContent = cab ? cab.querySelector("h2").textContent : "Distrato";
  $("#j-loc").innerHTML = "";
  if (selo) $("#j-loc").appendChild(selo);
  if (resumo) $("#j-loc").appendChild(document.createTextNode(" " + resumo.textContent));
  if (sec && ST.d) sec.remove(); else if (cab) cab.remove();
  const tem = new Set();
  APP.querySelectorAll(":scope > section").forEach((s) => {
    const t = (s.querySelector("h3, summary") || {}).textContent || "";
    const aba = s.querySelector("details.mais") ? "hist" : (ABA_DO_BLOCO.find(([, re]) => re.test(t.trim())) || [""])[0];
    if (aba) { s.dataset.aba = aba; tem.add(aba); }
  });
  if (!ST.d) { $("#j-etapas").innerHTML = ""; $("#j-abas").innerHTML = ""; return; }
  if (!ST.jaba || ST.jaba.id !== ST.d.id) ST.jaba = { id: ST.d.id, aba: ST.d.situacao === "RASCUNHO" ? "valores" : "doc" };
  if (!tem.has(ST.jaba.aba)) ST.jaba.aba = (JABAS.find(([k]) => tem.has(k)) || JABAS[0])[0];
  $("#j-etapas").innerHTML = etapasDe(ST.d);
  $("#j-abas").innerHTML = `<div class="tabs" role="tablist">${JABAS.filter(([k]) => tem.has(k)).map(([k, n]) => `<button type="button" role="tab" class="tab" data-j="${k}">${n}</button>`).join("")}</div>`;
  const trocar = (aba) => {
    if (!tem.has(aba)) return;
    ST.jaba.aba = aba;
    APP.querySelectorAll(":scope > [data-aba]").forEach((s) => s.classList.toggle("on", s.dataset.aba === aba));
    $("#j-abas").querySelectorAll(".tab").forEach((x) => { const on = x.dataset.j === aba; x.classList.toggle("on", on); x.setAttribute("aria-selected", on); });
  };
  $("#j-abas").querySelectorAll(".tab").forEach((x) => x.onclick = () => trocar(x.dataset.j));
  $("#j-etapas").querySelectorAll("[data-ir]").forEach((x) => x.onclick = () => trocar(x.dataset.ir));
  trocar(ST.jaba.aba);
}

/* ---------------- novo (vem da venda) ---------------- */
function novo(pageId) {
  ST.d = null; janela(true); carregarLista();
  if (!ST.grava) { APP.innerHTML = '<div class="aviso at">' + h(ERROS.SEM_PERMISSAO) + "</div>"; return; }
  APP.innerHTML = `<section class="painel" style="display:flex;flex-direction:column;gap:12px">
    <div class="volta"><button type="button" class="btn" id="voltar">← Distratos</button><h2>Novo distrato</h2></div>
    <p class="dica">Abre o registro do distrato desta venda: guarda uma cópia da venda como está agora e traz os comentários da negociação (eles saem da aba Comentários da venda). <b>Não limpa a venda</b> nem mexe no Mais Controle.</p>
    <label class="f">Motivo
      <select id="n-motivo">${Object.entries(MOTIVOS).map(([k, v]) => `<option value="${k}">${h(v)}</option>`).join("")}</select></label>
    <label class="f">Detalhe (opcional; na troca, a unidade nova)
      <textarea id="n-texto" rows="2"></textarea></label>
    <div class="botoes"><button type="button" class="btn pri" id="n-ok">Abrir o distrato</button></div>
  </section>`;
  $("#voltar").onclick = () => listar();
  montarJanela();
  $("#n-ok").onclick = async () => {
    const bt = $("#n-ok"); bt.disabled = true; bt.textContent = "Abrindo…";
    const r = await api("criar", { pageId, motivoTipo: $("#n-motivo").value, motivo: $("#n-texto").value.trim() });
    if (!r.ok) { bt.disabled = false; bt.textContent = "Abrir o distrato"; toast(msgErro(r), true); return; }
    toast(r.repetido ? "Esta venda já tinha um distrato aberto." : r.aviso ? "Distrato aberto, mas os comentários do Notion não vieram." : "Distrato aberto.", !!r.aviso);
    history.replaceState(null, "", "distratos.html?id=" + r.distrato.id);
    abrir(r.distrato.id, true);
  };
}

/* ---------------- um distrato ---------------- */
async function abrir(id, sem) {
  ir("id=" + encodeURIComponent(id), sem);
  janela(true);
  if (!ST.d || ST.d.id !== id) { $("#j-tit").textContent = "Distrato"; $("#j-loc").textContent = ""; $("#j-etapas").innerHTML = ""; $("#j-abas").innerHTML = "";
    APP.innerHTML = '<div class="carregando">Abrindo o distrato…</div>'; }
  if (!ST.lista.length) carregarLista();
  const r = await api("abrir", { id });
  if (!r.ok) { APP.innerHTML = '<div class="aviso erro">' + h(msgErro(r)) + '</div><button type="button" class="btn" onclick="listar()">← Distratos</button>'; return; }
  if (!$("#jan").classList.contains("on")) return;   // fechou a janela antes de o distrato chegar
  ST.d = r.distrato; ST.mcEstado = r.mc || null; ST.plano = null; ST.trocando = null; pintarDistrato();
  if (acompanha(ST.d)) lerAssinaturas();
}
const CAMPOS = [
  ["motivoTipo", "Motivo", "sel", MOTIVOS], ["motivo", "Detalhe do motivo / unidade nova", "txt"],
  ["docsEnviadosEm", "Entrega dos documentos ao banco", "data"], ["valorContrato", "Valor do contrato", "valor"],
  ["valorRecebido", "Valor recebido do cliente", "valor"], ["valorSinal", "Valor do sinal", "valor"],
  ["tratamento", "O que acontece com o valor pago", "sel", TRATAMENTOS], ["valorRetido", "Valor retido", "valor"],
  ["valorDevolver", "Valor a devolver", "valor"], ["devolucaoPrazoDias", "Prazo da devolução (dias)", "int"],
];
function visivel(k, d) {
  if (k === "docsEnviadosEm") return d.motivoTipo === "PRAZO_FINANCIAMENTO";
  if (k === "valorRetido") return d.tratamento === "RETER";
  if (k === "valorDevolver" || k === "devolucaoPrazoDias") return d.tratamento === "DEVOLVER";
  return true;
}
const valorTela = (v) => v == null || v === "" ? "" : Number(v).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
function campoHtml([k, rot, tipo, ops], d, sug, edita) {
  const v = d[k], dis = edita ? "" : " disabled";
  let c, dica = "";
  if (tipo === "sel") c = `<select id="c-${k}"${dis}>${k === "tratamento" ? '<option value="">— escolher —</option>' : ""}${Object.entries(ops).map(([o, n]) => `<option value="${o}"${o === v ? " selected" : ""}>${h(n)}</option>`).join("")}</select>`;
  else if (tipo === "txt") c = `<textarea id="c-${k}" rows="2"${dis}>${h(v || "")}</textarea>`;
  else if (tipo === "data") c = `<input type="date" id="c-${k}" value="${h(v ? String(v).slice(0, 10) : "")}"${dis}>`;
  else if (tipo === "int") c = `<input type="text" inputmode="numeric" id="c-${k}" value="${h(v == null ? PRAZO_PADRAO : v)}"${dis}>`;
  else {
    let pre = v;
    if (pre == null && k === "valorRetido") pre = d.valorSinal ?? sug.valorSinal;
    if (pre == null && sug[k] != null) pre = sug[k];
    if (v == null && pre != null) dica = '<span class="dica">Sugerido pela venda — confira.</span>';
    c = `<input type="text" inputmode="decimal" id="c-${k}" value="${h(valorTela(pre))}" placeholder="0,00"${dis}${v == null && pre != null ? ' data-sug="1"' : ""}>`;
  }
  return `<label class="f" data-k="${k}"${tipo === "txt" ? ' style="grid-column:1/-1"' : ""}>${h(rot)}${c}${dica}</label>`;
}
function pintarDistrato() {
  if (ST.d && ST.d.tipoVenda === "CONDOMINIO") return pintarDistratoCond();
  const d = ST.d, edita = ST.grava && ["RASCUNHO", "DOCUMENTO"].includes(d.situacao), sug = sugestoes(d);
  const f = faltas(Object.assign({}, d, { valorSinal: d.valorSinal ?? sug.valorSinal, valorContrato: d.valorContrato ?? sug.valorContrato }));
  const eventos = (d.eventos || []).slice().reverse();
  const antes = Object.entries(d.vendaAntes || {}).filter(([, v]) => v !== null && v !== "" && !(Array.isArray(v) && !v.length));
  APP.innerHTML = `
  <section class="painel" style="display:flex;flex-direction:column;gap:10px">
    <div class="volta"><button type="button" class="btn" id="voltar">← Distratos</button><h2>${h(titulo(d))}</h2><span class="selo ${h(d.situacao)}">${h(SITU[d.situacao] || d.situacao)}</span></div>
    <div class="resumo">${h(d.clientes || "sem cliente")}${d.empreendimento ? " · " + h(d.empreendimento) : ""} · aberto por ${h(d.criadoPor || "-")} em ${h(dataHora(d.criadoEm))}</div>
  </section>
  ${d.semDocumento ? `<section class="painel grupo"><h3>Documento para o cliente</h3>
    <p class="dica">Arquivado sem documento: o cliente não chegou a assinar o contrato, então a venda só foi limpa e o distrato guardado aqui.</p></section>` : `
  ${ST.limpar && ST.grava && d.vendaLimpaEm && ["RASCUNHO", "DOCUMENTO"].includes(d.situacao) ? `<section class="painel grupo"><h3>Contrato não assinado?</h3>
    <p class="dica">Se o cliente nem assinou o contrato, não precisa de documento: a venda já foi limpa e o distrato pode ser arquivado.</p>
    <div class="botoes"><button type="button" class="btn pri" id="arquivar">Arquivar sem documento</button></div></section>` : ""}
  <section class="painel grupo">
    <h3>Documento para o cliente</h3>
    ${d.situacao === "RASCUNHO" || d.situacao === "DOCUMENTO" ? (f.length ? `<div class="aviso at">Antes de gerar, falta:<ul class="faltam">${f.map((x) => `<li>${h(x)}</li>`).join("")}</ul></div>` : "") : ""}
    <div class="botoes">
      ${edita ? `<button type="button" class="btn pri" id="gerar"${f.length ? " disabled" : ""}>${d.temDocumento ? "Gerar de novo" : "Gerar o documento"}</button>` : ""}
      ${d.temDocumento ? '<button type="button" class="btn" data-pdf="documento">Ver o documento</button>' : ""}
      ${d.assinado ? '<button type="button" class="btn" data-pdf="assinado">Ver o assinado</button>' : ""}
    </div>
    <p class="dica">O texto é o dos distratos já assinados na Clicksign (8 cláusulas, foro de Goiânia), com as partes qualificadas como no contrato. Mudar um valor depois de gerar volta o distrato a rascunho. O envio pela Clicksign aparece abaixo quando estiver ligado.</p>
  </section>`}
  ${quemAssinaHtml(d, edita)}
  ${ST.clicksign && ST.grava && d.situacao === "DOCUMENTO" ? `<section class="painel grupo"><h3>Assinatura na Clicksign</h3>
    <div class="botoes"><button type="button" class="btn pri" id="cs-enviar">Enviar para assinatura</button></div>
    <p class="dica">Vai o PDF gerado, para as pessoas da lista acima, com autenticação por e-mail.</p></section>` : ""}
  ${ST.mc && ST.grava && !["CONCLUIDO", "CANCELADO"].includes(d.situacao) ? mcHtml(d) : ""}
  ${ST.limpar && ST.grava && !d.vendaLimpaEm && (["DOCUMENTO", "ENVIADO", "ASSINADO", "CONCLUIDO"].includes(d.situacao) || (d.mcPreviaEm && d.situacao !== "CANCELADO")) ? limparHtml(d) : ""}
  ${d.vendaLimpaEm ? `<section class="painel resumo">Venda limpa em ${h(dataHora(d.vendaLimpaEm))}: a casa voltou para venda. A cópia de como estava fica no histórico.</section>` : ""}
  <section class="painel grupo">
    <h3>Valores e motivo</h3>
    <div class="grade" id="campos">${CAMPOS.filter((c) => visivel(c[0], d)).map((c) => campoHtml(c, d, sug, edita)).join("")}</div>
    ${edita ? '<div class="botoes"><button type="button" class="btn pri" id="salvar">Salvar</button></div>' : ""}
  </section>
  <section class="painel grupo">
    <h3>Comentários da negociação</h3>
    ${ST.grava && d.situacao !== "CANCELADO" ? '<textarea id="com-txt" rows="2" placeholder="Escreva um comentário…" aria-label="Comentário"></textarea><div class="botoes"><button type="button" class="btn" id="com-ok">Comentar</button></div>' : ""}
    <div class="evs">${eventos.length ? eventos.map((e) => `<div class="ev ${h(e.tipo)}"><span class="q">${h(e.autor || "-")} · ${h(dataHora(e.quando))}${e.tipo === "COMENTARIO_VENDA" ? " · veio da venda" : e.tipo === "HISTORICO" ? " · histórico" : ""}</span>${h(e.texto)}</div>`).join("") : '<span class="resumo">Nenhum comentário.</span>'}</div>
  </section>
  ${antes.length ? `<section class="painel"><details class="mais"><summary>Como a venda estava ao abrir o distrato (${antes.length} campos)</summary>
    <dl class="kv">${antes.map(([k, v]) => `<dt>${h(k)}</dt><dd>${h(Array.isArray(v) ? v.map((x) => (x && x.nome) || x).join(", ") : typeof v === "object" ? (v.nome || v.url || JSON.stringify(v)) : v)}</dd>`).join("")}</dl></details></section>` : ""}
  ${ST.grava && !["CONCLUIDO", "CANCELADO"].includes(d.situacao) ? encerrarHtml(d) : ""}`;
  $("#voltar").onclick = () => listar();
  APP.querySelectorAll("[data-pdf]").forEach((b) => b.onclick = () => verPdf(b.dataset.pdf, b));
  const g = $("#gerar"); if (g) g.onclick = gerar;
  const s = $("#salvar"); if (s) s.onclick = salvar;
  ["motivoTipo", "tratamento"].forEach((k) => { const el = $("#c-" + k); if (el && edita) el.onchange = () => { coletar(true); pintarDistrato(); }; });
  APP.querySelectorAll("#campos input,#campos select,#campos textarea").forEach((el) => el.addEventListener("input", () => el.classList.add("alterado")));
  const co = $("#com-ok"); if (co) co.onclick = comentar;
  const qs = $("#qa-salvar"); if (qs) qs.onclick = salvarQuemAssina;
  ligarTroca();
  const ce = $("#cs-enviar"); if (ce) ce.onclick = enviarCs;
  const ca2 = $("#cs-atualizar"); if (ca2) ca2.onclick = () => lerAssinaturas(true);
  const rv = $("#cs-reenviar"); if (rv) rv.onclick = reenviarCs;
  const mp = $("#mc-previa"); if (mp) mp.onclick = pedirPreviaMc;
  const lv = $("#lp-ver"); if (lv) lv.onclick = () => limpar(false);
  const lk = $("#lp-ok"); if (lk) lk.onclick = () => limpar(true);
  const aq = $("#arquivar"); if (aq) aq.onclick = arquivar;
  const lc = $("#lp-ciente"); if (lc) lc.onchange = () => { $("#lp-ok").disabled = !lc.checked; };
  const cc = $("#concluir"); if (cc) cc.onclick = () => situacao("CONCLUIDO");
  const ca = $("#cancelar"); if (ca) ca.onclick = () => situacao("CANCELADO");
  $("#rodape").textContent = "Distrato " + d.id.slice(0, 8) + " · venda " + d.vendaPagina.slice(0, 8);
  montarJanela();
}
/* lê a tela; local=true só guarda no ST.d (para repintar sem perder o digitado) */
function coletar(local) {
  const d = ST.d, mud = {};
  CAMPOS.forEach(([k, , tipo]) => {
    const el = $("#c-" + k); if (!el || el.disabled) return;
    let v = el.value.trim();
    if (tipo === "valor") v = v === "" ? null : v;
    else if (tipo === "int") v = v === "" ? null : Number(v);
    else if (tipo === "data") v = v || null;
    const antes = d[k] == null ? null : d[k];
    const igual = tipo === "valor" ? (v == null ? antes == null : antes != null && numDt(v) === Number(antes)) : String(v ?? "") === String(antes ?? "");
    if (!igual || el.dataset.sug || (tipo === "int" && antes == null && v != null)) mud[k] = v;
  });
  if (local) Object.entries(mud).forEach(([k, v]) => { d[k] = CAMPOS.find((c) => c[0] === k)[2] === "valor" && v != null ? numDt(v) : v; });
  return mud;
}
async function salvar() {
  const mud = coletar(false);
  if (!Object.keys(mud).length) { toast("Nada mudou."); return; }
  const bt = $("#salvar"); bt.disabled = true; bt.textContent = "Salvando…";
  const r = await api("salvar", { id: ST.d.id, dados: mud });
  if (!r.ok) { bt.disabled = false; bt.textContent = "Salvar"; toast(msgErro(r), true); return; }
  ST.d = Object.assign(ST.d, r.distrato); pintarDistrato(); toast("Salvo.");
}
async function gerar() {
  const mud = coletar(false);
  if (Object.keys(mud).length) { await salvar(); if (Object.keys(coletar(false)).length) return; }
  const bt = $("#gerar"); bt.disabled = true; bt.textContent = "Gerando o PDF…";
  const r = await post("/api/venda/distratoDocumento", { pageId: ST.d.vendaPagina, id: ST.d.id });
  if (!r.ok) { bt.disabled = false; bt.textContent = ST.d.temDocumento ? "Gerar de novo" : "Gerar o documento"; toast(msgErro(r), true); return; }
  toast("Documento gerado.");
  await abrir(ST.d.id, true);
  const v = APP.querySelector('[data-pdf="documento"]'); if (v) verPdf("documento", v);
}
async function verPdf(qual, bt) {
  bt.disabled = true;
  const r = await api("pdf", { id: ST.d.id, qual });
  bt.disabled = false;
  if (!r.ok) { toast(msgErro(r), true); return; }
  const fundo = document.createElement("div"); fundo.className = "fundo";
  fundo.innerHTML = `<div class="jan pdfjan" role="dialog" aria-modal="true" aria-label="Documento"><h2><span>${qual === "assinado" ? "Distrato assinado" : "Distrato para assinar"}</span>
    <a class="btn" href="${h(r.url)}" target="_blank" rel="noopener">Abrir</a><button type="button" class="btn" aria-label="Fechar">×</button></h2>
    <iframe src="${h(r.url)}" title="PDF do distrato"></iframe></div>`;
  document.body.appendChild(fundo);
  const fechar = () => { fundo.remove(); document.removeEventListener("keydown", tecla); };
  const tecla = (e) => { if (e.key === "Escape") fechar(); };
  document.addEventListener("keydown", tecla);
  fundo.querySelector('button[aria-label="Fechar"]').onclick = fechar;
  fundo.onclick = (e) => { if (e.target === fundo) fechar(); };
}
async function comentar() {
  const t = $("#com-txt").value.trim(); if (!t) { toast(ERROS.TEXTO_VAZIO, true); return; }
  const bt = $("#com-ok"); bt.disabled = true;
  const r = await api("comentar", { id: ST.d.id, texto: t });
  bt.disabled = false;
  if (!r.ok) { toast(msgErro(r), true); return; }
  ST.d.eventos = (ST.d.eventos || []).concat([{ id: r.id, tipo: "COMENTARIO", autor: SESS.n || SESS.u || "você", texto: t, quando: new Date().toISOString() }]);
  coletar(true); pintarDistrato();
}
/* 22/12 (dono, "Assinado fora"): do rascunho ou do documento dá para concluir quando o distrato foi assinado fora do portal */
function encerrarHtml(d) {
  const aberto = ["RASCUNHO", "DOCUMENTO"].includes(d.situacao);
  return `<section class="painel grupo"><h3>Encerrar</h3>
    ${d.situacao === "ENVIADO" ? '<p class="dica">Está enviado para assinatura na Clicksign. Dá para concluir quando todos assinarem.</p>' : `
    <label class="f">Motivo (obrigatório para ${aberto ? "cancelar ou concluir" : "concluir"})<textarea id="sit-txt" rows="2"></textarea></label>
    ${aberto ? '<label class="f">PDF assinado fora do portal (opcional, até 8 MB)<input type="file" id="sit-pdf" accept="application/pdf"></label>' : ""}
    <div class="botoes"><button type="button" class="btn" id="concluir">${aberto ? "Concluir: assinado fora" : "Marcar como concluído"}</button>${aberto ? '<button type="button" class="btn perigo" id="cancelar">Cancelar o distrato</button>' : ""}</div>`}</section>`;
}
const b64De = (arq) => new Promise((ok, falha) => { const l = new FileReader(); l.onload = () => ok(String(l.result).split(",")[1] || ""); l.onerror = falha; l.readAsDataURL(arq); });
async function concluirFora(motivo) {
  const arq = ($("#sit-pdf") || {}).files, f = arq && arq[0];
  if (f && f.size > 8 * 1024 * 1024) { toast("O PDF passa de 8 MB.", true); return; }
  const bt = $("#concluir"); bt.disabled = true; bt.textContent = "Concluindo…";
  const corpo = { id: ST.d.id, motivo };
  if (f) corpo.pdf = await b64De(f);
  const r = await api("concluirFora", corpo);
  if (!r.ok) { bt.disabled = false; bt.textContent = "Concluir: assinado fora"; toast(msgErro(r), true); return; }
  toast("Distrato concluído."); abrir(ST.d.id, true);
}
async function situacao(sit) {
  const m = $("#sit-txt").value.trim(); if (!m) { toast(ERROS.MOTIVO_FALTA, true); return; }
  if (sit === "CONCLUIDO" && ["RASCUNHO", "DOCUMENTO"].includes(ST.d.situacao)) return concluirFora(m);
  const r = await api("situacao", { id: ST.d.id, situacao: sit, motivo: m });
  if (!r.ok) { toast(msgErro(r), true); return; }
  toast(sit === "CANCELADO" ? "Distrato cancelado." : "Distrato concluído."); abrir(ST.d.id, true);
}
iniciar();

/* ---------------- quem assina, Mais Controle, limpar a venda, Clicksign (0127) ---------------- */
/* 22/12 (dono, "gosto da tela do condomínio"): depois do envio, quem assinou e quem falta, como na aba Contrato da casa */
const SIG = { assinou: ["ass-ok", "✓ assinou"], recusou: ["ass-rec", "✗ recusou"], pendente: ["ass-pend", "⏳ pendente"] };
function acompanhaHtml(d) {
  const a = ST.ass && ST.ass.id === d.id ? ST.ass : {}, envio = d.situacao === "ENVIADO";
  const sit = new Map((a.lista || []).map((x) => [x.email, x]));
  const l = d.signatarios || [], falta = (a.lista || []).filter((x) => x.situacao === "pendente").length;
  return `<section class="painel grupo"><h3>Assinatura na Clicksign</h3>
    <p class="ass-sit">Situação: <b>${h(SITU[d.situacao] || d.situacao)}</b>${a.lendo ? " · consultando…" : ""}</p>
    <ul class="ass-lista">${l.map((s, i) => { const x = sit.get(String(s.email || "").trim().toLowerCase()), r = x && (SIG[x.situacao] || SIG.pendente);
      return `<li><span><b>${h(s.nome)}</b> (${h(s.papel)})</span> <span class="ass-data">- ${h(s.email || "sem e-mail")}</span>${r ? ` <b class="${r[0]}">${r[1]}</b>${x.data && x.situacao !== "pendente" ? ` <span class="ass-data">em ${h(dataHora(x.data))}</span>` : ""}` : ""}${envio && s.email && (!x || x.situacao === "pendente") ? (ST.trocando === i
        ? `<label class="f">E-mail novo<input type="email" id="tr-email" autocomplete="off"></label><div class="botoes"><button type="button" class="btn pri" id="tr-ok" data-tr="${i}">Trocar e enviar</button><button type="button" class="btn" data-tr="-1">Voltar</button></div>`
        : ` <button type="button" class="btn" data-tr="${i}">Trocar e-mail</button>`) : ""}</li>`; }).join("")}</ul>
    <div class="botoes"><button type="button" class="btn" id="cs-atualizar"${a.lendo ? " disabled" : ""}>Atualizar situação</button>${envio && falta ? '<button type="button" class="btn" id="cs-reenviar">Reenviar link de assinatura</button>' : ""}</div>
    ${a.erro ? `<p class="dica" role="status">${h(a.erro)}</p>` : ""}
    ${envio ? '<p class="dica">Quando todos assinarem, o PDF assinado aparece aqui. Trocar o e-mail não cancela o envio.</p>' : ""}</section>`;
}
const acompanha = (d) => !!(ST.clicksign && ST.grava && d.envelopeId);
/* consulta a Clicksign; avisar = o botão Atualizar situação (a leitura sozinha, ao abrir, não solta aviso) */
async function lerAssinaturas(avisar) {
  const d = ST.d, id = d.id, antes = d.situacao;
  ST.ass = { id, lista: ST.ass && ST.ass.id === id ? ST.ass.lista : null, lendo: true };
  repintar();
  const r = await api("clicksign", { id });
  if (!ST.d || ST.d.id !== id) return;
  ST.ass = { id, lista: r.ok && r.assinaturas ? r.assinaturas : ST.ass.lista, lendo: false,
    erro: r.ok ? (r.assinaturas === null ? "Não consegui ler quem já assinou. Toque em Atualizar situação." : "") : msgErro(r) };
  if (avisar) toast(!r.ok ? msgErro(r) : r.situacaoClicksign === "closed" ? "Assinado por todos." : r.situacaoClicksign === "canceled" ? "Cancelado na Clicksign." : antes === "ENVIADO" ? "Ainda aguardando assinaturas." : "Situação atualizada.", !r.ok);
  if (r.ok && r.distrato && r.distrato.situacao !== antes) return abrir(id, true);
  repintar();
}
function repintar() {   // sem perder o que está digitado
  const c = $("#com-txt"), e = $("#tr-email"), cv = c && c.value, ev = e && e.value;
  pintarDistrato();
  if (cv && $("#com-txt")) $("#com-txt").value = cv;
  if (ev && $("#tr-email")) $("#tr-email").value = ev;
}
async function reenviarCs() {
  if (!confirm("Reenviar o link de assinatura para quem ainda não assinou?")) return;
  const bt = $("#cs-reenviar"); bt.disabled = true; bt.textContent = "Reenviando…";
  const r = await api("reenviar", { id: ST.d.id });
  if (!r.ok) { bt.disabled = false; bt.textContent = "Reenviar link de assinatura"; toast(r.erro === "REENVIO_RECENTE" ? "O link já foi reenviado há pouco. Espere " + r.minutos + " min." : r.erro === "NINGUEM_PENDENTE" ? "Não falta ninguém assinar." : TROCA_ERROS[r.erro] || msgErro(r), true); return; }
  toast("Link reenviado para quem falta assinar.");
  abrir(ST.d.id, true);
}
function quemAssinaHtml(d, edita) {
  const l = d.signatarios || [];
  if (acompanha(d)) return acompanhaHtml(d);
  if (!l.length && !d.temDocumento) return "";
  const ed = edita && ST.grava;
  const troca = ST.clicksign && ST.grava && d.situacao === "ENVIADO";   // 22/12: trocar o e-mail depois do envio, sem cancelar
  return `<section class="painel grupo"><h3>Quem assina</h3>
    ${l.length ? `<div class="evs">${l.map((s, i) => `<div class="ev"><span class="q">${h(s.papel)}</span>${h(s.nome)}
      ${ed ? `<label class="f" style="margin-top:6px">E-mail<input type="email" data-qa="${i}" value="${h(s.email || "")}" autocomplete="off"></label>` : `<br><span class="resumo">${h(s.email || "sem e-mail")}</span>`}${troca && s.email ? (ST.trocando === i
        ? `<label class="f" style="margin-top:6px">E-mail novo<input type="email" id="tr-email" autocomplete="off"></label><div class="botoes"><button type="button" class="btn pri" id="tr-ok" data-tr="${i}">Trocar e enviar</button><button type="button" class="btn" data-tr="-1">Voltar</button></div>`
        : `<div class="botoes"><button type="button" class="btn" data-tr="${i}">Trocar e-mail</button></div>`) : ""}</div>`).join("")}</div>`
      : '<p class="dica">A lista sai do cadastro do contrato quando o documento é gerado.</p>'}
    ${ed && l.length ? '<div class="botoes"><button type="button" class="btn" id="qa-salvar">Salvar e-mails</button></div>' : ""}
    <p class="dica">São os mesmos do contrato (compradores, vendedor e testemunhas), sem corretor. Corrigir aqui vale só para este distrato.</p>${troca ? '<p class="dica">Trocar o e-mail não cancela o envio: quem já assinou continua assinado e só o e-mail novo recebe o link.</p>' : ""}</section>`;
}
function ligarTroca() {   // usado pelas duas telas (casa de rua e condomínio); no envio não há campo para preservar
  APP.querySelectorAll("[data-tr]").forEach((b) => b.onclick = () => {
    const n = Number(b.dataset.tr);
    if (b.id === "tr-ok") return trocarEmail(n);
    ST.trocando = n < 0 ? null : n;
    pintarDistrato();
  });
}
async function trocarEmail(i) {
  const s = (ST.d.signatarios || [])[i], el = $("#tr-email"), para = el ? el.value.trim() : "";
  if (!s || !para) { toast("Digite o e-mail novo.", true); return; }
  const bt = $("#tr-ok"); bt.disabled = true; bt.textContent = "Trocando…";
  const r = await api("trocarEmail", { id: ST.d.id, de: s.email, para });
  if (!r.ok) { bt.disabled = false; bt.textContent = "Trocar e enviar"; toast(TROCA_ERROS[r.erro] || msgErro(r), true); return; }
  ST.trocando = null;
  toast(r.aviso === "NOTIFICACAO_FALHOU" ? "E-mail trocado, mas o aviso da Clicksign falhou." : r.aviso === "LISTA_NAO_GRAVADA" ? "Trocado na Clicksign, mas a lista daqui não atualizou." : "E-mail trocado. O link foi para o e-mail novo.");
  abrir(ST.d.id, true);
}
const TROCA_ERROS = {
  SIGNATARIO_JA_ASSINOU: "Essa pessoa já assinou: o e-mail não muda mais.",
  SIGNATARIO_NAO_ACHADO: "Não achei essa pessoa no envio da Clicksign. Toque em Atualizar situação.",
  ENVELOPE_NAO_ATIVO: "O envio não está mais aguardando assinaturas. Toque em Atualizar situação.",
  EMAIL_INVALIDO: "E-mail inválido.", EMAIL_IGUAL: "É o mesmo e-mail de antes.", EMAIL_REPETIDO: "Esse e-mail já é de outro assinante.",
  TROCA_INCOMPLETA: "A troca ficou pela metade na Clicksign. Não tente de novo: confira o envelope lá.",
  DISTRATO_OCUPADO: "Já tem uma troca em andamento. Aguarde um instante.",
};
async function salvarQuemAssina() {
  const l = (ST.d.signatarios || []).map((s, i) => { const el = APP.querySelector(`[data-qa="${i}"]`); return Object.assign({}, s, { email: el ? el.value.trim() : s.email }); });
  const bt = $("#qa-salvar"); bt.disabled = true;
  const r = await api("signatarios", { id: ST.d.id, lista: l });
  bt.disabled = false;
  if (!r.ok) { toast(msgErro(r), true); return; }
  coletar(true); ST.d = Object.assign(ST.d, r.distrato); pintarDistrato(); toast("E-mails salvos.");
}
function mcHtml(d) {
  const e = ST.mcEstado || {};
  return `<section class="painel grupo"><h3>Mais Controle</h3>
    ${e.vendaId ? `<p class="dica">Venda lançada no Mais Controle pelo robô.${d.mcPreviaEm ? " Prévia pedida em " + h(dataHora(d.mcPreviaEm)) + "." : ""}</p>
      ${e.estado ? `<div class="ev">${h(e.estado)}</div>` : ""}
      <div class="botoes"><button type="button" class="btn" id="mc-previa">Pedir prévia ao robô</button></div>
      <p class="dica">A prévia só lê o Mais Controle e mostra aqui o que mudaria (em alguns minutos; abra o distrato de novo para ver). Lançar de verdade ainda é feito fora do portal novo.</p>`
      : '<p class="dica">Esta venda não tem venda lançada pelo robô no Mais Controle. Se foi lançada à mão, acerte lá à mão.</p>'}</section>`;
}
async function pedirPreviaMc() {
  const bt = $("#mc-previa"); bt.disabled = true;
  const r = await api("mcPrevia", { id: ST.d.id });
  bt.disabled = false;
  if (!r.ok) { toast(msgErro(r), true); return; }
  toast(r.semErp ? "Sem venda no Mais Controle." : r.repetido ? "Já pedido há pouco; aguarde o robô." : "Prévia pedida ao robô.");
  if (r.distrato) { coletar(true); ST.d = Object.assign(ST.d, r.distrato); pintarDistrato(); }
}
function limparHtml(d) {
  const p = ST.plano;
  return `<section class="painel grupo"><h3>Limpar a venda</h3>
    <p class="dica">Apaga da venda os dados do comprador e da negociação e manda as atividades da venda para a lixeira, para a casa voltar a ficar à venda. Ficam os dados da casa (endereço, matrícula, alvará, fotos...). <b>Não tem como desfazer pelo site</b>; a cópia de antes fica no histórico deste distrato.</p>
    ${p ? `<div class="ev"><span class="q">O que acontece</span>${p.limpar.length} campos serão limpos e ${p.atividades} atividades irão para a lixeira.${p.limpar.length ? "\nCampos: " + h(p.limpar.join(", ")) : ""}</div>
      ${p.mcVendaId ? '<label class="ac"><input type="checkbox" id="lp-mc"> O Mais Controle desta venda já foi acertado</label>' : ""}
      <label class="ac"><input type="checkbox" id="lp-ciente"> Entendi que não tem como desfazer pelo site</label>
      <div class="botoes"><button type="button" class="btn perigo" id="lp-ok" disabled>Limpar a venda agora</button></div>`
      : '<div class="botoes"><button type="button" class="btn" id="lp-ver">Ver o que será limpo</button></div>'}</section>`;
}
async function limpar(valer) {
  const bt = $(valer ? "#lp-ok" : "#lp-ver"); bt.disabled = true;
  const corpo = { id: ST.d.id };
  if (valer) { corpo.confirmar = "LIMPAR"; const mc = $("#lp-mc"); if (mc) corpo.mcResolvido = mc.checked; }
  const r = await api("limpar", corpo);
  bt.disabled = false;
  if (!r.ok) { toast(msgErro(r), true); return; }
  coletar(true);
  if (r.previa) { ST.plano = r; pintarDistrato(); return; }
  ST.d = Object.assign(ST.d, r.distrato); ST.plano = null; toast("Venda limpa.");
  abrir(ST.d.id, true);
}
// 16/12 (dono): contrato não assinado = só limpar a venda e arquivar aqui, sem documento (PORTAL-API 0175)
async function arquivar() {
  const bt = $("#arquivar"); bt.disabled = true;
  const r = await api("arquivar", { id: ST.d.id });
  bt.disabled = false;
  if (!r.ok) { toast(msgErro(r), true); return; }
  toast("Distrato arquivado.");
  abrir(ST.d.id, true);
}
async function enviarCs() {
  const bt = $("#cs-enviar"); bt.disabled = true; bt.textContent = "Enviando…";
  const r = await api("enviar", { id: ST.d.id });
  if (!r.ok) { bt.disabled = false; bt.textContent = "Enviar para assinatura"; toast(msgErro(r), true); return; }
  toast(r.aviso ? "Enviado, mas o aviso por e-mail falhou." : "Enviado para assinatura."); await abrir(ST.d.id, true);
  if (ST.d && ST.d.tipoVenda === "CONDOMINIO") tirarVenda();   // 22/12 (dono): a venda sai já no envio
}
