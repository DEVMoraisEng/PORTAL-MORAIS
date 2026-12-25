/* venda-dossie.js — bloco "Dossiê do comprador" no painel da casa.
 * Carregado pelo vendas.html (uma linha, depois do app.js). Fala só com o
 * Apps Script PORTAL-VENDA; não chama nenhuma função de escrita do portal.
 * Se o painel do vendas.html mudar de estrutura, o bloco não aparece e o
 * resto do portal segue igual. */
(function () {
  "use strict";
  var URL_PORTAL_VENDA = "https://script.google.com/macros/s/AKfycbxmdaPwqDXkfkuUbIU1MW8Ga5-J7mQRxbF_Xju-C1Zsa5kvuFgctg-dbx214f8qHfDWQA/exec";   // URL /exec do PORTAL-VENDA deste ambiente (Task 7 e subida)

  var DOCS = [
    { id: "C1_IDENTIDADE",  rotulo: "Comprador 1 — identidade (CNH ou RG)", comprador: 1 },
    { id: "C1_COMPROVANTE", rotulo: "Comprador 1 — comprovante de endereço", comprador: 1 },
    { id: "C2_IDENTIDADE",  rotulo: "Comprador 2 — identidade (CNH ou RG)", comprador: 2 },
    { id: "C2_COMPROVANTE", rotulo: "Comprador 2 — comprovante de endereço", comprador: 2 },
    { id: "APROVACAO",      rotulo: "Aprovação da Caixa", comprador: 0 }
  ];
  /* 15/12/2026 (dono, venda real da casa de rua): a certidão de casamento não tinha onde ficar. Só no portal novo
     (o estado traz espacosExtra quando a base tem a coluna). Ao anexar, a IA lê e preenche o estado civil e o regime
     de bens dos compradores ("ESTADO CIVIL JA TEM ANEXADO, TEM QUE PUXAR AUTOMATICO"); Ler de novo regrava. */
  var DOCS_EXTRA = [
    { id: "CERTIDAO_CASAMENTO", rotulo: "Certidão de casamento ou de união estável", comprador: 0, leAoAnexar: true }
  ];
  /* entrega 13: casa de rua escolhe pronta × em construção (CASA DE CONDOMÍNIO só nas páginas do condomínio;
     CASA DE RUA é o valor antigo — ainda libera os documentos, mas nenhum botão fica marcado) */
  var TIPOS_CASA = ["CASA PRONTA", "CASA EM CONSTRUÇÃO"];
  var MSG = {
    AINDA_NAO_LIBERADO: "Isto ainda não dá para fazer pelo portal. Nada foi gravado. Avise a TI.",
    NAO_AUTORIZADO: "Sua sessão expirou — entre de novo no portal.",
    SEM_PERMISSAO: "Seu login não tem acesso a Vendas.",
    SEM_PERMISSAO_TESTES: "O perfil TESTES só consulta; não grava.",
    UPLOAD_FALHOU: "Não consegui guardar o arquivo — tente de novo.",
    TROCAR_SEM_ARQUIVO: "Escolha o arquivo novo para trocar.",
    TIPO_DE_ARQUIVO_NAO_SUPORTADO: "Formato não suportado — envie foto em JPG ou PNG, ou PDF. (Foto de iPhone em HEIC: tire um print ou exporte como JPG.)",
    ARQUIVO_GRANDE: "Arquivo grande demais (PDF até 10 MB).",
    SEM_ARQUIVO: "Esse espaço ainda não tem arquivo.",
    ARQUIVO_NAO_LEGIVEL: "Não consegui abrir os arquivos desse espaço — envie de novo em JPG, PNG ou PDF.",
    MOTIVO_OBRIGATORIO: "Escreva o motivo da devolução.",
    SEM_RESPOSTA: "O servidor não respondeu — confira a internet e tente de novo.",
    PORTAL_VENDA_NAO_CONFIGURADO: "O dossiê ainda não foi ligado neste ambiente.",
    NADA_NOVO: "Não há documento novo para ler — para ler de novo um que já foi lido, use Ler de novo na linha dele.",
    NENHUM_LIDO: "Nenhum documento foi lido — veja o motivo de cada um abaixo.",
    SEM_COMPROVANTE_1: "O comprador 1 ainda não tem comprovante de endereço.",
    COMPROVANTE_1_NAO_LIDO: "Leia o comprovante do comprador 1 antes (o endereço dele ainda está vazio).",
    GRAVACAO_FALHOU: "Não consegui gravar no Notion — tente de novo.",
    LEITURA_FALHOU: "Não consegui ler agora — tente de novo.",
    /* 29/10: condições especiais e "Redigir com IA" */
    COLUNA_FALTANDO: "Falta a coluna CONTRATO - CONDIÇÕES ESPECIAIS na base de vendas — avise o administrador.",
    CHAVE_IA_FALTANDO: "A IA ainda não foi ligada neste ambiente (falta a chave da OpenAI).",
    IA_SO_OPENAI: "O Redigir com IA só funciona com a OpenAI ligada.",
    MODELO_NAO_CONFIGURADO: "O modelo do contrato do condomínio não está configurado.",
    MODELO_ILEGIVEL: "Não consegui abrir o modelo do contrato para a IA ler.",
    LEITURA_RECUSADA: "A IA não quis redigir esse pedido — reescreva com mais detalhe.",
    /* 05/11: Ver e Excluir cada anexo do dossiê */
    ARQUIVO_MUDOU: "A lista de arquivos mudou (alguém anexou ou excluiu) — a tela foi atualizada; confira e tente de novo.",
    ESPACO_DESCONHECIDO: "Documento desconhecido — atualize a página e tente de novo.",
    ESPACO_SEM_LEITURA: "Esse documento só fica guardado; não tem leitura.",
    CONTRATO_ASSINADO: "O contrato já foi assinado — os documentos do dossiê não podem mais ser excluídos.",
    ENVELOPE_ABERTO: "O contrato já foi enviado para assinatura. Para mudar, cancele o envelope primeiro.",
    NOTION_OCUPADO: "O Notion está ocupado — tente de novo em 1 minuto."
  };

  function esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function mensagemDeErro(erro, arquivoGuardado, foiLerDocumento, r) {
    var e = String(erro || "");
    /* 15/12/2026 (dono): o mesmo arquivo não entra em dois lugares da venda (só o comprovante de endereço repete entre pessoas) */
    if (e === "ARQUIVO_REPETIDO") {
      var onde = r && (r.repetidoEmRotulo || ROTULOS[r.repetidoEm] || r.repetidoEm);
      return "Esse arquivo já está " + (onde ? "em " + onde : "em outro lugar desta venda") +
        " — o mesmo documento não entra duas vezes. Só o comprovante de endereço pode ser o mesmo entre pessoas, um para cada.";
    }
    if (arquivoGuardado) return "Arquivo guardado; a leitura falhou — use Ler de novo.";
    if (e === "SEM_RESPOSTA" && foiLerDocumento)
      return "O servidor demorou a responder — o arquivo pode ter sido guardado. Use Ler de novo antes de enviar outra vez.";
    if (e.indexOf("COLUNA_FALTANDO: ") === 0) return "A base não tem a coluna " + e.slice(17) + " — avise o desenvolvedor.";
    if (e.indexOf("TIPO_DE_COLUNA_ERRADO: ") === 0) return "A coluna " + e.slice(23) + " está com o tipo errado no Notion — avise o desenvolvedor.";
    return MSG[e] || "Algo deu errado (" + e + ") — tente de novo.";
  }
  function resumo(r) {
    var n = (r.preenchidos || []).length, o = (r.observacoes || []).length;
    var s = n ? "Lido: " + n + (n === 1 ? " campo preenchido" : " campos preenchidos") : "Lido: nenhum campo novo";
    if (o) s += "; " + o + (o === 1 ? " observação" : " observações") + " (veja abaixo)";
    s += r.dossie === "FALTA DOCUMENTO" ? "; ainda falta documento." : "; confira os dados e marque Conferido.";
    return s;
  }
  function escala(w, h, max) {
    var m = Math.max(w, h);
    if (m <= max) return { w: w, h: h };
    return { w: Math.round(w * max / m), h: Math.round(h * max / m) };
  }
  function tipoAceito(mime) {
    if (mime === "application/pdf") return "pdf";
    if (["image/jpeg", "image/png", "image/webp"].indexOf(mime) >= 0) return "imagem";
    return "";
  }
  /* true só para o placeholder que abrirObra põe em #pn-body enquanto carrega:
   * um único filho, classe "vazio", com o spinner .load dentro. Qualquer outra
   * coisa com .load (o spinner dos comentários, por exemplo) não conta. */
  function painelCarregando(qtdFilhos, classesPrimeiroFilho, primeiroTemLoad) {
    return qtdFilhos === 1 && classesPrimeiroFilho === "vazio" && !!primeiroTemLoad;
  }

  /* 26/11/2026 (dono): "melhora a visualização dos documentos anexados — cada um num card, separando cada item (TIPO DE
   * CASA, COMPRADORES, DOC…), cada um com um card maior". Só a moldura muda: o conteúdo, os botões (data-acao) e o que
   * cada um faz são os mesmos. */
  function cartao(titulo, corpo, extra) {
    return '<div class="dz-card' + (extra ? " " + extra : "") + '"><div class="dz-card-t">' + esc(titulo) + "</div>" + corpo + "</div>";
  }
  function html(e, ui) {
    var travado = !e.tipoCasa, ocupado = !!ui.ocupado, testes = !!ui.testes;
    var dis = function (cond) { return cond ? " disabled" : ""; };
    var h = '<div class="grp">Dossiê do comprador</div>';
    if (testes) h += '<div class="dz-aviso">Perfil TESTES só consulta.</div>';
    var c = "";
    c += '<div class="dz-linha"><span class="dz-rot">Tipo de casa</span>' + TIPOS_CASA.map(function (t) {
      return '<button type="button" data-acao="tipo" data-valor="' + esc(t) + '" class="bt ghost bt-mini' +
        (e.tipoCasa === t ? " on" : "") + '"' + dis(ocupado || testes) + ">" + esc(t) + "</button>";
    }).join(" ") + (e.tipoCasaPelaObra ? " <small>(pela obra — pode trocar)</small>"
      : e.tipoCasa && TIPOS_CASA.indexOf(e.tipoCasa) < 0 ? " <small>(hoje: " + esc(e.tipoCasa) + " — escolha pronta ou em construção)</small>" : "") + "</div>";
    if (travado) c += '<div class="dz-aviso">Escolha o tipo de casa para liberar os documentos.</div>';
    h += cartao("Tipo de casa", c, "dz-card-tipo");
    c = '<div class="dz-linha"><span class="dz-rot">Compradores</span>' + ["1", "2"].map(function (n) {
      return '<button type="button" data-acao="dois" data-valor="' + n + '" class="bt ghost bt-mini' +
        ((ui.dois ? "2" : "1") === n ? " on" : "") + '">' + n + "</button>";
    }).join(" ") + "</div>";
    /* 05/11/2026: em 1, a aba Compradores esconde o comprador 2 — mas o que já está gravado dele sai no contrato.
       Nada é apagado sozinho: só avisa. */
    if (!ui.dois && (e.comprador2ComDados || e.doisCompradores))
      c += '<div class="dz-aviso">O comprador 2 tem dados gravados e vai sair no contrato. Apague os dados dele para tirá-lo.</div>';
    h += cartao("Compradores", c, "dz-card-comp");
    h += cartao("Enviar e ler documentos", htmlSoltar(e, ui) + htmlLerTodos(e, ui, "topo"), "dz-card-soltar");
    c = "";
    DOCS.forEach(function (d) {
      if (d.comprador === 2 && !ui.dois) return;
      var n = Number((e.arquivos && e.arquivos[d.id]) || 0) || 0, extra = "";
      /* entrega 13: o comprador 2 costuma morar com o 1 — repete só o comprovante (a identidade é pessoal) */
      if (d.id === "C2_COMPROVANTE") {
        var n1 = Number((e.arquivos && e.arquivos.C1_COMPROVANTE) || 0) || 0;
        extra = ' <button type="button" class="bt ghost bt-mini" data-acao="copiar-comprovante"' + dis(travado || ocupado || testes || !n1) +
          (n1 ? "" : ' title="Anexe e leia o comprovante do comprador 1 primeiro"') + ">Usar o mesmo do comprador 1</button>";
      }
      c += linhaDoc(d, n, e, ui, travado, extra);
    });
    DOCS_EXTRA.forEach(function (d) {
      if ((e.espacosExtra || []).indexOf(d.id) < 0) return;
      c += linhaDoc(d, Number((e.arquivos && e.arquivos[d.id]) || 0) || 0, e, ui, travado, "");
    });
    h += cartao(ui.dois ? "Documentos dos compradores" : "Documentos do comprador", c, "dz-card-docs");
    c = htmlSituacao("Dossiê do comprador", e.dossie, "", dis(travado || ocupado || testes)) + htmlObservacao(e.observacao);
    if (ui.msg && (ui.msgGrupo || "comprador") === "comprador") c += '<div class="dz-msg">' + esc(ui.msg) + "</div>";
    h += cartao("Conferência do dossiê do comprador", c, "dz-card-sit");
    return h + htmlImovel(e, ui);
  }

  /* ---- entrega 13: anexar sem ler + "Ler documentos" (uma leitura para todos os novos da casa) ---- */
  function pendentesDe(e) { return (e && Array.isArray(e.pendentes)) ? e.pendentes : []; }
  /* uma linha de documento: Anexar (soma arquivos: frente e verso), Trocar (substitui), Ler de novo (só este) */
  function linhaDoc(d, n, e, ui, travado, extra) {
    var ocupado = !!ui.ocupado, testes = !!ui.testes;
    var dis = function (cond) { return cond ? " disabled" : ""; };
    var novo = n > 0 && pendentesDe(e).indexOf(d.id) >= 0;
    /* 04/11/2026 (dono, "não gosto dessa visualização"): cada documento é uma linha com a situação na bolinha
       (falta · anexado · novo para ler) e SÓ os botões que servem — sem arquivo, só Anexar; com arquivo, Trocar,
       Ler de novo e "+ Anexar" (frente e verso). Antes eram sempre três botões, dois apagados. */
    var st = !n ? "falta" : novo ? "novo" : "ok";
    var txt = !n ? "falta" : (n + (n === 1 ? " arquivo" : " arquivos")) + (novo ? " · novo, não lido" : "");
    /* 05/11/2026: o contador "N arquivos" abre a lista dos arquivos do espaço, cada um com Ver e Excluir (a exclusão
       confirma na própria linha: Sim, excluir / Cancelar). Servidor antigo, sem os nomes: o contador fica em texto. */
    var nomes = (e && e.arquivosNomes && Array.isArray(e.arquivosNomes[d.id])) ? e.arquivosNomes[d.id] : null;
    var aberta = !!(nomes && nomes.length && ui.listas && ui.listas[d.id]);
    if (n && nomes && nomes.length)
      txt = '<button type="button" class="dz-arqs-bt" data-acao="arquivos" data-espaco="' + d.id + '" aria-expanded="' + aberta + '">' +
        txt + (aberta ? " ▴" : " ▾") + "</button>";
    var lista = "";
    if (aberta) {
      var conf = ui.excluir && ui.excluir.espaco === d.id ? Number(ui.excluir.n) : -1;
      lista = '<ul class="dz-arqs">' + nomes.map(function (nome, i) {
        var at = ' data-espaco="' + d.id + '" data-n="' + i + '"';
        var acoes = conf === i
          ? '<b class="dz-arq-conf">Excluir este arquivo?</b> <button type="button" class="bt bt-mini dz-perigo" data-acao="excluir-sim"' + at + dis(travado || ocupado || testes) + ">Sim, excluir</button> " +
            '<button type="button" class="bt ghost bt-mini" data-acao="excluir-nao"' + at + ">Cancelar</button>"
          : '<button type="button" class="bt ghost bt-mini" data-acao="ver-arq"' + at + dis(ocupado) + ">Ver</button> " +
            '<button type="button" class="bt ghost bt-mini" data-acao="excluir-arq"' + at + dis(travado || ocupado || testes) + ">Excluir</button>";
        return '<li><span class="dz-arq-nome">' + esc(nome) + "</span>" + '<span class="dz-acoes">' + acoes + "</span></li>";
      }).join("") + "</ul>";
    }
    var b = !n
      ? '<button type="button" class="bt bt-mini" data-acao="anexar" data-espaco="' + d.id + '"' + dis(travado || ocupado || testes) + ">Anexar</button>"
      : '<button type="button" class="bt ghost bt-mini" data-acao="trocar" data-espaco="' + d.id + '"' + dis(travado || ocupado || testes) + ">Trocar</button> " +
        (d.semLeitura ? "" : '<button type="button" class="bt ghost bt-mini" data-acao="reler" data-espaco="' + d.id + '"' + dis(travado || ocupado || testes) + ">Ler de novo</button> ") +
        '<button type="button" class="bt ghost bt-mini" data-acao="anexar" data-espaco="' + d.id + '" title="Somar outro arquivo (frente e verso)"' + dis(travado || ocupado || testes) + ">+ Anexar</button>";
    return '<div class="dz-linha dz-doc dz-doc-' + st + '"><span class="dz-rot"><i class="dz-st" aria-hidden="true"></i>' + esc(d.rotulo) +
      ' <small class="dz-st-txt' + (novo ? " dz-novo" : "") + '">' + txt + "</small>" +
      (ui.ocupado === d.id ? " <b>" + esc(ui.ocupadoTexto || "lendo…") + "</b>" : "") + "</span>" +
      '<span class="dz-acoes">' + b + (extra || "") + "</span>" + lista + "</div>";
  }
  /* botão único da casa: lê comprador e imóvel juntos (uma chamada, uma escrita). Aparece no topo do
     dossiê e no fim dos documentos do imóvel; a mensagem sai junto do botão clicado (onde). */
  function htmlLerTodos(e, ui, onde) {
    var travado = !e.tipoCasa, ocupado = !!ui.ocupado, testes = !!ui.testes, n = pendentesDe(e).length;
    var h = '<div class="dz-linha dz-lote"><span class="dz-rot">' + (ui.ocupado === "lote" ? "<b>lendo " + n + (n === 1 ? " documento" : " documentos") + "… (até 3 minutos)</b>"
      : n ? n + (n === 1 ? " documento novo para ler" : " documentos novos para ler") : "Nenhum documento novo") + "</span>" +
      '<button type="button" class="bt bt-mini" data-acao="ler-todos" data-onde="' + esc(onde) + '"' + ((travado || ocupado || testes || !n) ? " disabled" : "") + ">Ler documentos" +
      (n ? " (" + n + (n === 1 ? " novo" : " novos") + ")" : "") + "</button></div>";
    if (ui.msgGrupo === "lote-" + onde) h += htmlMsgLote(ui);
    return h;
  }
  var ROTULOS = {};
  [{ id: "C1_IDENTIDADE", r: "Identidade do comprador 1" }, { id: "C1_COMPROVANTE", r: "Comprovante do comprador 1" },
   { id: "C2_IDENTIDADE", r: "Identidade do comprador 2" }, { id: "C2_COMPROVANTE", r: "Comprovante do comprador 2" },
   { id: "APROVACAO", r: "Aprovação da Caixa" }, { id: "IMOVEL_MATRICULA", r: "Matrícula" }, { id: "IMOVEL_CERTIDAO_MAE", r: "Certidão mãe" },
   { id: "IMOVEL_ALVARA", r: "Alvará" }, { id: "IMOVEL_HABITESE", r: "Habite-se" }, { id: "CERTIDAO_CASAMENTO", r: "Certidão de casamento" }].forEach(function (x) { ROTULOS[x.id] = x.r; });
  /* resultado do lerDocumentos → [{ok, texto}] por espaço */
  function resultadosLote(r) {
    return ((r && r.resultados) || []).map(function (x) {
      var rot = ROTULOS[x.espaco] || x.espaco;
      if (!x.ok) {
        var e = String(x.erro || ""), m = /^(COLUNA_FALTANDO|TIPO_DE_COLUNA_ERRADO)/.test(e) ? mensagemDeErro(e)
          : (MSG[e] || "a leitura falhou (" + e + ").") + " Continua como novo: clique em Ler documentos de novo ou em Ler de novo.";
        return { ok: false, texto: rot + ": não lido — " + m };
      }
      var n = (x.preenchidos || []).length, o = (x.observacoes || []).length;
      return { ok: true, texto: rot + ": " + (n ? n + (n === 1 ? " campo preenchido" : " campos preenchidos") : "nenhum campo novo") +
        (o ? "; " + o + (o === 1 ? " observação" : " observações") : "") };
    });
  }
  function htmlMsgLote(ui) {
    var h = ui.msg ? '<div class="dz-msg">' + esc(ui.msg) + "</div>" : "";
    if (ui.resultados && ui.resultados.length)
      h += '<ul class="dz-res">' + ui.resultados.map(function (x) {
        return '<li class="' + (x.ok ? "dz-ok" : "dz-erro") + '">' + esc(x.texto) + "</li>";
      }).join("") + "</ul>";
    return h;
  }
  /* ---- entrega 13: "Soltar todos os documentos" ----
   * s = { arquivos: [{ id, nome, estado, tipo, espaco, pessoa: {nome, chave}, sugestao, escolha, resultado }], pessoas: { chave: escolha } }
   * estado: "classificando" | "guardado" (imóvel/aprovação, foi direto) | "pessoa" (espera Confirmar compradores)
   *         | "desconhecido" (espera "isto é: …") | "erro" | "ignorado" | "anexado"
   * Documento de pessoa nunca é guardado sem a confirmação (regra do dono). */
  var TIPO_ROTULO = { IDENTIDADE: "identidade", COMPROVANTE: "comprovante de endereço", APROVACAO: "aprovação da Caixa",
                      MATRICULA: "matrícula", CERTIDAO_MAE: "certidão mãe", ALVARA: "alvará", HABITESE: "habite-se", OUTRO: "não reconhecido" };
  /* 05/11/2026 (dono): no comprovante de endereço o nome do titular não importa, só o endereço — cada comprovante
     vira uma linha própria (não se junta à pessoa pelo nome) e já vem como Comprador 1 */
  function ehComprovante(a) { return String(a && a.tipo || "").toUpperCase() === "COMPROVANTE"; }
  function chavePessoa(a) { return ehComprovante(a) ? "comp:" + a.id : (a.pessoa && a.pessoa.chave) || "arq:" + a.id; }
  function pessoasDoEnvio(s) {
    var lista = [], vistas = {};
    ((s && s.arquivos) || []).forEach(function (a) {
      if (a.estado !== "pessoa") return;
      var k = chavePessoa(a), comp = ehComprovante(a);
      if (!vistas[k]) {
        vistas[k] = { chave: k, nome: comp ? "Comprovante de endereço (" + a.nome + ")" : (a.pessoa && a.pessoa.nome) || "",
                      tipos: [], arquivos: [], sugestao: comp ? (a.sugestao || "C1") : a.sugestao || "" };
        lista.push(vistas[k]);
      }
      var p = vistas[k];
      if (p.tipos.indexOf(a.tipo) < 0) p.tipos.push(a.tipo);
      p.arquivos.push(a.nome);
      if (!p.sugestao && a.sugestao) p.sugestao = a.sugestao;
    });
    lista.forEach(function (p) {
      var esc = s.pessoas && s.pessoas[p.chave];
      p.escolha = esc !== undefined ? esc : p.sugestao;
    });
    return lista;
  }
  function espacoDaPessoa(quem, tipo) {
    if (quem !== "C1" && quem !== "C2") return null;
    return tipo === "IDENTIDADE" ? quem + "_IDENTIDADE" : tipo === "COMPROVANTE" ? quem + "_COMPROVANTE" : null;
  }
  /* o que falta escolher (ou está contraditório) antes de Confirmar compradores; "" = pode confirmar */
  function conferirEscolhas(s) {
    var pessoas = pessoasDoEnvio(s), uso = {};
    for (var i = 0; i < pessoas.length; i++) {
      var p = pessoas[i];
      if (!p.escolha) return "Escolha quem é " + (p.nome || "a pessoa do arquivo " + p.arquivos[0]) + ".";
      if (p.escolha !== "NAO" && p.tipos.indexOf("IDENTIDADE") >= 0 && p.nome) {
        if (uso[p.escolha] && uso[p.escolha] !== p.chave)
          return "Duas pessoas como " + (p.escolha === "C1" ? "Comprador 1" : "Comprador 2") + " — confira.";
        uso[p.escolha] = p.chave;
      }
    }
    var semDestino = ((s && s.arquivos) || []).filter(function (a) { return a.estado === "desconhecido" && !a.escolha; });
    if (semDestino.length) return "Diga o que é o arquivo " + semDestino[0].nome + " (ou Ignorar).";
    return "";
  }
  /* depois de confirmar: [{ id, espaco }] dos arquivos a guardar (pessoa → espaço do comprador; desconhecido → o escolhido) */
  function destinosDoEnvio(s) {
    var escolhaDe = {};
    pessoasDoEnvio(s).forEach(function (p) { escolhaDe[p.chave] = p.escolha; });
    var r = [];
    ((s && s.arquivos) || []).forEach(function (a) {
      var esp = a.estado === "pessoa" ? espacoDaPessoa(escolhaDe[chavePessoa(a)], a.tipo)
        : a.estado === "desconhecido" && a.escolha && a.escolha !== "IGNORAR" ? a.escolha : null;
      if (esp) r.push({ id: a.id, espaco: esp });
    });
    return r;
  }
  function opcoesEspacos(e) {
    var im = e && e.imovel, sem = (im && Array.isArray(im.semColunas)) ? im.semColunas : [];
    var lista = DOCS.map(function (d) { return [d.id, d.rotulo]; });
    if (im && !im.erro) DOCS_IMOVEL.forEach(function (d) { if (!(d.coluna && sem.indexOf(d.coluna) >= 0)) lista.push([d.id, d.rotulo]); });
    return lista;
  }
  function htmlSoltar(e, ui) {
    var travado = !e.tipoCasa, ocupado = !!ui.ocupado, testes = !!ui.testes, s = ui.soltar;
    var dis = (travado || ocupado || testes) ? " disabled" : "";
    var h = '<div class="dz-soltar' + (dis ? " dz-off" : "") + '" data-soltar>' +
      "<b>Soltar todos os documentos aqui</b> <small>(arraste os arquivos da casa de uma vez: RG/CNH, comprovantes, aprovação da Caixa, matrícula, certidão mãe, alvará, habite-se — o sistema identifica cada um)</small> " +
      '<button type="button" class="bt bt-mini" data-acao="soltar-escolher"' + dis + ">Escolher vários arquivos</button></div>";
    if (!s || !s.arquivos || !s.arquivos.length) return h;
    h += '<ul class="dz-res dz-soltos">' + s.arquivos.map(function (a) {
      var t = a.estado === "classificando" ? "identificando…" : a.estado === "erro" ? "não consegui identificar (" + (a.erro || "erro") + ")"
        : (TIPO_ROTULO[a.tipo] || a.tipo || "") +
          (a.estado === "pessoa" ? (ehComprovante(a) ? " — confirme de qual comprador abaixo"
             : " de " + ((a.pessoa && a.pessoa.nome) || "nome não lido") + " — confirme o comprador abaixo")
           : a.estado === "desconhecido" ? " — diga o que é abaixo" : a.estado === "ignorado" ? " — ignorado"
           : a.espaco ? (a.duplicado ? " → já estava em " + (ROTULOS[a.espaco] || a.espaco) + " (não repeti)" : " → guardado em " + (ROTULOS[a.espaco] || a.espaco)) : "");
      return '<li class="' + (a.estado === "erro" ? "dz-erro" : "") + '">' + esc(a.nome) + " → " + esc(t) +
        (a.resultado ? " → " + esc(a.resultado) : "") + "</li>";
    }).join("") + "</ul>";
    var pessoas = pessoasDoEnvio(s), desconhecidos = s.arquivos.filter(function (a) { return a.estado === "desconhecido"; });
    if (pessoas.length || desconhecidos.length) {
      var d2 = (ocupado || testes) ? " disabled" : "";
      if (pessoas.length) {
        h += '<div class="dz-aviso">Encontrei documentos de: ' + esc(pessoas.map(function (p) { return p.nome || "(sem nome legível)"; }).join(", ")) +
          ". Diga quem é o Comprador 1 e o Comprador 2 — nada de pessoa é gravado antes de confirmar.</div>";
        pessoas.forEach(function (p) {
          h += '<div class="dz-linha"><span class="dz-rot">' + esc(p.nome || "Sem nome legível (" + p.arquivos.join(", ") + ")") +
            " <small>(" + esc(p.tipos.map(function (t) { return TIPO_ROTULO[t] || t; }).join(", ")) + ")</small></span>" +
            '<select data-pessoa="' + esc(p.chave) + '"' + d2 + ">" +
            [["", "— escolha —"], ["C1", "Comprador 1"], ["C2", "Comprador 2"], ["NAO", "Não é comprador (ignorar)"]].map(function (o) {
              return '<option value="' + o[0] + '"' + (p.escolha === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>";
            }).join("") + "</select></div>";
        });
      }
      desconhecidos.forEach(function (a) {
        h += '<div class="dz-linha"><span class="dz-rot">' + esc(a.nome) + " <small>isto é:</small></span>" +
          '<select data-arquivo="' + esc(a.id) + '"' + d2 + '><option value="">— escolha —</option>' +
          opcoesEspacos(e).map(function (o) { return '<option value="' + esc(o[0]) + '"' + (a.escolha === o[0] ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") +
          '<option value="IGNORAR"' + (a.escolha === "IGNORAR" ? " selected" : "") + ">Ignorar este arquivo</option></select></div>";
      });
      var falta = conferirEscolhas(s);
      h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="soltar-confirmar"' + ((ocupado || testes || falta) ? " disabled" : "") +
        ">Confirmar compradores e ler</button> " + (falta ? "<small>" + esc(falta) + "</small>" : "") + "</div>";
    }
    return h;
  }
  /* resultado do lerDocumentos → texto por espaço (para a lista por arquivo) */
  function resultadoPorEspaco(r) {
    var m = {};
    ((r && r.resultados) || []).forEach(function (x) {
      var n = (x.preenchidos || []).length;
      m[x.espaco] = x.ok ? (n ? n + (n === 1 ? " campo preenchido" : " campos preenchidos") : "lido, nenhum campo novo")
                         : "não lido (" + (MSG[x.erro] || x.erro) + ")";
    });
    return m;
  }
  function resumoLote(r) {
    var res = (r && r.resultados) || [], ok = res.filter(function (x) { return x.ok; }).length;
    var s = ok === res.length ? "Lidos " + ok + (ok === 1 ? " documento." : " documentos.") : "Lidos " + ok + " de " + res.length + " documentos.";
    return s + " Confira os dados e marque Conferido.";
  }

  /* entrega 11: "Documentos do imóvel" — matrícula, alvará e habite-se lidos pela IA, que
   * preenchem as colunas CONTRATO - * da casa. Mesmas ações do dossiê do comprador
   * (lerDocumento com o espaço IMOVEL_*, conferir/devolver com grupo "imovel"). Casa de
   * condomínio: o imóvel do contrato vem da linha do condomínio, então a seção só avisa. */
  var DOCS_IMOVEL = [
    { id: "IMOVEL_MATRICULA", rotulo: "Matrícula (certidão do cartório)" },
    { id: "IMOVEL_ALVARA",    rotulo: "Alvará de construção" },
    { id: "IMOVEL_HABITESE",  rotulo: "Habite-se" },
    /* entrega 13: certidão da matrícula-mãe do condomínio/loteamento (opcional; some se a coluna não existe) */
    { id: "IMOVEL_CERTIDAO_MAE", rotulo: "Certidão mãe (matrícula-mãe do condomínio/loteamento)", coluna: "IMÓVEL - CERTIDÃO MÃE" }
  ];
  function isoBR(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : String(s || ""); }
  function areaBR(n) {
    if (n === null || n === undefined || n === "" || !isFinite(Number(n))) return "";
    return Number(n).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) + " m²";
  }
  /* os dados do contrato já gravados na casa (só os preenchidos) */
  /* 04/11/2026 (dono, "horrível isso aqui, organize"): a situação do dossiê numa etiqueta colorida com os botões ao
     lado; o histórico da leitura recolhido (só o que pede atenção fica aberto) e cada linha enxuta. */
  function classeSituacao(v) {
    var n = String(v || "").normalize("NFD").replace(/[̀-ͯ]/g, "").toUpperCase();
    if (/CONFERIDO$/.test(n) && !/CONFERIR/.test(n)) return "ok";
    if (/FALTA|DEVOLVID/.test(n)) return "falta";
    if (/CONFERIR|LIDO/.test(n)) return "novo";
    return "nada";
  }
  function htmlSituacao(rotulo, valor, grupo, dis) {
    var g = grupo ? ' data-grupo="' + grupo + '"' : "";
    return '<div class="dz-linha dz-situacao"><span class="dz-rot">' + esc(rotulo) + ': <b class="dz-selo dz-selo-' + classeSituacao(valor) + '">' +
      esc(valor || "—") + "</b></span>" +
      '<span class="dz-acoes"><button type="button" class="bt bt-mini" data-acao="conferir"' + g + dis + ">Marcar conferido</button> " +
      '<button type="button" class="bt ghost bt-mini" data-acao="devolver"' + g + dis + ">Devolver</button></span></div>";
  }
  var RE_ATENCAO = /conferir|n[ãa]o parece|nada foi|falhou|diferente|n[ãa]o bate|ileg[íi]vel|vencid/i;
  function linhasObservacao(texto) {
    return String(texto || "").split(/\r?\n/).map(function (l) { return l.trim(); }).filter(Boolean).map(function (l) {
      var m = /^\[([^\]]+)\]\s*([\s\S]*)$/.exec(l), quem = m ? m[1] : "", txt = m ? m[2] : l;
      txt = txt.replace(/o campo (CONTRATO - )?(.+?) foi atualizado pelo documento mais recente/i, function (_, a, c) { return c + " atualizado"; });
      return { quem: quem, texto: txt, atencao: RE_ATENCAO.test(txt) };
    });
  }
  function htmlObservacao(texto) {
    var ls = linhasObservacao(texto);
    if (!ls.length) return "";
    var item = function (x) { return '<li' + (x.atencao ? ' class="dz-atencao"' : "") + ">" + esc(x.texto) + (x.quem ? ' <small>' + esc(x.quem) + "</small>" : "") + "</li>"; };
    var at = ls.filter(function (x) { return x.atencao; });
    return (at.length ? '<ul class="dz-obs dz-obs-at">' + at.map(item).join("") + "</ul>" : "") +
      '<details class="dz-hist"><summary>Histórico da leitura (' + ls.length + ")</summary><ul class=\"dz-obs\">" + ls.map(item).join("") + "</ul></details>";
  }
  function dadosImovel(d) {
    if (!d) return [];
    var alv = [d.alvaraNumero ? "nº " + d.alvaraNumero : "", d.alvaraData ? "de " + isoBR(d.alvaraData) : ""].filter(Boolean).join(" ");
    return [["Matrícula", d.matricula], ["CRI", d.cri], ["Área do lote", areaBR(d.area)], ["Confrontações", d.confrontacoes],
            ["Alvará", alv],
            ["Habite-se", [d.habiteseNumero ? "nº " + d.habiteseNumero : "", d.habiteseData ? "de " + isoBR(d.habiteseData) : ""].filter(Boolean).join(" ")],
            ["Condomínio/loteamento", d.loteamentoDenominacao],
            ["Matrícula-mãe", [d.loteamentoMatricula, d.loteamentoCartorio].filter(Boolean).join(" — ")]]
      .filter(function (x) { return x[1]; });
  }
  function htmlLoteamento(l) {
    if (!l) return "";
    var itens = [["Denominação", l.denominacao], ["Matrícula do loteamento", l.matricula], ["Cartório", l.cartorio]]
      .filter(function (x) { return x[1]; });
    if (!itens.length) return "";
    return '<div class="dz-aviso">Condomínio/loteamento lido do documento (gravado na casa e usado no contrato):</div><ul>' +
      itens.map(function (x) { return "<li>" + esc(x[0]) + ": " + esc(x[1]) + "</li>"; }).join("") + "</ul>";
  }
  function htmlImovel(e, ui) {
    var im = e && e.imovel;
    if (!im) return "";   // servidor antigo, sem a seção
    var h = '<div class="grp">Documentos do imóvel</div>';
    if (e.tipoCasa === "CASA DE CONDOMÍNIO")
      return h + '<div class="dz-aviso">Casa de condomínio: os dados do imóvel do contrato vêm da linha do condomínio (VENDAS CONDOMÍNIO).</div>';
    if (im.erro) return h + '<div class="dz-aviso">' + esc(mensagemDeErro(im.erro)) + "</div>";
    var travado = !e.tipoCasa, ocupado = !!ui.ocupado, testes = !!ui.testes;
    var dis = function (cond) { return cond ? " disabled" : ""; };
    var c = "";
    if (travado) c += '<div class="dz-aviso">Escolha o tipo de casa para liberar os documentos.</div>';
    var semColunas = Array.isArray(im.semColunas) ? im.semColunas : [];
    DOCS_IMOVEL.forEach(function (d) {
      if (d.coluna && semColunas.indexOf(d.coluna) >= 0) return;
      var n = Number((im.arquivos && im.arquivos[d.id]) || 0) || 0;
      c += linhaDoc(d, n, e, ui, travado, "");
    });
    h += cartao("Documentos do imóvel", c, "dz-card-docs");   /* 26/11/2026: cada parte num cartão */
    c = htmlSituacao("Dossiê do imóvel", im.dossie, "imovel", dis(travado || ocupado || testes));
    var dados = dadosImovel(im.dados);
    /* 04/11: o que a IA leu numa tabela de duas colunas (rótulo · valor), não numa lista corrida */
    if (dados.length) c += '<dl class="dz-dados">' + dados.map(function (x) { return "<dt>" + esc(x[0]) + "</dt><dd>" + esc(x[1]) + "</dd>"; }).join("") + "</dl>";
    c += htmlObservacao(im.observacao);
    c += htmlLoteamento(ui.loteamento);
    if (ui.msg && ui.msgGrupo === "imovel") c += '<div class="dz-msg">' + esc(ui.msg) + "</div>";
    /* 04/11: o segundo "Ler documentos" (fim do imóvel) só aparece quando há o que ler; o do topo fica sempre */
    c += (pendentesDe(e).length || ui.msgGrupo === "lote-imovel" ? htmlLerTodos(e, ui, "imovel") : "");
    return h + cartao("Conferência do dossiê do imóvel", c, "dz-card-sit");
  }
  /* entrega 13: depois de gravar no Notion, o painel da casa (vendas.html) recarrega os campos ao ouvir
     window "venda:dados-gravados" com detail { pageId, gravados? } (gravados: { coluna: valor } quando há) */
  var EVENTO_GRAVADO = "venda:dados-gravados";
  /* 05/11/2026: o seletor "Compradores 1 | 2" do dossiê manda na aba Compradores do painel da casa de rua. O vendas.html
     ouve window "dossie:compradores" com detail { pageId, n }: n = 1 esconde o comprador 2, 2 mostra, 0 = ainda não
     sabe (casa trocando / estado não carregou) e o painel mostra tudo. Só o painel (#painel) ouve; o cartão do
     condomínio não tem esse seletor. */
  var EVENTO_COMPRADORES = "dossie:compradores";
  function detalheCompradores(pageId, u) { return { pageId: pageId, n: u ? (u.dois ? 2 : 1) : 0 }; }
  function detalheGravado(pageId, r) {
    var d = { pageId: pageId };
    if (r && r.gravados && typeof r.gravados === "object" && Object.keys(r.gravados).length) d.gravados = r.gravados;
    return d;
  }
  /* 31/10 (dono): salvar ou voltar o fluxo avisa a tela com a coluna FLUXO PERSONALIZADO como ficou gravada — o cartão
     do condomínio redesenha o quadro do pro soluto sem reler a base. Mesma conta do servidor (FluxoLivre.serializar). */
  function detalheFluxoGravado(pageId, ed, voltar) {
    var f = { valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas };
    if (ed.semComissao) f.semComissao = true;
    if (ed.sinalExcecao) f.sinalExcecao = ed.sinalExcecao;
    if (ed.fgtsNoSinal && temFgts(ed)) f.fgtsNoSinal = true;
    return { pageId: pageId, gravados: { "FLUXO PERSONALIZADO": voltar ? "" : FL().serializar(f) } };
  }
  /* 09/12/2026 (Gustavo): a marca "Usar FGTS para abater o sinal" só vale com FGTS no fluxo */
  /* 18/12/2026 (dono): a lista dos fluxos simulados da proposta (o escolhido pelo cliente primeiro) para carregar no editor */
  function htmlFluxosSimulados(ed, dis) {
    var s = ed.simulados;
    if (!s) return "";
    if (s.carregando) return '<div class="dz-nota">Lendo os fluxos simulados da proposta…</div>';
    if (s.erro) return '<div class="dz-nota">' + esc(s.erro) + "</div>";
    if (!s.fluxos.length) return '<div class="dz-nota">' + (s.proposta ? "A proposta desta venda ainda não tem fluxos simulados (cada PDF do Fluxo personalizado da proposta entra na lista)." : "Esta venda não está ligada a uma proposta (coluna ID PROPOSTA vazia).") + "</div>";
    var F = FL(), h = '<div class="vb-fx-tab" style="overflow-x:auto"><table class="tbl-fx" style="border-collapse:collapse;width:100%;font-size:.9em"><thead><tr><th>Fluxo simulado</th><th>Entrada</th><th></th></tr></thead><tbody>';
    s.fluxos.forEach(function (f, k) {
      var r = f.resumo || {}, d = new Date(f.criado_em), p2 = function (n) { return ("0" + n).slice(-2); };
      h += "<tr><td>" + (f.escolhido ? "<b>✓ Escolhido pelo cliente</b> · " : "") + esc(r.texto || "") + '<div class="dz-nota">' + (isNaN(d) ? "" : p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + "/" + d.getFullYear()) +
        " · " + esc(f.criado_por || "") + "</div></td><td style=\"white-space:nowrap;text-align:right\">" + esc(F.moeda(r.entrada || 0)) + "</td>" +
        '<td><button type="button" class="bt ' + (f.escolhido ? "" : "ghost ") + 'bt-mini vb-fx-pdf" data-acao="c-fluxo-sim-usar" data-k="' + k + '"' + dis + ">Carregar</button></td></tr>";
    });
    return h + "</tbody></table></div>";
  }
  function temFgts(ed) { return (ed.linhas || []).some(function (l) { return l.t === "fgts"; }); }
  /* espaço IMOVEL_* = seção do imóvel (a mensagem aparece lá) */
  function grupoDoEspaco(id) { return /^IMOVEL_/.test(String(id || "")) ? "imovel" : "comprador"; }

  var MSG_CONTRATO = {
    /* 01/11/2026: bloco Fiadores (e cônjuge do comprador) */
    COLUNA_NAO_PERMITIDA: "Esse campo não pode ser gravado por aqui — recarregue a página e tente de novo.",
    CPF_INVALIDO: "CPF inválido — confira os números e salve de novo. Nada foi gravado.",
    EMAIL_INVALIDO: "E-mail inválido — confira e salve de novo. Nada foi gravado.",
    CELULAR_INVALIDO: "Telefone inválido: DDD + número (ex.: 62 99999-0000). Nada foi gravado.",
    SO_ADM_LIBERA: "Só um ADM ou o gestor comercial libera divergência ou documento não anexado.",
    MOTIVO_LIBERACAO: "Escreva o motivo da liberação.",
    OPCAO_INVALIDA: "Escolha uma das opções da lista e salve de novo. Nada foi gravado.",
    NADA_PARA_GRAVAR: "Nada mudou — preencha ou corrija um campo antes de salvar.",
    FIADOR_1_NAO_CASADO: "O Fiador 1 não está como casado — escolha o estado civil dele, salve e tente de novo.",
    FIADOR_1_INCOMPLETO: "Preencha o nome e o CPF do Fiador 1, salve e tente de novo.",
    CONJUGE_FIADOR_1_INCOMPLETO: "Preencha o nome e o CPF do cônjuge do Fiador 1, salve e tente de novo.",
    SO_CONDOMINIO: "Isso só vale para as vendas do condomínio.",
    MODELO_NAO_CONFIGURADO: "O modelo do contrato não está configurado neste ambiente.",
    TESTEMUNHAS_INVALIDAS: "Essas testemunhas não estão mais na lista — recarregue e escolha de novo.",
    ENVELOPE_ABERTO: "O contrato já foi enviado para assinatura. Para mudar, cancele o envelope primeiro.",   /* 03/11: trava central */
    CONTRATO_DESATUALIZADO: "O fluxo ou as condições especiais mudaram depois do contrato. Gere o contrato de novo antes de enviar.",
    CADASTRO_NAO_CONFIGURADO: "Os cadastros do contrato não estão configurados neste ambiente.",
    DRIVE_API_DESLIGADA: "Ative o serviço Drive API no PORTAL-VENDA (veja COMO-IMPLANTAR).",
    CONTRATO_FALHOU: "Não consegui gerar o contrato — tente de novo.",
    MODELO_COM_MARCADOR_SOBRANDO: "O modelo do contrato tem um campo sem preenchimento — avise o suporte.",
    FALTAM_DADOS: "Faltam dados para gerar o contrato.",
    PRECONTRATO_FALTANDO: "Gere o pré-contrato e confira antes de gerar o contrato.",
    PRECONTRATO_GRANDE: "O pré-contrato ficou grande demais para abrir pelo portal — avise o desenvolvedor.",
    PRECONTRATO_DESATUALIZADO: "Os dados mudaram depois do pré-contrato — gere o pré-contrato de novo e confira.",
    PRECONTRATO_REFAZER: "Não consegui gerar o contrato — gere o pré-contrato de novo, confira e tente outra vez.",   /* 01/11 */
    NOTION_OCUPADO: "O sistema está ocupado — espere 1 minuto e tente de novo.",
    CONTRATO_EM_ASSINATURA: "Este contrato já foi enviado para assinatura. Para mudar, cancele o envelope primeiro.",
    CAMPOS_INVALIDOS: "Confira os campos.",
    VENDEDOR_SEM_CADASTRO: "O dono da obra não está no cadastro de vendedores — o cadastro do vendedor é feito no Notion, não pelo portal.",
    CORRETOR_NA_VENDA_FALTANDO: "A venda não tem corretor preenchido — preencha o CORRETOR na venda.",
    LOTEAMENTO_SEM_SETOR: "A venda não tem SETOR preenchido — sem ele não dá para criar o cadastro do loteamento.",
    CONTA_SEM_DADOS: "Essa conta está sem os dados bancários no cadastro — digite a conta abaixo.",
    CONTA_INVALIDA: "Essa conta não está mais na lista — recarregue e escolha de novo.",
    GRAVACAO_FALHOU: "Não consegui gravar no cadastro — tente de novo.",
    /* 29/10: Alterar fluxo */
    FLUXO_VENDA_LANCADA: "A venda já foi lançada no Mais Controle — o fluxo não muda mais por aqui.",
    FLUXO_CONTRATO_ASSINADO: "O contrato já foi assinado — mudar o fluxo agora exige aditivo.",
    FLUXO_ASSINATURA_ABERTA: "O contrato está na Clicksign esperando assinatura — cancele o envelope antes de alterar o fluxo.",
    FLUXO_JA_E_O_DA_PROPOSTA: "O fluxo desta venda já é o da proposta.",
    /* 03/11: CRLV da permuta */
    NAO_E_CRLV: "Esse arquivo não parece ser o CRLV do veículo — envie a foto ou o PDF do CRLV (ou preencha à mão).",
    /* 27/11/2026: documento do CRECI do corretor (lerCreciCorretor) */
    NAO_E_CRECI: "Esse arquivo não parece ser documento do corretor — envie a foto ou o PDF do CRECI, do cartão CNPJ, do contrato social ou da CNH/RG.",
    CRECI_ILEGIVEL: "Não consegui ler os dados do corretor nesse arquivo — tente uma foto mais nítida, de frente e com boa luz, ou digite à mão.",
    CRLV_ILEGIVEL: "Não consegui ler os dados do CRLV — tente uma foto mais nítida, de frente e com boa luz, ou preencha à mão.",
    /* 30/10: desconto "isentar a comissão" (venda direta) */
    FLUXO_ISENCAO_AGUARDANDO_MODELO: "Isentar a comissão ainda não está liberado: o contrato do advogado não tem o texto de venda sem corretor. Use desconto em R$ ou %.",
    MODELO_CNPJ_VENDEDOR_DIFERENTE: "O CNPJ do vendedor no cadastro (VENDEDORES – CONTRATO) não é o que está escrito no modelo do contrato — o contrato não foi gerado. Confira o cadastro ou avise o suporte.",
    MODELO_SEM_BLOCO_SEM_COMISSAO: "Esta venda é sem comissão (venda direta), mas o modelo do contrato ainda não tem esse texto — o contrato não foi gerado. Avise o desenvolvedor.",
    FLUXO_PRECO_SEM_PERMISSAO: "Seu login não pode mudar o valor da casa — os nomes de quem pode aparecem no campo Valor da casa."
  };
  /* Nunca inclui nomes de marcador do modelo (resposta.marcadores): esses vão só para o console.
     CAMPOS_INVALIDOS: os motivos (só nomes de campo) vão junto. */
  function mensagemContrato(r) {
    var e = String((r && r.erro) || "");
    /* 03/11: a trava central do envelope aberto (contrato ou termo) e o contrato desatualizado já mandam o texto */
    if ((e === "ENVELOPE_ABERTO" || e === "CONTRATO_DESATUALIZADO") && r && typeof r.mensagem === "string" && r.mensagem) return r.mensagem;
    /* 21/12/2026 (Morais): contrato só depois de o Gestor de Vendas finalizar o formulário da esteira */
    if (e === "PROCESSO_NAO_VALIDADO") return (r && r.mensagem) || "O processo desta venda ainda não foi validado: o Gestor de Vendas precisa finalizar o formulário antes de gerar o contrato.";
    if (e === "CAMPOS_INVALIDOS" && r && Array.isArray(r.erros) && r.erros.length) return "Confira: " + r.erros.join("; ") + ".";
    /* 03/12/2026: diz o que falta na conta escolhida (nada foi gravado) */
    if (e === "CONTA_SEM_DADOS" && r && Array.isArray(r.falta) && r.falta.length)
      return "Conta não salva: no cadastro ela está sem " + listaE(r.falta) + ". Digite os dados abaixo (valem só para esta venda).";
    var m = MSG_CONTRATO[e] || mensagemDeErro(e);
    if (r && Array.isArray(r.salvos) && r.salvos.length && e !== "FALTAM_DADOS") m = "Dados salvos (" + r.salvos.join(", ") + "), mas: " + m;
    return m;
  }
  function listaE(l) { return l.length > 1 ? l.slice(0, -1).join(", ") + " e " + l[l.length - 1] : String(l[0] || ""); }
  /* "NENHUM" | "PRE" | "FINAL" (resposta antiga, sem etapa: pelo gerado) */
  function etapaContrato(e) {
    if (!e) return "NENHUM";
    if (e.etapa === "PRE" || e.etapa === "FINAL" || e.etapa === "NENHUM") return e.etapa;
    return e.gerado ? "FINAL" : "NENHUM";
  }
  /* resposta do contratoEstado → estado do bloco */
  function estadoContrato(r) {
    var p = r && r.pre;
    var o = { gerado: !!(r && r.gerado), nome: (r && r.nome) || "", url: (r && r.url) || "", etapa: etapaContrato(r),
             pre: p ? { nome: p.nome || "", url: p.url || "", em: p.em || "", conferido: !!p.conferido, desatualizado: !!p.desatualizado } : null,
           };
    if (p && Array.isArray(p.pendentes) && p.pendentes.length) o.pre.pendentes = p.pendentes.map(String);   /* 03/12: só o final cobra */
    var t = testemunhasDoEstado(r && r.testemunhas);
    if (t) o.testemunhas = t;
    var c = contaDoEstado(r && r.conta);
    if (c) o.conta = c;
    /* 28/10: termos de confissão de dívida gerados com o contrato (condomínio) */
    if (r && Array.isArray(r.confissao)) o.confissao = r.confissao.map(function (x) { return { tipo: x.tipo === "POS" ? "POS" : "PRE", nome: String(x.nome || "") }; });
    /* 29/10: Alterar fluxo (FluxoVenda.gs) */
    if (r && r.fluxo && typeof r.fluxo === "object") o.fluxo = fluxoDoEstado(r.fluxo);
    /* 31/10/2026: o que falta de obrigatório que o cliente/corretor completa pelo link (null = o servidor não disse) */
    if (r && Array.isArray(r.faltasCliente)) o.faltasCliente = r.faltasCliente.map(String);
    /* 05/11/2026 (dono): casa de rua — reserva de 48 h para assinar, contada do contrato gerado */
    if (r && r.reserva && typeof r.reserva === "object" && /^\d{4}-\d{2}-\d{2}T/.test(String(r.reserva.ate || "")))
      o.reserva = { estado: String(r.reserva.estado || ""), geradoEm: String(r.reserva.geradoEm || ""), ate: String(r.reserva.ate) };
    /* 03/11/2026 (incidente): fluxo/condições gravados depois do contrato final — o Enviar fica travado (assinatura-ui) */
    if (r && typeof r.envioDesatualizado === "boolean") o.envioDesatualizado = r.envioDesatualizado;
    /* 23/11/2026 (Gustavo): casa de rua — o tipo de casa gravado hoje (a pergunta do Gerar pré-contrato mostra qual vale) */
    if (r && r.casaDeRua === true) { o.casaDeRua = true; o.tipoCasa = String(r.tipoCasa || ""); }
    /* 01/11/2026: bloco Fiadores / cônjuge do comprador (só vem no condomínio e quando falta algo) */
    var fb = fiadoresDoEstado(r && r.fiadores);
    if (fb) o.fiadores = fb;
    /* 05/11/2026: casa de rua — bloco Pagamento da comissão (só vem fora do condomínio) */
    var cc = comissaoDoEstado(r && r.comissaoCorretor);
    if (cc) o.comissaoCorretor = cc;
    /* 27/11/2026: quem vai como corretor no contrato (casa de rua) */
    var im = intermediadorDoEstado(r && r.intermediador);
    if (im) o.intermediador = im;
    /* 29/10: condições especiais desta venda (item 16 do quadro-resumo do condomínio) */
    if (r && r.condicoes && typeof r.condicoes === "object")
      o.condicoes = { coluna: !!r.condicoes.coluna, texto: String(r.condicoes.texto || ""), por: String(r.condicoes.por || ""),
                      em: String(r.condicoes.em || ""), max: Number(r.condicoes.max) || 1900 };
    return o;
  }
  /* entrega 12: "Conta de recebimento" — lista (id e título), a escolha desta venda e a conta da obra */
  function contaDoEstado(c) {
    if (c && c.fixa) return { fixa: String(c.fixa) };   /* 28/10: condomínio — conta fixa do item 4.5 (antes sumia aqui) */
    if (!c || !Array.isArray(c.opcoes)) return null;
    var esc = c.escolhida, escolhida = null;
    if (esc && esc.id) escolhida = { id: String(esc.id) };
    else if (esc && (esc.banco || esc.conta || esc.pix))   /* 23/11/2026: conta só com a chave Pix */
      escolhida = { banco: String(esc.banco || ""), agencia: String(esc.agencia || ""), operacao: String(esc.operacao || ""),
                    conta: String(esc.conta || ""), pix: String(esc.pix || "") };
    return { opcoes: c.opcoes.map(function (o) {
               var x = { id: String(o.id || ""), nome: String(o.nome || "") };
               if (Array.isArray(o.falta) && o.falta.length) x.falta = o.falta.map(String);   /* 03/12: conta que não serve ao contrato */
               return x;
             }), escolhida: escolhida, padrao: String(c.padrao || "") };
  }
  var CONTA_DIGITAR = "__digitar";
  /* entrega 14: Operação (opcional) — vazia, o "– Operação:" sai do contrato */
  var CAMPOS_CONTA = [["banco", "Banco"], ["agencia", "Agência"], ["operacao", "Operação (opcional)"], ["conta", "Conta"], ["pix", "Chave PIX (opcional)"]];
  /* modo "Digitar outra conta": escolhido agora na tela (u.contaDigitar) ou a escolha gravada é digitada */
  function contaDigitando(conta, u) {
    if (u && typeof u.contaDigitar === "boolean") return u.contaDigitar;
    return !!(conta && conta.escolhida && !conta.escolhida.id);
  }
  function htmlConta(conta, u, dis) {
    if (!conta) return "";   // servidor antigo
    /* 27/10 (dono): condomínio tem conta fixa (item 4.5 do contrato) — só mostra, não deixa trocar */
    /* 31/10/2026 (dono: o cartão só com o que a pessoa usa): a conta fixa do condomínio não aparece mais na tela —
       o contrato continua levando a conta no item 4.5, o gerador não muda */
    if (conta.fixa) return "";
    u = u || {};
    var rasc = u.rascunho || {}, digitar = contaDigitando(conta, u), esc = conta.escolhida || {};
    var ids = conta.opcoes.map(function (o) { return o.id; });
    var atual = digitar ? CONTA_DIGITAR : (esc.id || (ids.indexOf(conta.padrao) >= 0 ? conta.padrao : ""));
    var h = '<div class="dz-linha"><span class="dz-rot">Conta de recebimento (vai no contrato):</span><select data-conta' + dis + ">";
    if (!atual) h += '<option value="" selected>' + (conta.padrao ? "Conta da obra (padrão)" : "— escolha a conta —") + "</option>";
    /* 03/12/2026 (Juliana): só entra na lista a conta com banco, agência e número (ou só Pix). A que está em uso agora
       continua visível mesmo incompleta, com o que falta escrito. */
    var escondidas = 0, usada = null;
    h += conta.opcoes.map(function (o) {
      var emUso = o.id === atual || o.id === conta.padrao;
      if (o.id === atual) usada = o;
      if (o.falta && !emUso) { escondidas++; return ""; }
      return '<option value="' + esc_(o.id) + '"' + (o.id === atual ? " selected" : "") + ">" + esc_(o.nome) +
        (o.id === conta.padrao ? " (conta da obra)" : "") + (o.falta ? " — falta " + esc_(listaE(o.falta)) : "") + "</option>";
    }).join("");
    h += '<option value="' + CONTA_DIGITAR + '"' + (digitar ? " selected" : "") + ">Digitar outra conta</option></select></div>";
    /* 03/12/2026: a resposta do salvar aparece AQUI — no cartão de cima (Gerar) ela ficava fora da tela e parecia que não salvou */
    if (u.ocupadoContrato === "conta") h += '<div class="dz-linha"><b>salvando a conta…</b></div>';
    if (u.msgConta) h += '<div class="dz-msg" role="status">' + esc_(u.msgConta) + "</div>";
    if (usada && usada.falta)
      h += '<div class="dz-aviso">A conta ' + esc_(usada.nome) + " está sem " + esc_(listaE(usada.falta)) +
        ' no cadastro e o contrato não sai assim. Escolha outra ou "Digitar outra conta".</div>';
    if (escondidas) h += '<div class="dz-msg dz-nota">Não achou a conta? As que estão sem banco, agência ou número no cadastro não aparecem: use "Digitar outra conta".</div>';
    if (digitar) {
      h += '<div class="dz-linha dz-conta">' + CAMPOS_CONTA.map(function (x) {
        var k = "conta|" + x[0], v = k in rasc ? rasc[k] : (esc.id ? "" : (esc[x[0]] || ""));
        return '<label class="dz-campo">' + esc_(x[1]) + ' <input type="text" maxlength="120" data-conta-campo="' + x[0] + '" value="' + esc_(v) + '"' + dis + "></label>";
      }).join(" ") + ' <button type="button" class="bt bt-mini" data-acao="c-salvar-conta"' + dis + ">Salvar conta</button></div>";
      h += '<div class="dz-msg dz-nota">A conta digitada vale só para esta venda (não muda o cadastro). Se for por Pix, basta a chave Pix: deixe banco, agência e conta em branco.</div>';
    }
    return h;
  }
  function esc_(s) { return esc(s); }
  /* entrega 12: formulário com os campos que faltam nos cadastros (vendedor, corretor, loteamento) */
  var SUB_GRUPO = { vendedor: "cadastro do dono da obra", corretor: "cadastro do corretor", loteamento: "cadastro do setor" };
  function htmlCampos(campos, u, dis) {
    if (!campos || (!(campos.grupos || []).length && !campos.conta)) return "";
    var rasc = (u && u.rascunho) || {}, h = '<div class="dz-aviso">Faltam dados do cadastro — preencha aqui (fica salvo no cadastro do Notion):</div>';
    (campos.grupos || []).forEach(function (g) {
      h += '<div class="dz-linha dz-grupo"><b>' + esc(g.titulo) + "</b> <small>(" +
        esc(g.criar ? "novo cadastro" : (SUB_GRUPO[g.grupo] || "cadastro")) + ")</small></div>";
      (g.campos || []).forEach(function (c) {
        var k = g.grupo + "|" + c.coluna, v = rasc[k] || "", attr = ' data-campo="' + esc(k) + '"' + dis;
        var inp;
        if (c.tipo === "opcao") {
          inp = "<select" + attr + '><option value="">—</option>' + (c.opcoes || []).map(function (o) {
            return '<option value="' + esc(o) + '"' + (o === v ? " selected" : "") + ">" + esc(o) + "</option>";
          }).join("") + "</select>";
        } else {
          var tipo = c.tipo === "email" ? "email" : c.tipo === "inteiro" ? "number" : "text";
          inp = '<input type="' + tipo + '"' + (tipo === "number" ? ' min="1" step="1"' : ' maxlength="300"') + attr + ' value="' + esc(v) + '">';
        }
        h += '<div class="dz-linha"><label class="dz-rot">' + esc(c.rotulo) + "</label>" + inp + "</div>";
      });
    });
    if (campos.conta) h += '<div class="dz-aviso">Banco, agência e conta (ou só a chave Pix): escolha ou digite em "Conta de recebimento", abaixo.</div>';
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-salvar-campos"' + dis + ">Salvar dados e gerar pré-contrato</button></div>";
    return h;
  }
  /* 08/12/2026: caixa que já veio preenchida do cadastro (orig) e não foi mexida sai da lista — não regrava o cadastro
     nem faz o "Gerar pré-contrato" achar que há algo digitado */
  function entradasMexidas(l) {
    return (l || []).filter(function (x) {
      if (/^imobNova\|/.test(String(x.chave || ""))) return false;   /* 08/12: caixas da imobiliária nova têm botão próprio — não são do cadastro do corretor */
      return x.orig === null || x.orig === undefined || String(x.valor === null || x.valor === undefined ? "" : x.valor).trim() !== String(x.orig).trim();
    }).map(function (x) { return { chave: x.chave, valor: x.valor }; });
  }
  /* entradas da tela [{chave: "grupo|COLUNA", valor}] + conta digitada (ou null) -> pedido do salvarCamposContrato */
  function pedidoCampos(entradas, contaDigitada) {
    var campos = {}, n = 0;
    (entradas || []).forEach(function (x) {
      var i = String(x.chave || "").indexOf("|"), v = String(x.valor === null || x.valor === undefined ? "" : x.valor).trim();
      if (i <= 0 || !v) return;
      var g = x.chave.slice(0, i), col = x.chave.slice(i + 1);
      if (!campos[g]) campos[g] = {};
      campos[g][col] = v; n++;
    });
    var p = { campos: campos };
    if (contaDigitada) p.conta = contaDigitada;
    return n || contaDigitada ? p : null;
  }
  /* 03/12/2026 (Juliana: "preenche certinho e no final não gera"): o "Gerar pré-contrato" ignorava o que estava digitado e
   * ainda não salvo (cadastro do corretor, conta de recebimento) — só o "Salvar dados e gerar" e o "Salvar conta" gravavam.
   * true = há algo digitado: o Gerar salva antes. Conta digitada igual à já gravada não conta. */
  function temDigitado(entradas, contaDigitada, contaGravada) {
    if (pedidoCampos(entradas, null)) return true;
    if (!contaDigitada) return false;
    var g = contaGravada || {};
    return ["banco", "agencia", "operacao", "conta", "pix"].some(function (k) {
      return String(contaDigitada[k] || "").trim() !== String(g[k] || "").trim();
    });
  }
  /* ---- 05/11/2026 (dono): casa de rua — "Pagamento da comissão — <corretor>" na aba Contrato, sempre ----
   * A forma ({{COMISSAO_FORMA}}) sai do cadastro do corretor em CORRETORES – CONTRATO (chave PIX, banco, agência,
   * conta, titular). Dá para preencher ali e salvar no cadastro (salvarCamposContrato com soSalvar).
   * 19/11/2026 (dono): "Comissão paga por" volta a ser um seletor (Comprador/Vendedor, padrão Comprador) — grava
   * direto na venda (ação salvarComissaoRua), não no cadastro do corretor. O corretor também assina o contrato;
   * sem e-mail válido na coluna E-MAIL de CORRETORES – CONTRATO, o Gerar pré-contrato trava e abre "Faltam
   * dados" com CRECI/CPF/CNPJ/E-MAIL — o e-mail não mora neste bloco, é o mesmo formulário de sempre. */
  function comissaoDoEstado(x) {
    if (!x || typeof x !== "object") return null;
    return { pagaPor: x.pagaPor === "VENDEDOR" ? "VENDEDOR" : "COMPRADOR", corretor: String(x.corretor || ""),
             temCadastro: !!x.temCadastro, duplicado: !!x.duplicado,
             faltaDados: Array.isArray(x.faltaDados) ? x.faltaDados.map(String) : [],   /* 03/12 */
             /* 08/12: o que vai no contrato, preenchido ou não (dados = null quando o servidor é anterior) */
             modo: ["IMOBILIARIA", "AMBOS"].indexOf(x.modo) >= 0 ? x.modo : "CORRETOR",
             dados: x.dados && typeof x.dados === "object" ? { "CRECI": String(x.dados.CRECI || ""), "CPF/CNPJ": String(x.dados["CPF/CNPJ"] || ""),
                                                              "E-MAIL": String(x.dados["E-MAIL"] || "") } : null,
             pessoa: x.pessoa && typeof x.pessoa === "object" ? { nome: String(x.pessoa.nome || ""), temCadastro: !!x.pessoa.temCadastro,
                       duplicado: !!x.pessoa.duplicado, creci: String(x.pessoa.creci || ""), cpfCnpj: String(x.pessoa.cpfCnpj || "") } : null,
             forma: String(x.forma || ""), formaLegada: !!x.formaLegada,
             colunasFaltando: Array.isArray(x.colunasFaltando) ? x.colunasFaltando.map(String) : [],
             campos: (Array.isArray(x.campos) ? x.campos : []).map(function (c) {
               return { coluna: String(c.coluna || ""), rotulo: String(c.rotulo || c.coluna || ""), valor: String(c.valor || ""), existe: c.existe !== false };
             }).filter(function (c) { return c.coluna; }) };
  }
  /* ---- 27/11/2026 (Juliana): "quando o corretor é de imobiliária, eles gostam que coloquem a imobiliária como corretor,
   * às vezes a imobiliária + o corretor". Só aparece quando a venda tem IMOBILIÁRIA. Grava na hora (escolherCorretorContrato). */
  function intermediadorDoEstado(x) {
    if (!x || typeof x !== "object") return null;
    var io = function (i) { return i && typeof i === "object" && i.id ? { id: String(i.id), nome: String(i.nome || "") } : null; };
    return { modo: ["IMOBILIARIA", "AMBOS"].indexOf(x.modo) >= 0 ? x.modo : "CORRETOR", corretor: String(x.corretor || ""),
             imobiliaria: String(x.imobiliaria || ""), nome: String(x.nome || ""), pessoa: String(x.pessoa || ""),
             mercado: x.mercado === true, imobiliariaId: String(x.imobiliariaId || ""), situacao: String(x.situacao || ""), duplicado: x.duplicado === true,
             imobiliariaAtual: io(x.imobiliariaAtual), sugerida: io(x.sugerida),
             imobiliarias: (Array.isArray(x.imobiliarias) ? x.imobiliarias : []).map(io).filter(Boolean) };
  }
  /* 08/12/2026: o que fazer com a escolha do seletor da imobiliária: ABRIR_NOVA | FECHAR_NOVA (voltou para "— escolha —" com as
     caixas abertas) | NADA | GRAVAR */
  function decisaoImobiliaria(valor, nova, imobNovaAberta) {
    if (nova) return "GRAVAR";
    if (valor === "__NOVA__") return "ABRIR_NOVA";
    if (!valor) return imobNovaAberta ? "FECHAR_NOVA" : "NADA";
    return "GRAVAR";
  }
  /* 08/12/2026 (Gustavo): base de corretores — a imobiliária se escolhe (ou cadastra) aqui; grava na venda e no corretor.
     Mercado = sem imobiliária: no contrato vai só o corretor. */
  function htmlIntermediador(im, u, dis) {
    if (!im || (!im.corretor && !im.imobiliaria)) return "";
    u = u || {};
    var rasc = u.rascunho || {};
    var ocupado = u.ocupadoContrato === "intermediador" || u.ocupadoContrato === "imobiliaria";
    var d = dis || (ocupado ? " disabled" : "");
    /* a opção marcada é a linha a que a IMOBILIÁRIA da venda se resolve no servidor (imobiliariaId), não um palpite pelo começo do título */
    var marcado = im.mercado ? "MERCADO" : (im.imobiliaria ? String(im.imobiliariaId || "") : (im.sugerida ? im.sugerida.id : ""));
    var lista = (im.imobiliarias || []).slice();
    var achadaNaLista = false;
    var ops = lista.map(function (i) {
      var sel = !achadaNaLista && !!marcado && i.id === marcado;
      if (sel) achadaNaLista = true;
      return '<option value="' + esc(i.id) + '"' + (sel ? " selected" : "") + ">" + esc(i.nome) + "</option>";
    });
    var h = '<div class="dz-linha"><label class="dz-rot" for="dz-imob">Imobiliária</label><select id="dz-imob" data-imob style="font-size:16px;min-height:44px"' + d + ">";
    if (im.imobiliaria && !im.mercado && !achadaNaLista) h += '<option value="" selected>' + esc(im.imobiliaria) + " (como está na venda)</option>";
    else if (!im.imobiliaria && !marcado) h += '<option value="" selected>— escolha —</option>';
    h += ops.join("") + '<option value="MERCADO"' + (marcado === "MERCADO" ? " selected" : "") + ">Mercado (sem imobiliária)</option>" +
      '<option value="__NOVA__"' + (u.imobNova ? " selected" : "") + ">+ Imobiliária nova…</option></select></div>";
    if (im.sugerida && !im.imobiliaria)
      h += '<div class="dz-linha dz-nota">Sugerida pela imobiliária atual do corretor. <button type="button" class="bt bt-mini" data-acao="c-imob-confirmar" style="min-height:44px"' + d + ">Confirmar</button></div>";
    if (u.imobNova) {
      h += [["NOME", "Nome (razão social)"], ["CPF/CNPJ", "CNPJ"], ["CRECI", "CRECI PJ"], ["E-MAIL", "E-mail"]].map(function (c) {
        return '<div class="dz-linha"><label class="dz-rot">' + esc(c[1]) + '</label><input data-campo="imobNova|' + c[0] + '" value="' + esc(rasc["imobNova|" + c[0]] || "") +
          '" style="font-size:16px;min-height:44px;width:100%;box-sizing:border-box"' + d + "></div>";
      }).join("") + '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-imob-nova-salvar" style="min-height:44px"' + d + ">Cadastrar imobiliária</button></div>";
    }
    if (ocupado) h += '<div class="dz-linha"><b>salvando…</b></div>';
    if (im.mercado) return h + '<div class="dz-msg dz-nota">Corretor de Mercado: no contrato vai só o corretor.</div>';
    if (!im.imobiliaria) return h;
    var modos = [["CORRETOR", "Só o corretor" + (im.corretor ? " (" + im.corretor + ")" : "")], ["IMOBILIARIA", "Só a imobiliária (" + im.imobiliaria + ")"], ["AMBOS", "A imobiliária e o corretor"]];
    h += '<div class="dz-linha"><label class="dz-rot" for="dz-interm">Quem vai no contrato</label><select id="dz-interm" data-interm style="font-size:16px;min-height:44px"' + d + ">" +
      modos.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === im.modo ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></div>";
    if (im.modo !== "CORRETOR")
      h += '<div class="dz-msg dz-nota">No contrato: ' + esc(im.nome) + (im.pessoa ? ", representada por seu corretor " + esc(im.pessoa) : "") +
        ". Os dados (CRECI, CNPJ, e-mail) vêm do cadastro de " + esc(im.nome) + " em CORRETORES – CONTRATO.</div>";
    return h;
  }
  /* 27/11/2026: "Subir CRECI do corretor" — a resposta do lerCreciCorretor vira linhas curtas: o que foi preenchido, o que
     diverge (cadastro × documento; nunca é trocado), o que não deu para ler com segurança e o que faltou na base. */
  function resumoCreci(r) {
    if (!r || r.ok !== true) return null;
    var L = [], pre = r.preenchidos || [], dv = r.divergencias || [], ds = r.descartados || [], cf = r.colunasFaltando || [];
    if (pre.length) L.push({ texto: "Preenchido no cadastro do corretor: " + pre.join(", ") + (r.linhaNova ? " (cadastro novo criado)" : "") + "." });
    else if (!dv.length && !ds.length) L.push({ texto: "O cadastro do corretor já está de acordo com o documento — nada a preencher." });
    dv.forEach(function (d) {
      L.push({ aviso: true, texto: "Diverge — " + d.coluna + ": cadastro \"" + d.cadastro + "\", documento \"" + d.lido + "\". Nada foi trocado; se o documento estiver certo, corrija no cadastro." });
    });
    if (ds.length) L.push({ aviso: true, texto: "Não deu para ler com segurança: " + ds.join(", ") + " (não foi gravado; digite à mão se precisar)." });
    if (cf.length) L.push({ aviso: true, texto: "O cadastro de corretores não tem a coluna: " + cf.join(", ") + "." });
    if (r.emailSugerido) L.push({ aviso: true, texto: "Confira o e-mail lido no documento (" + r.emailSugerido + "): é para ele que vai a assinatura. Se não for o do corretor, troque na caixa abaixo." });
    if (r.guardado) L.push({ texto: "Documento guardado no cadastro do corretor." });
    else if (r.aviso === "UPLOAD_FALHOU") L.push({ aviso: true, texto: "O documento não subiu para o cadastro — tente de novo." });
    else if (r.aviso) L.push({ aviso: true, texto: "Documento não guardado: " + r.aviso + " em CORRETORES – CONTRATO." });
    return L;
  }
  function htmlResumoCreci(linhas) {
    return (linhas || []).map(function (l) { return '<div class="' + (l.aviso ? "dz-aviso" : "dz-msg dz-nota") + '" data-creci-msg>' + esc(l.texto) + "</div>"; }).join("");
  }
  /* 03/12/2026 (Gustavo: "deixa ela digitar e gerar o pré-contrato"): CRECI, CPF/CNPJ e e-mail que faltam no cadastro já
     aparecem abertos no bloco do corretor. O Gerar pré-contrato grava o que estiver digitado; em branco não segura. */
  var ROT_CORRETOR = { "CRECI": "CRECI", "CPF/CNPJ": "CPF ou CNPJ", "E-MAIL": "E-mail (recebe a assinatura)" };
  /* 08/12/2026 (Gustavo): "SEMPRE que selecionar o corretor ou imobiliária ou corretor/imobiliária, traz os campos de dados
     que irão para contrato (cpf e/ou cnpj; email) para ela confirmar e/ou preencher". As três caixas aparecem sempre, já
     com o que está no cadastro de quem vai no contrato; o rótulo diz CNPJ quando é a imobiliária. Só o que ela mudar é
     gravado (data-orig) — o Gerar pré-contrato não regrava o que já estava lá. */
  function rotulosCorretor(modo) {
    return { "CRECI": modo === "CORRETOR" ? "CRECI do corretor" : "CRECI da imobiliária",
             "CPF/CNPJ": modo === "CORRETOR" ? "CPF do corretor (ou CNPJ, se for empresa)" : "CNPJ da imobiliária",
             "E-MAIL": modo === "CORRETOR" ? "E-mail do corretor (recebe a assinatura)" : "E-mail da imobiliária (recebe a assinatura)" };
  }
  function htmlPessoaAmbos(p, u, dis) {
    if (!p || !p.nome) return "";
    var h = '<div class="dz-linha dz-grupo" data-pessoa-ambos><b>Corretor que vai junto e assina pela imobiliária — ' + esc(p.nome) + "</b></div>";
    if (p.duplicado) return h + '<div class="dz-aviso">' + esc(p.nome) + " tem cadastro duplicado em CORRETORES – CONTRATO — deixe uma linha só.</div>";
    /* 08/12/2026 (Gustavo: "tem que abrir os dados do corretor tb"): CRECI e CPF dele abertos para conferir/completar;
       gravam na linha DELE (grupo corretorPessoa; sem cadastro, a linha é criada com o nome da venda) */
    var rasc = (u && u.rascunho) || {};
    [["CRECI", "CRECI do corretor", p.creci], ["CPF/CNPJ", "CPF do corretor", p.cpfCnpj]].forEach(function (x) {
      var k = "corretorPessoa|" + x[0], orig = x[2] || "", v = k in rasc ? rasc[k] : orig;
      h += '<div class="dz-linha"><label class="dz-rot">' + esc(x[1]) + (orig ? "" : ' <span class="dz-falta">(falta)</span>') +
        '</label><input type="text" maxlength="300" data-campo="' + esc(k) + '" data-orig="' + esc(orig) + '"' + (dis || "") + ' value="' + esc(v) + '"></div>';
    });
    if (!p.temCadastro) h += '<div class="dz-msg dz-nota">' + esc(p.nome) + " ainda não tem cadastro em CORRETORES – CONTRATO — o que for digitado cria o cadastro dele.</div>";
    return h;
  }
  function htmlDadosCorretor(cc, u, dis) {
    var rasc = (u && u.rascunho) || {}, f = cc.faltaDados || [];
    if (cc.dados) {
      var rot = rotulosCorretor(cc.modo);
      /* 08/12/2026 (Gustavo): "corrigir o nome da imobiliária" — o nome que o contrato imprime também abre para corrigir */
      var kN = "corretor|NOME", origN = cc.corretor || "", vN = kN in rasc ? rasc[kN] : origN;
      return '<div class="dz-linha dz-grupo"><b>Dados que vão no contrato</b></div>' +
        '<div class="dz-linha"><label class="dz-rot">' + (cc.modo === "CORRETOR" ? "Nome do corretor" : "Nome (razão social) da imobiliária") +
        '</label><input type="text" maxlength="300" data-campo="' + kN + '" data-orig="' + esc(origN) + '"' + dis + ' value="' + esc(vN) + '"></div>' +
        ["CRECI", "CPF/CNPJ", "E-MAIL"].map(function (c) {
          var k = "corretor|" + c, orig = cc.dados[c] || "", v = k in rasc ? rasc[k] : orig;
          return '<div class="dz-linha"><label class="dz-rot">' + esc(rot[c]) + (f.indexOf(c) >= 0 ? ' <span class="dz-falta">(falta)</span>' : "") +
            '</label><input type="' + (c === "E-MAIL" ? "email" : "text") + '" maxlength="300" data-campo="' + esc(k) + '" data-orig="' + esc(orig) + '"' + dis +
            ' value="' + esc(v) + '"></div>';
        }).join("") + (cc.modo === "AMBOS" ? htmlPessoaAmbos(cc.pessoa, u, dis) : "") +
        '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-corretor-salvar" style="min-height:44px"' + dis +
        '>Salvar dados do corretor</button></div>' + (u && u.ocupadoContrato === "corretorDados" ? '<div class="dz-linha"><b>salvando…</b></div>' : "") +
        (u && u.msgCorretor ? '<div class="dz-msg dz-nota" data-msg-corretor>' + esc(u.msgCorretor) + "</div>" : "") +
        '<div class="dz-msg dz-nota">Confira. O que mudar ou completar fica salvo no cadastro de ' + esc(cc.corretor || "quem vai no contrato") +
        " e já vem preenchido nos próximos contratos (o \"Gerar pré-contrato\" também salva). O que ficar em branco só é exigido no contrato final.</div>";
    }
    if (!f.length) return "";
    return f.map(function (c) {
      var k = "corretor|" + c;
      return '<div class="dz-linha"><label class="dz-rot">' + esc(ROT_CORRETOR[c] || c) + '</label><input type="' + (c === "E-MAIL" ? "email" : "text") +
        '" maxlength="300" data-campo="' + esc(k) + '"' + dis + ' value="' + esc(rasc[k] || "") + '"></div>';
    }).join("") + '<div class="dz-msg dz-nota">Digite o que tiver e clique em "Gerar pré-contrato": ele salva sozinho. O que ficar em branco só é exigido no contrato final.</div>';
  }
  /* o grupo do corretor sai do "Faltam dados" quando as caixas dele já estão no bloco do corretor (não repete) */
  function camposSemCorretor(campos, cc) {
    if (!campos || !cc || cc.duplicado || (!cc.dados && !(cc.faltaDados || []).length)) return campos;   /* 08/12: com dados, sempre no bloco */
    return Object.assign({}, campos, { grupos: (campos.grupos || []).filter(function (g) { return g.grupo !== "corretor"; }) });
  }
  function htmlComissaoCorretor(cc, u, dis) {
    if (!cc) return "";
    u = u || {};
    var rasc = u.rascunho || {}, nome = cc.corretor;
    var disRua = dis || (u.ocupadoContrato === "comissaoRua" ? " disabled" : "");
    var pagaPor = "pagaPor" in rasc ? rasc.pagaPor : cc.pagaPor;
    var h = '<div class="dz-linha dz-grupo"><b>Corretor' + (nome ? " — " + esc(nome) : "") + "</b></div>";
    h += '<div class="dz-linha"><label class="dz-rot">Comissão paga por</label><select data-com-pagapor' + disRua + ">" +
      ["COMPRADOR", "VENDEDOR"].map(function (o) { return '<option value="' + o + '"' + (o === pagaPor ? " selected" : "") + ">" + o + "</option>"; }).join("") +
      "</select></div>";
    if (u.ocupadoContrato === "comissaoRua") h += '<div class="dz-linha"><b>salvando…</b></div>';
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-com-rua-salvar"' + disRua + ">Salvar</button></div>";
    if (!nome) return h + '<div class="dz-msg dz-nota">A venda não tem corretor — preencha o CORRETOR na venda para cadastrar a conta e o e-mail dele.</div>';
    if (cc.duplicado) return h + '<div class="dz-aviso">O corretor tem cadastro duplicado em CORRETORES – CONTRATO — deixe uma linha só.</div>';
    /* 27/11/2026: documento do CRECI — a IA lê e preenche CRECI e CPF/CNPJ vazios do cadastro (nunca troca o que já está) */
    var disCr = dis || (u.ocupadoContrato === "creci" ? " disabled" : "");
    /* 08/12/2026 (Gustavo: "anexar e ler o creci pj e creci pf"): um botão para cada — PJ grava na linha da imobiliária,
       PF na do corretor (com "a imobiliária e o corretor", a do corretor que vai junto) */
    var botoesCr = cc.modo === "CORRETOR" ? [["PARTE", "Subir CRECI do corretor (PF)"]]
      : cc.modo === "AMBOS" ? [["PARTE", "Subir CRECI da imobiliária (PJ)"], ["PESSOA", "Subir CRECI do corretor (PF)"]]
      : [["PARTE", "Subir CRECI da imobiliária (PJ)"]];
    if (!cc.dados) botoesCr = [["", "Subir documento do corretor"]];   /* servidor anterior */
    h += '<div class="dz-linha">' + botoesCr.map(function (b) {
      return '<button type="button" class="bt bt-mini" data-acao="c-creci-subir" data-creci-alvo="' + b[0] + '" style="min-height:44px"' + disCr + ">" + b[1] + "</button>";
    }).join(" ") + ' <span class="dz-nota">CRECI, cartão CNPJ, contrato social ou CNH/RG (foto ou PDF): a IA lê, preenche o que estiver vazio e guarda o arquivo no cadastro</span></div>';
    if (u.ocupadoContrato === "creci") h += '<div class="dz-linha"><b>lendo o documento…</b></div>';
    else if (u.creci) h += htmlResumoCreci(u.creci);
    h += htmlDadosCorretor(cc, u, dis);
    /* 23/11/2026 (dono): "deixa esses campos sempre recolhidos e se quem tiver preenchendo quiser preencher, preencha" —
       os dados de pagamento do corretor são opcionais (o contrato da casa de rua sempre imprime "PIX ou depósito bancário",
       19/11) e o aviso laranja de coluna faltando fez a equipe achar que o envio estava travado. O bloco abre sozinho só
       quando a pessoa já abriu ou digitou algo nele (o redesenho não fecha na cara dela). */
    var disB = dis || (u.ocupadoContrato === "comissao" ? " disabled" : "");
    var mexeu = cc.campos.some(function (c) { var k = "com|" + c.coluna; return k in rasc && String(rasc[k]) !== String(c.valor || ""); });
    var aberto = !!u.comissaoAberta || u.ocupadoContrato === "comissao" || mexeu;
    h += '<details class="dz-linha dz-com-dados" data-com-dobra' + (aberto ? " open" : "") + '><summary class="dz-rot" style="cursor:pointer;padding:12px 0;min-height:44px;box-sizing:border-box">Dados de pagamento do corretor ' +
      '<span class="dz-nota">(opcional — ' + (cc.forma ? "cadastrado" : "em branco") + "; não vai no contrato)</span></summary>";
    h += '<div class="dz-msg dz-nota">O contrato sempre diz "PIX ou depósito bancário". Preencha só se quiser guardar a conta do corretor para o pagamento.</div>';
    if (cc.forma) h += '<div class="dz-linha"><span class="dz-rot">Dados cadastrados: ' + esc(cc.forma) +
      (cc.formaLegada ? " <small>(da coluna antiga CONTRATO - COMISSÃO FORMA)</small>" : "") + "</span></div>";
    if (cc.colunasFaltando.length)
      h += '<div class="dz-msg dz-nota">Ainda não dá para guardar ' + esc(cc.colunasFaltando.join(", ")) +
        " (o cadastro de corretores não tem esse campo). Isso não impede gerar nem enviar o contrato.</div>";
    cc.campos.forEach(function (c) {
      var k = "com|" + c.coluna, v = k in rasc ? rasc[k] : c.valor;
      h += '<div class="dz-linha"><label class="dz-rot">' + esc(c.rotulo) + '</label><input type="text" maxlength="300" data-com-campo="' +
        esc(c.coluna) + '" data-com-orig="' + esc(c.valor) + '" value="' + esc(v) + '"' + (c.existe ? disB : " disabled") + "></div>";
    });
    if (!cc.temCadastro) h += '<div class="dz-msg dz-nota">' + esc(nome) + " ainda não tem cadastro: o salvar cria a linha em CORRETORES – CONTRATO.</div>";
    if (u.ocupadoContrato === "comissao") h += '<div class="dz-linha"><b>salvando no cadastro do corretor…</b></div>';
    if (cc.campos.some(function (c) { return c.existe; }))
      h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-com-salvar"' + disB + ">Salvar no cadastro do corretor</button></div>" +
        '<div class="dz-msg dz-nota">Vale para todas as vendas deste corretor.</div>';
    h += "</details>";
    return h;
  }
  /* caixas [{coluna, orig, valor}] -> { corretor: {COLUNA: valor} } só com o que mudou e não está vazio; null = nada mudou */
  function pedidoComissao(caixas) {
    var o = {}, n = 0;
    (caixas || []).forEach(function (x) {
      var v = String(x.valor === null || x.valor === undefined ? "" : x.valor).trim();
      if (!x.coluna || !v || v === String(x.orig || "").trim()) return;
      o[x.coluna] = v; n++;
    });
    return n ? { corretor: o } : null;
  }
  /* 19/11/2026: seletor "Comissão paga por" -> pedido do salvarComissaoRua (só quando mudou) */
  function pedidoComissaoRua(pagaPor, cc) {
    if (!pagaPor || pagaPor === (cc && cc.pagaPor)) return null;
    return { pagaPor: pagaPor };
  }
  /* resposta FALTAM_DADOS -> { faltas (as que o formulário não cobre), campos (ou null: servidor antigo) } */
  function faltasDaResposta(r) {
    var c = r && r.campos;
    if (c && Array.isArray(c.grupos)) return { faltas: Array.isArray(c.outras) ? c.outras : [], campos: c };
    return { faltas: (r && r.faltas) || [], campos: null };
  }
  /* conta digitada nas caixas: null se as três obrigatórias estão vazias */
  function contaDasEntradas(v) {
    v = v || {};
    var c = { banco: String(v.banco || "").trim(), agencia: String(v.agencia || "").trim(), conta: String(v.conta || "").trim(), pix: String(v.pix || "").trim() };
    var op = String(v.operacao || "").trim();
    if (op) c.operacao = op;   // entrega 14: só vai quando foi digitada
    return c.banco || c.agencia || c.conta || c.pix ? c : null;
  }
  function testemunhasDoEstado(t) {
    if (!t || !Array.isArray(t.opcoes)) return null;
    return { opcoes: t.opcoes.map(function (o) { return { id: String(o.id || ""), nome: String(o.nome || "") }; }),
             escolhidas: Array.isArray(t.escolhidas) ? t.escolhidas.map(String) : [],
             padrao: Array.isArray(t.padrao) ? t.padrao.map(String) : [] };
  }
  /* entrega 10: duas listas "Testemunha 1/2"; vazio = o par padrão das Propriedades (SPE ou PF) */
  function htmlTestemunhas(t, dis) {
    if (!t || t.opcoes.length < 2) return "";
    function sel(n) {
      var atual = t.escolhidas[n] || "";
      return '<select data-testemunha="' + n + '"' + dis + '><option value="">— padrão —</option>' +
        t.opcoes.map(function (o) {
          return '<option value="' + esc(o.id) + '"' + (o.id === atual ? " selected" : "") + ">" + esc(o.nome) + "</option>";
        }).join("") + "</select>";
    }
    /* 01/11/2026 (H5): sem escolha vale o par padrão — a tela diz quem é */
    var nomesPadrao = (t.padrao || []).map(function (id) {
      var o = t.opcoes.filter(function (x) { return x.id === id; })[0];
      return o ? o.nome : "";
    });
    var semEscolha = !t.escolhidas[0] && !t.escolhidas[1];
    /* par desconhecido (tipo do vendedor não lido): não chuta nomes — o envio define */
    var notaPadrao = !semEscolha ? "" : nomesPadrao.length === 2 && nomesPadrao[0] && nomesPadrao[1]
      ? ' <span class="dz-nota">padrão: ' + esc(nomesPadrao[0]) + " e " + esc(nomesPadrao[1]) + "</span>"
      : ' <span class="dz-nota">padrão: definido no envio</span>';
    return '<div class="dz-linha"><span class="dz-rot">Testemunhas da assinatura:</span>' + sel(0) + " " + sel(1) + notaPadrao + "</div>";
  }
  /* 01/11/2026 (teste e2e): bloco "Fiadores" (e cônjuge do comprador) na aba Contrato do condomínio — o servidor
     (contratoEstado → fiadores, FiadoresVenda.camposFiadores) diz os campos; aqui só desenha e junta o que mudou. */
  var RE_FALTA_FIA = /^(Fiador [12]\b|C[ôo]njuge do comprador|C[ôo]njuge do fiador [12])/i;
  function fiadoresDoEstado(b) {
    if (!b || typeof b !== "object" || !b.mostrar) return null;
    function campos(l) {
      return (Array.isArray(l) ? l : []).map(function (c) {
        c = c || {};
        return { coluna: String(c.coluna || ""), rotulo: String(c.rotulo || c.coluna || ""),
                 valor: c.valor === null || c.valor === undefined ? "" : String(c.valor), tipo: String(c.tipo || "texto"),
                 opcoes: Array.isArray(c.opcoes) ? c.opcoes.map(String) : null };
      }).filter(function (c) { return c.coluna; });
    }
    return { titulo: String(b.titulo || "Fiadores"), precisa: !!b.precisa,
             fiadores: (Array.isArray(b.fiadores) ? b.fiadores : []).map(function (f) { return { n: Number(f && f.n) || 0, campos: campos(f && f.campos) }; }),
             conjuge: b.conjuge && typeof b.conjuge === "object" ? { campos: campos(b.conjuge.campos) } : null,
             faltas: Array.isArray(b.faltas) ? b.faltas.map(String) : [], aviso: String(b.aviso || ""), botaoConjuge: !!b.botaoConjuge,
             semColuna: Array.isArray(b.semColuna) ? b.semColuna.map(String) : [] };
  }
  /* cada campo é um rótulo em cima da caixa (data-rot); no celular, um por linha na largura toda (CSS .dz-fia) */
  function htmlFiadores(b, u, dis) {
    if (!b) return "";
    var rasc = (u && u.rascunho) || {};
    function campo(c) {
      /* data-fia-orig: o valor do servidor quando a tela foi desenhada — só o que difere dele foi mexido (conserto 1) */
      var k = "fia|" + c.coluna, v = k in rasc ? String(rasc[k]) : c.valor, inp,
          attr = ' data-fia-col="' + esc(c.coluna) + '" data-fia-orig="' + esc(c.valor) + '"';
      if (c.opcoes && c.opcoes.length) {
        /* o valor de hoje fica na lista mesmo fora das opções (não some ao abrir) */
        var ops = v && c.opcoes.indexOf(v) < 0 ? [v].concat(c.opcoes) : c.opcoes;
        inp = "<select" + attr + dis + '><option value="">—</option>' + ops.map(function (o) {
          return '<option value="' + esc(o) + '"' + (o === v ? " selected" : "") + ">" + esc(o) + "</option>";
        }).join("") + "</select>";
      } else {
        inp = '<input type="' + (c.tipo === "email" ? "email" : "text") + '" maxlength="300"' + (c.tipo === "cpf" ? ' inputmode="numeric"' : "") +
          attr + ' value="' + esc(v) + '"' + dis + ">";
      }
      return '<label data-rot="' + esc(c.rotulo) + '"><span>' + esc(c.rotulo) + "</span>" + inp + "</label>";
    }
    var h = '<div class="dz-fia-bloco"><div class="dz-linha dz-grupo"><b>' + esc(b.titulo) + "</b></div>";
    if (b.faltas.length) h += '<div class="dz-aviso">Falta:</div><ul>' + b.faltas.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>";
    if (b.aviso) h += '<div class="dz-aviso">' + esc(b.aviso) + "</div>";
    b.fiadores.forEach(function (f) {
      h += '<div class="dz-linha"><b>Fiador ' + f.n + '</b></div><div class="dz-linha dz-fia">' + f.campos.map(campo).join("") + "</div>";
    });
    if (b.conjuge) h += '<div class="dz-linha"><b>Cônjuge do comprador 1</b></div><div class="dz-linha dz-fia">' + b.conjuge.campos.map(campo).join("") + "</div>";
    if (b.semColuna.length) h += '<div class="dz-aviso">A base não tem a coluna ' + esc(b.semColuna.join(", ")) + " — avise o desenvolvedor.</div>";
    var rot = b.precisa && b.conjuge ? "Salvar fiadores e cônjuge" : b.precisa ? "Salvar fiadores" : "Salvar cônjuge";
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-fia-salvar"' + dis + ">" + rot + "</button>" +
      (b.botaoConjuge ? ' <button type="button" class="bt ghost bt-mini" data-acao="c-fia-conjuge"' + dis + ">O cônjuge do Fiador 1 é o Fiador 2</button>" : "") + "</div>";
    h += '<div class="dz-msg dz-nota">Grava na linha desta venda. Depois, gere o pré-contrato de novo.</div></div>';
    return h;
  }
  /* rodada de conserto 1 (revisão 01/11): o rascunho do bloco guarda SÓ o que a pessoa mexeu (valor ≠ data-fia-orig).
     Caixa intocada da tela velha não volta por cima do que o servidor acabou de gravar. */
  function mexido(x) {
    var v = String(x.valor === null || x.valor === undefined ? "" : x.valor).trim();
    return x.orig === undefined || x.orig === null ? true : v !== String(x.orig).trim();
  }
  function rascunhoFia(rasc, entradas) {
    Object.keys(rasc).forEach(function (k) { if (/^fia\|/.test(k)) delete rasc[k]; });
    (entradas || []).forEach(function (x) { if (x && x.coluna && mexido(x)) rasc["fia|" + x.coluna] = x.valor; });
    return rasc;
  }
  /* a pergunta do botão "O cônjuge do Fiador 1 é o Fiador 2": diz quem sai, quando já há um Fiador 2 */
  function perguntaConjugeFiador2(b) {
    var f2 = (b && b.fiadores && b.fiadores[1]) || { campos: [] }, nome = "";
    f2.campos.forEach(function (c) { if (c.coluna === "FIADOR 2") nome = String(c.valor || "").trim(); });
    return nome ? "O Fiador 2 hoje é " + nome + ". Trocar pelo cônjuge do Fiador 1? O Fiador 1 vira o cônjuge dele."
                : "Copiar o cônjuge do Fiador 1 para o Fiador 2? O Fiador 1 vira o cônjuge dele.";
  }
  /* entradas da tela [{coluna, valor, orig}] → {coluna: valor} só do que a pessoa mexeu e difere da base (apagar
     também conta); nada mudou = null. Sem orig (chamada antiga), compara só com a base. */
  function valoresFiadores(entradas, b) {
    var atual = {}, out = {}, n = 0;
    if (b) {
      b.fiadores.forEach(function (f) { f.campos.forEach(function (c) { atual[c.coluna] = c.valor; }); });
      if (b.conjuge) b.conjuge.campos.forEach(function (c) { atual[c.coluna] = c.valor; });
    }
    (entradas || []).forEach(function (x) {
      var col = String((x && x.coluna) || "");
      if (!Object.prototype.hasOwnProperty.call(atual, col) || !mexido(x)) return;
      var v = String(x.valor === null || x.valor === undefined ? "" : x.valor).trim();
      if (v === atual[col]) return;
      out[col] = v; n++;
    });
    return n ? out : null;
  }
  /* a Assinatura só vale para o contrato FINAL (não para o que está sendo conferido) */
  function contratoFinal(e) { return !!(e && e.gerado && etapaContrato(e) === "FINAL"); }
  /* 05/11/2026 (dono): casa de rua — depois de gerado, a casa fica reservada 48 h para todos assinarem; vencido o prazo
     sem todas as assinaturas, ela volta a disponível no mapa (o envelope continua aberto na Clicksign: cancelar é no
     bloco Assinatura). O vencimento é refeito aqui pela hora do navegador (a tela pode ficar aberta). */
  var MSG_RESERVA_VENCIDA = "Prazo de 48 h para assinar venceu — casa liberada no mapa";
  function htmlReservaContrato(rs, agoraMs) {
    if (!rs || !rs.ate) return "";
    if (rs.estado === "VENDIDA") return '<div class="dz-linha dz-reserva"><span class="dz-rot">Assinado por todos — casa vendida.</span></div>';
    var ate = Date.parse(rs.ate), agora = typeof agoraMs === "number" ? agoraMs : Date.now();
    if (isNaN(ate)) return "";
    if (rs.estado === "LIBERADA" || agora >= ate)
      return '<div class="dz-aviso dz-reserva" role="status"><b>' + esc(MSG_RESERVA_VENCIDA) + "</b>. O envelope continua aberto na Clicksign — " +
        "se a venda não vai seguir, use <b>Cancelar envelope</b> no bloco Assinatura.</div>";
    return '<div class="dz-linha dz-reserva"><span class="dz-rot">Reservada até ' + esc(dataHoraBR(rs.ate).replace(",", "")) +
      " — 48 h para assinar</span></div>";
  }
  /* 08/11/2026 (dono): com termo de reserva gerado, gerar o contrato pergunta antes se a reserva já foi paga.
     p = { valor, data, registrada } — registrada: valor e data já gravados, só confere (dá para corrigir aqui). */
  function htmlPerguntaReserva(p, dis) {
    return '<div class="grp">Termo de reserva</div>' +
      '<div class="dz-linha"><b>' + (p.registrada ? "A reserva está registrada como paga. Confira o valor e a data." : "A reserva já foi paga?") + "</b></div>" +
      '<div class="dz-linha dz-pr-pag"><label><span>Valor pago (R$)</span>' +
      '<input type="text" data-res="valor" inputmode="decimal" maxlength="15" style="width:130px" placeholder="0,00" value="' + esc(p.valor || "") + '"' + dis + "></label>" +
      '<label><span>Data do pagamento</span><input type="date" data-res="data" value="' + esc(p.data || "") + '"' + dis + "></label></div>" +
      '<div class="dz-msg dz-nota">A reserva faz parte do sinal, e a data dela não trava o contrato. O que ainda vai ser pago segue a data do fluxo, que não pode ser anterior a hoje.</div>' +
      '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-res-sim"' + dis + ">" + (p.registrada ? "Confirmar e gerar" : "Sim, foi paga — gerar") + "</button> " +
      (p.registrada ? "" : '<button type="button" class="bt ghost bt-mini" data-acao="c-res-nao"' + dis + ">Ainda não — gerar</button> ") +
      '<button type="button" class="bt ghost bt-mini" data-acao="c-res-cancelar">Cancelar</button></div>';
  }
  /* 23/11/2026 (Gustavo): casa de rua — gerar o pré-contrato pergunta antes se a casa está pronta ou em construção (o tipo
     escolhe o modelo do contrato). Caso de 23/11: o tipo vinha sozinho do OBRA FINALIZADA? da obra, que estava desatualizado,
     e o contrato saiu de casa em construção numa casa com habite-se. p = { atual } (TIPO DE CASA gravado hoje). */
  function htmlPerguntaTipo(p, dis) {
    var atual = semAcentoTipo(p && p.atual);
    var h = '<div class="grp">Tipo de casa</div>' +
      '<div class="dz-linha"><b>Esta casa está pronta ou em construção?</b></div>' +
      '<div class="dz-msg dz-nota">O contrato sai no modelo escolhido. ' +
      (p && p.atual ? "Hoje a venda está como <b>" + esc(p.atual) + "</b>." : "A venda ainda não tem tipo de casa.") + "</div>" +
      '<div class="dz-linha dz-tipo-pre">';
    TIPOS_CASA.forEach(function (t) {
      h += '<button type="button" class="bt bt-mini' + (semAcentoTipo(t) === atual ? "" : " ghost") + '" data-acao="c-tipo-escolher" data-valor="' + esc(t) + '"' + dis +
        ">" + (t === "CASA PRONTA" ? "Casa pronta" : "Casa em construção") + " — gerar</button> ";
    });
    return h + '<button type="button" class="bt ghost bt-mini" data-acao="c-tipo-cancelar">Cancelar</button></div>';
  }
  function semAcentoTipo(v) { return String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase().trim(); }
  function htmlContrato(e, u) {
    var ocupado = !!u.ocupadoContrato, testes = !!u.testes;
    var dis = (ocupado || testes) ? " disabled" : "";
    var h = '<div class="grp">Contrato</div>';
    if (testes) h += '<div class="dz-aviso">Perfil TESTES só consulta.</div>';
    if (!e) return h + '<div class="vazio">' + esc(u.msg || "carregando…") + "</div>";
    if (u.ocupadoContrato === "pre") h += '<div class="dz-linha"><b>gerando o pré-contrato… (até 1 minuto)</b></div>';
    if (u.ocupadoContrato === "aprovar") h += '<div class="dz-linha"><b>gerando o contrato… (até 1 minuto)</b></div>';
    if (u.ocupadoContrato === "salvar") h += '<div class="dz-linha"><b>salvando os dados e gerando o pré-contrato… (até 1 minuto)</b></div>';
    if (u.ocupadoContrato === "fia") h += '<div class="dz-linha"><b>salvando na venda…</b></div>';
    /* entrega 12: o que o formulário cobre sai da lista (u.faltas = só as outras); 01/11: e o que o bloco Fiadores cobre */
    var faltasLista = u.faltas;
    if (e.fiadores && faltasLista) faltasLista = faltasLista.filter(function (f) { return !RE_FALTA_FIA.test(String(f)); });
    /* 04/11/2026 (dono): na casa de rua o que falta e é coluna da PRÓPRIA venda (comprador, imóvel, negociação) vira a
       caixa do campo ali mesmo — mesma caixa e mesmo salvar das abas Compradores/Contrato (vendas.html, u.campoVenda);
       grava na coluna certa do Notion. O resto continua em lista. */
    if (faltasLista && faltasLista.length && typeof u.campoVenda === "function") {
      var caixas = "", resto = [];
      faltasLista.forEach(function (f) { var c = ""; try { c = u.campoVenda(f) || ""; } catch (x) { c = ""; } if (!c) resto.push(f); else if (caixas.indexOf(c) < 0) caixas += c; });
      if (caixas) h += '<div class="dz-faltas-venda"><div class="dz-aviso">Preencha aqui o que falta — cada campo grava sozinho na venda. Depois, gere de novo.</div>' +
        '<div class="pn-grade">' + caixas + "</div></div>";
      faltasLista = resto;
    }
    if (faltasLista && faltasLista.length) {
      h += '<div class="dz-aviso">Para gerar o contrato, falta:</div><ul>' +
        faltasLista.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>";
    }
    h += htmlCampos(camposSemCorretor(u.campos, e.comissaoCorretor), u, dis);
    h += htmlFiadores(e.fiadores, u, dis);
    /* entrega 9: (a) nada → Gerar pré-contrato; (b) pré-contrato a conferir → Visualizar pré-contrato,
       "Conferi…" e Gerar pré-contrato de novo; (c) contrato final → Visualizar / Gerar de novo (volta ao pré-contrato) */
    var etapa = etapaContrato(e);
    if (etapa === "PRE") {
      var pre = e.pre || {}, velho = !!pre.desatualizado;
      h += '<div class="dz-linha"><span class="dz-rot">Pré-contrato: ' + esc(pre.nome || "") + "</span>" +
        '<button type="button" class="bt bt-mini" data-acao="c-ver-pre"' + (ocupado ? " disabled" : "") + ">Visualizar pré-contrato</button></div>";
      h += '<div class="dz-msg">Confira no pré-contrato o que está grifado: amarelo = preenchido pelo app; vermelho = ficou em branco.</div>';
      /* 27/11/2026 (Juliana): depois de trocar a conta (ou outro dado) o pré-contrato fica velho — o aviso era discreto e o
         botão certo ficava apagado ao lado; ela trocava a conta de novo achando que não tinha salvo. Agora o aviso é o
         bloco principal, com o botão de gerar de novo dentro dele, e o "Conferi" some enquanto o pré-contrato está velho. */
      if (velho) {
        h += '<div class="dz-aviso dz-velho" role="alert" style="border-width:2px;padding:12px 14px;font-size:14px">' +
          "<b>Este pré-contrato ficou velho:</b> você mudou dados depois de gerá-lo (conta, corretor ou outro campo). " +
          "Os dados novos já estão salvos — falta só gerar o pré-contrato de novo." +
          '<div class="dz-linha" style="margin-top:8px"><button type="button" class="bt" style="min-height:44px" data-acao="c-pre"' + dis +
          ">Gerar o pré-contrato de novo agora</button></div></div>";
      } else if (pre.pendentes && pre.pendentes.length) {
        /* 03/12/2026: o pré-contrato saiu com "____" — o final só depois de preencher */
        h += '<div class="dz-aviso">Pré-contrato pronto. Para o contrato <b>final</b> ainda falta:</div><ul>' +
          pre.pendentes.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>" +
          '<div class="dz-msg">Preencha abaixo (corretor ou conta de recebimento) e gere o pré-contrato de novo.</div>' +
          '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-pre"' + dis + ">Gerar pré-contrato de novo</button></div>";
      } else {
        h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-aprovar"' + ((ocupado || testes) ? " disabled" : "") +
          ">Conferi, está tudo certo — gerar contrato</button> " +
          '<button type="button" class="bt ghost bt-mini" data-acao="c-pre"' + dis + ">Gerar pré-contrato de novo</button></div>";
      }
      if (e.gerado) h += '<div class="dz-msg">Contrato anterior: ' + esc(e.nome) + " (será substituído ao conferir).</div>";
    } else if (etapa === "FINAL") {
      h += '<div class="dz-linha"><span class="dz-rot">Contrato gerado<span class="dz-arq-nome">: ' + esc(e.nome) + "</span></span>" +
        '<button type="button" class="bt bt-mini" data-acao="c-ver"' + dis + ">Visualizar</button> " +
        '<button type="button" class="bt ghost bt-mini" data-acao="c-pre"' + dis + ">Gerar de novo</button></div>";
      h += htmlReservaContrato(e.reserva);
      if (e.envioDesatualizado) h += '<div class="dz-aviso">' + esc(MSG_CONTRATO.CONTRATO_DESATUALIZADO) + "</div>";
      (e.confissao || []).forEach(function (x) {
        h += '<div class="dz-linha"><span class="dz-rot">Termo de confissão ' + (x.tipo === "POS" ? "pós-chaves" : "pré-chaves") + ": " + esc(x.nome) + "</span>" +
          '<button type="button" class="bt ghost bt-mini" data-acao="c-ver-cfd-' + (x.tipo === "POS" ? "pos" : "pre") + '"' + dis + ">Visualizar</button></div>";
      });
    } else {
      h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-pre"' + dis + ">Gerar pré-contrato</button></div>";
    }
    if (u.perguntaTipo) h += htmlPerguntaTipo(u.perguntaTipo, dis);   /* 23/11 */
    if (u.perguntaReserva) h += htmlPerguntaReserva(u.perguntaReserva, dis);   /* 08/11 */
    if (u.avisoReserva) h += '<div class="dz-aviso">' + esc(u.avisoReserva) + "</div>";
    var msgs = "";
    if (u.msg) msgs += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    if (u.link && /^https:\/\//.test(u.link)) {
      msgs += '<div class="dz-msg">O navegador bloqueou a janela — clique em Abrir contrato. ' +
        '<a href="' + esc(u.link) + '" target="_blank" rel="noopener">Abrir contrato</a></div>';
    }
    var conta = htmlConta(e.conta, u, dis), com = htmlIntermediador(e.intermediador, u, dis) + htmlComissaoCorretor(e.comissaoCorretor, u, dis),   /* 05/11/2026: casa de rua; 27/11: + intermediador */
        test = htmlTestemunhas(e.testemunhas, dis), fluxo = htmlFluxo(e.fluxo, u, dis, e), cond = htmlCondicoes(e.condicoes, u, dis),
        hist = htmlHistorico(e.historico);
    /* 26/11/2026 (dono): "a formatação está muito ruim e quem não sabe o que é fica em dúvida — separar a parte de conta,
     * comissão…". Casa de rua (u.cartoes): cada assunto num cartão com título (gerar · conta · comissão · testemunhas ·
     * fluxo · condições · histórico). Mesmos campos e botões; o condomínio continua como era. */
    if (u.cartoes) {
      var cg = h.slice(h.indexOf("</div>") + 6);   // tudo depois do título "Contrato"
      h = h.slice(0, h.indexOf("</div>") + 6) +
        cartao("Gerar o contrato", cg + msgs, "dz-card-gerar") +
        (conta ? cartao("Conta de recebimento", '<div class="dz-msg dz-nota">Conta em que o comprador paga — vai escrita no contrato.</div>' + conta, "dz-card-conta") : "") +
        (com ? cartao("Comissão do corretor", com, "dz-card-com") : "") +
        (test ? cartao("Testemunhas da assinatura", test, "dz-card-test") : "") +
        (fluxo ? cartao("Fluxo de pagamento", fluxo) : "") + (cond ? cartao("Condições especiais", cond) : "") +
        (hist ? '<div class="dz-card dz-card-hist">' + hist + "</div>" : "");
      return h;
    }
    return h + conta + com + test + fluxo + cond + hist + msgs;
  }

  /* ---- 03/11/2026 (dono): "depois de enviado, trava toda essa parte de contrato igual quando assinado, deixando mexer só
     se cancelar o envelope". Com o envelope do contrato aberto (RASCUNHO, ENVIADO, aguardando) a aba Contrato fica só
     leitura: Visualizar (contrato e termos), Ver fluxo e o que vai no contrato como texto; sem Gerar de novo, Alterar
     fluxo, Redigir com IA, Salvar… nem listas. O bloco da Clicksign (assinatura-ui) segue com Atualizar/Reenviar/Cancelar. */
  var MSG_SO_LEITURA = "Contrato enviado para assinatura — só leitura. Para mudar algo, cancele o envelope.";
  function nomesTestemunhas(t) {
    if (!t || !t.opcoes || t.opcoes.length < 2) return "";
    function nome(id) { var o = t.opcoes.filter(function (x) { return x.id === id; })[0]; return o ? o.nome : ""; }
    var escolheu = !!(t.escolhidas[0] || t.escolhidas[1]), ids = escolheu ? t.escolhidas : (t.padrao || []);
    var n = [nome(ids[0] || ""), nome(ids[1] || "")].filter(function (x) { return x; });
    return n.length ? n.join(" e ") + (escolheu ? "" : " (padrão)") : "padrão (definidas no envio)";
  }
  function textoConta(conta) {
    if (!conta || conta.fixa || !Array.isArray(conta.opcoes)) return "";
    var e = conta.escolhida;
    if (e && e.id) { var o = conta.opcoes.filter(function (x) { return x.id === e.id; })[0]; return o ? o.nome : "conta escolhida"; }
    if (e && (e.banco || e.conta || e.pix)) return [e.banco, e.agencia ? "ag. " + e.agencia : "", e.conta ? "conta " + e.conta : "", e.pix ? "PIX " + e.pix : ""]
      .filter(function (x) { return x; }).join(" · ");
    var pd = conta.opcoes.filter(function (x) { return x.id === conta.padrao; })[0];
    return pd ? pd.nome + " (conta da obra)" : "";
  }
  function htmlContratoLeitura(e, u) {
    u = u || {};
    var dis = (u.ocupadoContrato || u.testes) ? " disabled" : "";
    var h = '<div class="grp">Contrato</div><div class="dz-aviso dz-so-leitura" role="status"><b>' + esc(MSG_SO_LEITURA) + "</b></div>";
    if (!e) return h + '<div class="vazio">' + esc(u.msg || "carregando…") + "</div>";
    if (e.gerado) {
      h += '<div class="dz-linha"><span class="dz-rot">Contrato enviado<span class="dz-arq-nome">: ' + esc(e.nome) + "</span></span>" +
        '<button type="button" class="bt bt-mini" data-acao="c-ver"' + dis + ">Visualizar</button></div>";
      h += htmlReservaContrato(e.reserva);
      (e.confissao || []).forEach(function (x) {
        h += '<div class="dz-linha"><span class="dz-rot">Termo de confissão ' + (x.tipo === "POS" ? "pós-chaves" : "pré-chaves") + ": " + esc(x.nome) + "</span>" +
          '<button type="button" class="bt ghost bt-mini" data-acao="c-ver-cfd-' + (x.tipo === "POS" ? "pos" : "pre") + '"' + dis + ">Visualizar</button></div>";
      });
    }
    var conta = textoConta(e.conta);
    if (conta) h += '<div class="dz-linha"><span class="dz-rot">Conta de recebimento: ' + esc(conta) + "</span></div>";
    /* 05/11/2026: casa de rua — comissão paga pelo comprador e a forma que foi para o contrato (só texto) */
    if (e.comissaoCorretor) h += '<div class="dz-linha"><span class="dz-rot">Comissão paga por: COMPRADOR' +
      (e.comissaoCorretor.forma ? " · " + esc(e.comissaoCorretor.forma) : "") + "</span></div>";
    var test = nomesTestemunhas(e.testemunhas);
    if (test) h += '<div class="dz-linha"><span class="dz-rot">Testemunhas da assinatura: ' + esc(test) + "</span></div>";
    var f = e.fluxo;
    if (f && f.coluna) {
      h += '<div class="dz-grupo"><b>Fluxo de pagamento</b></div><div class="dz-linha"><span class="dz-rot">Fluxo em uso: ' + (f.alterado
        ? "alterado no portal" + (f.por ? " por " + esc(f.por) : "") + (f.em ? " em " + esc(dataHoraBR(f.em)) : "") + "."
        : "o da proposta (simulador).") + "</span>" + '<button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-ver">Ver fluxo</button></div>';
    }
    var c = e.condicoes;
    if (c && c.coluna) h += '<div class="dz-grupo"><b>Condições especiais desta venda</b></div>' + htmlCondicoesResumo(c.texto);
    var b = e.fiadores;
    if (b) {
      var linhas = function (campos) {
        return campos.filter(function (x) { return x.valor; }).map(function (x) {
          return "<li><span>" + esc(x.rotulo) + ":</span> " + esc(x.valor) + "</li>";
        }).join("");
      };
      var bloco = function (titulo, campos) {
        var l = linhas(campos);
        return '<div class="dz-linha"><b>' + titulo + "</b></div>" + (l ? '<ul class="dz-ler">' + l + "</ul>" : '<div class="dz-linha dz-nota">não preenchido</div>');
      };
      h += '<div class="dz-grupo"><b>' + esc(b.titulo) + "</b></div>";
      b.fiadores.forEach(function (fi) { h += bloco("Fiador " + fi.n, fi.campos); });
      if (b.conjuge) h += bloco("Cônjuge do comprador 1", b.conjuge.campos);
    }
    h += htmlHistorico(e.historico);
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    if (u.link && /^https:\/\//.test(u.link)) {
      h += '<div class="dz-msg">O navegador bloqueou a janela — clique em Abrir contrato. ' +
        '<a href="' + esc(u.link) + '" target="_blank" rel="noopener">Abrir contrato</a></div>';
    }
    return h;
  }

  /* 30/10 (dono): histórico do contrato — quem fez o quê e quando (coluna HISTÓRICO DO CONTRATO; só leitura).
     Fechado por padrão; a mais nova em cima. */
  function htmlHistorico(l) {
    if (!Array.isArray(l)) return "";   /* base sem a coluna HISTÓRICO DO CONTRATO */
    var h = '<details class="dz-hist"><summary><b>Histórico do contrato</b> <span class="dz-nota">(' +
      (l.length ? l.length + (l.length === 1 ? " registro" : " registros") : "nada registrado ainda") + " — quem fez o quê e quando)</span></summary>";
    if (l.length) h += '<ul class="dz-hist-lista">' + l.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
    return h + "</details>";
  }

  /* 23/11/2026 (financeiro, unidade 30): "consegue colocar resumido?" — texto curto aparece inteiro; texto longo mostra só
     os títulos dos subitens ("16.1 Financiamento após a conclusão da obra") e o texto inteiro fica em "Ver texto completo". */
  var CONDESP_CURTO = 300;
  function resumoCondicoes(texto) {
    var t = String(texto || "").trim(), titulos = [];
    t.split("\n").forEach(function (l) {
      var m = /^\s*(\d+(?:\.\d+)+)\.?\s+([^.\n]{3,90})\./.exec(l);
      if (m) titulos.push(m[1] + " " + m[2].trim());
    });
    return { texto: t, curto: t.length <= CONDESP_CURTO, titulos: titulos };
  }
  function htmlCondicoesResumo(texto) {
    var r = resumoCondicoes(texto), pre = 'style="white-space:pre-wrap;overflow-wrap:anywhere"';
    if (!r.texto || r.curto) return '<div class="dz-linha" ' + pre + ">" + esc(r.texto || "Não há.") + "</div>";
    var res = r.titulos.length
      ? '<ul class="dz-obs" style="margin:2px 0 4px;overflow-wrap:anywhere">' + r.titulos.map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>"
      : '<div class="dz-linha" style="overflow-wrap:anywhere">' + esc(r.texto.slice(0, CONDESP_CURTO).replace(/\s+\S*$/, "")) + "…</div>";
    return res + '<details class="dz-linha"><summary style="cursor:pointer;padding:12px 0">Ver texto completo (' + r.texto.length.toLocaleString("pt-BR") + " caracteres)</summary>" +
      "<div " + pre + ' class="dz-condesp-texto">' + esc(r.texto) + "</div></details>";
  }
  /* 29/10: "Condições especiais desta venda" (item 16). O texto vai para o contrato só desta casa; vazio = "Não há.".
     "Redigir com IA" só sugere: põe a redação na caixa, e a pessoa lê e clica em Salvar. */
  function htmlCondicoes(c, u, dis) {
    if (!c) return "";
    var rasc = u.condRasc !== undefined && u.condRasc !== null ? u.condRasc : c.texto;
    var h = '<div class="dz-grupo"><b>Condições especiais desta venda</b> <span class="dz-nota">(item 16 do quadro-resumo — só este contrato; vazio sai "Não há.")</span></div>';
    if (!c.coluna) return h + '<div class="dz-aviso">Falta a coluna CONTRATO - CONDIÇÕES ESPECIAIS na base de vendas.</div>';
    if (u.ocupadoContrato === "condesp-ia") h += '<div class="dz-linha"><b>a IA está redigindo… (até 1 minuto)</b></div>';
    if (u.ocupadoContrato === "condesp") h += '<div class="dz-linha"><b>salvando…</b></div>';
    h += '<div class="dz-linha"><input type="text" class="vb-condesp-pedido" maxlength="1000" style="width:100%;box-sizing:border-box" ' +
      'placeholder="O que mudar, em português comum (ex.: cliente quer 45 dias em vez de 30 para a vistoria)" value="' + esc(u.condPedido || "") + '"' + dis + '>' +
      '<div style="margin-top:6px"><button type="button" class="bt ghost bt-mini" data-acao="c-condesp-ia"' + dis + '>Redigir com IA</button></div></div>';
    if (u.condIA) h += '<div class="dz-msg">' + esc(u.condIA) + "</div>";
    h += '<div class="dz-linha"><textarea class="vb-condesp" rows="4" maxlength="' + c.max + '" style="width:100%;box-sizing:border-box;font:inherit"' + dis +
      ' placeholder="Ex.: Na cláusula 9.2, onde se lê 30 dias, leia-se 45 dias.">' + esc(rasc) + "</textarea>" +
      '<div style="margin-top:6px"><button type="button" class="bt bt-mini" data-acao="c-condesp-salvar"' + dis + ">Salvar condições especiais</button>" +
      (c.por ? ' <span class="ass-data">última gravação: ' + esc(c.por) + (c.em ? " em " + esc(dataHoraBR(c.em)) : "") + "</span>" : "") + "</div></div>";
    if (c.texto) h += '<div class="dz-aviso">Este contrato tem condições especiais — confira o item 16 no pré-contrato antes de aprovar.</div>';
    return h;
  }
  /* ---- 29/10: "Alterar fluxo" — exceção na mesa (pedido do diretor). Lista livre de pagamentos; o tipo decide o
     reajuste. Regra do dono: qualquer redistribuição vale, mas só salva com a soma batendo AO CENTAVO com o valor
     da casa. As regras moram em venda/FluxoLivre.js (as mesmas do servidor). ---- */
  function FL() { return typeof FluxoLivre !== "undefined" ? FluxoLivre : require("./venda/FluxoLivre.js"); }
  /* 25/11: pdf.js (a mesma versão do RubricasVenda), carregado só quando alguém sobe um PDF de fluxo */
  var PDFJS_FX = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.min.mjs", PDFJS_FX_W = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/pdf.worker.min.mjs";
  var pdfjsFx = null;
  async function textoDoPdf(arq) {
    if (!pdfjsFx) { pdfjsFx = import(PDFJS_FX).then(function (m) { m.GlobalWorkerOptions.workerSrc = PDFJS_FX_W; return m; }); pdfjsFx.catch(function () { pdfjsFx = null; }); }
    var lib = await pdfjsFx, doc = await lib.getDocument({ data: new Uint8Array(await arq.arrayBuffer()) }).promise, partes = [];
    for (var p = 1; p <= Math.min(doc.numPages, 20); p++) {
      var tc = await (await doc.getPage(p)).getTextContent();
      partes.push(tc.items.map(function (it) { return it.str || ""; }).join("\n"));
    }
    return partes.join("\n");
  }
  function fluxoDoEstado(f) {
    return { coluna: !!f.coluna, alterado: !!f.alterado, trava: String(f.trava || ""), por: String(f.por || ""),
             em: String(f.em || ""), alteracoes: Number(f.alteracoes) || 0 };
  }
  var TRAVA_FLUXO = { FLUXO_VENDA_LANCADA: 1, FLUXO_CONTRATO_ASSINADO: 1, FLUXO_ASSINATURA_ABERTA: 1 };
  /* fluxo alterado DEPOIS do último (pré-)contrato gerado: o PDF não tem o fluxo de agora. Sem contrato ainda, sem aviso. */
  function fluxoDepoisDoContrato(f, ec) {
    if (!f || !f.alterado || !f.em || !ec) return false;
    var pre = ec.pre || null;
    if (!ec.gerado && !pre) return false;
    var em = pre && pre.em ? String(pre.em) : "";
    return !em || em < String(f.em);
  }
  function numBR(v) { return (Number(v) || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function lerNumBR(s) {
    s = String(s || "").replace(/[^\d,.-]/g, "");
    if (s.indexOf(",") >= 0 || /^-?\d{1,3}(\.\d{3})+$/.test(s)) s = s.replace(/\./g, "").replace(",", ".");   /* "10.000" = dez mil */
    var n = parseFloat(s);
    return isNaN(n) ? 0 : Math.round(n * 100) / 100;
  }
  /* editor aberto: u.fluxoEd = { valor, valorOriginal, entrega, linhas, padrao, historico, alterado, motivo, motivoPreco } */
  function htmlFluxo(f, u, dis, ec) {
    if (!f) return "";
    var h = '<div class="dz-grupo"><b>Fluxo de pagamento</b></div>';
    if (!f.coluna) return h + '<div class="dz-aviso">Falta a coluna FLUXO PERSONALIZADO na base de vendas do condomínio.</div>';
    var ed = u.fluxoEd;
    if (u.ocupadoContrato === "fluxo") h += '<div class="dz-linha"><b>carregando o fluxo…</b></div>';
    if (u.ocupadoContrato === "fluxo-salvar") h += '<div class="dz-linha"><b>salvando o fluxo…</b></div>';
    if (!ed) {
      /* 31/10/2026 (dono: "com qual fluxo? confuso"): UMA linha dizendo qual fluxo vale e onde vê-lo */
      var lancada = f.trava === "FLUXO_VENDA_LANCADA";
      h += '<div class="dz-linha"><span class="dz-rot">Fluxo em uso: ' + (f.alterado
        ? "alterado no portal" + (f.por ? " por " + esc(f.por) : "") + (f.em ? " em " + esc(dataHoraBR(f.em)) : "") + "."
        : "o da proposta (simulador).") + (lancada ? " Já lançado no Mais Controle com este fluxo; não muda mais por aqui." : "") +
        (f.soSinal ? " No Mais Controle está só o sinal do Pix; o resto entra quando todos assinarem." : "") + "</span>" +
        '<button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-ver">Ver fluxo</button>' +
        /* 04/11 (dono): PDF do fluxo salvo para mandar ao cliente, antes do pré-contrato (o mesmo do quadro do cartão) */
        (typeof window !== "undefined" && typeof window.condPdfFluxo === "function"
          ? ' <button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-pdf">📄 PDF do fluxo para o cliente</button>' : "") +
        (lancada ? "" : ' <button type="button" class="bt bt-mini" data-acao="c-fluxo-abrir"' + (dis || (f.trava ? " disabled" : "")) + ">Alterar fluxo</button>") + "</div>";
      if (f.trava && TRAVA_FLUXO[f.trava] && !lancada) h += '<div class="dz-msg">' + esc(MSG_CONTRATO[f.trava]) + "</div>";
      if (fluxoDepoisDoContrato(f, ec)) h += '<div class="dz-aviso">Fluxo alterado depois do contrato: gere o contrato de novo.</div>';
      return h;
    }
    /* financiamento, FGTS e subsídio (fixo) só aparecem; o valor da casa só para quem está na lista do servidor (quemMudaPreco) */
    var quem = Array.isArray(ed.quemMudaPreco) ? ed.quemMudaPreco : [];
    var msgPreco = quem.length ? "Só " + (quem.length > 1 ? quem.slice(0, -1).join(", ") + " e " + quem[quem.length - 1] : quem[0]) + (quem.length > 1 ? " mudam" : " muda") + " o valor da casa"
      : "Ninguém muda o valor da casa por aqui";
    var F = FL(), ops = F.ORDEM.filter(function (t) { return !F.TIPOS[t].fixo; }).map(function (t) { return [t, F.TIPOS[t].nome]; });
    h += '<div class="dz-linha vb-fx"><label class="dz-campo">Valor da casa (R$) <input type="text" inputmode="decimal" data-fx="valor" value="' + esc(numBR(ed.valor)) + '"' +
      (dis || (ed.podePreco ? "" : " disabled")) + (ed.podePreco ? "" : ' title="' + esc(msgPreco) + '"') + ' style="width:9em;text-align:right"></label>' +
      (ed.entrega ? ' <span class="dz-nota">entrega das chaves: ' + esc(F.dataBR(ed.entrega)) + "</span>" : "") + "</div>";
    if (!ed.podePreco) h += '<div class="dz-msg">' + esc(msgPreco) + ".</div>";
    h += htmlFluxoDesconto(ed, dis);
    /* 31/10/2026 (dono): trocar o prazo da entrada na mesa (cliente de 24x para 36x) — a tela refaz os valores */
    var prazoAgora = F.prazoDasLinhas(ed.linhas);
    h += '<div class="dz-linha vb-fx-prazo"><b>Prazo da entrada:</b> ' + [24, 36, 48].map(function (p) {
      return '<button type="button" class="bt bt-mini' + (p === prazoAgora ? "" : " ghost") + '" data-acao="c-fluxo-prazo" data-p="' + p + '" aria-pressed="' +
        (p === prazoAgora) + '"' + dis + ">" + p + "x</button>";
    }).join(" ") + ' <span class="dz-nota">refaz pré-chaves, balões e pós-chaves pela conta do simulador; sinal, financiamento e FGTS ficam</span></div>';
    /* 09/12/2026 (Gustavo): "Usar FGTS para abater sinal" — marcado, o FGTS conta no valor do sinal (o mínimo) */
    if (temFgts(ed))
      h += '<div class="dz-linha vb-fx-fgts"><label class="vb-fx-chk"><input type="checkbox" data-fx="fgtsNoSinal"' + (ed.fgtsNoSinal ? " checked" : "") + dis + "> " +
        "<b>Usar FGTS para abater o sinal</b></label>" +
        ' <span class="dz-nota">marcado, o FGTS entra no valor do sinal (conta para o mínimo)</span></div>';
    h += '<div class="vb-fx-tab" style="overflow-x:auto"><table class="tbl-fx" style="border-collapse:collapse;width:100%;font-size:.9em">' +
      "<thead><tr><th>Tipo</th><th>↻</th><th>Valor de cada (R$)</th><th>Qtde</th><th>1ª data</th><th title='A cada quantos meses vence a próxima parcela'>A cada<br><span class='vb-fx-th-un'>(meses)</span></th><th>Última</th><th>Descrição</th><th>Total</th><th></th></tr></thead><tbody>";
    ed.linhas.forEach(function (l, k) {
      var tp = F.TIPOS[l.t] || { reajuste: "" };
      /* 05/11/2026 (dono): "alguns preferem reduzir o valor a financiar (nunca maior que a carta de aprovação)" — o
         financiamento ganha o campo de valor (só o valor; até o da proposta); FGTS, subsídio e reserva seguem fixos */
      var carta = l.t === "fin" ? F.tetoFinanciamento(ed.padrao) : 0;
      if (tp.fixo && carta > 0) {
        h += '<tr data-fx-linha="' + k + '" class="vb-fx-fixo"><td><b>' + esc(tp.nome) + '</b><div class="dz-nota">até ' + esc(F.moeda(carta)) + " (carta de aprovação)</div></td><td></td>" +
          '<td class="vb-fx-fin"><input type="text" inputmode="decimal" data-fx="v" data-k="' + k + '" value="' + esc(numBR(l.v)) + '"' + dis + ' style="width:7.5em;text-align:right"' +
          ' aria-label="Valor do financiamento, até ' + esc(F.moeda(carta)) + '">' +
          "</td><td>" + esc(l.n) + "</td><td>—</td><td></td><td></td><td></td>" +
          '<td class="vb-fx-tot" data-k="' + k + '" style="white-space:nowrap;text-align:right">' + esc(F.moeda(F.totalLinha(l))) + "</td><td></td></tr>";
        return;
      }
      if (tp.fixo) {
        h += '<tr data-fx-linha="' + k + '" class="vb-fx-fixo"><td><b>' + esc(tp.nome) + '</b><div class="dz-nota">' + (l.t === "prereserva" ? "já recebida — abate o sinal" : l.t === "fgts" && ed.fgtsNoSinal ? "vem da proposta — abate o sinal" : "fixo — vem da proposta") + '</div></td><td></td>' +
          '<td style="text-align:right">' + esc(numBR(l.v)) + "</td><td>" + esc(l.n) + "</td><td>" + esc(l.d ? F.dataBR(l.d) : "—") + "</td><td></td><td></td><td></td>" +
          '<td class="vb-fx-tot" data-k="' + k + '" style="white-space:nowrap;text-align:right">' + esc(F.moeda(F.totalLinha(l))) + "</td>" +
          /* 26/11/2026 (financeiro): reserva gerada e não paga — o ✕ apaga a data do pagamento e devolve o valor ao sinal */
          (l.t === "prereserva" ? '<td class="vb-fx-acoes"><button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-reserva-nao"' + dis +
            ' title="A reserva não foi paga: tira esta linha e o valor volta para o sinal" aria-label="Reserva não paga: tirar a linha">✕</button></td>' : "<td></td>") +
          "</tr>";
        return;
      }
      var guiada = ajustavelFx(l), trav = guiada && !!(ed.travadas || {})[k];
      h += '<tr data-fx-linha="' + k + '"' + (guiada && (ed.ajustadas || {})[k] ? ' data-fx-ajustada="1"' : "") +
        '><td><select data-fx="t" data-k="' + k + '"' + dis + ">" +
        ops.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === l.t ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") +
        '</select><div class="dz-nota">' + (tp.reajuste ? "reajuste " + esc(tp.reajuste) : "sem correção") + "</div></td>" +
        /* 30/10 (arquivo 17, item 2): o Redistribuir virou ícone, entre o tipo e o valor */
        '<td><button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-red" data-k="' + k + '"' + dis +
        ' title="Redistribuir: joga a diferença inteira nesta linha" aria-label="Redistribuir a diferença nesta linha">↻</button></td>' +
        '<td><input type="text" inputmode="decimal" data-fx="v" data-k="' + k + '" value="' + esc(numBR(l.v)) + '"' + dis + ' style="width:7.5em;text-align:right">' +
        '<div class="dz-nota vb-fx-ult" data-k="' + k + '"' + (l.u && l.n > 1 ? ">última: " + esc(numBR(l.u)) : ' style="display:none">') + "</div>" +
        /* 04/11 (dono): "ajustado pelo simulador" ou a sugestão do que esta linha precisaria para fechar */
        (guiada ? '<div class="vb-fx-guia" data-k="' + k + '">' + htmlGuiaLinha(ed, k) + "</div>" : "") + "</td>" +
        /* 07/11 (dono): pré-chaves mês a mês — o campo não passa do que cabe até out/2028 sem cair no mês da outra parte */
        (function () {
          var cab = l.t === "pre" ? F.cabemPre({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, k) : null;
          return '<td><input type="number" min="1"' + (cab ? ' max="' + cab + '"' : "") + ' data-fx="n" data-k="' + k + '" value="' + esc(l.n) + '"' + dis + ' style="width:4.5em">' +
            (cab !== null ? '<div class="dz-nota vb-fx-cab" data-k="' + k + '">cabem ' + cab + "</div>" : "") + "</td>";
        })() +
        '<td><input type="date" data-fx="d" data-k="' + k + '" value="' + esc(l.d) + '"' + dis + "></td>" +
        '<td><input type="number" min="1" max="24" data-fx="i" data-k="' + k + '" value="' + esc(l.i || 1) + '"' + dis + ' style="width:4em"></td>' +
        /* 14/11 (dono): coluna "Última" — o vencimento da última parcela da linha (1ª data + (qtde − 1) × intervalo) */
        '<td class="vb-fx-fim" data-k="' + k + '" style="white-space:nowrap">' + esc(ultimaDataFx(l)) + "</td>" +
        /* 03/11: na permuta, a descrição é o resumo do bem (formulário "Dados do bem") */
        (l.t === "permuta" && l.b ? '<td style="min-width:10em">' + esc(F.resumoBem(F.normalizarBem(l.b)) || l.x || "") + "</td>"
          : '<td><input type="text" maxlength="120" data-fx="x" data-k="' + k + '" value="' + esc(l.x || "") + '"' + dis +
            ' placeholder="' + (l.t === "permuta" ? "resumo (os dados vão no Dados do bem)" : "opcional") + '" style="min-width:10em"></td>') +
        '<td class="vb-fx-tot" data-k="' + k + '" style="white-space:nowrap;text-align:right">' + esc(F.moeda(F.totalLinha(l))) + "</td>" +
        '<td class="vb-fx-acoes">' +
        (l.t === "permuta" ? '<button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-bem" data-k="' + k + '"' + dis + ">Dados do bem</button> " : "") +
        (guiada ? htmlTrava(k, trav, dis) + " " : "") +
        '<button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-del" data-k="' + k + '"' + dis + ' aria-label="Apagar linha">✕</button></td></tr>';
    });
    h += "</tbody></table></div>";
    h += '<div class="dz-nota">Mexeu no valor ou na quantidade de uma pré-chaves, balão ou pós-chaves: a linha trava (🔒) e o simulador ajusta as outras soltas (🔓) para a conta fechar.</div>';
    h += htmlFluxoBem(ed, dis);
    h += '<div class="dz-linha"><button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-add"' + dis + ">+ linha</button> " +
      '<button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-padrao"' + dis + ">Recomeçar do fluxo da proposta</button> " +
      /* 25/11 (financeiro): o PDF do Fluxo personalizado que o cliente escolheu */
      '<label class="bt ghost bt-mini vb-fx-pdf"' + (dis ? ' aria-disabled="true"' : "") + ">📄 Carregar fluxo de um PDF" +
      '<input type="file" accept="application/pdf,.pdf" data-fx-pdf="1" style="display:none"' + dis + "></label> " +
      /* 18/12/2026 (dono): ou escolher entre os fluxos simulados da proposta (Fluxo personalizado, PORTAL-API 0143) */
      '<button type="button" class="bt ghost bt-mini vb-fx-pdf" data-acao="c-fluxo-sim"' + dis + ">📋 Fluxos simulados da proposta</button></div>";
    h += htmlFluxosSimulados(ed, dis);
    h += '<div class="vb-fx-viva">' + htmlFluxoVivo(ed, dis) + "</div>";
    var mudouPreco = Math.round(ed.valor * 100) !== Math.round(ed.valorOriginal * 100);
    h += '<div class="dz-linha"><label class="dz-campo" style="display:block">Motivo da alteração (obrigatório) <input type="text" maxlength="300" data-fx="motivo" value="' + esc(ed.motivo || "") + '"' + dis +
      ' placeholder="ex.: cliente pediu mais um balão e parcelas menores" style="width:100%;box-sizing:border-box"></label></div>';
    /* 27/11/2026 (dono): exceção à regra do sinal (ato/30/60/90) para ESTA venda — só quem muda o valor da casa; quem
       autorizou fica gravado no fluxo e no histórico. Aparece quando o sinal sai dos prazos ou a exceção já existe. */
    var rSx = FL().validar({ valor: ed.valor, entrega: ed.entrega, hoje: hojeFluxo(), linhas: ed.linhas }, ed.padrao, ed.anterior || null);
    var sinalFora = rSx.erros.some(function (x) { return /sem pular prazo|no máximo 4 parcelas|prazos do sinal/.test(x); });   /* 08/12: 5ª parcela também pede a exceção */
    if (ed.podePreco && (sinalFora || String(ed.sinalExcecao || "").trim()))
      h += '<div class="dz-linha"><label class="dz-campo" style="display:block">Exceção do sinal autorizada por (só se o dono autorizou fugir do ato + 30 + 60 + 90) ' +
        '<input type="text" maxlength="120" data-fx="sinalExcecao" value="' + esc(ed.sinalExcecao || "") + '"' + dis +
        ' placeholder="ex.: dono, 27/11" style="width:100%;box-sizing:border-box;font-size:16px"></label></div>';
    h += '<div class="dz-linha vb-fx-mp" style="display:' + (mudouPreco ? "block" : "none") + '"><label class="dz-campo" style="display:block">Motivo da mudança no valor da casa (obrigatório) ' +
      '<input type="text" maxlength="300" data-fx="motivoPreco" value="' + esc(ed.motivoPreco || "") + '"' + dis + ' style="width:100%;box-sizing:border-box"></label></div>';
    h += '<div class="dz-linha"><button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-fechar"' + dis + ">Fechar sem salvar</button>" +
      (ed.alterado ? ' <button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-voltar"' + dis + ">Voltar ao fluxo da proposta</button>" : "") + "</div>";
    if (ed.historico && ed.historico.length) {
      h += '<details class="dz-linha"><summary>Alterações do fluxo (' + ed.historico.length + ")</summary><ul>" +
        ed.historico.slice().reverse().map(function (x) {
          return "<li>" + esc(dataHoraBR(x.em) || "") + " — " + esc(x.por || "?") + ": " + esc(x.voltou ? "voltou ao fluxo da proposta. " : "") + esc(x.motivo || "") +
            (x.motivoPreco ? " (valor da casa: " + esc(x.motivoPreco) + ")" : "") + (x.desconto ? " — desconto: " + esc(x.desconto) : "") + "</li>";
        }).join("") + "</ul></details>";
    }
    return h;
  }
  /* ---- 04/11/2026 (dono): "os fluxos que fazemos à mão devem seguir o princípio do simulador — tirei das primeiras
     parcelas pré-chaves, sobe automaticamente o valor do primeiro balão, ou pelo menos um campo de sugestão". Decisão:
     ajuste automático com cadeado. Estado só da tela (não é gravado): ed.travadas { k: true } = linhas que a pessoa
     mexeu ou travou; ed.ajustadas { k: true } = o que o simulador mudou na última conta; ed.sugestao { k: valor de cada }
     = o que cada linha precisaria quando as travas não deixam fechar. A conta mora em FluxoLivre.guiar. ---- */
  /* 14/11/2026 (dono): vencimento da última parcela da linha, para a coluna "Última" do Alterar fluxo; "—" em linha
     de uma parcela só ou sem data */
  function ultimaDataFx(l) {
    var n = l ? parseInt(l.n, 10) || 0 : 0;
    if (n < 2 || !/^\d{4}-\d{2}-\d{2}$/.test(String(l.d || ""))) return "—";
    var F = FL();
    return F.dataBR(F.maisMeses(l.d, (n - 1) * (parseInt(l.i, 10) || 1))) || "—";
  }
  function ajustavelFx(l) { return !!l && (l.t === "pre" || l.t === "balao" || l.t === "pos"); }
  function htmlTrava(k, trav, dis) {
    return '<button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-trava" data-k="' + k + '" aria-pressed="' + trav + '"' + dis +
      ' title="' + (trav ? "Travada: o simulador não mexe nesta linha (clique para soltar)" : "Solta: o simulador ajusta esta linha (clique para travar)") +
      '" aria-label="' + (trav ? "Destravar a linha " : "Travar a linha ") + (k + 1) + '">' + (trav ? "🔒" : "🔓") + "</button>";
  }
  function htmlGuiaLinha(ed, k) {
    var s = ed.sugestao;
    var su = ed.sugestaoU || {};
    if (s && Object.prototype.hasOwnProperty.call(s, k))
      return '<div class="dz-nota vb-fx-sug">sugestão: ' + esc(FL().moeda(s[k])) + (su[k] ? " (última " + esc(FL().moeda(su[k])) + ")" : "") + "</div>";
    if ((ed.ajustadas || {})[k]) return '<div class="dz-nota vb-fx-ok">ajustado pelo simulador</div>';
    return "";
  }
  /* a linha k foi mexida (valor ou quantidade): trava ela e refaz as soltas. Devolve os índices que mudaram. */
  function guiarEditor(ed, k) {
    ed.travadas = ed.travadas || {};
    if (k !== null && k !== undefined && ajustavelFx(ed.linhas[k])) ed.travadas[k] = true;
    var r = FL().guiar({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, ed.travadas, ed.padrao);
    ed.ajustadas = {};
    ed.sugestao = r.sugestao || null;
    ed.sugestaoU = r.sugestaoUltima || null;
    ed.guiaErro = r.erro || "";
    var mudou = r.mudou || [];
    mudou.forEach(function (j) { ed.linhas[j] = r.linhas[j]; ed.ajustadas[j] = true; });
    return mudou;
  }
  /* cadeado clicado: trava/solta e refaz (soltar devolve a linha à conta) */
  function travarLinha(ed, k) {
    if (!ajustavelFx(ed.linhas[k])) return [];
    ed.travadas = ed.travadas || {};
    if (ed.travadas[k]) delete ed.travadas[k]; else ed.travadas[k] = true;
    return guiarEditor(ed, null);
  }
  /* "Aplicar sugestão": a conta do simulador sem as travas; os cadeados abrem */
  function aplicarSugestao(ed) {
    var r = FL().guiar({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, [], ed.padrao);
    if (r.erro || !r.linhas) { ed.guiaErro = r.erro || ""; return []; }
    limparGuia(ed);
    r.mudou.forEach(function (j) { ed.linhas[j] = r.linhas[j]; ed.ajustadas[j] = true; });
    return r.mudou;
  }
  function limparGuia(ed) { ed.travadas = {}; ed.ajustadas = {}; ed.sugestao = null; ed.sugestaoU = null; ed.guiaErro = ""; }
  /* 22/12/2026 (Morais): fluxo simulado DA PROPOSTA carregado — o FGTS e o subsídio dele passam a valer (o servidor confere
     no fluxo gravado e grava na venda ao salvar). fs = null volta ao padrão da venda (PDF avulso, recomeçar). */
  var FIXOS_DA_PROPOSTA = { fgts: "VALOR DO FGTS", subsidio: "SUBSÍDIO" };
  function fixosDoSimulado(ed, fs, lido) {
    var F = FL();
    ed.padraoVenda = ed.padraoVenda || ed.padrao;
    ed.padrao = ed.padraoVenda; ed.simulado = null;
    if (!fs || !lido || !ed.simulados || !ed.simulados.proposta) return;
    var soma = function (ls, t) { return (ls || []).reduce(function (s, l) { return s + (l.t === t ? Math.round(F.totalLinha(l) * 100) : 0); }, 0) / 100; };
    var linhas = ed.padraoVenda.linhas.slice(), muda = [];
    Object.keys(FIXOS_DA_PROPOSTA).forEach(function (t) {
      var de = soma(ed.padraoVenda.linhas, t), para = soma(lido.linhas, t);
      if (de === para) return;
      linhas = linhas.filter(function (l) { return l.t !== t; });
      if (para > 0) linhas.push({ t: t, v: para, n: 1, d: "", i: 1, x: "" });
      muda.push({ nome: FIXOS_DA_PROPOSTA[t], de: de, para: para });
    });
    if (!muda.length) return;
    var p = {};
    Object.keys(ed.padraoVenda).forEach(function (k) { p[k] = ed.padraoVenda[k]; });
    p.linhas = linhas;
    ed.padrao = p;
    ed.simulado = { id: fs.id, proposta: ed.simulados.proposta, muda: muda };
  }
  /* 25/11/2026 (financeiro): "subir um pdf e ele alterar o fluxo de acordo com o pdf" — lido = FluxoLivre.lerCodigoFluxo do
     PDF do Fluxo personalizado. Troca as linhas do editor (nada é gravado: a pessoa confere e salva). A reserva já paga
     continua dentro do sinal (reservaNoFluxo, como no servidor). Valor da casa diferente só para quem pode mudar o preço.
     { msg } ou { erro } */
  function fluxoDoPdf(ed, lido) {
    if (!ed || !lido || lido.erro) return { erro: (lido && lido.erro) || "PDF sem fluxo" };
    var F = FL(), cv = function (v) { return Math.round((Number(v) || 0) * 100); };
    var valor = ed.valor;
    if (cv(lido.valor) !== cv(ed.valor)) {
      if (!ed.podePreco) return { erro: "O fluxo do PDF é de " + F.moeda(lido.valor) + " e esta venda é de " + F.moeda(ed.valor) +
                                        ". Só " + ((ed.quemMudaPreco || []).join(" ou ") || "quem muda o valor da casa") + " pode carregar um fluxo com outro valor." };
      valor = lido.valor;
    }
    var linhas = lido.linhas.map(function (l) { var x = { t: l.t, v: l.v, n: l.n, d: l.d, i: l.i || 1, x: l.x || "" }; if (l.u) x.u = l.u; return x; });
    var pago = 0, dPago = "";
    ed.linhas.forEach(function (l) { if (l.t === "prereserva") { pago += F.totalLinha(l); dPago = l.d; } });
    var avisoRes = "";
    if (pago > 0 && !linhas.some(function (l) { return l.t === "prereserva"; })) {
      var rn = F.reservaNoFluxo({ valor: valor, entrega: ed.entrega, linhas: linhas }, { valor: pago, data: dPago }, { hoje: ed.hoje || "" });
      if (rn.erro) return { erro: "Não deu para pôr a reserva paga no fluxo do PDF: " + rn.erro };
      linhas = rn.linhas; avisoRes = " A reserva paga (" + F.moeda(pago) + ") entrou como 1ª parte do sinal.";
    }
    ed.valor = valor; ed.linhas = linhas; ed.descontos = []; ed.semComissao = false; ed.dAntes = {};
    limparGuia(ed);
    if (!ed.motivo) ed.motivo = "Fluxo escolhido pelo cliente (PDF" + (lido.gerado ? " de " + F.dataBR(lido.gerado) : "") + ")";
    return { msg: "Fluxo do PDF carregado" + (lido.unidade ? " (unidade " + lido.unidade + ")" : "") + ": " + linhas.length + " linhas." +
                  avisoRes + " Confira as datas e salve." };
  }
  /* 25/11/2026 (financeiro): pré-chaves com 1ª data nova termina no MESMO mês de antes — a quantidade de meses e o valor
     de cada se ajustam (o total da linha não muda; FluxoLivre.novaDataPre). A tela digita a data aos poucos (evento
     "input"), então a data de ANTES fica guardada em ed.dAntes até o "change". */
  function guardarDataAntes(ed, k) {
    var l = ed && ed.linhas[k];
    if (!l || l.t !== "pre") return;
    ed.dAntes = ed.dAntes || {};
    if (!(k in ed.dAntes)) ed.dAntes[k] = l.d;
  }
  /* no "change" da data ou da quantidade de uma pré-chaves: devolve a mensagem para a tela ("" = nada mudou) */
  function preMexida(ed, k, campo, valor) {
    var l = ed && ed.linhas[k];
    if (!l || l.t !== "pre") return "";
    var dAnt = campo === "d" && ed.dAntes ? ed.dAntes[k] : undefined, nAntes = l.n, r;
    if (ed.dAntes) delete ed.dAntes[k];
    if (dAnt !== undefined) {
      var antes = ed.linhas.slice(), lr = {};
      Object.keys(l).forEach(function (c) { lr[c] = l[c]; });
      lr.d = dAnt; antes[k] = lr;
      r = FL().novaDataPre({ valor: ed.valor, entrega: ed.entrega, linhas: antes }, k, valor);
    } else r = FL().encaixarPre({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, k);
    var nMudou = campo === "d" && r.linhas[k].n !== nAntes;
    if (!r.mudou.length && !nMudou) return "";
    ed.linhas = r.linhas;
    var partes = [];
    if (nMudou) partes.push("A linha " + (k + 1) + " ficou com " + r.linhas[k].n + " parcelas até o mesmo último mês (o total não mudou).");
    if (r.mudou.length) partes.push("As outras pré-chaves foram encaixadas mês a mês (" + r.mudou.map(function (j) { return "linha " + (j + 1); }).join(", ") + ").");
    return partes.join(" ");
  }
  /* revisão 04/11: a pessoa mexeu no campo `campo` da linha k. Valor, quantidade ou tipo que vira pré-chaves/balão/
     pós-chaves: trava a linha e pede a conta (true). Tipo que vira fixo: o cadeado sai. O resto não mexe na conta. */
  function fxMexeu(ed, k, campo) {
    var l = ed.linhas[k];
    if (!l || (campo !== "v" && campo !== "n" && campo !== "t")) return false;
    ed.travadas = ed.travadas || {};
    if (l.t === "fin" && campo === "v") return true;   /* 05/11: financiamento baixou — o simulador refaz as soltas; ele não trava */
    if (!ajustavelFx(l)) { delete ed.travadas[k]; return false; }
    ed.travadas[k] = true;
    return true;
  }
  /* linha k apagada: os cadeados de baixo sobem uma posição */
  function travasAoApagar(ed, k) {
    var t = {};
    Object.keys(ed.travadas || {}).forEach(function (j) { j = Number(j); if (j < k) t[j] = true; else if (j > k) t[j - 1] = true; });
    ed.travadas = t; ed.ajustadas = {}; ed.sugestao = null; ed.guiaErro = "";
  }
  /* ---- 03/11/2026 (dono): "quando tiver permuta, hora que salvar, pede para quem tiver preenchendo colocar as
     informações da permuta". O formulário abre no próprio cartão (ed.bemK = índice da linha), em grade que vira uma
     coluna no celular. As regras do bem moram em venda/FluxoLivre.js (normalizarBem/faltasBem), as mesmas do servidor.
     A data de entrega do bem é a 1ª data da linha (l.d). ---- */
  var CAMPOS_BEM = {
    veiculo: [["marca", "Marca", { max: 40 }], ["modelo", "Modelo", { max: 60 }], ["anoFab", "Ano de fabricação", { num: 1, max: 4 }],
              ["anoModelo", "Ano do modelo", { num: 1, max: 4 }], ["cor", "Cor", { max: 30 }],
              ["placa", "Placa", { max: 8, maiusc: 1, ph: "ABC1D23" }], ["renavam", "RENAVAM", { num: 1, max: 11, ph: "11 dígitos" }],
              ["chassi", "Chassi", { max: 17, maiusc: 1, ph: "17 letras e números" }],
              ["propNome", "Proprietário atual (nome)", { max: 120 }], ["propDoc", "CPF ou CNPJ do proprietário", { num: 1, max: 18 }]],
    imovel: [["endereco", "Endereço completo do imóvel", { max: 300 }], ["matricula", "Matrícula", { max: 40 }],
             ["cartorio", "Cartório de registro de imóveis (CRI)", { max: 120, ph: "ex.: 1º CRI de Cidade" }],
             ["propNome", "Proprietário (nome)", { max: 120 }], ["propDoc", "CPF ou CNPJ do proprietário", { num: 1, max: 18 }],
             ["onus", "Ônus (hipoteca, penhora…)", { max: 300, ph: "nenhum" }]],
    outro: []
  };
  /* 07/11/2026 (dono): "sempre que a data do vencimento for anterior à data atual, trava e calcula o fluxo certo" —
     a conferência da tela recebe hoje (São Paulo); Corrigir datas leva as linhas para o 1º mês que pode */
  function hojeFluxo() {
    if (typeof HOJE_VENDA_TESTE_ === "string") return HOJE_VENDA_TESTE_;   /* testes: hoje fixo (fluxo-ui.test.mjs) */
    try {
      var p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      return /^\d{4}-\d{2}-\d{2}$/.test(p) ? p : "";
    } catch (e) { return ""; }
  }
  /* primeira linha de permuta sem os dados do bem completos (o que o Salvar pede), ou -1 */
  function permutaSemBem(ed) {
    var r = FL().validar({ valor: ed.valor, entrega: ed.entrega, hoje: hojeFluxo(), linhas: ed.linhas, sinalExcecao: ed.sinalExcecao, fgtsNoSinal: !!ed.fgtsNoSinal }, ed.padrao, ed.anterior || null);
    var ks = Object.keys(r.porBem || {}).map(Number).sort(function (a, b) { return a - b; });
    return ks.length ? ks[0] : -1;
  }
  /* o que falta no bem da linha (os textos do FluxoLivre) + a data de entrega */
  function faltasDoBem(l) {
    var f = FL().faltasBem(FL().normalizarBem(l.b || { tipo: "veiculo" }));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(l.d || ""))) f.push("data prevista de entrega");
    return f;
  }
  /* um campo digitado no formulário do bem → na linha (o resumo vai para a descrição) */
  function campoBem(l, campo, valor) {
    if (campo === "d") { l.d = String(valor || ""); return; }
    var b = l.b || (l.b = { tipo: "veiculo" });
    if (campo === "tipo") l.b = { tipo: String(valor || "veiculo"), propNome: b.propNome, propDoc: b.propDoc };
    else if (campo === "saldo") b.saldo = lerNumBR(valor);
    else b[campo] = String(valor === null || valor === undefined ? "" : valor);
    var rs = FL().resumoBem(FL().normalizarBem(l.b));
    if (rs) l.x = rs;
  }
  /* 03/11: resposta do lerCrlv → só os campos vazios do bem da linha k (FluxoLivre.preencherBemCrlv); guarda em ed.crlv
     o que veio do CRLV (marcado "confira" no formulário) e devolve a mensagem para a pessoa. */
  var NOMES_CRLV = { situacao: "situação", credor: "instituição credora" };
  CAMPOS_BEM.veiculo.forEach(function (x) { NOMES_CRLV[x[0]] = x[1].toLowerCase(); });
  function aplicarCrlv(ed, k, r) {
    var l = ed && ed.linhas[k];
    if (!l || !r || !r.crlv) return "";
    var p = FL().preencherBemCrlv(l.b, r.crlv);
    l.b = p.b;
    var rs = FL().resumoBem(FL().normalizarBem(l.b));
    if (rs) l.x = rs;
    function nomes(cs) { return cs.map(function (c) { return NOMES_CRLV[c] || c; }).join(", "); }
    var m = p.preenchidos.length ? "Preenchido pelo CRLV — confira: " + nomes(p.preenchidos) + "." : "Nenhum campo vazio para preencher — o formulário ficou como estava.";
    if (p.diferentes.length) m += " O CRLV diz diferente em: " + nomes(p.diferentes) + " — não troquei o que já estava digitado; confira.";
    if (r.guardado) m += " CRLV guardado na venda.";
    else m += r.motivo === "SEM_COLUNA" ? " O arquivo não foi guardado: a venda ainda não tem a coluna PERMUTA - CRLV (avise o desenvolvedor)."
                                       : " O arquivo não foi guardado (falha ao enviar); o que foi lido está no formulário.";
    ed.crlv = { k: k, campos: p.preenchidos, msg: m };
    return m;
  }
  function htmlFluxoBem(ed, dis) {
    var k = ed.bemK, l = ed.linhas[k];
    if (k === null || k === undefined || !l || l.t !== "permuta") return "";
    var F = FL(), b = l.b || { tipo: "veiculo" }, tipo = F.TIPOS_BEM.hasOwnProperty(b.tipo) ? b.tipo : "veiculo";
    function val(c) { var v = b[c]; return v === null || v === undefined ? "" : String(v); }
    /* 03/11: campo que o CRLV preencheu nesta abertura do formulário. Dono (teste com CRLV real): nada no rótulo — ele
       quebrava em duas linhas e desalinhava a grade; o campo ganha um fundo/borda e o título "do CRLV — confira". */
    var doCrlv = ed.crlv && ed.crlv.k === k ? ed.crlv.campos || [] : [];
    function destaque(c) { return doCrlv.indexOf(c) >= 0 ? ' data-crlv="1" title="do CRLV — confira"' : ""; }
    function estilo(c, extra) {
      return ' style="width:100%;box-sizing:border-box' + (extra || "") +
        (doCrlv.indexOf(c) >= 0 ? ";background:rgba(255,200,0,.14);border:1px solid #c99a00;border-radius:4px" : "") + '"';
    }
    /* rótulo numa linha só (corta com reticências; o texto inteiro no title) — os campos da mesma linha ficam alinhados */
    function rotulo(t) {
      return '<span class="vb-fx-rot" style="display:block;white-space:nowrap;overflow:hidden;text-overflow:ellipsis" title="' + esc(t) + '">' + esc(t) + "</span>";
    }
    var LAB = '<label class="dz-campo" style="display:block;margin:0;min-width:0">';
    function campo(c, rot, o) {
      o = o || {};
      return LAB + rotulo(rot) + '<input type="text" data-fxb="' + c + '" data-k="' + k + '"' + destaque(c) +
        (o.num ? ' inputmode="numeric"' : "") + (o.maiusc ? ' autocapitalize="characters"' + estilo(c, ";text-transform:uppercase") : estilo(c)) +
        ' maxlength="' + (o.max || 120) + '"' + (o.ph ? ' placeholder="' + esc(o.ph) + '"' : "") + ' value="' + esc(val(c)) + '"' + dis + "></label>";
    }
    function texto(c, rot, ph, max) {
      return '<label class="dz-campo" style="display:block;margin:0;min-width:0;grid-column:1/-1">' + rotulo(rot) + '<textarea data-fxb="' + c + '" data-k="' + k + '" rows="2" maxlength="' + max + '"' +
        (ph ? ' placeholder="' + esc(ph) + '"' : "") + ' style="width:100%;box-sizing:border-box;font:inherit"' + dis + ">" + esc(val(c)) + "</textarea></label>";
    }
    function sel(c, rot, ops, atual) {
      return LAB + rotulo(rot) + '<select data-fxb="' + c + '" data-k="' + k + '"' + destaque(c) + estilo(c) + dis + ">" +
        ops.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === atual ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") + "</select></label>";
    }
    var h = '<div class="vb-fx-bem" role="group" aria-label="Dados do bem da permuta" style="margin:8px 0;padding:10px;border:1px solid rgba(127,127,127,.5);border-radius:8px">' +
      '<div class="dz-linha" style="margin-top:0"><b>Dados do bem da permuta — linha ' + (k + 1) + "</b> " +
      '<span class="dz-nota">' + esc(F.moeda(F.totalLinha(l))) + ". Vão para o contrato (item 6.1, VI); sem eles o fluxo não salva.</span></div>" +
      /* 03/11 (dono): "já adicionar campo para colocar o CRLV" — a IA lê e preenche só o que estiver vazio */
      (tipo === "veiculo" ? '<div class="dz-linha" style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center;margin-top:0">' +
        '<button type="button" class="bt bt-mini" data-acao="c-fluxo-crlv" data-k="' + k + '"' + (ed.crlvLendo ? " disabled" : dis) + ">" +
        (ed.crlvLendo ? "Lendo o CRLV…" : "CRLV (foto ou PDF)") + "</button>" +
        '<span class="dz-nota">a IA lê o documento e preenche só os campos vazios; o arquivo fica guardado na venda.</span>' +
        (ed.crlv && ed.crlv.k === k && ed.crlv.msg ? '<div class="dz-nota" role="status" style="flex-basis:100%">' + esc(ed.crlv.msg) + "</div>" : "") + "</div>" : "") +
      '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(min(100%,13em),1fr));gap:8px 12px;align-items:end">' +
      sel("tipo", "Tipo do bem", [["veiculo", "Veículo"], ["imovel", "Imóvel"], ["outro", "Outro bem"]], tipo);
    CAMPOS_BEM[tipo].forEach(function (x) { h += campo(x[0], x[1], x[2]); });
    if (tipo === "veiculo") {
      h += sel("situacao", "Situação", [["", "escolha…"], ["quitado", "Quitado"], ["alienado", "Alienado / financiado"]], val("situacao"));
      if (b.situacao === "alienado") {
        h += campo("credor", "Instituição credora", { max: 120 }) +
          LAB + rotulo("Saldo devedor estimado (R$)") + '<input type="text" inputmode="decimal" data-fxb="saldo" data-k="' + k + '" value="' +
          esc(positivoNum(b.saldo) ? numBR(b.saldo) : val("saldo")) + '" style="width:100%;box-sizing:border-box"' + dis + "></label>" +
          LAB + rotulo("Quem quita o saldo") + '<input type="text" data-fxb="quitaPor" data-k="' + k + '" maxlength="120" value="' +
          esc(val("quitaPor") || F.QUITA_PADRAO) + '" style="width:100%;box-sizing:border-box"' + dis + "></label>";
      }
    }
    if (tipo === "outro") h += texto("descricao", "Descrição detalhada do bem", "o que é, marca, modelo, ano, número de série, estado…", 600);
    h += LAB + rotulo("Data prevista de entrega") + '<input type="date" data-fxb="d" data-k="' + k + '" value="' + esc(l.d || "") +
      '" style="width:100%;box-sizing:border-box"' + dis + "></label>";
    if (tipo === "veiculo") h += texto("obs", "Estado de conservação / observações (opcional)", "", 300);
    h += "</div>";
    if (ed.bemErros && ed.bemErros.length)
      h += '<ul class="dz-msg">' + ed.bemErros.map(function (x) { return "<li>Falta ou está errado: " + esc(x) + "</li>"; }).join("") + "</ul>";
    h += '<div class="dz-linha" style="display:flex;flex-wrap:wrap;gap:8px"><button type="button" class="bt bt-mini" data-acao="c-fluxo-bem-ok" data-k="' + k + '"' + dis + ">" +
      (ed.salvarDepois ? "Confirmar dados do bem e salvar" : "Confirmar dados do bem") + "</button>" +
      '<button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-bem-fechar" data-k="' + k + '"' + dis + ">Cancelar</button></div>";
    return h + "</div><!--/vb-fx-bem-->";
  }
  function positivoNum(v) { return typeof v === "number" && isFinite(v) && v > 0; }
  /* 30/10 (arquivo 17, item 1): desconto — só quem muda o valor da casa (ed.desconto vem do servidor só para eles).
     ed.dsc = { modo: rs | pct | isentar, valor (texto digitado), de: entrada | baloes | pre } */
  var DSC_DE = [["entrada", "proporcional na entrada"], ["baloes", "dos balões primeiro (do último para o primeiro), depois as pré-chaves"],
                ["pre", "das parcelas pré-chaves"]];
  function htmlFluxoDesconto(ed, dis) {
    if (!ed.podePreco || !ed.desconto) return "";
    var F = FL(), d = ed.dsc || {}, modo = d.modo || "rs", lib = !!ed.desconto.isencaoLiberada, com = ed.desconto.comissao || {};
    var h = '<div class="dz-linha vb-fx-dsc" style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:flex-end;padding:6px 8px;border:1px dashed rgba(127,127,127,.5);border-radius:6px">' +
      '<b style="align-self:center">Desconto</b><label class="dz-campo">Como <select data-fx="dmodo" style="width:auto;max-width:100%"' + dis + ">" +
      [["rs", "em R$"], ["pct", "em %"], ["isentar", "isentar a comissão" + (lib ? "" : " (aguardando o contrato)")]].map(function (o) {
        return '<option value="' + o[0] + '"' + (o[0] === modo ? " selected" : "") + ">" + esc(o[1]) + "</option>";
      }).join("") + "</select></label>";
    if (modo !== "isentar")
      h += '<label class="dz-campo">' + (modo === "pct" ? "Percentual (%)" : "Valor (R$)") + ' <input type="text" inputmode="decimal" data-fx="dvalor" value="' +
        esc(d.valor || "") + '"' + dis + ' style="width:7em;text-align:right"></label>';
    else h += '<span class="dz-nota" style="align-self:center">desconto = a comissão de hoje (' + esc(F.moeda(com.valor || 0)) + "); venda direta, sem corretor</span>";
    h += '<label class="dz-campo" style="max-width:100%;min-width:0">De onde sai <select data-fx="dde" style="width:auto;max-width:100%;min-width:0"' + dis + ">" +
      DSC_DE.map(function (o) { return '<option value="' + o[0] + '"' + (o[0] === (d.de || "entrada") ? " selected" : "") + ">" + esc(o[1]) + "</option>"; }).join("") +
      '</select></label><button type="button" class="bt bt-mini" data-acao="c-fluxo-desconto"' + dis + ">Aplicar desconto</button>";
    if (modo === "isentar" && !lib) h += '<div class="dz-msg" style="flex-basis:100%">' + esc(MSG_CONTRATO.FLUXO_ISENCAO_AGUARDANDO_MODELO) + "</div>";
    h += '<div class="dz-nota" style="flex-basis:100%">Sinal, financiamento e FGTS não mudam. ' +
      (ed.semComissao ? "<b>Venda direta: sem comissão.</b>" : "Em R$ ou %, a comissão é recalculada pela regra do prazo sobre o valor novo.") + "</div>";
    return h + "</div>";
  }
  /* o desconto da tela em R$: { valor } ou { erro } */
  function descontoDaTela(ed) {
    var d = ed.dsc || {};
    return FL().valorDoDesconto(ed.valor, { modo: d.modo || "rs", valor: lerNumBR(d.valor), comissao: ((ed.desconto || {}).comissao || {}).valor });
  }
  /* placar + o que falta + Salvar: redesenhado a cada tecla sem mexer na tabela (não perde o foco) */
  function htmlFluxoVivo(ed, dis) {
    var F = FL(), r = F.validar({ valor: ed.valor, entrega: ed.entrega, hoje: hojeFluxo(), linhas: ed.linhas, sinalExcecao: ed.sinalExcecao, fgtsNoSinal: !!ed.fgtsNoSinal }, ed.padrao, ed.anterior || null), soma = F.soma(ed.linhas), dif = r.diferenca;
    /* 03/11: o que falta no bem da permuta não trava o botão — o Salvar abre o formulário do bem */
    var errosBem = r.errosBem || [];
    var mudouPreco = Math.round(ed.valor * 100) !== Math.round(ed.valorOriginal * 100);
    var motivoOk = !!String(ed.motivo || "").trim() && (!mudouPreco || !!String(ed.motivoPreco || "").trim());
    var bate = Math.round(dif * 100) === 0, ok = r.erros.length === errosBem.length && motivoOk;
    var h = '<div class="vb-fx-placar" style="display:flex;flex-wrap:wrap;gap:4px 18px;margin:6px 0;padding:6px 10px;border-radius:6px;' +
      (bate ? "background:rgba(29,107,67,.14)" : "background:rgba(163,39,31,.14)") + '">' +
      "<span>Valor da casa: <b>" + esc(F.moeda(ed.valor)) + "</b></span><span>Soma do fluxo: <b>" + esc(F.moeda(soma)) + "</b></span>" +
      "<span>" + (bate ? "Diferença: <b>R$ 0,00 ✓</b>" : (dif > 0 ? "Faltam" : "Sobram") + ": <b>" + esc(F.moeda(Math.abs(dif))) + "</b>") + "</span>" +
      /* 30/10: a comissão que vai sair (sem comissão na isenção; pela regra do prazo sobre o valor novo no desconto) */
      (ed.semComissao ? "<span>Comissão: <b>sem comissão (venda direta)</b></span>"
        : mudouPreco && ed.desconto && ed.desconto.comissao && ed.desconto.comissao.pct
          ? "<span>Comissão pela regra: <b>" + esc(F.moeda(Math.round(ed.valor * ed.desconto.comissao.pct * 100) / 100)) + "</b></span>" : "") +
      htmlPrazoPlacar(ed) +
      (ed.fgtsNoSinal && temFgts(ed) ? "<span>Sinal com FGTS: <b>" + esc(F.moeda(F.sinalCom({ valor: ed.valor, linhas: ed.linhas, fgtsNoSinal: true }))) + "</b></span>" : "") + "</div>";
    /* 31/10: sugestão para fechar a conta sem fazer na mão */
    /* 04/11: as travas não deixam fechar — a sugestão aparece em cada linha; um clique aplica (abre os cadeados) */
    if (!bate && ed.sugestao && Object.keys(ed.sugestao).length)
      h += '<div class="dz-linha" style="display:flex;flex-wrap:wrap;gap:6px 10px;align-items:center"><span class="dz-nota">' +
        esc(ed.guiaErro || "As linhas travadas não deixam fechar a conta") + ".</span>" +
        '<button type="button" class="bt bt-mini" data-acao="c-fluxo-sug"' + dis + ' title="Põe em cada linha o valor da sugestão (conta do simulador) e solta os cadeados">Aplicar sugestão</button></div>';
    else if (!bate && ed.guiaErro) h += '<div class="dz-nota">' + esc(ed.guiaErro) + ".</div>";
    if (!bate) h += '<div class="dz-linha"><button type="button" class="bt ghost bt-mini" data-acao="c-fluxo-dist"' + dis +
      ' title="Espalha a diferença nas pré-chaves e balões, proporcional ao total de cada">Distribuir ' + esc(F.moeda(Math.abs(dif))) +
      " nas pré-chaves e balões</button></div>";
    /* 07/11: vencimento no passado — um clique leva as linhas para o 1º mês que pode (mesmo dia; o total não muda) */
    /* 07/11: duas parcelas pré-chaves no mesmo mês ou depois de out/2028 — um clique encaixa as partes (o total de cada uma não muda) */
    /* 08/11: reserva paga / sinal / FGTS diferentes dos da proposta (fluxo gravado antes da reserva ser paga) — um clique traz */
    if (r.erros.some(function (x) { return /não mudam — ficam como na proposta|não pode ficar abaixo do/.test(x); }))
      h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-fluxo-alinhar"' + dis +
        ' title="Traz da proposta a reserva paga, o sinal, o FGTS e o subsídio; a diferença vai para as pré-chaves e os balões">Trazer reserva e sinal da proposta</button></div>';
    if (r.erros.some(function (x) { return /uma por mês|as parcelas terminam em outubro\/2028|pré-chaves sem parcela em/.test(x); }))
      h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-fluxo-encaixar"' + dis +
        ' title="Cada parte da pré-chaves termina antes da próxima e até novembro/2028; o total da linha não muda">Encaixar as pré-chaves</button></div>';
    if (r.erros.some(function (x) { return /use Corrigir datas/.test(x); }))
      h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-fluxo-datas"' + dis +
        ' title="Leva cada parcela que venceria no passado para o 1º mês que pode, no mesmo dia, e o sinal para os prazos em ordem (ato, 30, 60 e 90 dias); o total da linha não muda">Corrigir datas</button></div>';
    var faltas = r.erros.filter(function (x) { return !/^(Faltam|Sobram) /.test(x) && errosBem.indexOf(x) < 0; });
    if (!motivoOk) faltas.push("Falta o motivo" + (mudouPreco ? " (e o motivo da mudança no valor da casa)" : ""));
    if (faltas.length) h += '<ul class="dz-msg">' + faltas.slice(0, 6).map(function (x) { return "<li>" + esc(x) + "</li>"; }).join("") + "</ul>";
    if (r.avisos.length) h += '<div class="dz-aviso">' + r.avisos.map(esc).join("; ") + ".</div>";
    if (errosBem.length) h += '<div class="dz-nota">Ao salvar, o portal pede os dados do bem da permuta.</div>';
    if (ed.simulado) h += '<div class="dz-aviso">Do fluxo da proposta. Ao salvar, a venda também muda: ' + ed.simulado.muda.map(function (m) {
      return "<b>" + esc(m.nome) + "</b> de " + esc(F.moeda(m.de)) + " para " + esc(F.moeda(m.para)); }).join("; ") + ".</div>";
    if (ed.erroSalvar) h += '<div class="dz-aviso" role="alert">Não salvou: ' + esc(ed.erroSalvar) + "</div>";
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="c-fluxo-salvar"' + ((dis || !ok) ? " disabled" : "") + ">" +
      (bate ? "Salvar fluxo" : (dif > 0 ? "Faltam " : "Sobram ") + esc(F.moeda(Math.abs(dif)))) + "</button></div>";
    return h;
  }
  /* 31/10: prazo diferente da proposta — o prazo novo e a comissão pela regra (5% / 4,75% / 4,5%) */
  var PCT_PRAZO = { 24: 0.05, 36: 0.0475, 48: 0.045 };
  function htmlPrazoPlacar(ed) {
    var F = FL(), p = F.prazoDasLinhas(ed.linhas), pp = ed.padrao ? F.prazoDasLinhas(ed.padrao.linhas || []) : null;
    if (p === null || pp === null || p === pp || ed.semComissao) return "";
    return "<span>Prazo: <b>" + p + "x</b> (proposta " + pp + "x) · comissão pela regra: <b>" + String(PCT_PRAZO[p] * 100).replace(".", ",") + "% = " +
      esc(F.moeda(Math.round(ed.valor * PCT_PRAZO[p] * 100) / 100)) + "</b></span>";
  }
  function dataHoraBR(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(String(iso || ""));
    if (!m) return "";
    try { return new Date(iso).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" }); }
    catch (e) { return m[3] + "/" + m[2] + " " + m[4] + ":" + m[5]; }
  }

  var MSG_MC = {
    MC_NAO_CONFIGURADO: "O lançamento no Mais Controle não está configurado neste ambiente.",
    MC_JA_LANCADA: "Esta venda já foi lançada no Mais Controle.",
    MC_PROCESSANDO: "O robô ainda está processando — aguarde e clique em Atualizar.",
    MC_SEM_PREVIA: "Veja a prévia primeiro: o lançamento só é liberado com PRÉVIA OK.",
    MC_DISPARO_FALHOU: "Não consegui acionar o robô do Mais Controle — tente de novo.",
    /* 03/11: Anexar contrato / Enviar ZIP (AnexosMC.gs) */
    MC_SEM_VENDA: "A venda ainda não foi lançada no Mais Controle — não há onde anexar o contrato.",
    MC_SEM_ZIP: "Ainda não há ZIP dos documentos assinados nesta venda (ele é montado quando todos assinam).",
    SEM_PERMISSAO_LANCAR: "Só o perfil ADM ou MASTER lança a comissão. Você pode ver a prévia.",
    PARCELAS_INVALIDAS: "Parcelas inválidas: confira valores (maiores que zero), datas e no máximo 6 parcelas.",
    FAVORECIDO_INVALIDO: "O favorecido escolhido não é válido — escolha de novo e peça a prévia.",
    COLUNA_FALTANDO: "A base de vendas não tem a coluna MC - COMISSÃO.",
    SEM_VENDA_ID: "A venda ainda não está no Mais Controle — lance a venda primeiro.",
    MC_ANEXOS_SEM_FILA: "O robô do servidor não está configurado neste ambiente — anexe à mão no Mais Controle.",
    /* 07/12/2026: Cadastrar chave Pix do corretor (ComissaoMC.gs, mcComissaoPix) */
    SEM_PERMISSAO_PIX: "Só ADM, MASTER ou o gestor comercial cadastra a chave Pix do corretor.",
    PIX_TIPO_INVALIDO: "Escolha o tipo da chave Pix.",
    PIX_CPF_INVALIDO: "A chave CPF não é um CPF válido — confira os números.",
    PIX_CNPJ_INVALIDO: "A chave CNPJ não é um CNPJ válido — confira os números.",
    PIX_CELULAR_INVALIDO: "Celular inválido: DDD + número (ex.: 62 99999-0000).",
    PIX_EMAIL_INVALIDO: "E-mail da chave Pix inválido.",
    PIX_ALEATORIA_INVALIDA: "Chave aleatória inválida (são 32 letras/números, com ou sem hífens).",
    DOCUMENTO_INVALIDO: "O CPF/CNPJ do corretor não é válido — confira os números.",
    DOCUMENTO_FALTANDO: "Informe o CPF ou CNPJ do corretor (o cadastro de corretores ainda não tem).",
    DOCUMENTO_DIVERGE: "O CPF/CNPJ digitado é diferente do que está no cadastro de corretores — nada foi gravado. Deixe o campo em branco ou corrija o cadastro.",
    CORRETOR_DUPLICADO: "O corretor tem cadastro duplicado em CORRETORES – CONTRATO — deixe uma linha só.",
    CORRETOR_NA_VENDA_FALTANDO: "A venda não tem CORRETOR preenchido.",
    SO_CONDOMINIO: "Só para venda do condomínio."
  };
  function mensagemMC(r) {
    var e = String((r && r.erro) || "");
    return MSG_MC[e] || mensagemDeErro(e);
  }
  var MC_URL_VENDA = "https://acessar.maiscontroleerp.com.br/#/readjustment-sale/edit/";
  /* Situação do robô em {titulo, itens:[{texto, sub}]}. Texto novo (venda/mc/lancar.py): uma linha por
   * tópico, a 1ª é o cabeçalho e "- " marca o detalhe das parcelas. Texto antigo, numa linha só
   * ("CRIADA no Mais Controle (venda X) — a; b"), vira cabeçalho + tópicos separados por "; ".
   * Os carimbos internos [t=…] e [#…] não aparecem. */
  function topicosMC(situacao) {
    var s = String(situacao || "").replace(/\s*\[t=\d+\]/g, "").replace(/\s*\[#[0-9a-f]{8}\]/g, "").trim();
    var linhas = s.split(/\r?\n/).map(function (l) { return l.trim(); }).filter(function (l) { return l; });
    if (linhas.length > 1) {
      return { titulo: linhas[0], itens: linhas.slice(1).map(function (l) {
        return /^- /.test(l) ? { texto: l.slice(2), sub: true } : { texto: l, sub: false };
      }) };
    }
    var m = /^((?:BLOQUEADO:.*?— )?(?:PR[ÉE]VIA OK|CRIADA|J[ÁA] LAN[ÇC]ADA)[^—]*?) — (.+)$/.exec(s);
    if (m) return { titulo: m[1], itens: m[2].split(/;\s*/).filter(function (x) { return x; }).map(function (x) { return { texto: x, sub: false }; }) };
    return { titulo: s, itens: [] };
  }
  /* e = {situacao, vendaId}; u = {ocupado, msg, testes} */
  /* "<rótulo>: pedido ao robô em dd/mm hh:mm" com mais de 10 minutos (o robô já devia ter respondido) */
  function pedidoParado(situacao, rotulo, agora) {
    var r = String(rotulo).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");   /* rótulo literal, ex.: "Contratos (ZIP)" */
    var m = new RegExp("(^|\\n)" + r + ": pedido ao rob[ôo] em (\\d{2})/(\\d{2}) (\\d{2}):(\\d{2})", "i").exec(String(situacao || ""));
    if (!m) return false;
    var hoje = agora ? new Date(agora) : new Date();
    var quando = new Date(hoje.getFullYear(), Number(m[3]) - 1, Number(m[2]), Number(m[4]), Number(m[5]));
    if (quando > hoje) quando.setFullYear(quando.getFullYear() - 1);   /* virada de ano */
    return hoje - quando > 10 * 60 * 1000;
  }
  /* ---- 24/11/2026: bloco "Comissão do corretor" (só condomínio, com venda no Mais Controle; ComissaoMC.gs) ---- */
  function comCent(x) { return Math.round((typeof x === "number" ? x : lerNumBR(x)) * 100); }   /* centavos inteiros: nada de somar ponto flutuante */
  function comReais(c) { return "R$ " + numBR(c / 100); }
  function comValorTxt(c) { return Math.floor(c / 100) + "." + ("0" + (c % 100)).slice(-2); }
  function comDataValida(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || "")); if (!m) return false;
    var t = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
    return t.getUTCFullYear() === +m[1] && t.getUTCMonth() === +m[2] - 1 && t.getUTCDate() === +m[3];
  }
  function comSomaDias(iso, d) {
    if (!comDataValida(iso)) return "";
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
    return new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + d)).toISOString().slice(0, 10);
  }
  /* {modo, n, total, hoje, valores, datas, saldo} -> {ok, texto "V@D;V@D", erro, valores, datas, soma}.
   * Sem `valores`, reparte `total` em n partes iguais (o resto de centavos na última); sem `datas`, de 30 em 30 dias. */
  function parcelasDoForm(o) {
    o = o || {};
    var vista = o.modo !== "parcelado", hoje = o.hoje || hojeFluxo();
    var vals = Array.isArray(o.valores) && o.valores.length ? o.valores : null;
    var n = vista ? 1 : (vals ? vals.length : Number(o.n) || 0);
    var falha = function (erro) { return { ok: false, texto: "", erro: erro, valores: [], datas: [], soma: 0 }; };
    if (!vista && (n < 2 || n > 6)) return falha("Parcelado vai de 2 a 6 parcelas.");
    var cent = [], i;
    if (vals) { for (i = 0; i < n; i++) cent.push(comCent(vals[i])); }
    else {
      var total = comCent(o.total);
      if (!(total > 0)) return falha("Informe o valor da comissão.");
      var base = Math.floor(total / n);
      for (i = 0; i < n; i++) cent.push(i < n - 1 ? base : total - base * (n - 1));
    }
    var datas = [], soma = 0;
    for (i = 0; i < n; i++) {
      if (!(cent[i] > 0)) return falha("Cada parcela precisa ter valor maior que zero.");
      var d = Array.isArray(o.datas) && i < o.datas.length ? String(o.datas[i] || "") : comSomaDias(hoje, vista ? 0 : 30 * i);
      if (!comDataValida(d)) return falha("Preencha o vencimento de todas as parcelas.");
      if (o.hoje && (d < comSomaDias(o.hoje, -30) || d > comSomaDias(o.hoje, 400))) return falha("Vencimento fora do prazo (de 30 dias atrás até 400 dias à frente).");
      datas.push(d); soma += cent[i];
    }
    var r = { ok: true, texto: cent.map(function (c, k) { return comValorTxt(c) + "@" + datas[k]; }).join(";"), erro: "",
              valores: cent.map(function (c) { return c / 100; }), datas: datas, soma: soma / 100 };
    if (o.saldo !== undefined && o.saldo !== null && soma > comCent(o.saldo))
      return { ok: false, texto: "", erro: "A soma (" + comReais(soma) + ") passa do saldo (" + comReais(comCent(o.saldo)) + ").", valores: r.valores, datas: datas, soma: r.soma };
    return r;
  }
  /* linhas "- id | nome | doc | pix" depois de "Candidatos:" (venda/mc/comissao.py::_linhas_candidatos) */
  function comCandidatos(texto) {
    var out = [], dentro = false;
    String(texto || "").split(/\r?\n/).forEach(function (l) {
      l = l.trim();
      if (/^Candidatos:/i.test(l)) { dentro = true; return; }
      if (!dentro) return;
      var m = /^- (.+)$/.exec(l); if (!m) { dentro = false; return; }
      var p = m[1].split(" | ");
      if (p.length >= 4) out.push({ id: p[0].trim(), nome: p[1].trim(), doc: p[2].trim(), pix: p.slice(3).join(" | ").trim() });
    });
    return out;
  }
  function comSemCandidatos(texto) {
    var dentro = false;
    return String(texto || "").split(/\r?\n/).filter(function (l) {
      var t = l.trim();
      if (/^Candidatos:/i.test(t)) { dentro = true; return false; }
      if (dentro && /^- /.test(t)) return false;
      dentro = false; return true;
    }).join("\n");
  }
  function comFavorecidoDoTexto(texto) {   /* "Favorecido: nome | doc" da prévia OK -> id do candidato (só se for único) */
    var m = /^Favorecido: (.+?) \| (.+)$/m.exec(String(texto || "")); if (!m) return { nome: "", id: "" };
    var ach = comCandidatos(texto).filter(function (c) { return c.nome === m[1].trim() && c.doc === m[2].trim(); });
    return { nome: m[1].trim(), id: ach.length === 1 ? ach[0].id : "" };
  }
  /* 25/11/2026: "Parcelas: 1/2 R$ 8.750,00 em 25/11/2026; 2/2 ..." (venda/mc/comissao.py::_parcelas_txt) -> {texto "V@D;V@D", valores, datas, n} ou null */
  function comParcelasDaPrevia(texto) {
    var m = /^Parcelas: (.+)$/m.exec(String(texto || "")); if (!m) return null;
    var partes = m[1].trim().split("; "), cent = [], datas = [];
    for (var i = 0; i < partes.length; i++) {
      var p = /^(\d+)\/(\d+) R\$ (\d{1,3}(?:\.\d{3})*,\d{2}) em (\d{2})\/(\d{2})\/(\d{4})$/.exec(partes[i].trim());
      if (!p || Number(p[1]) !== i + 1 || Number(p[2]) !== partes.length) return null;
      var iso = p[6] + "-" + p[5] + "-" + p[4];
      if (!comDataValida(iso)) return null;
      var c = comCent(p[3]); if (!(c > 0)) return null;
      cent.push(c); datas.push(iso);
    }
    if (cent.length < 1 || cent.length > 6) return null;
    return { texto: cent.map(function (c, k) { return comValorTxt(c) + "@" + datas[k]; }).join(";"),
             valores: cent.map(function (c) { return c / 100; }), datas: datas, n: cent.length };
  }
  /* valores e datas que a tela mostra: o que a pessoa digitou (se ainda vale) ou o padrão; ui = {modo, n, valores, datas, ...} */
  /* 25/11: estado inicial do formulário SEM modo/n — vazio = "intocado", e o comForm usa à vista (ou 2 parcelas) por padrão.
     Com modo/n preenchidos aqui, a página recarregada nunca mostrava as parcelas da prévia (achado na prova do teste). */
  function novoUiCom(adm, hoje) { return { adm: !!adm, hoje: hoje }; }
  function comForm(estado, ui) {
    var saldoC = Math.max(0, comCent(Number(estado.comissao) || 0) - comCent(Number(estado.jaLancado) || 0));
    var hoje = ui.hoje || hojeFluxo();
    /* página recarregada com PRÉVIA OK e o formulário ainda intocado: mostra as parcelas da própria prévia */
    var prev = ui.modo == null && ui.valores == null && ui.n == null && /^PR[ÉE]VIA OK/i.test(String(estado.texto || "").split("\n")[0]) ? comParcelasDaPrevia(estado.texto) : null;
    var modo = prev ? (prev.n > 1 ? "parcelado" : "vista") : (ui.modo === "parcelado" ? "parcelado" : "vista");
    var n = prev ? prev.n : (modo === "vista" ? 1 : Math.min(6, Math.max(2, Number(ui.n) || 2)));
    var vals, datas;
    if (prev) { vals = prev.valores.map(function (v) { return numBR(v); }); datas = prev.datas; }
    else if (Array.isArray(ui.valores) && ui.valores.length === n && Array.isArray(ui.datas) && ui.datas.length === n) { vals = ui.valores; datas = ui.datas; }
    else {
      var pad = parcelasDoForm({ modo: modo, n: n, total: saldoC / 100, hoje: hoje });
      vals = pad.valores.map(function (v) { return numBR(v); }); datas = pad.datas;
    }
    return { saldoC: saldoC, modo: modo, n: n, valores: vals, datas: datas,
             res: parcelasDoForm({ modo: modo, valores: vals, datas: datas, saldo: saldoC / 100, hoje: hoje }) };
  }
  function comCalculo(estado, ui) {
    var f = comForm(estado, ui), texto = String(estado.texto || "");
    var previaOk = /^PR[ÉE]VIA OK/i.test(texto.split("\n")[0]);
    var cands = comCandidatos(texto), ft = comFavorecidoDoTexto(texto);
    var favEf = ui.fav !== undefined ? String(ui.fav || "") : ft.id;
    var ocupado = !!ui.ocupado || !!estado.processando;
    var podePrevia = f.saldoC > 0 && !ocupado && !ui.testes && f.res.ok;
    var favPrevia = ft.id || ui.favPrevia || "";
    var favOk = cands.length < 2 || (!!favEf && favEf === favPrevia);
    var pPrev = ((previaOk && comParcelasDaPrevia(texto)) || {}).texto || ui.parcelasPrevia || "";   /* a linha da prévia atual vale mais; a da sessão é reserva */
    var mudou = !!pPrev && f.res.texto !== pPrev;
    var semParcelasPrevia = previaOk && !pPrev;   /* sem saber o que a prévia mostrou, não lança às cegas */
    return { form: f, previaOk: previaOk, cands: cands, favEf: favEf, favNome: ft.nome, ocupado: ocupado, podePrevia: podePrevia,
             podeLancar: podePrevia && previaOk && ui.adm !== false && favOk && !mudou && !semParcelasPrevia, mudou: mudou, semParcelasPrevia: semParcelasPrevia,
             soma: f.res.ok ? "Soma: " + comReais(comCent(f.res.soma)) + " de " + comReais(f.saldoC) + " de saldo"
                            : (f.res.erro || "Confira os valores e as datas.") };
  }
  /* 07/12/2026 (Gustavo): "quando o corretor não tiver cadastro, tem que abrir uma tela pra cadastrar o pix" — a recusa
     do robô por falta de Pix/cadastro abre sozinha o bloco "Cadastrar chave Pix"; fora isso ele fica recolhido. */
  function comPixPreciso(texto) {
    var t = String(texto || "").split("\n")[0];
    return /^RECUSADO/i.test(t) && /Cadastrar chave Pix|não tem chave Pix|não está cadastrado no Mais Controle|não é um CNPJ válido/i.test(t);
  }
  var COM_PIX_TIPOS = [["CPF", "CPF"], ["CNPJ", "CNPJ"], ["CELULAR", "Celular"], ["E-MAIL", "E-mail"], ["ALEATÓRIA", "Chave aleatória"]];
  function htmlComPix(e, u) {
    /* 16/12: a chave pode ser cadastrada com o robô trabalhando (antes os campos ficavam travados no PROCESSANDO) */
    /* 24/12 (Gustavo): o gestor comercial também cadastra (podePix vem do portal); lançar continua só do ADM/MASTER */
    var semPix = u.adm === false && e.podePix !== true;
    var px = u.pix || {}, preciso = comPixPreciso(e.texto), bloq = !!u.ocupado || !!u.testes || semPix;
    var aberto = preciso || !!px.aberto || u.ocupado === "com-pix-salvar";
    var h = '<details class="dz-linha com com-pix"' + (aberto ? " open" : "") + '><summary class="dz-rot" style="cursor:pointer;padding:12px 0;min-height:44px;box-sizing:border-box">' +
      (preciso ? "<b>Cadastrar chave Pix do corretor</b>" : "Cadastrar chave Pix do corretor") + "</summary>";
    h += '<div class="dz-nota com">Grava no cadastro de corretores (CORRETORES – CONTRATO). Ao lançar, o robô cadastra o corretor no Mais Controle' +
      " se ele ainda não existir, ou põe a chave no cadastro de lá se estiver vazio. Chave que já está no Mais Controle não é trocada pelo robô:" +
      " para trocar, mude no cadastro do corretor no Mais Controle (a prévia avisa quando as duas forem diferentes).</div>";
    if (semPix) h += '<div class="dz-nota com">Só ADM, MASTER ou o gestor comercial cadastra a chave Pix.</div>';
    h += '<div class="dz-linha com com-pix-c"><label class="dz-rot" for="com-pix-tipo">Tipo da chave</label><select id="com-pix-tipo" data-com="pix-tipo"' + (bloq ? " disabled" : "") + ">" +
      COM_PIX_TIPOS.map(function (o) { return '<option value="' + o[0] + '"' + ((px.tipo || "CPF") === o[0] ? " selected" : "") + ">" + o[1] + "</option>"; }).join("") + "</select></div>";
    h += '<div class="dz-linha com com-pix-c"><label class="dz-rot" for="com-pix-chave">Chave Pix</label><input id="com-pix-chave" type="text" maxlength="80" autocomplete="off" data-com="pix-chave" value="' +
      esc(px.chave || "") + '"' + (bloq ? " disabled" : "") + "></div>";
    h += '<div class="dz-linha com com-pix-c"><label class="dz-rot" for="com-pix-doc">CPF ou CNPJ do corretor <small>(se o cadastro de corretores ainda não tiver)</small></label><input id="com-pix-doc" type="text" inputmode="numeric" maxlength="20" autocomplete="off" data-com="pix-doc" value="' +
      esc(px.doc || "") + '"' + (bloq ? " disabled" : "") + "></div>";
    h += '<div class="dz-linha com"><button type="button" class="bt bt-mini" data-acao="com-pix-salvar"' + (bloq || !String(px.chave || "").trim() ? " disabled" : "") + ">" +
      (u.ocupado === "com-pix-salvar" ? "salvando…" : "Salvar chave e ver prévia") + "</button></div>";
    return h + "</details>";
  }
  /* e = {comissao, jaLancado, texto, corretor, processando} (mcComissaoEstado) ou null; u = {adm, testes, ocupado, msg, modo, n, valores, datas, fav, ...} */
  function htmlComissao(e, u) {
    u = u || {};
    var h = '<div class="grp">Comissão do corretor</div>';
    if (!e) return h + '<div class="vazio">' + esc(u.msg || "carregando…") + "</div>";
    var com = Number(e.comissao) || 0;
    if (!(com > 0)) return h + '<div class="vazio">Sem comissão a lançar nesta venda (venda direta ou sem corretor).</div>';
    var c = comCalculo(e, u), f = c.form, dis = function (x) { return x ? " disabled" : ""; };
    h += '<div class="dz-linha com"><span class="dz-rot">Comissão: <b>' + esc(comReais(comCent(com))) + "</b> · Já lançado: <b>" + esc(comReais(comCent(Number(e.jaLancado) || 0))) +
      "</b> · Saldo: <b>" + esc(comReais(f.saldoC)) + "</b></span></div>";
    if (e.corretor) h += '<div class="dz-linha com"><span class="dz-rot">Corretor: ' + esc(e.corretor) + (e.imobiliaria ? " · " + esc(e.imobiliaria) : "") + "</span></div>";
    var tp = topicosMC(comSemCandidatos(e.texto || "").replace(/\s*\[t=\d+\]/g, ""));
    h += '<div class="dz-linha com"><span class="dz-rot">Situação: <b>' + esc(tp.titulo || "ainda sem prévia") + "</b></span></div>";
    if (tp.itens.length) h += '<ul class="mc-topicos">' + tp.itens.map(function (it) { return "<li" + (it.sub ? ' class="mc-sub"' : "") + ">" + esc(it.texto) + "</li>"; }).join("") + "</ul>";
    if (c.cands.length) {
      h += '<div class="dz-linha com com-cands"><span class="dz-rot">Quem recebe (escolha um e peça a prévia de novo):</span>';
      c.cands.forEach(function (k) {
        var pix = /^sem pix$/i.test(k.pix) ? "sem Pix" : (/^pix/i.test(k.pix) ? k.pix : "Pix " + k.pix);
        h += '<label class="com-cand"><input type="radio" data-com="fav" name="com-fav" value="' + esc(k.id) + '"' + (c.favEf === k.id ? " checked" : "") + dis(c.ocupado || u.testes) + "> " +
          esc(k.nome) + " · " + esc(k.doc) + " · " + esc(pix) + "</label>";
      });
      h += "</div>";
    }
    if (e.processando) h += '<div class="dz-linha com"><b>o robô está trabalhando… (1 a 3 minutos)</b></div>';
    if (f.saldoC > 0) h += htmlComPix(e, u);
    if (f.saldoC > 0) {
      var bloq = c.ocupado || u.testes;
      h += '<div class="dz-linha com"><label class="com-op"><input type="radio" name="com-modo" data-com="modo" value="vista"' + (f.modo === "vista" ? " checked" : "") + dis(bloq) + "> À vista</label>" +
        '<label class="com-op"><input type="radio" name="com-modo" data-com="modo" value="parcelado"' + (f.modo === "parcelado" ? " checked" : "") + dis(bloq) + "> Parcelado</label>";
      if (f.modo === "parcelado") {
        h += '<label class="com-op">Parcelas <select data-com="n"' + dis(bloq) + ">";
        for (var k = 2; k <= 6; k++) h += '<option value="' + k + '"' + (f.n === k ? " selected" : "") + ">" + k + "</option>";
        h += "</select></label>";
      }
      h += "</div>";
      for (var i = 0; i < f.n; i++) {
        h += '<div class="dz-linha com com-p"><span class="dz-rot">' + (f.n > 1 ? "Parcela " + (i + 1) + "/" + f.n : "Valor e vencimento") + "</span>" +
          '<input type="text" inputmode="decimal" data-com="v" data-i="' + i + '" value="' + esc(f.valores[i]) + '" aria-label="Valor da parcela ' + (i + 1) + '"' + dis(bloq) + ">" +
          '<input type="date" data-com="d" data-i="' + i + '" value="' + esc(f.datas[i]) + '" aria-label="Vencimento da parcela ' + (i + 1) + '"' + dis(bloq) + "></div>";
      }
      h += '<div class="dz-linha com"><span class="dz-rot com-soma">' + esc(c.soma) + "</span></div>";
      if (c.mudou) h += '<div class="dz-nota com">Valores ou datas mudaram depois da prévia: peça a prévia de novo.</div>';
      else if (c.semParcelasPrevia) h += '<div class="dz-nota com">Não dá para conferir as parcelas da prévia: peça a prévia de novo.</div>';
      if (u.adm === false) h += '<div class="dz-nota com">Só perfil ADM ou MASTER lança a comissão; você pode ver a prévia.</div>';
      h += '<div class="dz-linha com"><button type="button" class="bt ghost bt-mini" data-acao="com-previa"' + dis(!c.podePrevia) + ">Ver prévia</button> " +
        '<button type="button" class="bt bt-mini" data-acao="com-lancar"' + dis(!c.podeLancar) + ">Lançar comissão</button> ";
    } else {
      h += '<div class="dz-linha com"><span class="dz-rot">Comissão já lançada por inteiro.</span></div><div class="dz-linha com">';
    }
    h += '<button type="button" class="bt ghost bt-mini" data-acao="com-atualizar"' + dis(u.ocupado) + ">Atualizar</button></div>";
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    return h;
  }

  function htmlMC(e, u) {
    /* PROCESSANDO com mais de 15 min (carimbo [t=ms]) = o robô não respondeu: libera pedir de novo */
    var tProc = e && /\[t=(\d+)\]/.exec(e.situacao || "");
    var testes = !!u.testes, processando = !!(e && /^PROCESSANDO/.test(e.situacao || "") &&
      !(tProc && (u.agora || Date.now()) - Number(tProc[1]) > 15 * 60 * 1000));
    var ocupado = !!u.ocupado || processando;
    var h = '<div class="grp">Mais Controle</div>';
    if (!e) return h + '<div class="vazio">' + esc(u.msg || "carregando…") + "</div>";
    var sit = (e.situacao || "ainda não lançada").replace(/\s*\[t=\d+\]/, "");
    var tp = topicosMC(sit);
    /* o id da venda já aparece na linha de baixo (e no link): não repete entre parênteses (pedido do dono, 08/10) */
    var tituloMC = String(tp.titulo || "").replace(/\s*\(venda [0-9a-f-]{8,}\)/i, "");
    h += '<div class="dz-linha"><span class="dz-rot">Situação: <b>' + esc(tituloMC) + "</b></span></div>";
    if (tp.itens.length) {
      h += '<ul class="mc-topicos">' + tp.itens.map(function (it) {
        return "<li" + (it.sub ? ' class="mc-sub"' : "") + ">" + esc(it.texto) + "</li>";
      }).join("") + "</ul>";
    }
    if (e.vendaId) {
      h += '<div class="dz-linha"><span class="dz-rot">Venda no Mais Controle: ' + esc(e.vendaId) + "</span>" +
        '<a class="mc-abrir" href="' + esc(MC_URL_VENDA + encodeURIComponent(String(e.vendaId).trim())) +
        '" target="_blank" rel="noopener noreferrer">Abrir no Mais Controle</a></div>';
    }
    if (processando) h += '<div class="dz-linha"><b>o robô está trabalhando… (1 a 3 minutos)</b></div>';
    var liberaLancar = /^PR[ÉE]VIA OK/i.test(sit) && !e.vendaId;
    var d = function (x) { return (x || testes) ? " disabled" : ""; };
    h += '<div class="dz-linha">';
    if (!e.vendaId) h += '<button type="button" class="bt ghost bt-mini" data-acao="mc-previa"' + d(ocupado) + ">Ver prévia</button> ";
    if (!e.vendaId) h += '<button type="button" class="bt bt-mini" data-acao="mc-lancar"' + d(ocupado || !liberaLancar) + ">Lançar no Mais Controle</button> ";
    /* 03/11: o contrato não entrou no recebimento (venda criada antes do PDF assinado) ou o ZIP não foi para o Orçamento:
       o botão pede de novo ao robô do servidor (ele não repete o que já está lá) */
    var linhasSit = String(e.situacao || "");
    /* 03/11 (casa 31): pedido recusado pelo robô (código antigo) não muda a situação — "pedido ao robô em dd/mm hh:mm"
       há mais de 10 minutos também libera o botão de novo */
    if (e.vendaId && (/(^|\n)Contrato: n[ãa]o (anexado|pedido)/i.test(linhasSit) || pedidoParado(linhasSit, "Contrato")))
      h += '<button type="button" class="bt bt-mini" data-acao="mc-anexar"' + d(ocupado) + ">Anexar contrato no Mais Controle</button> ";
    else if (/(^|\n)Contratos \(ZIP\): (n[ãa]o (enviado|gerado|guardado)|.*N[ÃA]O pedido)/i.test(linhasSit) || pedidoParado(linhasSit, "Contratos (ZIP)"))
      h += '<button type="button" class="bt bt-mini" data-acao="mc-anexar-zip"' + d(ocupado) + ">Enviar ZIP ao Mais Controle</button> ";
    h += '<button type="button" class="bt ghost bt-mini" data-acao="mc-atualizar"' + (u.ocupado ? " disabled" : "") + ">Atualizar</button></div>";
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    if (u.condominio) {   /* 24/11: só a linha do condomínio; casa de rua não chama (SO_CONDOMINIO no servidor) */
      var cm = u.comissao || {};
      h += e.vendaId ? htmlComissao(cm.estado || null, Object.assign({}, cm.ui, { testes: testes, msg: cm.msg }))
        : '<div class="grp">Comissão do corretor</div><div class="vazio">A comissão só é lançada depois que a venda estiver no Mais Controle.</div>';
    }
    return h;
  }

  /* ---- entrega 14: bloco "Recebimentos" (Sinal, Entrada, Financiamento; 05/11/2026: + FGTS, outros, vários pagamentos,
   * valor esperado editável, contrato de financiamento e a situação no Mais Controle) ----
   * e = { itens: [{ id, rotulo, esperado, editavel, modo ("lista"|"antigo"|""), pagamentos: [{id, data, valor, por, arquivo, mc}],
   *       soma, falta, situacao, data, comprovantes, por, confirmado, erro?, aviso?, mc? }], outros: [mesmo formato],
   *       outrosColuna, contratoFin: {coluna, arquivos}, vendaLancada, filaLigada, mc: {situacao, texto, em}, emailConfigurado };
   * u = { ocupado: id|null, msg, testes, rascunho: { id: data }, valores: { id: valor }, esperados: { id: valor }, editando: id,
   *       novo: { rotulo, valor }, arquivos: { id: File } (FIN = contrato de financiamento), finMsg }. */
  var MSG_REC = {
    COMPROVANTE_OBRIGATORIO: "Escolha o comprovante (foto ou PDF) antes de confirmar.",
    VALOR_CALCULADO: "O valor esperado do financiamento vem do contrato (valor menos sinal, entrada e FGTS) — mude no contrato, não aqui.",
    DATA_INVALIDA: "Data do recebimento inválida (não pode ser depois de hoje).",
    ITEM_INVALIDO: "Item de recebimento desconhecido — recarregue a página.",
    SO_CASA: "Recebimentos só existem na casa da VENDAS.",
    RECEBIDO_NO_MC: "Este item já está recebido no Mais Controle.",
    RECEBIMENTO_OCUPADO: "Outro recebimento está sendo salvo — tente de novo em instantes.",
    SEM_PERMISSAO_TESTES: "O perfil TESTES só consulta; não confirma recebimento.",
    ACAO_DESCONHECIDA: "Os recebimentos ainda não foram ligados neste ambiente (falta atualizar o PORTAL-VENDA).",
    VALOR_INVALIDO: "Informe o valor recebido (ex.: 3.000,00).",
    PAGAMENTO_NAO_ENCONTRADO: "Esse pagamento não existe mais — recarregue a página.",
    JA_BAIXADO_NO_MC: "Esse pagamento já foi baixado no Mais Controle: corrija lá primeiro (o portal não desfaz a baixa).",
    ROTULO_INVALIDO: "Dê um nome ao recebimento (de 2 a 40 letras).",
    OUTROS_DEMAIS: "Já são 10 recebimentos extras nesta casa — use um dos que existem.",
    SO_COM_LISTA: "Este item ainda está no jeito antigo (sem a coluna de pagamentos) — confirme de novo para corrigir.",
    MC_SEM_VENDA: "A venda ainda não está no Mais Controle: lance a venda antes.",
    FILA_NAO_CONFIGURADA: "O robô do servidor não está ligado neste ambiente (DB_FILA_ROBO).",
    MC_DISPARO_FALHOU: "Não consegui pôr o pedido na fila do servidor — tente de novo.",
    SEM_ARQUIVO: "Escolha o contrato de financiamento (PDF ou foto)."
  };
  var MC_PEDIDO = {
    NA_FILA: " O robô vai conferir no Mais Controle em instantes.",
    NA_FILA_SEM_SINAL: " O pedido ao Mais Controle está na fila, mas o servidor não está dando sinal.",
    SEM_VENDA: " A venda ainda não está no Mais Controle: a baixa sai depois do lançamento.",
    NA_FILA_SINAL: " A venda não estava no Mais Controle: o robô vai cadastrar o cliente e lançar a venda só com o sinal (a baixa fica para fazer no Mais Controle).",
    NA_FILA_SINAL_SEM_SINAL: " O pedido para lançar o sinal no Mais Controle está na fila, mas o servidor não está dando sinal.",
    FILA_NAO_CONFIGURADA: "",
    FILA_FALHOU: " Não consegui pedir a baixa no Mais Controle — use “Conferir no Mais Controle”."
  };
  function dataRec(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
  function moedaRec(n) {
    if (typeof n !== "number" || !isFinite(n)) return "";
    return "R$ " + n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  function numRec(n) { return typeof n === "number" && isFinite(n) ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ""; }
  /* rotulo = o item confirmado (mensagem de sucesso) */
  function mensagemRec(r, rotulo) {
    r = r || {};
    var e = String(r.erro || "");
    if (!e) {
      var feito = "Recebimento" + (rotulo ? " do " + rotulo : "") + " confirmado", mc = MC_PEDIDO[r.mcPedido] || "";
      if (r.aviso === "EMAIL_NAO_CONFIGURADO") return feito + ", mas o e-mail de aviso não está configurado (RECEBIMENTO_EMAILS) — avise o administrador." + mc;
      if (r.aviso === "EMAIL_FALHOU") return feito + ", mas o e-mail de aviso não saiu — avise o administrador." + mc;
      return feito + (r.emails ? " — e-mail de aviso enviado." : ".") + mc;
    }
    if (e === "GRAVACAO_FALHOU" && r.arquivoGuardado) return "O comprovante foi guardado, mas a data não — confirme de novo.";
    return MSG_REC[e] || mensagemDeErro(e);
  }
  /* situação do robô (por item ou por pagamento): "baixado no Mais Controle", "prévia: …", "recusado: …" */
  var MC_SIT = { BAIXADO: "baixado no Mais Controle", PREVIA: "prévia", AGUARDANDO: "aguardando", PENDENTE: "aguardando",
                 RECUSADO: "recusado", ERRO: "erro", ALTERADO: "alterado no Mais Controle", OK: "conferido no Mais Controle",
                 SEM_PARCELA: "sem parcela no Mais Controle", PROCESSANDO: "robô trabalhando…" };
  function textoMC(x) {
    if (!x || !x.situacao) return "";
    var s = MC_SIT[x.situacao] || String(x.situacao).toLowerCase(), t = String(x.texto || "");
    if (!t || x.situacao === "OK" || x.situacao === "PENDENTE") return s;
    return x.situacao === "BAIXADO" || x.situacao === "ALTERADO" ? t : s + ": " + t;
  }
  function linhaSituacaoRec(it) {
    var pags = it.pagamentos || [];
    if (it.modo !== "lista" || pags.length <= 1) {
      if (it.confirmado) return '<span class="rec-ok">✓ Recebido em ' + esc(dataRec(it.data)) + "</span>" + (it.por ? " por " + esc(it.por) : "") +
        " · " + (it.comprovantes ? it.comprovantes + (it.comprovantes === 1 ? " comprovante" : " comprovantes") : "sem comprovante");
      if (it.situacao === "PARCIAL") return '<span class="rec-parc">Recebido ' + esc(moedaRec(it.soma)) + " — falta " + esc(moedaRec(it.falta)) + "</span>";
      return '<span class="rec-pend">Aguardando confirmação</span>';
    }
    if (it.situacao === "RECEBIDO") return '<span class="rec-ok">✓ Recebido ' + esc(moedaRec(it.soma)) + " em " + pags.length + " pagamentos</span>";
    if (it.situacao === "SOBRA") return '<span class="rec-sobra">Recebido ' + esc(moedaRec(it.soma)) + " — passa " + esc(moedaRec(-it.falta)) + " do esperado</span>";
    if (it.situacao === "PARCIAL") return '<span class="rec-parc">Recebido ' + esc(moedaRec(it.soma)) + " em " + pags.length + " pagamentos — falta " + esc(moedaRec(it.falta)) + "</span>";
    return '<span class="rec-pend">Aguardando confirmação</span>';
  }
  /* 18/12/2026 (Morais): o Pix gerado na esteira (valor e comprador já digitados) aparece no Sinal; só confirmar e anexar */
  function pixAbertoRec(e) { return ((e && e.pix) || []).filter(function (g) { return !g.recebido_em; })[0] || null; }
  function htmlPixRec(e) {
    var l = (e && e.pix) || []; if (!l.length) return "";
    return '<div class="dz-linha rec-pix"><span class="dz-rot">' + l.slice(0, 3).map(function (g) {
      var quando = g.criado_em ? new Date(g.criado_em).toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" }) : "";
      return "Pix gerado na esteira: <b>" + esc(moedaRec(g.valor)) + "</b>" + (g.comprador ? " · " + esc(g.comprador) : "") + (quando ? " · " + esc(quando) : "") + (g.criado_por ? " por " + esc(g.criado_por) : "") +
        (g.recebido_em ? ' · <span class="rec-ok">✓ recebido' + (g.recebido_data ? " em " + esc(dataRec(g.recebido_data)) : "") + "</span>" : " · aguardando o cliente pagar");
    }).join("<br>") + "</span></div>";
  }
  function htmlItemRec(it, u, dis, e) {
    var id = esc(it.id), esperado = moedaRec(it.esperado), lista = it.modo === "lista", h = "";
    var pixA = it.id === "SINAL" ? pixAbertoRec(e) : null;
    var rasc = u.rascunho || {}, arqs = u.arquivos || {}, vals = u.valores || {}, esps = u.esperados || {};
    /* 23/12 (Morais): já recebido no Mais Controle = aparece recebido e travado (nada para digitar) */
    var noMC = e && e.mcRecebidos && e.mcRecebidos[it.id];
    if (noMC) {
      h += '<div class="dz-linha rec-item"><span class="dz-rot"><b>' + esc(it.rotulo) + "</b></span></div>" +
        '<div class="dz-linha"><span class="dz-rot"><span class="rec-ok">✓ Recebido no Mais Controle' + (noMC.data ? " em " + esc(dataRec(noMC.data)) : "") + " · " +
        esc(moedaRec(noMC.valor)) + '</span> <small class="rec-arq">travado</small></span></div>';
      if ((it.pagamentos || []).length) h += '<ul class="rec-pags">' + it.pagamentos.map(function (p) {
        return "<li><span>" + esc(dataRec(p.data)) + " · " + (typeof p.valor === "number" ? esc(moedaRec(p.valor)) : "valor não informado") +
          (p.por ? " · por " + esc(p.por) : "") + " · " + (p.arquivo ? "com comprovante" : "sem comprovante") + "</span></li>";
      }).join("") + "</ul>";
      return cartaoRec({ id: it.id, confirmado: true }, h);
    }
    h += '<div class="dz-linha rec-item"><span class="dz-rot"><b>' + esc(it.rotulo) + "</b> — valor esperado: " +
      (esperado ? "<b>" + esc(esperado) + "</b>" : "<i>sem valor no contrato</i>") +
      /* 23/11/2026: casa de rua — o financiamento é o saldo do contrato (não o VALOR FINANCIADO do banco) */
      (it.calculado === "INTERMEDIARIA" ? ' <small class="rec-arq">(contrato menos sinal, entrada e FGTS)</small>' : "") + "</span>" +
      (it.editavel && lista ? ' <button type="button" class="bt ghost bt-mini" data-acao="r-editar" data-item="' + id + '"' + dis + ">" +
        (u.editando === it.id ? "Cancelar" : "Mudar valor") + "</button>" : "") + "</div>";
    if (u.editando === it.id) {
      var ve = it.id in esps ? esps[it.id] : numRec(it.esperado);
      h += '<div class="dz-linha"><label class="dz-campo">Novo valor esperado <input type="text" inputmode="decimal" data-rec-esp="' + id + '" value="' + esc(ve) + '"' + dis + "></label> " +
        '<button type="button" class="bt bt-mini" data-acao="r-valor" data-item="' + id + '"' + dis + ">Salvar valor</button>" +
        (/^(SINAL|FINANCIAMENTO|FGTS)$/.test(it.id) ? ' <small class="rec-arq">o robô acerta a parcela no Mais Controle</small>' : "") + "</div>";
    }
    if (it.id === "SINAL") h += htmlPixRec(e);
    if (it.erro) return cartaoRec(it, h + '<div class="dz-aviso">' + esc(mensagemDeErro(it.erro)) + " — este item não grava até a coluna existir.</div>");
    h += '<div class="dz-linha"><span class="dz-rot">' + linhaSituacaoRec(it) + "</span></div>";
    if (it.mc && textoMC(it.mc)) h += '<div class="dz-linha rec-mc"><span class="dz-rot">Mais Controle: ' + esc(textoMC(it.mc)) + "</span></div>";
    if (lista && (it.pagamentos || []).length) {
      h += '<ul class="rec-pags">';
      it.pagamentos.forEach(function (p) {
        var mc = textoMC(p.mc);
        h += "<li><span>" + esc(dataRec(p.data)) + " · " + (typeof p.valor === "number" ? esc(moedaRec(p.valor)) : "valor não informado") +
          (p.por ? " · por " + esc(p.por) : "") + " · " + (p.arquivo ? "com comprovante" : "sem comprovante") +
          (mc ? ' · <span class="rec-mc-p">' + esc(mc) + "</span>" : "") + "</span>" +
          (p.mc && p.mc.situacao === "BAIXADO" ? "" : ' <button type="button" class="bt ghost bt-mini" data-acao="r-remover" data-item="' + id + '" data-pag="' + esc(p.id) + '"' + dis + ">Tirar</button>") + "</li>";
      });
      h += "</ul>";
    }
    var data = it.id in rasc ? rasc[it.id] : (lista ? "" : (it.data || ""));
    var escolhido = arqs[it.id] && arqs[it.id].name ? ' <small class="rec-arq">escolhido: ' + esc(arqs[it.id].name) + "</small>" : "";
    h += '<div class="dz-linha rec-form"><label class="dz-campo">Data do recebimento <input type="date" data-rec-data="' + id + '" value="' + esc(data) + '"' + dis + "></label> " +
      (lista ? '<label class="dz-campo">Valor recebido <input type="text" inputmode="decimal" data-rec-valor="' + id + '" value="' + esc(vals[it.id] || (pixA && !(it.pagamentos || []).length ? numRec(pixA.valor) : "")) +
        '" placeholder="' + esc(typeof it.falta === "number" && it.falta > 0 ? numRec(it.falta) : "") + '"' + dis + "></label> " : "") +
      (it.aceitaArquivo !== false ? '<label class="dz-campo">Comprovante <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" data-rec-arq="' + id + '"' + dis + "></label>" + escolhido + " " : "") +
      '<button type="button" class="bt bt-mini" data-acao="r-confirmar" data-item="' + id + '"' + dis + ">" +
      (lista ? ((it.pagamentos || []).length ? "Registrar outro pagamento" : "Confirmar recebimento") : (it.confirmado ? "Confirmar de novo (corrigir)" : "Confirmar recebimento")) + "</button>" +
      (u.ocupado === it.id ? " <b>salvando…</b>" : "") + "</div>";
    if (it.aviso) h += '<div class="dz-msg dz-nota">Comprovante: ' + esc(mensagemDeErro(it.aviso)) + "</div>";
    return cartaoRec(it, h);
  }
  /* 26/11/2026 (dono): "recebimentos também, separa em cards" — cada item (Sinal, Entrada, Financiamento, FGTS, outros)
   * num cartão; a borda da esquerda mostra a situação (verde recebido, laranja parcial/aguardando, vermelho passou) */
  function cartaoRec(it, corpo) {
    var st = it.confirmado || it.situacao === "RECEBIDO" ? "ok" : it.situacao === "SOBRA" ? "sobra" : it.situacao === "PARCIAL" ? "parc" : "pend";
    return '<div class="dz-card rec-card rec-card-' + st + '" data-rec-item="' + esc(it.id) + '">' + corpo + "</div>";
  }
  function htmlRecebimentos(e, u) {
    u = u || {};
    var testes = !!u.testes, ocupado = !!u.ocupado;
    var h = '<div class="grp">Recebimentos</div>';
    if (testes) h += '<div class="dz-aviso">Perfil TESTES só consulta.</div>';
    if (!e) return h + '<div class="vazio">' + esc(u.msg || "carregando…") + "</div>";
    var dis = (ocupado || testes) ? " disabled" : "";
    if (typeof VendaAcerto !== "undefined") h += VendaAcerto.html(e, u);   /* 22/12: acerto da casa (venda/acerto-ui.js) */
    (e.itens || []).forEach(function (it) {
      /* 23/12 (Morais): venda sem entrada não mostra o cartão dela */
      if (it.id === "ENTRADA" && !(it.esperado > 0) && !(it.pagamentos || []).length && !(e.mcRecebidos || {}).ENTRADA) return;
      h += htmlItemRec(it, u, dis, e);
    });
    (e.outros || []).forEach(function (it) { h += htmlItemRec(it, u, dis); });
    if (e.outrosColuna) {
      var nv = u.novo || {};
      h += '<div class="dz-card rec-card rec-card-novo"><div class="dz-linha rec-item"><span class="dz-rot"><b>Outro recebimento</b> (ex.: parcela combinada à parte)</span></div>' +
        '<div class="dz-linha rec-form"><label class="dz-campo">Nome <input type="text" maxlength="40" data-rec-novo="rotulo" value="' + esc(nv.rotulo || "") + '"' + dis + "></label> " +
        '<label class="dz-campo">Valor esperado <input type="text" inputmode="decimal" data-rec-novo="valor" value="' + esc(nv.valor || "") + '"' + dis + "></label> " +
        '<button type="button" class="bt ghost bt-mini" data-acao="r-novo"' + dis + ">Acrescentar</button>" + (u.ocupado === "NOVO" ? " <b>salvando…</b>" : "") + "</div></div>";
    }
    /* 23/12 (Morais: "é a mesma que aparece em andamento"): quem já tem a caixa do Andamento não vê um segundo envio aqui */
    if (e.caixaNoAndamento) h += '<div class="dz-msg dz-nota">O contrato da Caixa é enviado na aba Andamento, etapa 3.</div>';
    else if (e.contratoFin && e.contratoFin.coluna) {
      var af = (u.arquivos || {}).FIN, n = e.contratoFin.arquivos || 0;
      h += '<div class="dz-card rec-card rec-card-fin"><div class="dz-linha rec-item"><span class="dz-rot"><b>Contrato de financiamento</b> — ' +
        (n ? n + (n === 1 ? " arquivo guardado" : " arquivos guardados") : "nenhum arquivo") + "</span></div>" +
        '<div class="dz-linha rec-form"><label class="dz-campo">Arquivo <input type="file" accept="image/jpeg,image/png,image/webp,application/pdf" data-rec-arq="FIN"' + dis + "></label>" +
        (af && af.name ? ' <small class="rec-arq">escolhido: ' + esc(af.name) + "</small>" : "") + " " +
        '<button type="button" class="bt bt-mini" data-acao="r-fin"' + dis + ">" + (af || !n ? "Ler e atualizar os valores" : "Ler de novo") + "</button>" +
        (u.ocupado === "FIN" ? " <b>lendo…</b>" : "") + "</div>" +
        '<div class="dz-msg dz-nota">A leitura troca o VALOR FINANCIADO e, se o contrato mostrar, o FGTS e o subsídio; depois o robô acerta as parcelas no Mais Controle.</div>';
      if (u.finMsg) h += '<div class="dz-msg">' + esc(u.finMsg) + "</div>";
      h += "</div>";
    }
    if (e.vendaLancada) {
      var mc = e.mc || {};
      h += '<div class="dz-card rec-card rec-card-mc"><div class="dz-linha rec-item"><span class="dz-rot"><b>Mais Controle</b> — ' +
        esc(mc.situacao ? textoMC(mc) + (mc.em && mc.situacao !== "PROCESSANDO" ? " (" + mc.em + ")" : "") : "ainda não conferido pelo robô") + "</span> " +
        '<button type="button" class="bt ghost bt-mini" data-acao="r-mc"' + ((dis || !e.filaLigada) ? " disabled" : "") + ">Conferir no Mais Controle</button></div>";
      (mc.avisos || []).forEach(function (a) { h += '<div class="dz-msg dz-nota">' + esc(a) + "</div>"; });
      h += "</div>";
    } else if (e.vendaLancada === false) {
      /* 23/12: a casa já tem recebimento no Mais Controle, mas o portal não sabe qual é a venda: o aviso de "não lançada" enganava */
      if (Object.keys(e.mcRecebidos || {}).length) h += '<div class="dz-msg dz-nota">Os recebimentos travados acima vieram do Mais Controle. O portal só lê essa venda, não altera nada nela.</div>';
      else
      h += '<div class="dz-msg dz-nota">A venda ainda não foi lançada no Mais Controle: ao confirmar o sinal, o robô cadastra o cliente e lança a venda só com o sinal.</div>';
      /* 23/11: o que o robô do sinal escreveu (prévia, lançado, recusado), uma linha por tópico */
      if (e.sinalMC) h += '<div class="dz-msg rec-sinal-mc" style="font-weight:400;overflow-wrap:anywhere">' + String(e.sinalMC).split(/\r?\n/).map(esc).join("<br>") + "</div>";
    }
    if (e.emailConfigurado === false) h += '<div class="dz-msg dz-nota">O e-mail de aviso ainda não está configurado: o recebimento grava, mas ninguém é avisado.</div>';
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    return h;
  }

  var exportar = { URL_PORTAL_VENDA: URL_PORTAL_VENDA, DOCS: DOCS, html: html, mensagemDeErro: mensagemDeErro,
                   htmlRecebimentos: htmlRecebimentos, mensagemRec: mensagemRec, textoMC: textoMC,
                   htmlConferencia: htmlConferencia, htmlCorrigir: htmlCorrigir, htmlFinanceiro: htmlFinanceiro,
                   htmlAntecipacao: htmlAntecipacao, htmlAntResultado: htmlAntResultado, mensagemAnt: mensagemAnt, antCalcular: antCalcular,
                   DOCS_IMOVEL: DOCS_IMOVEL, htmlImovel: htmlImovel, dadosImovel: dadosImovel, htmlLoteamento: htmlLoteamento,
                   grupoDoEspaco: grupoDoEspaco,
                   linhaDoc: linhaDoc, htmlLerTodos: htmlLerTodos, resultadosLote: resultadosLote, resumoLote: resumoLote,
                   detalheGravado: detalheGravado, EVENTO_GRAVADO: EVENTO_GRAVADO,
                   detalheCompradores: detalheCompradores, EVENTO_COMPRADORES: EVENTO_COMPRADORES,
                   htmlSoltar: htmlSoltar, pessoasDoEnvio: pessoasDoEnvio, conferirEscolhas: conferirEscolhas,
                   destinosDoEnvio: destinosDoEnvio, resultadoPorEspaco: resultadoPorEspaco,
                   resumo: resumo, escala: escala, tipoAceito: tipoAceito, painelCarregando: painelCarregando,
                   htmlContrato: htmlContrato, htmlPerguntaTipo: htmlPerguntaTipo, resumoCondicoes: resumoCondicoes, htmlCondicoesResumo: htmlCondicoesResumo, htmlContratoLeitura: htmlContratoLeitura, MSG_SO_LEITURA: MSG_SO_LEITURA, htmlReservaContrato: htmlReservaContrato, MSG_RESERVA_VENCIDA: MSG_RESERVA_VENCIDA, etapaContrato: etapaContrato, estadoContrato: estadoContrato, mensagemContrato: mensagemContrato, htmlMC: htmlMC, pedidoParado: pedidoParado, mensagemMC: mensagemMC,
                   topicosMC: topicosMC, htmlComissao: htmlComissao, comPixPreciso: comPixPreciso, parcelasDoForm: parcelasDoForm, comParcelasDaPrevia: comParcelasDaPrevia, comCalculo: comCalculo, novoUiCom: novoUiCom, MC_URL_VENDA: MC_URL_VENDA, htmlTestemunhas: htmlTestemunhas, htmlConjugePR: htmlConjugePR,
                   htmlCampos: htmlCampos, htmlConta: htmlConta, htmlFluxo: htmlFluxo, htmlFluxoVivo: htmlFluxoVivo, htmlFluxoDesconto: htmlFluxoDesconto, htmlFluxoBem: htmlFluxoBem, aplicarCrlv: aplicarCrlv, permutaSemBem: permutaSemBem, guiarEditor: guiarEditor, fxMexeu: fxMexeu, guardarDataAntes: guardarDataAntes, preMexida: preMexida, fluxoDoPdf: fluxoDoPdf, travarLinha: travarLinha, aplicarSugestao: aplicarSugestao, limparGuia: limparGuia, travasAoApagar: travasAoApagar, faltasDoBem: faltasDoBem, campoBem: campoBem, lerNumBR: lerNumBR, contaDoEstado: contaDoEstado, pedidoCampos: pedidoCampos, temDigitado: temDigitado, entradasMexidas: entradasMexidas, htmlIntermediador: htmlIntermediador, decisaoImobiliaria: decisaoImobiliaria, intermediadorDoEstado: intermediadorDoEstado,
                   contaDasEntradas: contaDasEntradas, faltasDaResposta: faltasDaResposta, detalheFluxoGravado: detalheFluxoGravado,
                   htmlFiadores: htmlFiadores, fiadoresDoEstado: fiadoresDoEstado, valoresFiadores: valoresFiadores,
                   rascunhoFia: rascunhoFia, perguntaConjugeFiador2: perguntaConjugeFiador2,
                   comissaoDoEstado: comissaoDoEstado, htmlComissaoCorretor: htmlComissaoCorretor, resumoCreci: resumoCreci, htmlResumoCreci: htmlResumoCreci, pedidoComissao: pedidoComissao,
                   pedidoComissaoRua: pedidoComissaoRua,

                   htmlPerguntaReserva: htmlPerguntaReserva, htmlPreReserva: htmlPreReserva, htmlPreReservaRapida: htmlPreReservaRapida, sugestaoLimitePR: sugestaoLimitePR, mensagemPR: mensagemPR };
  if (typeof module !== "undefined" && module.exports) { module.exports = exportar; return; }

  /* ---------------- navegador ---------------- */
  /* Painel da casa (vendas.html): mesmas margens das outras seções — título .grp com margem de 22px e
   * conteúdo como o .campo (padding 0 22px). No cartão do condomínio (.cd-cardbox) os blocos não têm
   * esse recuo. Os blocos de contrato/assinatura/Mais Controle moram em .vb-blocos (.vb-ass / .vb-mc). */
  var NO_PAINEL = ["#dossie-wrap", "#pn-body .vb-blocos", "#pn-body .vb-ass", "#pn-body .vb-rec", "#pn-body .vb-mc"];
  function emCada(sufixo) { return NO_PAINEL.map(function (b) { return b + sufixo; }).join(","); }
  var CSS = "#dossie-wrap .dz-linha,.vb-blocos .dz-linha{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:6px 0}" +
    ".vb-fx-pdf{cursor:pointer;display:inline-flex;align-items:center;min-height:44px;box-sizing:border-box}" +   /* 25/11: carregar fluxo de PDF (alvo de toque 44 px) */
    "#dossie-wrap .dz-rot,.vb-blocos .dz-rot{flex:1 1 200px}#dossie-wrap .on{outline:2px solid #4cd964}" +
    "#dossie-wrap .dz-aviso,.vb-blocos .dz-aviso{color:#E67E22;margin:6px 0}" +
    "#dossie-wrap .dz-msg,.vb-blocos .dz-msg{margin-top:8px;font-weight:600}" +
    "#dossie-wrap pre,.vb-blocos pre{white-space:pre-wrap;font:inherit;margin:4px 0}" +
    ".vb-blocos ul{margin:4px 0 4px 18px}.vb-blocos ul li{margin:2px 0}" +
    /* 23/12 (dono, iPhone): a data do Safari não encolhe sozinha e cobria o campo ao lado; select não passa da tela */
    ".vb-blocos input[type=date]{-webkit-appearance:none;appearance:none;min-width:0;max-width:100%;box-sizing:border-box}" +
    ".vb-blocos select{max-width:100%;min-width:0}.vb-blocos td>input{min-width:0}" +
    /* 03/11: aba Contrato só leitura (envelope aberto) — faixa e textos quebram no celular */
    ".vb-blocos .dz-so-leitura{padding:8px 10px;border:1px solid #E67E22;border-radius:8px;overflow-wrap:anywhere}" +
    ".vb-blocos .dz-ler li{overflow-wrap:anywhere}.vb-blocos .dz-ler li>span{color:var(--text3,#555)}" +
    /* entrega 13: espaço anexado e ainda não lido; resultado da leitura em lote */
    "#dossie-wrap .dz-novo{color:#B45309;font-weight:700}#dossie-wrap .dz-lote{margin-top:10px}" +
    "#dossie-wrap .dz-res li.dz-erro{color:#C0392B}" +
    "#dossie-wrap .dz-soltar{margin:8px 22px;padding:14px;border:2px dashed var(--border,#b8c4cb);border-radius:10px;text-align:center}" +
    "#dossie-wrap .dz-soltar.dz-off{opacity:.6}#dossie-wrap select{max-width:100%}" +
    /* entrega 12: formulário dos cadastros e conta de recebimento */
    ".vb-blocos input[type=text],.vb-blocos input[type=email],.vb-blocos input[type=number],.vb-blocos select{padding:6px 8px;" +
    "border:1px solid var(--border,#d6dee3);border-radius:6px;font:inherit;max-width:100%;box-sizing:border-box}" +
    ".vb-blocos .dz-linha>input{flex:1 1 220px}.vb-blocos .dz-campo{display:inline-flex;gap:4px;align-items:center;flex-wrap:wrap}" +
    ".vb-blocos .dz-grupo{margin-top:12px}.vb-blocos .dz-nota{font-weight:400;color:var(--text3,#555)}" +
    /* 04/11: Alterar fluxo guiado — translúcido serve no tema claro e no escuro; o texto usa as cores do tema */
    ".vb-blocos tr[data-fx-ajustada]{background:rgba(255,193,7,.14);transition:background .8s}.vb-blocos tr.vb-fx-pisca{background:rgba(255,193,7,.34)}" +
    ".vb-blocos .dz-nota.vb-fx-ok{color:var(--verde,#2a9d5c);font-weight:700}.vb-blocos .dz-nota.vb-fx-sug{font-style:italic}" +
    /* 09/12/2026 (Gustavo: "cabem 23", "fixo — vem da prop", "25/10/20…" cortados): a regra das tabelas da página
       (td sem quebra, corta com reticências) pegava o editor fora do #cd-wrap. Aqui o texto quebra e nada é cortado;
       data e total não partem no meio */
    ".vb-blocos .tbl-fx td{white-space:normal;max-width:none;overflow:visible;text-overflow:clip;vertical-align:top}" +
    ".vb-blocos .tbl-fx td.vb-fx-fim,.vb-blocos .tbl-fx td.vb-fx-tot{white-space:nowrap!important;font-variant-numeric:tabular-nums}" +
    ".vb-blocos .tbl-fx .dz-nota{font-size:12px;line-height:1.25;margin-top:2px}" +
    ".vb-blocos .vb-fx-chk{display:inline-flex;gap:8px;align-items:center;min-height:44px;cursor:pointer}.vb-blocos .vb-fx-chk input{width:20px;height:20px;margin:0}" +
    emCada(">.dz-linha") + "{margin:6px 22px}" + emCada(">.dz-aviso") + "{margin:6px 22px}" +
    emCada(">.dz-msg") + "{margin:8px 22px 0}" + emCada(">pre") + "{margin:4px 22px}" +
    emCada(">ul") + "{margin:4px 22px;padding-left:18px}" +
    ".vb-mc .mc-sub{list-style:circle;margin-left:14px;color:var(--text3,#555)}" +
    /* 28/10 (dono): assinou em verde, pendente em amarelo com ⏳ — também na assinatura do termo de pré-reserva */
    ".vb-ass .ass-ok,.vb-pr-ass .ass-ok{color:#1E8E4E;font-weight:700}.vb-ass .ass-pend,.vb-pr-ass .ass-pend{color:#B7791F;font-weight:700}" +
    ".vb-ass .ass-rec,.vb-pr-ass .ass-rec{color:#C0392B;font-weight:700}.vb-ass .ass-data,.vb-pr-ass .ass-data{color:var(--text3,#555);font-size:12px}" +
    ".vb-mc a.mc-abrir{color:var(--azul,#1d4f63);font-weight:700}" +
    /* 24/11: Comissão do corretor — campos empilham no celular, 16 px e alvo de 44 px */
    ".vb-mc .com-op,.vb-mc .com-cand{display:inline-flex;gap:6px;align-items:center;margin-right:12px;min-height:32px}.vb-mc .com-cand{display:flex;margin-right:0;overflow-wrap:anywhere}" +
    ".vb-mc .com-p{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.vb-mc .com-p input{min-width:0;max-width:100%}.vb-mc .com-p input[data-com=v]{width:130px}" +
    ".vb-mc .com-pix-c{display:flex;flex-wrap:wrap;gap:6px;align-items:center}.vb-mc .com-pix-c input,.vb-mc .com-pix-c select{min-width:0;max-width:100%;flex:1 1 200px}" +
    "@media (max-width:600px){.vb-mc .com input,.vb-mc .com select{font-size:16px;min-height:44px}.vb-mc .com .bt{min-height:44px}.vb-mc .com-cand,.vb-mc .com-op{min-height:44px}.vb-mc .com-p input{flex:1 1 140px}}" +
    /* 08/12/2026 (Gustavo): caixas do corretor (CRECI, CPF/CNPJ, E-MAIL, "paga por", Salvar) com 16 px e alvo de 44 px no celular.
       Só CSS por atributo: o HTML do bloco não muda (ids, data-campo e textos ficam como estão) */
    emCada(' [data-campo^="corretor"]') + "," + emCada(" [data-com-pagapor]") + "," + emCada(' [data-acao="c-com-rua-salvar"]') +
    "{font-size:16px;min-height:44px}" +
    /* 01/11 (plano 23 A): Documentos assinados — nome e botões quebram de linha no celular */
    ".vb-ass .ass-docs,.vb-pr-ass .ass-docs{list-style:none;padding-left:0}" +
    /* 18/11/2026 (troca de fiadores): "Já assinado" — um documento por caixa, uma pessoa por linha */
    ".vb-ass .ass-ja{margin:6px 0 10px}.vb-ass .ass-ja-pessoas{list-style:none;padding-left:0;margin:2px 0}" +
    ".vb-ass .ass-ja-pessoas li{margin:3px 0;overflow-wrap:anywhere}" +
    /* 18/11/2026 (conferência de celular, CLAUDE.md): na seção da Clicksign e no bloco Fiadores/painel Trocar fiadores,
       alvo de toque de 44 px e campo com 16 px (o iPhone não dá zoom) — só até 600 px e só nestas seções */
    "@media (max-width:600px){.vb-ass button,.dz-fia-bloco button{min-height:44px!important}" +
    ".vb-ass input,.vb-ass select,.vb-ass textarea,.dz-fia-bloco input,.dz-fia-bloco select{font-size:16px!important}}" +
    ".vb-ass .ass-docs li,.vb-pr-ass .ass-docs li{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:6px 0}" +
    ".vb-ass .ass-docs li>span,.vb-pr-ass .ass-docs li>span{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}" +
    /* entrega 14: Recebimentos */
    ".vb-rec .rec-ok{color:var(--verde,#2a9d5c);font-weight:700}.vb-rec .rec-pend{color:#B45309;font-weight:700}" +
    ".vb-rec .rec-item{margin-top:12px}.vb-rec .rec-arq{color:var(--text3,#555)}" +
    /* 05/11: vários pagamentos por item e a situação no Mais Controle */
    ".vb-rec .rec-parc{color:#B45309;font-weight:700}.vb-rec .rec-sobra{color:#C0392B;font-weight:700}" +
    ".vb-rec .rec-pags{list-style:none;padding-left:0;margin:4px 0}.vb-rec .rec-pags li{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0}" +
    ".vb-rec .rec-pags li>span{flex:1 1 220px;min-width:0;overflow-wrap:anywhere}.vb-rec .rec-mc,.vb-rec .rec-mc-p{color:var(--text3,#555)}" +
    ".vb-blocos input[type=date]{padding:6px 8px;border:1px solid var(--border,#d6dee3);border-radius:6px;font:inherit}" +
    /* no cartão do condomínio os títulos não têm o recuo do painel da casa */
    ".cd-cardbox .vb-blocos .grp{margin:14px 0 8px}.cd-cardbox .vb-blocos .vazio{padding:10px}" +
    /* ...e os botões seguem os do próprio cartão (.cd-bt / .cd-bt.pri do vendas.html), não os do painel */
    ".cd-cardbox .vb-blocos .bt{border:1.5px solid var(--verde-btn,#4cd964);background:var(--verde-btn,#4cd964);color:#1a3347;" +
    "border-radius:8px;padding:8px 12px;font-size:13px}" +
    ".cd-cardbox .vb-blocos .bt.ghost{border-color:var(--border,#d6dee3);background:var(--sup,#fff);color:var(--azul,#295778)}" +
    ".cd-cardbox .vb-blocos .bt.ghost:hover{background:var(--bg3,#eef3f5)}" +
    /* 31/10/2026: linha valor / data / Salvar da pré-reserva alinhada pela base; no celular, na largura toda */
    /* 31/10/2026 (dono, ~1100 px): a conferência cabe no cartão — colunas fixas, texto quebra, botões quebram na célula */
    ".vb-blocos .vb-conf table.dz-tab{table-layout:fixed;width:100%}" +
    ".vb-blocos .vb-conf table.dz-tab th,.vb-blocos .vb-conf table.dz-tab td{white-space:normal;overflow-wrap:anywhere;vertical-align:top;padding:6px;line-height:1.35}" +
    ".vb-blocos .vb-conf table.dz-tab th:nth-child(1){width:20%}.vb-blocos .vb-conf table.dz-tab th:nth-child(2){width:12%}" +
    ".vb-blocos .vb-conf table.dz-tab th:nth-child(3),.vb-blocos .vb-conf table.dz-tab th:nth-child(4){width:20%}" +
    ".vb-blocos .vb-conf table.dz-tab th:nth-child(5){width:28%}" +
    ".vb-blocos .vb-conf table.dz-tab td>div{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}" +
    ".vb-blocos .vb-conf table.dz-tab td>div.ass-data{display:block}" +
    ".vb-blocos .vb-conf table.dz-tab .bt{white-space:normal;max-width:100%;margin:0}" +
    "@media (max-width:700px){.vb-blocos .vb-conf .bt{min-height:44px}}" +
    ".vb-blocos .vb-conf>div[style*=\"overflow-x\"]{overflow-x:visible!important}" +
    ".vb-blocos .dz-pr-pag{align-items:flex-end;gap:12px;flex-wrap:wrap}" +
    ".vb-blocos .dz-pr-pag label{display:flex;flex-direction:column;gap:3px;flex:0 0 auto;margin:0}" +
    ".vb-blocos .dz-pr-pag label span{font-size:11.5px;font-weight:700;color:var(--text3,#5a8099)}" +
    ".vb-blocos .dz-pr-pag input{height:36px;box-sizing:border-box;padding:6px 9px;border:1.5px solid var(--border,#d6dee3);border-radius:7px;font:inherit;margin:0}" +
    ".vb-blocos .dz-pr-pag .bt{height:36px;margin:0}" +
    "@media (max-width:600px){.vb-blocos .dz-pr-pag{flex-direction:column;align-items:stretch}" +
    ".vb-blocos .dz-pr-pag label,.vb-blocos .dz-pr-pag input,.vb-blocos .dz-pr-pag .bt{width:100%!important}}" +
    /* 01/11/2026: bloco Fiadores — rótulo em cima da caixa, várias por linha no computador; no celular uma por linha */
    ".vb-blocos .dz-fia{align-items:flex-end;gap:10px;flex-wrap:wrap}" +
    ".vb-blocos .dz-fia label{display:flex;flex-direction:column;gap:3px;flex:1 1 200px;min-width:0;margin:0}" +
    ".vb-blocos .dz-fia label span{font-size:11.5px;font-weight:700;color:var(--text3,#5a8099)}" +
    ".vb-blocos .dz-fia input,.vb-blocos .dz-fia select{width:100%;box-sizing:border-box}" +
    "@media (max-width:600px){.vb-blocos .dz-fia{flex-direction:column;align-items:stretch}.vb-blocos .dz-fia label{flex:0 0 auto;width:100%}}" +
    /* 04/11/2026: documentos do dossiê em linhas com a situação na bolinha e os botões à direita */
    "#dossie-wrap>.dz-doc{margin:0 22px;padding:9px 2px;border-bottom:1px solid var(--border2,#d0e4ec)}" +
    "#dossie-wrap .dz-st{display:inline-block;width:9px;height:9px;border-radius:50%;margin-right:9px;vertical-align:1px;background:#C0392B}" +
    "#dossie-wrap .dz-doc-ok .dz-st{background:#2a9d5c}#dossie-wrap .dz-doc-novo .dz-st{background:#E67E22}" +
    "#dossie-wrap .dz-st-txt{color:var(--text3,#5a8099);font-weight:600}#dossie-wrap .dz-doc-falta .dz-st-txt{color:#C0392B}" +
    "#dossie-wrap .dz-acoes{display:flex;gap:6px;flex-wrap:wrap;justify-content:flex-end}" +
    "#dossie-wrap>.grp+.dz-doc{border-top:0}" +
    /* 05/11/2026: lista dos arquivos do espaço (Ver / Excluir) aberta pelo contador */
    "#dossie-wrap .dz-arqs-bt{border:0;background:none;padding:0;font:inherit;color:var(--azul,#1d4f63);text-decoration:underline;cursor:pointer}" +
    "#dossie-wrap .dz-arqs{flex:1 1 100%;list-style:none;margin:6px 0 0;padding:0 0 0 18px}" +
    "#dossie-wrap .dz-arqs li{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:4px 0;font-size:13px}" +
    "#dossie-wrap .dz-arq-nome{flex:1 1 180px;min-width:0;overflow-wrap:anywhere}" +
    "#dossie-wrap .dz-arq-conf{color:#a12a22}#dossie-wrap .bt.dz-perigo{background:#c0392b;border-color:#c0392b;color:#fff}" +
    /* 04/11: o que falta para gerar o contrato da casa, com a caixa do campo ali mesmo */
    ".vb-blocos .dz-falta{color:#C0392B;font-weight:600}" +
      ".vb-blocos .dz-faltas-venda{margin:8px 22px 4px;padding:10px 0 4px;border:1.5px solid #E67E22;border-radius:10px;background:rgba(230,126,34,.05)}" +
    ".vb-blocos .dz-faltas-venda>.dz-aviso{margin:0 14px 6px;font-weight:700}" +
    "#dossie-wrap .dz-selo{display:inline-block;padding:2px 9px;border-radius:9px;font-size:12px;font-weight:800;letter-spacing:.2px;background:#eef2f4;color:#5a8099}" +
    "#dossie-wrap .dz-selo-ok{background:#dff5e6;color:#1a6b40}#dossie-wrap .dz-selo-novo{background:#fff1d6;color:#8a5a00}#dossie-wrap .dz-selo-falta{background:#fde2e1;color:#a12a22}" +
    "#dossie-wrap>.dz-situacao{margin:12px 22px 6px;padding:10px 12px;border:1.5px solid var(--border2,#d0e4ec);border-radius:10px;background:var(--sup,#fff)}" +
    "#dossie-wrap .dz-dados{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;margin:6px 22px 8px;font-size:13px}" +
    "#dossie-wrap .dz-dados dt{color:var(--text3,#5a8099);font-weight:700}#dossie-wrap .dz-dados dd{margin:0;overflow-wrap:anywhere}" +
    "#dossie-wrap .dz-obs{margin:4px 0;padding-left:18px;font-size:12.5px}#dossie-wrap .dz-obs li{margin:2px 0}#dossie-wrap .dz-obs small{color:var(--text4,#8aacbb)}" +
    "#dossie-wrap>.dz-obs-at{margin:6px 22px;padding:8px 12px 8px 30px;border-left:4px solid #E67E22;background:rgba(230,126,34,.07);border-radius:6px}" +
    "#dossie-wrap .dz-atencao{color:#8a5a00;font-weight:600}" +
    "#dossie-wrap>.dz-hist{margin:4px 22px 10px;font-size:12.5px;color:var(--text3,#5a8099)}#dossie-wrap>.dz-hist summary{cursor:pointer;font-weight:700}" +
    "@media (max-width:600px){#dossie-wrap>.dz-doc .dz-acoes{width:100%;justify-content:flex-start}#dossie-wrap .dz-dados{grid-template-columns:1fr}#dossie-wrap .dz-dados dd{margin-bottom:6px}}" +
    /* 26/11/2026 (dono): Documentos, Contrato e Recebimentos do painel da casa de rua em CARTÕES — cada assunto num cartão
       com título; no Documentos, cada documento num cartãozinho com a borda da situação (falta · anexado · novo) */
    "#pn-body .dz-card{margin:10px 22px 12px;padding:12px 14px;border:1.5px solid var(--border2,#d0e4ec);border-radius:12px;background:var(--sup2,#f7fbfc);min-width:0;box-sizing:border-box}" +
    "#pn-body .dz-card-t{font-family:'Barlow Condensed',sans-serif;font-size:14px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--azul,#295778);margin:0 0 8px;padding-bottom:6px;border-bottom:1px solid var(--border2,#d0e4ec)}" +
    "#pn-body .dz-card>.dz-linha,#pn-body .dz-card>.dz-aviso,#pn-body .dz-card>.dz-msg{margin:6px 0}#pn-body .dz-card>ul{margin:4px 0;padding-left:18px}" +
    "#pn-body .dz-card .dz-soltar{margin:4px 0 8px;background:var(--sup,#fff)}" +
    "#dossie-wrap .dz-card .dz-doc{margin:8px 0;padding:10px 12px;border:1.5px solid var(--border2,#d0e4ec);border-left:4px solid #c0392b;border-radius:10px;background:var(--sup,#fff)}" +
    "#dossie-wrap .dz-card .dz-doc-ok{border-left-color:#2a9d5c}#dossie-wrap .dz-card .dz-doc-novo{border-left-color:#E67E22}" +
    "#dossie-wrap .dz-card .dz-doc .dz-rot{font-weight:700}" +
    "#dossie-wrap .dz-card .dz-situacao{margin:0 0 6px;padding:0;border:0;background:none}" +
    "#dossie-wrap .dz-card .dz-obs-at{margin:6px 0;padding:8px 12px 8px 30px;border-left:4px solid #E67E22;background:rgba(230,126,34,.07);border-radius:6px}" +
    "#dossie-wrap .dz-card .dz-hist{margin:4px 0 2px;font-size:12.5px;color:var(--text3,#5a8099)}#dossie-wrap .dz-card .dz-hist summary{cursor:pointer;font-weight:700}" +
    "#dossie-wrap .dz-card .dz-dados{margin:6px 0 8px}" +
    "#pn-body .dz-card-gerar{border-left:4px solid var(--verde,#2a9d5c)}#pn-body .dz-card-gerar .pn-grade{padding:0}" +
    "#pn-body .dz-card-hist{padding:8px 14px}#pn-body .dz-card-hist .dz-hist{margin:0}" +
    /* recebimentos: borda da esquerda = situação; data, valor e comprovante lado a lado (no celular, um por linha) */
    "#pn-body .rec-card{border-left:4px solid #E67E22}#pn-body .rec-card-ok{border-left-color:#2a9d5c}#pn-body .rec-card-sobra{border-left-color:#c0392b}" +
    "#pn-body .rec-card-novo,#pn-body .rec-card-fin,#pn-body .rec-card-mc{border-left-color:var(--azul,#295778)}" +
    "#pn-body .rec-card .rec-item{margin-top:0}#pn-body .rec-card .rec-item .dz-rot{font-size:14px}" +
    "#pn-body .rec-form{align-items:flex-end;gap:10px}#pn-body .rec-form .dz-campo{flex:1 1 170px;flex-direction:column;align-items:stretch;gap:3px;min-width:0;font-size:11.5px;font-weight:700;color:var(--text3,#5a8099)}" +
    "#pn-body .rec-form .dz-campo input{width:100%;box-sizing:border-box;min-height:36px;font-weight:400;color:var(--text,#1a3347)}" +
    "#pn-body .rec-form .dz-campo input[type=file]{padding:5px;border:1px dashed var(--border,#b8d0da);border-radius:6px;background:var(--sup,#fff)}" +
    "#pn-body .rec-form .bt{min-height:36px}" +
    "@media (max-width:600px){#pn-body .dz-card{margin:10px 12px 12px;padding:10px}#pn-body .dz-card .bt{min-height:44px}" +
    "#pn-body .dz-card input,#pn-body .dz-card select,#pn-body .dz-card textarea{font-size:16px}#pn-body .dz-card input:not([type=checkbox]):not([type=radio]),#pn-body .dz-card select{min-height:44px}" +
    "#pn-body .rec-form{flex-direction:column;align-items:stretch}#pn-body .rec-form .dz-campo{flex:0 0 auto;width:100%}#pn-body .rec-form .bt{width:100%}" +
    "#dossie-wrap .dz-card .dz-doc .dz-acoes{width:100%;justify-content:flex-start}}";
  var estado = null, ui = { dois: false, ocupado: null, msg: "", testes: false }, paginaDoBloco = null;

  function obraAberta() { try { return OBRA_ABERTA; } catch (e) { return null; } }
  function mesmaCasa(pageId) { return obraAberta() === pageId && paginaDoBloco === pageId; }
  function perfilTestes() {
    var s = (typeof sessao === "function") ? sessao() : null;
    return !!(s && String(s.tipo || "").toUpperCase() === "TESTES");
  }
  function wrap() { return document.getElementById("dossie-wrap"); }
  function pintar() {
    var w = wrap(); if (!w) return;
    w.innerHTML = estado ? html(estado, ui)
      : '<div class="grp">Dossiê do comprador</div><div class="vazio">' + esc(ui.msg || "carregando…") + "</div>";
  }
  /* 01/11/2026 (revisão final, I3): o envio da assinatura repete a Clicksign por até 180 s no servidor (Tarefa 1) — a tela
     espera mais que isso nas ações da assinatura (enviar, atualizar, reenviar, cancelar, descartar). */
  var ESPERA_ASSINATURA = 240000;
  /* 12/12/26 — Secretaria de vendas pelo programa novo (PORTAL-API /api/venda, chaves pv*).
     25/12/26: no endereço novo toda ação vai para POST /api/venda/<ação> (o token vai no X-Sessao) e nada volta ao Apps
     Script PORTAL-VENDA, que só sobra para o endereço antigo. Se o servidor não fizer, a tela mostra o erro. */
  /* 13/12/26 — reserva na AWS das ações pesadas: o /ligadas traz motor {modo, pesadas} quando o modo não é o padrão.
     Em "auto", ação pesada que levou 503 sem JSON (a Cloudflare recusou por processamento, erro 1102) repete UMA vez
     com "X-Motor: aws", e daí em diante, nesta página, as pesadas já vão com o cabeçalho. Em "aws" o servidor repassa
     sozinho. Sem motor no /ligadas, nada muda. */
  var HOST_VENDA_NOVO = "portal.moraisengenhariaeconstrucao.com", _vendaLigadas = null, _vendaMotor = null, _vendaAws = false;
  /* só para saber do motor (ação pesada na AWS); falhou, a próxima ação pergunta de novo */
  function vendaLigadas(token) {
    if (_vendaLigadas) return _vendaLigadas;
    var p = (async function () {
      try {
        var r = await fetch("/api/venda/ligadas", { method: "GET", headers: { "X-Sessao": token }, cache: "no-store" });
        var j = await r.json();
        if (j && j.ok && Array.isArray(j.acoes)) { _vendaMotor = (j.motor && Array.isArray(j.motor.pesadas)) ? j.motor : null; return j.acoes; }
      } catch (e) { /* segue sem o motor */ }
      _vendaLigadas = null;
      return [];
    })();
    _vendaLigadas = p;
    return p;
  }
  function vendaPesadaAuto(acao) { return !!(_vendaMotor && _vendaMotor.modo === "auto" && _vendaMotor.pesadas.indexOf(acao) >= 0); }
  async function vendaNoProgramaNovo(payload, token, signal) {
    if (typeof location === "undefined" || location.hostname !== HOST_VENDA_NOVO) return null;
    if (!token) return { ok: false, erro: "NAO_AUTORIZADO" };
    var acao = String(payload.action || "");
    if (!/^[a-z][A-Za-z0-9]{0,57}$/.test(acao)) return { ok: false, erro: "ACAO_DESCONHECIDA" };
    await vendaLigadas(token);
    var corpo = Object.assign({}, payload); delete corpo.token;
    /* 15/12/26: ação pesada no automático leva o id do clique (_pedido). Se a Cloudflare matar o pedido (503) e a tela
       repetir na AWS, a repetição retoma a trava do pedido morto em vez de responder "sistema ocupado" (PORTAL-API 0131). */
    if (vendaPesadaAuto(acao)) corpo._pedido = (typeof crypto !== "undefined" && crypto.randomUUID) ? crypto.randomUUID() : (Date.now().toString(36) + Math.random().toString(36).slice(2, 12));
    var enviar = async function (aws) {
      var cab = { "Content-Type": "application/json", "X-Sessao": token };
      if (aws) cab["X-Motor"] = "aws";
      var resp = await fetch("/api/venda/" + encodeURIComponent(acao), { method: "POST", signal: signal, headers: cab, body: JSON.stringify(corpo) });
      return { status: resp.status, texto: await resp.text() };
    };
    var auto = vendaPesadaAuto(acao), r = await enviar(auto && _vendaAws);
    var obj; try { obj = JSON.parse(r.texto); } catch (e) { obj = undefined; }
    if (obj === undefined && r.status === 503 && auto && !_vendaAws) {
      _vendaAws = true;
      r = await enviar(true);
      try { obj = JSON.parse(r.texto); } catch (e) { obj = undefined; }
    }
    if (r.status === 401) return { ok: false, erro: (obj && obj.erro) || "NAO_AUTORIZADO" };
    if (obj === undefined) return { ok: false, erro: "RESPOSTA_INVALIDA (" + r.status + ")" };
    if (obj && obj.usarAntigo === true) return { ok: false, erro: "AINDA_NAO_LIBERADO" };
    return obj;
  }
  async function chamarVenda(payload, ms) {
    var s = (typeof sessao === "function") ? sessao() : null;
    payload.token = s && s.token;
    var ctrl = new AbortController(), t = setTimeout(function () { ctrl.abort(); }, ms || 45000);
    try {
      var nova = await vendaNoProgramaNovo(payload, payload.token, ctrl.signal);
      if (nova) return nova;
      if (/(^|\.)moraisengenhariaeconstrucao\.com$/.test(location.hostname)) return { ok: false, erro: "AINDA_NAO_LIBERADO" };
      var r = await fetch(URL_PORTAL_VENDA, { method: "POST", headers: { "Content-Type": "text/plain;charset=utf-8" },
                                             body: JSON.stringify(payload), signal: ctrl.signal });
      return await r.json();
    } catch (e) { return { ok: false, erro: "SEM_RESPOSTA" }; }
    finally { clearTimeout(t); }
  }
  async function carregarEstado(pageId) {
    var r = await chamarVenda({ action: "estado", pageId: pageId });
    if (!mesmaCasa(pageId)) return;
    if (r.ok) {
      estado = r; if (r.doisCompradores) ui.dois = true;
      avisarCompradores(pageId);
      if (r.tipoCasaPelaObra) avisarGravado(pageId, { ok: true, gravados: { "TIPO DE CASA": r.tipoCasa } });   // gravado pela obra ao abrir
    }
    else ui.msg = mensagemDeErro(r.erro);
    pintar();
  }
  function lerArquivoBase64(blob) {
    return new Promise(function (ok, falha) {
      var fr = new FileReader();
      fr.onload = function () { ok(String(fr.result).split(",")[1]); };
      fr.onerror = falha;
      fr.readAsDataURL(blob);
    });
  }
  /* qualquerImagem (03/11, CRLV pela câmera): outra imagem (ex.: HEIC) que o navegador consiga abrir também vira JPG */
  async function prepararArquivo(file, qualquerImagem) {
    var tipo = tipoAceito(file.type) || (qualquerImagem && /^image\//.test(String(file.type || "")) ? "imagem" : "");
    if (!tipo) return { erro: "TIPO_DE_ARQUIVO_NAO_SUPORTADO" };
    if (tipo === "pdf") {
      if (file.size > 10 * 1024 * 1024) return { erro: "ARQUIVO_GRANDE" };
      return { nome: file.name, mime: "application/pdf", base64: await lerArquivoBase64(file) };
    }
    var url = URL.createObjectURL(file);
    try {
      var img = await new Promise(function (ok, falha) { var i = new Image(); i.onload = function () { ok(i); }; i.onerror = falha; i.src = url; });
      var d = escala(img.naturalWidth, img.naturalHeight, 1600);
      var cv = document.createElement("canvas"); cv.width = d.w; cv.height = d.h;
      cv.getContext("2d").drawImage(img, 0, 0, d.w, d.h);
      var jpg = await new Promise(function (ok) { cv.toBlob(ok, "image/jpeg", 0.85); });
      return { nome: file.name.replace(/\.[^.]+$/, "") + ".jpg", mime: "image/jpeg", base64: await lerArquivoBase64(jpg) };
    } catch (e) { return { erro: "TIPO_DE_ARQUIVO_NAO_SUPORTADO" }; }
    finally { URL.revokeObjectURL(url); }
  }
  /* multiplo: devolve a lista de arquivos escolhidos (Anexar: frente e verso de uma vez) */
  /* aceita (opcional): o accept do input — 03/11: o CRLV usa "image/*,application/pdf" (câmera do celular) */
  function escolherArquivo(multiplo, aceita) {
    return new Promise(function (ok) {
      var inp = document.createElement("input");
      inp.type = "file"; inp.accept = aceita || "image/jpeg,image/png,image/webp,application/pdf";
      if (multiplo) inp.multiple = true;
      var resolvido = false;
      function resolver(f) {
        if (resolvido) return;
        resolvido = true;
        window.removeEventListener("focus", aoFocar);
        ok(f);
      }
      function aoFocar() {
        window.removeEventListener("focus", aoFocar);
        /* Navegador sem o evento "cancel" no <input type=file>: se ao voltar
         * o foco pra janela nenhum arquivo foi escolhido, foi cancelamento —
         * mas dá uma folga pro "change" (que também dispara perto do foco)
         * resolver primeiro quando um arquivo FOI escolhido. */
        setTimeout(function () {
          if (!resolvido && !(inp.files && inp.files.length)) resolver(null);
        }, 500);
      }
      inp.onchange = function () { resolver(multiplo ? Array.prototype.slice.call(inp.files || []) : inp.files && inp.files[0]); };
      inp.addEventListener("cancel", function () { resolver(null); });
      /* Com "cancel" nativo, o cancelamento já chega por esse evento — a
       * folga de 500 ms do fallback "focus" pode descartar um arquivo
       * escolhido da nuvem no Android, cujo "change" chega depois disso. */
      if (!("oncancel" in inp)) window.addEventListener("focus", aoFocar);
      inp.click();
    });
  }
  function avisarCompradores(pageId, desconhecido) {
    try { window.dispatchEvent(new CustomEvent(EVENTO_COMPRADORES, { detail: detalheCompradores(pageId, desconhecido ? null : ui) })); }
    catch (e) { /* sem CustomEvent: o painel mostra os dois compradores */ }
  }
  function avisarGravado(pageId, r) {
    try { window.dispatchEvent(new CustomEvent(EVENTO_GRAVADO, { detail: detalheGravado(pageId, r) })); }
    catch (e) { /* navegador sem CustomEvent: o painel só atualiza ao reabrir a casa */ }
  }
  async function depoisDeGravar(pageId, r, texto, foiLerDocumento, grupo) {
    /* entrega 13: avisa o painel mesmo se a casa já saiu da tela (ele decide se recarrega) */
    if (r && r.ok) avisarGravado(pageId, r);
    if (!mesmaCasa(pageId)) return;
    ui.ocupado = null; ui.ocupadoTexto = "";
    if (!/^lote-/.test(grupo || "")) ui.resultados = null;
    ui.msgGrupo = grupo || "comprador";
    ui.msg = r.ok ? texto : mensagemDeErro(r.erro, r.arquivoGuardado, foiLerDocumento, r);
    if (r.ok && r.loteamento) ui.loteamento = r.loteamento;
    await carregarEstado(pageId);
    if (mesmaCasa(pageId) && typeof abrirObra === "function") abrirObra(pageId);
  }
  async function aoClicar(ev) {
    var b = ev.target.closest("[data-acao]"); if (!b || b.disabled) return;
    var pageId = obraAberta(), acao = b.getAttribute("data-acao"), r;
    if (!pageId) return;
    if (acao === "dois") { ui.dois = b.getAttribute("data-valor") === "2"; avisarCompradores(pageId); pintar(); return; }
    /* 05/11: lista dos arquivos do espaço e a confirmação da exclusão (só a tela; nada vai ao servidor) */
    if (acao === "arquivos") {
      var ea = b.getAttribute("data-espaco"); ui.listas = ui.listas || {};
      ui.listas[ea] = !ui.listas[ea]; if (!ui.listas[ea] && ui.excluir && ui.excluir.espaco === ea) ui.excluir = null;
      pintar(); return;
    }
    if (acao === "excluir-nao") { ui.excluir = null; pintar(); return; }
    if (ui.ocupado) return;
    if (acao === "excluir-arq") { ui.excluir = { espaco: b.getAttribute("data-espaco"), n: Number(b.getAttribute("data-n")) }; pintar(); return; }
    if (acao === "ver-arq") return verArquivo(pageId, b.getAttribute("data-espaco"), Number(b.getAttribute("data-n")));
    if (acao === "excluir-sim") return excluirArquivo(pageId, b.getAttribute("data-espaco"), Number(b.getAttribute("data-n")));
    if (acao === "tipo") {
      ui.ocupado = "tipo"; pintar();
      r = await chamarVenda({ action: "tipoCasa", pageId: pageId, valor: b.getAttribute("data-valor") });
      return depoisDeGravar(pageId, r, "Tipo de casa gravado.");
    }
    if (acao === "soltar-escolher") {
      var lista = await escolherArquivo(true);
      if (lista && lista.length && mesmaCasa(pageId)) return soltarArquivos(pageId, lista);
      return;
    }
    if (acao === "soltar-confirmar") return confirmarSoltos(pageId);
    if (acao === "anexar" || acao === "trocar") return anexarNoEspaco(pageId, b.getAttribute("data-espaco"), acao === "trocar");
    if (acao === "reler") {
      var espaco = b.getAttribute("data-espaco"), grupoEsp = grupoDoEspaco(espaco);
      ui.ocupado = espaco; ui.ocupadoTexto = "lendo…"; ui.msg = ""; ui.msgGrupo = grupoEsp; ui.resultados = null;
      if (grupoEsp === "imovel") ui.loteamento = null;
      pintar();
      r = await chamarVenda({ action: "lerDocumento", pageId: pageId, espaco: espaco }, 150000);
      if (espaco === "CERTIDAO_CASAMENTO") return depoisDeGravar(pageId, r, r.ok ? textoCertidao(r) : "", true, grupoEsp);
      return depoisDeGravar(pageId, r, r.ok ? resumo(r) : "", true, grupoEsp);
    }
    if (acao === "ler-todos") {
      var onde = b.getAttribute("data-onde") === "imovel" ? "imovel" : "topo";
      ui.ocupado = "lote"; ui.msg = ""; ui.msgGrupo = "lote-" + onde; ui.resultados = null; ui.loteamento = null;
      pintar();
      r = await chamarVenda({ action: "lerDocumentos", pageId: pageId }, 330000);
      if (mesmaCasa(pageId)) {
        ui.resultados = resultadosLote(r);
        if (r.loteamento) ui.loteamento = r.loteamento;
      }
      return depoisDeGravar(pageId, r, r.ok ? resumoLote(r) : "", false, "lote-" + onde);
    }
    if (acao === "copiar-comprovante") {
      if (!window.confirm("Usar o mesmo comprovante de endereço do comprador 1 para o comprador 2? O endereço do comprador 1 é copiado e o arquivo dele vai para o espaço do comprador 2 (substitui o que estiver lá).")) return;
      ui.ocupado = "C2_COMPROVANTE"; ui.ocupadoTexto = "copiando…"; ui.msg = ""; ui.msgGrupo = "comprador"; pintar();
      r = await chamarVenda({ action: "copiarComprovante", pageId: pageId }, 150000);
      return depoisDeGravar(pageId, r, "Comprovante e endereço do comprador 1 copiados para o comprador 2 — confira.", false, "comprador");
    }
    var grupo = b.getAttribute("data-grupo") === "imovel" ? "imovel" : "comprador";
    var nomeDossie = grupo === "imovel" ? "Dossiê do imóvel" : "Dossiê";
    if (acao === "conferir") {
      ui.ocupado = "conferir"; pintar();
      r = await chamarVenda({ action: "conferir", pageId: pageId, grupo: grupo });
      return depoisDeGravar(pageId, r, nomeDossie + " marcado como conferido.", false, grupo);
    }
    if (acao === "devolver") {
      var motivo = window.prompt("Motivo da devolução (o que falta ou está errado):");
      if (!motivo || !motivo.trim()) return;
      ui.ocupado = "devolver"; pintar();
      r = await chamarVenda({ action: "devolver", pageId: pageId, motivo: motivo, grupo: grupo });
      return depoisDeGravar(pageId, r, nomeDossie + " devolvido.", false, grupo);
    }
  }
  /* 05/11/2026: Ver um anexo — a janela abre antes da espera (senão o navegador bloqueia o pop-up), como o
     "Abrir documento" da conferência; o arquivo chega em base64 e vira um blob na janela nova. */
  function nomeDoArquivo(espaco, n) {
    var l = estado && estado.arquivosNomes && estado.arquivosNomes[espaco];
    return l && l[n] !== undefined ? l[n] : null;
  }
  async function verArquivo(pageId, espaco, n) {
    var w = window.open("about:blank", "_blank"), grupo = grupoDoEspaco(espaco), nome = nomeDoArquivo(espaco, n);
    var pedido = { action: "verArquivoEspaco", pageId: pageId, espaco: espaco, n: n };
    if (nome !== null) pedido.nome = nome;
    ui.ocupado = espaco; ui.ocupadoTexto = "abrindo…"; ui.msg = ""; ui.msgGrupo = grupo; pintar();
    var r = await chamarVenda(pedido, 90000);
    if (!mesmaCasa(pageId)) { if (w) { try { w.close(); } catch (e) {} } return; }
    ui.ocupado = null; ui.ocupadoTexto = "";
    if (r.ok && r.base64) {
      var bin = atob(r.base64), bytes = new Uint8Array(bin.length);
      for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
      var url = URL.createObjectURL(new Blob([bytes], { type: r.mime || "application/pdf" }));
      if (w) { try { w.opener = null; } catch (e) {} w.location.href = url; }
      else ui.msg = "O navegador bloqueou a janela — libere pop-ups para o portal e clique de novo.";
      pintar();
      return;
    }
    if (w) { try { w.close(); } catch (e) {} }
    ui.msg = r.mensagem || mensagemDeErro(r.erro);
    if (r.erro === "ARQUIVO_MUDOU") return carregarEstado(pageId);
    pintar();
  }
  /* Excluir (depois do "Sim, excluir" na linha): manda o índice e o nome — o servidor recusa se a lista mudou */
  async function excluirArquivo(pageId, espaco, n) {
    var nome = nomeDoArquivo(espaco, n), grupo = grupoDoEspaco(espaco);
    ui.excluir = null;
    if (nome === null) { ui.msg = mensagemDeErro("ARQUIVO_MUDOU"); ui.msgGrupo = grupo; return carregarEstado(pageId); }
    ui.ocupado = espaco; ui.ocupadoTexto = "excluindo…"; ui.msg = ""; ui.msgGrupo = grupo; ui.resultados = null; pintar();
    var r = await chamarVenda({ action: "excluirArquivoEspaco", pageId: pageId, espaco: espaco, n: n, nome: nome }, 90000);
    if (r.ok && !r.total && ui.listas) ui.listas[espaco] = false;
    var texto = r.ok ? "Arquivo " + nome + " excluído." + (r.dossie ? " Dossiê voltou a " + r.dossie + "." : "") : "";
    await depoisDeGravar(pageId, r, texto, false, grupo);
    /* ENVELOPE_ABERTO volta com a frase pronta do servidor */
    if (!r.ok && r.mensagem && mesmaCasa(pageId)) { ui.msg = r.mensagem; pintar(); }
  }
  /* ---- "Soltar todos os documentos": identifica cada arquivo (3 de cada vez), guarda o que é do imóvel,
   * pergunta quem é quem para os documentos de pessoa e, confirmado, guarda e lê tudo numa leitura só ---- */
  var seqSolto = 0, prontosSoltos = {};   // base64 dos arquivos que esperam confirmação (só na memória da tela)
  async function soltarArquivos(pageId, files) {
    if (!files || !files.length || ui.ocupado || ui.testes || !estado || !estado.tipoCasa) return;
    ui.soltar = { arquivos: [], pessoas: {} }; prontosSoltos = {};
    ui.ocupado = "soltar"; ui.msg = ""; ui.msgGrupo = "comprador"; ui.resultados = null;
    var lista = Array.prototype.slice.call(files).map(function (f) {
      var a = { id: "s" + (++seqSolto), nome: f.name, estado: "classificando" };
      ui.soltar.arquivos.push(a);
      return { a: a, f: f };
    });
    pintar();
    var fila = lista.slice();
    async function trabalhar() {
      while (fila.length) {
        var x = fila.shift(), a = x.a;
        var arq = await prepararArquivo(x.f);
        if (arq.erro) { a.estado = "erro"; a.erro = mensagemDeErro(arq.erro); }
        else {
          var r = await chamarVenda({ action: "soltarDocumento", pageId: pageId, arquivo: arq }, 120000);
          if (!r.ok) { a.estado = "erro"; a.erro = mensagemDeErro(r.erro, false, false, r); }
          else {
            a.tipo = r.tipo; a.espaco = r.espaco || null;
            if (r.guardado) { a.estado = "guardado"; a.duplicado = !!r.duplicado; }
            else if (r.pessoa) { a.estado = "pessoa"; a.pessoa = r.pessoa; a.sugestao = r.sugestao || ""; prontosSoltos[a.id] = arq; }
            else { a.estado = "desconhecido"; prontosSoltos[a.id] = arq; }
          }
        }
        if (mesmaCasa(pageId)) pintar();
      }
    }
    await Promise.all([trabalhar(), trabalhar(), trabalhar()]);
    if (!mesmaCasa(pageId)) return;
    var guardou = ui.soltar.arquivos.some(function (a) { return a.estado === "guardado"; });
    if (guardou) avisarGravado(pageId, { ok: true });
    var espera = ui.soltar.arquivos.some(function (a) { return a.estado === "pessoa" || a.estado === "desconhecido"; });
    ui.ocupado = null;
    if (espera) {
      ui.msg = "Confira abaixo quem é cada comprador" + (guardou ? " (os documentos do imóvel já foram guardados)" : "") + " e clique em Confirmar compradores e ler.";
      await carregarEstado(pageId);
      return;
    }
    if (guardou) return lerDoEnvio(pageId);
    ui.msg = "Nenhum arquivo foi guardado."; pintar();
  }
  async function confirmarSoltos(pageId) {
    var s = ui.soltar;
    if (!s || conferirEscolhas(s)) return;
    ui.ocupado = "soltar"; ui.msg = ""; pintar();
    var destinos = destinosDoEnvio(s), porId = {};
    s.arquivos.forEach(function (a) { porId[a.id] = a; });
    pessoasDoEnvio(s).forEach(function (p) {
      if (p.escolha === "NAO") s.arquivos.forEach(function (a) { if (a.estado === "pessoa" && chavePessoa(a) === p.chave) a.estado = "ignorado"; });
      if (p.escolha === "C2") { ui.dois = true; avisarCompradores(pageId); }
    });
    s.arquivos.forEach(function (a) { if (a.estado === "desconhecido" && a.escolha === "IGNORAR") a.estado = "ignorado"; });
    for (var i = 0; i < destinos.length; i++) {
      var a = porId[destinos[i].id];
      var r = await chamarVenda({ action: "anexarDocumento", pageId: pageId, espaco: destinos[i].espaco, arquivo: prontosSoltos[a.id] }, 120000);
      if (r.ok) { a.estado = "guardado"; a.espaco = destinos[i].espaco; a.duplicado = !!r.duplicado; delete prontosSoltos[a.id]; }
      else { a.estado = "erro"; a.erro = mensagemDeErro(r.erro, false, false, r); }
      if (mesmaCasa(pageId)) pintar();
    }
    if (!mesmaCasa(pageId)) return;
    ui.ocupado = null;
    return lerDoEnvio(pageId);
  }
  /* lê os espaços novos (o mesmo "Ler documentos") e escreve o resultado em cada arquivo do envio */
  async function lerDoEnvio(pageId) {
    ui.ocupado = "lote"; pintar();
    var r = await chamarVenda({ action: "lerDocumentos", pageId: pageId }, 330000);
    if (mesmaCasa(pageId) && ui.soltar) {
      var por = resultadoPorEspaco(r);
      ui.soltar.arquivos.forEach(function (a) { if (a.estado === "guardado" && a.espaco && por[a.espaco]) a.resultado = por[a.espaco]; });
      if (r.loteamento) ui.loteamento = r.loteamento;
    }
    return depoisDeGravar(pageId, r, r.ok ? resumoLote(r) : "", false, "comprador");
  }
  function aoEscolherSolto(ev) {
    var t = ev.target, s = ui.soltar;
    if (!s || !t || !t.getAttribute) return;
    if (t.hasAttribute("data-pessoa")) s.pessoas[t.getAttribute("data-pessoa")] = t.value;
    else if (t.hasAttribute("data-arquivo")) s.arquivos.forEach(function (a) { if (a.id === t.getAttribute("data-arquivo")) a.escolha = t.value; });
    else return;
    pintar();
  }
  /* Anexar (soma) ou Trocar (o 1º arquivo substitui os do espaço, os outros somam): só guarda, não lê */
  async function anexarNoEspaco(pageId, espaco, trocar) {
    if (trocar && !window.confirm("Trocar o documento? Os arquivos atuais deste espaço serão removidos. A leitura acontece em Ler documentos.")) return;
    var grupoEsp = grupoDoEspaco(espaco);
    ui.ocupado = espaco; ui.ocupadoTexto = "escolha o arquivo…"; ui.msg = ""; ui.msgGrupo = grupoEsp; ui.resultados = null; pintar();
    var lista = await escolherArquivo(true);
    if (!lista || !lista.length) { if (mesmaCasa(pageId)) { ui.ocupado = null; pintar(); } return; }
    var r = { ok: false, erro: "SEM_ARQUIVO" }, feitos = 0, repetidos = 0;
    for (var i = 0; i < lista.length; i++) {
      if (mesmaCasa(pageId)) { ui.ocupadoTexto = "anexando " + (i + 1) + " de " + lista.length + "…"; pintar(); }
      var arq = await prepararArquivo(lista[i]);
      if (arq.erro) { r = { ok: false, erro: arq.erro }; break; }
      r = await chamarVenda({ action: "anexarDocumento", pageId: pageId, espaco: espaco, arquivo: arq, trocar: trocar && i === 0 }, 120000);
      if (!r.ok) break;
      if (r.duplicado) repetidos++; else feitos++;
    }
    /* 15/12/2026: o mesmo arquivo que já está no espaço não entra de novo (o servidor avisa duplicado) */
    var leAoAnexar = DOCS_EXTRA.some(function (d) { return d.id === espaco && d.leAoAnexar; });
    var texto = (feitos === 1 ? "Arquivo anexado" : feitos + " arquivos anexados") +
      (leAoAnexar || !feitos ? "." : " — clique em Ler documentos quando terminar de anexar.") +
      (repetidos ? " " + (repetidos === 1 ? "1 arquivo já estava anexado e não foi repetido." : repetidos + " arquivos já estavam anexados e não foram repetidos.") : "");
    if (!feitos && repetidos) texto = repetidos === 1 ? "Esse arquivo já estava anexado — não repeti." : "Esses arquivos já estavam anexados — não repeti.";
    if (feitos && !r.ok) {
      return depoisDeGravar(pageId, { ok: true }, feitos + " de " + lista.length + " anexados; o seguinte falhou: " + mensagemDeErro(r.erro, false, false, r), false, grupoEsp);
    }
    if (repetidos && !r.ok) {
      return depoisDeGravar(pageId, { ok: true }, repetidos + " já estava(m) anexado(s); o seguinte falhou: " + mensagemDeErro(r.erro, false, false, r), false, grupoEsp);
    }
    if (leAoAnexar && r.ok && r.leitura) texto += " " + textoCertidao(r.leitura);
    return depoisDeGravar(pageId, r, texto, false, grupoEsp);
  }
  /* certidão de casamento: o que a leitura gravou (estado civil dos compradores) */
  function textoCertidao(l) {
    if (!l.ok) return "A leitura da certidão falhou (" + String(l.erro || "") + ") — use Ler de novo.";
    var n = (l.preenchidos || []).length;
    return l.estadoCivil ? "Certidão lida: " + l.estadoCivil + (n ? " (" + n + (n === 1 ? " campo preenchido)" : " campos preenchidos)") : " (os campos já estavam preenchidos; Ler de novo regrava)") + " — confira."
      : "A certidão foi lida, mas o estado civil não ficou claro — confira à mão.";
  }
  /* ---- blocos Contrato / Assinatura / Mais Controle ----
   * Um conjunto por página: a casa da VENDAS no painel (#pn-body) ou, desde a entrega 7, a
   * linha do condomínio no cartão da "Planilha Casas Condomínio" (window.VendaBlocos.montar).
   * Cada conjunto guarda o próprio estado; `ativo(conjunto)` diz se ele ainda é o da tela —
   * resposta de um conjunto que saiu da tela é descartada. Ao abrir, os três estados são
   * pedidos em paralelo, uma vez só: redesenhar a tela (anexar de novo) não pede outra vez. */
  function novoUiC() { return { ocupadoContrato: null, faltas: null, campos: null, rascunho: {}, msg: "", testes: perfilTestes() }; }
  function novoUiM() { return { ocupado: null, msg: "", testes: perfilTestes() }; }
  /* ---- 27/10/2026: Termo de Pré-Reserva (só no condomínio, antes do contrato) ----
   * e = { conta, gerado, nome, valor, dataLimite } (preReservaEstado); u = { msg, faltas, ocupado, testes }.
   * Comandos: pr-salvar-conta (grava a conta para devolução na linha), pr-gerar, pr-ver (PDF pelo portal). */
  function brl(n) { return typeof n === "number" ? n.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : ""; }
  function dataBRpr(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
  /* lista para a busca do banco (código COMPE - nome); dá para digitar um que não esteja aqui */
  var BANCOS_BR = ["001 - BANCO DO BRASIL", "104 - CAIXA ECONÔMICA FEDERAL", "237 - BRADESCO", "341 - ITAÚ UNIBANCO", "033 - SANTANDER",
    "756 - SICOOB", "748 - SICREDI", "077 - BANCO INTER", "260 - NUBANK", "336 - C6 BANK", "290 - PAGBANK", "323 - MERCADO PAGO",
    "380 - PICPAY", "212 - BANCO ORIGINAL", "208 - BTG PACTUAL", "655 - BANCO BV", "422 - SAFRA", "070 - BRB", "041 - BANRISUL",
    "004 - BANCO DO NORDESTE", "003 - BANCO DA AMAZÔNIA", "021 - BANESTES", "136 - UNICRED", "085 - AILOS", "623 - BANCO PAN",
    "102 - XP INVESTIMENTOS", "348 - BANCO XP", "197 - STONE", "403 - CORA", "364 - EFÍ", "461 - ASAAS", "389 - MERCANTIL DO BRASIL",
    "707 - DAYCOVAL", "318 - BANCO BMG", "246 - ABC BRASIL", "634 - TRIBANCO", "121 - AGIBANK", "735 - NEON", "637 - SOFISA"];
  var TIPOS_CONTA_PR = ["corrente", "poupança", "pagamento"];
  /* campos da tela a partir do estado (o servidor manda contaCampos já desmontado) */
  function contaDaTela(e) {
    var o = (e && e.contaCampos) || {}, c = {};
    ["forma", "chave", "banco", "agencia", "conta", "tipo", "livre"].forEach(function (k) { c[k] = o[k] || ""; });
    return c;
  }
  /* ---- 28/10/2026: Conferência dos documentos (Conferencia.gs) ----
   * e = { feito, linhas, confirmados, em, por, atual } (conferenciaEstado); u = { ocupado, msg, testes }.
   * Comandos: d-conferir, d-abrir-<i> (o documento pelo portal), d-ok-<i> ("Conferi, está certo"). */
  /* 31/10/2026 (dono, etapa 4): aba Financeiro do cartão do condomínio — as parcelas da venda lidas do Mais Controle
   * (financeiroEstado no PORTAL-VENDA) para o coordenador comercial ver o que está pago, a vencer e em atraso.
   * e = { lancada, lidoEm, semLeitura, parcelas: [{ grupo, numero, de, vencimento, valor, valorCorrigido, situacao
   * ("paga" | "aberta" | "atrasada"), pagoEm, diasAtraso }] }; u = { filtro, msg, carregando, hoje }. */
  function htmlFinanceiro(e, u) {
    u = u || {};
    var h = '<div class="grp">Financeiro · parcelas no Mais Controle</div>';
    if (u.carregando || !e) return h + '<div class="vazio">' + esc(u.msg || "lendo as parcelas…") + "</div>";
    if (!e.lancada) return h + '<div class="vazio">A venda ainda não foi lançada no Mais Controle — as parcelas aparecem aqui depois do lançamento (aba Contrato).</div>';
    if (e.semLeitura || !(e.parcelas || []).length)
      return h + '<div class="vazio">Venda lançada no Mais Controle. A leitura diária das parcelas ainda não chegou para esta venda.</div>';
    function brl(v) { return "R$ " + Number(v || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
    function dt(s) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : esc(s || "—"); }
    var P = e.parcelas;
    function soma(k) { return P.filter(function (x) { return x.situacao === k; }).reduce(function (a, x) { return a + Number(x.valorCorrigido || x.valor || 0); }, 0); }
    function qt(k) { return P.filter(function (x) { return x.situacao === k; }).length; }
    var atr = P.filter(function (x) { return x.situacao === "atrasada"; });
    /* 31/10/2026 (dono): FGTS e Financiamento são pagamento único — "Única" em vez de "1/1" */
    function numero(x) { return /^(FGTS|Financiamento|FGTS\/Financiamento)$/.test(String(x.grupo)) ? "Única" : x.numero + "/" + x.de; }
    function dataHora(s) { var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] + " " + m[4] + ":" + m[5] : dt(s); }
    if (atr.length) h += '<div class="cd-falta"><b>' + atr.length + (atr.length > 1 ? " parcelas em atraso" : " parcela em atraso") + "</b> — a mais antiga: " +
      esc(atr[0].grupo) + " " + numero(atr[0]) + ", venceu em " + dt(atr[0].vencimento) + " (" + Number(atr[0].diasAtraso || 0) + " dias).</div>";
    h += '<div class="cd-kpis" style="margin-top:10px">' +
      '<div class="cd-kpi"><small>Pago</small><b>' + brl(soma("paga")) + "</b><span>" + qt("paga") + " parcelas</span></div>" +
      '<div class="cd-kpi"><small>Em atraso</small><b>' + brl(soma("atrasada")) + "</b><span>" + qt("atrasada") + " parcelas</span></div>" +
      '<div class="cd-kpi"><small>A vencer (corrigido)</small><b>' + brl(soma("aberta")) + "</b><span>" + qt("aberta") + " parcelas</span></div></div>";
    /* 31/10/2026 (dono, melhorias a–e): "Atualizado hoje às 17:14"; filtros com contagem (Em atraso em vermelho e só quando
     * houver); em Todas, um bloco recolhível por Tipo no lugar do "Mostrar as N"; a próxima parcela a vencer em destaque */
    var hoje = u.hoje || antHojeSP();
    function atualizado(s) {
      var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(String(s || ""));
      if (!m) return "";
      var dia = m[1] + "-" + m[2] + "-" + m[3], hora = m[4] + ":" + m[5];
      var d = new Date(Date.UTC(Number(hoje.slice(0, 4)), Number(hoje.slice(5, 7)) - 1, Number(hoje.slice(8, 10)) - 1));
      var ontem = d.getUTCFullYear() + "-" + ("0" + (d.getUTCMonth() + 1)).slice(-2) + "-" + ("0" + d.getUTCDate()).slice(-2);
      return dia === hoje ? "hoje às " + hora : dia === ontem ? "ontem às " + hora : "em " + m[3] + "/" + m[2] + "/" + m[1] + " às " + hora;
    }
    var prox = P.filter(function (x) { return x.situacao === "aberta"; })
      .sort(function (a, b) { return String(a.vencimento).localeCompare(String(b.vencimento)); })[0] || null;
    if (prox) h += '<div class="fin-prox-linha">Próxima: <b>' + esc(prox.grupo) + " " + esc(numero(prox)) + "</b> vence em <b>" + dt(prox.vencimento) +
      "</b> — " + brl(prox.valorCorrigido || prox.valor) + "</div>";
    var f = u.filtro || "todas", FILTROS = [["todas", "Todas", P.length], ["atrasada", "Em atraso", qt("atrasada")], ["aberta", "A vencer", qt("aberta")], ["paga", "Pagas", qt("paga")]];
    var quando = atualizado(e.lidoEm);
    h += '<div class="dz-linha">' + FILTROS.filter(function (x) { return x[2] || x[0] === "todas" || x[0] === f; }).map(function (x) {
      return '<button type="button" class="bt bt-mini' + (x[0] === f ? "" : " ghost") + (x[0] === "atrasada" ? " fin-atraso" : "") + '" data-acao="f-filtro-' + x[0] + '">' +
        x[1] + " (" + x[2] + ")</button>";
    }).join(" ") + (quando ? ' <span class="ass-data" title="lido do Mais Controle em ' + esc(dataHora(e.lidoEm)) + '">Atualizado ' + esc(quando) + "</span>" : "") + "</div>";
    var SIT = { paga: '<b class="ass-ok">✓ paga</b>', aberta: '<span class="ass-data">a vencer</span>', atrasada: '<b class="ass-rec">⚠ em atraso</b>' };
    /* 31/10/2026 (dono): Situação | Parcela | Tipo | Vencimento | Valor Original | Valor Corrigido */
    function tabela(lista) {
      return '<div style="overflow-x:auto"><table class="cd-fl vb-fin-tab"><thead><tr><th>Situação</th><th>Parcela</th><th>Tipo</th><th>Vencimento</th>' +
        '<th style="text-align:right">Valor Original</th><th style="text-align:right">Valor Corrigido</th></tr></thead><tbody>' +
        lista.map(function (x) {
          /* data-rot: no celular (vendas.html, < 600 px) cada parcela vira um bloco com o nome de cada campo */
          return "<tr" + (x === prox ? ' class="fin-prox"' : "") + '><td data-rot="Situação">' + (SIT[x.situacao] || esc(x.situacao)) +
            (x === prox ? ' <span class="fin-selo">próxima</span>' : "") +
            (x.situacao === "paga" && x.pagoEm ? ' <span class="ass-data">em ' + dt(x.pagoEm) + "</span>" : "") +
            (x.situacao === "atrasada" ? ' <span class="ass-data">' + Number(x.diasAtraso || 0) + " dias</span>" : "") +
            '</td><td data-rot="Parcela">' + esc(numero(x)) + '</td><td data-rot="Tipo">' + esc(x.grupo) + '</td><td data-rot="Vencimento">' + dt(x.vencimento) +
            '</td><td class="r" data-rot="Valor Original">' + brl(x.valor) + '</td><td class="r" data-rot="Valor Corrigido">' + brl(x.valorCorrigido || x.valor) + "</td></tr>";
        }).join("") + "</tbody></table></div>";
    }
    if (f !== "todas") h += tabela(P.filter(function (x) { return x.situacao === f; }));
    else {
      var ordem = [], grupos = {};
      P.forEach(function (x) { var g = String(x.grupo); if (!grupos[g]) { grupos[g] = []; ordem.push(g); } grupos[g].push(x); });
      h += ordem.map(function (g) {
        var ps = grupos[g], pagas = ps.filter(function (x) { return x.situacao === "paga"; }).length;
        var atrasos = ps.filter(function (x) { return x.situacao === "atrasada"; }).length;
        var total = ps.reduce(function (a, x) { return a + Number(x.valorCorrigido || x.valor || 0); }, 0);
        var aberto = atrasos || ps.indexOf(prox) >= 0;
        return '<details class="cd-dobra fin-grupo"' + (aberto ? " open" : "") + "><summary>" + esc(g) + ' <span class="ass-data">' + pagas + " de " + ps.length +
          (ps.length > 1 ? " pagas" : " paga") + (atrasos ? ' · <b class="ass-rec">' + atrasos + " em atraso</b>" : "") + " · " + brl(total) + "</span></summary><div>" + tabela(ps) + "</div></details>";
      }).join("");
    }
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    return h;
  }
  /* ---- 31/10/2026: Antecipação de parcelas (spec v2, etapa "simular") — aba Financeiro do cartão do condomínio ----
   * e = resposta do antecipacaoEstado ({ pode, motivo, retrato, lido, velho, processando, erroRobo, temFiador });
   * u = { vendaId, aberto, modo, valor, dataPg, hoje, parcelaId, quantas, tabela, ocupado, lendo, msg, texto, copia, testes }.
   * A conta roda AQUI, no navegador (venda/Antecipacao.js, a mesma do servidor): digitar valor, data ou jeito não chama o
   * servidor. O servidor refaz a conta antes de devolver o texto (antecipacaoTexto). Comandos (data-acao): an-abrir, an-ler, an-modo, an-usar,
   * an-todas, an-ultimas, an-tabela, an-msg, an-copiar. Campos (data-an): valor, data, parcela, quantas. */
  function ANT() { return typeof Antecipacao !== "undefined" ? Antecipacao : require("./venda/Antecipacao.js"); }
  function antR(n) { return "R$ " + Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function antNumBR(n) { return Number(n || 0).toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function antData(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "/" + m[2] + "/" + m[1] : ""; }
  function antDiaMes(iso) { var m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? m[3] + "/" + m[2] : ""; }
  function antMesAno(iso) {
    var M = ["jan", "fev", "mar", "abr", "mai", "jun", "jul", "ago", "set", "out", "nov", "dez"], m = /^(\d{4})-(\d{2})/.exec(String(iso || ""));
    return m && M[Number(m[2]) - 1] ? M[Number(m[2]) - 1] + "/" + m[1] : "";
  }
  function antLido(s) {
    var m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}:\d{2})/.exec(String(s || ""));
    return m ? m[3] + "/" + m[2] + "/" + m[1] + " " + m[4] : antData(s);
  }
  /* hoje em São Paulo, "aaaa-mm-dd" */
  function antHojeSP() {
    var s = "";
    try { s = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date()); } catch (e) { s = ""; }
    if (/^\d{4}-\d{2}-\d{2}$/.test(s)) return s;
    var d = new Date(), p = function (n) { return (n < 10 ? "0" : "") + n; };
    return d.getFullYear() + "-" + p(d.getMonth() + 1) + "-" + p(d.getDate());
  }
  /* último dia do mês de `hoje`, "aaaa-mm-dd" */
  function antFimDoMes(hoje) {
    var m = /^(\d{4})-(\d{2})-\d{2}$/.exec(String(hoje || ""));
    if (!m) return "";
    var d = new Date(Date.UTC(Number(m[1]), Number(m[2]), 0)).getUTCDate();
    return m[1] + "-" + m[2] + "-" + (d < 10 ? "0" : "") + d;
  }
  function novoUiA() {
    var h = antHojeSP();
    return { vendaId: "", aberto: false, modo: "B", valor: "", hoje: h, dataPg: h, parcelaId: "", quantas: "", tabela: false,
             ocupado: null, lendo: false, msg: "", texto: null, copia: "", testes: perfilTestes() };
  }
  /* campos que faltam viram o padrão (hoje, jeito B); data vazia continua vazia (a tela avisa) */
  function antNorm(u) {
    var o = {}, k;
    for (k in (u || {})) o[k] = u[k];
    o.hoje = o.hoje || antHojeSP();
    o.dataPg = o.dataPg == null ? o.hoje : o.dataPg;
    o.modo = /^[ABCDE]$/.test(String(o.modo)) ? o.modo : "B";
    o.valor = o.valor == null ? "" : o.valor;
    o.quantas = o.quantas == null ? "" : String(o.quantas);
    return o;
  }
  /* "as últimas N": vazio = todas; texto → inteiro de 1 até o máximo, senão erro */
  function antQuantas(t, max) {
    var s = String(t == null ? "" : t).trim();
    if (!s) return { n: null };
    if (!/^\d{1,3}$/.test(s)) return { erro: true };
    var n = Number(s);
    return n >= 1 && n <= max ? { n: n } : { erro: true };
  }
  /* Os cinco jeitos para o valor, a data e as escolhas da tela. Tudo local: nenhuma chamada ao servidor. */
  function antCalcular(retrato, u) {
    var A = ANT(), d = u.dataPg, fim = antFimDoMes(u.hoje);
    var o = { erroData: "", sit: null, res: {}, parcelaId: "", quantas: null };
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(d || "")) || d < u.hoje || d > fim) {
      o.erroData = "Escolha a data do pagamento: de hoje (" + antData(u.hoje) + ") até o fim do mês (" + antData(fim) + ").";
      return o;
    }
    var sit, valor, bal;
    try { sit = A.situacao(retrato, d); valor = A.lerValor(u.valor); } catch (e) { o.erroData = "O retrato da venda não está legível. Clique em Ler de novo do ERP."; return o; }
    o.sit = sit; bal = sit.balaoes;
    o.parcelaId = bal.some(function (x) { return x.id === u.parcelaId; }) ? u.parcelaId : (bal.length ? bal[0].id : "");
    var q = antQuantas(u.quantas, sit.posAbertas);
    o.quantas = q.n == null ? null : q.n;
    ["A", "B", "C", "D", "E"].forEach(function (m) {
      var r;
      if (m === "D" && !bal.length) r = { ok: false, erro: "SEM_BALAO" };
      else if (m === "E" && !sit.temPos) r = { ok: false, erro: "SEM_POS_CHAVES" };
      else if (m === "E" && q.erro) r = { ok: false, erro: "QUANTAS_INVALIDA" };
      else if (m !== "E" && valor == null) r = { ok: false, erro: String(u.valor || "").trim() ? "VALOR_INVALIDO" : "SEM_VALOR" };
      else {
        try { r = A.simular(retrato, { modo: m, valor: valor, dataPg: d, parcelaId: m === "D" ? o.parcelaId : undefined, quantas: m === "E" ? o.quantas : null }); }
        catch (e2) { r = { ok: false, erro: "RETRATO_INCOERENTE" }; }
      }
      o.res[m] = r;
    });
    return o;
  }
  function antErroCartao(m, r, c) {
    var e = r.erro;
    if (e === "SEM_VALOR") return "Digite o valor para ver como fica.";
    if (e === "VALOR_INVALIDO") return "Valor inválido. Digite assim: 30.000,00.";
    if (e === "VALOR_ACIMA_DO_SALDO") return m === "D" ? "O valor é maior do que o balão escolhido." : "O valor é maior do que o saldo em aberto (" + antR(c.sit.saldo) + ").";
    if (e === "SEM_BALAO") return "Não há balão em aberto depois dessa data.";
    if (e === "SEM_POS_CHAVES") return "Esta venda não tem parcelas depois das chaves em aberto.";
    if (e === "QUANTAS_INVALIDA") return "Digite quantas parcelas quitar, de 1 a " + c.sit.posAbertas + ".";
    if (e === "NAO_FECHA") {
      var s = (r.sugestoes || []).map(function (v) {
        return '<button type="button" class="bt bt-mini" data-acao="an-usar" data-valor="' + Number(v).toFixed(2) + '">Usar ' + antR(v) + "</button>";
      }).join(" ");
      return s ? "Esse valor não fecha ao centavo nas parcelas que ficam. Use " + (r.sugestoes || []).map(antR).join(" ou ") + ". " + s
               : "Esse valor não fecha ao centavo nas parcelas que ficam. Mude um pouco o valor.";
    }
    if (e === "TRAVA") return "Esse jeito não passa nas travas do fiador: " + esc((r.travas || []).join("; ")) + ".";
    if (e === "RETRATO_INCOERENTE") return "O retrato lido do ERP não fecha na conta. Clique em Ler de novo do ERP.";
    return "Não consegui calcular esse jeito. Clique em Ler de novo do ERP e tente de novo.";
  }
  /* a frase "para o cliente" de cada cartão */
  function antFrase(m, r, c) {
    if (!r.ok) return antErroCartao(m, r, c);
    var rs = r.resumo || {}, sit = c.sit;
    var fim = rs.proximo ? "Próximo pagamento: " + antData(rs.proximo.data) + ", " + antR(rs.proximo.valor) +
      (rs.ultimo ? ". Última parcela: " + antData(rs.ultimo.data) + ", " + antR(rs.ultimo.valor) + "." : ".") : "Não fica nenhuma parcela a pagar.";
    if (m === "A") return "Paga as próximas parcelas, na ordem do vencimento. " + fim;
    if (m === "B") return "Todas as parcelas que faltam diminuem na mesma proporção, nas mesmas datas. " + fim;
    if (m === "C") return "Paga de trás para frente: o pagamento termina antes. " + fim;
    if (m === "D") {
      var al = r.depois.filter(function (x) { return x.id === c.parcelaId; })[0];
      if (!al) return fim;
      if (al.acao === "quita")
        return "O balão de " + antData(al.data) + " era " + antR(al.rawAntes) + " no contrato. Com a correção da obra até hoje ele está em " +
               antR(al.valorAntes) + ". Pagando agora, ele para de corrigir.";
      return "Pagando " + antR(r.valor) + ", o balão de " + antData(al.data) + " continua em " + antMesAno(al.data) + " e fica em " +
             antR(al.valor) + " hoje (segue corrigido daqui para frente).";
    }
    var n = r.depois.filter(function (x) { return x.acao === "quita"; }).length, todas = n === sit.posAbertas;
    return "Quitando " + (todas ? "as " + n + " parcelas" : (n === 1 ? "a última parcela" : "as últimas " + n + " parcelas")) +
           " depois das chaves hoje, você paga " + antR(r.valor) + " e não paga mais os juros de 1% ao mês " + (n === 1 ? "dela" : "delas") + ". " +
           (todas ? "Depois das chaves não fica nada a pagar." : "As primeiras continuam nas datas de sempre.");
  }
  /* o que só aparece no cartão escolhido: o balão (D) e quantas pós-chaves (E) */
  function antControles(m, c, u) {
    /* o .cd-and do vendas.html põe input{width:100%} e label em maiúsculas: rádios e rótulos voltam ao normal */
    var h = "", ROT = "display:inline;text-transform:none;font-size:inherit;font-weight:400;margin-right:12px";
    if (m === "D") {
      h += '<div class="dz-linha"><b>Qual balão?</b></div>' + c.sit.balaoes.map(function (b) {
        return '<div class="dz-linha"><label style="' + ROT + '"><input type="radio" style="width:auto" name="an-par" data-an="parcela" value="' + esc(b.id) + '"' +
          (b.id === c.parcelaId ? " checked" : "") + "> Balão de " + antData(b.data) + " · " + antR(b.valor) + " hoje</label></div>";
      }).join("");
      var al = c.sit.balaoes.filter(function (b) { return b.id === c.parcelaId; })[0];
      if (al) h += '<div class="dz-linha"><button type="button" class="bt bt-mini ghost" data-acao="an-usar" data-valor="' + Number(al.valor).toFixed(2) +
        '">Quitar o balão inteiro (' + antR(al.valor) + ")</button></div>";
    }
    if (m === "E") {
      var todas = !String(u.quantas).trim();
      h += '<div class="dz-linha"><label style="' + ROT + '"><input type="radio" style="width:auto" name="an-e" data-acao="an-todas"' + (todas ? " checked" : "") +
        "> Todas as " + c.sit.posAbertas + " parcelas depois das chaves</label></div>" +
        '<div class="dz-linha"><label style="' + ROT + '"><input type="radio" style="width:auto" name="an-e" data-acao="an-ultimas"' + (todas ? "" : " checked") + "> Só as últimas</label> " +
        '<input type="text" id="ant-quantas" data-an="quantas" inputmode="numeric" maxlength="3" size="3" style="max-width:70px" value="' + esc(u.quantas) + '"> parcelas</div>';
    }
    return h;
  }
  function antCartao(m, c, u) {
    var NOME = { A: "Pagar as próximas", B: "Diminuir todas", C: "Terminar antes", D: "Quitar um balão", E: "Quitar as pós-chaves" };
    var DESC = { A: "Quita na ordem do vencimento. As do fim ficam iguais.", B: "Todas as que faltam caem na mesma proporção. Datas iguais.",
                 C: "Quita de trás para frente. As do começo ficam iguais.", D: "O cliente escolhe o balão e paga tudo ou parte dele.",
                 E: "Paga todas as pós-chaves de uma vez, ou só as últimas." };
    var r = c.res[m], sel = u.modo === m, off = r.erro === "SEM_BALAO" || r.erro === "SEM_POS_CHAVES";
    var h = '<div class="cd-and an-card" data-an-card="' + m + '"' + (sel ? ' style="border-width:3px"' : "") + ">" +
      '<div class="dz-linha"><button type="button" class="bt bt-mini' + (sel ? "" : " ghost") + '" data-acao="an-modo" data-modo="' + m + '"' + (off ? " disabled" : "") + ">" +
      (sel ? "✓ " : "") + m + " · " + NOME[m] + "</button></div>" +
      '<div class="dz-nota">' + DESC[m] + "</div>";
    if (sel && !off) h += antControles(m, c, u);
    return h + '<div class="an-frase" style="margin-top:6px">' + antFrase(m, r, c) + "</div></div>";
  }
  /* parcela por parcela (só o que muda). "ajuste de centavo": parcela que o cliente não escolheu e que caiu até 5 centavos
   * só para a soma fechar ao centavo (a divisa de A e C é a escolhida; B e D só têm parcelas escolhidas) */
  function antTabela(r, c) {
    var TIPO = { pre: "Pré-chaves", balao: "Balão", pos: "Pós-chaves" };
    var ids = {}, reduz = r.depois.filter(function (x) { return x.acao === "reduz"; });
    c.sit.elegiveis.forEach(function (x) { ids[x.id] = true; });
    function queda(x) { return x.valorAntes - x.valor; }
    /* A e C: a parcela escolhida (a divisa) cai o que sobra; as outras "reduz" de até 5 centavos são só o ajuste da soma */
    function ajuste(x) {
      return (r.modo === "A" || r.modo === "C") && queda(x) <= 0.05 + 1e-9 &&
        reduz.some(function (o) { return o !== x && queda(o) > queda(x) + 1e-9; });
    }
    var linhas = r.depois.filter(function (x) { return x.acao !== "igual"; }).sort(function (a, b) {
      if (a.data !== b.data) return a.data < b.data ? -1 : 1;
      return a.tipo !== b.tipo ? (a.tipo < b.tipo ? -1 : 1) : (String(a.id) < String(b.id) ? -1 : 1);
    });
    var iguais = Object.keys(ids).length - linhas.filter(function (x) { return ids[x.id]; }).length;
    var h = '<div style="overflow-x:auto"><table class="cd-fl"><thead><tr><th>Vencimento</th><th>Parcela</th><th style="text-align:right">Antes</th>' +
      '<th style="text-align:right">Depois</th><th>O que muda</th></tr></thead><tbody>';
    linhas.forEach(function (x) {
      var obs = x.acao === "quita" ? "paga agora" : (ajuste(x) ? "ajuste de centavo" : "diminui");
      h += "<tr><td>" + antData(x.data) + "</td><td>" + (TIPO[x.tipo] || esc(x.tipo)) + '</td><td class="r">' + antR(x.valorAntes) + '</td><td class="r">' +
        (x.acao === "quita" ? "quitada" : antR(x.valor)) + "</td><td>" + obs + "</td></tr>";
    });
    return h + "</tbody></table></div>" +
      '<div class="dz-linha dz-nota">' + (iguais === 1 ? "1 parcela continua como está." : iguais + " parcelas continuam como estão.") + "</div>";
  }
  function antMsg(u) { return u.msg ? '<div class="dz-msg">' + esc(u.msg) + "</div>" : ""; }
  /* a parte que muda ao digitar (tudo menos os campos de valor e data) */
  function htmlAntResultado(e, u0) {
    var u = antNorm(u0), c = antCalcular(e.retrato, u), h = "";
    if (c.erroData) return '<div class="dz-aviso">' + esc(c.erroData) + "</div>" + antMsg(u);
    h += '<div class="dz-linha"><span>Saldo corrigido em aberto: <b>' + antR(c.sit.saldo) + "</b> em " + c.sit.elegiveis.length + " parcelas</span></div>";
    var v = c.sit.vencidas;
    if (v.length) {
      var tot = v.reduce(function (s, x) { return s + Number(x.valor || 0); }, 0), velha = v.map(function (x) { return x.data; }).sort()[0];
      h += '<div class="cd-falta">' + (v.length === 1
        ? "Há parcela vencida de " + antR(tot) + " (" + antDiaMes(velha) + "). Ela fica fora da antecipação; cobre primeiro."
        : "Há " + v.length + " parcelas vencidas, somando " + antR(tot) + " (a mais antiga de " + antDiaMes(velha) + "). Elas ficam fora da antecipação; cobre primeiro.") + "</div>";
    }
    ["A", "B", "C", "D", "E"].forEach(function (m) { h += antCartao(m, c, u); });
    var sel = c.res[u.modo], ok = !!(sel && sel.ok);
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini ghost" data-acao="an-tabela"' + (ok ? "" : " disabled") + ">" +
      (u.tabela ? "Esconder a tabela" : "Ver parcela por parcela") + "</button> " +
      '<button type="button" class="bt bt-mini" data-acao="an-msg"' + (ok && !u.ocupado ? "" : " disabled") + ">Copiar mensagem</button>" +
      (u.ocupado === "msg" ? " <b>montando a mensagem…</b>" : "") + "</div>";
    if (ok && u.tabela) h += antTabela(sel, c);
    /* 31/10/2026 (dono): a antecipação não gera PDF; a mensagem do WhatsApp é copiada e fica à mostra para copiar de novo */
    if (u.texto) {
      h += '<div class="dz-linha"><span><b>Mensagem para o WhatsApp:</b></span></div>' +
        '<div class="dz-linha"><textarea id="ant-texto" readonly rows="6" style="width:100%;box-sizing:border-box;font:inherit">' + esc(u.texto) + "</textarea></div>" +
        '<div class="dz-linha"><button type="button" class="bt bt-mini ghost" data-acao="an-copiar">Copiar de novo</button></div>' +
        (u.copia === "ok" ? '<div class="dz-msg" role="status">Mensagem copiada</div>'
          : u.copia === "manual" ? '<div class="dz-msg" role="status">Selecione e copie (Ctrl+C)</div>' : "");
    }
    return h + antMsg(u);
  }
  function htmlAntPainel(e, u0) {
    var u = antNorm(u0), h = "";
    if (!e) {
      return '<div class="vazio">' + esc(u.msg || "abrindo a simulação…") + "</div>" +
        (u.msg && u.ocupado !== "estado" ? '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="an-abrir" data-tentar="1">Tentar de novo</button></div>' : "");
    }
    h += '<div class="dz-linha"><b>' + (e.temFiador ? "Com fiador: travas ligadas" : "Sem fiador (24x): travas ligadas") + "</b></div>" +
      '<div class="dz-linha dz-nota">Não dá por aqui: mudar data de balão, dividir balão nas mensais, esticar prazo. ' +
      "Isso é renegociação e precisa de aditivo assinado por todos, inclusive os fiadores.</div>";
    if (!e.pode) return h + '<div class="dz-aviso">' + esc(e.motivo || "Esta venda ainda não pode antecipar.") + "</div>";
    var bom = !!(e.retrato && !e.velho && !e.processando);
    h += '<div class="dz-linha"><span class="dz-rot">' + (e.lido ? "Lido do ERP em " + antLido(e.lido) : "Ainda não lido do ERP") + "</span>" +
      '<button type="button" class="bt bt-mini ghost" data-acao="an-ler"' + (u.lendo || e.processando || u.testes ? " disabled" : "") + ">Ler de novo do ERP</button></div>";
    if (!bom) {
      var t;
      if (e.processando || u.lendo) t = "Lendo a venda no ERP… leva cerca de 1 minuto. A tela confere sozinha a cada 10 segundos.";
      else if (e.erroRobo && !e.retrato) t = "A leitura da venda no ERP falhou (" + e.erroRobo + "). Clique em Ler de novo do ERP.";
      else if (e.lido) t = "A última leitura é de " + antData(e.lido) + ", de outro mês. Clique em Ler de novo do ERP (cerca de 1 minuto) para simular com os valores de hoje.";
      else t = "A venda ainda não foi lida do ERP neste mês. Clique em Ler de novo do ERP (cerca de 1 minuto).";
      h += '<div class="dz-aviso">' + esc(t) + "</div>";
      if (e.retrato && e.erroRobo && !e.processando && !u.lendo) h += '<div class="dz-linha dz-nota">A última tentativa de ler de novo falhou: ' + esc(e.erroRobo) + "</div>";
      return h + antMsg(u);
    }
    if (e.erroRobo) h += '<div class="dz-linha dz-nota">Aviso: a última tentativa de ler de novo falhou (' + esc(e.erroRobo) + "). Os valores abaixo são da leitura de " + esc(antLido(e.lido)) + ".</div>";
    h += '<div class="cd-and"><div class="grid">' +
      (u.modo !== "E" ? '<div><label for="ant-valor">Valor a antecipar (R$)</label><input type="text" id="ant-valor" data-an="valor" inputmode="decimal" autocomplete="off" placeholder="30.000,00" value="' + esc(u.valor) + '"></div>' : "") +
      '<div><label for="ant-data">Data do pagamento</label><input type="date" id="ant-data" data-an="data" min="' + esc(u.hoje) + '" max="' + esc(antFimDoMes(u.hoje)) + '" value="' + esc(u.dataPg) + '"></div>' +
      "</div></div>";
    return h + '<div class="an-res">' + htmlAntResultado(e, u) + "</div>";
  }
  /* o bloco da aba Financeiro: sem vendaId (venda não lançada no Mais Controle) não desenha nada */
  function htmlAntecipacao(e, u) {
    u = u || {};
    if (!u.vendaId) return "";
    /* 31/10: o portal no ar ainda não tem as ações da antecipação (ACAO_DESCONHECIDA): só o aviso, nenhum botão */
    if (u.semBackend) return '<div class="grp">Antecipação de parcelas</div><div class="dz-aviso">' + esc(antSemBackendMsg()) + "</div>";
    var h = '<div class="grp">Antecipação de parcelas</div><div class="dz-linha"><button type="button" class="bt bt-mini' + (u.aberto ? " ghost" : "") + '" data-acao="an-abrir"' +
      (u.ocupado === "estado" ? " disabled" : "") + ">" + (u.aberto ? "Fechar a simulação" : "Antecipar parcelas") + "</button>" +
      (u.ocupado === "estado" ? " <b>abrindo…</b>" : "") + "</div>";
    return u.aberto ? h + htmlAntPainel(e, u) : h;
  }
  function antSemBackendMsg() { return "A antecipação ainda não está ligada neste portal."; }
  function antSemBackend(r) { return !!(r && r.ok === false && /ACAO_DESCONHECIDA/.test(String(r.erro || ""))); }
  function mensagemAnt(r) {
    if (antSemBackend(r)) return antSemBackendMsg();
    var M = { RETRATO_VELHO: "A leitura da venda é de outro mês. Clique em Ler de novo do ERP.",
              DATA_FORA_DO_MES: "A data do pagamento tem de ficar entre hoje e o fim deste mês.",
              NAO_FECHA: "Esse valor não fecha ao centavo nas parcelas que ficam. Mude o valor e tente de novo.",
              QUANTAS_INVALIDA: "Digite quantas parcelas quitar: um número inteiro, de 1 até o total em aberto.",
              VALOR_ACIMA_DO_SALDO: "O valor é maior do que pode ser antecipado nesse jeito.",
              VALOR_INVALIDO: "Valor inválido. Digite assim: 30.000,00.",
              PARCELA_INVALIDA: "Essa parcela não está em aberto. Escolha o balão de novo.",
              SEM_POS_CHAVES: "Esta venda não tem parcelas depois das chaves em aberto.",
              DATA_INVALIDA: "Data do pagamento inválida. Escolha uma data de hoje até o fim do mês.",
              MODO_INVALIDO: "Jeito de antecipar inválido. Escolha um dos cinco jeitos.",
              RETRATO_PROCESSANDO: "A leitura da venda já está em andamento.",
              SEM_RETRATO: "A venda ainda não foi lida do ERP. Clique em Ler de novo do ERP.",
              FILA_NAO_CONFIGURADA: "A fila de leitura do robô ainda não está ligada neste ambiente — avise o desenvolvedor.",
              BASE_ANTECIPACOES_NAO_CONFIGURADA: "A base ANTECIPAÇÕES ainda não está ligada neste ambiente — avise o desenvolvedor.",
              REGISTRO_FALHOU: "Não consegui registrar a simulação no Notion — tente de novo.",
              ANEXO_FALHOU: "Não consegui guardar o PDF — tente de novo.",
              TRAVA: "Esse jeito não passa nas travas do fiador.",
              RETRATO_INCOERENTE: "O retrato lido do ERP não fecha na conta. Clique em Ler de novo do ERP." };
    var e = String((r && r.erro) || "");
    if (e === "NAO_PODE") return String((r && r.motivo) || "Esta venda ainda não pode antecipar.");
    return M[e] || mensagemContrato(r);
  }
  /* 31/10/2026 (dono): "Corrigir aqui" — o campo da venda que alimenta a linha, aberto na própria conferência.
   * c = { i, carregando, erro, campos: [{ coluna, rotulo, valor, opcoes }] } (corrigirConferenciaCampos). */
  function htmlCorrigir(l, c, dis) {
    if (c.carregando) return '<div class="dz-linha"><b>abrindo o campo…</b></div>';
    if (c.erro) return '<div class="dz-aviso">' + esc(c.erro) + '</div><div class="dz-linha"><button type="button" class="bt ghost bt-mini" data-acao="d-corr-cancelar">Fechar</button></div>';
    var h = (c.campos || []).map(function (x) {
      var attr = ' data-corr-col="' + esc(x.coluna) + '"' + dis, inp;
      if (x.opcoes && x.opcoes.length) {
        /* o valor de hoje fica na lista mesmo fora das opções (não some ao abrir) */
        var ops = x.valor && x.opcoes.indexOf(x.valor) < 0 ? [x.valor].concat(x.opcoes) : x.opcoes;
        inp = "<select" + attr + '><option value="">—</option>' + ops.map(function (o) {
          return '<option value="' + esc(o) + '"' + (o === x.valor ? " selected" : "") + ">" + esc(o) + "</option>";
        }).join("") + "</select>";
      } else inp = '<input type="text" maxlength="300" style="flex:1 1 240px"' + attr + ' value="' + esc(x.valor || "") + '">';
      return '<div class="dz-linha"><label class="dz-rot" style="flex:0 0 90px">' + esc(x.rotulo) + "</label>" + inp + "</div>";
    }).join("");
    var cols = (c.campos || []).map(function (x) { return x.coluna; }).join(", ");
    h += '<div class="dz-aviso">Grava em ' + esc(cols) + " na venda. Depois, gere o contrato de novo; se ele já foi para a Clicksign, cancele o envelope e envie de novo.</div>";
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="d-corr-salvar"' + dis + ">Salvar correção</button> " +
      ((c.campos || []).length === 1 && l.lido && !(c.campos[0].opcoes && c.campos[0].opcoes.length)
        ? '<button type="button" class="bt ghost bt-mini" data-acao="d-corr-usar"' + dis + ">Usar o do documento</button> " : "") +
      '<button type="button" class="bt ghost bt-mini" data-acao="d-corr-cancelar">Cancelar</button></div>';
    return h;
  }
  /* 22/12/2026 (dono): divergência ou documento não anexado trava o contrato; só ADM ou gestor comercial libera, com motivo */
  function soAdm(l) { return l.situacao === "diverge" || (l.situacao === "ilegivel" && (l.semArquivo === true || l.motivo === "documento não anexado")); }
  function perfilAdm() {
    var s = (typeof sessao === "function") ? sessao() : null;
    return !!(s && /^(ADM|MASTER)$/i.test(String(s.tipo || "")));
  }
  function htmlConferencia(e, u) {
    /* dentro da função: o node (testes) não roda as atribuições desta parte do arquivo */
    var SIT_CONF = { ok: ["ass-ok", "✓ confere"], diverge: ["ass-recusou", "⚠ diverge"], ilegivel: ["ass-pend", "? ilegível"],
                     falta: ["ass-recusou", "✗ falta no cadastro"] };   /* 07/11/2026: vazio no cadastro, lido no documento */
    var SIT_SEM_ARQUIVO = ["ass-pend", "✗ não anexado"];   /* 01/11/2026 (H2): sem documento não é ilegível */
    u = u || {};
    var h = '<div class="grp">Conferência dos documentos</div>';
    if (!e) return h + '<div class="vazio">' + esc(u.msg || "carregando…") + "</div>";
    var trava = u.testes || !!u.ocupado, dis = trava ? " disabled" : "";
    if (u.ocupado === "conferir") h += '<div class="dz-linha"><b>lendo os documentos pela IA… (até 1 minuto)</b></div>';
    if (!e.feito) {
      h += '<div class="dz-linha">Ainda não conferido.</div>';   /* 31/10/2026 (dono): sem texto explicativo */
    } else {
      var dq = new Date(e.em || ""), quando = isNaN(dq) ? "" : dq.toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });   /* hora local, não UTC */
      h += '<div class="dz-linha"><span class="dz-rot">Conferido em ' + esc(quando) + (e.por ? " por " + esc(e.por) : "") + "</span></div>";
      /* 03/11/2026: documentos que chegaram (ou saíram) depois dela também a deixam velha */
      if (e.anexosMudaram) h += '<div class="dz-aviso">Os documentos anexados mudaram depois desta conferência — confira de novo.</div>';
      else if (!e.atual) h += '<div class="dz-aviso">Os dados mudaram depois desta conferência — confira de novo.</div>';
      h += '<div style="overflow-x:auto"><table class="dz-tab" style="width:100%;border-collapse:collapse;font-size:13px">' +
        "<tr><th>Pessoa · documento</th><th>Campo</th><th>No contrato</th><th>No documento</th><th>Situação</th></tr>" +
        (e.linhas || []).map(function (l, i) {
          var semDoc = l.situacao === "ilegivel" && (l.semArquivo || l.motivo === "documento não anexado");
          var s = semDoc ? SIT_SEM_ARQUIVO : (SIT_CONF[l.situacao] || SIT_CONF.ilegivel), conf = (e.confirmados || {})[i];
          var acao = "";
          if (conf && soAdm(l) && !conf.motivo) conf = null;   /* liberação antiga sem motivo não vale mais */
          if (l.situacao !== "ok") {
            acao = conf ? '<div class="ass-data">conferido' + (conf.por ? " por " + esc(conf.por) : "") + (conf.motivo ? ": " + esc(conf.motivo) : "") + "</div>"
              : '<div><button type="button" class="bt bt-mini" data-acao="d-corr-' + i + '"' + dis + ">Corrigir aqui</button> " +
                '<button type="button" class="bt ghost bt-mini" data-acao="d-abrir-' + i + '"' + dis + ">Abrir documento</button> " +
                (!soAdm(l) ? '<button type="button" class="bt bt-mini" data-acao="d-ok-' + i + '"' + dis + ">Conferi, está certo</button></div>"
                  : (e.podeLiberar || u.adm) ? '<button type="button" class="bt ghost bt-mini" data-acao="d-ok-' + i + '"' + dis + ">Liberar com motivo</button></div>"
                  : '</div><div class="ass-data">só ADM ou gestor comercial libera</div>');
          }
          /* data-rot: no celular (vendas.html, < 600 px) cada linha vira um bloco com o nome de cada campo */
          return '<tr><td data-rot="Pessoa · documento">' + esc(l.pessoa) + " · " + esc(l.documento) + '</td><td data-rot="Campo">' + esc(l.rotulo) +
            '</td><td data-rot="No contrato">' + (l.esperado ? esc(l.esperado) : '<span class="ass-data">vazio</span>') +
            '</td><td data-rot="No documento">' + (l.lido ? esc(l.lido) : '<span class="ass-data">' + esc(l.motivo || "não lido") + "</span>") +
            '</td><td data-rot="Situação"><b class="' + s[0] + '">' + s[1] + "</b>" + acao + "</td></tr>" +
            (u.corr && u.corr.i === i ? '<tr class="dz-corr"><td colspan="5">' + htmlCorrigir(l, u.corr, dis) + "</td></tr>" : "");
        }).join("") + "</table></div>";
    }
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="d-conferir"' + dis + ">" +
      (e.feito ? "Conferir de novo" : "Conferir documentos") + "</button></div>";
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    return h;
  }
  /* 01/11/2026: max = hoje no campo da data — só conveniência; quem barra de verdade é o servidor (hora de São Paulo) */
  function hojePR() {
    try {
      var p = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
      return /^\d{4}-\d{2}-\d{2}$/.test(p) ? p : "";
    } catch (e) { return ""; }
  }
  function maxHojePR() { var p = hojePR(); return p ? ' max="' + p + '"' : ""; }
  function minHojePR() { var p = hojePR(); return p ? ' min="' + p + '"' : ""; }
  /* 06/11/2026 (dono): a DATA LIMITE vem sugerida como hoje + 5 dias corridos (o prazo da reserva); dá para mudar */
  function sugestaoLimitePR() {
    var DIAS = 5;   /* dentro da função: o módulo do node sai antes de as var lá de baixo receberem valor */
    var h = hojePR(); if (!h) return "";
    var d = new Date(Date.UTC(+h.slice(0, 4), +h.slice(5, 7) - 1, +h.slice(8, 10) + DIAS));
    return d.toISOString().slice(0, 10);
  }
  /* 06/11: os três campos do termo (valor, data do pagamento e data limite) — no cartão e na pergunta do Reservar */
  function camposPagPR(pg, dis) {
    return '<label><span>Valor da reserva (R$)</span>' +
      '<input type="text" data-pr-p="valor" inputmode="decimal" maxlength="15" style="width:130px" placeholder="0,00" value="' + esc(pg.valor || "") + '"' + dis + "></label>" +
      '<label><span>Data do pagamento</span>' +
      '<input type="date" data-pr-p="data"' + maxHojePR() + ' value="' + esc(pg.data || "") + '"' + dis + "></label>" +
      '<label><span>Data limite do termo</span>' +
      '<input type="date" data-pr-p="limite"' + minHojePR() + ' value="' + esc(pg.limite || "") + '"' + dis + "></label>";
  }
  /* 06/11/2026 (dono): a janela que abre depois do Reservar — os três campos e "Gerar termo" (salva e gera de uma vez) */
  function htmlPreReservaRapida(e, u) {
    var trava = u.testes || !!u.ocupado, dis = trava ? " disabled" : "";
    var pg = u.pagDigitado || { valor: brl(e.valor), data: e.dataPagamento || hojePR(), limite: e.dataLimiteDigitada || sugestaoLimitePR() };
    var h = '<div class="grp">Termo de reserva</div>' +
      '<div class="dz-linha dz-rot">Sem contrato gerado até a data limite, a reserva cai sozinha no fim desse dia.</div>' +
      '<div class="dz-linha dz-pr-pag">' + camposPagPR(pg, dis) + "</div>";
    if (u.ocupado === "rapido") h += '<div class="dz-linha"><b>salvando e gerando o termo… (até 1 minuto)</b></div>';
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="pr-rapido-gerar"' + dis + ">Gerar termo</button> " +
      '<button type="button" class="bt ghost bt-mini" data-acao="pr-rapido-fechar"' + (u.ocupado ? " disabled" : "") + ">Agora não</button></div>";
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    return h;
  }
  /* 01/11/2026 (dono): "na pré-reserva não precisa do cônjuge, pode deixar a opção de incluir" — caixa desmarcada por
     padrão, só quando o comprador é casado/união estável (e.temConjuge). Sem largura fixa: cabe em 375 px. */
  function htmlConjugePR(e, dis) {
    if (!e || !e.temConjuge) return "";
    return '<div class="dz-linha"><label class="dz-pr-conj" style="display:flex;align-items:flex-start;gap:8px;margin:0;font-weight:600">' +
      '<input type="checkbox" data-pr-conj="1"' + (e.incluirConjuge ? " checked" : "") + (dis || "") + ' style="margin:3px 0 0;flex:0 0 auto">' +
      '<span>Incluir o cônjuge na reserva (opcional)<br><span class="dz-rot" style="font-weight:400">Por padrão só o comprador assina.</span></span></label></div>';
  }
  function htmlPreReserva(e, u) {
    u = u || {};
    var h = '<div class="grp">Termo de reserva</div>';
    if (!e) return h + '<div class="vazio">' + esc(u.msg || "carregando…") + "</div>";
    var trava = u.testes || !!u.ocupado, dis = trava ? " disabled" : "";
    /* 31/10 (dono): valor e data do pagamento de cada venda; prazo para decidir = pagamento + 7 dias corridos */
    /* 06/11: a data limite gravada; sem ela e sem termo gerado, a sugestão (hoje + 5); termo antigo sem ela fica em branco */
    var pg = u.pagDigitado || { valor: brl(e.valor), data: e.dataPagamento || "", limite: e.dataLimiteDigitada || (e.gerado ? "" : sugestaoLimitePR()) };
    /* 31/10/2026 (dono): valor, data e botão numa linha só, campos na mesma altura e o botão pela base (.dz-pr-pag, CSS
       abaixo — vale no cartão do condomínio e na janela da reserva das Propostas); no celular empilha */
    h += '<div class="dz-linha dz-pr-pag">' + camposPagPR(pg, dis) +
      '<button type="button" class="bt ghost bt-mini" data-acao="pr-salvar-pag"' + dis + ">Salvar valor e datas</button></div>";
    h += '<div class="dz-linha"><span class="dz-rot">' + (e.dataLimiteDigitada
      ? "O termo garante a unidade até " + esc(dataBRpr(e.dataLimiteDigitada)) + ". Sem contrato gerado até lá, a reserva cai no fim desse dia."
      : e.dataLimite ? "Prazo para decidir a compra: " + esc(dataBRpr(e.dataLimite)) + " (pagamento + 7 dias corridos — termo de antes da data limite)"
      : "Informe a data limite e salve.") + "</span></div>";
    if (u.ocupado === "pag") h += '<div class="dz-linha"><b>salvando valor e data…</b></div>';
    if (e.historico) h += '<details class="dz-linha"><summary class="dz-rot">Histórico de alterações</summary><pre style="white-space:pre-wrap;margin:4px 0">' + esc(e.historico) + "</pre></details>";
    /* 27/10 (dono): PIX (chave + banco) ou dados bancários (banco com busca, agência, conta e tipo) */
    var c = u.contaDigitada || contaDaTela(e), sel = function (v) { return c.forma === v ? " selected" : ""; };
    var caixa = function (rot, inner) {
      return '<label style="display:inline-block;margin:4px 12px 4px 0;vertical-align:top"><span class="dz-rot" style="display:block">' + rot + "</span>" + inner + "</label>";
    };
    var campo = function (rot, k, ph, extra) {
      return caixa(rot, '<input type="text" data-pr-c="' + k + '" value="' + esc(c[k] || "") + '" placeholder="' + ph + '"' + (extra || "") + dis + ">");
    };
    var banco = campo("Banco", "banco", "digite para buscar", ' list="pr-bancos" maxlength="120" style="min-width:260px"');
    h += '<div class="dz-linha"><label class="dz-rot" style="display:block">Conta do reservante para devolução (opcional — em branco, o termo sai sem a conta)</label>' +
      '<select data-pr-c="forma"' + dis + '><option value="">Escolha…</option><option value="PIX"' + sel("PIX") + ">PIX</option>" +
      '<option value="BANCO"' + sel("BANCO") + ">Dados bancários</option></select></div>";
    if (c.livre) h += '<div class="dz-aviso">Conta salva no formato antigo ("' + esc(c.livre) + '"): escolha PIX ou dados bancários e salve de novo.</div>';
    if (c.forma === "PIX")
      h += '<div class="dz-linha">' + campo("Chave PIX", "chave", "CPF, e-mail, celular ou chave aleatória", ' maxlength="120" style="min-width:260px"') + banco + "</div>";
    if (c.forma === "BANCO")
      h += '<div class="dz-linha">' + banco +
        campo("Agência", "agencia", "0000", ' maxlength="10" inputmode="numeric" style="width:90px"') +
        campo("Conta (com dígito)", "conta", "00000-0", ' maxlength="20" style="width:130px"') +
        caixa("Tipo de conta", '<select data-pr-c="tipo"' + dis + '><option value="">Escolha…</option>' +
          TIPOS_CONTA_PR.map(function (x) { return '<option value="' + x + '"' + (c.tipo === x ? " selected" : "") + ">" + x.charAt(0).toUpperCase() + x.slice(1) + "</option>"; }).join("") +
          "</select>") + "</div>";
    if (c.forma) h += '<div class="dz-linha"><button type="button" class="bt ghost bt-mini" data-acao="pr-salvar-conta"' + dis + ">Salvar conta</button></div>";
    h += '<datalist id="pr-bancos">' + BANCOS_BR.map(function (b) { return '<option value="' + esc(b) + '">'; }).join("") + "</datalist>";
    if (u.ocupado === "gerar") h += '<div class="dz-linha"><b>gerando o termo… (até 1 minuto)</b></div>';
    if (u.ocupado === "ver") h += '<div class="dz-linha"><b>abrindo o termo…</b></div>';
    if (u.ocupado === "conta") h += '<div class="dz-linha"><b>salvando a conta…</b></div>';
    h += htmlConjugePR(e, dis);
    if (e.gerado) h += '<div class="dz-linha">Termo gerado</div>';   /* 31/10/2026 (dono): sem o nome do arquivo, como no contrato */
    if (u.faltas && u.faltas.length)
      h += '<div class="dz-aviso">Para gerar o termo, falta:</div><ul>' + u.faltas.map(function (f) { return "<li>" + esc(f) + "</li>"; }).join("") + "</ul>";
    h += '<div class="dz-linha"><button type="button" class="bt bt-mini" data-acao="pr-gerar"' + (trava ? " disabled" : "") + ">" +
      (e.gerado ? "Gerar termo de novo" : "Gerar termo de reserva") + "</button>";
    if (e.gerado) h += ' <button type="button" class="bt ghost bt-mini" data-acao="pr-ver"' + (u.ocupado ? " disabled" : "") + ">Visualizar termo</button>";
    h += "</div>";
    if (u.msg) h += '<div class="dz-msg">' + esc(u.msg) + "</div>";
    return h;
  }
  function mensagemPR(r) {
    var e = (r && r.erro) || "";
    var M = { FORMA_CONTA: "Escolha PIX ou dados bancários.", PIX_SEM_CHAVE: "Digite a chave PIX completa.", SEM_BANCO: "Informe o banco.",
              AGENCIA_INVALIDA: "Agência: só números (e hífen, se tiver dígito).", CONTA_INVALIDA: "Conta: números com o dígito (ex.: 12345-6).",
              TIPO_CONTA_INVALIDO: "Escolha o tipo de conta.", CONTA_LONGA: "A chave ou o banco ficou longo demais.",
              MODELO_NAO_CONFIGURADO: "O modelo do termo (MODELO_PRE_RESERVA_ID) não está configurado — avise o desenvolvedor.",
              SEM_TERMO_GERADO: "Ainda não há termo gerado.", SO_CONDOMINIO: "O termo de reserva é só do condomínio.",
              PR_VALOR_INVALIDO: "Valor da reserva inválido.", PR_DATA_INVALIDA: "Informe a data do pagamento.",
              PR_DATA_FUTURA: "A data do pagamento não pode ser depois de hoje. Informe o dia em que o cliente pagou.",
              PR_VALOR_MAIOR_QUE_SINAL: "O valor da reserva não pode passar do sinal da venda. Confira o valor.",
              PR_LIMITE_INVALIDA: "Informe a data limite do termo.", PR_LIMITE_PASSADA: "A data limite não pode ser antes de hoje.",
              PR_LIMITE_ANTES_DO_PAGAMENTO: "A data limite não pode ser antes da data do pagamento.",
              SEM_PERMISSAO_TESTES: "Perfil TESTES não gera nem grava.", SEM_RESPOSTA: "O servidor não respondeu — tente de novo." };
    if (e.indexOf("COLUNA_FALTANDO: ") === 0) return "A base não tem a coluna " + e.slice(17) + " — avise o desenvolvedor.";
    return M[e] || (e ? mensagemContrato(r) : "");
  }

  function novoCtxA() { return { estado: null, ocupado: null, msg: "", faltas: null, testes: perfilTestes() }; }

  function novoUiR() { return { ocupado: null, msg: "", testes: perfilTestes(), rascunho: {}, arquivos: {}, valores: {}, esperados: {},
                               editando: null, novo: {}, finMsg: "", voltas: 0, fav: {}, resumo: "", resumoMsg: "" }; }
  /* um PDF em base64 (vindo pela sessão do portal) vira um endereço blob: local para a janela aberta no clique */
  function urlDoPdf(base64) {
    var bin = atob(base64), bytes = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    return URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
  }
  /* entrega 14: avisa o painel da casa (vendas.html) que a casa mudou no Notion — ele recarrega os campos */
  function avisarDadosGravados(pageId) {
    try { window.dispatchEvent(new CustomEvent("venda:dados-gravados", { detail: { pageId: pageId } })); } catch (e) {}
  }
  /* 31/10/2026 (dono): contrato enviado para assinatura (ou já assinado) = unidade vendida. Avisa a página
   * (vendas.html marca VENDIDA = SIM na base UNIDADES do condomínio). Vale ao abrir o cartão também: pega as
   * vendas que saíram sem o botão Vendida na proposta. */
  function avisarContratoEnviado(pageId, estado) {
    var s = String((estado && estado.situacao) || "").toUpperCase();
    if (s !== "ENVIADO" && s !== "ASSINADO") return;
    try { window.dispatchEvent(new CustomEvent("venda:contrato-enviado", { detail: { pageId: pageId, situacao: s } })); } catch (e) {}
  }
  /* 03/11/2026 (dono): contrato FINAL gerado já é venda — proposta VENDIDA, mapa VENDIDA = SIM e o e-mail de venda ao
   * corretor. Usa o mesmo aviso do enviado (vendas.html só age na linha do condomínio). */
  function avisarContratoGerado(pageId, estado) {
    if (!estado || !(estado.gerado || estado.etapa === "FINAL")) return;
    try { window.dispatchEvent(new CustomEvent("venda:contrato-enviado", { detail: { pageId: pageId, situacao: "GERADO" } })); } catch (e) {}
  }

  /* opts.recebimentos: o bloco Recebimentos (só a casa da VENDAS; o cartão do condomínio não tem) */
  function criarBlocosVenda(pageId, ativo, opts) {
    var eu = { pageId: pageId }, comRec = !!(opts && opts.recebimentos);
    var raiz = null, seqC = 0, carregandoC = false, estadoC = null, uiC = novoUiC();
    var estadoM = null, uiM = novoUiM(), esperaM = null, esperaCom = null, ctxA = novoCtxA();
    var estadoR = null, uiR = novoUiR(), esperaR = null;
    var estadoF = null, uiF = { filtro: "todas", todas: false, msg: "", carregando: false };   /* 31/10: aba Financeiro */
    var estadoA = null, uiA = novoUiA(), esperaA = null;   /* 31/10: Antecipação de parcelas (aba Financeiro) */
    /* 27/10/2026: termo de pré-reserva (condomínio) */
    /* 28/10: soPR = só os blocos da pré-reserva (a janela do "Pagou preferência" na tela de propostas) */
    var soPR = !!(opts && opts.soPreReserva);
    var estadoD = null, uiD = { ocupado: null, msg: "", testes: perfilTestes(), adm: perfilAdm() };   /* 28/10: conferência dos documentos */
    var comPR = soPR || !!(opts && opts.preReserva), estadoP = null, uiP = { msg: "", faltas: null, ocupado: null, testes: perfilTestes(), rapido: !!(opts && opts.rapido) };
    /* 24/11: Comissão do corretor — só no cartão do condomínio (comPR); ui.adm = perfil que pode lançar */
    uiM.condominio = !!comPR;
    uiM.comissao = { estado: null, msg: "", ui: novoUiCom(/^(ADM|MASTER)$/.test(String(((typeof sessao === "function" ? sessao() : null) || {}).tipo || "").toUpperCase()), hojeFluxo()) };
    var ctxP = novoCtxA(); ctxP.doc = "PRE_RESERVA";
    function vivo() { return !!ativo(eu); }
    function dentro(sel) { return raiz ? raiz.querySelector(sel) : null; }

    /* Assinatura (Clicksign): o desenho e as ações moram em venda/assinatura-ui.js
     * (window.VendaAssinatura, carregado por iniciar()); aqui só o estado e a ligação. */
    /* 18/11/2026 (troca de fiadores): o botão aparece no cartão do condomínio com as colunas dos termos na base; o "Já
       assinado" vem do contratoEstado (Propriedade, sem Clicksign) até o assinaturaEstado responder */
    function ligarTroca() {
      var tr = estadoC && estadoC.troca;
      ctxA.podeTrocarFiadores = !!(comPR && tr && tr.colunasTermos);
      ctxA.jaAssinado = (tr && tr.jaAssinado) || null;
    }
    function htmlAss() {
      if (!window.VendaAssinatura) return '<div class="grp">Enviar contrato via Clicksign</div><div class="vazio">carregando…</div>';
      ctxA.contratoGerado = contratoFinal(estadoC);
      ctxA.desatualizado = !!(contratoFinal(estadoC) && estadoC.envioDesatualizado);   /* 03/11: trava o Enviar */
      ligarTroca();
      var h = window.VendaAssinatura.montarBlocoAssinatura(ctxA);
      /* modo Trocar fiadores: o bloco Fiadores (editável) entra dentro do painel da troca */
      var fb = ctxA.troca && ctxA.troca.previa ? fiadoresDoEstado(ctxA.troca.previa.fiadores) : null;
      if (fb) h = h.replace('<div class="ass-troca-fia"></div>', htmlFiadores(fb, uiC, (ctxA.ocupado || uiC.ocupadoContrato || uiC.testes) ? " disabled" : ""));
      return h;
    }
    /* 01/11/2026 (plano 23 A, dono): "depois do contrato assinado por todos, tem que tirar essas opções e deixar só para
     * visualizar os documentos todos assinados (inclusive o projeto)". Contrato ASSINADO: a aba Contrato fica só com o
     * bloco Documentos assinados (e o histórico); termo ASSINADO (ou contrato assinado): a aba Pré-reserva também. */
    function assinadoA() { return !!(window.VendaAssinatura && window.VendaAssinatura.assinado(ctxA)); }
    function assinadoP() { return !!(window.VendaAssinatura && window.VendaAssinatura.assinado(ctxP)); }
    var vistoA = false, vistoP = false, vistoEnvA = false;
    /* 03/11 (dono): envelope do contrato aberto = aba Contrato só leitura (cancelar o envelope destrava) */
    function enviadoA() { var VA = window.VendaAssinatura; return !!(VA && VA.envelopeAberto && VA.envelopeAberto(ctxA)); }
    function htmlCt() {
      if (assinadoA()) return htmlHistorico(estadoC && estadoC.historico);
      /* 04/11: só a casa de rua (painel com Recebimentos) abre as caixas do que falta; o vendas.html desenha o campo */
      uiC.campoVenda = comRec && typeof window.PainelFaltaCampo === "function" ? function (f) { return window.PainelFaltaCampo(pageId, f); } : null;
      uiC.cartoes = !!comRec;   /* 26/11/2026: casa de rua — a aba Contrato em cartões (gerar, conta, comissão, testemunhas…) */
      return enviadoA() ? htmlContratoLeitura(estadoC, uiC) : htmlContrato(estadoC, uiC);
    }
    /* 03/11 (dono): contrato gerado direto, termo nunca enviado = pré-reserva dispensada (o servidor também recusa).
       "Gerado" aqui é o PDF em CONTRATO GERADO, como no servidor — não só o contrato final conferido. */
    function dispensadaP() {
      var VA = window.VendaAssinatura;
      return !!(VA && VA.preReservaDispensada &&
                VA.preReservaDispensada({ contratoGerado: !!(estadoC && estadoC.gerado), estado: ctxA && ctxA.estado }, ctxP));
    }
    function htmlPR() {
      if (assinadoP()) return "";
      if (uiP.rapido && estadoP && !estadoP.gerado && !assinadoA() && !dispensadaP()) return htmlPreReservaRapida(estadoP, uiP);   /* 06/11 */
      if (assinadoA()) return '<div class="grp">Reserva</div><div class="vazio">O contrato já foi assinado por todos — a reserva não muda mais.</div>';
      if (dispensadaP()) return '<div class="grp">Reserva</div><div class="vazio">Dispensada — o contrato desta unidade foi gerado direto, sem a reserva.</div>';
      return htmlPreReserva(estadoP, uiP);
    }
    function htmlAssPRVisivel() { return (assinadoA() && !assinadoP()) || dispensadaP() ? "" : htmlAssPR(); }
    function garantirAssinados() {
      var VA = window.VendaAssinatura;
      if (!VA || !vivo()) return;
      var deps = { pageId: pageId, chamar: function (p) { return chamarVenda(p, 90000); } };
      if (VA.precisaCarregarAssinados(ctxA)) {
        ctxA.ocupado = "assinados";
        VA.carregarAssinados(ctxA, deps).then(function (n) { if (!vivo()) return; ctxA = n; pintarA(); });
      }
      if (comPR && VA.precisaCarregarAssinados(ctxP)) {
        ctxP.ocupado = "assinados";
        VA.carregarAssinados(ctxP, deps).then(function (n) { if (!vivo()) return; ctxP = n; pintarP(); });
      }
    }
    /* entrega 12: o que já foi digitado no formulário e nas caixas da conta sobrevive ao redesenho */
    function guardarRascunho() {
      if (!raiz || !raiz.querySelectorAll) return;
      raiz.querySelectorAll("[data-campo]").forEach(function (x) { uiC.rascunho[x.getAttribute("data-campo")] = x.value; });
      raiz.querySelectorAll("[data-conta-campo]").forEach(function (x) { uiC.rascunho["conta|" + x.getAttribute("data-conta-campo")] = x.value; });
      raiz.querySelectorAll("[data-com-campo]").forEach(function (x) { uiC.rascunho["com|" + x.getAttribute("data-com-campo")] = x.value; });   /* 05/11/2026 */
      var elPP = raiz.querySelector("[data-com-pagapor]"); if (elPP) uiC.rascunho.pagaPor = elPP.value;   /* 19/11/2026 */
      var elCD = raiz.querySelector("[data-com-dobra]"); if (elCD) uiC.comissaoAberta = !!elCD.open;   /* 23/11/2026 */
      rascunhoFia(uiC.rascunho, caixasFia());   /* 01/11: bloco Fiadores — só o que foi mexido */
    }
    function caixasFia() {
      var l = [];
      if (raiz && raiz.querySelectorAll) raiz.querySelectorAll("[data-fia-col]").forEach(function (x) {
        l.push({ coluna: x.getAttribute("data-fia-col"), orig: x.getAttribute("data-fia-orig"), valor: x.value });
      });
      return l;
    }
    function limparRascunhoFia() { Object.keys(uiC.rascunho).forEach(function (k) { if (/^fia\|/.test(k)) delete uiC.rascunho[k]; }); }
    function contaDigitadaNaTela() {
      if (!raiz) return null;
      var v = {};
      raiz.querySelectorAll("[data-conta-campo]").forEach(function (x) { v[x.getAttribute("data-conta-campo")] = x.value; });
      return contaDasEntradas(v);
    }
    var PERGUNTA_GERAR_DE_NOVO = "Gerar de novo? Primeiro sai um pré-contrato para conferir; o contrato atual só é substituído quando você conferir.";
    function entradasCampos() {
      var l = [];
      if (raiz) raiz.querySelectorAll("[data-campo]").forEach(function (x) {
        l.push({ chave: x.getAttribute("data-campo"), valor: x.value, orig: x.hasAttribute("data-orig") ? x.getAttribute("data-orig") : null });
      });
      return entradasMexidas(l);
    }
    /* pintar() guarda o que está nas caixas antes de redesenhar: sem isto o já salvo voltaria ao rascunho */
    function limparCaixasCampos() { if (raiz) raiz.querySelectorAll("[data-campo]").forEach(function (x) { x.removeAttribute("data-campo"); }); }
    function contaDaTelaC() { return contaDigitando(estadoC && estadoC.conta, uiC) ? contaDigitadaNaTela() : null; }
    function limparRascunhoConta() { Object.keys(uiC.rascunho).forEach(function (k) { if (/^conta\|/.test(k)) delete uiC.rascunho[k]; }); }
    /* 22/12/2026 (Morais, unidade 45): trocar o HTML tira o campo que está com o cursor, o navegador dispara o "change"/
       "blur" dele NO MEIO da troca e um 2º redesenho derruba o 1º ("Failed to set the 'innerHTML'"). O 2º espera o 1º. */
    var pintando = false, repintar = false;
    function pintar() {
      if (pintando) { repintar = true; return; }
      pintando = true;
      try { pintarTudo(); } finally { pintando = false; }
      if (repintar) { repintar = false; pintar(); }
    }
    function pintarTudo() {
      if (!raiz) return;
      guardarRascunho();
      guardarRascunhoR();
      vistoA = assinadoA(); vistoP = assinadoP(); vistoEnvA = enviadoA();
      setTimeout(garantirAssinados, 0);
      if (soPR) { raiz.innerHTML = '<div class="vb-pr">' + htmlPR() + '</div><div class="vb-pr-ass">' + htmlAssPRVisivel() + "</div>"; return; }
      raiz.innerHTML = (comPR ? '<div class="vb-pr">' + htmlPR() + '</div><div class="vb-pr-ass">' + htmlAssPRVisivel() + "</div>" +
                                 '<div class="vb-conf">' + htmlConferencia(estadoD, uiD) + "</div>" : "") +
        /* 31/10/2026: no cartão do condomínio o contrato ganha a própria caixa (.vb-ct) para ir à aba Contrato;
         * no painel da casa (sem pré-reserva) continua solto, com as margens do painel */
        (comPR ? '<div class="vb-ct">' + htmlCt() + "</div>" : htmlCt()) +
        '<div class="vb-ass">' + htmlAss() + "</div>" +
        (comRec ? '<div class="vb-rec">' + htmlRecebimentos(estadoR, uiR) + "</div>" : "") +
        '<div class="vb-mc">' + htmlMC(estadoM, uiM) + "</div>" +
        (comPR ? '<div class="vb-fin">' + htmlFinanceiro(estadoF, uiF) + '</div><div class="vb-antec">' + htmlAnt() + "</div>" : "");   /* 31/10: aba Financeiro (só condomínio) */
    }
    function pintarF() { var w = dentro(".vb-fin"); if (w) w.innerHTML = htmlFinanceiro(estadoF, uiF); }
    /* lida só quando a aba Financeiro abre (VendaBlocos.aba) — não pesa a abertura do cartão */
    async function carregarF() {
      if (uiF.carregando) return;
      uiF.carregando = true; uiF.msg = ""; pintarF();
      var r = await chamarVenda({ action: "financeiroEstado", pageId: pageId }, 90000);
      if (!vivo()) return;
      if (r.ok) { estadoF = r; uiF.carregando = false; pintarF(); return; }
      uiF.msg = mensagemContrato(r); pintarF(); uiF.carregando = false;
    }
    /* ---- 31/10/2026: Antecipação de parcelas. O bloco só aparece com a venda lançada no Mais Controle (vendaId). ---- */
    function htmlAnt() { uiA.vendaId = (estadoM && estadoM.vendaId) || ""; return htmlAntecipacao(estadoA, uiA); }
    function pintarAnt() { var w = dentro(".vb-antec"); if (w) w.innerHTML = htmlAnt(); }
    /* digitar só refaz a parte de baixo (cartões e tabela), nunca os campos de valor e data: o foco não se perde */
    function pintarAntRes() {
      var w = dentro(".vb-antec .an-res");
      if (!w || !estadoA || !estadoA.retrato) { pintarAnt(); return; }
      var foco = document.activeElement, chave = foco && w.contains(foco) && foco.getAttribute ? foco.getAttribute("data-an") : "";
      var ini = chave && typeof foco.selectionStart === "number" ? foco.selectionStart : null;
      w.innerHTML = htmlAntResultado(estadoA, uiA);
      if (chave) {
        var novo = w.querySelector('[data-an="' + chave + '"]');
        if (novo) { novo.focus(); if (ini != null) { try { novo.setSelectionRange(ini, ini); } catch (e) {} } }
      }
    }
    async function carregarAnt() {
      var r = await chamarVenda({ action: "antecipacaoEstado", pageId: pageId }, 60000);
      if (!vivo()) return null;
      if (uiA.ocupado === "estado") uiA.ocupado = null;   /* o polling não pode reabilitar o botão no meio da cópia */
      if (r.ok) { estadoA = r; uiA.msg = ""; } else { uiA.msg = mensagemAnt(r); if (antSemBackend(r)) uiA.semBackend = true; }
      pintarAnt();
      return r;
    }
    /* o estado voltou com a leitura em andamento (pedida por outra pessoa ou antes): passa a conferir sozinho */
    function iniciarAcompanhamentoAnt() {
      if (uiA.acompanhando) return;
      uiA.acompanhando = true; uiA.lendo = true; acompanharAnt(18);
    }
    async function conferirAnt() {
      var r = await carregarAnt();
      if (r && r.ok && r.processando) { pintarAnt(); iniciarAcompanhamentoAnt(); }
      return r;
    }
    /* depois de pedir a leitura: confere o estado a cada 10 s, até 18 vezes (como o Mais Controle) */
    function acompanharAnt(voltas) {
      if (esperaA) clearTimeout(esperaA);
      esperaA = setTimeout(async function () {
        esperaA = null;
        if (!vivo()) return;
        var r = await carregarAnt();
        if (!vivo()) return;
        if (voltas > 1 && (!r || !r.ok || r.processando)) { acompanharAnt(voltas - 1); return; }
        uiA.lendo = false; uiA.acompanhando = false;
        if (r && r.ok && r.processando) uiA.msg = "A leitura está demorando. Confira de novo em alguns minutos.";
        pintarAnt();
      }, 10000);
    }
    /* 31/10/2026 (dono): "Copiar mensagem" — o servidor refaz a conta e devolve só o texto do WhatsApp (antecipacaoTexto): nada de PDF, Drive ou Notion */
    async function copiarTextoAnt(t) {
      try { await navigator.clipboard.writeText(t); return true; } catch (e) { return false; }
    }
    function selecionarTextoAnt() {
      var ta = dentro("#ant-texto");
      if (ta) { try { ta.focus(); ta.select(); if (ta.setSelectionRange) ta.setSelectionRange(0, ta.value.length); } catch (e) {} }
    }
    /* o que o pedido leva, normalizado pelo mesmo caminho que monta o pedido: se mudar enquanto a resposta não chega, a resposta é velha */
    function pedidoAnt() {
      if (!estadoA || !estadoA.retrato) return null;
      var u = antNorm(uiA), c = antCalcular(estadoA.retrato, u), r0 = c.res[u.modo];
      if (!r0 || !r0.ok) return null;
      var p = { action: "antecipacaoTexto", pageId: pageId, modo: u.modo, dataPg: u.dataPg };
      if (u.modo !== "E") p.valor = r0.valor;
      if (u.modo === "D") p.parcelaId = c.parcelaId;
      if (u.modo === "E") p.quantas = c.quantas;
      return { p: p, assinatura: [p.modo, p.valor, p.dataPg, p.parcelaId, p.quantas].join("|") };
    }
    async function copiarMensagemAnt() {
      if (uiA.ocupado) return;
      var ped = pedidoAnt();
      if (!ped) return;
      uiA.ocupado = "msg"; uiA.msg = ""; uiA.texto = null; uiA.copia = ""; pintarAntRes();
      var r = await chamarVenda(ped.p, 60000);
      if (!vivo()) return;
      uiA.ocupado = null;
      var agora = pedidoAnt();
      if (!agora || agora.assinatura !== ped.assinatura) {   /* valor, data ou jeito mudaram no meio: a resposta velha não é copiada nem mostrada */
        uiA.msg = "Os dados mudaram. Toque em Copiar mensagem de novo."; pintarAnt();
        return;
      }
      if (r.ok && String(r.texto || "")) {
        uiA.texto = String(r.texto);
        /* depois da espera o navegador pode ter perdido o gesto do clique: se não copiar, o texto fica selecionado */
        uiA.copia = (await copiarTextoAnt(uiA.texto)) ? "ok" : "manual";
        if (!vivo()) return;
        pintarAnt();
        if (uiA.copia === "manual") selecionarTextoAnt();
        return;
      }
      uiA.msg = r.ok ? "Não recebi a mensagem. Tente de novo." : mensagemAnt(r);
      pintarAnt();
    }
    async function copiarAnt() {
      var t = uiA.texto;
      if (!t) return;
      uiA.copia = (await copiarTextoAnt(t)) ? "ok" : "manual";
      pintarAntRes();
      if (uiA.copia === "manual") selecionarTextoAnt();
    }
    async function aoClicarAnt(b, acao) {
      var mudou = function () { uiA.texto = null; uiA.copia = ""; uiA.msg = ""; };
      if (acao === "an-abrir") {
        if (uiA.aberto && !b.hasAttribute("data-tentar")) { uiA.aberto = false; pintarAnt(); return; }
        uiA.aberto = true; uiA.msg = ""; uiA.hoje = antHojeSP();
        if (!uiA.dataPg || uiA.dataPg < uiA.hoje) uiA.dataPg = uiA.hoje;
        uiA.ocupado = "estado"; pintarAnt();
        await conferirAnt();
        return;
      }
      if (acao === "an-ler") {
        if (uiA.lendo || uiA.testes) return;
        uiA.lendo = true; uiA.msg = ""; pintarAnt();
        var r = await chamarVenda({ action: "antecipacaoLer", pageId: pageId }, 60000);
        if (!vivo()) return;
        if (r.ok || r.erro === "RETRATO_PROCESSANDO") { if (estadoA) estadoA.processando = true; pintarAnt(); iniciarAcompanhamentoAnt(); return; }
        uiA.lendo = false; uiA.msg = mensagemAnt(r); pintarAnt();
        return;
      }
      if (acao === "an-modo") {
        var m = b.getAttribute("data-modo");
        if (/^[ABCDE]$/.test(String(m))) { uiA.modo = m; mudou(); pintarAnt(); }
        return;
      }
      if (acao === "an-usar") {
        var v = Number(b.getAttribute("data-valor"));
        if (isFinite(v) && v > 0) { uiA.valor = antNumBR(v); mudou(); pintarAnt(); }
        return;
      }
      if (acao === "an-todas") { uiA.quantas = ""; mudou(); pintarAntRes(); return; }
      if (acao === "an-ultimas") { if (!String(uiA.quantas).trim()) uiA.quantas = "1"; mudou(); pintarAntRes(); return; }
      if (acao === "an-tabela") { uiA.tabela = !uiA.tabela; pintarAntRes(); return; }
      if (acao === "an-msg") return copiarMensagemAnt();
      if (acao === "an-copiar") return copiarAnt();
    }
    /* o que se digita (valor, data, balão escolhido, quantas) recalcula aqui mesmo, sem chamar o servidor */
    function aoDigitarAnt(el) {
      var k = el.getAttribute("data-an");
      if (k === "valor") uiA.valor = el.value;
      else if (k === "data") uiA.dataPg = el.value;
      else if (k === "quantas") uiA.quantas = el.value;
      else if (k === "parcela") uiA.parcelaId = el.value;
      else return;
      uiA.texto = null; uiA.copia = ""; uiA.msg = "";
      pintarAntRes();
    }
    function aoClicarFin(acao) {
      var m = /^f-filtro-(\w+)$/.exec(acao);
      if (m) { uiF.filtro = m[1]; uiF.todas = false; pintarF(); return; }
      if (acao === "f-todas") { uiF.todas = true; pintarF(); }
    }
    /* entrega 14: Recebimentos — o que se digita sobrevive ao redesenho; o arquivo escolhido fica em uiR.arquivos.
       05/11: valor por pagamento, valor esperado, outros, contrato de financiamento e o retorno do Mais Controle */
    function guardarRascunhoR() {
      if (!raiz || !raiz.querySelectorAll) return;
      raiz.querySelectorAll("[data-rec-data]").forEach(function (x) { uiR.rascunho[x.getAttribute("data-rec-data")] = x.value; });
      raiz.querySelectorAll("[data-rec-valor]").forEach(function (x) { uiR.valores[x.getAttribute("data-rec-valor")] = x.value; });
      raiz.querySelectorAll("[data-rec-esp]").forEach(function (x) { uiR.esperados[x.getAttribute("data-rec-esp")] = x.value; });
      raiz.querySelectorAll("[data-rec-novo]").forEach(function (x) { uiR.novo[x.getAttribute("data-rec-novo")] = x.value; });
      raiz.querySelectorAll("[data-ac-fav]").forEach(function (x) { uiR.fav[x.getAttribute("data-ac-fav")] = x.value; });
    }
    function pintarR() { var w = dentro(".vb-rec"); if (w) { guardarRascunhoR(); w.innerHTML = htmlRecebimentos(estadoR, uiR); } }
    function itemR(id) {
      return [].concat((estadoR && estadoR.itens) || [], (estadoR && estadoR.outros) || []).filter(function (x) { return x.id === id; })[0] || null;
    }
    function aplicarR(r) {
      if (!estadoR || !r) return;
      if (r.itens) estadoR.itens = r.itens;
      if (r.outros) estadoR.outros = r.outros;
      if ("mc" in r) estadoR.mc = r.mc;
      if ("sinalMC" in r) estadoR.sinalMC = r.sinalMC;
      if (r.contratoFinEstado) estadoR.contratoFin = r.contratoFinEstado;
    }
    /* 23/11: o robô do sinal trabalha enquanto MC - SITUAÇÃO diz "SINAL: PROCESSANDO" */
    var esperaMC = null, voltasMC = 0;
    function sinalProcessando(e) { return !!(e && /^SINAL: PROCESSANDO/.test(String(e.sinalMC || ""))); }
    /* o robô do servidor devolve o resultado em MC - RECEBIMENTOS: a tela relê a cada 20 s enquanto ele trabalha (até 10 min) */
    function acompanharR(r) {
      if (r && /^NA_FILA/.test(String(r.mcPedido || ""))) uiR.voltas = 0;
      var trabalhando = (estadoR && estadoR.mc && estadoR.mc.situacao === "PROCESSANDO") || sinalProcessando(estadoR);
      if (esperaR || !estadoR || !trabalhando || uiR.voltas >= 30) return;
      esperaR = setTimeout(function () { esperaR = null; uiR.voltas++; if (vivo() && !uiR.ocupado) carregarRec(); }, 20000);
    }
    async function carregarRec() {
      var r = await chamarVenda({ action: "recebimentoEstado", pageId: pageId });
      if (!vivo()) return;
      if (r.ok) {
        estadoR = { itens: r.itens || [], outros: r.outros || [], outrosColuna: !!r.outrosColuna, contratoFin: r.contratoFin || null,
                    vendaLancada: r.vendaLancada, sinalMC: r.sinalMC || "", filaLigada: !!r.filaLigada, mc: r.mc || null,
                    emailConfigurado: !!r.emailConfigurado, pix: r.pix || [], mcRecebidos: r.mcRecebidos || {}, acerto: estadoR && estadoR.acerto, caixaNoAndamento: estadoR && estadoR.caixaNoAndamento };
        /* 23/12: o robô está lendo a venda no Mais Controle agora: relê sozinho (até 4 vezes) */
        if (r.lendoMC && !esperaMC && voltasMC < 4) esperaMC = setTimeout(function () { esperaMC = null; voltasMC++; if (vivo() && !uiR.ocupado) carregarRec(); }, 30000);
        if (!uiR.ocupado && uiR.msg === "carregando…") uiR.msg = "";
      } else uiR.msg = mensagemRec(r);
      pintarR();
      acompanharR(null);
      if (r.ok) carregarAcerto();
    }
    /* 22/12: acerto da casa (só no programa novo, com a chave ligada para a sessão); falhou, o bloco segue como era */
    async function temAcerto() {
      var s = typeof sessao === "function" ? sessao() : null;
      return !!(s && s.token && typeof location !== "undefined" && location.hostname === HOST_VENDA_NOVO &&
        (await vendaLigadas(s.token)).indexOf("recebimentoAcerto") >= 0);
    }
    async function carregarAcerto() {
      var s = typeof sessao === "function" ? sessao() : null;
      if (s && s.token && typeof location !== "undefined" && location.hostname === HOST_VENDA_NOVO &&
          (await vendaLigadas(s.token)).indexOf("contratoCaixa") >= 0 && vivo() && estadoR) { estadoR.caixaNoAndamento = true; pintarR(); }
      if (!(await temAcerto())) return;
      var r = await chamarVenda({ action: "recebimentoAcerto", pageId: pageId });
      if (!vivo() || !r.ok || !estadoR) return;
      estadoR.acerto = r.acerto; uiR.resumo = ""; uiR.resumoMsg = "";   /* a conta mudou: o texto copiado antes não vale */
      pintarR();
    }
    async function copiarResumo() {
      if (uiR.ocupado || !estadoR || !estadoR.acerto) return;
      uiR.ocupado = "RESUMO"; uiR.resumoMsg = ""; pintarR();
      var r = await chamarVenda({ action: "recebimentoResumo", pageId: pageId }, 90000);
      if (!vivo()) return;
      uiR.ocupado = null;
      if (!r.ok) { uiR.resumoMsg = mensagemRec(r); return pintarR(); }
      guardarRascunhoR();
      uiR.resumo = VendaAcerto.texto(r, estadoR.acerto, estadoR.itens, uiR.fav);
      var copiou = await copiarTextoAnt(uiR.resumo);
      uiR.resumoMsg = (copiou ? "Resumo copiado." : "Selecione o texto abaixo e copie.") +
        (r.doContrato ? "" : " Faltou dado do contrato: confira vendedor e endereço antes de enviar.");
      pintarR();
      if (!copiou) { var t = raiz && raiz.querySelector && raiz.querySelector("[data-ac-texto]"); if (t) { t.focus(); t.select(); } }
    }
    /* fim comum das ações que gravam: estado novo, mensagem, acompanha o robô */
    function depoisR(r, ok) {
      uiR.ocupado = null;
      if (r.ok) aplicarR(r);
      uiR.msg = ok(r);
      pintarR();
      if (r.ok) { avisarDadosGravados(pageId); acompanharR(r); }
      else if (r.erro === "SEM_RESPOSTA") carregarRec();   // o servidor pode ter gravado mesmo assim
    }
    async function confirmarRec(b) {
      if (uiR.ocupado || !estadoR) return;
      var id = b.getAttribute("data-item"), it = itemR(id);
      if (!it) return;
      guardarRascunhoR();
      var data = String(uiR.rascunho[id] || "").trim(), f = uiR.arquivos[id] || null, valor = String(uiR.valores[id] || "").trim();
      var pixA = id === "SINAL" ? pixAbertoRec(estadoR) : null;
      if (!valor && pixA && it.modo === "lista" && !(it.pagamentos || []).length) valor = numRec(pixA.valor);
      if (!data) { uiR.msg = "Informe a data do recebimento do " + it.rotulo + "."; pintarR(); return; }
      var lista = it.modo === "lista";
      if (lista && !valor && !(typeof it.falta === "number" && it.falta > 0)) { uiR.msg = mensagemRec({ erro: "VALOR_INVALIDO" }); pintarR(); return; }
      var quanto = lista ? (valor ? "R$ " + valor : moedaRec(it.falta)) + " " : "";
      if (!window.confirm("Confirmar o recebimento de " + quanto + "do " + it.rotulo + " em " + dataRec(data) + "?" +
                          (estadoR.emailConfigurado ? " Um e-mail de aviso será enviado." : "") +
                          (it.baixaMC && estadoR.vendaLancada ? " O robô dá baixa no Mais Controle." : ""))) return;
      uiR.ocupado = id; uiR.msg = ""; pintarR();
      var payload = { action: "recebimentoConfirmar", pageId: pageId, item: id, data: data };
      if (lista && valor) payload.valor = valor;
      if (pixA) payload.pix = pixA.id;
      if (f) {
        var arq = await prepararArquivo(f);
        if (arq.erro) { if (vivo()) { uiR.ocupado = null; uiR.msg = mensagemDeErro(arq.erro); pintarR(); } return; }
        payload.arquivo = arq;
      }
      var r = await chamarVenda(payload, 150000);
      if (!vivo()) return;
      if (r.ok) { delete uiR.arquivos[id]; delete uiR.rascunho[id]; delete uiR.valores[id]; }
      depoisR(r, function (x) { return mensagemRec(x, x.ok ? it.rotulo : ""); });
    }
    async function removerRec(b) {
      if (uiR.ocupado || !estadoR) return;
      var id = b.getAttribute("data-item"), pag = b.getAttribute("data-pag"), it = itemR(id);
      if (!it || !window.confirm("Tirar este pagamento do " + it.rotulo + "? (só do portal)")) return;
      uiR.ocupado = id; uiR.msg = ""; pintarR();
      var r = await chamarVenda({ action: "recebimentoRemover", pageId: pageId, item: id, pagamento: pag });
      if (!vivo()) return;
      depoisR(r, function (x) { return x.ok ? "Pagamento tirado do " + it.rotulo + "." : mensagemRec(x); });
    }
    function editarRec(b) {
      var id = b.getAttribute("data-item");
      guardarRascunhoR();
      uiR.editando = uiR.editando === id ? null : id;
      delete uiR.esperados[id];
      pintarR();
    }
    async function valorRec(b) {
      if (uiR.ocupado || !estadoR) return;
      guardarRascunhoR();
      var id = b.getAttribute("data-item"), it = itemR(id), v = String(uiR.esperados[id] || "").trim();
      if (!it) return;
      if (!v) { uiR.msg = "Informe o novo valor esperado do " + it.rotulo + " (0 para zerar)."; pintarR(); return; }
      if (!window.confirm("Mudar o valor esperado do " + it.rotulo + " para R$ " + v + "?" +
                          (/^(SINAL|FINANCIAMENTO|FGTS)$/.test(id) && estadoR.vendaLancada ? " O robô acerta a parcela no Mais Controle." : ""))) return;
      uiR.ocupado = id; uiR.msg = ""; pintarR();
      var r = await chamarVenda({ action: "recebimentoValor", pageId: pageId, item: id, valor: v, rotulo: it.outro ? it.rotulo : undefined });
      if (!vivo()) return;
      if (r.ok) { uiR.editando = null; delete uiR.esperados[id]; }
      depoisR(r, function (x) { return x.ok ? "Valor esperado do " + it.rotulo + " salvo." + (MC_PEDIDO[x.mcPedido] || "") : mensagemRec(x); });
    }
    async function novoRec() {
      if (uiR.ocupado || !estadoR) return;
      guardarRascunhoR();
      var rot = String(uiR.novo.rotulo || "").trim(), v = String(uiR.novo.valor || "").trim();
      if (!rot) { uiR.msg = mensagemRec({ erro: "ROTULO_INVALIDO" }); pintarR(); return; }
      uiR.ocupado = "NOVO"; uiR.msg = ""; pintarR();
      var r = await chamarVenda({ action: "recebimentoValor", pageId: pageId, item: "OUTRO", rotulo: rot, valor: v });
      if (!vivo()) return;
      if (r.ok) uiR.novo = {};
      depoisR(r, function (x) { return x.ok ? "Recebimento “" + rot + "” acrescentado." : mensagemRec(x); });
    }
    async function finRec() {
      if (uiR.ocupado || !estadoR) return;
      var f = uiR.arquivos.FIN || null, n = (estadoR.contratoFin && estadoR.contratoFin.arquivos) || 0;
      if (!f && !n) { uiR.finMsg = mensagemRec({ erro: "SEM_ARQUIVO" }); pintarR(); return; }
      if (!window.confirm((f ? "Guardar e ler o contrato de financiamento " + f.name : "Ler de novo o último contrato de financiamento guardado") +
                          "? O valor financiado (e o FGTS e o subsídio, se o contrato mostrar) será trocado pelo do contrato.")) return;
      uiR.ocupado = "FIN"; uiR.finMsg = ""; pintarR();
      var payload = { action: "recebimentoLerContratoFin", pageId: pageId };
      if (f) {
        var arq = await prepararArquivo(f);
        if (arq.erro) { if (vivo()) { uiR.ocupado = null; uiR.finMsg = mensagemDeErro(arq.erro); pintarR(); } return; }
        payload.arquivo = arq;
      }
      var r = await chamarVenda(payload, 150000);
      if (!vivo()) return;
      if (r.ok) delete uiR.arquivos.FIN;
      uiR.finMsg = r.ok ? ((r.preenchidos || []).length ? "Atualizado pelo contrato: " + r.preenchidos.join(", ") + "." : "Nada mudou.") +
                          ((r.observacoes || []).length ? " " + r.observacoes.join(" · ") : "") + (MC_PEDIDO[r.mcPedido] || "")
                        : mensagemRec(r);
      depoisR(r, function () { return ""; });
    }
    async function mcRec() {
      if (uiR.ocupado || !estadoR) return;
      uiR.ocupado = "MC"; uiR.msg = ""; pintarR();
      var r = await chamarVenda({ action: "recebimentoMC", pageId: pageId });
      if (!vivo()) return;
      depoisR(r, function (x) { return x.ok ? "Pedido ao Mais Controle na fila." + (MC_PEDIDO[x.mcPedido] || "") : mensagemRec(x); });
    }
    /* entrega 14: "Ver contrato assinado" — o PDF vem pela sessão do portal, como o pré-contrato */
    async function verAssinado() {
      if (ctxA.ocupado) return;
      var w = window.open("about:blank", "_blank");
      ctxA.ocupado = "ver"; ctxA.msg = ""; pintarA();
      var r = await chamarVenda({ action: "verContratoAssinado", pageId: pageId }, 90000);
      if (!vivo()) { if (w) { try { w.close(); } catch (e) {} } return; }
      ctxA.ocupado = null;
      if (r.ok && r.base64) {
        if (w) { try { w.opener = null; } catch (e) {} w.location.href = urlDoPdf(r.base64); }
        else ctxA.msg = "O navegador bloqueou a janela — libere pop-ups para o portal e clique de novo.";
      } else {
        if (w) { try { w.close(); } catch (e) {} }
        ctxA.msg = window.VendaAssinatura ? window.VendaAssinatura.mensagemAssinatura(r) : mensagemDeErro(r.erro);
      }
      pintarA();
    }
    function pintarA() {
      if (assinadoA() !== vistoA) return pintar();   /* 01/11 (plano 23 A): assinou agora — a aba inteira muda */
      if (enviadoA() !== vistoEnvA) return pintar();   /* 03/11: enviou ou cancelou agora — a aba Contrato trava/destrava */
      if (ctxA.troca) rascunhoFia(uiC.rascunho, caixasFia());   /* 18/11: o que foi digitado no bloco da troca sobrevive ao redesenho */
      var w = dentro(".vb-ass"); if (w) w.innerHTML = htmlAss();
      garantirAssinados();
    }
    /* termo de pré-reserva */
    function htmlAssPR() {
      if (!window.VendaAssinatura) return '<div class="grp">Enviar termo de reserva via Clicksign</div><div class="vazio">carregando…</div>';
      ctxP.contratoGerado = !!(estadoP && estadoP.gerado);
      return window.VendaAssinatura.montarBlocoAssinatura(ctxP);
    }
    /* 27/10 (dono): "Corrigir e-mail" abre a tela do PORTAL numa aba nova. Comprador: a célula Email da
       Planilha Casas Condomínio (condomínio) ou o painel da casa (rua). Vendedor e corretor ainda não têm tela. */
    function linkCorrigir(quem) {
      if (quem !== "comprador") return "";
      return "vendas.html?" + (comPR ? "cond=" + encodeURIComponent(pageId) + "&editar=Email" : "abrir=" + encodeURIComponent(pageId));
    }
    function guardarContaPR() {
      var w = dentro(".vb-pr"); if (!w || !w.querySelector("[data-pr-c]")) return;
      var c = uiP.contaDigitada || contaDaTela(estadoP);
      Array.prototype.forEach.call(w.querySelectorAll("[data-pr-c]"), function (x) { c[x.getAttribute("data-pr-c")] = x.value; });
      uiP.contaDigitada = c;
      guardarPagPR();
    }
    function guardarPagPR() {
      var w = dentro(".vb-pr"); if (!w || !w.querySelector("[data-pr-p]")) return;
      var g = {};
      Array.prototype.forEach.call(w.querySelectorAll("[data-pr-p]"), function (x) { g[x.getAttribute("data-pr-p")] = x.value; });
      uiP.pagDigitado = g;
    }
    function pintarP() {
      if (pintando) { repintar = true; return; }
      if (assinadoP() !== vistoP) return pintar();
      var w = dentro(".vb-pr"); if (w) { guardarContaPR(); w.innerHTML = htmlPR(); }
      var a = dentro(".vb-pr-ass"); if (a) a.innerHTML = htmlAssPRVisivel();
      garantirAssinados();
    }
    function pintarD() { var w = dentro(".vb-conf"); if (w) w.innerHTML = htmlConferencia(estadoD, uiD); }
    async function carregarConf() {
      var r = await chamarVenda({ action: "conferenciaEstado", pageId: pageId }, 90000);
      if (!vivo()) return;
      if (r.ok) { estadoD = r; uiD.msg = ""; } else uiD.msg = mensagemContrato(r);
      pintarD();
    }
    async function aoClicarConf(acao) {
      if (uiD.ocupado) return;
      if (acao === "d-conferir") {
        uiD.ocupado = "conferir"; uiD.msg = ""; pintarD();
        var r = await chamarVenda({ action: "conferirDocumentos", pageId: pageId }, 150000);
        if (!vivo()) return;
        uiD.ocupado = null;
        if (r.ok) { estadoD = { feito: true, linhas: r.linhas, confirmados: r.confirmados || {}, em: r.em, por: "", atual: true, podeLiberar: estadoD && estadoD.podeLiberar }; }
        else uiD.msg = r.erro === "FALTAM_DADOS" ? "Faltam dados: " + (r.faltas || []).join("; ") : mensagemContrato(r);
        pintarD();
        return;
      }
      if (/^d-corr-/.test(acao)) return aoCorrigir(acao);
      var m = /^d-(abrir|ok)-(\d+)$/.exec(acao), i = m ? Number(m[2]) : -1, l = estadoD && estadoD.linhas && estadoD.linhas[i];
      if (!l) return;
      if (m[1] === "abrir") {
        var w = window.open("about:blank", "_blank");
        uiD.ocupado = "abrir"; pintarD();
        var rv = await chamarVenda({ action: "verDocumentoConferencia", pageId: pageId, coluna: l.coluna }, 90000);
        if (!vivo()) { if (w) { try { w.close(); } catch (e) {} } return; }
        uiD.ocupado = null;
        if (rv.ok && rv.base64) {
          var bin = atob(rv.base64), bytes = new Uint8Array(bin.length);
          for (var k = 0; k < bin.length; k++) bytes[k] = bin.charCodeAt(k);
          var url = URL.createObjectURL(new Blob([bytes], { type: rv.mime || "application/pdf" }));
          if (w) { try { w.opener = null; } catch (e) {} w.location.href = url; }
          else uiD.msg = "O navegador bloqueou a janela — libere pop-ups para o portal e clique de novo.";
          if (rv.total > 1) uiD.msg = "Este documento tem " + rv.total + " arquivos; abriu o último (o Notion mostra todos).";
        } else {
          if (w) { try { w.close(); } catch (e) {} }
          uiD.msg = rv.erro === "SEM_ARQUIVO" ? "Não há arquivo anexado para este documento." : mensagemContrato(rv);
        }
        pintarD();
        return;
      }
      if (!window.confirm("Você abriu o documento e confere que está certo (" + l.pessoa + " · " + l.rotulo + ")?")) return;
      uiD.ocupado = "ok"; pintarD();
      var motivo = "";
      if (soAdm(l)) {
        motivo = String(window.prompt("Motivo para liberar " + l.pessoa + " · " + l.rotulo + " (fica registrado):") || "").trim();
        if (motivo.length < 5) { uiD.ocupado = null; uiD.msg = "Nada liberado: escreva o motivo."; pintarD(); return; }
      }
      var ro = await chamarVenda({ action: "confirmarConferencia", pageId: pageId, indice: i, motivo: motivo });
      if (!vivo()) return;
      uiD.ocupado = null;
      if (ro.ok) estadoD.confirmados = ro.confirmados; else uiD.msg = mensagemContrato(ro);
      pintarD();
    }
    /* 31/10/2026: Corrigir aqui — abre (lê as colunas da venda), usa o valor lido, salva ou cancela */
    async function aoCorrigir(acao) {
      var c = uiD.corr, l;
      if (acao === "d-corr-cancelar") { uiD.corr = null; pintarD(); return; }
      if (acao === "d-corr-usar") {
        l = c && estadoD.linhas[c.i];
        var inp = dentro(".vb-conf [data-corr-col]");
        if (l && inp) { inp.value = l.lido; inp.focus(); }
        return;
      }
      if (acao === "d-corr-salvar") {
        if (!c || !c.campos) return;
        l = estadoD.linhas[c.i]; var valores = {};
        raiz.querySelectorAll(".vb-conf [data-corr-col]").forEach(function (x) { valores[x.getAttribute("data-corr-col")] = x.value; });
        c.campos.forEach(function (x) { if (x.coluna in valores) x.valor = valores[x.coluna]; });
        uiD.ocupado = "corrigir"; pintarD();
        var rs = await chamarVenda({ action: "corrigirConferencia", pageId: pageId, item: l.item, campo: l.campo, valores: valores });
        if (!vivo()) return;
        uiD.ocupado = null;
        if (!rs.ok) { uiD.msg = rs.erro === "CPF_INVALIDO" ? "CPF inválido — confira os números." : mensagemContrato(rs); pintarD(); return; }
        uiD.corr = null;
        var aviso = rs.mudou && rs.mudou.length ? "Corrigido (" + rs.mudou.join(", ") + "). Gere o contrato de novo para sair com o dado certo." : "Nada mudou.";
        uiD.msg = aviso;
        if (rs.mudou && rs.mudou.length) {
          /* 22/12/2026 (dono): "quero q atualize automaticamente a tela (no contrato), sem recarregar a página" —
             a linha muda na hora, e o resto (planilha, título do cartão, contrato) se relê por baixo */
          var gravados = {};
          rs.mudou.forEach(function (col) { if (col in valores) gravados[col] = valores[col]; });
          if (c.campos.length === 1 && c.campos[0].coluna in gravados) { l.esperado = String(gravados[c.campos[0].coluna]).trim(); l.situacao = "ok"; }
          pintarD();
          try { window.dispatchEvent(new CustomEvent("venda:dados-gravados", { detail: { pageId: pageId, gravados: gravados, tudo: true } })); } catch (e) {}
          carregarContrato();
          await carregarConf();     /* o servidor refaz a situação de verdade; a mensagem continua */
          if (vivo()) { uiD.msg = aviso; pintarD(); }
        } else pintarD();
        return;
      }
      var m = /^d-corr-(\d+)$/.exec(acao), i = m ? Number(m[1]) : -1;
      l = estadoD && estadoD.linhas && estadoD.linhas[i];
      if (!l) return;
      uiD.corr = { i: i, carregando: true }; pintarD();
      var r = await chamarVenda({ action: "corrigirConferenciaCampos", pageId: pageId, item: l.item, campo: l.campo });
      if (!vivo() || !uiD.corr || uiD.corr.i !== i) return;
      if (r.ok) uiD.corr = { i: i, campos: r.campos };
      else uiD.corr = { i: i, erro: r.erro === "NAO_CORRIGE_AQUI" ? "Este campo não se corrige aqui — use o link para completar a venda." :
                                    r.erro === "COLUNA_FALTANDO" ? "A venda não tem a coluna " + (r.faltas || []).join(", ") + "." : mensagemContrato(r) };
      pintarD();
    }
    async function carregarPR() {
      var r = await chamarVenda({ action: "preReservaEstado", pageId: pageId });
      if (!vivo()) return;
      if (r.ok) { estadoP = { conta: r.conta || "", contaCampos: r.contaCampos || null, gerado: !!r.gerado, nome: r.nome || "", valor: r.valor,
                              dataPagamento: r.dataPagamento || "", dataLimite: r.dataLimite || "", dataLimiteDigitada: r.dataLimiteDigitada || "", historico: r.historico || "",
                              incluirConjuge: !!r.incluirConjuge, temConjuge: !!r.temConjuge }; uiP.msg = ""; }
      else uiP.msg = mensagemPR(r);
      pintarP();
    }
    async function carregarAssPR() {
      var r = await chamarVenda({ action: "assinaturaEstado", pageId: pageId, doc: "PRE_RESERVA" }, 90000);
      if (!vivo()) return;
      if (r.ok) { ctxP.estado = { situacao: r.situacao || "", envelope: !!r.envelope, signatarios: r.signatarios || [], temAssinado: !!r.temAssinado, aguardandoArquivo: !!r.aguardandoArquivo }; ctxP.msg = ""; }
      else ctxP.msg = window.VendaAssinatura ? window.VendaAssinatura.mensagemAssinatura(r) : "";
      pintarP();
    }
    function abrirPdf(w, r, uiAlvo, msgErro) {
      if (r.ok && r.base64) {
        var bin = atob(r.base64), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var url = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
        if (w) { try { w.opener = null; } catch (e) {} w.location.href = url; }
        else uiAlvo.msg = "O navegador bloqueou a janela — libere pop-ups para o portal e clique de novo.";
      } else {
        if (w) { try { w.close(); } catch (e) {} }
        uiAlvo.msg = msgErro(r);
      }
    }
    /* 01/11/2026: liga/desliga o cônjuge no termo; grava na hora e, se o servidor recusar, a caixa volta ao que estava */
    async function aoMarcarConjugePR(marcado) {
      if (uiP.ocupado || !estadoP) return;
      uiP.ocupado = "conj"; uiP.msg = ""; pintarP();
      var rj = await chamarVenda({ action: "salvarConjugePreReserva", pageId: pageId, incluir: !!marcado });
      if (!vivo()) return;
      uiP.ocupado = null;
      if (rj.ok) {
        estadoP.incluirConjuge = !!rj.incluirConjuge;
        uiP.msg = rj.incluirConjuge ? "O cônjuge vai assinar o termo." + (estadoP.gerado ? " Envie para assinatura de novo." : "") : "Só o comprador assina o termo.";
      } else uiP.msg = rj.mensagem || mensagemPR(rj);   /* a caixa volta ao que estava: pintarP redesenha de estadoP */
      pintarP();
    }
    /* 06/11: grava valor, pagamento e data limite e atualiza o estado da tela */
    async function salvarPagPR(pd) {
      var rp = await chamarVenda({ action: "salvarPagamentoPreReserva", pageId: pageId, valor: lerNumBR(pd.valor), data: pd.data || "", limite: pd.limite || "" });
      if (rp.ok && estadoP) {
        estadoP.valor = rp.valor; estadoP.dataPagamento = rp.dataPagamento; estadoP.dataLimite = rp.dataLimite;
        estadoP.dataLimiteDigitada = rp.dataLimiteDigitada || ""; estadoP.historico = rp.historico || "";
        uiP.pagDigitado = undefined;
      }
      return rp;
    }
    async function aoClicarPR(acao) {
      if (uiP.ocupado || !estadoP) return;
      if (acao === "pr-ver") {
        var w = window.open("about:blank", "_blank");
        uiP.ocupado = "ver"; uiP.msg = ""; pintarP();
        var rv = await chamarVenda({ action: "verTermoPreReserva", pageId: pageId }, 90000);
        if (!vivo()) { if (w) { try { w.close(); } catch (e) {} } return; }
        uiP.ocupado = null; abrirPdf(w, rv, uiP, mensagemPR); pintarP();
        return;
      }
      if (acao === "pr-salvar-pag") {
        guardarPagPR();
        var pd = uiP.pagDigitado || {};
        uiP.ocupado = "pag"; uiP.msg = ""; pintarP();
        var rp = await salvarPagPR(pd);
        if (!vivo()) return;
        uiP.ocupado = null;
        if (rp.ok) uiP.msg = !rp.mudou ? "Nada mudou." : "Valor e datas salvos." + (estadoP.gerado ? " Gere o termo de novo para valer." : "");
        else uiP.msg = mensagemPR(rp);
        pintarP();
        return;
      }
      /* 06/11/2026 (dono): pergunta do Reservar — salva valor, pagamento e data limite e já gera o termo */
      if (acao === "pr-rapido-fechar") { if (typeof window.propFecharPreReserva === "function") window.propFecharPreReserva(); return; }
      if (acao === "pr-rapido-gerar") {
        guardarPagPR();
        var pr = uiP.pagDigitado || {};
        uiP.ocupado = "rapido"; uiP.msg = ""; uiP.faltas = null; pintarP();
        var rs = await salvarPagPR(pr);
        if (!vivo()) return;
        if (!rs.ok) { uiP.ocupado = null; uiP.msg = mensagemPR(rs); pintarP(); return; }
        var rq = await chamarVenda({ action: "gerarTermoPreReserva", pageId: pageId }, 150000);
        if (!vivo()) return;
        uiP.ocupado = null; uiP.rapido = false;   /* daqui em diante, a tela inteira do termo (ver, conta, cônjuge, Clicksign) */
        if (rq.ok) { estadoP.gerado = true; estadoP.nome = rq.nome || ""; uiP.msg = "Termo gerado — confira em Visualizar termo e envie para assinatura."; }
        else if (rq.erro === "FALTAM_DADOS") { uiP.faltas = rq.faltas || []; uiP.msg = "Valor e datas salvos. O termo sai quando o cadastro estiver completo — use Gerar termo de reserva."; }
        else uiP.msg = "Valor e datas salvos, mas o termo não foi gerado: " + mensagemPR(rq);
        pintarP();
        if (!rq.ok && rq.erro === "SEM_RESPOSTA") carregarPR();
        return;
      }
      if (acao === "pr-salvar-conta") {
        guardarContaPR();
        uiP.ocupado = "conta"; uiP.msg = ""; pintarP();
        var cs = uiP.contaDigitada || contaDaTela(estadoP), envio = { forma: cs.forma, banco: cs.banco };
        if (cs.forma === "PIX") envio.chave = cs.chave; else { envio.agencia = cs.agencia; envio.conta = cs.conta; envio.tipo = cs.tipo; }
        var rc = await chamarVenda({ action: "salvarContaPreReserva", pageId: pageId, conta: envio });
        if (!vivo()) return;
        uiP.ocupado = null;
        if (rc.ok) {
          estadoP.conta = rc.conta; estadoP.contaCampos = rc.contaCampos || null; uiP.contaDigitada = undefined;
          uiP.msg = "Conta salva: " + rc.conta + (estadoP.gerado ? " — gere o termo de novo para valer." : "");
        }
        else uiP.msg = mensagemPR(rc);
        pintarP();
        return;
      }
      if (acao === "pr-gerar") {
        if (estadoP.gerado && !window.confirm("Gerar o termo de novo? O termo anterior fica no histórico da coluna; envie o novo para assinatura.")) return;
        uiP.ocupado = "gerar"; uiP.msg = ""; uiP.faltas = null; pintarP();
        var rg = await chamarVenda({ action: "gerarTermoPreReserva", pageId: pageId }, 150000);
        if (!vivo()) return;
        uiP.ocupado = null;
        if (rg.ok) { estadoP.gerado = true; estadoP.nome = rg.nome || ""; uiP.msg = "Termo gerado — confira em Visualizar termo e envie para assinatura."; }
        else if (rg.erro === "FALTAM_DADOS") uiP.faltas = rg.faltas || [];
        else uiP.msg = mensagemPR(rg);
        pintarP();
        if (!rg.ok && rg.erro === "SEM_RESPOSTA") carregarPR();
      }
    }
    /* 03/11 (dono): a data limite escolhida ao lado do botão Enviar (mesma linha do botão clicado) */
    function prazoDaTela(b) {
      var i = b && b.parentNode && b.parentNode.querySelector ? b.parentNode.querySelector("input[data-prazo]") : null;
      return i ? String(i.value || "") : "";
    }
    async function aoClicarAssPR(acao, b) {
      if (!window.VendaAssinatura || ctxP.ocupado) return;
      ctxP.contratoGerado = !!(estadoP && estadoP.gerado);
      var novo = await window.VendaAssinatura.executarAcaoAssinatura(acao, ctxP, {
        pageId: pageId,
        alvo: b ? b.getAttribute("data-sig") : "",   /* 03/11: Trocar e-mail */
        perguntar: function (t, v) { return window.prompt(t, v); },
        confirmar: function (t) { return window.confirm(t); },
        confirmarEmails: function (o) { return window.VendaAssinatura.abrirConfirmacaoEmails(o); },   /* 23/11 (dono) */
        lerPrazo: function () { return prazoDaTela(b); },
        chamar: function (p) { return chamarVenda(p, ESPERA_ASSINATURA); },
        pintar: function (c) { ctxP = c; pintarP(); },
        linkCorrigir: linkCorrigir
      });
      if (!vivo()) return;
      ctxP = novo; pintarP();
    }
    async function verAssinadoPR() {
      if (ctxP.ocupado) return;
      var w = window.open("about:blank", "_blank");
      ctxP.ocupado = "ver"; ctxP.msg = ""; pintarP();
      var r = await chamarVenda({ action: "verContratoAssinado", pageId: pageId, doc: "PRE_RESERVA" }, 90000);
      if (!vivo()) { if (w) { try { w.close(); } catch (e) {} } return; }
      ctxP.ocupado = null;
      abrirPdf(w, r, ctxP, function (x) { return window.VendaAssinatura ? window.VendaAssinatura.mensagemAssinatura(x) : mensagemDeErro(x.erro); });
      pintarP();
    }
    /* Ver (janela nova) e Baixar (link com download = "<nome> - ASSINADO.pdf") de um documento assinado */
    async function abrirDocAssinado(b, acao) {
      var VA = window.VendaAssinatura;
      if (!VA) return;
      var termo = acao.charAt(0) === "p", c = termo ? ctxP : ctxA;
      if (c.ocupado) return;
      var ver = /-ver$/.test(acao), w = ver ? window.open("about:blank", "_blank") : null;
      c.ocupado = "baixar"; c.msg = "";
      if (termo) pintarP(); else pintarA();
      var res = await VA.baixarAssinado(c, b.getAttribute("data-doc"), { pageId: pageId, chamar: function (p) { return chamarVenda(p, 90000); } }, b.getAttribute("data-env") || "");
      if (!vivo()) { if (w) { try { w.close(); } catch (e) {} } return; }
      var n = res.ctx;
      if (res.arquivo) {
        var bin = atob(res.arquivo.base64), bytes = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        var arq = typeof File === "function" ? new File([bytes], res.arquivo.nome, { type: "application/pdf" }) : new Blob([bytes], { type: "application/pdf" });
        var url = URL.createObjectURL(arq);
        if (ver) {
          if (w) { try { w.opener = null; } catch (e) {} w.location.href = url; }
          else n.msg = "O navegador bloqueou a janela — libere pop-ups para o portal e clique de novo.";
        } else {
          var a = document.createElement("a");
          a.href = url; a.download = res.arquivo.nome; a.rel = "noopener"; a.style.display = "none";
          document.body.appendChild(a); a.click(); a.remove();
        }
        setTimeout(function () { try { URL.revokeObjectURL(url); } catch (e) {} }, 120000);
      } else if (w) { try { w.close(); } catch (e) {} }
      if (termo) { ctxP = n; pintarP(); } else { ctxA = n; pintarA(); }
    }
    function pintarM() {
      var w = dentro(".vb-mc"); if (w) w.innerHTML = htmlMC(estadoM, uiM);
      if (comPR && !soPR && uiA.vendaId !== ((estadoM && estadoM.vendaId) || "")) pintarAnt();   /* a venda foi lançada: o botão Antecipar aparece */
    }

    async function carregarAss() {
      var r = await chamarVenda({ action: "assinaturaEstado", pageId: pageId }, 90000);
      if (!vivo()) return;
      if (r.ok) {
        ctxA.estado = { situacao: r.situacao || "", envelope: !!r.envelope, signatarios: r.signatarios || [], temAssinado: !!r.temAssinado, aguardandoArquivo: !!r.aguardandoArquivo };
        /* 18/11: contrato assinado com os termos pendentes, envelope próprio dos termos e o "Já assinado" */
        if (r.contratoAssinado) ctxA.estado.contratoAssinado = true;
        if (r.termos) ctxA.estado.termos = r.termos;
        if (Array.isArray(r.jaAssinado)) ctxA.estado.jaAssinado = r.jaAssinado;
        ctxA.msg = "";
      }
      else ctxA.msg = window.VendaAssinatura ? window.VendaAssinatura.mensagemAssinatura(r) : "";
      pintarA();
      if (r.ok) avisarContratoEnviado(pageId, ctxA.estado);
    }
    async function aoClicarAss(acao, b) {
      if (!window.VendaAssinatura || ctxA.ocupado) return;
      ctxA.contratoGerado = contratoFinal(estadoC);
      ctxA.desatualizado = !!(contratoFinal(estadoC) && estadoC.envioDesatualizado);   /* 03/11: trava o Enviar */
      /* 01/11 (dono): prévia das assinaturas — a janela abre no clique (senão o navegador bloqueia) */
      var janelaPrevia = acao === "a-previa" ? window.open("about:blank", "_blank") : null;
      ligarTroca();
      var novo = await window.VendaAssinatura.executarAcaoAssinatura(acao, ctxA, {
        pageId: pageId,
        alvo: b ? b.getAttribute("data-sig") : "",   /* 03/11: Trocar e-mail */
        n: b ? b.getAttribute("data-n") : "",          /* 18/11: Ver termo novo da troca */
        abrirPdf: function (nome, b64) {               /* 18/11: termos novos gerados na troca (base64 da resposta) */
          var w = window.open("about:blank", "_blank");
          abrirPdf(w, { ok: true, base64: b64 }, ctxA, function () { return ""; });
        },
        perguntar: function (t, v) { return window.prompt(t, v); },
        mostrarPrevia: function (prev) { return window.RubricasVenda ? window.RubricasVenda.mostrarPrevia(prev, janelaPrevia) : null; },
        confirmar: function (t) { return window.confirm(t); },
        confirmarEmails: function (o) { return window.VendaAssinatura.abrirConfirmacaoEmails(o); },   /* 23/11 (dono) */
        lerPrazo: function () { return prazoDaTela(b); },
        chamar: function (p) { return chamarVenda(p, ESPERA_ASSINATURA); },
        pintar: function (c) { ctxA = c; pintarA(); },
        linkCorrigir: linkCorrigir
      });
      if (!vivo()) return;
      ctxA = novo; pintarA();
      avisarContratoEnviado(pageId, ctxA.estado);
      /* 18/11: depois de enviar/cancelar os termos, relê a situação dos dois envelopes e o contrato */
      if (ctxA.recarregar) { ctxA.recarregar = false; await carregarAss(); if (vivo()) await carregarContrato(); }
    }

    /* Mais Controle */
    async function carregarMC() {
      var r = await chamarVenda({ action: "mcEstado", pageId: pageId });
      if (!vivo()) return null;
      if (r.ok) { estadoM = { situacao: r.situacao || "", vendaId: r.vendaId || "" }; }
      else uiM.msg = mensagemMC(r);
      pintarM();
      if (r.ok && uiM.condominio && r.vendaId) carregarCom();
      return r;
    }
    /* 24/11: Comissão do corretor (ComissaoMC.gs) */
    async function carregarCom() {
      var cm = uiM.comissao;
      var r = await chamarVenda({ action: "mcComissaoEstado", pageId: pageId });
      if (!vivo()) return null;
      if (r.ok) { cm.estado = r; cm.msg = ""; } else cm.msg = mensagemMC(r);
      /* 16/12: quem está digitando a chave Pix não perde o campo na releitura de 10 em 10 s (o estado fica guardado) */
      var foco = document.activeElement;
      if (foco && foco.closest && foco.closest(".vb-mc .com-pix")) return r;
      pintarM();
      return r;
    }
    function acompanharCom(voltas) {
      if (esperaCom) clearTimeout(esperaCom);
      esperaCom = setTimeout(async function () {
        esperaCom = null;
        if (!vivo()) return;
        var r = await carregarCom();
        if (r && r.ok && r.processando && voltas > 1) acompanharCom(voltas - 1);
      }, 10000);
    }
    /* o que está nos campos vira estado (sem repintar: repintar no blur engoliria o clique no botão) */
    function lerFormCom() {
      var cm = uiM.comissao, w = raiz; if (!w || !cm.estado) return;
      var vs = w.querySelectorAll('.vb-mc [data-com="v"]'), ds = w.querySelectorAll('.vb-mc [data-com="d"]');
      if (!vs.length || vs.length !== ds.length) return;
      cm.ui.valores = Array.prototype.map.call(vs, function (x) { return x.value; });
      cm.ui.datas = Array.prototype.map.call(ds, function (x) { return x.value; });
    }
    function comAoVivo() {
      var cm = uiM.comissao, w = dentro(".vb-mc"); if (!w || !cm.estado) return;
      lerFormCom();
      var c = comCalculo(cm.estado, Object.assign({}, cm.ui, { testes: uiM.testes }));
      var so = w.querySelector(".com-soma"); if (so) so.textContent = c.soma;
      var bp = w.querySelector('[data-acao="com-previa"]'), bl = w.querySelector('[data-acao="com-lancar"]');
      if (bp) bp.disabled = !c.podePrevia;
      if (bl) bl.disabled = !c.podeLancar;
    }
    function aoMudarCom(el) {
      var cm = uiM.comissao, k = el.getAttribute("data-com"); if (!cm.estado) return;
      if (k === "v" || k === "d") { comAoVivo(); return; }
      if (/^pix-/.test(k)) {   /* 07/12: Cadastrar chave Pix — guarda sem repintar (o foco fica no campo) */
        var px = cm.ui.pix = cm.ui.pix || {};
        px[{ "pix-tipo": "tipo", "pix-chave": "chave", "pix-doc": "doc" }[k]] = el.value; px.aberto = true;
        var bs = raiz && raiz.querySelector('.vb-mc [data-acao="com-pix-salvar"]');
        if (bs) bs.disabled = !String(px.chave || "").trim() || !!cm.ui.ocupado || !!uiM.testes || cm.ui.adm === false;
        return;
      }
      lerFormCom();
      if (k === "modo") { cm.ui.modo = el.value === "parcelado" ? "parcelado" : "vista"; cm.ui.valores = null; cm.ui.datas = null; }
      else if (k === "n") { cm.ui.modo = "parcelado"; cm.ui.n = Number(el.value) || 2; cm.ui.valores = null; cm.ui.datas = null; }
      else if (k === "fav") cm.ui.fav = el.value;
      pintarM();
    }
    async function aoClicarCom(acao) {
      var cm = uiM.comissao;
      if (cm.ui.ocupado || uiM.ocupado) return;
      if (acao === "com-atualizar") { cm.msg = ""; await carregarCom(); return; }
      if (!cm.estado) return;
      if (acao === "com-pix-salvar") {   /* 07/12/2026: grava a chave no cadastro de corretores e já pede a prévia */
        var px = cm.ui.pix || {};
        if (!String(px.chave || "").trim()) return;
        cm.ui.ocupado = acao; cm.msg = ""; pintarM();
        var rp = await chamarVenda({ action: "mcComissaoPix", pageId: pageId, tipo: px.tipo || "CPF", chave: px.chave, documento: px.doc || "" });
        if (!vivo()) return;
        cm.ui.ocupado = null;
        if (!rp.ok) { cm.msg = mensagemMC(rp); pintarM(); return; }
        cm.ui.pix = { tipo: px.tipo };
        lerFormCom();
        var cp = comCalculo(cm.estado, Object.assign({}, cm.ui, { testes: uiM.testes }));
        if (!cp.podePrevia) { cm.msg = "Chave salva no cadastro do corretor. Clique em Ver prévia."; pintarM(); return; }
        acao = "com-previa";
      }
      lerFormCom();
      var c = comCalculo(cm.estado, Object.assign({}, cm.ui, { testes: uiM.testes }));
      var aplicar = acao === "com-lancar";
      if (!c.podePrevia || (aplicar && !c.podeLancar)) return;
      var n = c.form.res.valores.length;
      if (aplicar && !window.confirm("Lançar " + comReais(comCent(c.form.res.soma)) + " em " + n + " parcela(s) para " + (c.favNome || "o favorecido da prévia") + " no Mais Controle?")) return;
      cm.ui.ocupado = acao; cm.msg = ""; pintarM();
      var r = await chamarVenda({ action: "mcComissao", pageId: pageId, parcelas: c.form.res.texto, favorecido: c.favEf || "", aplicar: aplicar }, 90000);
      if (!vivo()) return;
      cm.ui.ocupado = null;
      if (r.ok) {
        if (!aplicar) { cm.ui.favPrevia = c.favEf || ""; cm.ui.parcelasPrevia = c.form.res.texto; }
        cm.msg = aplicar ? "Lançamento pedido ao robô — em 1 a 3 minutos clique em Atualizar." : "Prévia pedida ao robô.";
      } else cm.msg = mensagemMC(r);
      await carregarCom();
      if (r.ok) acompanharCom(24);
    }
    function acompanharMC(voltas) {
      if (esperaM) clearTimeout(esperaM);
      esperaM = setTimeout(async function () {
        esperaM = null;
        if (!vivo()) return;
        var r = await carregarMC();
        if (r && r.ok && /^PROCESSANDO/.test(r.situacao || "") && voltas > 1) acompanharMC(voltas - 1);
      }, 10000);
    }
    async function aoClicarMC(acao) {
      if (uiM.ocupado) return;
      if (acao === "mc-atualizar") { uiM.msg = ""; await carregarMC(); return; }
      if (acao === "mc-anexar" || acao === "mc-anexar-zip") {   /* 03/11: AnexosMC.gs */
        uiM.ocupado = acao; uiM.msg = ""; pintarM();
        var ra = await chamarVenda({ action: "mcAnexar", pageId: pageId, zip: acao === "mc-anexar-zip" });
        if (!vivo()) return;
        uiM.ocupado = null;
        uiM.msg = ra.ok ? "Pedido ao robô do servidor — em 1 a 3 minutos clique em Atualizar." : mensagemMC(ra);
        await carregarMC();
        return;
      }
      var aplicar = acao === "mc-lancar";
      if (aplicar && !window.confirm("Lançar esta venda no Mais Controle? Será criado o cliente (se não existir) e a venda com as parcelas da prévia.")) return;
      uiM.ocupado = acao; uiM.msg = ""; pintarM();
      var r = await chamarVenda({ action: "mcLancar", pageId: pageId, aplicar: aplicar });
      if (!vivo()) return;
      uiM.ocupado = null;
      uiM.msg = r.ok ? (aplicar ? "Lançamento pedido ao robô." : "Prévia pedida ao robô.") : mensagemMC(r);
      await carregarMC();
      if (r.ok) acompanharMC(24);
    }

    /* Contrato. seqC: sobe a cada ação; resposta com seq diferente do capturado é descartada.
     * carregandoC evita pedidos paralelos quando o bloco é recriado enquanto o estado carrega. */
    async function carregarContrato() {
      if (carregandoC) return;
      carregandoC = true;
      var seq = ++seqC;
      var r = await chamarVenda({ action: "contratoEstado", pageId: pageId });
      carregandoC = false;
      if (seq !== seqC || !vivo()) return;
      if (r.ok) { estadoC = estadoContrato(r); uiC.msg = ""; }
      else uiC.msg = mensagemContrato(r);
      pintar();
      if (r.ok) avisarContratoGerado(pageId, estadoC);
      /* 31/10/2026: o cartão do condomínio mostra o quadro do link só quando falta algo (vendas.html escuta) */
      if (r.ok) try { window.dispatchEvent(new CustomEvent("venda:faltas-cliente", { detail: { pageId: pageId, faltas: estadoC.faltasCliente || null } })); } catch (e) {}
    }
    async function aoClicar(ev) {
      var b = ev.target.closest("[data-acao]"); if (!b || b.disabled || !vivo()) return;
      var acao = b.getAttribute("data-acao"), r, seq;
      if (/^mc-/.test(acao)) return aoClicarMC(acao);
      if (/^com-/.test(acao)) return aoClicarCom(acao);
      if (/^pr-/.test(acao)) return aoClicarPR(acao);
      if (acao === "c-fluxo-pdf") {   /* 04/11: o PDF do quadro do cartão, com o fluxo que está salvo */
        if (typeof window.condPdfFluxo === "function") window.condPdfFluxo(pageId);
        return;
      }
      if (acao === "c-fluxo-ver") {
        /* 31/10/2026: abre o Quadro do pro soluto do cartão (aba Contrato) */
        var box = raiz && raiz.closest ? raiz.closest(".cd-cardbox") : null, dd = box && box.querySelector("details.cd-dobra");
        if (dd) { dd.open = true; dd.scrollIntoView({ behavior: "smooth", block: "start" }); }
        return;
      }
      if (/^f-/.test(acao)) return aoClicarFin(acao);
      if (/^an-/.test(acao)) return aoClicarAnt(b, acao);
      if (/^d-/.test(acao)) return aoClicarConf(acao);
      if (/^[ap]-doc-(ver|baixar)$/.test(acao)) return abrirDocAssinado(b, acao);   /* 01/11 (plano 23 A) */
      if (acao === "p-ver-assinado") return verAssinadoPR();
      if (/^p-/.test(acao)) return aoClicarAssPR(acao, b);
      if (acao === "a-ver-assinado") return verAssinado();
      if (/^a-/.test(acao)) return aoClicarAss(acao, b);
      if (acao === "r-confirmar") return confirmarRec(b);
      if (acao === "r-remover") return removerRec(b);       /* 05/11: vários pagamentos, valor esperado, outros, contrato, MC */
      if (acao === "r-editar") return editarRec(b);
      if (acao === "r-valor") return valorRec(b);
      if (acao === "r-novo") return novoRec();
      if (acao === "r-fin") return finRec();
      if (acao === "r-mc") return mcRec();
      if (acao === "r-resumo") return copiarResumo();
      if (uiC.ocupadoContrato) return;
      if (acao === "c-ver") {
        /* abre a janela AGORA, dentro do clique (antes de qualquer await), senão o
         * navegador a bloqueia; depois só troca o endereço. Sem "noopener" aqui
         * (devolveria null): o opener é zerado à mão. */
        var w = window.open("about:blank", "_blank");
        uiC.ocupadoContrato = "ver"; uiC.msg = ""; uiC.link = null; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: "contratoEstado", pageId: pageId });
        if (seq !== seqC || !vivo()) { if (w) { try { w.close(); } catch (e) {} } return; }
        uiC.ocupadoContrato = null;
        if (r.ok) estadoC = estadoContrato(r);
        if (r.ok && r.gerado && /^https:\/\//.test(r.url || "")) {
          if (w) { try { w.opener = null; } catch (e) {} w.location.href = r.url; }
          else uiC.link = r.url;
        } else {
          if (w) { try { w.close(); } catch (e) {} }
          uiC.msg = r.ok ? "Ainda não há contrato gerado." : mensagemContrato(r);
        }
        pintar();
        return;
      }
      if (acao === "c-ver-cfd-pre" || acao === "c-ver-cfd-pos") {
        /* 28/10: termo de confissão — o PDF vem pelo portal, como o pré-contrato */
        var wc = window.open("about:blank", "_blank");
        uiC.ocupadoContrato = "ver"; uiC.msg = ""; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: "verConfissao", pageId: pageId, tipo: acao === "c-ver-cfd-pos" ? "POS" : "PRE" }, 90000);
        if (seq !== seqC || !vivo()) { if (wc) { try { wc.close(); } catch (e) {} } return; }
        uiC.ocupadoContrato = null;
        if (r.ok && r.base64) {
          var binC = atob(r.base64), bytesC = new Uint8Array(binC.length);
          for (var j = 0; j < binC.length; j++) bytesC[j] = binC.charCodeAt(j);
          var urlC = URL.createObjectURL(new Blob([bytesC], { type: "application/pdf" }));
          if (wc) { try { wc.opener = null; } catch (e) {} wc.location.href = urlC; }
          else uiC.msg = "O navegador bloqueou a janela — libere pop-ups para o portal e clique de novo.";
        } else {
          if (wc) { try { wc.close(); } catch (e) {} }
          uiC.msg = mensagemContrato(r);
        }
        pintar();
        return;
      }
      if (acao === "c-ver-pre") {
        /* o PDF vem pelo portal (sessão de quem está logado), não por link do Drive. A janela abre
         * já, dentro do clique, senão o navegador bloqueia; depois recebe o PDF. */
        var wp = window.open("about:blank", "_blank");
        uiC.ocupadoContrato = "ver"; uiC.msg = ""; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: "verPreContrato", pageId: pageId }, 90000);
        if (seq !== seqC || !vivo()) { if (wp) { try { wp.close(); } catch (e) {} } return; }
        uiC.ocupadoContrato = null;
        if (r.ok && r.base64) {
          var bin = atob(r.base64), bytes = new Uint8Array(bin.length);
          for (var i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          var urlPdf = URL.createObjectURL(new Blob([bytes], { type: "application/pdf" }));
          if (wp) { try { wp.opener = null; } catch (e) {} wp.location.href = urlPdf; }
          else uiC.msg = "O navegador bloqueou a janela — libere pop-ups para o portal e clique de novo.";
        } else {
          if (wp) { try { wp.close(); } catch (e) {} }
          uiC.msg = mensagemContrato(r);
        }
        pintar();
        return;
      }
      /* 08/11/2026 (dono): reserva gerada = pergunta se já foi paga antes de gerar. Paga: o servidor põe no fluxo e a data do sinal não trava */
      /* 23/11/2026 (Gustavo): casa de rua — antes de gerar o pré-contrato, pergunta pronta × em construção; a escolha grava o
         TIPO DE CASA (se mudou) e segue para a geração */
      if (acao === "c-tipo-cancelar") { uiC.perguntaTipo = null; pintar(); return; }
      if (acao === "c-tipo-escolher") {
        var pergT = uiC.perguntaTipo, valorT = b.getAttribute("data-valor") || ""; if (!pergT || !valorT) return;
        if (semAcentoTipo(valorT) !== semAcentoTipo(pergT.atual)) {
          uiC.ocupadoContrato = "pre"; uiC.msg = ""; pintar();
          seq = ++seqC;
          r = await chamarVenda({ action: "tipoCasa", pageId: pageId, valor: valorT });
          if (seq !== seqC || !vivo()) return;
          uiC.ocupadoContrato = null;
          if (!r.ok) { uiC.msg = mensagemContrato(r); pintar(); return; }
          if (estadoC) estadoC.tipoCasa = valorT;
          avisarGravado(pageId, { ok: true, gravados: { "TIPO DE CASA": valorT } });   /* o bloco do dossiê acompanha */
        }
        acao = pergT.depois; uiC.perguntaTipo = null; uiC.tipoRespondido = true;
      }
      if ((acao === "c-pre" || acao === "c-salvar-campos") && estadoC && estadoC.casaDeRua && !uiC.tipoRespondido) {
        if (acao === "c-salvar-campos") guardarRascunho();
        uiC.perguntaTipo = { atual: estadoC.tipoCasa || "", depois: acao };
        uiC.perguntaReserva = null; uiC.msg = ""; pintar();
        return;
      }
      uiC.tipoRespondido = false;
      if (acao === "c-res-cancelar") { uiC.perguntaReserva = null; pintar(); return; }
      if (acao === "c-res-nao" || acao === "c-res-sim") {
        var pergR = uiC.perguntaReserva; if (!pergR) return;
        if (acao === "c-res-sim") {
          var cxV = raiz.querySelector('[data-res="valor"]'), cxD = raiz.querySelector('[data-res="data"]');
          pergR.valor = cxV ? cxV.value : pergR.valor; pergR.data = cxD ? cxD.value : pergR.data;
          uiC.ocupadoContrato = "pre"; uiC.msg = ""; pintar();
          seq = ++seqC;
          r = await chamarVenda({ action: "confirmarReservaPaga", pageId: pageId, valor: lerNumBR(pergR.valor), data: pergR.data || "" }, 90000);
          if (seq !== seqC || !vivo()) return;
          uiC.ocupadoContrato = null;
          if (!r.ok) {
            var grav = r.reservaGravada;
            if (grav && estadoP) { estadoP.valor = grav.valor; estadoP.dataPagamento = grav.dataPagamento; estadoP.dataLimite = grav.dataLimite; estadoP.dataLimiteDigitada = grav.dataLimiteDigitada || ""; estadoP.historico = grav.historico || ""; }
            if (grav) uiC.perguntaReserva = null;
            uiC.msg = r.erros && r.erros.length ? (grav ? "A reserva foi gravada, mas o fluxo precisa de ajuste: " : "") + r.erros.join("; ") + ". Abra o Alterar fluxo e gere de novo." : (r.mensagem || mensagemPR(r));
            pintar();
            return;
          }
          if (estadoP) { estadoP.valor = r.valor; estadoP.dataPagamento = r.dataPagamento; estadoP.dataLimite = r.dataLimite; estadoP.dataLimiteDigitada = r.dataLimiteDigitada || ""; estadoP.historico = r.historico || ""; }
          if (r.fluxo && estadoC) estadoC.fluxo = r.fluxo;
          uiC.avisoReserva = r.fluxoMudou && r.fluxoMudou.length ? "Fluxo ajustado: " + r.fluxoMudou.join("; ") + "." : "";
        }
        acao = pergR.depois; uiC.perguntaReserva = null; uiC.reservaRespondida = true;
      }
      if ((acao === "c-pre" || acao === "c-salvar-campos") && estadoP && estadoP.gerado && !uiC.reservaRespondida) {
        if (acao === "c-salvar-campos") guardarRascunho();
        var valorPR = estadoP.valor, dataPR = estadoP.dataPagamento || "";
        uiC.perguntaReserva = { valor: valorPR ? brl(valorPR) : "", data: dataPR || hojePR(), registrada: !!(valorPR && dataPR), depois: acao };
        uiC.avisoReserva = ""; uiC.msg = ""; pintar();
        return;
      }
      uiC.reservaRespondida = false;
      uiC.msgConta = "";
      /* 03/12/2026: Gerar com campo digitado e não salvo = salvar e gerar (antes o digitado era ignorado) */
      if (acao === "c-pre" && temDigitado(entradasCampos(), contaDaTelaC(), estadoC && estadoC.conta && estadoC.conta.escolhida)) acao = "c-salvar-campos";
      if (acao === "c-pre" || acao === "c-aprovar") {
        var aprovar = acao === "c-aprovar";
        if (!aprovar && etapaContrato(estadoC) === "FINAL" &&
            !window.confirm(PERGUNTA_GERAR_DE_NOVO)) return;
        if (aprovar && !window.confirm("Você conferiu o pré-contrato e está tudo certo? O contrato final será gerado (sem grifos).")) return;
        uiC.ocupadoContrato = aprovar ? "aprovar" : "pre"; uiC.msg = ""; uiC.faltas = null; uiC.campos = null; uiC.link = null; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: aprovar ? "aprovarPreContrato" : "gerarPreContrato", pageId: pageId }, 150000);
        if (seq !== seqC || !vivo()) return;
        return tratarGeracao(r, aprovar);
      }
      if (acao === "c-salvar-campos") {
        /* entrega 12: grava no cadastro o que foi digitado (e a conta digitada, se houver) e gera o pré-contrato */
        guardarRascunho();
        var pedido = pedidoCampos(entradasCampos(), contaDaTelaC());
        if (!pedido) { uiC.msg = "Preencha ao menos um campo."; pintar(); return; }
        if (etapaContrato(estadoC) === "FINAL" && !window.confirm(PERGUNTA_GERAR_DE_NOVO)) return;
        uiC.ocupadoContrato = "salvar"; uiC.msg = ""; uiC.link = null; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: "salvarCamposContrato", pageId: pageId, campos: pedido.campos, conta: pedido.conta }, 150000);
        if (seq !== seqC || !vivo()) return;
        if (r.conta && estadoC) { estadoC.conta = contaDoEstado(r.conta); uiC.contaDigitar = undefined; limparRascunhoConta(); }
        /* 27/11/2026 (Juliana): o bloco do corretor seguia "ainda não tem cadastro" depois de salvar — parecia que não salvou */
        if (r.comissaoCorretor && estadoC) { var ccN = comissaoDoEstado(r.comissaoCorretor); if (ccN) estadoC.comissaoCorretor = ccN; }
        /* 03/12: o que não passou (CPF, e-mail…) continua na caixa para corrigir */
        if (r.ok) { var volta = {}, rAnt = uiC.rascunho; if (r.naoSalvos) Object.keys(rAnt).forEach(function (k) { if (/^corretor(Pessoa)?\|/.test(k)) volta[k] = rAnt[k]; }); limparCaixasCampos(); uiC.rascunho = volta; }
        return tratarGeracao(r, false);
      }
      /* 08/12/2026: imobiliária da venda — Confirmar a sugerida / cadastrar a nova */
      if (acao === "c-imob-confirmar") { var elIm = raiz && raiz.querySelector("[data-imob]"); return aoEscolherImobiliaria(elIm ? elIm.value : ""); }
      if (acao === "c-imob-nova-salvar") {
        var nv = { NOME: "", "CPF/CNPJ": "", CRECI: "", "E-MAIL": "" };
        if (raiz) raiz.querySelectorAll('[data-campo^="imobNova|"]').forEach(function (x) { nv[x.getAttribute("data-campo").slice(9)] = String(x.value || "").trim(); });
        return aoEscolherImobiliaria("", nv);
      }
      if (acao === "c-corretor-salvar") {
        /* 08/12/2026 (Gustavo): grava no cadastro do corretor/imobiliária na hora, sem gerar — fica para os próximos contratos */
        guardarRascunho();
        var pedCor = pedidoCampos(entradasCampos().filter(function (x) { return /^corretor(Pessoa)?\|/.test(x.chave); }), null);
        if (!pedCor) { uiC.msgCorretor = "Nada mudou nos dados do corretor — já está salvo assim no cadastro."; pintar(); return; }
        uiC.ocupadoContrato = "corretorDados"; uiC.msgCorretor = ""; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: "salvarCamposContrato", pageId: pageId, campos: pedCor.campos, soCadastro: true }, 150000);
        if (seq !== seqC || !vivo()) return;
        uiC.ocupadoContrato = null;
        if (r.comissaoCorretor && estadoC) { var ccD = comissaoDoEstado(r.comissaoCorretor); if (ccD) estadoC.comissaoCorretor = ccD; }
        if (r.ok) {
          var voltaD = {};
          Object.keys(uiC.rascunho).forEach(function (k) { if (r.naoSalvos && /^corretor(Pessoa)?\|/.test(k)) voltaD[k] = uiC.rascunho[k]; else if (!/^corretor(Pessoa)?\|/.test(k)) voltaD[k] = uiC.rascunho[k]; });
          uiC.rascunho = voltaD;
          uiC.msgCorretor = r.naoSalvos && r.naoSalvos.length ? "Salvei o resto. Não salvei: " + r.naoSalvos.join("; ") + "." :
            "Dados salvos no cadastro — vêm preenchidos nos próximos contratos." + (estadoC && estadoC.pre ? " Gere o pré-contrato de novo para este contrato sair com eles." : "");
        } else uiC.msgCorretor = mensagemContrato(r);
        pintar();
        return;
      }
      if (acao === "c-creci-subir") {
        /* 27/11/2026: escolhe a foto/PDF do CRECI, a IA lê no servidor (lerCreciCorretor) e preenche só o vazio do cadastro */
        var alvoCr = String(b.getAttribute("data-creci-alvo") || "");   /* 08/12: PARTE | PESSOA */
        var fCr = await escolherArquivo(false, "image/*,application/pdf");
        if (!fCr || !vivo() || uiC.ocupadoContrato) return;
        var arqCr = await prepararArquivo(fCr, true);
        if (!vivo() || uiC.ocupadoContrato) return;
        if (arqCr.erro) { uiC.creci = [{ aviso: true, texto: mensagemDeErro(arqCr.erro) }]; pintar(); return; }
        guardarRascunho();
        uiC.ocupadoContrato = "creci"; uiC.msg = ""; uiC.creci = null; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: "lerCreciCorretor", pageId: pageId, arquivo: arqCr.base64, mime: arqCr.mime, nomeArquivo: arqCr.nome, alvo: alvoCr || undefined }, 120000);
        if (seq !== seqC || !vivo()) return;
        if (r.erro === "DOC_DE_OUTRO_NOME") {
          if (window.confirm("O documento é de " + r.lido + " e o corretor da venda é " + r.corretor + ". É a mesma pessoa ou empresa? OK = usar este documento.")) {
            r = await chamarVenda({ action: "lerCreciCorretor", pageId: pageId, arquivo: arqCr.base64, mime: arqCr.mime, nomeArquivo: arqCr.nome, confirmarNome: true, alvo: alvoCr || undefined }, 120000);
            if (seq !== seqC || !vivo()) return;
          } else { uiC.ocupadoContrato = null; uiC.creci = [{ aviso: true, texto: "Documento não usado: é de outro nome. Nada foi gravado." }]; pintar(); return; }
        }
        uiC.ocupadoContrato = null;
        if (r.ok) {
          var ccCr = comissaoDoEstado(r.comissaoCorretor); if (ccCr && estadoC) estadoC.comissaoCorretor = ccCr;
          var resumoCr = resumoCreci(r);
          await carregarContrato();   /* relê o bloco e o aviso de pré-contrato desatualizado (o CRECI vai no contrato) */
          if (!vivo()) return;
          uiC.creci = resumoCr;
          if (r.emailSugerido) {
            guardarRascunho();
            if (!String(uiC.rascunho["corretor|E-MAIL"] || "").trim()) uiC.rascunho["corretor|E-MAIL"] = r.emailSugerido;
            limparCaixasCampos();
          }
        } else uiC.creci = [{ aviso: true, texto: mensagemContrato(r) }];
        pintar();
        return;
      }
      if (acao === "c-com-salvar") {
        /* 05/11/2026: grava só os dados de pagamento no cadastro do corretor (não gera pré-contrato) */
        guardarRascunho();
        var caixasCom = [];
        raiz.querySelectorAll("[data-com-campo]").forEach(function (x) {
          if (!x.disabled) caixasCom.push({ coluna: x.getAttribute("data-com-campo"), orig: x.getAttribute("data-com-orig"), valor: x.value });
        });
        var pedCom = pedidoComissao(caixasCom);
        if (!pedCom) { uiC.msg = "Nada mudou — preencha ou corrija um campo antes de salvar."; pintar(); return; }
        uiC.ocupadoContrato = "comissao"; uiC.msg = ""; pintar();
        seq = ++seqC;
        r = await chamarVenda({ action: "salvarCamposContrato", pageId: pageId, soSalvar: true, campos: pedCom }, 60000);
        if (seq !== seqC || !vivo()) return;
        uiC.ocupadoContrato = null;
        if (r.ok) {
          Object.keys(uiC.rascunho).forEach(function (k) { if (/^com\|/.test(k)) delete uiC.rascunho[k]; });
          await carregarContrato();   /* relê o bloco e o aviso de pré-contrato desatualizado */
          uiC.msg = "Dados de pagamento salvos no cadastro do corretor.";
        } else uiC.msg = mensagemContrato(r);
        pintar();
        return;
      }
      if (acao === "c-com-rua-salvar") {
        /* 19/11/2026: Comissão paga por (Comprador/Vendedor) — grava direto na venda */
        guardarRascunho();
        var elPPc = raiz.querySelector("[data-com-pagapor]");
        var pedRua = pedidoComissaoRua(elPPc ? elPPc.value : "", estadoC && estadoC.comissaoCorretor);
        if (!pedRua) { uiC.msg = "Nada mudou — escolha Comprador ou Vendedor antes de salvar."; pintar(); return; }
        uiC.ocupadoContrato = "comissaoRua"; uiC.msg = ""; pintar();
        seq = ++seqC;
        r = await chamarVenda(Object.assign({ action: "salvarComissaoRua", pageId: pageId }, pedRua), 60000);
        if (seq !== seqC || !vivo()) return;
        uiC.ocupadoContrato = null;
        if (r.ok) {
          delete uiC.rascunho.pagaPor;
          await carregarContrato();
          uiC.msg = "Comissão paga por salva.";
        } else uiC.msg = mensagemContrato(r);
        pintar();
        return;
      }
      if (acao === "c-fia-salvar" || acao === "c-fia-conjuge") return aoClicarFia(acao);
      if (acao === "c-condesp-ia" || acao === "c-condesp-salvar") return aoClicarCondEsp(acao);
      if (/^c-fluxo-/.test(acao)) return aoClicarFluxo(acao, b);
      if (acao === "c-salvar-conta") {
        var conta = contaDigitadaNaTela();
        if (!conta) { uiC.msgConta = "Digite banco, agência e conta (ou só a chave Pix)."; pintar(); return; }
        return salvarConta(conta);
      }
    }
    /* 01/11/2026: bloco Fiadores — Salvar (só o que mudou) e "O cônjuge do Fiador 1 é o Fiador 2"; depois relê o
       contratoEstado (as faltas corrigidas somem e o bloco fecha quando não falta mais nada) */
    async function aoClicarFia(acao) {
      /* 18/11/2026: no modo Trocar fiadores o bloco é o da prévia e grava com modoTroca (envelope aberto) */
      var troca = !!(ctxA && ctxA.troca && ctxA.troca.previa && ctxA.troca.previa.fiadores);
      var b = troca ? fiadoresDoEstado(ctxA.troca.previa.fiadores) : (estadoC && estadoC.fiadores);
      if (!b) return;
      guardarRascunho();
      var pedido;
      if (acao === "c-fia-salvar") {
        var valores = valoresFiadores(caixasFia(), b);
        if (!valores) { uiC.msg = "Nada mudou — preencha ou corrija um campo antes de salvar."; pintar(); return; }
        pedido = { action: "salvarFiadores", pageId: pageId, valores: valores };
      } else {
        if (!window.confirm(perguntaConjugeFiador2(b))) return;
        pedido = { action: "conjugeEhFiador2", pageId: pageId };
      }
      if (troca) pedido.modoTroca = true;
      uiC.ocupadoContrato = "fia"; uiC.msg = ""; pintar();
      var r = await chamarVenda(pedido);
      if (!vivo()) return;
      uiC.ocupadoContrato = null;
      if (r.ok) {
        /* conserto 1: some com as caixas velhas ANTES de reler — o pintar() do carregarContrato não pode recapturá-las;
           a tela nova mostra o que o servidor gravou (CPF formatado, Fiador 2 copiado) */
        if (raiz && raiz.querySelectorAll) raiz.querySelectorAll("[data-fia-col]").forEach(function (x) { if (x.parentNode) x.parentNode.removeChild(x); });
        limparRascunhoFia();
        uiC.faltas = null; uiC.campos = null;
        if (troca) {   /* 18/11: na troca, a prévia é refeita (o que falta para gerar os termos novos) */
          var tv = await window.VendaAssinatura.executarAcaoAssinatura("a-troca-previa", ctxA, { pageId: pageId, chamar: function (p) { return chamarVenda(p, 90000); },
                                                                                               pintar: function (c) { ctxA = c; pintarA(); } });
          if (!vivo()) return;
          ctxA = tv; ctxA.msg = (r.gravou && r.gravou.length) ? "Fiador salvo na venda. Agora anexe o documento dele e rode a Conferência dos documentos." : "Nada mudou.";
          pintarA();
          return;
        }
        var feito = (r.gravou && r.gravou.length) ? "Salvo na venda. Gere o pré-contrato de novo." : "Nada mudou.";
        await carregarContrato();   /* relê as faltas: o que foi corrigido some do bloco */
        if (!vivo()) return;
        uiC.msg = feito;
        pintar();
        return;
      }
      uiC.msg = r.erro === "COLUNA_FALTANDO" && r.faltas ? "A base não tem a coluna " + r.faltas.join(", ") + " — avise o desenvolvedor." : mensagemContrato(r);
      pintar();
    }
    /* 29/10: condições especiais — Redigir com IA (só sugere) e Salvar (grava na venda) */
    async function aoClicarCondEsp(acao) {
      var caixa = dentro(".vb-condesp"), ped = dentro(".vb-condesp-pedido");
      if (caixa) uiC.condRasc = caixa.value;
      if (ped) uiC.condPedido = ped.value;
      var c = estadoC && estadoC.condicoes;
      if (!c) return;
      if (acao === "c-condesp-ia") {
        if (!String(uiC.condPedido || "").trim()) { uiC.condIA = "Escreva primeiro o que quer mudar."; pintar(); return; }
        uiC.ocupadoContrato = "condesp-ia"; uiC.condIA = ""; pintar();
        var r = await chamarVenda({ action: "redigirCondicoesEspeciais", pageId: pageId, pedido: uiC.condPedido, atual: uiC.condRasc || "" }, 120000);
        if (!vivo()) return;
        uiC.ocupadoContrato = null;
        if (r.ok) {
          if (r.redacao) uiC.condRasc = r.redacao;
          uiC.condIA = (r.redacao ? "Sugestão da IA colocada na caixa abaixo — leia, ajuste se precisar e clique em Salvar. " : "A IA não redigiu: ") +
            (r.observacao || "") + (r.inexistentes && r.inexistentes.length ? " Atenção: a IA citou cláusula que não está no modelo (" + r.inexistentes.join(", ") + ") — corrija antes de salvar." : "");
        } else uiC.condIA = mensagemContrato(r);
        pintar();
        return;
      }
      var texto = String(uiC.condRasc || "");
      if (texto.trim() === c.texto.trim()) { uiC.msg = "Nada mudou nas condições especiais."; pintar(); return; }
      if (!window.confirm(texto.trim() ? "Salvar estas condições especiais no contrato desta venda? O pré-contrato precisa ser gerado de novo." :
                                         "Apagar as condições especiais desta venda? O contrato volta a sair com \"Não há.\".")) return;
      uiC.ocupadoContrato = "condesp"; pintar();
      var rs = await chamarVenda({ action: "salvarCondicoesEspeciais", pageId: pageId, texto: texto });
      if (!vivo()) return;
      uiC.ocupadoContrato = null;
      if (rs.ok) {
        estadoC.condicoes = { coluna: true, texto: rs.condicoes.texto, por: rs.condicoes.por, em: rs.condicoes.em, max: rs.condicoes.max || c.max };
        uiC.condRasc = null; uiC.condIA = ""; uiC.condPedido = "";
        if (estadoC.pre) estadoC.pre.desatualizado = true;
        uiC.msg = "Condições especiais salvas — gere o pré-contrato de novo.";
      } else uiC.msg = mensagemContrato(rs);
      pintar();
    }
    /* 29/10: Alterar fluxo — abrir (lê do servidor), editar na tela, salvar ou voltar ao fluxo da proposta */
    function copiaLinhas(ls) {
      return (ls || []).map(function (l) {
        var x = { t: l.t, v: l.v, n: l.n, d: l.d, i: l.i || 1, x: l.x || "" };
        if (l.u) x.u = l.u;
        if (l.b) x.b = JSON.parse(JSON.stringify(l.b));   /* 03/11: o bem da permuta */
        return x;
      });
    }
    /* 03/11: leva a tela até o formulário do bem (no celular ele fica abaixo da tabela) */
    function rolarAteBem() {
      var el = dentro(".vb-fx-bem");
      if (!el) return;
      try { if (el.scrollIntoView) el.scrollIntoView({ block: "start", behavior: "smooth" }); } catch (e) { /* navegador antigo */ }
      var c = el.querySelector("input:not([type=date]), select");
      try { if (c && c.focus) c.focus({ preventScroll: true }); } catch (e) { /* idem */ }
    }
    /* 30/10: o desconto sai das linhas escolhidas e o valor da casa cai o mesmo tanto (a soma continua fechando) */
    function aplicarDescontoTela(ed) {
      var dsc = ed.dsc || {}, isentar = dsc.modo === "isentar";
      if (isentar && !(ed.desconto && ed.desconto.isencaoLiberada)) { uiC.msg = MSG_CONTRATO.FLUXO_ISENCAO_AGUARDANDO_MODELO; return; }
      if (isentar && ed.semComissao) { uiC.msg = "A comissão desta venda já foi isentada."; return; }
      var vd = descontoDaTela(ed);
      var ap = vd.erro ? vd : FL().aplicarDesconto({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, vd.valor, dsc.de || "entrada");
      if (ap.erro) { uiC.msg = ap.erro; return; }
      ed.linhas = ap.linhas; ed.valor = ap.valor;
      if (isentar) ed.semComissao = true;
      var de = { entrada: "proporcional na entrada", baloes: "dos balões", pre: "das pré-chaves" }[dsc.de || "entrada"];
      var resumo = (isentar ? "isenção da comissão, " : dsc.modo === "pct" ? String(lerNumBR(dsc.valor)).replace(".", ",") + "% = " : "") + FL().moeda(vd.valor) + " " + de;
      ed.descontos = (ed.descontos || []).concat([resumo]);
      if (!String(ed.motivoPreco || "").trim()) ed.motivoPreco = "Desconto: " + resumo;
      ed.dsc = { modo: "rs", valor: "", de: dsc.de || "entrada" };
      uiC.msg = "Desconto aplicado: " + resumo + ". Confira as linhas e salve.";
    }
    async function aoClicarFluxo(acao, b) {
      var ed = uiC.fluxoEd, k = Number(b.getAttribute("data-k"));
      /* 04/11: conta do simulador pendente (digitou e clicou logo): faz agora, antes do botão */
      if (esperaG) { clearTimeout(esperaG); esperaG = null; if (ed) guiarEditor(ed, null); }
      if (acao === "c-fluxo-abrir") {
        uiC.ocupadoContrato = "fluxo"; uiC.msg = ""; pintar();
        var r = await chamarVenda({ action: "fluxoEditar", pageId: pageId });
        if (!vivo()) return;
        uiC.ocupadoContrato = null;
        if (r.ok) uiC.fluxoEd = { valor: r.atual.valor, valorOriginal: r.padrao.valor, entrega: r.atual.entrega || r.padrao.entrega,
                                  linhas: copiaLinhas(r.atual.linhas), padrao: r.padrao, historico: r.historico || [], alterado: !!r.alterado,
                                  podePreco: !!r.podePreco, quemMudaPreco: Array.isArray(r.quemMudaPreco) ? r.quemMudaPreco.map(String) : [], desconto: r.desconto || null, semComissao: !!r.atual.semComissao,
                                  sinalExcecao: String(r.atual.sinalExcecao || ""), fgtsNoSinal: !!r.atual.fgtsNoSinal,
                                  dsc: { modo: "rs", valor: "", de: "entrada" }, descontos: [],
                                  motivo: "", motivoPreco: "",
                                  /* 03/11: o fluxo gravado (permuta antiga só com a descrição continua valendo, como no servidor) */
                                  anterior: r.alterado ? { valor: r.atual.valor, linhas: copiaLinhas(r.atual.linhas) } : null, bemK: null };
        else uiC.msg = mensagemContrato(r);
        pintar();
        return;
      }
      if (!ed) return;
      if (acao === "c-fluxo-fechar") { uiC.fluxoEd = null; pintar(); return; }
      if (acao === "c-fluxo-sim") {   /* 18/12/2026 (dono): os fluxos simulados da proposta desta venda */
        if (ed.simulados && !ed.simulados.carregando && !ed.simulados.erro) { ed.simulados = null; pintar(); return; }
        ed.simulados = { carregando: true, fluxos: [] }; pintar();
        var rs = null;
        try { rs = typeof chamar === "function" ? await chamar({ action: "vendaFluxosSimulados", pageId: pageId }, 45000, true) : null; } catch (e) { rs = null; }
        if (!vivo() || uiC.fluxoEd !== ed) return;
        ed.simulados = rs && rs.ok ? { proposta: rs.proposta || "", fluxos: Array.isArray(rs.fluxos) ? rs.fluxos : [] }
                                   : { erro: "Não consegui ler os fluxos simulados da proposta agora" + (rs && rs.erro ? " (" + rs.erro + ")" : "") + ".", fluxos: [] };
        pintar();
        return;
      }
      if (acao === "c-fluxo-sim-usar") {
        var fs = ed.simulados && ed.simulados.fluxos[k];
        if (!fs) return;
        var lidoS = FL().lerCodigoFluxo(fs.codigo);
        if (lidoS.erro) { uiC.msg = lidoS.erro; pintar(); return; }
        if (!confirm("Carregar o fluxo simulado" + (fs.escolhido ? " escolhido pelo cliente" : "") + " (" + FL().moeda(lidoS.valor) + ")?\nAs linhas de agora são trocadas (nada é gravado até salvar).")) return;
        var rS = fluxoDoPdf(ed, lidoS);
        if (!rS.erro) fixosDoSimulado(ed, fs, lidoS);
        if (!rS.erro && fs.resumo && fs.resumo.fgtsNoSinal && temFgts(ed)) ed.fgtsNoSinal = true;
        uiC.msg = rS.erro || rS.msg;
        if (!rS.erro && !String(ed.motivo || "").trim()) ed.motivo = "Fluxo simulado" + (fs.escolhido ? " escolhido pelo cliente" : "") + " na proposta";
        pintar();
        return;
      }
      if (acao === "c-fluxo-add") { ed.linhas.push({ t: "balao", v: 0, n: 1, d: "", i: 1, x: "" }); pintar(); return; }
      /* 26/11/2026 (financeiro): "gerei a reserva mas o cliente não pagou" — apaga a data do pagamento no servidor (o fluxo
         alterado perde a linha e o valor volta para o sinal) e reabre o editor com o fluxo da proposta sem a reserva */
      if (acao === "c-fluxo-reserva-nao") {
        var lr = ed.linhas.filter(function (x) { return x.t === "prereserva"; })[0];
        if (!lr) return;
        if (!window.confirm("A reserva de " + FL().moeda(FL().totalLinha(lr)) + " não foi paga?\n\nA data do pagamento sai da venda e o valor volta para o sinal. " +
                            "O que você mudou aqui e não salvou se perde.")) return;
        uiC.ocupadoContrato = "fluxo"; uiC.msg = ""; pintar();
        var rn = await chamarVenda({ action: "reservaNaoPaga", pageId: pageId });
        if (!vivo()) return;
        uiC.ocupadoContrato = null;
        if (!rn.ok) {
          uiC.msg = rn.erro === "RESERVA_TERMO_ASSINADO" ? "O termo de reserva está assinado: a reserva conta como paga e não sai daqui."
            : (rn.pagamentoApagado ? "A data do pagamento da reserva saiu, mas o fluxo não foi salvo: " : "") + mensagemContrato(rn);
          pintar();
          return;
        }
        if (estadoP) estadoP.dataPagamento = "";
        if (rn.fluxo) estadoC.fluxo = fluxoDoEstado(rn.fluxo);
        if (estadoC.pre) estadoC.pre.desatualizado = true;
        await aoClicarFluxo("c-fluxo-abrir", b);
        if (vivo()) { uiC.msg = "Reserva marcada como não paga: o valor voltou para o sinal. Confira o fluxo."; pintar(); }
        return;
      }
      if (acao === "c-fluxo-del") { if (!(FL().TIPOS[(ed.linhas[k] || {}).t] || {}).fixo) { ed.linhas.splice(k, 1); ed.bemK = null; ed.salvarDepois = false; travasAoApagar(ed, k); } pintar(); return; }
      /* 03/11 (dono): CRLV da permuta — escolhe a foto/PDF, a IA lê no servidor (lerCrlv) e a tela preenche só o vazio */
      if (acao === "c-fluxo-crlv") {
        var lv = ed.linhas[k];
        if (!lv || lv.t !== "permuta" || ed.crlvLendo) return;
        var fc = await escolherArquivo(false, "image/*,application/pdf");
        if (!fc || !vivo() || uiC.fluxoEd !== ed) return;
        var arqC = await prepararArquivo(fc, true);
        if (!vivo() || uiC.fluxoEd !== ed) return;
        if (arqC.erro) { ed.crlv = { k: k, campos: [], msg: mensagemDeErro(arqC.erro) }; pintar(); return; }
        ed.crlvLendo = true; ed.crlv = null; pintar();
        var rc = await chamarVenda({ action: "lerCrlv", pageId: pageId, linha: k, arquivo: arqC }, 120000);
        if (!vivo()) return;
        ed.crlvLendo = false;
        if (uiC.fluxoEd !== ed || ed.bemK !== k) { pintar(); return; }   /* formulário fechado ou outra linha enquanto lia: não mexe */
        if (rc.ok) aplicarCrlv(ed, k, rc);
        else ed.crlv = { k: k, campos: [], msg: "CRLV: " + mensagemContrato(rc) };
        pintar(); rolarAteBem();
        return;
      }
      /* 03/11: formulário do bem da permuta */
      if (acao === "c-fluxo-bem") {
        var lb = ed.linhas[k];
        if (!lb || lb.t !== "permuta") return;
        ed.bemK = k; ed.bemErros = null; ed.salvarDepois = false; ed.crlv = null;
        ed.bemAntes = { b: lb.b ? JSON.parse(JSON.stringify(lb.b)) : null, d: lb.d, x: lb.x };
        pintar(); rolarAteBem();
        return;
      }
      if (acao === "c-fluxo-bem-fechar") {
        var lc = ed.linhas[ed.bemK];
        if (lc && ed.bemAntes) { if (ed.bemAntes.b) lc.b = ed.bemAntes.b; else delete lc.b; lc.d = ed.bemAntes.d; lc.x = ed.bemAntes.x; }
        ed.bemK = null; ed.bemErros = null; ed.salvarDepois = false; ed.bemAntes = null; ed.crlv = null; uiC.msg = "";
        pintar();
        return;
      }
      if (acao === "c-fluxo-bem-ok") {
        var lo = ed.linhas[ed.bemK];
        if (!lo) { ed.bemK = null; pintar(); return; }
        if (!lo.b) lo.b = { tipo: "veiculo" };
        var fb = faltasDoBem(lo);
        if (fb.length) { ed.bemErros = fb; uiC.msg = ""; pintar(); rolarAteBem(); return; }
        var depois = ed.salvarDepois;
        ed.bemK = null; ed.bemErros = null; ed.salvarDepois = false; ed.bemAntes = null; ed.crlv = null;
        uiC.msg = "Dados do bem conferidos.";
        pintar();
        if (depois) return aoClicarFluxo("c-fluxo-salvar", b);
        return;
      }
      if (acao === "c-fluxo-padrao") { fixosDoSimulado(ed, null); ed.linhas = copiaLinhas(ed.padrao.linhas); ed.valor = ed.padrao.valor; ed.semComissao = false; ed.descontos = []; limparGuia(ed); pintar(); return; }
      if (acao === "c-fluxo-desconto") { aplicarDescontoTela(ed); ed.ajustadas = {}; ed.sugestao = null; ed.guiaErro = ""; pintar(); return; }
      /* 04/11: cadeado da linha e "Aplicar sugestão" (fluxo guiado pelo simulador) */
      if (acao === "c-fluxo-trava") { travarLinha(ed, k); pintar(); return; }
      if (acao === "c-fluxo-sug") {
        var ms = aplicarSugestao(ed);
        uiC.msg = ms.length ? "Sugestão aplicada: cadeados abertos — confira as linhas e salve." : (ed.guiaErro || "");
        pintar();
        return;
      }
      if (acao === "c-fluxo-prazo") {
        var pz = Number(b.getAttribute("data-p")), mp = FL().mudarPrazo({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, pz, ed.padrao);   /* a data dos pós-chaves vem da proposta */
        if (mp.erro) uiC.msg = mp.erro;
        else {
          ed.linhas = mp.linhas; limparGuia(ed);
          if (!String(ed.motivo || "").trim()) ed.motivo = "Cliente mudou o prazo da entrada para " + pz + "x";
          uiC.msg = "Fluxo refeito para " + pz + "x — confira as datas e salve.";
        }
        pintar();
        return;
      }
      if (acao === "c-fluxo-encaixar") {
        var en = FL().encaixarPre({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, null);
        ed.linhas = en.linhas;
        uiC.msg = en.mudou.length ? "Pré-chaves encaixadas em " + en.mudou.length + " linha(s) — confira e salve." : "As pré-chaves já estão mês a mês.";
        pintar();
        return;
      }
      if (acao === "c-fluxo-alinhar") {
        var al = FL().alinharComProposta({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas, fgtsNoSinal: !!ed.fgtsNoSinal }, ed.padrao);
        if (al.erro) uiC.msg = al.erro;
        else { ed.linhas = al.linhas; ed.ajustadas = {}; ed.sugestao = null; ed.guiaErro = "";
               uiC.msg = al.mudou.length ? "Trouxe da proposta: " + al.mudou.join(", ") + " (a diferença foi para as pré-chaves e os balões) — confira e salve." : "Já está igual à proposta."; }
        pintar();
        return;
      }
      if (acao === "c-fluxo-datas") {
        var cd = FL().corrigirDatas({ valor: ed.valor, entrega: ed.entrega, hoje: hojeFluxo(), linhas: ed.linhas }, ed.padrao);
        if (cd.erro) uiC.msg = cd.erro;
        else { ed.linhas = cd.linhas; uiC.msg = cd.mudou.length ? "Datas corrigidas em " + cd.mudou.length + " linha(s) — confira e salve." : "Nenhuma data para corrigir."; }
        pintar();
        return;
      }
      if (acao === "c-fluxo-dist") {
        var ds = FL().distribuir({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas });
        if (ds.erro) uiC.msg = ds.erro; else { ed.linhas = ds.linhas; ed.ajustadas = {}; ed.sugestao = null; ed.guiaErro = ""; uiC.msg = ""; }
        pintar();
        return;
      }
      if (acao === "c-fluxo-red") {
        if ((FL().TIPOS[(ed.linhas[k] || {}).t] || {}).fixo) return;
        var rd = FL().redistribuir({ valor: ed.valor, entrega: ed.entrega, linhas: ed.linhas }, k);
        if (rd.erro) uiC.msg = rd.erro; else { ed.linhas = rd.linhas; ed.ajustadas = {}; ed.sugestao = null; ed.guiaErro = ""; uiC.msg = ""; }
        pintar();
        return;
      }
      var voltar = acao === "c-fluxo-voltar";
      if (acao !== "c-fluxo-salvar" && !voltar) return;
      if (!String(ed.motivo || "").trim()) { uiC.msg = "Escreva o motivo da alteração."; pintar(); return; }
      /* 03/11 (dono): permuta sem os dados do bem — abre o formulário no cartão; salva depois de confirmado */
      var kb = voltar ? -1 : permutaSemBem(ed);
      if (kb >= 0) {
        var lk = ed.linhas[kb];
        ed.bemK = kb; ed.bemErros = null; ed.salvarDepois = true; ed.crlv = null;
        ed.bemAntes = { b: lk.b ? JSON.parse(JSON.stringify(lk.b)) : null, d: lk.d, x: lk.x };
        if (!lk.b) lk.b = { tipo: "veiculo" };
        uiC.msg = "Esta venda tem permuta: preencha os dados do bem para salvar.";
        pintar(); rolarAteBem();
        return;
      }
      if (!window.confirm(voltar ? "Voltar ao fluxo da proposta (simulador)? A alteração fica guardada no histórico."
                                 : "Salvar este fluxo? O pré-contrato precisa ser gerado de novo e fica registrado quem alterou e o motivo.")) return;
      ed.erroSalvar = "";
      uiC.ocupadoContrato = "fluxo-salvar"; pintar();
      var rs = await chamarVenda(voltar ? { action: "salvarFluxo", pageId: pageId, voltar: true, motivo: ed.motivo }
        : { action: "salvarFluxo", pageId: pageId, fluxo: (function () {
              var fx = { valor: ed.valor, linhas: ed.linhas };
              if (ed.semComissao) fx.semComissao = true;
              if (String(ed.sinalExcecao || "").trim()) fx.sinalExcecao = String(ed.sinalExcecao).trim();   /* 27/11 (dono) */
              if (ed.fgtsNoSinal && temFgts(ed)) fx.fgtsNoSinal = true;   /* 09/12/2026 (Gustavo) */
              return fx;
            })(),
            motivo: ed.motivo, motivoPreco: ed.motivoPreco || "", desconto: (ed.descontos || []).join("; "),
            simulado: ed.simulado ? { id: ed.simulado.id, proposta: ed.simulado.proposta } : undefined });
      if (!vivo()) return;
      uiC.ocupadoContrato = null;
      if (rs.ok) {
        estadoC.fluxo = fluxoDoEstado(rs.fluxo || {});
        uiC.fluxoEd = null;
        if (estadoC.pre) estadoC.pre.desatualizado = true;
        uiC.msg = voltar ? "Fluxo da proposta restaurado — gere o pré-contrato de novo." : "Fluxo salvo.";
        try { window.dispatchEvent(new CustomEvent(EVENTO_GRAVADO, { detail: detalheFluxoGravado(pageId, ed, voltar) })); }
        catch (e) { /* sem CustomEvent: o quadro do cartão só atualiza ao reabrir a unidade */ }
      } else uiC.msg = ed.erroSalvar = mensagemContrato(rs);
      pintar();
      /* 23/11/2026 (financeiro, unidade 30): o fluxo muda o que falta (de 36x/48x para 24x os fiadores e os termos saem;
         o contrário, entram) — relê o bloco do servidor na hora, sem precisar fechar e abrir a unidade */
      if (rs.ok) {
        var msgFluxo = uiC.msg;
        await carregarContrato();
        if (vivo() && !uiC.msg) { uiC.msg = msgFluxo; pintar(); }
      }
    }
    /* 03/11: digitando no formulário do bem: guarda na linha e redesenha só o placar */
    function aoDigitarBem(alvo) {
      var ed = uiC.fluxoEd, l = ed && ed.linhas[Number(alvo.getAttribute("data-k"))];
      if (!l) return;
      campoBem(l, alvo.getAttribute("data-fxb"), alvo.value);
      var viva = dentro(".vb-fx-viva");
      if (viva) viva.innerHTML = htmlFluxoVivo(ed, "");
    }
    /* 25/11 (financeiro): o PDF do Fluxo personalizado → texto (pdf.js da cdnjs, só na hora) → código do fluxo → editor */
    async function carregarFluxoPdf(alvo) {
      var ed = uiC.fluxoEd, arq = alvo.files && alvo.files[0];
      alvo.value = "";
      if (!ed || !arq) return;
      uiC.msg = "Lendo o PDF…"; pintar();
      var lido;
      try { lido = FL().lerCodigoFluxo(await textoDoPdf(arq)); }
      catch (e) { lido = { erro: "Não consegui abrir o PDF (" + (e && e.message || e) + ")." }; }
      if (!vivo() || uiC.fluxoEd !== ed) return;
      if (lido.erro) { uiC.msg = lido.erro; pintar(); return; }
      var F = FL();
      if (!confirm("Carregar o fluxo do PDF" + (lido.unidade ? " da unidade " + lido.unidade : "") + (lido.gerado ? ", gerado em " + F.dataBR(lido.gerado) : "") +
                   " (" + F.moeda(lido.valor) + ")?\nAs linhas de agora são trocadas (nada é gravado até salvar).")) { uiC.msg = ""; pintar(); return; }
      var r = fluxoDoPdf(ed, lido);
      if (!r.erro) fixosDoSimulado(ed, null);
      uiC.msg = r.erro || r.msg;
      pintar();
    }
    /* digitando no editor: guarda no estado e redesenha só o total da linha e o placar (não perde o foco) */
    function aoDigitarFluxo(alvo) {
      var ed = uiC.fluxoEd, campo = alvo.getAttribute("data-fx");
      if (!ed || !campo) return;
      if (campo === "valor") ed.valor = lerNumBR(alvo.value);
      else if (campo === "motivo" || campo === "motivoPreco" || campo === "sinalExcecao") ed[campo] = alvo.value;
      else if (campo === "fgtsNoSinal") ed.fgtsNoSinal = !!alvo.checked;
      else if (campo === "dmodo" || campo === "dvalor" || campo === "dde") { ed.dsc = ed.dsc || {}; ed.dsc[{ dmodo: "modo", dvalor: "valor", dde: "de" }[campo]] = alvo.value; return; }
      else {
        var l = ed.linhas[Number(alvo.getAttribute("data-k"))];
        if (!l) return;
        if (campo === "v") { l.v = lerNumBR(alvo.value); delete l.u; }
        else if (campo === "n") { l.n = parseInt(alvo.value, 10) || 0; delete l.u; }
        else if (campo === "i") l.i = parseInt(alvo.value, 10) || 1;
        else if (campo === "d") {
          /* 25/11: guarda a data de antes da pré-chaves até o "change" (novaDataPre mantém o último mês dela) */
          guardarDataAntes(ed, Number(alvo.getAttribute("data-k")));
          l.d = alvo.value;
        }
        else if (campo === "x") l.x = alvo.value;
        else if (campo === "t") l.t = alvo.value;
        var tot = raiz.querySelector('.vb-fx-tot[data-k="' + alvo.getAttribute("data-k") + '"]');
        if (tot) tot.textContent = FL().moeda(FL().totalLinha(l));
        var fim = raiz.querySelector('.vb-fx-fim[data-k="' + alvo.getAttribute("data-k") + '"]');
        if (fim) fim.textContent = ultimaDataFx(l);
        /* 04/11: valor ou quantidade de pré-chaves/balão/pós-chaves — a linha trava na hora; o simulador refaz as soltas
           depois de uma pausa na digitação */
        var kk = Number(alvo.getAttribute("data-k"));
        if (fxMexeu(ed, kk, campo)) {
          var bt = raiz.querySelector('button[data-acao="c-fluxo-trava"][data-k="' + kk + '"]');
          if (bt) bt.outerHTML = htmlTrava(kk, true, "");
          guiarDepois(ed);
        }
      }
      if (campo === "valor") guiarDepois(ed);
      var viva = dentro(".vb-fx-viva"), mp = dentro(".vb-fx-mp");
      if (viva) viva.innerHTML = htmlFluxoVivo(ed, "");
      if (mp) mp.style.display = Math.round(ed.valor * 100) === Math.round(ed.valorOriginal * 100) ? "none" : "block";
    }
    /* 04/11: o simulador refaz as linhas soltas ~400 ms depois da última tecla, sem redesenhar a tabela (o campo que a
       pessoa digita não é tocado): troca só os valores, totais, notas e cadeados das linhas de pré-chaves/balão/pós-chaves */
    var esperaG = null;
    function guiarDepois(ed) {
      if (esperaG) clearTimeout(esperaG);
      esperaG = setTimeout(function () {
        esperaG = null;
        if (!raiz || !vivo() || uiC.fluxoEd !== ed) return;
        guiarEditor(ed, null);
        pintarGuia(ed);
      }, 400);
    }
    function pintarGuia(ed) {
      var F = FL(), foco = typeof document !== "undefined" ? document.activeElement : null;
      ed.linhas.forEach(function (l, k) {
        if (!ajustavelFx(l)) return;
        var q = function (s) { return raiz.querySelector(s + '[data-k="' + k + '"]'); };
        var inp = q('input[data-fx="v"]');
        if (inp && inp !== foco) inp.value = numBR(l.v);
        var ult = q(".vb-fx-ult");
        if (ult) { ult.textContent = l.u && l.n > 1 ? "última: " + numBR(l.u) : ""; ult.style.display = l.u && l.n > 1 ? "" : "none"; }
        var tot = q(".vb-fx-tot");
        if (tot) tot.textContent = F.moeda(F.totalLinha(l));
        var g = q(".vb-fx-guia");
        if (g) g.innerHTML = htmlGuiaLinha(ed, k);
        var bt = q('button[data-acao="c-fluxo-trava"]');
        if (bt) bt.outerHTML = htmlTrava(k, !!(ed.travadas || {})[k], "");
        var tr = raiz.querySelector('tr[data-fx-linha="' + k + '"]');
        if (tr) {
          /* destaque breve nas linhas que o simulador mudou (cores no CSS, claro e escuro) */
          if ((ed.ajustadas || {})[k]) {
            tr.setAttribute("data-fx-ajustada", "1"); tr.classList.add("vb-fx-pisca");
            setTimeout(function () { tr.classList.remove("vb-fx-pisca"); }, 1200);
          } else tr.removeAttribute("data-fx-ajustada");
        }
      });
      var viva = dentro(".vb-fx-viva");
      if (viva) viva.innerHTML = htmlFluxoVivo(ed, "");
    }
    /* resposta de gerarPreContrato / aprovarPreContrato / salvarCamposContrato */
    function tratarGeracao(r, aprovar) {
      uiC.ocupadoContrato = null;
      if (r.ok) {
        var antes = estadoC || {};
        estadoC = aprovar
          ? { gerado: true, nome: r.nome || "", url: r.url || "", etapa: "FINAL", pre: antes.pre ? Object.assign({}, antes.pre, { conferido: true }) : null }
          : { gerado: !!antes.gerado, nome: antes.nome || "", url: antes.url || "", etapa: "PRE",
              pre: { nome: r.nome || "", url: r.url || "", em: "", conferido: false, desatualizado: false, pendentes: Array.isArray(r.pendentes) ? r.pendentes.map(String) : [] } };
        estadoC.testemunhas = antes.testemunhas || null;
        if (antes.conta) estadoC.conta = antes.conta;
        if (antes.fluxo) estadoC.fluxo = antes.fluxo;              /* 29/10: os blocos do fluxo e das condições */
        if (antes.condicoes) estadoC.condicoes = antes.condicoes;  /* especiais não somem depois de gerar */
        /* 03/12/2026 (Juliana): o cartão da comissão (corretor × imobiliária) e a pergunta pronta × em construção sumiam
           depois de gerar, até recarregar a página */
        ["comissaoCorretor", "intermediador", "casaDeRua", "tipoCasa", "historico"].forEach(function (k) { if (antes[k] !== undefined) estadoC[k] = antes[k]; });
        uiC.faltas = null; uiC.campos = null;
        var feito = aprovar ? "Contrato gerado." : "Pré-contrato gerado — abra, confira o que está grifado e clique em Conferi.";
        if (aprovar) avisarContratoGerado(pageId, estadoC);
        /* condomínio: campos que saíram em branco ("____") não travam, mas avisam */
        uiC.msg = r.avisos && r.avisos.length ? feito + " Atenção: " + r.avisos.join("; ") + "." : feito;
        if (r.pendentes && r.pendentes.length) uiC.msg = "Pré-contrato gerado — abra e confira. O que está em branco só é exigido no contrato final.";
        if (r.naoSalvos && r.naoSalvos.length) uiC.msg += " Não salvei: " + r.naoSalvos.join("; ") + ". Corrija na caixa e gere de novo.";
      } else if (r.erro === "PRECONTRATO_DESATUALIZADO" || r.erro === "PRECONTRATO_FALTANDO" || r.erro === "PRECONTRATO_REFAZER") {
        /* a etapa mudou no servidor: trava o "Conferi" (desatualizado) ou volta ao começo (faltando) */
        if (estadoC && (r.erro === "PRECONTRATO_DESATUALIZADO" || r.erro === "PRECONTRATO_REFAZER") && estadoC.pre) estadoC.pre.desatualizado = true;
        if (estadoC && r.erro === "PRECONTRATO_FALTANDO") { estadoC.pre = null; estadoC.etapa = estadoC.gerado ? "FINAL" : "NENHUM"; }
        uiC.msg = mensagemContrato(r);
      } else if (r.erro === "FALTAM_DADOS" && r.faltas && r.faltas.length) {
        var fr = faltasDaResposta(r);
        uiC.faltas = fr.faltas; uiC.campos = fr.campos;
        if (r.salvos && r.salvos.length) uiC.msg = "Dados salvos. Ainda falta o que está abaixo.";
        else if (aprovar) uiC.msg = "Para o contrato final, falta preencher os dados abaixo.";
      } else {
        if (r.erro === "MODELO_COM_MARCADOR_SOBRANDO" && typeof console !== "undefined") console.warn("contrato: marcadores sobrando", r.marcadores);
        uiC.msg = mensagemContrato(r);
      }
      pintar();
      /* sem resposta: o servidor pode ter gerado mesmo assim — olha de novo */
      if (!r.ok && r.erro === "SEM_RESPOSTA") carregarContrato();
    }

    /* entrega 12: "Conta de recebimento" — escolha da lista grava na hora; "Digitar outra conta" abre as caixas */
    /* 27/11/2026: corretor × imobiliária × os dois no contrato — grava na hora e relê o bloco da comissão */
    async function aoEscolherIntermediador(modo) {
      if (!raiz || uiC.ocupadoContrato || !vivo()) return;
      uiC.ocupadoContrato = "intermediador"; uiC.msg = ""; uiC.msgCorretor = ""; pintar();
      /* 08/12: as caixas eram de quem estava escolhido antes — o rascunho delas não pode ir para o cadastro do novo */
      Object.keys(uiC.rascunho).forEach(function (k) { if (/^corretor(Pessoa)?\|/.test(k)) delete uiC.rascunho[k]; });
      var seq = ++seqC;
      var r = await chamarVenda({ action: "escolherCorretorContrato", pageId: pageId, modo: modo });
      if (seq !== seqC || !vivo()) return;
      uiC.ocupadoContrato = null;
      if (r.ok) {
        if (estadoC) {
          var im = intermediadorDoEstado(r.intermediador); if (im) estadoC.intermediador = im;
          var cc = comissaoDoEstado(r.comissaoCorretor); if (cc) estadoC.comissaoCorretor = cc;
          if (r.desatualizado && estadoC.pre && etapaContrato(estadoC) === "PRE") estadoC.pre.desatualizado = true;
        }
        uiC.msg = "Corretor do contrato salvo. Gere a prévia do contrato de novo.";
      } else uiC.msg = mensagemContrato(r);
      pintar();
    }
    /* 08/12/2026: imobiliária da venda — grava na venda e no corretor (escolherImobiliariaVenda) */
    async function aoEscolherImobiliaria(valor, nova) {
      if (!raiz || uiC.ocupadoContrato || !vivo()) return;
      var dec = decisaoImobiliaria(valor, nova, uiC.imobNova);
      if (dec === "ABRIR_NOVA") { guardarRascunho(); uiC.imobNova = true; pintar(); return; }
      if (dec === "FECHAR_NOVA") { uiC.imobNova = false; pintar(); return; }
      if (dec === "NADA") return;
      guardarRascunho();   /* o que foi digitado nas caixas da imobiliária nova volta se der erro */
      uiC.ocupadoContrato = "imobiliaria"; uiC.msg = ""; uiC.msgCorretor = ""; pintar();
      Object.keys(uiC.rascunho).forEach(function (k) { if (/^corretor(Pessoa)?\|/.test(k)) delete uiC.rascunho[k]; });
      var seq = ++seqC;
      var r = await chamarVenda({ action: "escolherImobiliariaVenda", pageId: pageId, imobiliaria: nova ? { nova: nova } : (valor === "MERCADO" ? "MERCADO" : { id: valor }) });
      if (seq !== seqC || !vivo()) return;
      uiC.ocupadoContrato = null;
      if (r.ok) {
        uiC.imobNova = false;
        if (estadoC) {
          var im = intermediadorDoEstado(r.intermediador); if (im) estadoC.intermediador = im;
          var cc = comissaoDoEstado(r.comissaoCorretor); if (cc) estadoC.comissaoCorretor = cc;
          if (r.desatualizado && estadoC.pre && etapaContrato(estadoC) === "PRE") estadoC.pre.desatualizado = true;
        }
        uiC.msg = "Imobiliária salva na venda" + ((r.avisos || []).length ? ". " + r.avisos.join(" ") : " e no cadastro do corretor.") + " Gere a prévia do contrato de novo.";
      } else uiC.msg = mensagemContrato(r);
      pintar();
      /* o pintar() guarda as caixas que ainda estavam na tela: limpar DEPOIS dele, para "nova" reabrir vazia */
      if (r.ok) Object.keys(uiC.rascunho).forEach(function (k) { if (/^imobNova\|/.test(k)) delete uiC.rascunho[k]; });
    }
    async function aoEscolherConta(valor) {
      if (!raiz || uiC.ocupadoContrato || !vivo()) return;
      if (valor === CONTA_DIGITAR) { uiC.contaDigitar = true; pintar(); return; }
      return salvarConta(valor ? { id: valor } : {});
    }
    /* 27/11/2026 (Juliana): conta salva — o aviso "Banco, agência e conta: escolha ou digite…" e a falta "Conta de
       recebimento: …" saem na hora (antes ficavam até gerar de novo, e parecia que a conta não tinha salvo) */
    function contaResolvidaNaTela() {
      if (uiC.campos && uiC.campos.conta) {
        uiC.campos.conta = false;
        if (!(uiC.campos.grupos || []).length) uiC.campos = null;
      }
      if (Array.isArray(uiC.faltas)) uiC.faltas = uiC.faltas.filter(function (f) { return !/^Conta de recebimento:/.test(String(f)); });
    }
    async function salvarConta(conta) {
      uiC.ocupadoContrato = "conta"; uiC.msg = ""; uiC.msgConta = ""; pintar();
      var seq = ++seqC;
      var r = await chamarVenda({ action: "escolherContaRecebimento", pageId: pageId, conta: conta });
      if (seq !== seqC || !vivo()) return;
      uiC.ocupadoContrato = null;
      if (r.ok) {
        if (estadoC) {
          estadoC.conta = contaDoEstado(r.conta);
          if (r.desatualizado && estadoC.pre && etapaContrato(estadoC) === "PRE") estadoC.pre.desatualizado = true;
        }
        uiC.contaDigitar = undefined; limparRascunhoConta();
        contaResolvidaNaTela();
        uiC.msgConta = "Conta de recebimento salva." + (r.desatualizado ? " Gere o pré-contrato de novo (botão acima)." : "");
      } else {
        if (r.erro === "CONTA_SEM_DADOS") uiC.contaDigitar = true;   /* 03/12: abre as caixas para digitar */
        uiC.msgConta = mensagemContrato(r);
      }
      pintar();
    }

    /* entrega 10: grava quando as duas listas fecham (duas pessoas diferentes) ou as duas voltam ao padrão */
    async function aoEscolherTestemunha() {
      if (!raiz || uiC.ocupadoContrato || !vivo()) return;
      var s = raiz.querySelectorAll("select[data-testemunha]");
      if (s.length !== 2) return;
      var ids = [s[0].value, s[1].value];
      if (!!ids[0] !== !!ids[1]) { uiC.msg = "Escolha as duas testemunhas (ou deixe as duas no padrão)."; pintarMsgTestemunha(); return; }
      if (ids[0] && ids[0] === ids[1]) { uiC.msg = "Escolha duas pessoas diferentes."; pintarMsgTestemunha(); return; }
      uiC.ocupadoContrato = "testemunhas"; uiC.msg = ""; pintar();
      var seq = ++seqC;
      var r = await chamarVenda({ action: "escolherTestemunhas", pageId: pageId, ids: ids[0] ? ids : [] });
      if (seq !== seqC || !vivo()) return;
      uiC.ocupadoContrato = null;
      if (r.ok) {
        if (estadoC) {
          var padraoAntes = estadoC.testemunhas && estadoC.testemunhas.padrao;   /* a resposta do salvar não traz o tipo do vendedor: mantém o padrão de antes */
          estadoC.testemunhas = testemunhasDoEstado(r.testemunhas);
          if (estadoC.testemunhas && !estadoC.testemunhas.padrao.length && padraoAntes) estadoC.testemunhas.padrao = padraoAntes;
        }
        uiC.msg = "Testemunhas salvas.";
      }
      else uiC.msg = mensagemContrato(r);
      pintar();
    }
    /* mensagem sem repintar as listas (não desfaz a 1ª escolha enquanto falta a 2ª) */
    function pintarMsgTestemunha() {
      var m = raiz && raiz.querySelector(".dz-msg-test");
      if (!m) {
        var s = raiz && raiz.querySelector("select[data-testemunha]");
        if (!s) return;
        m = document.createElement("div"); m.className = "dz-msg dz-msg-test";
        s.parentNode.parentNode.insertBefore(m, s.parentNode.nextSibling);
      }
      m.textContent = uiC.msg; uiC.msg = "";
    }

    /* Põe os blocos em `el` (o conteúdo dele é trocado). Só pede ao servidor o que ainda não tem. */
    eu.anexar = function (el) {
      /* o painel foi redesenhado (ex.: recarregou os campos da casa): guarda o que estava digitado no bloco antigo */
      if (raiz && raiz !== el) { guardarRascunho(); guardarRascunhoR(); if (comPR) guardarContaPR(); }
      raiz = el;
      if (el.classList) el.classList.add("vb-blocos");
      /* 06/11/2026: o mesmo elemento pode receber outro conjunto de blocos (a janela do termo nas Propostas, reaberta
         para outra venda ou pela pergunta do Reservar). Os ouvintes são de cada conjunto: o novo liga os seus e os do antigo
         ficam mudos (el.__vbLigado aponta o dono). Antes o antigo continuava ligado, o novo não, e o clique não fazia nada. */
      if (el.__vbLigado !== eu) {
        el.__vbLigado = eu;
        el.addEventListener("click", function (ev) { if (raiz === el && el.__vbLigado === eu) aoClicar(ev); });
        /* 29/10: o que se digita nas condições especiais sobrevive a um redesenho do bloco */
        el.addEventListener("input", function (ev) {
          if (raiz !== el || el.__vbLigado !== eu || !ev.target.classList) return;
          if (ev.target.hasAttribute("data-com")) { aoMudarCom(ev.target); return; }   /* 24/11: só valores/datas chegam aqui como input */
          if (ev.target.hasAttribute("data-an")) { aoDigitarAnt(ev.target); return; }
          if (ev.target.hasAttribute("data-fxb")) { aoDigitarBem(ev.target); return; }   /* 03/11: formulário do bem */
          if (ev.target.hasAttribute("data-fx")) { aoDigitarFluxo(ev.target); return; }
          if (ev.target.classList.contains("vb-condesp")) uiC.condRasc = ev.target.value;
          else if (ev.target.classList.contains("vb-condesp-pedido")) uiC.condPedido = ev.target.value;
        });
        /* revisão 04/11: o simulador não mexe no campo com foco (o cursor); ao sair dele, mostra o valor da conta */
        el.addEventListener("focusout", function (ev) {
          if (raiz !== el || el.__vbLigado !== eu || !uiC.fluxoEd || !ev.target.getAttribute || ev.target.getAttribute("data-fx") !== "v") return;
          var lf = uiC.fluxoEd.linhas[Number(ev.target.getAttribute("data-k"))];
          if (lf && ajustavelFx(lf)) ev.target.value = numBR(lf.v);
        });
        /* 16/12: abrir/fechar "Cadastrar chave Pix" fica guardado — a releitura de 10 em 10 s fechava o bloco */
        el.addEventListener("toggle", function (ev) {
          if (raiz !== el || el.__vbLigado !== eu || !ev.target.classList || !ev.target.classList.contains("com-pix")) return;
          var cmT = uiM.comissao; if (!cmT || !cmT.ui) return;
          (cmT.ui.pix = cmT.ui.pix || {}).aberto = !!ev.target.open;
        }, true);
        el.addEventListener("change", function (ev) {
          if (raiz !== el || el.__vbLigado !== eu) return;
          if (ev.target.hasAttribute("data-com")) { aoMudarCom(ev.target); return; }
          if (ev.target.getAttribute("data-pr-c") === "forma") { guardarContaPR(); pintarP(); return; }
          if (ev.target.hasAttribute("data-pr-conj")) { aoMarcarConjugePR(ev.target.checked); return; }
          /* 03/11 (dono): data limite para assinar sobrevive a um redesenho do bloco */
          var dp = ev.target.getAttribute("data-prazo");
          if (dp === "p-") { ctxP.prazo = ev.target.value; return; }
          if (dp === "a-") { ctxA.prazo = ev.target.value; return; }
          var fxb = ev.target.getAttribute("data-fxb");
          if (fxb === "tipo" || fxb === "situacao") { aoDigitarBem(ev.target); if (uiC.fluxoEd) pintar(); return; }   /* 03/11: muda os campos do formulário */
          var fx = ev.target.getAttribute("data-fx");
          if (fx === "t" || fx === "dmodo" || fx === "fgtsNoSinal") { aoDigitarFluxo(ev.target); if (uiC.fluxoEd) pintar(); return; }
          if (fx === "n" || fx === "d") {
            aoDigitarFluxo(ev.target);
            /* 07/11 (dono): "se eu tenho 2 pré-chaves de 12, não pode deixar eu aumentar uma para 13" — a parte mexida fica,
               as outras andam/encurtam mês a mês (o total de cada uma não muda) e o simulador refaz as soltas */
            var edx = uiC.fluxoEd, kx = Number(ev.target.getAttribute("data-k"));
            var mx = preMexida(edx, kx, fx, ev.target.value);
            if (mx) { uiC.msg = mx; pintar(); }
            return;
          }   /* revisão 04/11: setas do número também travam e pedem a conta */   /* o tipo muda o reajuste mostrado; o modo do desconto, os campos */
          if (fx === "dde") { aoDigitarFluxo(ev.target); return; }
          if (fx === "v" || fx === "valor") {
            /* sai formatado ao sair do campo — sem repintar: repintar no blur engoliria o clique num botão */
            aoDigitarFluxo(ev.target);
            ev.target.value = numBR(lerNumBR(ev.target.value));
            return;
          }
          if (ev.target.hasAttribute("data-fx-pdf")) { carregarFluxoPdf(ev.target); return; }
          if (ev.target.hasAttribute("data-testemunha")) aoEscolherTestemunha();
          else if (ev.target.hasAttribute("data-conta")) aoEscolherConta(ev.target.value);
          else if (ev.target.hasAttribute("data-interm")) aoEscolherIntermediador(ev.target.value);
          else if (ev.target.hasAttribute("data-imob")) aoEscolherImobiliaria(ev.target.value);
          else if (ev.target.hasAttribute("data-rec-arq")) {
            var fl = ev.target.files && ev.target.files[0], k = ev.target.getAttribute("data-rec-arq");
            if (fl) uiR.arquivos[k] = fl; else delete uiR.arquivos[k];
            if (k === "FIN") pintarR();   /* o botão passa a "Ler e atualizar" */
          }
        });
      }
      pintar();
      if (soPR) {
        if (!estadoP) carregarPR();
        if (!ctxP.estado) carregarAssPR();
        return;
      }
      if (!estadoC) carregarContrato();
      if (comPR && !estadoD) carregarConf();
      if (!estadoM) carregarMC();
      if (!ctxA.estado) carregarAss();
      if (comRec && !estadoR) carregarRec();
      if (comPR && !estadoP) carregarPR();
      if (comPR && !ctxP.estado) carregarAssPR();
    };
    eu.raiz = function () { return raiz; };
    eu.pintarAssinatura = function () { pintarA(); if (comPR) { var a = dentro(".vb-pr-ass"); if (a) a.innerHTML = htmlAssPRVisivel(); } };
    eu.parar = function () { if (esperaG) clearTimeout(esperaG); esperaG = null; if (esperaM) clearTimeout(esperaM); esperaM = null; if (esperaCom) clearTimeout(esperaCom); esperaCom = null; if (esperaA) clearTimeout(esperaA); esperaA = null; uiA.acompanhando = false; if (esperaR) clearTimeout(esperaR); esperaR = null; };
    /* 31/10: o Financeiro lê as parcelas só ao abrir; o Antecipar confere a data e, se a simulação já estava aberta, o estado */
    eu.abrirAba = function (aba) {
      if (aba !== "financeiro" || !comPR || soPR) return;
      if (!estadoF) carregarF();
      uiA.hoje = antHojeSP(); if (!uiA.dataPg || uiA.dataPg < uiA.hoje) uiA.dataPg = uiA.hoje;
      if (uiA.aberto && !uiA.acompanhando && uiA.ocupado !== "estado" && (!estadoA || estadoA.processando)) { uiA.ocupado = "estado"; conferirAnt(); }
      pintarAnt();
    };
    return eu;
  }

  /* casa da VENDAS: o bloco é sempre o ÚLTIMO filho de #pn-body. Sem laço de observer: o
   * MutationObserver só reage a childList de #pn-body, e aqui só mexemos quando o bloco
   * falta ou não está por último; depois de anexar/mover ele está por último, então a
   * chamada disparada pela própria mutação não faz nada. */
  var blocosCasa = null;
  function garantirContrato(body, id) {
    if (!blocosCasa || blocosCasa.pageId !== id) {
      if (blocosCasa) blocosCasa.parar();
      blocosCasa = criarBlocosVenda(id, function (b) { return blocosCasa === b && obraAberta() === id; }, { recebimentos: true });
    }
    var w = blocosCasa.raiz();
    if (w && w.parentNode === body) { if (body.lastElementChild !== w) body.appendChild(w); return; }
    var velho = document.getElementById("contrato-wrap");   // de outra casa que ficou no painel
    if (velho && velho.parentNode) velho.parentNode.removeChild(velho);
    w = document.createElement("div"); w.id = "contrato-wrap";
    body.appendChild(w);
    blocosCasa.anexar(w);
  }

  /* linha do condomínio (entrega 7): o cartão da unidade em vendas.html chama
   *   VendaBlocos.montar(elemento, pageIdDaLinha)   depois de desenhar o cartão (e a cada redesenho)
   *   VendaBlocos.soltar()                          ao fechar o cartão                              */
  var blocosCond = null;
  var REGEX_ID = /^[0-9a-f]{32}$|^[0-9a-f-]{36}$/i;
  function montarCondominio(el, pageId) {
    if (!el || !REGEX_ID.test(String(pageId || ""))) return;
    if (!blocosCond || blocosCond.pageId !== pageId) {
      if (blocosCond) blocosCond.parar();
      blocosCond = criarBlocosVenda(pageId, function (b) {
        var r = b.raiz();
        return blocosCond === b && !!r && r.isConnected !== false;
      }, { preReserva: true });   /* 27/10/2026: o termo de reserva vem antes do contrato */
    }
    blocosCond.anexar(el);
  }
  function soltarCondominio() { if (blocosCond) blocosCond.parar(); blocosCond = null; }
  /* 28/10/2026: só o termo de pré-reserva (conta de devolução, gerar, ver, Clicksign) — a tela de propostas
   *   VendaBlocos.montarPreReserva(elemento, pageIdDaLinhaDaVenda)  depois do "Pagou preferência"           */
  var blocosPR = null;
  /* 06/11/2026: o = { rapido: true } abre a pergunta do Reservar (valor, pagamento, data limite e Gerar termo) */
  function montarPreReserva(el, pageId, o) {
    if (!el || !REGEX_ID.test(String(pageId || ""))) return;
    var rapido = !!(o && o.rapido);
    if (!blocosPR || blocosPR.pageId !== pageId || rapido) {
      if (blocosPR) blocosPR.parar();
      blocosPR = criarBlocosVenda(pageId, function (b) {
        var r = b.raiz();
        return blocosPR === b && !!r && r.isConnected !== false;
      }, { soPreReserva: true, rapido: rapido });
    }
    blocosPR.anexar(el);
  }
  function soltarPreReserva() { if (blocosPR) blocosPR.parar(); blocosPR = null; }
  /* 31/10/2026: o cartão avisa a aba aberta — o Financeiro só lê quando abre */
  function abaCondominio(aba) { if (blocosCond) blocosCond.abrirAba(aba); }
  window.VendaBlocos = { montar: montarCondominio, soltar: soltarCondominio, montarPreReserva: montarPreReserva, soltarPreReserva: soltarPreReserva, aba: abaCondominio };
  /* 13/11/2026: cartão Sinal pago do Resumo (vendas.html) — o mesmo retrato da aba Financeiro, sem abrir o ERP */
  window.VendaBlocos.financeiro = function (id) { return chamarVenda({ action: "financeiroEstado", pageId: id }, 60000); };

  function garantirBloco(body) {
    var id = obraAberta();
    if (!id) {
      /* painel fechado: zera para a mesma casa recarregar o estado ao reabrir */
      if (paginaDoBloco !== null) { avisarCompradores(paginaDoBloco, true); paginaDoBloco = null; estado = null; ui = { dois: false, ocupado: null, msg: "", testes: false }; }
      if (blocosCasa) { blocosCasa.parar(); blocosCasa = null; }
      return;
    }
    if (painelCarregando(body.children.length, body.firstElementChild ? body.firstElementChild.className : "",
        !!(body.firstElementChild && body.firstElementChild.querySelector(".load")))) return;
    if (!wrap()) {
      if (paginaDoBloco !== id) { paginaDoBloco = id; estado = null; ui = { dois: false, ocupado: null, msg: "", testes: perfilTestes() }; avisarCompradores(id, true); }
      var w = document.createElement("div"); w.id = "dossie-wrap";
      w.addEventListener("click", aoClicar);
      /* entrega 13: soltar vários arquivos na área "Soltar todos os documentos aqui" */
      w.addEventListener("change", aoEscolherSolto);
      w.addEventListener("dragover", function (ev) {
        if (ev.target.closest && ev.target.closest("[data-soltar]")) { ev.preventDefault(); ev.dataTransfer.dropEffect = "copy"; }
      });
      w.addEventListener("drop", function (ev) {
        var zona = ev.target.closest && ev.target.closest("[data-soltar]");
        if (!zona) return;
        ev.preventDefault();
        var id = obraAberta();
        if (id && ev.dataTransfer && ev.dataTransfer.files && ev.dataTransfer.files.length) soltarArquivos(id, ev.dataTransfer.files);
      });
      body.insertBefore(w, body.firstChild);
      pintar();
      if (!estado) carregarEstado(id);
    }
    garantirContrato(body, id);
  }
  function iniciar() {
    var st = document.createElement("style"); st.textContent = CSS; document.head.appendChild(st);
    /* o bloco de assinatura mora em arquivo próprio; vendas.html continua com uma linha só.
       Carrega mesmo sem o painel da casa: o cartão do condomínio também usa. */
    /* 30/10: leitor das rubricas do comprador (pdf.js só carrega na hora de enviar) */
    var sr = document.createElement("script"); sr.src = "venda/RubricasVenda.js?v=9"; document.head.appendChild(sr);
    var sa = document.createElement("script"); sa.src = "venda/assinatura-ui.js?v=34";
    sa.onload = function () { [blocosCasa, blocosCond, blocosPR].forEach(function (b) { if (b) b.pintarAssinatura(); }); };
    document.head.appendChild(sa);
    var body = document.getElementById("pn-body"); if (!body) return;
    new MutationObserver(function () { garantirBloco(body); }).observe(body, { childList: true });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
