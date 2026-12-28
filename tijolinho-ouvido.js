/* ===== TIJOLINHO: ouvido (28/12/2026, pedido do Felipe: "às vezes ele não escuta bem algumas palavras") ============
 * O navegador continua mostrando na hora o que ouve; o texto que vale passa a ser o do reconhecimento da Microsoft
 * (Azure Speech), que recebe junto a LISTA DE NOMES da Morais (obras, setores, pessoas, siglas) e por isso acerta mais.
 *  - Guarda em memória só os últimos 60 segundos do microfone ABERTO pela pessoa e manda só o trecho falado (a camada
 *    grátis é de 5 horas por mês e uma pessoa por vez). Nada é gravado em disco nem no nosso servidor.
 *  - O passe de acesso vem do nosso servidor e vale 10 minutos; a chave nunca chega aqui.
 *  - Sem passe, sem cota, sem rede ou ocupado: devolve null e o Tijolinho usa o texto do navegador, como antes.
 * Biblioteca: Microsoft Cognitive Services Speech SDK 1.53.0 (licença MIT, cópia exata em lib/, não editar).
 * ================================================================================================================ */
(function () {
  "use strict";
  if (window.tjOuvido) return;
  var BASE = (function () { var s = document.currentScript && document.currentScript.src; return s ? s.replace(/[^/]*$/, "") : ""; })();
  var TAXA = 16000, MAX = TAXA * 60, PEDACO = 1024;
  var passe = null, passeFn = null, frases = [], _sdk = null, fora = 0, motivo = "";
  /* microfone */
  var M = null;

  function sdk() {
    if (window.SpeechSDK) return Promise.resolve(window.SpeechSDK);
    if (!_sdk) { _sdk = new Promise(function (ok, er) { var s = document.createElement("script"); s.src = BASE + "lib/ms-fala.min.js?v=1"; s.onload = function () { window.SpeechSDK ? ok(window.SpeechSDK) : er(new Error("SDK")); }; s.onerror = function () { s.remove(); er(new Error("SDK")); }; document.head.appendChild(s); }); _sdk.catch(function () { _sdk = null; }); }
    return _sdk;
  }
  async function pegarPasse() {
    if (passe && Date.now() < passe.ate) return passe;
    var j = await passeFn(); if (!j || !j.ok || !j.passe) throw new Error((j && j.erro) || "SEM_PASSE");
    passe = { t: j.passe, r: j.regiao, ate: Date.now() + Math.min(540, j.vale || 540) * 1000 }; return passe;
  }
  /* liga o ouvido bom: true quando dá para usar. Falhou = tenta de novo só depois de um tempo, sem atrapalhar ninguém */
  async function pronto(fn) {
    passeFn = fn || passeFn; if (!passeFn || Date.now() < fora || !(window.AudioContext || window.webkitAudioContext)) return false;
    try { await Promise.all([sdk(), pegarPasse()]); return true; } catch (x) { desligar(x.message, /DESLIGADO|CHAVE_VOZ/.test(x.message) ? 1800000 : 60000); return false; }
  }
  function desligar(m, ms) { motivo = String(m || ""); fora = Date.now() + ms; passe = null; }

  /* ---- microfone: guarda o som em 16 kHz e sabe quando há voz ---- */
  function entra(x, taxa) {
    if (!M) return;
    var n = x, i; if (taxa !== TAXA) { var r = taxa / TAXA, t = Math.floor(x.length / r); n = new Float32Array(t); for (i = 0; i < t; i++) { var a = Math.floor(i * r), b = Math.max(a + 1, Math.floor((i + 1) * r)), s = 0; for (var k = a; k < b; k++) s += x[k] || 0; n[i] = s / (b - a); } }
    var e = 0; for (i = 0; i < n.length; i++) { var v = Math.max(-1, Math.min(1, n[i])); M.buf[(M.pos + i) % MAX] = v < 0 ? v * 32768 : v * 32767; e += v * v; }
    M.pos += n.length; e = Math.sqrt(e / Math.max(1, n.length));
    /* piso do ambiente: desce rápido, sobe devagar; voz = bem acima do piso */
    M.piso = e < M.piso ? M.piso * 0.7 + e * 0.3 : Math.min(0.03, M.piso * 1.004 + 0.000004); M.nivel = e;
    var voz = e > Math.max(0.008, M.piso * 3.2);
    if (voz) { M.seg += n.length; if (!M.ini && M.seg > TAXA * 0.12) M.ini = Math.max(1, M.pos - M.seg - Math.floor(TAXA * 0.45)); if (M.ini) M.fim = M.pos; }
    else { M.seg = Math.max(0, M.seg - n.length); }
    if (M.aoSom) M.aoSom(M);
  }
  async function ligar(stream, aoSom) {
    soltar(); var C = window.AudioContext || window.webkitAudioContext, ctx;
    try { ctx = new C({ sampleRate: TAXA }); ctx.createMediaStreamSource(stream); } catch (x) { try { ctx && ctx.close(); } catch (y) {} ctx = new C(); }
    var meu = M = { ctx: ctx, buf: new Int16Array(MAX), pos: 0, ini: 0, fim: 0, seg: 0, piso: 0.004, nivel: 0, aoSom: aoSom || null, de: Date.now() };
    if (ctx.state === "suspended") { try { await ctx.resume(); } catch (x) {} } if (M !== meu) return false;
    var fonte = ctx.createMediaStreamSource(stream), mudo = ctx.createGain(); mudo.gain.value = 0; mudo.connect(ctx.destination);
    try {
      var url = URL.createObjectURL(new Blob(["class T extends AudioWorkletProcessor{constructor(){super();this.b=new Float32Array(" + PEDACO + ");this.n=0}process(i){const c=i[0][0];if(c)for(let k=0;k<c.length;k++){this.b[this.n++]=c[k];if(this.n===" + PEDACO + "){this.port.postMessage(this.b.slice());this.n=0}}return true}}registerProcessor('tj-ouvido',T)"], { type: "text/javascript" }));
      await ctx.audioWorklet.addModule(url); URL.revokeObjectURL(url); if (M !== meu) return false;
      var no = new AudioWorkletNode(ctx, "tj-ouvido"); no.port.onmessage = function (ev) { if (M === meu) entra(ev.data, ctx.sampleRate); }; fonte.connect(no); no.connect(mudo); meu.no = no;
    } catch (x) {   /* navegador sem o jeito novo: o antigo ainda serve */
      if (M !== meu) return false; var sp = ctx.createScriptProcessor(4096, 1, 1); sp.onaudioprocess = function (ev) { if (M === meu) entra(ev.inputBuffer.getChannelData(0), ctx.sampleRate); }; fonte.connect(sp); sp.connect(mudo); meu.no = sp;
    }
    return true;
  }
  function soltar() { var m = M; M = null; if (m) { try { m.no && m.no.disconnect(); } catch (x) {} try { m.ctx.close(); } catch (x) {} } }
  /* começa a contar uma fala nova a partir de agora (menos `antes` segundos, para não perder a primeira sílaba) */
  function marcar(antes) { if (!M) return 0; M.ini = 0; M.fim = 0; M.seg = 0; return Math.max(1, M.pos - Math.floor(TAXA * (antes || 0))); }
  function trecho(de) {
    if (!M) return null; var ini = Math.max(de || M.ini || 1, M.pos - MAX + PEDACO, 0), fim = Math.min(M.pos, (M.fim || M.pos) + Math.floor(TAXA * 0.4)); if (fim - ini < TAXA * 0.25) return null;
    var o = new Int16Array(fim - ini); for (var i = 0; i < o.length; i++) o[i] = M.buf[(ini + i) % MAX]; return o;
  }

  /* ---- som → texto. Devolve { t, alt } ou null (aí vale o do navegador) ---- */
  async function transcrever(pcm, espera) {
    if (!pcm || !pcm.length || Date.now() < fora) return null;
    var S, p, rec = null, fim, t0 = Date.now(); try { S = await sdk(); p = await pegarPasse(); } catch (x) { desligar(x.message, 60000); return null; }
    try {
      return await new Promise(function (ok) {
        var partes = [], alt = [], feito = false; fim = function (v) { if (feito) return; feito = true; clearTimeout(lim); ok(v); };
        var lim = setTimeout(function () { fim(partes.length ? { t: partes.join(" "), alt: alt, ms: Date.now() - t0 } : null); }, espera || 5000);
        var cfg = S.SpeechConfig.fromAuthorizationToken(p.t, p.r); cfg.speechRecognitionLanguage = "pt-BR"; cfg.outputFormat = S.OutputFormat.Detailed;
        try { cfg.setProfanity(S.ProfanityOption.Raw); cfg.setProperty(S.PropertyId.Speech_SegmentationSilenceTimeoutMs, "1200"); } catch (x) {}
        var fluxo = S.AudioInputStream.createPushStream(S.AudioStreamFormat.getWaveFormatPCM(TAXA, 16, 1));
        rec = new S.SpeechRecognizer(cfg, S.AudioConfig.fromStreamInput(fluxo));
        if (frases.length) { try { var g = S.PhraseListGrammar.fromRecognizer(rec); g.addPhrases(frases); if (g.setWeight) g.setWeight(1.5); } catch (x) {} }
        rec.recognized = function (_, ev) {
          var r = ev.result; if (!r || r.reason !== S.ResultReason.RecognizedSpeech || !r.text) return; partes.push(r.text);
          try { (JSON.parse(r.properties.getProperty(S.PropertyId.SpeechServiceResponse_JsonResult)).NBest || []).slice(1, 4).forEach(function (n) { if (n.Display && n.Display !== r.text) alt.push(n.Display); }); } catch (x) {}
        };
        rec.canceled = function (_, ev) {
          if (ev.reason === S.CancellationReason.EndOfStream) { fim(partes.length ? { t: partes.join(" "), alt: alt, ms: Date.now() - t0 } : { t: "", alt: [], ms: Date.now() - t0 }); return; }
          var c = ev.errorCode, E = S.CancellationErrorCode, d = String(ev.errorDetails || "");
          if (c === E.AuthenticationFailure || /401|403/.test(d)) desligar("PASSE", 15000); else if (c === E.TooManyRequests || /429|quota/i.test(d)) desligar("COTA", 60000); else desligar("REDE", 15000);
          fim(null);
        };
        rec.sessionStopped = function () { fim(partes.length ? { t: partes.join(" "), alt: alt, ms: Date.now() - t0 } : { t: "", alt: [], ms: Date.now() - t0 }); };
        rec.startContinuousRecognitionAsync(function () {}, function () { desligar("REDE", 15000); fim(null); });
        fluxo.write(pcm.buffer.slice(pcm.byteOffset, pcm.byteOffset + pcm.byteLength)); fluxo.close();
      });
    } catch (x) { return null; } finally { if (rec) { try { var velho = rec; velho.stopContinuousRecognitionAsync(function () { try { velho.close(); } catch (x) {} }, function () { try { velho.close(); } catch (x) {} }); } catch (x) {} } }
  }
  window.tjOuvido = { pronto: pronto, ligar: ligar, soltar: soltar, marcar: marcar, trecho: trecho, transcrever: transcrever,
    nomes: function (l) { var v = {}; frases = (l || []).map(function (x) { return String(x || "").trim().slice(0, 60); }).filter(function (x) { var k = x.toLowerCase(); if (x.length < 2 || v[k]) return false; v[k] = 1; return true; }).slice(0, 700); return frases.length; },
    estado: function () { return M ? { ini: M.ini, fim: M.fim, pos: M.pos, nivel: M.nivel, piso: M.piso, calado: M.ini ? (M.pos - M.fim) / TAXA : 0, aberto: M.pos / TAXA } : null; },
    motivo: function () { return motivo; }, _entra: entra };
})();
