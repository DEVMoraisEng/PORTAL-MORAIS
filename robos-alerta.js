/* ===== ALERTA DE ROBÔ COM FALHA (24/12/26, pedido do Felipe) =================================
 * "O Mais Controle pode mudar a lógica dele e quebrar um robô. Já aconteceu e não aparecia alerta."
 * Ao abrir o portal, quem tem a liberação TI (Logins e Acessos) vê uma janela dizendo QUAL robô falhou, O QUE aconteceu, o
 * PROVÁVEL MOTIVO e O QUE FAZER, com um botão que copia o relatório pronto para mandar ao Claude.
 * Fonte: o mesmo arquivo do Escritório de Robôs (escritorioBoot -> robos/escritorio.json, que o
 * servidor do escritório publica a cada rodada e a cada 5 min) e o sinal dos PCs do simulador
 * (simsServidores). Só leitura. Não mostra dado de cliente: só nome do robô, hora e linha do erro.
 * A conta (robosProblemas) é pura, para poder ser conferida com um arquivo de exemplo.
 * ============================================================================================ */
(function () {
  "use strict";
  if (window.__robosAlerta) return; window.__robosAlerta = true;

  var NOMES = {
    porteiro: ["Porteiro do ERP", "mantém o Chrome central logado no Mais Controle; os outros robôs entram por ele"],
    fila: ["Atendente da fila", "atende os pedidos feitos no portal (lançar venda, distrato, anexar contrato)"],
    coordenador: ["Coordenador da fila", "roda de novo, um por vez, os robôs que falharam"],
    contas: ["Contas, clientes e obras", "espelha contas e proprietários do Mais Controle e cria as obras marcadas"],
    obras: ["Conferência das obras (noite)", "confere no Mais Controle todas as obras ativas"],
    bases: ["Bases do Mais Controle", "copia obras ativas e fornecedores do Mais Controle"],
    medicoes: ["Medições de contratos", "lê contratos e medições no Mais Controle para o Mapa de Obras"],
    indices: ["Índices de reajuste", "busca INCC-M e IPCA no Banco Central e lança no Mais Controle"],
    retratos: ["Retrato das vendas", "guarda o financeiro de cada venda do condomínio"],
    anexos: ["Anexos da auditoria", "traz boleto, NF e comprovante para a Auditoria Financeira"],
    medidores: ["Medidores", "conta os medidores comprados no Mais Controle"],
    documentos: ["Documentos do Orçamento", "procura matrícula, alvará e habite-se no Mais Controle"],
    ocs: ["Conferência de compras (OC)", "põe as OCs novas no Mapa de Obras e aplica o SIM do engenheiro"],
    boletos: ["Boletos do mês", "emite os boletos do Reserva dos Ipês"]
  };
  var AGUA = {
    notion: "Água e energia · leitura da base", filas: "Água e energia · filas do mês", equatorial: "Água e energia · Equatorial",
    sanesc: "Água e energia · Sanesc", saneago: "Água e energia · Saneago", lancar: "Água e energia · lançar no Mais Controle",
    contas: "Água e energia · ligações novas", recorrencias: "Água e energia · recorrências", email: "Água e energia · e-mail do relatório"
  };
  var RESULTADO_BOM = [0, 267009, 267011, 267014];
  var VELHO_MIN = 30, FILA_MIN = 10;
  var RE_ERRO = /código [1-9]|FALHOU|não está logado|não responde|PROBLEMA|ERRO|erro\b|Timeout|Traceback|Exception/;

  function dt(iso) { if (!iso) return null; var d = new Date(iso); return isNaN(d) ? null : d; }
  function p2(n) { return (n < 10 ? "0" : "") + n; }
  function quando(iso) {
    var d = dt(iso); if (!d) return "sem data";
    var h = new Date(), mesmo = d.toDateString() === h.toDateString();
    var o = new Date(h); o.setDate(h.getDate() - 1);
    var hora = p2(d.getHours()) + ":" + p2(d.getMinutes());
    if (mesmo) return "hoje " + hora;
    if (d.toDateString() === o.toDateString()) return "ontem " + hora;
    return p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + " " + hora;
  }
  function ha(d, agora) {
    var m = Math.round((agora - d.getTime()) / 60000);
    if (m < 60) return "há " + m + " min";
    var h = Math.floor(m / 60); return h < 48 ? "há " + h + " h" : "há " + Math.floor(h / 24) + " dias";
  }
  function linhaErro(linhas) {
    linhas = linhas || [];
    for (var i = 0; i < linhas.length; i++) {
      var t = String((linhas[i] || {}).texto || "");
      if (RE_ERRO.test(t) && !/^e-mail enviado|^relatório /.test(t)) return t;
    }
    return "";
  }

  /* 25/12/2026: a tarefa dos boletos não manda relatório, só o código de saída. Os códigos são os do robo_mc_boletos.py. */
  function explicarBoletos(cod, t, D) {
    var prox = dt(t.proxima), vem = prox ? "A próxima rodada é " + p2(prox.getDate()) + "/" + p2(prox.getMonth() + 1) + " às " + p2(prox.getHours()) + ":" + p2(prox.getMinutes()) + "." : "Ele tenta de novo no próximo dia útil.";
    var ok = D.porteiro && D.porteiro.estado === "ok";
    if (cod === 3) return { oque: "O robô parou porque o Mais Controle não respondeu. O que faltar emitir fica para a próxima rodada.",
      motivo: "O Mais Controle estava fora do ar ou deslogado na hora da rodada." + (ok ? " Agora o servidor já está logado de novo." : " O servidor ainda não aparece logado."),
      fazer: (ok ? "Nada agora. " : "No servidor, entrar no Mais Controle pela janela do Chrome central. ") + vem + " Se houver boleto vencendo antes disso, emitir pelo Mais Controle." };
    if (cod === 2) return { oque: "O robô não emitiu porque uma trava de segurança segurou a rodada.",
      motivo: "Falta crédito de boleto, passou do limite por rodada, a emissão está desligada ou os índices do mês não foram lançados.",
      fazer: "Conferir no Mais Controle o saldo de créditos e os índices do mês (INCC-M e IPCA). " + vem };
    if (cod === 1) return { oque: "Um ou mais boletos foram recusados ou ficaram sem confirmação.",
      motivo: "O Mais Controle recusou a emissão ou não confirmou que ela aconteceu.",
      fazer: "Conferir na Cobrança Fácil antes de emitir de novo, para não sair boleto em dobro." };
    return null;
  }

  /* motivo provável + o que fazer, pela linha do erro */
  function explicar(texto, chave) {
    var t = String(texto || "");
    if (/não está logado|autentica|\b401\b|login|sess[aã]o (caiu|expir|venc)|PROBLEMA/i.test(t))
      return { motivo: "O robô não conseguiu entrar no Mais Controle: a sessão do Chrome central (o porteiro) caiu ou venceu.",
        fazer: "No servidor do escritório, entrar no Mais Controle pela janela do Chrome central e deixar aberta. Depois, no Escritório de Robôs, usar Rodar de novo." };
    if (/não responde na porta|ECONNREFUSED|connect/i.test(t))
      return { motivo: "O Chrome central do servidor estava fechado ou o servidor ficou sem rede.",
        fazer: "No servidor, conferir a tarefa “MoraisEng - Porteiro do ERP” e abrir o Chrome central. Depois, Rodar de novo." };
    if (/tempo m[áa]ximo|c[óo]digo 124|foi interrompido|tempo esgotado/i.test(t))
      return { motivo: "A rodada passou do tempo máximo e foi cortada. Costuma ser o site de fora lento, ou uma tela que não carregou como o robô esperava.",
        fazer: "No Escritório de Robôs, usar Rodar de novo. Se cortar de novo na mesma parte, copie o relatório abaixo e mande ao Claude." };
    if (/NÃO COMEÇOU|0x8007|agendador/i.test(t))
      return { motivo: "O Agendador de Tarefas do Windows não conseguiu começar a tarefa (pasta, usuário ou senha da tarefa).",
        fazer: "No servidor, abrir o Agendador de Tarefas, achar a tarefa pelo nome e conferir a aba Ações e o usuário. Se não resolver, mandar o relatório ao Claude." };
    if (/CAPTCHA|BOTAO_NAO_LIBERADO|bloquead|não liberou/i.test(t))
      return { motivo: "O site pediu uma conferência humana (CAPTCHA) ou bloqueou o acesso. O robô não resolve isso.",
        fazer: "Ele tenta sozinho na próxima rodada. Se passar de alguns dias, fazer à mão no site e avisar o Claude." };
    if (/Timeout|waiting for|locator|selector|seletor|não achei|não encontr|element|strict mode|NoneType|KeyError|IndexError|AttributeError|\b404\b|\b422\b|\b400\b|JSONDecode|Traceback|Exception/i.test(t))
      return { motivo: "O site demorou ou mudou a tela, o botão ou o formato da resposta que o robô esperava. É o sinal típico de quando o Mais Controle (ou outro site) muda alguma coisa.",
        fazer: "Use Rodar de novo uma vez (pode ter sido lentidão). Se falhar igual, copie o relatório abaixo e mande ao Claude: o robô precisa ser ajustado para a tela nova." };
    if (/\b50\d\b|fora do ar|indispon|Bad Gateway|Service Unavailable/i.test(t))
      return { motivo: "O site de fora estava fora do ar ou instável na hora da rodada.",
        fazer: "Esperar a próxima rodada ou usar Rodar de novo mais tarde. Se repetir por mais de um dia, mandar o relatório ao Claude." };
    if (chave === "email" || /GoDaddy|SMTP|e-mail/i.test(t))
      return { motivo: "O servidor de e-mail recusou a conexão.", fazer: "As tarefas de reenvio (10:00 e 14:00) mandam o que faltou. Se não chegar, mandar o relatório ao Claude." };
    return { motivo: "O robô parou com um erro que não reconheço pela mensagem.",
      fazer: "Abra o Escritório de Robôs para ver o relatório completo. Copie o relatório abaixo e mande ao Claude." };
  }

  /* Devolve a lista de problemas: [{id, robo, faz, quando, oque, motivo, fazer, registro[]}] */
  function robosProblemas(D, servidores, agoraMs) {
    var out = [], agora = agoraMs || Date.now();
    D = D || {};
    function por(id, robo, faz, qd, oque, exp, registro) {
      out.push({ id: id, robo: robo, faz: faz || "", quando: qd || "", oque: String(oque || "").slice(0, 400),
        motivo: exp.motivo, fazer: exp.fazer, registro: (registro || []).slice(0, 12) });
    }
    var g = dt(D.gerado);
    if (g && (agora - g.getTime()) / 60000 > VELHO_MIN)
      por("servidor|" + String(D.gerado).slice(0, 13), "Servidor do escritório", "roda todos os robôs do Mais Controle", quando(D.gerado),
        "O servidor não manda notícias " + ha(g, agora) + ". Ele publica depois de cada rodada e a cada 5 minutos.",
        { motivo: "O servidor pode estar desligado, sem internet, ou a tarefa “MoraisEng - Robo do portal (fila)” parou.",
          fazer: "Conferir se o servidor está ligado e com internet. No Agendador de Tarefas, ver se a tarefa da fila está rodando." });

    var P = D.porteiro;
    if (P && P.estado === "fora")
      por("porteiro|" + String(P.em || "").slice(0, 13), NOMES.porteiro[0], NOMES.porteiro[1], quando(P.em),
        "O porteiro está fora do Mais Controle. Enquanto isso nenhum robô entra no ERP." + (P.texto ? " Último aviso: " + P.texto : ""),
        explicar("não está logado"), []);

    var tarefas = D.tarefas || [], rodadas = D.rodadas || {}, rodando = D.rodando || {}, logs = D.log || {};
    var chaves = {};
    Object.keys(rodadas).forEach(function (k) { chaves[k] = 1; });
    tarefas.forEach(function (t) { if (t && t.chave) chaves[t.chave] = 1; });
    Object.keys(chaves).forEach(function (ch) {
      if (/agua|energia/.test(ch) || ch === "porteiro" || ch === "fila" || ch === "coordenador" || ch === "financeiro") return;
      var ts = tarefas.filter(function (t) { return t.chave === ch; });
      if (ts.length && ts.every(function (t) { return t.estado === "desligada"; })) return;
      if (rodando[ch] || ts.some(function (t) { return t.estado === "trabalhando"; })) return;   // rodando agora: espera terminar
      var lista = rodadas[ch] || [], ult = lista[0] || null;
      var nome = NOMES[ch] || [(ts[0] && ts[0].titulo) || ch, "automação do servidor do escritório"];
      var ruim = ts.filter(function (t) {
        return t.resultado != null && RESULTADO_BOM.indexOf(t.resultado) < 0 && t.ultima && (!ult || !dt(ult.inicio) || dt(t.ultima) > dt(ult.inicio));
      }).sort(function (a, b) { return String(b.ultima).localeCompare(String(a.ultima)); })[0];
      if (ruim && (!ult || ult.ok || !dt(ult.inicio) || dt(ruim.ultima) - dt(ult.inicio) > 10 * 60000)) {
        var txt = String(ruim.resultado_texto || "terminou com código " + ruim.resultado);
        var bo = ch === "boletos" ? explicarBoletos(Number(ruim.resultado), ruim, D) : null;
        if (bo) { por(ch + "|" + String(ruim.ultima).slice(0, 16), nome[0], nome[1], quando(ruim.ultima), bo.oque, bo, []); return; }
        por(ch + "|" + String(ruim.ultima).slice(0, 16), nome[0], nome[1], quando(ruim.ultima),
          "A tarefa “" + (ruim.titulo || ruim.nome || ch) + "” " + txt.replace(/^NÃO COMEÇOU: /, "não começou: ") + ".",
          explicar(/NÃO COMEÇOU/.test(txt) ? "NÃO COMEÇOU" : txt), []);
        return;
      }
      if (!ult || ult.ok) return;
      var a = (ult.atencao || [])[0], f = (ult.itens || []).filter(function (i) { return i && i.codigo; })[0];
      var l = linhaErro(ult.log) || linhaErro((logs[ch] || []).slice().reverse());
      var oque = a ? a.parte + ": " + a.oque : f ? f.parte + ": " + String(f.texto || "falhou").split("\n")[0] : l || "Deu errado na última rodada (o motivo está no relatório em PDF do Escritório de Robôs).";
      var exp = explicar(oque + " " + l, ch);
      if (a && a.fazer) exp = { motivo: exp.motivo, fazer: a.fazer };
      var reg = (ult.log || []).map(function (x) { return String((x || {}).texto || ""); }).filter(Boolean).slice(-12);
      por(ch + "|" + String(ult.inicio).slice(0, 16), nome[0], nome[1], quando(ult.inicio), oque, exp, reg);
    });

    var S = D.saude || {}, em = dt(S.em);
    if (em && g) {
      var min = (g.getTime() - em.getTime()) / 60000, erros = 0;
      Object.keys(S.filas || {}).forEach(function (k) { erros += Number((S.filas[k] || {}).erros) || 0; });
      if (min > FILA_MIN)
        por("fila|sinal|" + String(S.em).slice(0, 13), NOMES.fila[0], NOMES.fila[1], quando(S.em), "A fila do portal está sem sinal.",
          { motivo: "A tarefa que atende os pedidos do portal parou, ou o servidor ficou sem internet.",
            fazer: "No servidor, conferir a tarefa “MoraisEng - Robo do portal (fila)”. Pedidos feitos no portal ficam esperando até ela voltar." });
      else if (erros)
        por("fila|erros|" + erros + "|" + String(S.em).slice(0, 13), NOMES.fila[0], NOMES.fila[1], quando(S.em), erros + " pedido(s) do portal deram erro na fila.",
          { motivo: "Um pedido feito no portal (venda, distrato, anexo) não foi aceito pelo Mais Controle.",
            fazer: "Abrir o Escritório de Robôs, mesa “Atendente da fila”, e ver o resultado de cada pedido. Se a mensagem falar de tela ou campo que não existe, mandar o relatório ao Claude." });
    }

    var A = D.agua || {}, ua = (A.rodadas || [])[0];
    if (ua) {
      /* 25/12/2026: vale a última rodada em que o passo RODOU. Em feriado os passos ficam de fora e a falha do dia
         anterior sumia do aviso sem estar resolvida. */
      var primeira = ua;
      Object.keys(AGUA).forEach(function (k) {
        var e = null;
        ua = primeira;
        if (k !== "email") for (var i = 0, rs = A.rodadas.slice(0, 6); i < rs.length; i++) { var x = (rs[i].estados || {})[k]; if (x && x.st !== "off") { ua = rs[i]; break; } }
        var est = ua.estados || {};
        if (k === "email") { var m = String(ua.email || ""); if (!ua.email_enviado && /N[ÃA]O enviado/i.test(m)) e = { st: "erro", texto: m }; }
        else e = est[k];
        var te = String((e && e.texto) || "");
        /* passo "ok" que na verdade não leu a fonte (ex.: "base de Vendas indisponível (HTTP Error 404)") também é falha */
        var calado = e && e.st === "ok" && /indispon[ií]vel|HTTP Error|\b40[134]\b|\b50\d\b|n[ãa]o consegui/i.test(te);
        if (!e || (e.st !== "erro" && !calado)) return;
        if (e.st === "erro" && /esperando resposta|CONFERIR_PAGAMENTO|pend[êe]ncia|repetid/i.test(te)) return;   // pendência de gente, não falha de robô
        if (calado) {
          por("agua:" + k + "|calado|" + String(ua.inicio).slice(0, 16), AGUA[k], "rodada de água e energia das 07:30", quando(ua.inicio), te,
            { motivo: "O passo terminou sem acusar erro, mas não conseguiu ler uma fonte de dados (endereço que mudou ou saiu do ar). O resultado dele pode estar incompleto.",
              fazer: "Copie o relatório abaixo e mande ao Claude: o robô precisa apontar para o endereço novo." }, []);
          return;
        }
        var exp = explicar(e.texto, k);
        if (/sem emitir/i.test(String(e.texto))) exp = { motivo: "A Equatorial está há dias sem emitir fatura para o robô.", fazer: "Conferir no portal da Equatorial se o login abre; se não abrir, emitir à mão." };
        por("agua:" + k + "|" + String(ua.inicio).slice(0, 16), AGUA[k], "rodada de água e energia das 07:30", quando(ua.inicio), e.texto || "deu errado", exp, []);
      });
    }

    if (servidores && servidores.ok === true && servidores.algumOnline === false)
      por("siop|" + String(servidores.ultimoSinal || "").slice(0, 13), "Simulador da Caixa (SIOP)", "faz as simulações do Reserva dos Ipês",
        servidores.ultimoSinal ? quando(servidores.ultimoSinal) : "sem sinal",
        "Nenhum computador do simulador está dando sinal. Simulações novas ficam paradas.",
        { motivo: "O programa do SIOP está fechado no servidor, ou o servidor ficou sem internet.",
          fazer: "No servidor, abrir o programa do SIOP (a janela preta do robô). Em Simulações › Servidores dá para ver quando voltou." }, []);
    return out;
  }
  window.robosProblemas = robosProblemas;

  function relatorio(lista) {
    var d = new Date(), cab = "ROBÔ COM FALHA — Portal Morais (" + p2(d.getDate()) + "/" + p2(d.getMonth() + 1) + " " + p2(d.getHours()) + ":" + p2(d.getMinutes()) + ")\n";
    return cab + lista.map(function (x, i) {
      return "\n" + (i + 1) + ") " + x.robo + " — " + x.quando + "\nO que faz: " + x.faz + "\nO que aconteceu: " + x.oque +
        "\nProvável motivo: " + x.motivo + "\nO que fazer: " + x.fazer +
        (x.registro.length ? "\nÚltimas linhas do registro:\n  " + x.registro.join("\n  ") : "");
    }).join("\n") + "\n\nClaude: veja o que quebrou neste(s) robô(s) e corrija.";
  }
  window.robosRelatorio = relatorio;

  /* ------------------------------ tela ------------------------------ */
  var CHAVE_VISTO = "morais_robos_visto_v1", CHAVE_COPIA = "morais_robos_copia_v1";
  var VISTO_MS = 4 * 3600 * 1000, COPIA_MS = 5 * 60 * 1000;
  function e(s) { return String(s == null ? "" : s).replace(/[&<>"]/g, function (c) { return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]; }); }
  function assinatura(lista) { return lista.map(function (x) { return x.id; }).sort().join(";"); }
  function css() {
    if (document.getElementById("ra-css")) return;
    var s = document.createElement("style"); s.id = "ra-css";
    s.textContent =
      ".ra-veu{position:fixed;inset:0;background:rgba(10,20,28,.62);z-index:9990;display:flex;align-items:flex-start;justify-content:center;padding:max(12px,env(safe-area-inset-top)) 10px 12px;overflow:auto}" +
      ".ra-jan{background:var(--sup,#fff);color:var(--text,#1a3347);border-radius:14px;width:min(680px,100%);margin:auto;box-shadow:0 18px 50px rgba(0,0,0,.35);border-top:6px solid #c0392b;font-family:Inter,system-ui,sans-serif}" +
      ".ra-top{display:flex;gap:10px;align-items:center;padding:14px 16px 6px}.ra-top b{font-size:18px;line-height:1.25;flex:1;min-width:0}" +
      ".ra-sub{padding:0 16px 8px;font-size:14px;color:var(--text3,#5a8099)}" +
      ".ra-lista{padding:4px 12px 4px;max-height:min(58vh,520px);overflow:auto}" +
      ".ra-it{border:1px solid var(--border2,#d0e4ec);border-left:5px solid #c0392b;border-radius:10px;padding:10px 12px;margin:8px 0;background:var(--bg2,#F5F9FA)}" +
      ".ra-it h4{margin:0 0 6px;font-size:16px;display:flex;flex-wrap:wrap;gap:6px;align-items:baseline}.ra-it h4 small{font-weight:500;color:var(--text3,#5a8099);font-size:13px}" +
      ".ra-it p{margin:5px 0;font-size:14px;line-height:1.45;overflow-wrap:anywhere}.ra-it p b{display:block;font-size:12px;letter-spacing:.04em;text-transform:uppercase;color:var(--text3,#5a8099)}" +
      ".ra-it .ra-fz{background:rgba(42,157,92,.12);border-radius:8px;padding:7px 9px}" +
      ".ra-pe{display:flex;flex-wrap:wrap;gap:8px;padding:10px 14px 14px}" +
      ".ra-bt{min-height:46px;padding:10px 16px;border-radius:10px;border:1px solid var(--border,#b8d0da);background:var(--sup,#fff);color:var(--text,#1a3347);font:600 15px Inter,system-ui,sans-serif;cursor:pointer;text-decoration:none;display:inline-flex;align-items:center;justify-content:center;flex:1 1 180px}" +
      ".ra-bt.p{background:#295778;border-color:#295778;color:#fff}.ra-bt:focus-visible{outline:3px solid #8FDCD2;outline-offset:2px}" +
      ".ra-chip{position:fixed;left:12px;bottom:calc(12px + env(safe-area-inset-bottom));z-index:9980;min-height:46px;padding:10px 14px;border-radius:999px;border:0;background:#c0392b;color:#fff;font:700 14px Inter,system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer;max-width:calc(100vw - 24px)}" +
      "@media(max-width:480px){.ra-top b{font-size:17px}.ra-bt{flex:1 1 100%}}";
    document.head.appendChild(s);
  }
  var LISTA = [];
  function fechar(visto) {
    var v = document.getElementById("ra-veu"); if (v) v.remove();
    if (visto) try { localStorage.setItem(CHAVE_VISTO, JSON.stringify({ a: assinatura(LISTA), em: Date.now() })); } catch (x) {}
  }
  function abrir() {
    css(); fechar(false);
    var n = LISTA.length, v = document.createElement("div");
    v.id = "ra-veu"; v.className = "ra-veu"; v.setAttribute("role", "dialog"); v.setAttribute("aria-modal", "true"); v.setAttribute("aria-labelledby", "ra-tit");
    v.innerHTML = '<div class="ra-jan"><div class="ra-top"><span style="font-size:26px" aria-hidden="true">🤖</span><b id="ra-tit">' +
      (n === 1 ? "1 robô precisa de atenção" : n + " robôs precisam de atenção") + '</b></div>' +
      '<div class="ra-sub">Só quem tem a liberação TI vê este aviso. Ele some sozinho quando o robô voltar a rodar certo.</div><div class="ra-lista">' +
      LISTA.map(function (x) {
        return '<div class="ra-it"><h4>' + e(x.robo) + ' <small>' + e(x.quando) + '</small></h4>' +
          '<p><b>O que aconteceu</b>' + e(x.oque) + '</p><p><b>Provável motivo</b>' + e(x.motivo) + '</p>' +
          '<p class="ra-fz"><b>O que fazer</b>' + e(x.fazer) + '</p></div>';
      }).join("") + '</div><div class="ra-pe">' +
      '<button type="button" class="ra-bt p" id="ra-copiar">📋 Copiar relatório para o Claude</button>' +
      '<a class="ra-bt" href="escritorio-robos.html">Abrir o Escritório de Robôs</a>' +
      '<button type="button" class="ra-bt" id="ra-ok">Já vi</button></div></div>';
    document.body.appendChild(v);
    document.getElementById("ra-ok").addEventListener("click", function () { fechar(true); });
    v.addEventListener("click", function (ev) { if (ev.target === v) fechar(true); });
    v.addEventListener("keydown", function (ev) { if (ev.key === "Escape") fechar(true); });
    document.getElementById("ra-copiar").addEventListener("click", function () {
      var bt = this, txt = relatorio(LISTA);
      var ok = function () { bt.textContent = "✓ Copiado. Cole na conversa com o Claude"; };
      var antigo = function () { var ta = document.createElement("textarea"); ta.value = txt; ta.style.cssText = "position:fixed;left:-9999px;font-size:16px"; document.body.appendChild(ta); ta.select(); try { document.execCommand("copy"); ok(); } catch (x) { bt.textContent = "Não consegui copiar"; } ta.remove(); };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(txt).then(ok, antigo); else antigo();
    });
    document.getElementById("ra-copiar").focus();
  }
  function chip() {
    css();
    var c = document.getElementById("ra-chip");
    if (!LISTA.length) { if (c) c.remove(); return; }
    if (!c) { c = document.createElement("button"); c.type = "button"; c.id = "ra-chip"; c.className = "ra-chip"; c.addEventListener("click", abrir); document.body.appendChild(c); }
    c.textContent = "🤖 " + (LISTA.length === 1 ? "1 robô com falha" : LISTA.length + " robôs com falha");
  }
  function mostrar(lista) {
    LISTA = lista; chip();
    if (!lista.length) return;
    var visto = null; try { visto = JSON.parse(localStorage.getItem(CHAVE_VISTO) || "null"); } catch (x) {}
    if (visto && visto.a === assinatura(lista) && Date.now() - visto.em < VISTO_MS) return;
    abrir();
  }
  async function ler() {
    try { var c = JSON.parse(sessionStorage.getItem(CHAVE_COPIA) || "null"); if (c && Date.now() - c.em < COPIA_MS) return c.lista; } catch (x) {}
    var boot = await chamar({ action: "escritorioBoot" }, 45000);
    if (!boot || !boot.ok || !boot.url) return null;
    var r = await fetch(boot.url, { cache: "no-store" }); if (!r.ok) return null;
    var D = await r.json(), srv = null;
    try {
      var s = sessao();
      var rs = await fetch("/api/acao/simsServidores", { method: "POST", headers: { "Content-Type": "application/json", "X-Sessao": s.token }, body: JSON.stringify({ action: "simsServidores" }) });
      if (rs.ok) srv = await rs.json();
    } catch (x) {}
    var lista = robosProblemas(D, srv, Date.now());
    try { sessionStorage.setItem(CHAVE_COPIA, JSON.stringify({ em: Date.now(), lista: lista })); } catch (x) {}
    return lista;
  }
  /* 25/12/2026 (dono: "criar uma liberação de TI... e só os dois receberem aquilo"): o aviso é só de quem tem "TI" em
     Logins e Acessos. Ser ADM ou MASTER não basta. Pergunta ao servidor (me), porque o acesso guardado na tela é o do
     dia em que a pessoa entrou; sem resposta, vale o que está guardado. */
  async function temTI(s) {
    var a = s.acessos || [];
    try { var r = await chamar({ action: "me" }, 20000); if (r && r.ok && r.sessao && Array.isArray(r.sessao.acessos)) a = r.sessao.acessos; } catch (x) {}
    return a.some(function (x) { return String(x).trim().toUpperCase() === "TI"; });
  }
  function iniciar() {
    if (window.__raSoConta) return;                      // carregado pelo Tijolinho só para usar a conta, sem abrir a janela
    if (typeof sessao !== "function" || typeof chamar !== "function") return;
    var s = sessao(); if (!s || !s.token) return;
    temTI(s).then(function (ok) { return ok ? ler() : null; }).then(function (l) { if (l) mostrar(l); }).catch(function () {});
  }
  window.robosAlertaAbrir = function () { if (LISTA.length) abrir(); };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { setTimeout(iniciar, 1500); });
  else setTimeout(iniciar, 1500);
})();
