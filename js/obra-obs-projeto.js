/* =====================================================================================================
 * obra-obs-projeto.js · PORTAL-MORAIS — 30/11/2026
 * OBSERVAÇÕES DE PROJETO no topo da aba "3D e Orçamento" da janela da obra (obras.html).
 *
 * Pedido do dono (PDF "Ajustes e pendências", 30/11): "quero um campo de observações para projetos, pode ser aqui em
 * cima; quando for criado, aparece como alerta para o Felipe, com opção de pôr prints; quero que dê para finalizar a
 * atividade por lá mesmo e que tenha o histórico de todas, se forem criadas novas".
 *
 * Como funciona: cada observação é uma ATIVIDADE da (EMP) Atividades — título "OBS. PROJETO · <obra> — <texto>",
 * ligada à obra, responsável o Felipe (dá para trocar), data final = hoje (cai no sino dele como "hoje" e depois como
 * atrasada até alguém finalizar). Os prints vão como anexo de um comentário da atividade (mesmo lugar dos anexos da aba
 * Atividades). Lista, abre, responde e finaliza daqui, sem sair da obra.
 *   atvObsProjeto      (RetaFinal.gs, 30/11) lista as da obra, abertas e finalizadas — o histórico
 *                      (sem essa ação publicada, cai no atvMinhas: só as que você criou ou recebeu)
 *   atvCriar / atvComentarioNovo / atvAbrir / atvUpdate   as mesmas da aba Atividades
 *
 * 01/12/2026 (dono, PDF "Melhorias e ajustes", item 2): "as observações geradas para o Felipe quero que sejam criadas
 * também na aba de atividades para ele, cada observação entra como um item no checklist dessa atividade; ela fica
 * como resolvida se ele resolver lá ou aí — acesso nos dois lugares; a pessoa pode ir anexando novos itens até ele
 * concluir a atividade". Agora é UMA atividade aberta por obra ("OBS. PROJETO · <obra>"), cada observação é um item
 * de checklist (bloco to_do da página no Notion — o mesmo que a aba Atividades mostra e marca). Observação nova entra
 * na atividade aberta (e a data final volta para hoje, para cair no sino); sem atividade aberta, cria outra.
 *   blocoNovo / blocoUpdate   (RetaFinal.gs, já publicados) acrescentam e marcam os itens
 * ===================================================================================================== */
