"use strict";
/* ===== CONTRATOS E TERMOS (16/12/26, pedido do dono) ============================
 * Gera pelo portal os documentos que antes iam em Word para a Clicksign: comodato de
 * equipamento, empreitada global (investidor contrata a construtora) e termo de
 * recebimento do imóvel (entrega de chaves da casa de rua e do condomínio).
 * Tudo pelo programa novo (PORTAL-API /api/documentos/*, migration 0135, chave
 * docAvulsos): o texto sai do modelo do servidor, o PDF fica no Storage e o envio cria o
 * envelope na Clicksign. Nada passa pelo Apps Script.
 * Dados pessoais (CPF, e-mail) NÃO ficam guardados no navegador e nenhum nome real fica
 * neste arquivo (repositório público).
 * ============================================================================= */
(() => {   // tudo isolado: o app.js já tem esc, toast etc.
/* 16/12 (pedido do dono): a tela própria saiu. O gerador abre dentro de Arquivos (arquivos.html), num painel com
   ?embed=1. Quem abrir contratos-termos.html direto vai para Arquivos. */
const Q0 = new URLSearchParams(location.search);
const EMB = Q0.has("embed") && window.parent !== window;
if (!EMB) {
  const h = Q0.get("doc") ? "#doc:" + Q0.get("doc") : "";
  location.replace("arquivos.html" + h);
  return;
}
document.documentElement.classList.add("emb");
const avisar = (ct, extra) => { try { window.parent.postMessage(Object.assign({ ct }, extra || {}), location.origin); } catch (e) { /* sem pai */ } };
const SESS = exigirSessao();
const $ = (s, r) => (r || document).querySelector(s);
const $$ = (s, r) => Array.from((r || document).querySelectorAll(s));
const APP = $("#app");
const ST = { modelos: [], cad: { empresas: [], investidores: [], pessoas: [] }, docs: [], busca: "", situacao: "", doc: null, grava: false };
const SITUACOES = { RASCUNHO: "Rascunho", GERADO: "PDF pronto", ENVIADO: "Na Clicksign", ASSINADO: "Assinado", CANCELADO: "Cancelado" };
const ESTADOS = ["solteiro(a)", "casado(a)", "divorciado(a)", "viúvo(a)", "separado(a) judicialmente", "união estável"];
const REGIMES = ["comunhão parcial de bens", "comunhão universal de bens", "separação total de bens", "separação obrigatória de bens", "participação final nos aquestos"];
const ERROS = {
  AREA_DESLIGADA: "O gerador de contratos ainda está em teste (só ADM).",
  SEM_PERMISSAO: "Seu login só pode ver esta área.",
  FALTAM_DADOS: "Faltam dados",
  GERE_O_PDF: "Gere o PDF antes de enviar.",
  JA_ENVIADO: "Este documento já foi enviado; para mudar, cancele e faça outro.",
  JA_ASSINADO: "Documento já assinado: não dá para cancelar por aqui.",
  CLICKSIGN_FALHOU: "A Clicksign recusou",
  PDF_NAO_CONFIGURADO: "O gerador de PDF não está configurado no servidor.",
  PDF_LIMITE: "O gerador de PDF está ocupado. Tente de novo em 1 minuto.",
  PDF_FALHOU: "Não consegui gerar o PDF. Tente de novo.",
  VENDA_FORA_DO_ESPELHO: "Não achei essa venda.",
  PAGINA_INVALIDA: "Link ou código da venda inválido.",
  CPF_CNPJ_INVALIDO: "CPF/CNPJ precisa ter 11 ou 14 números.",
  EMAIL_INVALIDO: "E-mail inválido.",
  FALTA_NOME: "Informe o nome.",
  NAO_E_NOTA_FISCAL: "O arquivo não parece uma nota fiscal.",
  NOTA_SEM_ITENS: "Não achei os produtos na nota. Preencha à mão.",
  CHAVE_IA_FALTANDO: "A leitura por IA não está configurada no servidor.",
  TIPO_DE_ARQUIVO: "Use PDF, JPG, PNG ou WEBP.",
  VALOR_INVALIDO: "Valor inválido",
  DATA_INVALIDA: "Data inválida",
  NUMERO_INVALIDO: "Número inválido",
};
const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const digitos = (s) => String(s || "").replace(/\D/g, "");
const hoje = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
const dataHora = (s) => { if (!s) return ""; const d = new Date(s); return isNaN(d) ? "" : d.toLocaleDateString("pt-BR") + " " + d.toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" }); };
let _tt = null;
function toast(t, erro) { let e = $(".toast"); if (!e) { e = document.createElement("div"); e.className = "toast"; e.setAttribute("role", "status"); document.body.appendChild(e); } e.textContent = t; e.classList.toggle("erro", !!erro); e.classList.remove("hide"); clearTimeout(_tt); _tt = setTimeout(() => e.classList.add("hide"), erro ? 7000 : 2600); }
function msgErro(r) {
  const c = String((r && r.erro) || "erro");
  let t = ERROS[c] || (typeof erroTexto === "function" ? erroTexto(c) : c);
  if (r && r.faltam && r.faltam.length) t += ": " + r.faltam.join(", ");
  if (r && r.campo) t += " (" + r.campo + ")";
  if (r && r.passo) t += " no passo " + r.passo + (r.detalhe ? " — " + r.detalhe : "");
  return t;
}
async function api(acao, corpo, metodo) {
  try {
    const r = await fetch("/api/documentos/" + acao, { method: metodo || "POST", cache: "no-store",
      headers: { "X-Sessao": SESS.token, "content-type": "application/json" }, body: metodo === "GET" ? undefined : JSON.stringify(corpo || {}) });
    const j = await r.json().catch(() => null);
    return j || { ok: false, erro: "Resposta vazia do servidor (" + r.status + ")" };
  } catch (e) { return { ok: false, erro: "Sem conexão com o servidor — tente de novo." }; }
}
const modelo = (t) => ST.modelos.find((m) => m.tipo === t);

/* ---------------- início ---------------- */
async function iniciar() {
  const lig = await api("ligada", null, "GET");
  if (!lig.ok || !lig.ligada) { APP.innerHTML = '<div class="aviso at">' + esc(ERROS.AREA_DESLIGADA) + "</div>"; return; }
  ST.grava = !!lig.grava;
  const [m, c, l] = await Promise.all([api("modelos"), api("cadastros"), api("listar")]);
  if (!m.ok) { APP.innerHTML = '<div class="aviso erro">' + esc(msgErro(m)) + "</div>"; return; }
  ST.modelos = m.modelos; if (c.ok) ST.cad = c; ST.docs = l.ok ? l.documentos : [];
  const q = new URLSearchParams(location.search);
  if (q.get("controle")) return controle();
  if (q.get("doc")) return abrir(q.get("doc"));
  if (q.get("tipo") && modelo(q.get("tipo"))) { novo(q.get("tipo")); if (q.get("venda")) { $("#venda-id").value = q.get("venda"); puxarVenda(); } return; }
  lista();
}

/* ---------------- lista ---------------- */
function lista() {
  if (EMB) { avisar("fechar"); return; }
  ST.doc = null;
  history.replaceState(null, "", location.pathname);
  APP.innerHTML = '<div class="painel barra">' +
    '<input type="search" id="busca" placeholder="Buscar por nome, imóvel, equipamento…" value="' + esc(ST.busca) + '" aria-label="Buscar">' +
    '<select id="sit" aria-label="Situação"><option value="">Todas as situações</option>' +
    Object.entries(SITUACOES).map(([k, v]) => '<option value="' + k + '"' + (ST.situacao === k ? " selected" : "") + ">" + v + "</option>").join("") + "</select>" +
    (ST.grava ? '<button class="btn pri" id="novo">+ Novo documento</button>' : "") + "</div>" +
    '<div id="docs" class="lista"></div>' +
    '<div class="grupo" id="guardados"><h3>Já guardados no portal (Arquivos)</h3><p class="dica">Os comodatos e documentos que já estavam em Processos e Arquivos, por pasta. Clique para abrir lá.</p><div id="pastas" class="dica">Carregando…</div></div>';
  $("#busca").oninput = () => { ST.busca = $("#busca").value; pintarLista(); };
  $("#sit").onchange = () => { ST.situacao = $("#sit").value; pintarLista(); };
  if ($("#novo")) $("#novo").onclick = escolherTipo;
  pintarLista();
  pastas();
}
/* 16/12 (pedido do dono): os comodatos e afins que já estão na base de Arquivos do portal (arquivos.html), agrupados pela
   Categoria, que vira a pasta. Só lê (procLista, a mesma ação da tela de Arquivos); abrir leva para lá. */
async function pastas() {
  const el = $("#pastas");
  let r = null;
  try { r = await ler({ action: "procLista", base: "arq" }, "arquivos"); } catch (e) { r = null; }
  if (!el.isConnected) return;
  const l = (r && r.ok && Array.isArray(r.processos)) ? r.processos : [];
  if (!l.length) { el.textContent = r && r.ok ? "Nenhum arquivo guardado." : "Não consegui ler os Arquivos agora."; return; }
  const grupos = {};
  for (const p of l) for (const c of (p.categorias && p.categorias.length ? p.categorias : ["Sem pasta"])) (grupos[c] = grupos[c] || []).push(p);
  const ordem = Object.keys(grupos).sort((a, b) => (b === "COMODATOS") - (a === "COMODATOS") || a.localeCompare(b, "pt-BR"));
  el.className = "";
  el.innerHTML = ordem.map((c) => '<details class="mais pasta"' + (c === "COMODATOS" ? " open" : "") + '><summary>📁 ' + esc(c) + " (" + grupos[c].length + ")</summary>" +
    '<div class="lista">' + grupos[c].sort((a, b) => String(a.titulo).localeCompare(String(b.titulo), "pt-BR")).map((p) =>
      '<a class="cart" target="_blank" rel="noopener" href="arquivos.html#' + encodeURIComponent(p.id) + '"><div class="top"><span class="nome">' + esc(p.titulo || "(sem título)") + "</span></div>" +
      '<div class="sub">' + esc(p.status || "") + "</div></a>").join("") + "</div></details>").join("");
}
function pintarLista() {
  const b = ST.busca.trim().toLowerCase();
  const l = ST.docs.filter((d) => (!ST.situacao || d.situacao === ST.situacao) && (!b || (d.titulo + " " + d.resumo).toLowerCase().includes(b)));
  $("#docs").innerHTML = l.length ? l.map((d) => '<button class="cart" data-id="' + esc(d.id) + '"><div class="top"><span class="nome">' + esc(d.titulo) + '</span><span class="selo ' + esc(d.situacao) + '">' +
    esc(SITUACOES[d.situacao] || d.situacao) + '</span></div><div class="sub">' + esc(d.resumo || "—") + '</div><div class="sub">Criado por ' + esc(d.criadoPor || "—") + " em " + esc(dataHora(d.criadoEm)) + "</div></button>").join("")
    : '<div class="carregando">' + (ST.docs.length ? "Nada com esse filtro." : "Nenhum documento ainda. Use “+ Novo documento”.") + "</div>";
  $$("#docs .cart").forEach((x) => { x.onclick = () => abrir(x.dataset.id); });
}
function escolherTipo() {
  janela("Novo documento", '<p class="dica">Escolha o tipo. O texto sai do modelo padrão da empresa; você preenche só o que muda.</p><div class="tipos">' +
    ST.modelos.map((m) => '<button class="btn" data-t="' + esc(m.tipo) + '">' + esc(m.titulo) + "</button>").join("") + "</div>", "");
  $$(".jan .tipos .btn").forEach((x) => { x.onclick = () => { fecharJanela(); novo(x.dataset.t); }; });
}

/* ---------------- janela ---------------- */
function janela(titulo, corpo, rodape) {
  fecharJanela();
  const f = document.createElement("div");
  f.className = "fundo"; f.id = "fundo";
  f.innerHTML = '<div class="jan" role="dialog" aria-modal="true"><h2><span>' + esc(titulo) + '</span><button class="btn" id="jan-x" aria-label="Fechar">✕</button></h2><div class="corpo">' + corpo + "</div>" + (rodape ? '<div class="rod">' + rodape + "</div>" : "") + "</div>";
  f.onclick = (e) => { if (e.target === f) fecharJanela(); };
  document.body.appendChild(f);
  $("#jan-x").onclick = fecharJanela;
  return f;
}
function fecharJanela() { const f = $("#fundo"); if (f) f.remove(); }

/* ---------------- editor ---------------- */
function vazio(tipo) {
  const m = modelo(tipo), campos = {};
  for (const c of m.campos) { if (c.padrao) campos[c.c] = c.padrao; if (c.tipo === "data") campos[c.c] = hoje(); }
  return { campos, empresa: null, pessoas: [], secretaria: null, testemunhas: [], vendaPagina: "" };
}
function novo(tipo) {
  ST.doc = { id: null, tipo, titulo: modelo(tipo).titulo, situacao: "RASCUNHO", dados: vazio(tipo), eventos: [] };
  editor();
}
async function abrir(id) {
  APP.innerHTML = '<div class="carregando">Abrindo…</div>';
  const r = await api("abrir", { id });
  if (!r.ok) { toast(msgErro(r), true); return lista(); }
  ST.doc = r.doc;
  history.replaceState(null, "", location.pathname + "?embed=1&doc=" + encodeURIComponent(id));
  editor();
}
const editavel = () => ST.grava && ["RASCUNHO", "GERADO"].includes(ST.doc.situacao);

function campoHtml(c, v) {
  const id = "c-" + c.c, dis = editavel() ? "" : " disabled";
  let inp;
  if (c.tipo === "area" || c.tipo === "parcelas") inp = '<textarea id="' + id + '" data-c="' + esc(c.c) + '"' + dis + ">" + esc(v == null ? "" : v) + "</textarea>";
  else if (c.tipo === "data") inp = '<input type="date" id="' + id + '" data-c="' + esc(c.c) + '" value="' + esc(v || "") + '"' + dis + ">";
  else if (c.tipo === "valor") inp = '<input inputmode="decimal" id="' + id + '" data-c="' + esc(c.c) + '" value="' + esc(v == null ? "" : String(v).replace(".", ",")) + '" placeholder="0,00"' + dis + ">";
  else if (c.tipo === "inteiro") inp = '<input inputmode="numeric" id="' + id + '" data-c="' + esc(c.c) + '" value="' + esc(v || "") + '"' + dis + ">";
  else inp = '<input id="' + id + '" data-c="' + esc(c.c) + '" value="' + esc(v || "") + '"' + dis + ">";
  const largo = c.tipo === "area" || c.tipo === "parcelas";
  return '<label class="f"' + (largo ? ' style="grid-column:1/-1"' : "") + ">" + esc(c.rotulo) + inp + "</label>";
}
function opcoes(lista, rotulo) {
  return '<option value="">' + esc(rotulo) + "</option>" + lista.map((p, i) => '<option value="' + i + '">' + esc(p.nome) + "</option>").join("");
}
function inp(rot, k, v, extra) { return '<label class="f">' + esc(rot) + '<input data-k="' + k + '" value="' + esc(v || "") + '"' + (extra || "") + (editavel() ? "" : " disabled") + "></label>"; }
function sel(rot, k, v, lista) {
  const ops = ['<option value=""></option>'].concat(lista.map((x) => '<option' + (x === v ? " selected" : "") + ">" + esc(x) + "</option>"));
  if (v && !lista.includes(v)) ops.push("<option selected>" + esc(v) + "</option>");
  return '<label class="f">' + esc(rot) + '<select data-k="' + k + '"' + (editavel() ? "" : " disabled") + ">" + ops.join("") + "</select></label>";
}
/* um bloco de pessoa: tipo = empresa | pessoa | secretaria | testemunha */
function pessoaHtml(p, tipo, titulo, lista, i, cat) {
  p = p || {};
  const r = p.representante || {}, c = p.conjuge || {};
  let h = '<div class="pess" data-tipo="' + tipo + '" data-i="' + (i || 0) + '"' + (cat ? ' data-cat="' + esc(cat) + '"' : '') + '><div class="cab"><b>' + esc(titulo) + "</b>";
  if (editavel() && lista && lista.length) h += '<select class="escolher" style="flex:1 1 220px" aria-label="Escolher do cadastro">' + opcoes(lista, "Escolher do cadastro…") + "</select>";
  if (editavel() && (tipo === "pessoa" && i > 0)) h += '<button class="btn perigo tirar" type="button">Tirar</button>';
  h += '</div><div class="grade">' + inp(tipo === "empresa" ? "Razão social" : "Nome completo", "nome", p.nome);
  if (tipo === "secretaria") return h + inp("E-mail (assina por ele)", "email", p.email, ' type="email"') + inp("Telefone", "telefone", p.telefone) + "</div></div>";
  h += inp(tipo === "empresa" ? "CNPJ" : "CPF", "cpfCnpj", p.cpfCnpj, ' inputmode="numeric"');
  if (tipo === "testemunha") return h + inp("E-mail (assina por ele)", "email", p.email, ' type="email"') +
    (editavel() ? '<button class="btn guardar" type="button">Guardar como testemunha</button>' : "") + "</div></div>";
  if (tipo === "empresa") {
    h += inp("Endereço da sede", "endereco", p.endereco) + "</div>";
    h += '<div class="grade" data-sub="representante">' + inp("Representante (quem assina)", "nome", r.nome) + inp("CPF do representante", "cpf", r.cpf, ' inputmode="numeric"') +
      inp("E-mail do representante (assina por ele)", "email", r.email, ' type="email"') + inp("Cargo", "cargo", r.cargo, ' placeholder="sócio administrador"') +
      inp("Nacionalidade", "nacionalidade", r.nacionalidade) + sel("Estado civil", "estadoCivil", r.estadoCivil, ESTADOS) + inp("Profissão", "profissao", r.profissao) + "</div></div>";
    return h;
  }
  h += inp("E-mail (assina por ele)", "email", p.email, ' type="email"') + inp("RG", "rg", p.rg) + inp("Nacionalidade", "nacionalidade", p.nacionalidade) +
    sel("Estado civil", "estadoCivil", p.estadoCivil, ESTADOS) + inp("Profissão", "profissao", p.profissao) + inp("Endereço", "endereco", p.endereco) + "</div>";
  h += '<details class="mais"' + (c.nome ? " open" : "") + "><summary>Cônjuge (se for casado)</summary>" +
    '<div class="grade" data-sub="conjuge">' + inp("Nome do cônjuge", "nome", c.nome) + inp("CPF do cônjuge", "cpf", c.cpf, ' inputmode="numeric"') +
    inp("E-mail do cônjuge (se preencher, ele assina também)", "email", c.email, ' type="email"') + inp("Profissão do cônjuge", "profissao", c.profissao) + "</div>" +
    '<div class="grade">' + sel("Regime de bens", "regime", p.regime, REGIMES) + "</div></details>" +
    (cat && editavel() ? '<button class="btn guardar" type="button">Guardar no cadastro de ' + esc({ EMPREITEIRO: "empreiteiros", COLABORADOR: "colaboradores" }[cat] || "pessoas") + '</button>' : '') + "</div>";
  return h;
}
function lerPessoa(el) {
  if (!el) return null;
  const o = {};
  $$(":scope > .grade:not([data-sub]) [data-k], :scope > details > .grade:not([data-sub]) [data-k]", el).forEach((x) => { if (x.value.trim()) o[x.dataset.k] = x.value.trim(); });
  $$("[data-sub]", el).forEach((g) => {
    const s = {};
    $$("[data-k]", g).forEach((x) => { if (x.value.trim()) s[x.dataset.k] = x.value.trim(); });
    if (s.nome) o[g.dataset.sub] = s;
  });
  return o.nome ? o : null;
}
function lerTela() {
  const d = ST.doc.dados, m = modelo(ST.doc.tipo);
  const campos = {};
  $$("[data-c]").forEach((x) => { if (x.value.trim()) campos[x.dataset.c] = x.value.trim(); });
  const out = { campos, pessoas: $$('.pess[data-tipo="pessoa"]').map(lerPessoa).filter(Boolean), testemunhas: $$('.pess[data-tipo="testemunha"]').map(lerPessoa).filter(Boolean) };
  if (m.partes.some((p) => p.tipo === "empresa")) out.empresa = lerPessoa($('.pess[data-tipo="empresa"]'));
  if (m.partes.some((p) => p.chave === "secretaria")) out.secretaria = lerPessoa($('.pess[data-tipo="secretaria"]'));
  if (d.vendaPagina) out.vendaPagina = d.vendaPagina;
  return out;
}
function editor() {
  const doc = ST.doc, m = modelo(doc.tipo), d = doc.dados || vazio(doc.tipo);
  const pessoaParte = m.partes.find((p) => p.chave === "pessoa");
  const listaPessoas = listaDaParte(pessoaParte);
  const testemunhas = ST.cad.pessoas.filter((p) => p.categoria === "TESTEMUNHA");
  let h = '<div class="painel" style="display:flex;gap:10px;align-items:center;flex-wrap:wrap"><button class="btn" id="voltar">← Voltar</button>' +
    '<div style="flex:1 1 200px;min-width:0"><b style="font-size:16px">' + esc(doc.titulo) + '</b><div class="resumo">' + esc(doc.resumo || "Novo") + '</div></div><span class="selo ' + esc(doc.situacao) + '">' + esc(SITUACOES[doc.situacao]) + "</span></div>";
  if (!editavel() && ST.grava && doc.situacao === "ENVIADO") h += '<div class="aviso at">Documento na Clicksign. Para mudar o texto, cancele e faça outro.</div>';
  if (m.daVenda && editavel()) h += '<div class="grupo"><h3>Puxar da venda</h3><p class="dica">Cole o link da venda (Gestão de Vendas › abrir a casa, de rua ou do condomínio) ou o código dela: os compradores e o imóvel vêm preenchidos.</p>' +
    '<div class="linha2"><input id="venda-id" placeholder="Link ou código da venda" value="' + esc(d.vendaPagina || "") + '"><button class="btn" id="puxar" type="button">Puxar da venda</button></div></div>';
  if (m.notaFiscal && editavel()) h += '<div class="grupo"><h3>Nota fiscal do equipamento</h3><p class="dica">Anexe a nota fiscal (PDF ou foto): a IA lê e preenche o equipamento com marca, modelo e nº de série. Confira depois.</p>' +
    '<label class="btn" style="position:relative;overflow:hidden">Anexar nota fiscal<input type="file" id="nf" accept="application/pdf,image/jpeg,image/png,image/webp" style="position:absolute;inset:0;opacity:0;cursor:pointer"></label><div class="dica" id="nf-sit"></div></div>';
  h += '<div class="grupo"><h3>Dados do documento</h3><div class="grade">' + m.campos.map((c) => campoHtml(c, d.campos[c.c])).join("") + "</div></div>";
  for (const p of m.partes) {
    if (p.tipo === "empresa") h += '<div class="grupo"><h3>' + esc(p.papel) + " (empresa)</h3>" + pessoaHtml(d.empresa, "empresa", "Empresa", ST.cad.empresas) + "</div>";
    else if (p.chave === "secretaria") h += '<div class="grupo"><h3>' + esc(p.papel) + "</h3>" + pessoaHtml(d.secretaria, "secretaria", "Quem assina pela secretaria", ST.cad.pessoas.filter((x) => x.categoria === "COLABORADOR")) + "</div>";
    else {
      const ps = d.pessoas && d.pessoas.length ? d.pessoas : [null];
      h += '<div class="grupo" id="g-pessoas"><h3>' + esc(p.papel) + (p.varios ? "S" : "") + "</h3>" + ps.map((x, i) => pessoaHtml(x, "pessoa", p.papel + (p.varios ? " " + (i + 1) : ""), listaPessoas, i, p.categoria)).join("") +
        (p.varios && editavel() ? '<button class="btn" id="mais-pessoa" type="button">+ Outro ' + esc(p.papel.toLowerCase()) + "</button>" : "") + "</div>";
    }
  }
  if (m.testemunhas) {
    const ts = d.testemunhas || [];
    h += '<div class="grupo"><h3>Testemunhas' + (m.testemunhasOpcionais ? ' (opcional)' : '') + '</h3>' +
      (m.testemunhasOpcionais ? '<p class="dica">Só entra no contrato e na Clicksign a testemunha preenchida.</p>' : '');
    for (let i = 0; i < m.testemunhas; i++) h += pessoaHtml(ts[i], "testemunha", "Testemunha " + (i + 1), testemunhas, i, "TESTEMUNHA");
    h += "</div>";
  }
  h += '<div class="grupo"><h3>Ações</h3><div class="botoes" id="acoes"></div>' +
    (doc.eventos && doc.eventos.length ? '<ul class="eventos">' + doc.eventos.map((e) => "<li>" + esc(dataHora(e.quando)) + " · " + esc(e.autor) + " · " + esc(e.texto) + "</li>").join("") + "</ul>" : "") + "</div>";
  APP.innerHTML = h;
  $("#voltar").onclick = () => voltar();
  if ($("#puxar")) $("#puxar").onclick = puxarVenda;
  if ($("#nf")) $("#nf").onchange = () => lerNotaFiscal($("#nf").files[0]);
  if ($("#mais-pessoa")) $("#mais-pessoa").onclick = () => {
    const dd = lerTela(), n = $$('.pess[data-tipo="pessoa"]').length;
    if (n >= 4) return toast("No máximo 4.", true);
    while (dd.pessoas.length < n) dd.pessoas.push({});
    dd.pessoas.push({});
    ST.doc.dados = { ...ST.doc.dados, ...dd }; editor();
  };
  $$(".pess .tirar").forEach((b) => { b.onclick = () => { b.closest(".pess").remove(); }; });
  $$(".pess .escolher").forEach((s) => { s.onchange = () => escolherDoCadastro(s); });
  $$(".pess .guardar").forEach((b) => { b.onclick = () => guardarNoCadastro(b.closest(".pess")); });
  botoes();
}
function voltar() { if (EMB) { avisar("fechar"); return; } voltarLista(); }
function voltarLista() { api("listar").then((l) => { if (l.ok) ST.docs = l.documentos; lista(); }); }
function listaDo(el) {
  const tipo = el.dataset.tipo, m = modelo(ST.doc.tipo), pp = m.partes.find((p) => p.chave === "pessoa");
  if (tipo === "empresa") return ST.cad.empresas;
  if (tipo === "testemunha") return ST.cad.pessoas.filter((p) => p.categoria === "TESTEMUNHA");
  if (tipo === "secretaria") return ST.cad.pessoas.filter((p) => p.categoria === "COLABORADOR");
  return listaDaParte(pp);
}
/* quem aparece em "Escolher do cadastro": investidor = base de investidores; funcionário (comodatário) = quem tem login no
   portal + colaboradores guardados aqui; o resto = investidores + pessoas guardadas (empreiteiros etc.) */
function listaDaParte(pp) {
  if (pp && pp.investidor) return ST.cad.investidores;
  if (pp && pp.funcionario) return (ST.cad.funcionarios || []).concat(ST.cad.pessoas.filter((p) => p.categoria === "COLABORADOR")).sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  return ST.cad.investidores.concat(ST.cad.pessoas.filter((p) => p.categoria !== "TESTEMUNHA"));
}
function preencher(el, p) {
  $$(":scope > .grade:not([data-sub]) [data-k], :scope > details > .grade:not([data-sub]) [data-k]", el).forEach((x) => { x.value = p[x.dataset.k] || ""; });
  $$("[data-sub]", el).forEach((g) => { const s = p[g.dataset.sub] || {}; $$("[data-k]", g).forEach((x) => { x.value = s[x.dataset.k] || ""; }); });
  const det = $("details", el); if (det && p.conjuge && p.conjuge.nome) det.open = true;
}
function escolherDoCadastro(s) {
  const el = s.closest(".pess"), p = listaDo(el)[Number(s.value)];
  if (p) preencher(el, p);
  s.value = "";
}
async function guardarNoCadastro(el) {
  const cat = el.dataset.cat || "TESTEMUNHA", p = lerPessoa(el);
  if (!p) return toast("Preencha o nome.", true);
  const { nome, ...dados } = p;
  const r = await api("pessoaSalvar", { categoria: cat, dados: { nome, ...dados } });
  if (!r.ok) return toast(msgErro(r), true);
  ST.cad.pessoas = ST.cad.pessoas.filter((x) => x.id !== r.pessoa.id).concat([r.pessoa]);
  toast("Guardado no cadastro: na próxima vez é só escolher.");
}
async function lerNotaFiscal(arq) {
  if (!arq) return;
  const sit = $("#nf-sit"), tipos = ["application/pdf", "image/jpeg", "image/png", "image/webp"];
  if (!tipos.includes(arq.type)) return toast("Use PDF, JPG, PNG ou WEBP.", true);
  if (arq.size > 20 * 1024 * 1024) return toast("Arquivo maior que 20 MB.", true);
  sit.textContent = "Enviando a nota…";
  const e = await api("nfEnviar", { tipo: arq.type, tamanho: arq.size });
  if (!e.ok) { sit.textContent = ""; return toast(msgErro(e), true); }
  try { const r = await fetch(e.url, { method: "PUT", headers: { "Content-Type": arq.type }, body: arq }); if (!r.ok) throw 0; }
  catch (x) { sit.textContent = ""; return toast("Não consegui enviar a nota. Tente de novo.", true); }
  sit.textContent = "Lendo a nota com a IA (uns 20 segundos)…";
  const l = await api("nfLer", { caminho: e.caminho });
  if (!l.ok) { sit.textContent = ""; return toast(msgErro(l), true); }
  const c = $("[data-c=EQUIPAMENTO]"); if (c) c.value = l.equipamento;
  for (const [k, v] of Object.entries(l.campos || {})) { const x = $("[data-c=" + k + "]"); if (x && v && !x.value.trim()) x.value = v; }
  sit.textContent = "Equipamento, modelo e série preenchidos pela nota. Confira.";
}
async function puxarVenda() {
  const v = ($("#venda-id").value || "").trim();
  const m = v.match(/[0-9a-f]{8}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{4}-?[0-9a-f]{12}/i);
  if (!m) return toast(ERROS.PAGINA_INVALIDA, true);
  $("#puxar").disabled = true;
  const r = await api("venda", { pageId: m[0] });
  $("#puxar").disabled = false;
  if (!r.ok) return toast(msgErro(r), true);
  const dd = lerTela();
  dd.vendaPagina = r.vendaPagina;
  dd.campos = { ...dd.campos, ...Object.fromEntries(Object.entries(r.campos || {}).filter(([, x]) => x)) };
  if (r.compradores && r.compradores.length) dd.pessoas = r.compradores;
  ST.doc.dados = { ...ST.doc.dados, ...dd };
  editor();
  toast("Dados da venda preenchidos. Confira antes de gerar.");
}

/* ---------------- ações ---------------- */
function botoes() {
  const doc = ST.doc, b = [];
  if (editavel()) { b.push(["salvar", "Salvar rascunho", ""]); b.push(["previa", "Ver prévia", ""]); b.push(["gerar", "Gerar PDF", ""]); }
  else b.push(["previa", "Ver texto", ""]);
  if (doc.temPdf || doc.pdfCaminho) b.push(["verpdf", "Abrir PDF", ""]);
  if (ST.grava && doc.situacao === "GERADO") b.push(["enviar", "Enviar para assinatura", "pri"]);
  if (ST.grava && doc.situacao === "ENVIADO") b.push(["atualizar", "Atualizar situação", ""]);
  if (doc.temAssinado || doc.assinadoCaminho) b.push(["verassinado", "Abrir assinado", "pri"]);
  if (ST.grava && doc.id && ["RASCUNHO", "GERADO", "ENVIADO"].includes(doc.situacao)) b.push(["cancelar", "Cancelar documento", "perigo"]);
  $("#acoes").innerHTML = b.map(([k, t, c]) => '<button class="btn ' + c + '" data-a="' + k + '">' + esc(t) + "</button>").join("");
  $$("#acoes .btn").forEach((x) => { x.onclick = () => acao(x.dataset.a, x); });
}
async function salvar() {
  const dados = lerTela();
  const r = await api("salvar", ST.doc.id ? { id: ST.doc.id, dados } : { tipo: ST.doc.tipo, dados });
  if (!r.ok) { toast(msgErro(r), true); return false; }
  const novoDoc = !ST.doc.id;
  ST.doc.id = r.doc.id;
  if (r.doc.titulo) ST.doc.titulo = r.doc.titulo;
  if (novoDoc) history.replaceState(null, "", location.pathname + "?embed=1&doc=" + encodeURIComponent(r.doc.id));
  avisar("mudou"); if (r.doc.titulo) avisar("titulo", { titulo: r.doc.titulo });
  return true;
}
async function acao(a, btn) {
  const doc = ST.doc;
  btn.disabled = true;
  try {
    if (a === "salvar") { if (await salvar()) { await abrir(doc.id); toast("Rascunho salvo."); } return; }
    if (a === "previa") {
      const r = editavel() ? await api("previa", { tipo: doc.tipo, dados: lerTela() }) : await api("previa", { id: doc.id });
      if (!r.ok) return toast(msgErro(r), true);
      janela("Prévia — " + doc.titulo,
        (r.aviso ? '<div class="aviso at">' + esc(r.aviso) + "</div>" : "") +
        (r.faltam && r.faltam.length ? '<div class="aviso at">Falta preencher: <ul class="faltam">' + r.faltam.map((x) => "<li>" + esc(x) + "</li>").join("") + "</ul></div>" : "") +
        '<p class="dica">Em amarelo, o que veio do que você preencheu.</p><div class="previa"><style>' + r.css + "</style>" + r.html + "</div>", "");
      $(".jan").style.maxWidth = "900px";
      return;
    }
    if (a === "gerar") {
      if (!(await salvar())) return;
      btn.textContent = "Gerando o PDF…";
      const r = await api("gerar", { id: ST.doc.id });
      if (!r.ok) { toast(msgErro(r), true); return abrir(ST.doc.id); }
      await abrir(ST.doc.id); toast("PDF pronto. Abra para conferir antes de enviar."); return;
    }
    if (a === "verpdf" || a === "verassinado") {
      const w = window.open("", "_blank");
      const r = await api("pdf", { id: doc.id, assinado: a === "verassinado" });
      if (!r.ok) { if (w) w.close(); return toast(msgErro(r), true); }
      if (w) w.location = r.url; else location.href = r.url;
      return;
    }
    if (a === "enviar") return confirmarEnvio();
    if (a === "atualizar") {
      const r = await api("atualizar", { id: doc.id });
      if (!r.ok) return toast(msgErro(r), true);
      await abrir(doc.id);
      toast(r.situacaoClicksign === "closed" ? "Assinado por todos." : r.situacaoClicksign === "canceled" ? "Cancelado na Clicksign." : "Ainda aguardando assinaturas.");
      return;
    }
    if (a === "cancelar") {
      janela("Cancelar documento", '<p class="dica">' + (doc.situacao === "ENVIADO" ? "O envelope na Clicksign também é cancelado e ninguém mais consegue assinar." : "O documento fica na lista como cancelado.") + '</p><label class="f">Motivo<textarea id="motivo"></textarea></label>',
        '<button class="btn" id="nao">Voltar</button><button class="btn perigo" id="sim">Cancelar documento</button>');
      $("#nao").onclick = fecharJanela;
      $("#sim").onclick = async () => {
        const mo = $("#motivo").value.trim();
        if (!mo) return toast("Escreva o motivo.", true);
        $("#sim").disabled = true;
        const r = await api("cancelar", { id: doc.id, motivo: mo });
        fecharJanela();
        if (!r.ok) return toast(msgErro(r), true);
        await abrir(doc.id); toast("Documento cancelado.");
      };
    }
  } finally { if (btn.isConnected) btn.disabled = false; }
}
async function confirmarEnvio() {
  const r = await api("previa", { id: ST.doc.id });
  if (!r.ok) return toast(msgErro(r), true);
  if (r.faltam && r.faltam.length) return toast("Antes de enviar falta: " + r.faltam.join(", "), true);
  const d = ST.doc.dados, linhas = [];
  const add = (papel, p) => { if (p && p.nome) linhas.push("<div><b>" + esc(papel) + "</b> · " + esc(p.nome) + "<br>" + esc(p.email || "sem e-mail") + "</div>"); };
  const m = modelo(ST.doc.tipo);
  for (const p of m.partes) {
    if (p.tipo === "empresa" && d.empresa) add(p.papel, d.empresa.representante && d.empresa.representante.nome ? d.empresa.representante : d.empresa);
    else if (p.chave === "secretaria") add(p.papel, d.secretaria);
    else (d.pessoas || []).forEach((x) => { add(p.papel, x); if (x.conjuge && x.conjuge.email) add("Cônjuge", x.conjuge); });
  }
  (d.testemunhas || []).forEach((t) => add("Testemunha", t));
  janela("Enviar para assinatura", '<p class="dica">A Clicksign manda o link de assinatura para estes e-mails, nesta ordem. Confira antes: depois de enviado, para mudar é preciso cancelar.</p><div class="sigs">' + linhas.join("") + "</div>",
    '<button class="btn" id="nao">Voltar</button><button class="btn pri" id="sim">Enviar agora</button>');
  $("#nao").onclick = fecharJanela;
  $("#sim").onclick = async () => {
    $("#sim").disabled = true; $("#sim").textContent = "Enviando…";
    const e = await api("enviar", { id: ST.doc.id });
    fecharJanela();
    if (!e.ok) return toast(msgErro(e), true);
    await abrir(ST.doc.id);
    toast(e.aviso === "NOTIFICACAO_FALHOU" ? "Enviado, mas o e-mail da Clicksign não saiu. Reenvie pela Clicksign." : "Enviado para assinatura.");
  };
}

/* ---------------- controle de comodatos (16/12) ----------------
   O mesmo da planilha "Controle de Comodatos - EXCEL" (abas Equipamentos e Veículos), agora no banco (PORTAL-API 0136).
   O comodato gerado aqui entra sozinho; as linhas antigas vieram da planilha. Baixar = CSV que o Excel abre. */
const CT = { linhas: [], aba: "EQUIPAMENTO", busca: "" };
const COLS = {
  EQUIPAMENTO: [["item", "Equipamento"], ["modelo", "Modelo"], ["serie", "Nº série"], ["setor", "Setor/Obra"], ["responsavel", "Responsável"], ["armazenado", "Contrato armazenado?"], ["fisicoDigital", "Físico ou digital?"]],
  VEICULO: [["item", "Modelo do veículo"], ["placa", "Placa"], ["serie", "Chassi"], ["setor", "Setor/Obra"], ["responsavel", "Responsável"], ["observacoes", "Observações"]],
};
async function controle() {
  const r = await api("controle");
  if (!r.ok) { APP.innerHTML = '<div class="aviso erro">' + esc(msgErro(r)) + "</div>"; return; }
  CT.linhas = r.linhas || [];
  pintarControle();
}
function linhasControle() {
  const b = CT.busca.trim().toLowerCase(), cols = COLS[CT.aba];
  return CT.linhas.filter((x) => x.tipo === CT.aba && (!b || cols.some(([k]) => String(x[k] || "").toLowerCase().includes(b))));
}
function pintarControle() {
  const cols = COLS[CT.aba];
  APP.innerHTML = '<div class="painel barra"><div class="abas" role="tablist">' +
    ["EQUIPAMENTO", "VEICULO"].map((a) => '<button class="aba' + (CT.aba === a ? " on" : "") + '" data-aba="' + a + '">' + (a === "EQUIPAMENTO" ? "Equipamentos" : "Veículos") +
      " (" + CT.linhas.filter((x) => x.tipo === a).length + ")</button>").join("") + "</div>" +
    '<input type="search" id="ct-busca" placeholder="Buscar" value="' + esc(CT.busca) + '" aria-label="Buscar">' +
    (ST.grava ? '<button class="btn" id="ct-novo">+ Linha</button>' : "") + '<button class="btn" id="ct-csv">Baixar Excel</button></div>' +
    '<div class="painel"><div class="tbl-wrap"><table class="tbl"><thead><tr>' + cols.map(([, t]) => "<th>" + esc(t) + "</th>").join("") + '<th></th></tr></thead><tbody id="ct-corpo"></tbody></table></div></div>';
  pintarLinhas();
  $$("[data-aba]").forEach((x) => { x.onclick = () => { CT.aba = x.dataset.aba; pintarControle(); }; });
  $("#ct-busca").oninput = () => { CT.busca = $("#ct-busca").value; pintarLinhas(); };
  $("#ct-csv").onclick = baixarCsv;
  if ($("#ct-novo")) $("#ct-novo").onclick = () => editarLinha(null);
}
function pintarLinhas() {
  const cols = COLS[CT.aba], l = linhasControle();
  $("#ct-corpo").innerHTML = l.length ? l.map((x) => "<tr>" + cols.map(([k]) => "<td>" + esc(x[k] || "") + "</td>").join("") +
    '<td class="acoes-l">' + (x.docId ? '<button class="btn" data-doc="' + esc(x.docId) + '">Contrato</button>' : "") +
    (ST.grava ? '<button class="btn" data-ed="' + esc(x.id) + '">Editar</button>' : "") + "</td></tr>").join("")
    : '<tr><td colspan="' + (cols.length + 1) + '" class="resumo">Nada aqui.</td></tr>';
  $$("[data-ed]").forEach((x) => { x.onclick = () => editarLinha(CT.linhas.find((y) => y.id === x.dataset.ed)); });
  $$("[data-doc]").forEach((x) => { x.onclick = () => { location.href = "contratos-termos.html?embed=1&doc=" + encodeURIComponent(x.dataset.doc); }; });
}
function editarLinha(x) {
  const l = x || { tipo: CT.aba };
  const cols = COLS[l.tipo];
  const op = (k, ops) => '<select data-k="' + k + '">' + ops.map(([v, t]) => '<option value="' + v + '"' + ((l[k] || "") === v ? " selected" : "") + ">" + t + "</option>").join("") + "</select>";
  janela(x ? "Editar linha" : "Nova linha", '<div class="grade">' + cols.map(([k, t]) => '<label class="f">' + esc(t) +
    (k === "armazenado" ? op(k, [["", "—"], ["SIM", "SIM"], ["NÃO", "NÃO"]]) : k === "fisicoDigital" ? op(k, [["", "—"], ["FISICO", "FÍSICO"], ["DIGITAL", "DIGITAL"]])
      : '<input data-k="' + k + '" value="' + esc(l[k] || "") + '">') + "</label>").join("") + "</div>",
    (x ? '<button class="btn perigo" id="ct-tirar">Tirar do controle</button>' : "") + '<button class="btn" id="nao">Voltar</button><button class="btn pri" id="sim">Salvar</button>');
  $("#nao").onclick = fecharJanela;
  const gravar = async (extra) => {
    const linha = { tipo: l.tipo };
    $$(".jan [data-k]").forEach((i) => { linha[i.dataset.k] = i.value; });
    Object.assign(linha, extra);
    const r = await api("controleSalvar", x ? { id: x.id, linha } : { linha });
    if (!r.ok) return toast(msgErro(r), true);
    fecharJanela(); toast("Salvo."); controle();
  };
  $("#sim").onclick = () => gravar({});
  if ($("#ct-tirar")) $("#ct-tirar").onclick = () => { if (confirm("Tirar esta linha do controle?")) gravar({ ativo: false }); };
}
function baixarCsv() {
  const linhas = [];
  for (const a of ["EQUIPAMENTO", "VEICULO"]) {
    linhas.push(a === "EQUIPAMENTO" ? "EQUIPAMENTOS" : "VEÍCULOS");
    linhas.push(COLS[a].map(([, t]) => t).join(";"));
    CT.linhas.filter((x) => x.tipo === a).forEach((x) => linhas.push(COLS[a].map(([k]) => '"' + String(x[k] || "").replace(/"/g, '""') + '"').join(";")));
    linhas.push("");
  }
  const blob = new Blob(["﻿" + linhas.join("\r\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "Controle de Comodatos.csv"; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

iniciar();
})();
