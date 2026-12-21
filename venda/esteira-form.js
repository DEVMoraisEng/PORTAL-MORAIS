/* Formulário da esteira da venda (15/12/2026). O MESMO arquivo desenha a tela do Hudson (tudo) e a do corretor (só a
   parte dele): quem decide o que cada um recebe é o servidor (PORTAL-API worker/src/esteira), aqui só se mostra.
   Cada campo salva sozinho ao sair dele; o inválido não é gravado e volta com o motivo. Documento: vai direto ao
   armazenamento, o servidor confere e a IA lê; recusado aparece com o motivo e é só enviar de novo. */
(function (raiz) {
  "use strict";
  var esc = function (s) { return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]; }); };
  var brl = function (n) { return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); };
  var SN = [["SIM", "Sim"], ["NÃO", "Não"]];
  // [chave, rótulo, tipo, opções, quando aparece(h, c)]
  var HUDSON = [
    ["veiculo", "Possui veículo na permuta?", "op", SN],
    ["placa", "Placa", "txt", null, "v"], ["renavam", "Renavam", "num", null, "v"], ["chassi", "Chassi", "txt", null, "v"],
    ["anoModelo", "Ano/modelo", "txt", "2020/2021", "v"], ["marcaModelo", "Marca/modelo", "txt", null, "v"],
    ["licenciamento", "Último licenciamento (ano)", "num", "2026", "v"], ["proprietario", "Nome de quem está o carro", "txt", null, "v"],
    ["valorVeiculo", "Valor do veículo (entra como sinal)", "rs", null, "v"], ["julio", "A permuta precisa do ok do Júlio", "conf", null, "v"],
    ["sinalValor", "Sinal: valor", "rs", null, "s"]];
  // 17/12: o que o contrato precisa e mora na planilha. Já preenchido lá: só aparece. Em branco: o Gestor de Vendas informa
  var VALORES = [["valorMao", "Valor na mão", "rs"], ["comissao", "Comissão", "rs"], ["financiamento", "Valor do financiamento", "rs"], ["banco", "Banco", "sel"], ["correspondente", "Correspondente", "busca"]];
  var OBS = [["observacoes", "O que a Secretaria de Vendas precisa saber? (opcional)", "obs"]];   // 17/12: vai na mensagem do WhatsApp dela
  var CLIENTE = [
    ["compradores", "Possui cônjuge ou mais de um comprador?", "op", [["1", "Não, só um"], ["2", "Sim, são dois"]]],
    ["telefone", "Celular do comprador 1", "tel"], ["email", "E-mail do comprador 1", "mail"],
    ["telefone2", "Celular do comprador 2", "tel", null, "2"], ["email2", "E-mail do comprador 2", "mail", null, "2"],
    ["mesmoEndereco2", "O comprador 2 mora no mesmo endereço?", "op", SN, "2"]];
  var CORRETOR = [
    ["tipo", "Quem está vendendo?", "op", [["IMOBILIARIA", "Imobiliária"], ["AUTONOMO", "Corretor autônomo"]]],
    ["razaoSocial", "Razão social", "txt", null, "i"], ["cnpj", "CNPJ", "num", null, "i"], ["creciJ", "CRECI/J", "txt", null, "i"],
    ["nome", "Nome do representante ou corretor", "txt"], ["cpf", "CPF do representante ou corretor", "num"],
    ["telefoneCorretor", "Celular do corretor", "tel"], ["emailCorretor", "E-mail do corretor", "mail"], ["creciF", "CRECI/F do corretor", "txt", null, "t"]];
  var ERROS = { PROCESSO_FINALIZADO: "Esta venda já foi finalizada. Não dá mais para alterar.", LINK_INVALIDO: "Este link não vale mais. Peça o novo ao Gestor de Vendas.",
    LEITURA_FALHOU: "Não consegui ler o arquivo agora. Tente de novo em um minuto.", TIPO_DE_ARQUIVO: "Envie foto (JPG ou PNG) ou PDF.", ARQUIVO_GRANDE: "Arquivo grande demais: até 10 MB cada.",
    QUANTIDADE_DE_ARQUIVOS: "Envie até 4 arquivos por documento.", MUITAS_LEITURAS: "Muitos envios nesta venda. Fale com o Gestor de Vendas.", LIMITE: "Muitas tentativas seguidas. Espere alguns minutos.",
    SEM_PERMISSAO: "Seu usuário não pode alterar esta venda.", SEM_PERMISSAO_TESTES: "Usuário de testes não grava.", NAO_AUTORIZADO: "Sua sessão venceu. Entre de novo no portal.",
    ARQUIVO_NAO_CHEGOU: "O arquivo não chegou inteiro. Envie de novo.", CHAVE_IA_FALTANDO: "A leitura automática está fora do ar. Avise o Gestor de Vendas.", REDE: "Sem conexão. Confira a internet e tente de novo.",
    CASA_JA_VENDIDA: "Esta casa já tem cliente ou contrato.", CASA_COM_PROCESSO: "Esta casa já tem um processo de venda aberto.", MESMA_CASA: "A venda já é desta casa.",
    TROCA_PENDENTE: "A troca anterior ainda está terminando. Espere 5 minutos e tente de novo.", CONTRATO_JA_GERADO_TROCA: "O contrato já foi gerado: não dá mais para trocar a casa.", CONTRATO_JA_GERADO: "O contrato já foi gerado: não dá para devolver.", CANCELAR_PELO_DISTRATO: "O contrato já foi gerado. Para desfazer, use o Distrato.",
    MOTIVO_OBRIGATORIO: "Escreva o motivo.", SITUACAO_MUDOU: "Outra pessoa mexeu nesta venda agora. Recarregue.", FALTA_PREENCHER: "Ainda falta preencher." };
  var FALTA = "Falta preencher";
  var limpo = function (s) { return String(s == null ? "" : s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim(); };
  function erroTxt(e) { return ERROS[e] || "Não deu certo agora. Tente de novo."; }

  function mostra(q, e) {
    var h = e.hudson || {}, c = e.corretor || {}, v = e.hudson ? h.veiculo === "SIM" : e.veiculo;   // 16/12: só o Gestor de Vendas diz se tem carro
    return !q || (q === "v" ? v : q === "s" ? !v : q === "2" ? c.compradores === "2" : q === "i" ? c.tipo === "IMOBILIARIA" : !!c.tipo);
  }
  function campo(parte, d, travado) {
    var id = "es-" + parte + "-" + d[0], dis = travado ? " disabled" : "", k = ' data-parte="' + parte + '" data-k="' + d[0] + '"';
    if (d[2] === "op") return '<div class="es-c" data-caixa="' + parte + "." + d[0] + '"><span class="es-rot" id="' + id + '">' + esc(d[1]) + '</span><div class="es-op" role="group" aria-labelledby="' + id + '">' +
      d[3].map(function (o) { return '<button type="button"' + k + ' data-v="' + esc(o[0]) + '" aria-pressed="false"' + dis + ">" + esc(o[1]) + "</button>"; }).join("") + '</div><span class="es-erro" role="alert"></span></div>';
    if (d[2] === "conf") return '<div class="es-c" data-caixa="' + parte + "." + d[0] + '"><span class="es-rot" id="' + id + '">' + esc(d[1]) + '</span><div class="es-op uma" role="group" aria-labelledby="' + id + '"><button type="button"' + k + ' data-v="SIM" data-solta="1" aria-pressed="false"' + dis + '>Confirmei com o Júlio</button></div><span class="es-quem"></span><span class="es-erro" role="alert"></span></div>';
    // 17/12: lista longa: digita e ela filtra; só vale nome que está na lista
    if (d[2] === "busca") return '<div class="es-c" data-caixa="' + parte + "." + d[0] + '"><label for="' + id + '">' + esc(d[1]) + '</label><div class="es-combo"><input id="' + id + '" type="text" role="combobox" aria-expanded="false" aria-autocomplete="list" aria-controls="' + id + '-l" data-busca="' + d[0] + '" data-parte="' + parte + '" placeholder="Digite para pesquisar" autocomplete="off" spellcheck="false" maxlength="140"' + dis + '><div class="es-ops" id="' + id + '-l" role="listbox" hidden></div></div><span class="es-nota"></span><span class="es-erro" role="alert"></span></div>';
    if (d[2] === "sel") return '<div class="es-c" data-caixa="' + parte + "." + d[0] + '"><label for="' + id + '">' + esc(d[1]) + '</label><select id="' + id + '"' + k + dis + '></select><span class="es-nota"></span><span class="es-erro" role="alert"></span></div>';
    if (d[2] === "obs") return '<div class="es-c" data-caixa="' + parte + "." + d[0] + '"><label for="' + id + '">' + esc(d[1]) + '</label><textarea id="' + id + '" rows="3" maxlength="500"' + k + dis + '></textarea><span class="es-erro" role="alert"></span></div>';
    var at = { txt: 'type="text" autocapitalize="characters"', num: 'type="text" inputmode="numeric"', rs: 'type="text" inputmode="decimal" placeholder="0,00"', data: 'type="date"', tel: 'type="tel" inputmode="tel" placeholder="(62) 90000-0000"', mail: 'type="email" inputmode="email" autocapitalize="none" placeholder="nome@gmail.com"' }[d[2]];
    return '<div class="es-c" data-caixa="' + parte + "." + d[0] + '"><label for="' + id + '">' + esc(d[1]) + '</label><input id="' + id + '" ' + at + (typeof d[3] === "string" ? ' placeholder="Ex.: ' + esc(d[3]) + '"' : "") + k + ' autocomplete="off" maxlength="140"' + dis + '><span class="es-erro" role="alert"></span></div>';
  }
  function grade(parte, lista, travado) { return '<div class="es-grade">' + lista.map(function (d) { return campo(parte, d, travado); }).join("") + "</div>"; }

  // foto grande vira JPG menor antes de subir (o celular manda 5 MB+ e a leitura não precisa disso)
  function encolher(f) {
    if (!/^image\//.test(f.type) || (f.size < 1500000 && /^image\/(jpeg|png|webp)$/.test(f.type))) return Promise.resolve(f);
    return new Promise(function (ok) {
      var u = URL.createObjectURL(f), im = new Image();
      im.onload = function () {
        var m = Math.min(1, 2400 / Math.max(im.width, im.height)), cv = document.createElement("canvas");
        cv.width = Math.round(im.width * m); cv.height = Math.round(im.height * m);
        cv.getContext("2d").drawImage(im, 0, 0, cv.width, cv.height); URL.revokeObjectURL(u);
        cv.toBlob(function (b) { ok(b ? new File([b], f.name.replace(/\.\w+$/, "") + ".jpg", { type: "image/jpeg" }) : f); }, "image/jpeg", 0.88);
      };
      im.onerror = function () { URL.revokeObjectURL(u); ok(f); };
      im.src = u;
    });
  }

  var quando = function (iso) { return iso ? new Date(iso).toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }) : ""; };
  function quemConferiu(d) { return (d.conferidos || []).map(function (c) { return '<div class="r">' + esc(c.rotulo) + (c.corrigido ? " corrigido" : " conferido") + " por " + esc(c.por) + " em " + esc(quando(c.em)) + "</div>"; }).join("") +
    (d.validada ? '<div class="r es-validada">✓ Certidão validada por ' + esc(d.validada.por) + " em " + esc(quando(d.validada.em)) + " · estado civil: " + esc(String(d.validada.estadoCivil || "").toLowerCase()) + "</div>" : ""); }
  /* 21/12/2026 (Morais): certidão tem muitos nomes e a IA erra — o Gestor de Vendas abre, confere e valida */
  var CIVIS = [["SOLTEIRO", "Solteiro(a)"], ["CASADO", "Casado(a)"], ["DIVORCIADO", "Divorciado(a)"], ["VIÚVO", "Viúvo(a)"], ["SEPARADO", "Separado(a)"]];
  function civil(s) { var v = String(s || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim().replace(/A$/, "O"); return v === "VIUVO" ? "VIÚVO" : v; }
  /* op = { estado, interno, chamar(acao, corpo) -> Promise(resposta), aoMudar(estado), verArquivo(espaco, n) } */
  function montar(raizEl, op) {
    var e = op.estado, lendo = {}, aviso = {}, digitando = {}, erroDuv = {}, civDig = {}, ckDig = {}, erroVal = {}, fechado = e.situacao !== "ABERTO", apontando = false;
    raizEl.innerHTML = '<div class="es-f">' + (op.interno ? "" : '<div class="es-obs" data-dev role="status" style="margin:0" hidden></div>') + '<section class="es-bloco es-falta" aria-live="polite"></section>' +
      (op.interno ? '<section class="es-bloco"><h3>Parte do Gestor de Vendas</h3><p class="es-sub">O corretor não vê estes campos. Se tiver carro na permuta, os documentos do carro aparecem no link dele.</p>' + grade("hudson", HUDSON, fechado) + '<div class="es-obs" data-se="v"></div></section>' +
      '<section class="es-bloco"><h3>Valores e banco</h3><p class="es-sub">O contrato precisa destes dados. O que já estava na planilha aparece pronto; o que faltar, preencha aqui.</p>' + grade("hudson", VALORES, fechado) + '<div class="es-conta" data-conta role="status"></div></section>' : "") +
      '<section class="es-bloco"><h3>Cliente</h3><p class="es-sub">Pode preencher aos poucos: tudo fica salvo.</p>' + grade("corretor", CLIENTE, fechado) + '<div class="es-docs"></div></section>' +
      '<section class="es-bloco"><h3>Corretor</h3><p class="es-sub">Dados que vão no contrato.</p>' + grade("corretor", CORRETOR, fechado) + "</section>" +
      (op.interno ? '<section class="es-bloco"><h3>Observações</h3><p class="es-sub">Chegam junto com a mensagem da Secretaria de Vendas quando você finalizar. O corretor não vê.</p>' + grade("hudson", OBS, fechado) + "</section>" : "") + "</div>" +
      '<input type="file" hidden multiple accept="image/jpeg,image/png,image/webp,application/pdf">';
    var arq = raizEl.querySelector('input[type=file]'), espacoDaVez = "";

    function pintar(erros) {
      fechado = e.situacao !== "ABERTO";
      var f = e.faltas || [], fl = raizEl.querySelector(".es-falta"), li = function (x) { return "<li>" + esc(x) + "</li>"; };
      var dvl = !op.interno && !fechado && !!e.devolvidoMotivo; fl.classList.toggle("pronto", !f.length && !dvl);
      fl.innerHTML = fechado ? "<h3>Formulário finalizado</h3>" : !f.length ? (dvl ? "<h3>Corrija o que foi pedido</h3>" : "<h3>Tudo certo</h3>") + (op.interno ? "Confira os documentos e clique em Finalizar." : dvl ? "Nenhum item está faltando. Troque ou corrija só o que foi apontado acima." : "Recebemos tudo. O Gestor de Vendas vai conferir e finalizar.")
        : "<h3>" + (f.length === 1 ? "Falta 1 item" : "Faltam " + f.length + " itens") + "</h3>" + (op.interno ? ["HUDSON", "CORRETOR"].map(function (q) {
          var l = f.filter(function (x) { return x.quem === q; }); return l.length ? '<b class="q">' + (q === "HUDSON" ? "Gestor de Vendas" : "Corretor") + "</b><ul>" + l.map(function (x) { return li(x.texto); }).join("") + "</ul>" : ""; }).join("") : "<ul>" + f.map(li).join("") + "</ul>");
      // 17/12: a Secretaria devolveu a venda: o corretor também lê o que está errado
      var dev = raizEl.querySelector("[data-dev]"); if (dev) { dev.hidden = fechado || !e.devolvidoMotivo; dev.style.display = dev.hidden ? "none" : ""; dev.innerHTML = dev.hidden ? "" : "<b>A venda voltou para corrigir:</b> " + esc(e.devolvidoMotivo) + "<br>Se for um dado ou documento seu, corrija aqui mesmo e avise o Gestor de Vendas."; }
      [["hudson", HUDSON], ["hudson", VALORES], ["hudson", OBS], ["corretor", CLIENTE], ["corretor", CORRETOR]].forEach(function (g) {
        g[1].forEach(function (d) {
          var cx = raizEl.querySelector('[data-caixa="' + g[0] + "." + d[0] + '"]'); if (!cx) return;
          cx.hidden = !mostra(d[4], e); cx.style.display = cx.hidden ? "none" : "";
          var pl = g[1] === VALORES, preso = pl && ((e.planilha || {}).travados || []).indexOf(d[0]) >= 0;
          var v = ((pl ? e.planilha : e[g[0]]) || {})[d[0]], i = cx.querySelector("input,textarea,select");
          if (d[2] === "sel") { var ops = ((e.opcoes || {})[d[0]] || []).slice(); if (v && ops.indexOf(v) < 0) ops.unshift(v); i.innerHTML = '<option value="">Escolha…</option>' + ops.map(function (o) { return '<option value="' + esc(o) + '">' + esc(o) + "</option>"; }).join(""); }
          if (pl) { var nt = cx.querySelector(".es-nota"); if (!nt) { nt = document.createElement("span"); nt.className = "es-nota"; i.after(nt); } nt.textContent = preso ? "Já estava na planilha" : ""; }
          if (i) { if (document.activeElement !== i && !cx.classList.contains("ruim")) i.value = v == null ? "" : d[2] === "rs" ? brl(v) : v; i.disabled = fechado || preso; }
          // clicou em Finalizar com algo faltando: cada campo vazio fica marcado até ser preenchido
          var vazio = apontando && !fechado && !cx.hidden && d[2] !== "obs" && (v == null || v === ""), er = cx.querySelector(".es-erro");
          cx.classList.toggle("falta", vazio); if (vazio && !er.textContent) er.textContent = FALTA; else if (!vazio && er.textContent === FALTA) er.textContent = "";
          else cx.querySelectorAll("button").forEach(function (b) { var on = b.dataset.v === v; b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); b.disabled = fechado; });
          var qm = cx.querySelector(".es-quem"); if (qm) { qm.textContent = v ? "Por " + (e.hudson.julioPor || "") + " em " + quando(e.hudson.julioEm) : ""; cx.querySelector("button").textContent = v ? "✓ Confirmado com o Júlio" : "Confirmei com o Júlio"; }
        });
      });
      var ct = raizEl.querySelector("[data-conta]"); if (ct) { var cs = contas(); ct.innerHTML = cs.map(function (x) { return '<div class="' + (x[0] ? "ok" : "dif") + '">' + x[1] + "</div>"; }).join(""); ct.style.display = cs.length ? "" : "none"; }
      var ob = raizEl.querySelector('.es-obs[data-se="v"]'); if (ob) { ob.textContent = "O carro entra como o sinal do contrato de compra e venda: o valor dele é descontado do que falta pagar. Observação que vai no contrato: " + (e.obsVeiculo || ""); ob.style.display = mostra("v", e) ? "" : "none"; }
      var foco = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.duv : "";
      raizEl.querySelector(".es-docs").innerHTML = (e.docs || []).map(function (d) {
        var rec = aviso[d.espaco] || (d.recusa && d.recusa.motivo), dv = (d.duvidas || []).length > 0 || !!d.validar, cls = (dv ? "duv" : d.ok ? "ok" : rec ? "ruim" : "") + (apontando && !fechado && d.pedido && !d.ok ? " falta" : "");
        return '<div class="es-doc ' + cls + '"><span class="ic" aria-hidden="true">' + (dv ? "?" : d.ok ? "✓" : rec ? "!" : "") + '</span><div style="min-width:0"><div class="n">' + esc(d.rotulo) + "</div>" +
          (d.ok ? '<div class="r">' + esc(d.resumo) + "</div>" : "") + (d.avisos || []).map(function (a) { return '<div class="a">' + esc(a) + "</div>"; }).join("") + quemConferiu(d) + (d.duvidas || []).map(function (x) { return duvida(d.espaco, x); }).join("") + validarHtml(d) +
          (rec ? '<div class="m">' + (d.ok ? "O último envio foi recusado: " : "Recusado: ") + esc(rec) + "</div>" : "") + (!d.pedido ? '<div class="r">Não é mais pedido nesta venda.</div>' : "") + "</div>" +
          '<div class="b">' + (lendo[d.espaco] ? '<span class="es-lendo">' + esc(lendo[d.espaco]) + "</span>" :
            (d.ok && op.verArquivo ? d.arquivos.map(function (a, n) { return '<button type="button" class="es-bt az" data-ver="' + d.espaco + '" data-n="' + n + '">Ver' + (d.arquivos.length > 1 ? " " + (n + 1) : "") + "</button>"; }).join("") : "") +
            (fechado ? "" : '<button type="button" class="es-bt ' + (d.ok ? "claro" : "") + '" data-env="' + d.espaco + '">' + (d.ok ? "Trocar" : "Enviar") + "</button>" +
              (d.ok && !d.pedido ? '<button type="button" class="es-bt claro" data-tirar="' + d.espaco + '">Tirar</button>' : ""))) + "</div></div>";
      }).join("");
      if (foco) { var fi = raizEl.querySelector('input[data-duv="' + foco + '"]'); if (fi) { fi.focus(); fi.setSelectionRange(fi.value.length, fi.value.length); } }
      if (erros) Object.keys(erros).forEach(function (p) { Object.keys(erros[p]).forEach(function (k) { marcar(p, k, erros[p][k]); }); });
    }
    // conferência das contas do contrato: avisa, não trava
    function contas() {
      var p = e.planilha || {}, h = e.hudson || {}, r = [], rs = function (n) { return "R$ " + brl(n); }, igual = function (a, b) { return Math.abs(a - b) < 0.01; };
      var carro = h.veiculo === "SIM", sinal = Number((carro ? h.valorVeiculo : h.sinalValor) || 0), entrada = Number(p.entrada || 0);
      if (p.valorMao && p.financiamento && sinal) {
        var saldo = p.valorMao - sinal - entrada, ok = igual(saldo, p.financiamento);
        r.push([ok, "Valor na mão " + rs(p.valorMao) + " − " + (carro ? "carro " : "sinal ") + rs(sinal) + (entrada ? " − entrada " + rs(entrada) : "") + " = <b>" + rs(saldo) + "</b>. " +
          (ok ? "Bate com o financiamento." : "O financiamento informado é " + rs(p.financiamento) + ": diferença de <b>" + rs(Math.abs(saldo - p.financiamento)) + "</b>. Confira antes de finalizar.")]);
      }
      if (p.valorMao && p.comissao && !p.vendedorPaga) {
        var total = p.valorMao + p.comissao, tem = p.valorContrato;
        r.push([!tem || igual(tem, total), "Valor na mão + comissão = <b>" + rs(total) + "</b>. " + (!tem ? "É o valor do contrato." : igual(tem, total) ? "Bate com o valor do contrato." : "Na planilha, o valor do contrato é " + rs(tem) + ". Confira antes de finalizar.")]);
      }
      return r;
    }
    // campo que a IA leu com dúvida: mostra o que ela leu; confirma como está ou corrige ali mesmo
    function duvida(espaco, x) {
      var id = espaco + "." + x.campo, v = digitando[id] == null ? x.valor : digitando[id];
      return '<div class="es-duv"><b>A IA leu com dúvida: ' + esc(x.rotulo) + "</b>" + (x.motivo ? "<span>" + esc(x.motivo) + "</span>" : "") +
        (fechado ? "<span>" + esc(x.valor) + "</span>" : '<div class="es-link"><input type="text" data-duv="' + id + '" aria-label="' + esc(x.rotulo) + '" autocomplete="off" maxlength="300" value="' + esc(v) + '"><button type="button" class="es-bt" data-conf="' + id + '">' + (v.trim() === x.valor ? "Está certo" : "Salvar correção") + "</button></div>" +
          '<span class="es-erro" role="alert">' + esc(erroDuv[id] || "") + "</span>") + "</div>";
    }
    function validarHtml(d) {
      if (!d.validar) return "";
      var esp = d.espaco, motivo = String(d.validar.motivo || ""), sel = civDig[esp] != null ? civDig[esp] : civil(d.validar.estadoCivil);
      var txt = '<b>Valide esta certidão</b><span>' + esc(motivo.charAt(0).toUpperCase() + motivo.slice(1)) + ". Abra em <b>Ver</b> e confira. Se for a certidão do comprador, escolha o estado civil e valide. Se não for, clique em <b>Trocar</b> ou peça outra ao corretor.</span>";
      if (fechado) return '<div class="es-duv">' + txt + "</div>";
      return '<div class="es-duv es-val">' + txt +
        '<label class="es-val-l">Estado civil do comprador<select data-civ="' + esp + '"><option value="">Escolha…</option>' +
        CIVIS.map(function (c) { return '<option value="' + c[0] + '"' + (c[0] === sel ? " selected" : "") + ">" + c[1] + "</option>"; }).join("") + "</select></label>" +
        '<label class="es-val-ck"><input type="checkbox" data-civck="' + esp + '"' + (ckDig[esp] ? " checked" : "") + "> Abri a certidão e conferi: é a do comprador e o estado civil está certo</label>" +
        '<button type="button" class="es-bt" data-validar="' + esp + '">Validar a certidão</button><span class="es-erro" role="alert">' + esc(erroVal[esp] || "") + "</span></div>";
    }
    function validar(b) {
      var esp = b.dataset.validar, s = raizEl.querySelector('select[data-civ="' + esp + '"]'), ck = raizEl.querySelector('input[data-civck="' + esp + '"]');
      civDig[esp] = s.value; ckDig[esp] = ck.checked;
      if (!s.value) { erroVal[esp] = "Escolha o estado civil do comprador."; pintar(); return; }
      if (!ck.checked) { erroVal[esp] = "Marque que você abriu e conferiu a certidão."; pintar(); return; }
      b.disabled = true;
      op.chamar("validar", { espaco: esp, estadoCivil: s.value, confirmo: true }).then(function (r) {
        if (!r || !r.ok || r.erroValidar) { erroVal[esp] = r && r.erroValidar ? r.erroValidar.motivo : erroTxt(r && r.erro); pintar(); return; }
        delete erroVal[esp]; delete civDig[esp]; delete ckDig[esp]; receber(r);
      });
    }
    function conferir(b) {
      var id = b.dataset.conf, p = id.split("."), i = raizEl.querySelector('input[data-duv="' + id + '"]'); b.disabled = true;
      op.chamar("conferir", { espaco: p[0], campo: p[1], valor: i.value.trim() }).then(function (r) {
        if (!r || !r.ok || r.erroConferir) { erroDuv[id] = r && r.erroConferir ? r.erroConferir.motivo : erroTxt(r && r.erro); digitando[id] = i.value; pintar(); return; }
        delete erroDuv[id]; delete digitando[id]; receber(r);
      });
    }
    // ---------- campo com pesquisa ----------
    function opcoesDe(i) { var v = (e.planilha || {})[i.dataset.busca], l = ((e.opcoes || {})[i.dataset.busca] || []).slice(); if (v && l.indexOf(v) < 0) l.unshift(v); return l; }
    function listar(i, tudo) {
      var q = tudo ? [] : limpo(i.value).split(/\s+/).filter(Boolean), cx = i.nextElementSibling, at = (e.planilha || {})[i.dataset.busca];
      var l = opcoesDe(i).filter(function (o) { var n = limpo(o); return q.every(function (p) { return n.indexOf(p) >= 0; }); });
      if (q.length) l.sort(function (a, b) { return (limpo(a).indexOf(q[0]) === 0 ? 0 : 1) - (limpo(b).indexOf(q[0]) === 0 ? 0 : 1); });
      cx.innerHTML = l.map(function (o, n) { return '<div role="option" id="' + i.id + "-" + n + '" data-op="' + esc(o) + '" aria-selected="' + (o === at) + '">' + esc(o) + "</div>"; }).join("") || '<div class="nada">Nenhum nome com "' + esc(i.value.trim()) + '"</div>';
      cx.hidden = false; i.setAttribute("aria-expanded", "true"); i.removeAttribute("aria-activedescendant");
      if (q.length && l.length) ativar(i, 0); else cx.scrollTop = 0;
      cx.scrollIntoView({ block: "nearest" });
    }
    function ativar(i, n) {
      var cx = i.nextElementSibling, l = cx.querySelectorAll("[data-op]"); if (!l.length) return; n = (n + l.length) % l.length;
      l.forEach(function (o, k) { o.classList.toggle("on", k === n); }); i.setAttribute("aria-activedescendant", l[n].id);
      var o = l[n]; if (o.offsetTop < cx.scrollTop) cx.scrollTop = o.offsetTop; else if (o.offsetTop + o.offsetHeight > cx.scrollTop + cx.clientHeight) cx.scrollTop = o.offsetTop + o.offsetHeight - cx.clientHeight;
    }
    function fecharLista(i) { i.nextElementSibling.hidden = true; i.setAttribute("aria-expanded", "false"); i.removeAttribute("aria-activedescendant"); }
    function escolher(i, o) { fecharLista(i); i.value = o; if (o === (e.planilha || {})[i.dataset.busca]) { marcar(i.dataset.parte, i.dataset.busca, ""); return; } salvar(i.dataset.parte, i.dataset.busca, o); }
    raizEl.addEventListener("focusin", function (ev) { var i = ev.target; if (i.dataset && i.dataset.busca) { i.select(); listar(i, true); } });
    raizEl.addEventListener("focusout", function (ev) {
      var i = ev.target; if (!i.dataset || !i.dataset.busca) return; fecharLista(i);
      var t = limpo(i.value), at = (e.planilha || {})[i.dataset.busca] || "", o = opcoesDe(i).find(function (x) { return limpo(x) === t; });
      if (o && o !== at) return escolher(i, o);
      if (t && !o) marcar(i.dataset.parte, i.dataset.busca, '"' + i.value.trim() + '" não está na lista. Pesquise e escolha um dos nomes.'); else marcar(i.dataset.parte, i.dataset.busca, "");
      i.value = at;
    });
    raizEl.addEventListener("mousedown", function (ev) { if (ev.target.closest(".es-ops")) ev.preventDefault(); });
    raizEl.addEventListener("keydown", function (ev) {
      var i = ev.target; if (!i.dataset || !i.dataset.busca) return;
      var cx = i.nextElementSibling, l = [].slice.call(cx.querySelectorAll("[data-op]")), n = l.findIndex(function (o) { return o.classList.contains("on"); });
      if (ev.key === "ArrowDown" || ev.key === "ArrowUp") { ev.preventDefault(); if (cx.hidden) listar(i, true); else ativar(i, ev.key === "ArrowDown" ? n + 1 : n < 0 ? l.length - 1 : n - 1); }
      else if (ev.key === "Enter" && !cx.hidden) { ev.preventDefault(); if (n >= 0) escolher(i, l[n].dataset.op); }
      else if (ev.key === "Escape" && !cx.hidden) { ev.preventDefault(); i.value = (e.planilha || {})[i.dataset.busca] || ""; fecharLista(i); }
    });
    raizEl.oninput = function (ev) {
      if (ev.target.dataset.busca) { marcar(ev.target.dataset.parte, ev.target.dataset.busca, ""); listar(ev.target, !ev.target.value.trim()); return; }
      var id = ev.target.dataset.duv; if (!id) return; digitando[id] = ev.target.value;
      var p = id.split("."), d = (e.docs || []).find(function (x) { return x.espaco === p[0]; }), x = d && d.duvidas.find(function (y) { return y.campo === p[1]; });
      raizEl.querySelector('[data-conf="' + id + '"]').textContent = x && ev.target.value.trim() === x.valor ? "Está certo" : "Salvar correção";
    };
    function marcar(p, k, txt) { var cx = raizEl.querySelector('[data-caixa="' + p + "." + k + '"]'); if (!cx) return; cx.classList.toggle("ruim", !!txt); cx.querySelector(".es-erro").textContent = txt || ""; }
    function receber(r, erros) { e = r; if (op.aoMudar) op.aoMudar(e); pintar(erros); }
    var fila = Promise.resolve();
    function salvar(p, k, v) {
      fila = fila.then(function () {
        marcar(p, k, ""); var o = {}; o[p] = {}; o[p][k] = v;
        return op.chamar("salvar", o).then(function (r) {
          if (!r || !r.ok) { marcar(p, k, erroTxt(r && r.erro)); return; }
          receber(r, r.erros);
          if (!(r.erros && r.erros[p] && r.erros[p][k])) { var cx = raizEl.querySelector('[data-caixa="' + p + "." + k + '"]'); if (cx) { cx.classList.add("salvo"); setTimeout(function () { cx.classList.remove("salvo"); }, 1600); } }
        });
      });
      return fila;
    }
    async function enviar(espaco, arquivos) {
      var fim = function (m) { delete lendo[espaco]; if (m) aviso[espaco] = m; pintar(); };
      if (!arquivos.length) return;
      if (arquivos.length > 4) return fim(erroTxt("QUANTIDADE_DE_ARQUIVOS"));
      delete aviso[espaco]; lendo[espaco] = "Enviando…"; pintar();
      try {
        var l = await Promise.all(arquivos.map(encolher));
        if (l.some(function (f) { return !/^(image\/(jpeg|png|webp)|application\/pdf)$/.test(f.type); })) return fim(erroTxt("TIPO_DE_ARQUIVO"));
        if (l.some(function (f) { return f.size > 10485760; })) return fim(erroTxt("ARQUIVO_GRANDE"));
        var u = await op.chamar("upload", { espaco: espaco, arquivos: l.map(function (f) { return { nome: f.name, tipo: f.type, tamanho: f.size }; }) });
        if (!u || !u.ok) return fim(erroTxt(u && u.erro));
        for (var i = 0; i < l.length; i++) {
          var r = await fetch(u.envios[i].url, { method: "PUT", headers: { "Content-Type": l[i].type }, body: l[i] });
          if (!r.ok) return fim(erroTxt("ARQUIVO_NAO_CHEGOU"));
        }
        lendo[espaco] = "Conferindo o documento…"; pintar();
        var x = await op.chamar("ler", { espaco: espaco, arquivos: u.envios.map(function (v, n) { return { caminho: v.caminho, nome: l[n].name }; }) });
        delete lendo[espaco];
        if (!x || !x.ok) return fim(erroTxt(x && x.erro));
        receber(x);
      } catch (err) { fim(erroTxt("REDE")); }
    }
    raizEl.onclick = function (ev) {
      var op1 = ev.target.closest("[data-op]"); if (op1) { escolher(op1.closest(".es-combo").querySelector("input"), op1.dataset.op); return; }
      if (ev.target.dataset.busca && ev.target.nextElementSibling.hidden && !ev.target.disabled) { listar(ev.target, true); return; }
      var b = ev.target.closest("button"); if (!b || b.disabled) return;
      if (b.dataset.conf) { conferir(b); return; }
      if (b.dataset.validar) { validar(b); return; }
      if (b.dataset.k) { var lig = b.classList.contains("on"); if (!lig || b.dataset.solta) salvar(b.dataset.parte, b.dataset.k, lig ? null : b.dataset.v); return; }
      if (b.dataset.env) { espacoDaVez = b.dataset.env; arq.value = ""; arq.click(); return; }
      if (b.dataset.ver) { op.verArquivo(b.dataset.ver, Number(b.dataset.n)); return; }
      if (b.dataset.tirar) { b.disabled = true; op.chamar("remover", { espaco: b.dataset.tirar }).then(function (r) { if (r && r.ok) receber(r); else { aviso[b.dataset.tirar] = erroTxt(r && r.erro); pintar(); } }); }
    };
    raizEl.onchange = function (ev) {
      var i = ev.target;
      if (i === arq) { enviar(espacoDaVez, Array.prototype.slice.call(arq.files)); return; }
      if (i.dataset.civ) { civDig[i.dataset.civ] = i.value; delete erroVal[i.dataset.civ]; return; }
      if (i.dataset.civck) { ckDig[i.dataset.civck] = i.checked; delete erroVal[i.dataset.civck]; return; }
      if (i.dataset.k) salvar(i.dataset.parte, i.dataset.k, i.value.trim());
    };
    pintar();
    return { atualizar: function (x) { e = x; pintar(); }, estado: function () { return e; }, esperar: function () { return fila; },
      // Finalizar com pendência: marca o que falta e leva até o primeiro
      apontar: function () {
        apontando = true; pintar();
        var a = raizEl.querySelector(".es-c.falta,.es-c.ruim,.es-doc.falta,.es-doc.duv") || raizEl.querySelector(".es-falta"), i = a.querySelector("input:not([type=file]),select,button");
        a.scrollIntoView({ block: "center" }); if (i && !i.dataset.busca && !a.classList.contains("es-falta")) i.focus({ preventScroll: true });
      } };
  }
  raiz.EsteiraForm = { montar: montar, quemConferiu: quemConferiu, erroTxt: erroTxt, esc: esc, brl: brl };
})(window);