(function (g) {
  "use strict";
  const PREFIXO = "OBS. PROJETO";
  const FIM = "Finalizado";
  const ST = {};
  const sT = v => String(v || "").replace(/-/g, "").toLowerCase();
  const NN = s => String(s == null ? "" : s).normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase().replace(/\s+/g, " ").trim();
  const escH = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const hojeISO = () => { const d = new Date(); return d.getFullYear() + "-" + String(d.getMonth() + 1).padStart(2, "0") + "-" + String(d.getDate()).padStart(2, "0"); };
  const dtBr = x => { if (!x) return ""; const d = new Date(/^\d{4}-\d\d-\d\d$/.test(x) ? x + "T12:00:00" : x); return isNaN(d) ? String(x) : d.toLocaleDateString("pt-BR"); };
  const dthBr = x => { const d = new Date(x); return isNaN(d) ? String(x || "") : d.toLocaleString("pt-BR", { dateStyle: "short", timeStyle: "short" }); };
  const opId = () => "obs" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const toast = t => { if (typeof g.toast === "function") g.toast(t); };
  const obra = () => (g.OBRA_OBJ && g.OBRA_OBJ()) || null;
  const est = o => ST[sT(o.id)] || (ST[sT(o.id)] = { lista: null, carregando: false, erro: "", pessoas: [], opcoes: {}, me: null, det: {}, novo: false, arqs: [], txt: "", para: "", enviando: false, verHist: false, resp: {} });

  /* ---------------- leitura ---------------- */
  async function carregar(o, forcar) {
    const s = est(o); if (s.carregando || (s.lista && !forcar)) return pintar();
    s.carregando = true; s.erro = ""; pintar();
    let r = null;
    try { r = await g.chamar({ action: "atvObsProjeto", obraId: o.id }, 45000, true); } catch (e) { r = null; }
    if (!(r && r.ok)) {          /* ação nova ainda não publicada no Apps Script: lista o que é seu */
      let m = null; try { m = await g.chamar({ action: "atvMinhas" }, 45000, true); } catch (e) { m = null; }
      if (m && m.ok) r = { ok: true, parcial: true, atividades: (m.atividades || []).filter(a => sT(a.obraId) === sT(o.id) && NN(a.titulo).indexOf(PREFIXO) === 0), pessoas: m.pessoas || [], opcoes: m.opcoes || {}, me: m.me || null };
    }
    s.carregando = false;
    if (!(r && r.ok)) { s.erro = (r && r.erro) || "sem conexão"; s.lista = s.lista || []; return pintar(); }
    s.lista = r.atividades || []; s.pessoas = r.pessoas || []; s.opcoes = r.opcoes || {}; s.me = r.me || null; s.parcial = !!r.parcial;
    if (!s.para) { const f = felipe(s.pessoas); if (f) s.para = f.id; }
    pintar();
    const a0 = aberta(s); if (a0 && !(s.det[a0.id] && (s.det[a0.id].aberto || s.det[a0.id].fechou))) abrirDet(o, a0.id);
  }
  function felipe(P) {
    return P.find(p => /FELIPE/.test(NN(p.nome)) && /BER[CÇ]AN/.test(NN(p.nome))) || P.find(p => /^FELIPE\b/.test(NN(p.nome))) || null;
  }
  async function abrirDet(o, id) {
    const s = est(o);
    if (s.det[id] && s.det[id].aberto) { s.det[id].aberto = false; s.det[id].fechou = true; return pintar(); }
    s.det[id] = Object.assign(s.det[id] || {}, { aberto: true, carregando: true }); pintar();
    let r = null; try { r = await g.chamar({ action: "atvAbrir", pageId: id, fresco: true }, 45000, true); } catch (e) { r = null; }
    s.det[id].carregando = false;
    if (r && r.ok) Object.assign(s.det[id], { conteudo: r.conteudo || null, comentarios: r.comentarios || [], erro: "" });
    else s.det[id].erro = (r && r.erro) || "não consegui abrir";
    pintar();
  }

  /* ---------------- prints: reduz para no máximo 1600 px (JPEG) antes de subir ---------------- */
  function lerArquivo(f) {
    return new Promise(ok => {
      const fr = new FileReader();
      fr.onload = () => {
        const url = String(fr.result || "");
        if (!/^image\//.test(f.type) || /gif|svg/.test(f.type)) return ok({ filename: f.name || "arquivo", mimeType: f.type || "application/octet-stream", dataBase64: url.split(",")[1] || "", prev: /^image\//.test(f.type) ? url : "" });
        const im = new Image();
        im.onload = () => {
          const k = Math.min(1, 1600 / Math.max(im.width, im.height)), c = document.createElement("canvas");
          c.width = Math.round(im.width * k); c.height = Math.round(im.height * k);
          c.getContext("2d").drawImage(im, 0, 0, c.width, c.height);
          const out = c.toDataURL("image/jpeg", 0.85);
          ok({ filename: String(f.name || "print").replace(/\.[^.]+$/, "") + ".jpg", mimeType: "image/jpeg", dataBase64: out.split(",")[1], prev: out });
        };
        im.onerror = () => ok({ filename: f.name || "arquivo", mimeType: f.type, dataBase64: url.split(",")[1] || "", prev: "" });
        im.src = url;
      };
      fr.readAsDataURL(f);
    });
  }
  async function juntar(lista, files) {
    for (const f of [...files]) { if (lista.length >= 5) { toast("No máximo 5 prints por vez."); break; } lista.push(await lerArquivo(f)); }
  }

  /* ---------------- ações ---------------- */
  const aberta = s => (s.lista || []).filter(a => a.status !== FIM && a.podeEditar !== false)[0] || null;
  const itensDe = d => ((d && d.conteudo && d.conteudo.blocos) || []).filter(b => b.tipo === "to_do");
  async function criar(o) {
    const s = est(o), ta = document.getElementById("op-txt"), txt = String((ta && ta.value) || s.txt || "").trim();
    s.txt = txt;
    if (!txt) { toast("Escreva a observação."); return; }
    const a0 = aberta(s);
    if (!a0) return criarAtividade(o);
    /* atividade aberta: a observação entra como item do checklist dela */
    s.enviando = true; pintar();
    const quemEu = (s.me && s.me.nome) || "", item = txt.replace(/\s+/g, " ") + " — " + (quemEu ? quemEu + ", " : "") + new Date().toLocaleDateString("pt-BR");
    let r = null; try { r = await g.chamar({ action: "blocoNovo", pageId: a0.id, tipo: "to_do", texto: item, opId: opId() }, 60000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (!(r && r.ok)) { s.enviando = false; pintar(); toast("Não acrescentou: " + ((r && r.erro) || "erro")); return; }
    try { await g.chamar({ action: "atvUpdate", pageId: a0.id, campo: "fim", valor: hojeISO() }, 45000); a0.fim = hojeISO(); } catch (e) {}
    const falhaPrint = await subirPrints(s, a0.id, txt);
    s.enviando = false; s.novo = false; s.txt = ""; s.arqs = [];
    s.det[a0.id] = { aberto: false }; abrirDet(o, a0.id);
    toast(falhaPrint ? "Item acrescentado, mas os prints não subiram (" + falhaPrint + ")." : "Observação acrescentada ao checklist ✓ — " + ((a0.resp || []).map(u => u.nome).join(", ") || "o responsável") + " vê na aba Atividades.");
  }
  async function subirPrints(s, id, txt) {
    if (!s.arqs.length) return "";
    let c = null; try { c = await g.chamar({ action: "atvComentarioNovo", pageId: id, texto: "🖼 Prints — " + txt.replace(/\s+/g, " ").slice(0, 80), arquivos: s.arqs.map(x => ({ filename: x.filename, mimeType: x.mimeType, dataBase64: x.dataBase64 })), opId: opId() }, 120000); } catch (e) { c = null; }
    return c && c.ok ? "" : ((c && c.erro) || "sem conexão");
  }
  async function marcar(o, id, blockId, feito) {
    const s = est(o), d = s.det[id] || {}, b = itensDe(d).find(x => x.id === blockId); if (!b) return;
    b.feito = feito; b._gravando = true; pintar();
    let r = null; try { r = await g.chamar({ action: "blocoUpdate", pageId: id, blockId: blockId, feito: feito, opId: opId() }, 45000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    b._gravando = false;
    if (!(r && r.ok)) { b.feito = !feito; toast("Não gravou: " + ((r && r.erro) || "erro")); }
    else if (feito && itensDe(d).every(x => x.feito)) toast("Todos os itens resolvidos — dá para finalizar a atividade.");
    pintar();
  }
  async function criarAtividade(o) {
    const s = est(o), txt = String(s.txt || "").trim();
    if (!s.para) { toast("Escolha para quem vai a observação."); return; }
    s.enviando = true; pintar();
    const tipo = ((s.opcoes && s.opcoes.tipo) || []).find(t => /PROJETO/.test(NN(t))) || null;
    const quemEu = (s.me && s.me.nome) || "", item = txt.replace(/\s+/g, " ") + " — " + (quemEu ? quemEu + ", " : "") + new Date().toLocaleDateString("pt-BR");
    const p = { action: "atvCriar", titulo: PREFIXO + " · " + (o.titulo || "obra"), resp: [s.para], obraId: o.id, itens: [item], ini: hojeISO(), fim: hojeISO(), opId: opId(),
      descricao: "Observações de projeto da obra " + (o.titulo || "") + ". Cada item é uma observação — marque quando resolver (aqui ou na aba 3D e Orçamento da obra). Novas observações entram nesta lista até a atividade ser finalizada." };
    if (tipo) p.tipo = tipo;
    let r = null; try { r = await g.chamar(p, 60000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (!(r && r.ok)) { s.enviando = false; pintar(); toast("Não criou: " + ((r && r.erro) || "erro")); return; }
    const a = r.atividade || { id: r.id, titulo: p.titulo, status: "Não começou", fim: p.fim, resp: [{ id: s.para, nome: nomeDe(s, s.para) }], criado: hojeISO() };
    const falhaPrint = await subirPrints(s, a.id, txt);
    a.podeEditar = true;
    s.lista = [a].concat((s.lista || []).filter(x => x.id !== a.id));
    s.enviando = false; s.novo = false; s.txt = ""; s.arqs = [];
    s.det[a.id] = { aberto: false }; abrirDet(o, a.id);
    toast(falhaPrint ? "Atividade criada, mas os prints não subiram (" + falhaPrint + ") — anexe de novo pela resposta." : "Atividade de observações criada ✓ — " + nomeDe(s, (a.resp && a.resp[0] && a.resp[0].id) || s.para) + " recebe o alerta na aba Atividades.");
  }
  function nomeDe(s, id) { const p = (s.pessoas || []).find(x => sT(x.id) === sT(id)); return p ? p.nome : "o responsável"; }
  async function status(o, id, fim) {
    const s = est(o), a = (s.lista || []).find(x => x.id === id); if (!a) return;
    const pend = itensDe(s.det[id]).filter(b => !b.feito).length;
    if (fim && !confirm(pend ? "Ainda há " + pend + " item(ns) sem resolver. Finalizar mesmo assim?" : "Finalizar a atividade de observações? Novas observações vão abrir outra.")) return;
    a._gravando = true; pintar();
    let r = null; try { r = await g.chamar({ action: "atvUpdate", pageId: id, campo: "status", valor: fim ? FIM : "Não começou" }, 45000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    a._gravando = false;
    if (r && r.ok) { Object.assign(a, r.atividade || { status: fim ? FIM : "Não começou", concl: fim ? hojeISO() : null }); toast(fim ? "Observação finalizada ✓" : "Observação reaberta"); }
    else toast("Não gravou: " + (r && r.erro === "SEM_PERMISSAO" ? "só quem criou, quem recebeu ou ADM pode mudar" : ((r && r.erro) || "erro")));
    pintar();
  }
  async function responder(o, id) {
    const s = est(o), ta = document.getElementById("op-r-" + id), txt = String((ta && ta.value) || "").trim(), arqs = (s.resp[id] && s.resp[id].arqs) || [];
    if (!txt && !arqs.length) { toast("Escreva a resposta ou anexe um print."); return; }
    s.resp[id] = Object.assign(s.resp[id] || {}, { txt: txt, enviando: true }); pintar();
    let r = null; try { r = await g.chamar({ action: "atvComentarioNovo", pageId: id, texto: txt, arquivos: arqs.map(x => ({ filename: x.filename, mimeType: x.mimeType, dataBase64: x.dataBase64 })), opId: opId() }, 120000); } catch (e) { r = { ok: false, erro: "sem conexão" }; }
    if (r && r.ok) { s.resp[id] = { arqs: [] }; s.det[id] = { aberto: false }; abrirDet(o, id); toast("Resposta enviada ✓"); }
    else { s.resp[id].enviando = false; pintar(); toast("Não enviou: " + ((r && r.erro) || "erro")); }
  }

  /* ---------------- tela ---------------- */
  function thumbs(L, onde) {
    return L.length ? `<div class="op-th">${L.map((x, i) => `<span class="op-tm">${x.prev ? `<img src="${x.prev}" alt="">` : `📎 ${escH(x.filename)}`}<button title="Tirar" aria-label="Tirar anexo" onclick="ObsProj.tirar('${onde}',${i})">✕</button></span>`).join("")}</div>` : "";
  }
  function itemHtml(s, a) {
    const fim = a.status === FIM, d = s.det[a.id] || {};
    const resp = (a.resp || []).map(u => u.nome).join(", "), solic = (a.solic || []).map(u => u.nome).join(", ");
    const tit0 = String(a.titulo || "").replace(/^OBS\. PROJETO\s*·\s*[^—]*—\s*/i, ""), its = itensDe(d), nOk = its.filter(b => b.feito).length;
    const tit = /^OBS\. PROJETO/i.test(tit0) ? "Checklist" + (its.length ? " — " + nOk + " de " + its.length + " resolvidas" : "") : tit0;
    let h = `<div class="op-it ${fim ? "fim" : ""}"><div class="op-ih">
      <button class="op-ab" onclick="ObsProj.abrir('${a.id}')" aria-expanded="${!!d.aberto}"><span class="car">${d.aberto ? "▾" : "▸"}</span> <b>${escH(tit || a.titulo)}</b></button>
      <span class="op-st ${fim ? "ok" : ""}">${escH(fim ? "✓ Finalizada" + (a.concl ? " em " + dtBr(a.concl) : "") : a.status || "Aberta")}</span>
      <small class="mu">${a.criado ? "criada em " + escH(dtBr(a.criado)) : ""}${solic ? " por " + escH(solic) : ""}${resp ? " · para " + escH(resp) : ""}</small>
      <span class="sp"></span>
      ${a.podeEditar === false ? "" : fim ? `<button class="bt ghost" ${a._gravando ? "disabled" : ""} onclick="ObsProj.status('${a.id}',false)">Reabrir</button>` : `<button class="bt op-fin" ${a._gravando ? "disabled" : ""} onclick="ObsProj.status('${a.id}',true)">${a._gravando ? "Gravando…" : "✓ Finalizar"}</button>`}</div>`;
    if (d.aberto) {
      if (d.carregando) h += `<div class="op-dt"><span class="mu">abrindo…</span></div>`;
      else if (d.erro) h += `<div class="op-dt"><span class="rd">⚠ ${escH(d.erro)}</span></div>`;
      else {
        const its = itensDe(d), txt = ((d.conteudo && d.conteudo.blocos) || []).filter(b => b.tipo !== "to_do").map(b => b.texto).filter(Boolean).join("\n");
        const pode = a.podeEditar !== false && !fim;
        h += `<div class="op-dt">${its.length ? `<div class="op-ck">${its.map(b => `<label class="op-ci ${b.feito ? "ok" : ""}"><input type="checkbox" ${b.feito ? "checked" : ""} ${pode && !b._gravando ? "" : "disabled"} onchange="ObsProj.marcar('${a.id}','${b.id}',this.checked)"><span>${escH(b.texto)}</span></label>`).join("")}</div>` : (txt ? `<div class="op-tx">${escH(txt)}</div>` : "")}
          ${(d.comentarios || []).map(c => `<div class="op-c"><small><b>${escH(c.autor || "")}</b> · ${escH(dthBr(c.criadoEm))}</small>${c.texto ? `<div>${escH(c.texto)}</div>` : ""}
            ${(c.anexos || []).length ? `<div class="op-th">${c.anexos.map(x => x.url && (/^image\//.test(x.mime || "") || /\.(png|jpe?g|webp|gif)$/i.test(x.nome || "")) ? `<a class="op-tm" href="${escH(x.url)}" target="_blank" rel="noopener"><img src="${escH(x.url)}" alt="${escH(x.nome || "print")}" loading="lazy"></a>` : `<a class="op-ax" href="${escH(x.url || "#")}" target="_blank" rel="noopener">📎 ${escH(x.nome || "anexo")}</a>`).join("")}</div>` : ""}</div>`).join("")}
          <div class="op-rp"><textarea id="op-r-${a.id}" rows="2" oninput="ObsProj.txtResp('${a.id}',this.value)" placeholder="Responder (ex.: corrigido no Revit e publicado de novo)…">${escH((s.resp[a.id] || {}).txt || "")}</textarea>
            ${thumbs((s.resp[a.id] || {}).arqs || [], a.id)}
            <div class="op-bs"><label class="bt ghost op-up">📎 Print<input type="file" accept="image/*,application/pdf" multiple onchange="ObsProj.anexar('${a.id}',this)"></label>
              <button class="bt" ${(s.resp[a.id] || {}).enviando ? "disabled" : ""} onclick="ObsProj.responder('${a.id}')">${(s.resp[a.id] || {}).enviando ? "Enviando…" : "Responder"}</button></div></div></div>`;
      }
    }
    return h + `</div>`;
  }
  function html(o) {
    const s = est(o), L = s.lista || [], abertas = L.filter(a => a.status !== FIM), hist = L.filter(a => a.status === FIM);
    let h = `<div class="op-cab"><b>📝 Observações de projeto</b>${abertas.length ? `<span class="op-n">${abertas.length} aberta${abertas.length > 1 ? "s" : ""}</span>` : ""}
      <span class="mu" title="Cada observação vira um item do checklist da atividade de quem recebe (aba Atividades). Resolvido aqui ou lá vale nos dois lugares. Dá para pôr prints.">itens do checklist na aba Atividades · marque aqui ou lá</span><span class="sp"></span>
      <button class="bt ghost" onclick="ObsProj.recarregar()" title="Ler de novo">↻</button>
      <button class="bt az" onclick="ObsProj.novo()">${s.novo ? "Fechar" : "+ Nova observação"}</button></div>`;
    if (s.novo) {
      h += `<div class="op-nv"><textarea id="op-txt" rows="3" placeholder="O que precisa mudar no projeto? (ex.: HID da casa 2 sem o ponto do filtro; bancada da cozinha com 1,20 m no Revit e 1,50 m na obra…)" oninput="ObsProj.txt(this.value)" onpaste="ObsProj.colar(event,'novo')">${escH(s.txt)}</textarea>
        ${thumbs(s.arqs, "novo")}
        <div class="op-bs"><label class="bt ghost op-up">📎 Prints<input type="file" accept="image/*,application/pdf" multiple onchange="ObsProj.anexar('novo',this)"></label>
          <span class="mu op-cola">ou cole o print (Ctrl+V) na caixa</span><span class="sp"></span>
          ${aberta(s) ? `<span class="mu">entra na atividade aberta de ${escH(((aberta(s).resp || []).map(u => u.nome).join(", ")) || "—")}</span>` : `<label class="op-pa">Para <select onchange="ObsProj.para(this.value)">${(s.pessoas || []).length ? s.pessoas.map(p => `<option value="${escH(p.id)}"${sT(p.id) === sT(s.para) ? " selected" : ""}>${escH(p.nome)}</option>`).join("") : `<option value="">carregando…</option>`}</select></label>`}
          <button class="bt" ${s.enviando ? "disabled" : ""} onclick="ObsProj.criar()">${s.enviando ? "Enviando…" : aberta(s) ? "Acrescentar ao checklist" : "Criar e avisar"}</button></div></div>`;
    }
    if (s.carregando && !s.lista) return h + `<div class="mu op-vz">lendo as observações…</div>`;
    if (s.erro) h += `<div class="op-vz rd">⚠ não consegui ler as observações (${escH(s.erro)}).</div>`;
    if (s.parcial) h += `<div class="op-vz mu">Mostrando só as observações que você criou ou recebeu — falta publicar a versão nova do RetaFinal.gs (ação atvObsProjeto) para ver o histórico da obra inteira.</div>`;
    h += abertas.length ? abertas.map(a => itemHtml(s, a)).join("") : (s.lista ? `<div class="op-vz mu">Nenhuma observação aberta nesta obra.</div>` : "");
    if (hist.length) h += `<details class="op-hist"${s.verHist ? " open" : ""} ontoggle="ObsProj.hist(this.open)"><summary>Histórico — ${hist.length} finalizada${hist.length > 1 ? "s" : ""}</summary>${hist.map(a => itemHtml(s, a)).join("")}</details>`;
    return h;
  }
  function pintar() {
    const b = document.getElementById("obs-proj"), o = obra(); if (!b || !o) return;
    const foco = document.activeElement && document.activeElement.id, sel = foco && document.activeElement.selectionStart;
    b.innerHTML = html(o);
    if (foco) { const e = document.getElementById(foco); if (e) { e.focus(); try { if (sel != null) e.setSelectionRange(sel, sel); } catch (x) {} } }
  }

  g.ObsProj = {
    montar: o => { pintar(); carregar(o); },
    recarregar: () => { const o = obra(); if (o) carregar(o, true); },
    novo: () => { const o = obra(); if (!o) return; const s = est(o); s.novo = !s.novo; pintar(); if (s.novo) setTimeout(() => { const t = document.getElementById("op-txt"); if (t) t.focus(); }, 0); },
    txt: v => { const o = obra(); if (o) est(o).txt = v; },
    txtResp: (id, v) => { const o = obra(); if (o) { const s = est(o); s.resp[id] = Object.assign({ arqs: [] }, s.resp[id], { txt: v }); } },
    para: v => { const o = obra(); if (o) est(o).para = v; },
    criar: () => { const o = obra(); if (o) criar(o); },
    abrir: id => { const o = obra(); if (o) abrirDet(o, id); },
    marcar: (id, bid, v) => { const o = obra(); if (o) marcar(o, id, bid, !!v); },
    status: (id, fim) => { const o = obra(); if (o) status(o, id, fim); },
    responder: id => { const o = obra(); if (o) { const t = document.getElementById("op-r-" + id), s = est(o); s.resp[id] = Object.assign(s.resp[id] || {}, { txt: t ? t.value : "" }); responder(o, id); } },
    hist: v => { const o = obra(); if (o) est(o).verHist = !!v; },
    anexar: async (onde, inp) => { const o = obra(); if (!o || !inp.files || !inp.files.length) return; const s = est(o);
      if (onde !== "novo") { const t = document.getElementById("op-r-" + onde); s.resp[onde] = Object.assign({ arqs: [] }, s.resp[onde], { txt: t ? t.value : "" }); }
      else { const t = document.getElementById("op-txt"); if (t) s.txt = t.value; }
      await juntar(onde === "novo" ? s.arqs : s.resp[onde].arqs, inp.files); inp.value = ""; pintar(); },
    colar: async (ev, onde) => { const o = obra(); if (!o) return; const its = [...((ev.clipboardData && ev.clipboardData.items) || [])].filter(i => /^image\//.test(i.type));
      if (!its.length) return; ev.preventDefault(); const s = est(o), t = document.getElementById("op-txt"); if (t) s.txt = t.value;
      await juntar(s.arqs, its.map(i => i.getAsFile()).filter(Boolean)); pintar(); },
    tirar: (onde, i) => { const o = obra(); if (!o) return; const s = est(o); const L = onde === "novo" ? s.arqs : ((s.resp[onde] || {}).arqs || []); L.splice(i, 1); pintar(); }
  };
})(window);
