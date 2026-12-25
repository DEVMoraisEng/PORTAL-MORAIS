/* natal.js — PORTAL-MORAIS · tema de Natal (pedido do Morais em 23/11/2026).
 * ---------------------------------------------------------------------------
 * Entra sozinho de 23/11 a 25/12 e some sozinho depois — não precisa tirar.
 * 24/12/26: de 26/12 a 08/01 entra o tema de ANO NOVO, que fica no fim deste arquivo (pedido do Morais).
 *   · neve caindo por alguns segundos ao entrar — SÓ na página principal (index.html);
 *     03/12: nas outras telas a neve atrapalhava a leitura (pedido do Morais);
 *   · pisca-pisca pendurado embaixo do cabeçalho e Papai Noel ao lado do título;
 *   · Papai Noel tocando saxofone no canto da página principal: clicar toca músicas de Natal (03/12);
 *     o ✕ recolhe num botãozinho 🎅 que traz ele de volta;
 *   · gorrinho no canto de cada cartão — SÓ na página principal (index.html);
 *     24/11: nas outras telas eram gorros demais (pedido do Morais).
 *
 * Tudo é desenhado aqui (canvas, SVG e CSS): sem imagem externa nem biblioteca.
 * Nada disto recebe clique (pointer-events:none) nem ocupa espaço no layout —
 * os enfeites são absolutos, então não mexem na largura das telas no celular.
 * Quem pede "reduzir movimento" no sistema fica só com os enfeites parados.
 *
 * Para testar fora da época:  localStorage.setItem("morais_natal","on")  (ou "anonovo")
 * Para desligar neste navegador: localStorage.setItem("morais_natal","off")
 * ------------------------------------------------------------------------ */
(function(){
  "use strict";

  /* qual tema vale agora: "natal", "anonovo" ou "" (nenhum) */
  function epoca(){
    try{
      var f = localStorage.getItem("morais_natal");
      if(f === "on") return "natal";
      if(f === "anonovo") return "anonovo";
      if(f === "off") return "";
    }catch(e){}
    var d = new Date(), m = d.getMonth() + 1, dia = d.getDate();
    if((m === 11 && dia >= 23) || (m === 12 && dia <= 25)) return "natal";
    if((m === 12 && dia >= 26) || (m === 1 && dia <= 8)) return "anonovo";
    return "";
  }
  window.__temaFestas = epoca();
  if(window.__temaFestas !== "natal") return;

  var PARADO = false;
  try{ PARADO = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }catch(e){}

  var CARTOES = ".kpi,.card,.kpi-card,.kpi-ext-card,.icard,.graf-card,.graf-card-full,.roi-card,.rank-card," +
                ".comp-card,.proj-card,.scard,.mcard,.kcard,.nav-btn";
  var GORRO = '<svg viewBox="0 0 30 26" width="30" height="26" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
              '<path d="M4 20 C6 9 13 3 22 4 C26 5 28 9 27 14 C25 10 22 9 20 10 C23 13 24 17 24 20 Z" fill="#d62828"/>' +
              '<path d="M9 17 C11 11 15 7 20 6" fill="none" stroke="#f25c5c" stroke-width="1.4" stroke-linecap="round" opacity=".8"/>' +
              '<rect x="2" y="18" width="24" height="6.5" rx="3.2" fill="#ffffff" stroke="#d8e2ea" stroke-width=".6"/>' +
              '<circle cx="27" cy="15" r="3.2" fill="#ffffff" stroke="#d8e2ea" stroke-width=".6"/></svg>';

  /* ── estilo ─────────────────────────────────────────────── */
  function estilo(){
    if(document.getElementById("natal-css")) return;
    var s = document.createElement("style");
    s.id = "natal-css";
    s.textContent =
      ".natal-rel{position:relative}" +
      ".natal-gorro{position:absolute;top:-12px;left:-9px;width:30px;height:26px;transform:rotate(-16deg);" +
        "pointer-events:none;z-index:3;line-height:0;filter:drop-shadow(0 1px 1px rgba(0,0,0,.25))}" +
      ".natal-gorro.dentro{top:1px;left:1px;width:22px;height:19px;transform:rotate(-10deg)}" +
      ".natal-gorro svg{width:100%;height:100%;display:block}" +
      ".natal-luzes{position:absolute;left:0;right:0;top:100%;height:18px;margin-top:-5px;pointer-events:none;" +
        "z-index:4;overflow:hidden}" +
      ".natal-luzes::before{content:'';position:absolute;left:0;right:0;top:1px;height:2px;background:#16382a;opacity:.85}" +
      ".natal-luzes i{position:absolute;top:2px;width:8px;height:11px;border-radius:50% 50% 50% 50%/40% 40% 60% 60%;" +
        "background:var(--c);box-shadow:0 0 7px 1px var(--c);animation:natal-pisca 1.8s ease-in-out infinite}" +
      ".natal-luzes i::before{content:'';position:absolute;left:2px;top:-2px;width:4px;height:3px;background:#16382a;border-radius:1px}" +
      ".natal-luzes.parado i{animation:none}" +
      "@keyframes natal-pisca{0%,100%{opacity:1;filter:brightness(1.15)}50%{opacity:.28;filter:brightness(.7)}}" +
      ".natal-noel{display:inline-block;margin-left:8px;font-size:1.15em;line-height:1;vertical-align:-2px;" +
        "pointer-events:none;animation:natal-noel 3.2s ease-in-out infinite;transform-origin:50% 90%}" +
      ".natal-noel.solto{position:absolute;right:10px;bottom:8px;margin:0;font-size:24px;z-index:4}" +
      ".natal-noel.parado{animation:none}" +
      "@keyframes natal-noel{0%,100%{transform:rotate(-7deg)}50%{transform:rotate(7deg)}}" +
      /* celular: o Papai Noel sai da linha do título (senão quebra o cabeçalho) e fica sentado no pisca-pisca */
      "@media(max-width:600px){.natal-noel{position:absolute;right:12px;bottom:-9px;margin:0;font-size:22px;z-index:5}}" +
      "#natal-neve{position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:99990;" +
        "transition:opacity 2.2s ease}";
    document.head.appendChild(s);
  }

  /* ── cabeçalho: pisca-pisca + Papai Noel ────────────────── */
  var CORES = ["#ff4d4d", "#ffd23f", "#3ddc84", "#4db8ff", "#ff8fd6"];
  function luzes(h){
    var faixa = h.querySelector(":scope > .natal-luzes");
    if(!faixa){
      faixa = document.createElement("div");
      faixa.className = "natal-luzes" + (PARADO ? " parado" : "");
      faixa.setAttribute("aria-hidden", "true");
      h.appendChild(faixa);
    }
    var larg = h.clientWidth || window.innerWidth, passo = larg < 500 ? 22 : 28;
    var n = Math.max(6, Math.floor(larg / passo));
    if(faixa.childElementCount === n) return;
    var html = "";
    for(var i = 0; i < n; i++){
      html += '<i style="left:' + Math.round(passo / 2 + i * passo - 4) + 'px;--c:' + CORES[i % CORES.length] +
              ';animation-delay:' + ((i % CORES.length) * 0.36).toFixed(2) + 's"></i>';
    }
    faixa.innerHTML = html;
  }
  function noel(h){
    if(h.querySelector(".natal-noel")) return;
    var sp = document.createElement("span");
    sp.className = "natal-noel" + (PARADO ? " parado" : "");
    sp.setAttribute("aria-hidden", "true");
    sp.title = "Feliz Natal!";
    sp.textContent = "🎅";                      /* 🎅 */
    var tit = h.querySelector(".htitle, h1, .pt-title, .titulo, .title, .hd-title");
    if(tit) tit.appendChild(sp);
    else { sp.className += " solto"; h.appendChild(sp); }
  }
  function cabecalho(){
    var h = document.querySelector("header");
    if(!h) return;
    try{
      if(getComputedStyle(h).position === "static") h.classList.add("natal-rel");
      luzes(h);
      noel(h);
    }catch(e){}
  }

  /* ── gorrinho nos cartões ───────────────────────────────── */
  /* 24/11/26: gorro só na página principal do portal (index.html / raiz) */
  var PRINCIPAL = /(^|\/)(index\.html)?$/i.test(location.pathname);
  function gorros(){
    if(!PRINCIPAL) return;
    var lista;
    try{ lista = document.querySelectorAll(CARTOES); }catch(e){ return; }
    var feitos = 0;
    for(var i = 0; i < lista.length && feitos < 400; i++){
      var c = lista[i];
      if(c.querySelector(":scope > .natal-gorro")) continue;
      if(c.closest(".natal-sem-gorro")) continue;
      if(c.offsetWidth && c.offsetWidth < 70) continue;        /* cartão minúsculo: o gorro tamparia tudo */
      var cs;
      try{ cs = getComputedStyle(c); }catch(e){ continue; }
      if(cs.display === "inline" || cs.display === "contents" || cs.display === "none") continue;
      var g = document.createElement("i");
      g.className = "natal-gorro";
      g.setAttribute("aria-hidden", "true");
      /* cartão que corta o que passa da borda: o gorro vai para dentro do canto */
      if(cs.overflowX !== "visible" || cs.overflowY !== "visible") g.className += " dentro";
      g.innerHTML = GORRO;
      if(cs.position === "static") c.classList.add("natal-rel");
      c.insertBefore(g, c.firstChild);
      feitos++;
    }
  }

  /* ── neve ao entrar ─────────────────────────────────────── */
  function neve(){
    if(!PRINCIPAL || PARADO || document.getElementById("natal-neve")) return;   /* 03/12/26: neve só na página principal */
    var cv = document.createElement("canvas");
    cv.id = "natal-neve";
    cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    var ctx = cv.getContext("2d"), W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2);
    function medir(){
      W = window.innerWidth; H = window.innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    medir();
    window.addEventListener("resize", medir);
    var n = W < 600 ? 45 : 110, flocos = [];
    function novo(topo){
      return { x: Math.random() * W, y: topo ? -10 - Math.random() * H * 0.6 : Math.random() * H,
               r: 1.2 + Math.random() * 2.6, v: 0.6 + Math.random() * 1.5,
               b: Math.random() * 6.28, bv: 0.01 + Math.random() * 0.025, a: 0.55 + Math.random() * 0.45 };
    }
    for(var i = 0; i < n; i++) flocos.push(novo(true));
    var inicio = performance.now(), DURA = 14000, parar = false;
    function quadro(t){
      var passou = t - inicio;
      ctx.clearRect(0, 0, W, H);
      var vivos = 0;
      for(var i = 0; i < flocos.length; i++){
        var f = flocos[i];
        f.y += f.v; f.b += f.bv; f.x += Math.sin(f.b) * 0.7;
        if(f.y > H + 8){
          if(passou < DURA){ flocos[i] = f = novo(true); f.y = -8; }
          else continue;
        }
        vivos++;
        ctx.globalAlpha = f.a;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, 6.2832);
        ctx.fillStyle = "#ffffff";
        ctx.shadowColor = "rgba(120,170,210,.9)";
        ctx.shadowBlur = 4;
        ctx.fill();
      }
      ctx.globalAlpha = 1;
      if(passou > DURA && !parar){ parar = true; cv.style.opacity = "0"; }
      if(vivos && passou < DURA + 9000 && !(parar && passou > DURA + 2400)) requestAnimationFrame(quadro);
      else { window.removeEventListener("resize", medir); if(cv.parentNode) cv.parentNode.removeChild(cv); }
    }
    requestAnimationFrame(quadro);
  }

  /* ── Papai Noel do saxofone (03/12/26, pedido do Morais) ──────────────────────────────────────────────────
   * Só na página principal. Fica no canto de baixo, à direita; clicar toca músicas de Natal de domínio público
   * (Jingle Bells, Noite Feliz, We Wish You a Merry Christmas, Deck the Halls, Joy to the World), uma depois da
   * outra. O som é sintetizado aqui mesmo (Web Audio): nada de arquivo de áudio, nada toca sem o clique.
   * Clicar de novo para; ⏭ pula para a próxima; ✕ recolhe num botãozinho 🎅 (clicar nele traz o Noel de volta). */
  var NOEL_SAX =
    '<svg viewBox="0 0 100 120" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    /* corpo e casaco */
    '<path d="M22 118 C22 88 33 72 49 72 C65 72 76 88 76 118 Z" fill="#d62828"/>' +
    '<rect x="45" y="74" width="8" height="44" fill="#fff"/>' +
    '<rect x="23" y="96" width="53" height="7" fill="#1d1d1d"/>' +
    '<rect x="44" y="94.5" width="10" height="10" rx="1.5" fill="none" stroke="#f2c14e" stroke-width="2.2"/>' +
    /* braço de trás */
    '<path d="M36 80 C42 88 54 86 61 79" fill="none" stroke="#b51f1f" stroke-width="8" stroke-linecap="round"/>' +
    /* rosto, barba e gorro */
    '<circle cx="49" cy="47" r="13" fill="#f4c7a1"/>' +
    '<circle cx="40.5" cy="51" r="3" fill="#f29a8a" opacity=".75"/><circle cx="57.5" cy="51" r="3" fill="#f29a8a" opacity=".75"/>' +
    '<path d="M41.5 45 q3 -3 6 0 M51 45 q3 -3 6 0" fill="none" stroke="#3a2a20" stroke-width="1.6" stroke-linecap="round"/>' +
    '<path d="M33 49 C33 66 41 77 49 79 C57 77 65 66 65 49 C61 56 55 58 49 58 C43 58 37 56 33 49 Z" fill="#fff"/>' +
    '<ellipse cx="44.5" cy="55" rx="5.5" ry="3" fill="#fff"/><ellipse cx="53.5" cy="55" rx="5.5" ry="3" fill="#fff"/>' +
    '<path d="M30 37 C30 19 45 8 61 10 C72 11 79 19 81 29 C77 26 72 25 68 27 C69 30 69 34 69 37 Z" fill="#d62828"/>' +
    '<rect x="27" y="32" width="45" height="9" rx="4.5" fill="#fff"/><circle cx="80" cy="30" r="5" fill="#fff"/>' +
    /* saxofone */
    '<rect x="49.5" y="56" width="5" height="3" rx="1" fill="#1d1d1d"/>' +
    '<path d="M54 57.5 C61 58 65 62 65 69" fill="none" stroke="#c99a2e" stroke-width="3" stroke-linecap="round"/>' +
    '<path d="M65 69 L67 97 C68 106 78 107 80 98 L82 86" fill="none" stroke="#e9b949" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M65 69 L67 97 C68 106 78 107 80 98 L82 86" fill="none" stroke="#fff1b8" stroke-width="1.6" stroke-linecap="round" opacity=".7" transform="translate(-1.6 0)"/>' +
    '<path d="M77 88 C77 80 83 76 90 77 C92 82 88 88 83 90 Z" fill="#e9b949" stroke="#b8862b" stroke-width="1"/>' +
    '<ellipse cx="85" cy="81" rx="4.2" ry="2.6" transform="rotate(-35 85 81)" fill="#7a5414"/>' +
    '<circle cx="66" cy="75" r="1.8" fill="#fff6d6" stroke="#b8862b" stroke-width=".7"/>' +
    '<circle cx="66.5" cy="81" r="1.8" fill="#fff6d6" stroke="#b8862b" stroke-width=".7"/>' +
    '<circle cx="67" cy="87" r="1.8" fill="#fff6d6" stroke="#b8862b" stroke-width=".7"/>' +
    /* braço da frente e luvas */
    '<path d="M60 84 C68 92 72 92 70 92" fill="none" stroke="#b51f1f" stroke-width="8" stroke-linecap="round"/>' +
    '<circle cx="62" cy="78" r="4.3" fill="#fff" stroke="#d8e2ea" stroke-width=".8"/>' +
    '<circle cx="69" cy="91" r="4.3" fill="#fff" stroke="#d8e2ea" stroke-width=".8"/>' +
    '</svg>';

  /* Melodias de domínio público (tradicionais / anteriores a 1929). "nota:tempos"; "R" = pausa. */
  var MUSICAS = [
    { nome: "Jingle Bells", bpm: 150, notas:
      "B4:1 B4:1 B4:2 B4:1 B4:1 B4:2 B4:1 D5:1 G4:1.5 A4:.5 B4:4 C5:1 C5:1 C5:1.5 C5:.5 C5:1 B4:1 B4:1 B4:.5 B4:.5 " +
      "B4:1 A4:1 A4:1 B4:1 A4:2 D5:2 B4:1 B4:1 B4:2 B4:1 B4:1 B4:2 B4:1 D5:1 G4:1.5 A4:.5 B4:4 " +
      "C5:1 C5:1 C5:1.5 C5:.5 C5:1 B4:1 B4:1 B4:.5 B4:.5 D5:1 D5:1 C5:1 A4:1 G4:4" },
    { nome: "Noite Feliz", bpm: 96, notas:
      "G4:1.5 A4:.5 G4:1 E4:3 G4:1.5 A4:.5 G4:1 E4:3 D5:2 D5:1 B4:3 C5:2 C5:1 G4:3 " +
      "A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 A4:2 A4:1 C5:1.5 B4:.5 A4:1 G4:1.5 A4:.5 G4:1 E4:3 " +
      "D5:2 D5:1 F5:1.5 D5:.5 B4:1 C5:3 E5:3 C5:1 G4:1 E4:1 G4:1.5 F4:.5 D4:1 C4:6" },
    { nome: "We Wish You a Merry Christmas", bpm: 168, notas:
      "D4:1 G4:1 G4:.5 A4:.5 G4:.5 F#4:.5 E4:1 E4:1 E4:1 A4:1 A4:.5 B4:.5 A4:.5 G4:.5 F#4:1 D4:1 D4:1 " +
      "B4:1 B4:.5 C5:.5 B4:.5 A4:.5 G4:1 E4:1 D4:.5 D4:.5 E4:1 A4:1 F#4:1 G4:3" },
    { nome: "Deck the Halls", bpm: 132, notas:
      "C5:1.5 Bb4:.5 A4:1 G4:1 F4:1 G4:1 A4:1 F4:1 G4:.5 A4:.5 Bb4:.5 G4:.5 A4:1.5 G4:.5 F4:1 E4:1 F4:2 " +
      "C5:1.5 Bb4:.5 A4:1 G4:1 F4:1 G4:1 A4:1 F4:1 G4:.5 A4:.5 Bb4:.5 G4:.5 A4:1.5 G4:.5 F4:1 E4:1 F4:2 " +
      "G4:1.5 A4:.5 Bb4:1 G4:1 A4:1.5 Bb4:.5 C5:1 G4:1 A4:.5 B4:.5 C5:1 D5:.5 E5:.5 F5:1 E5:1 D5:1 C5:2 " +
      "C5:1.5 Bb4:.5 A4:1 G4:1 F4:1 G4:1 A4:1 F4:1 D5:.5 D5:.5 D5:.5 D5:.5 C5:1.5 Bb4:.5 A4:1 G4:1 F4:2" },
    { nome: "Joy to the World", bpm: 120, notas:
      "C5:2 B4:1.5 A4:.5 G4:3 F4:1 E4:2 D4:2 C4:3 G4:1 A4:3 A4:1 B4:3 B4:1 C5:5 R:1 " +
      "C5:1 C5:1 B4:1 A4:1 G4:1 G4:1.5 F4:.5 E4:1 C5:1 C5:1 B4:1 A4:1 G4:1 G4:1.5 F4:.5 E4:1 " +
      "E4:1 E4:1 E4:1 E4:.5 F4:.5 G4:3 F4:.5 E4:.5 D4:1 D4:1 D4:1 D4:.5 E4:.5 F4:3 E4:.5 D4:.5 " +
      "C4:1 C5:2 A4:1 G4:1.5 F4:.5 E4:1 F4:1 E4:2 D4:2 C4:4" }
  ];
  var SEMI = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 };
  function freq(n){
    var m = /^([A-G])(#|b)?(\d)$/.exec(n); if(!m) return 0;
    var s = SEMI[m[1]] + (m[2] === "#" ? 1 : m[2] === "b" ? -1 : 0) + (parseInt(m[3], 10) - 4) * 12;
    return 440 * Math.pow(2, s / 12);
  }

  var SOM = { ctx: null, mestre: null, idx: 0, fim: null, tocando: false, ruido: null };
  function audio(){
    if(SOM.ctx) return SOM.ctx;
    var AC = window.AudioContext || window.webkitAudioContext; if(!AC) return null;
    var c = new AC();
    /* um pouco de "sala": eco curto, para o sax não soar seco */
    var eco = c.createDelay(1); eco.delayTime.value = 0.27;
    var volta = c.createGain(); volta.gain.value = 0.26;
    var molhado = c.createGain(); molhado.gain.value = 0.2;
    var saida = c.createDynamicsCompressor();
    eco.connect(volta); volta.connect(eco); eco.connect(molhado); molhado.connect(saida);
    saida.connect(c.destination);
    SOM.ctx = c; SOM.saida = saida; SOM.eco = eco;
    var b = c.createBuffer(1, c.sampleRate * 0.25, c.sampleRate), d = b.getChannelData(0);
    for(var i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    SOM.ruido = b;
    return c;
  }
  /* uma nota de "saxofone": serra + quadrada filtradas, vibrato que entra devagar e um sopro no ataque */
  function soprar(c, destino, f, t, dur){
    var o1 = c.createOscillator(), o2 = c.createOscillator(), g2 = c.createGain();
    o1.type = "sawtooth"; o2.type = "square"; o1.frequency.value = f; o2.frequency.value = f * 1.003; g2.gain.value = 0.28;
    var lfo = c.createOscillator(), prof = c.createGain();
    lfo.frequency.value = 5.3; prof.gain.setValueAtTime(0, t); prof.gain.linearRampToValueAtTime(f * 0.007, t + Math.min(dur, 0.35));
    lfo.connect(prof); prof.connect(o1.frequency); prof.connect(o2.frequency);
    var filtro = c.createBiquadFilter(); filtro.type = "lowpass"; filtro.Q.value = 2.2;
    filtro.frequency.setValueAtTime(700, t); filtro.frequency.linearRampToValueAtTime(2600, t + 0.05);
    filtro.frequency.exponentialRampToValueAtTime(1500, t + Math.max(0.12, dur * 0.7));
    var env = c.createGain(), fimN = t + dur;
    env.gain.setValueAtTime(0.0001, t);
    env.gain.linearRampToValueAtTime(0.3, t + 0.035);
    env.gain.linearRampToValueAtTime(0.22, t + 0.14);
    env.gain.setValueAtTime(0.22, Math.max(t + 0.14, fimN - 0.06));
    env.gain.linearRampToValueAtTime(0.0001, fimN);
    o1.connect(filtro); o2.connect(g2); g2.connect(filtro); filtro.connect(env); env.connect(destino);
    var r = c.createBufferSource(), bp = c.createBiquadFilter(), gr = c.createGain();
    r.buffer = SOM.ruido; bp.type = "bandpass"; bp.frequency.value = 2400; bp.Q.value = 0.9;
    gr.gain.setValueAtTime(0.05, t); gr.gain.exponentialRampToValueAtTime(0.0001, t + 0.09);
    r.connect(bp); bp.connect(gr); gr.connect(destino);
    o1.start(t); o2.start(t); lfo.start(t); r.start(t);
    o1.stop(fimN + 0.05); o2.stop(fimN + 0.05); lfo.stop(fimN + 0.05); r.stop(t + 0.1);
  }
  function tocarMusica(i, aoMudar){
    var c = audio(); if(!c) return false;
    if(c.state === "suspended") c.resume();
    var mus = MUSICAS[i % MUSICAS.length], tempo = 60 / mus.bpm;
    var m = c.createGain(); m.gain.value = 0.55;
    m.connect(SOM.saida); m.connect(SOM.eco);
    SOM.mestre = m;
    var t = c.currentTime + 0.12;
    mus.notas.trim().split(/\s+/).forEach(function(tok){
      var p = tok.split(":"), dur = parseFloat(p[1]) * tempo;
      if(p[0] !== "R"){ var f = freq(p[0]); if(f) soprar(c, m, f, t, Math.max(0.06, dur - Math.min(0.05, dur * 0.12))); }
      t += dur;
    });
    if(SOM.fim) clearTimeout(SOM.fim);
    SOM.fim = setTimeout(function(){ if(!SOM.tocando) return; SOM.idx = (i + 1) % MUSICAS.length; soltar(); tocarMusica(SOM.idx, aoMudar); },
                         (t - c.currentTime + 1.2) * 1000);
    if(aoMudar) aoMudar(mus.nome);
    return true;
  }
  function soltar(){
    var m = SOM.mestre; SOM.mestre = null;
    if(!m || !SOM.ctx) return;
    var t = SOM.ctx.currentTime;
    try{ m.gain.cancelScheduledValues(t); m.gain.setValueAtTime(m.gain.value, t); m.gain.linearRampToValueAtTime(0.0001, t + 0.15); }catch(e){}
    setTimeout(function(){ try{ m.disconnect(); }catch(e){} }, 400);
  }

  function saxCss(){
    if(document.getElementById("natal-sax-css")) return;
    var s = document.createElement("style");
    s.id = "natal-sax-css";
    s.textContent =
      "#natal-sax{position:absolute;right:14px;top:96px;z-index:9970;display:flex;align-items:flex-start;gap:6px;pointer-events:none}" +
      "#natal-sax .ns-noel{pointer-events:auto;position:relative;width:96px;height:115px;min-width:44px;min-height:44px;padding:0;" +
        "border:0;background:none;cursor:pointer;filter:drop-shadow(0 4px 8px rgba(0,0,0,.35));transform-origin:50% 95%}" +
      "#natal-sax .ns-noel svg{width:100%;height:100%;display:block}" +
      "#natal-sax .ns-noel:focus-visible{outline:3px solid #4db8ff;outline-offset:2px;border-radius:12px}" +
      "#natal-sax.tocando .ns-noel{animation:ns-balanco 1.1s ease-in-out infinite}" +
      "#natal-sax.parado .ns-noel{animation:none}" +
      "@keyframes ns-balanco{0%,100%{transform:rotate(-5deg)}50%{transform:rotate(5deg) translateY(-2px)}}" +
      "#natal-sax .ns-bal{pointer-events:auto;position:relative;align-self:center;margin-bottom:20px;display:flex;align-items:center;gap:4px;" +
        "background:#fff;color:#1a3347;border-radius:14px;padding:4px 4px 4px 12px;font:600 13px/1.25 system-ui,-apple-system,'Segoe UI',sans-serif;" +
        "box-shadow:0 4px 14px rgba(0,0,0,.3);max-width:min(230px,calc(100vw - 130px))}" +
      "#natal-sax .ns-bal::after{content:'';position:absolute;right:-7px;top:50%;margin-top:-7px;border:7px solid transparent;border-right:0;border-left-color:#fff}" +
      "#natal-sax .ns-txt{cursor:pointer;min-width:0;overflow-wrap:anywhere}" +
      "#natal-sax .ns-txt small{display:block;font-weight:500;font-size:11px;color:#5a8099}" +
      "#natal-sax .ns-bt{width:44px;height:44px;flex:0 0 44px;border:0;border-radius:12px;background:#eef4f7;color:#1a3347;font-size:17px;cursor:pointer}" +
      "#natal-sax .ns-bt:hover{background:#dceaef}" +
      "#natal-sax .ns-x{background:none;color:#8aacbb;font-size:15px}" +
      "#natal-sax .ns-nota{position:absolute;left:78%;top:58%;font-size:20px;color:#f2c14e;text-shadow:0 1px 2px rgba(0,0,0,.5);" +
        "pointer-events:none;animation:ns-nota 2.4s ease-out forwards}" +
      "@keyframes ns-nota{0%{opacity:0;transform:translate(0,0) scale(.6)}15%{opacity:1}100%{opacity:0;transform:translate(var(--dx),-95px) scale(1.15) rotate(var(--rot))}}" +
      "html[data-tema='escuro'] #natal-sax .ns-bal,body.escuro #natal-sax .ns-bal{background:#1a2c38;color:#e7eff5}" +
      "html[data-tema='escuro'] #natal-sax .ns-bal::after{border-left-color:#1a2c38}" +
      "html[data-tema='escuro'] #natal-sax .ns-bt{background:#243a4a;color:#e7eff5}" +
      "#natal-sax .ns-volta{display:none;pointer-events:auto;position:relative;width:48px;height:48px;border-radius:50%;border:2px solid #fff;" +
        "background:#d62828;color:#fff;font-size:24px;line-height:1;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.35);padding:0}" +
      "#natal-sax .ns-volta i{position:absolute;right:-6px;bottom:-4px;font-style:normal;font-size:16px}" +
      "#natal-sax .ns-volta:hover{transform:scale(1.08)}" +
      "#natal-sax.mini .ns-bal,#natal-sax.mini .ns-noel{display:none}#natal-sax.mini .ns-volta{display:block}" +
      "@media(max-width:600px){#natal-sax{right:8px}#natal-sax .ns-noel{width:66px;height:80px}#natal-sax .ns-bal{margin-bottom:12px;font-size:12px}#natal-sax .ns-volta{width:44px;height:44px}}";
    document.head.appendChild(s);
  }
  function saxofone(){
    if(!PRINCIPAL || document.getElementById("natal-sax")) return;
    saxCss();
    var box = document.createElement("div");
    box.id = "natal-sax";
    if(PARADO) box.className = "parado";
    box.innerHTML =
      '<div class="ns-bal" role="status"><span class="ns-txt">🎷 Clique para ouvir<small>músicas de Natal</small></span>' +
      '<button type="button" class="ns-bt ns-prox" title="Próxima música" aria-label="Próxima música" hidden>⏭</button>' +
      '<button type="button" class="ns-bt ns-x" title="Recolher o Papai Noel (fica um botãozinho 🎅 para trazer de volta)" aria-label="Recolher o Papai Noel">✕</button></div>' +
      '<button type="button" class="ns-noel" aria-pressed="false" aria-label="Papai Noel no saxofone: tocar músicas de Natal" title="Tocar músicas de Natal">' +
      NOEL_SAX + '</button>' +
      '<button type="button" class="ns-volta" title="Trazer o Papai Noel do saxofone de volta" aria-label="Trazer o Papai Noel do saxofone de volta">🎅<i>🎷</i></button>';
    document.body.appendChild(box);
    /* 25/12/2026 (dono: "o botão do Papai Noel fica em cima do de enviar, muda para superior direito"): logo abaixo do
       cabeçalho, rola junto com a página e fica atrás do painel do Tijolinho */
    function subir(){ var h = document.querySelector("header"), r = h && h.getBoundingClientRect(); box.style.top = Math.round((r ? r.bottom + window.pageYOffset : 0) + (window.innerWidth > 600 ? 16 : 0)) + "px"; }
    subir(); window.addEventListener("resize", subir); setTimeout(subir, 1500);
    /* no celular o cabeçalho cresce quando chegam o nome e as atrasadas: acompanha, senão fica em cima do "Sair" */
    if(window.ResizeObserver && document.querySelector("header")) new ResizeObserver(subir).observe(document.querySelector("header"));
    /* 03/12/26: o ✕ não some com ele — recolhe num botãozinho 🎅 no canto, que traz de volta (lembrado neste navegador) */
    function recolhido(sim){
      box.classList.toggle("mini", !!sim);
      try{ if(sim) localStorage.setItem("morais_natal_sax", "mini"); else localStorage.setItem("morais_natal_sax", "aberto"); }catch(e){}
    }
    try{ var g = localStorage.getItem("morais_natal_sax"); if(g === "mini" || (!g && window.innerWidth <= 600)) box.classList.add("mini"); }catch(e){}   /* no celular começa recolhido, para não cobrir os setores */
    box.querySelector(".ns-volta").addEventListener("click", function(){ recolhido(false); });
    var bt = box.querySelector(".ns-noel"), txt = box.querySelector(".ns-txt"), prox = box.querySelector(".ns-prox"), notasT = null;
    function rotulo(nome){
      txt.innerHTML = SOM.tocando ? "♪ " + nome + "<small>clique no Noel para parar</small>" : "🎷 Clique para ouvir<small>músicas de Natal</small>";
    }
    function notas(liga){
      if(notasT){ clearInterval(notasT); notasT = null; }
      if(!liga || PARADO) return;
      notasT = setInterval(function(){
        var n = document.createElement("span");
        n.className = "ns-nota"; n.textContent = Math.random() < 0.5 ? "♪" : "♫";
        n.style.setProperty("--dx", (Math.random() * 40 - 10).toFixed(0) + "px");
        n.style.setProperty("--rot", (Math.random() * 40 - 20).toFixed(0) + "deg");
        bt.appendChild(n);
        setTimeout(function(){ if(n.parentNode) n.parentNode.removeChild(n); }, 2500);
      }, 520);
    }
    function parar(){
      SOM.tocando = false; if(SOM.fim){ clearTimeout(SOM.fim); SOM.fim = null; }
      soltar(); notas(false);
      box.classList.remove("tocando"); bt.setAttribute("aria-pressed", "false"); prox.hidden = true; rotulo();
    }
    function tocar(){
      SOM.tocando = true;
      if(!tocarMusica(SOM.idx, rotulo)){ SOM.tocando = false; txt.innerHTML = "Este navegador não toca o som 🙁"; return; }
      box.classList.add("tocando"); bt.setAttribute("aria-pressed", "true"); prox.hidden = false; notas(true);
    }
    function alternar(){ if(SOM.tocando) parar(); else tocar(); }
    bt.addEventListener("click", alternar);
    txt.addEventListener("click", alternar);
    prox.addEventListener("click", function(){ if(!SOM.tocando) return; soltar(); SOM.idx = (SOM.idx + 1) % MUSICAS.length; tocarMusica(SOM.idx, rotulo); });
    box.querySelector(".ns-x").addEventListener("click", function(){
      parar(); recolhido(true);
    });
    document.addEventListener("visibilitychange", function(){ if(document.hidden && SOM.tocando) parar(); });
  }

  /* ── liga tudo ──────────────────────────────────────────── */
  var espera = null;
  function enfeitar(){
    espera = null;
    cabecalho();
    gorros();
  }
  function agendar(){ if(espera === null) espera = setTimeout(enfeitar, 350); }
  function iniciar(){
    estilo();
    enfeitar();
    neve();
    saxofone();
    /* as telas repintam os cartões quando os dados chegam: repõe os enfeites */
    try{
      new MutationObserver(agendar).observe(document.body, { childList: true, subtree: true });
    }catch(e){}
    window.addEventListener("resize", agendar);
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();

/* PORTAL-MORAIS · tema de Ano Novo (pedido do Morais em 24/12/2026).
 * ---------------------------------------------------------------------------
 * Fica neste arquivo porque todas as telas já carregam o natal.js. Vale de 26/12 a 08/01 e some sozinho em 09/01.
 * O número do ano é calculado (em dezembro, o ano que vem).
 *   · fio de luzes douradas embaixo do cabeçalho e 🥂 ao lado do título — todas as telas;
 *   · fogos e papel picado por alguns segundos ao entrar — SÓ na página principal;
 *   · estrela dourada no canto de cada cartão — SÓ na página principal;
 *   · champanhe no canto da página principal: clicar solta fogos e toca a "Valsa da Despedida" (Auld Lang Syne,
 *     tradicional, domínio público); clicar de novo para. O ✕ recolhe num botãozinho 🍾.
 *
 * Mesmas regras do Natal: tudo desenhado aqui, sem imagem nem biblioteca de fora; os enfeites não recebem clique
 * nem ocupam espaço; quem pede "reduzir movimento" no sistema fica só com os enfeites parados.
 * ------------------------------------------------------------------------ */
(function(){
  "use strict";
  if(window.__temaFestas !== "anonovo" || window.__anoNovo) return;
  window.__anoNovo = true;

  var hoje = new Date(), ANO = hoje.getFullYear() + (hoje.getMonth() === 11 ? 1 : 0);
  var PARADO = false;
  try{ PARADO = !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches); }catch(e){}
  var PRINCIPAL = /(^|\/)(index\.html)?$/i.test(location.pathname);
  var CARTOES = ".kpi,.card,.kpi-card,.kpi-ext-card,.icard,.graf-card,.graf-card-full,.roi-card,.rank-card," +
                ".comp-card,.proj-card,.scard,.mcard,.kcard,.nav-btn";
  var OURO = ["#ffd66b", "#fff3c4", "#f2b632", "#ffffff"];
  var FOGO = ["#ffd66b", "#ffffff", "#7ab8ff", "#4fd1c5", "#ff8fd6", "#ffa94d"];
  var ESTRELA = '<svg viewBox="0 0 30 30" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M15 2 L18.6 11 L28 11.6 L20.7 17.6 L23.2 27 L15 21.7 L6.8 27 L9.3 17.6 L2 11.6 L11.4 11 Z" fill="#f6c445" stroke="#a9780f" stroke-width="1.2" stroke-linejoin="round"/>' +
    '<path d="M15 6 L17.2 12.2 L15 20 Z" fill="#fff3c4" opacity=".85"/></svg>';

  /* ── estilo ─────────────────────────────────────────────── */
  function estilo(){
    if(document.getElementById("anov-css")) return;
    var s = document.createElement("style");
    s.id = "anov-css";
    s.textContent =
      ".anov-rel{position:relative}" +
      ".anov-estrela{position:absolute;top:-10px;left:-9px;width:24px;height:24px;transform:rotate(-14deg);pointer-events:none;" +
        "z-index:3;line-height:0;filter:drop-shadow(0 1px 2px rgba(0,0,0,.4))}" +
      ".anov-estrela.dentro{top:1px;left:1px;width:18px;height:18px}" +
      ".anov-estrela svg{width:100%;height:100%;display:block}" +
      ".anov-luzes{position:absolute;left:0;right:0;top:100%;height:18px;margin-top:-5px;pointer-events:none;z-index:4;overflow:hidden}" +
      ".anov-luzes::before{content:'';position:absolute;left:0;right:0;top:1px;height:2px;background:#8a6414;opacity:.9}" +
      ".anov-luzes i{position:absolute;top:3px;width:8px;height:8px;border-radius:50%;background:var(--c);" +
        "box-shadow:0 0 8px 2px var(--c);animation:anov-pisca 2.2s ease-in-out infinite}" +
      ".anov-luzes.parado i{animation:none}" +
      "@keyframes anov-pisca{0%,100%{opacity:1;transform:scale(1)}50%{opacity:.35;transform:scale(.75)}}" +
      ".anov-taca{display:inline-block;margin-left:8px;font-size:1.05em;line-height:1;vertical-align:-1px;pointer-events:none;" +
        "animation:anov-brinde 3.2s ease-in-out infinite;transform-origin:50% 90%}" +
      ".anov-taca.solto{position:absolute;right:10px;bottom:8px;margin:0;font-size:24px;z-index:5}" +
      ".anov-taca.parado{animation:none}" +
      "@keyframes anov-brinde{0%,100%{transform:rotate(-8deg)}50%{transform:rotate(8deg)}}" +
      "@media(max-width:600px){.anov-taca{position:absolute;right:12px;bottom:-9px;margin:0;font-size:22px;z-index:5}}" +
      "#anov-fogos{position:fixed;left:0;top:0;width:100vw;height:100vh;pointer-events:none;z-index:99990}" +
      "#anov-canto{position:absolute;right:14px;top:96px;z-index:9970;display:flex;align-items:flex-start;gap:6px;pointer-events:none}" +
      "#anov-canto button{font-family:inherit}" +
      "#anov-canto .an-garrafa{pointer-events:auto;width:72px;height:104px;padding:0;border:0;background:none;cursor:pointer;" +
        "filter:drop-shadow(0 4px 8px rgba(0,0,0,.4));transform-origin:50% 95%}" +
      "#anov-canto .an-garrafa svg{width:100%;height:100%;display:block}" +
      "#anov-canto button:focus-visible{outline:3px solid #ffd66b;outline-offset:2px;border-radius:12px}" +
      "#anov-canto.tocando .an-garrafa{animation:anov-brinde 1.2s ease-in-out infinite}" +
      "#anov-canto.parado .an-garrafa{animation:none}" +
      "#anov-canto .an-bal{pointer-events:auto;align-self:center;margin-bottom:34px;display:flex;align-items:center;gap:4px;background:#fff;" +
        "color:#1a3347;border-radius:14px;padding:4px 4px 4px 12px;font:700 14px/1.25 system-ui,-apple-system,'Segoe UI',sans-serif;" +
        "box-shadow:0 4px 14px rgba(0,0,0,.3);max-width:min(230px,calc(100vw - 110px))}" +
      "#anov-canto .an-txt{min-width:0;overflow-wrap:anywhere}" +
      "#anov-canto .an-txt small{display:block;font-weight:500;font-size:11px;color:#4f7288}" +
      "#anov-canto .an-x{width:44px;height:44px;flex:0 0 44px;border:0;border-radius:12px;background:none;color:#5a7a8c;font-size:15px;cursor:pointer}" +
      "html[data-tema='escuro'] #anov-canto .an-bal,body.escuro #anov-canto .an-bal{background:#1a2c38;color:#e7eff5}" +
      "html[data-tema='escuro'] #anov-canto .an-txt small,body.escuro #anov-canto .an-txt small{color:#a9c1cf}" +
      "html[data-tema='escuro'] #anov-canto .an-x,body.escuro #anov-canto .an-x{color:#a9c1cf}" +
      "#anov-canto .an-volta{display:none;pointer-events:auto;width:48px;height:48px;border-radius:50%;border:2px solid #ffd66b;" +
        "background:#14283a;font-size:23px;line-height:1;cursor:pointer;box-shadow:0 4px 12px rgba(0,0,0,.35);padding:0}" +
      "#anov-canto.mini .an-bal,#anov-canto.mini .an-garrafa{display:none}#anov-canto.mini .an-volta{display:block}" +
      "@media(max-width:600px){#anov-canto{right:8px}#anov-canto .an-garrafa{width:52px;height:76px}" +
        "#anov-canto .an-bal{margin-bottom:18px;font-size:13px}#anov-canto .an-volta{width:44px;height:44px}}";
    document.head.appendChild(s);
  }

  /* ── cabeçalho: luzes douradas + taças ──────────────────── */
  function luzes(h){
    var faixa = h.querySelector(":scope > .anov-luzes");
    if(!faixa){
      faixa = document.createElement("div");
      faixa.className = "anov-luzes" + (PARADO ? " parado" : "");
      faixa.setAttribute("aria-hidden", "true");
      h.appendChild(faixa);
    }
    var larg = h.clientWidth || window.innerWidth, passo = larg < 500 ? 22 : 28;
    var n = Math.max(6, Math.floor(larg / passo));
    if(faixa.childElementCount === n) return;
    var html = "";
    for(var i = 0; i < n; i++){
      html += '<i style="left:' + Math.round(passo / 2 + i * passo - 4) + 'px;--c:' + OURO[i % OURO.length] +
              ';animation-delay:' + ((i % 5) * 0.42).toFixed(2) + 's"></i>';
    }
    faixa.innerHTML = html;
  }
  function tacas(h){
    if(h.querySelector(".anov-taca")) return;
    var sp = document.createElement("span");
    sp.className = "anov-taca" + (PARADO ? " parado" : "");
    sp.setAttribute("aria-hidden", "true");
    sp.textContent = "🥂";
    var tit = h.querySelector(".htitle, h1, .pt-title, .titulo, .title, .hd-title");
    if(tit) tit.appendChild(sp);
    else { sp.className += " solto"; h.appendChild(sp); }
  }
  function cabecalho(){
    var h = document.querySelector("header");
    if(!h) return;
    try{
      if(getComputedStyle(h).position === "static") h.classList.add("anov-rel");
      luzes(h);
      tacas(h);
    }catch(e){}
  }

  /* ── estrela nos cartões (só na página principal) ───────── */
  function estrelas(){
    if(!PRINCIPAL) return;
    var lista = document.querySelectorAll(CARTOES), feitos = 0;
    for(var i = 0; i < lista.length && feitos < 400; i++){
      var c = lista[i];
      if(c.querySelector(":scope > .anov-estrela") || c.closest(".natal-sem-gorro")) continue;
      if(c.offsetWidth && c.offsetWidth < 70) continue;
      var cs = getComputedStyle(c);
      if(cs.display === "inline" || cs.display === "contents" || cs.display === "none") continue;
      var g = document.createElement("i");
      g.className = "anov-estrela";
      g.setAttribute("aria-hidden", "true");
      if(cs.overflowX !== "visible" || cs.overflowY !== "visible") g.className += " dentro";
      g.innerHTML = ESTRELA;
      if(cs.position === "static") c.classList.add("anov-rel");
      c.insertBefore(g, c.firstChild);
      feitos++;
    }
  }

  /* ── fogos e papel picado ───────────────────────────────── */
  var fimFogos = 0;
  function fogos(ms){
    if(!PRINCIPAL || PARADO) return;
    fimFogos = performance.now() + ms;
    if(document.getElementById("anov-fogos")) return;           /* já está soltando: só estica o tempo */
    var cv = document.createElement("canvas"), ctx = cv.getContext("2d");
    if(!ctx) return;
    cv.id = "anov-fogos";
    cv.setAttribute("aria-hidden", "true");
    document.body.appendChild(cv);
    var W = 0, H = 0, dpr = Math.min(window.devicePixelRatio || 1, 2), sobe = [], faisca = [], papel = [], proximo = 0, antes = performance.now();
    function medir(){
      W = window.innerWidth; H = window.innerHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }
    medir();
    window.addEventListener("resize", medir);
    function sorteia(l){ return l[Math.floor(Math.random() * l.length)]; }
    for(var i = 0; i < (W < 600 ? 30 : 70); i++)
      papel.push({ x: Math.random() * W, y: -10 - Math.random() * H * 0.8, v: 1 + Math.random() * 1.6, b: Math.random() * 6.28,
                   l: 4 + Math.random() * 4, c: sorteia(OURO) });
    function estoura(x, y){
      var cor = sorteia(FOGO), cor2 = sorteia(FOGO), n = W < 600 ? 34 : 56;
      for(var i = 0; i < n; i++){
        var a = 6.2832 * i / n + Math.random() * 0.2, v = 1.6 + Math.random() * 3.2;
        faisca.push({ x: x, y: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, vida: 1, cai: 0.011 + Math.random() * 0.012,
                      c: Math.random() < 0.7 ? cor : cor2, r: 1.4 + Math.random() * 1.5 });
      }
    }
    function quadro(t){
      var k = Math.min(3, (t - antes) / 16.7) || 1, ligado = t < fimFogos;
      antes = t;
      ctx.clearRect(0, 0, W, H);
      if(ligado && t > proximo){
        sobe.push({ x: W * (0.1 + Math.random() * 0.8), y: H + 6, alvo: H * (0.12 + Math.random() * 0.33) });
        proximo = t + 420 + Math.random() * 520;
      }
      ctx.fillStyle = "#fff0c8";
      sobe = sobe.filter(function(f){
        f.y -= 9 * k;
        ctx.beginPath(); ctx.arc(f.x, f.y, 2, 0, 6.2832); ctx.fill();
        if(f.y <= f.alvo){ estoura(f.x, f.y); return false; }
        return true;
      });
      faisca = faisca.filter(function(p){
        p.x += p.vx * k; p.y += p.vy * k; p.vy += 0.04 * k; p.vx *= 0.985; p.vy *= 0.985; p.vida -= p.cai * k;
        if(p.vida <= 0) return false;
        ctx.globalAlpha = p.vida; ctx.fillStyle = p.c;
        ctx.beginPath(); ctx.arc(p.x, p.y, p.r, 0, 6.2832); ctx.fill();
        return true;
      });
      ctx.globalAlpha = 0.9;
      papel = papel.filter(function(p){
        p.y += p.v * k; p.b += 0.06 * k; p.x += Math.sin(p.b) * 0.6;
        if(p.y > H + 10){ if(!ligado) return false; p.y = -10; }
        ctx.fillStyle = p.c;
        ctx.save(); ctx.translate(p.x, p.y); ctx.rotate(p.b); ctx.fillRect(-p.l / 2, -p.l * 0.3, p.l, p.l * 0.6 * Math.abs(Math.cos(p.b))); ctx.restore();
        return true;
      });
      ctx.globalAlpha = 1;
      /* papel que ainda não caiu some junto com o fim (no máximo 4 s depois) */
      if(sobe.length || faisca.length || (papel.length && t < fimFogos + 4000)) requestAnimationFrame(quadro);
      else { window.removeEventListener("resize", medir); cv.remove(); }
    }
    requestAnimationFrame(quadro);
  }

  /* ── música: Valsa da Despedida / Auld Lang Syne (tradicional) ── */
  var NOTAS = "C4:1 F4:1.5 F4:.5 F4:1 A4:1 G4:1.5 F4:.5 G4:1 A4:1 F4:1.5 F4:.5 A4:1 C5:1 D5:3 " +
              "D5:1 C5:1.5 A4:.5 A4:1 F4:1 G4:1.5 F4:.5 G4:1 A4:1 F4:1.5 D4:.5 D4:1 C4:1 F4:3 " +
              "D5:1 C5:1.5 A4:.5 A4:1 F4:1 G4:1.5 F4:.5 G4:1 D5:1 C5:1.5 A4:.5 A4:1 C5:1 D5:3 " +
              "D5:1 C5:1.5 A4:.5 A4:1 F4:1 G4:1.5 F4:.5 G4:1 A4:1 F4:1.5 D4:.5 D4:1 C4:1 F4:4";
  var SEMI = { C: -9, D: -7, E: -5, F: -4, G: -2, A: 0, B: 2 }, som = null;
  function parar(){
    if(!som) return;
    var s = som; som = null;
    clearTimeout(s.fim);
    try{ s.ctx.close(); }catch(e){}
    if(s.aoFim) s.aoFim();
  }
  function tocar(aoFim){
    var AC = window.AudioContext || window.webkitAudioContext;
    if(!AC) return false;
    var c = new AC(), geral = c.createGain(), t = c.currentTime + 0.1, ini = t, tempo = 60 / 104;
    geral.gain.value = 0.22;
    geral.connect(c.destination);
    NOTAS.split(/\s+/).forEach(function(tok){
      var p = tok.split(":"), dur = parseFloat(p[1]) * tempo;
      var f = 440 * Math.pow(2, (SEMI[p[0].charAt(0)] + (parseInt(p[0].charAt(1), 10) - 4) * 12) / 12);
      [[f, 1], [f * 2, 0.28], [f * 3, 0.1]].forEach(function(h){       /* som de sininho: três senoides que somem */
        var o = c.createOscillator(), g = c.createGain();
        o.frequency.value = h[0];
        g.gain.setValueAtTime(0.0001, t);
        g.gain.linearRampToValueAtTime(h[1], t + 0.015);
        g.gain.exponentialRampToValueAtTime(0.001, t + dur + 0.35);
        o.connect(g); g.connect(geral);
        o.start(t); o.stop(t + dur + 0.4);
      });
      t += dur;
    });
    som = { ctx: c, aoFim: aoFim, fim: setTimeout(parar, (t - ini + 0.8) * 1000) };
    return true;
  }

  /* ── champanhe do canto (só na página principal) ────────── */
  var GARRAFA =
    '<svg viewBox="0 0 72 104" xmlns="http://www.w3.org/2000/svg" aria-hidden="true">' +
    '<path d="M18 30 h12 v14 c0 6 7 8 7 18 v34 a5 5 0 0 1 -5 5 h-16 a5 5 0 0 1 -5 -5 v-34 c0 -10 7 -12 7 -18 Z" fill="#1f6b45" stroke="#0f3d27" stroke-width="1.2"/>' +
    '<path d="M17 28 h14 v15 h-14 Z" fill="#f2b632"/><path d="M19 20 h10 l1.5 9 h-13 Z" fill="#d9a066" stroke="#9a6a38" stroke-width="1"/>' +
    '<rect x="11" y="66" width="26" height="19" fill="#fff3c4" stroke="#c99a2e" stroke-width="1"/>' +
    '<text x="24" y="79" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9.5" font-weight="800" fill="#7a5414">' + ANO + '</text>' +
    '<path d="M15 60 v30" stroke="#7fd0a5" stroke-width="2" stroke-linecap="round" opacity=".5"/>' +
    '<path d="M46 50 h18 l-3 24 a6 6 0 0 1 -12 0 Z" fill="#eaf6ff" fill-opacity=".45" stroke="#7fa3b8" stroke-width="1.6"/>' +
    '<path d="M47.3 58 h15.4 l-2 16 a5.7 5.7 0 0 1 -11.4 0 Z" fill="#ffd66b"/>' +
    '<path d="M55 80 v16 M47 98 h16" stroke="#7fa3b8" stroke-width="2.4" stroke-linecap="round"/>' +
    '<circle cx="52" cy="70" r="1.3" fill="#fff"/><circle cx="57" cy="65" r="1.3" fill="#fff"/><circle cx="54" cy="61" r="1" fill="#fff"/>' +
    '<g fill="#ffd66b"><circle cx="13" cy="13" r="1.8"/><circle cx="24" cy="7" r="2.2"/><circle cx="36" cy="12" r="1.8"/><circle cx="30" cy="3" r="1.3"/></g></svg>';
  function canto(){
    if(!PRINCIPAL || document.getElementById("anov-canto")) return;
    var box = document.createElement("div");
    box.id = "anov-canto";
    if(PARADO) box.className = "parado";
    box.innerHTML =
      '<div class="an-bal"><span class="an-txt">Feliz ' + ANO + '!<small></small></span>' +
      '<button type="button" class="an-x" title="Recolher (fica um botãozinho 🍾 para trazer de volta)" aria-label="Recolher o champanhe">✕</button></div>' +
      '<button type="button" class="an-garrafa" aria-pressed="false" aria-label="Brindar o Ano Novo: fogos e música">' + GARRAFA + '</button>' +
      '<button type="button" class="an-volta" title="Trazer o champanhe de volta" aria-label="Trazer o champanhe de volta">🍾</button>';
    document.body.appendChild(box);
    /* 25/12/2026 (dono: "o botão do Papai Noel fica em cima do de enviar, muda para superior direito"): logo abaixo do
       cabeçalho, rola junto com a página e fica atrás do painel do Tijolinho */
    function subir(){ var h = document.querySelector("header"), r = h && h.getBoundingClientRect(); box.style.top = Math.round((r ? r.bottom + window.pageYOffset : 0) + (window.innerWidth > 600 ? 16 : 0)) + "px"; }
    subir(); window.addEventListener("resize", subir); setTimeout(subir, 1500);
    /* no celular o cabeçalho cresce quando chegam o nome e as atrasadas: acompanha, senão fica em cima do "Sair" */
    if(window.ResizeObserver && document.querySelector("header")) new ResizeObserver(subir).observe(document.querySelector("header"));
    var bt = box.querySelector(".an-garrafa"), dica = box.querySelector("small");
    function estado(tocando){
      box.classList.toggle("tocando", tocando);
      bt.setAttribute("aria-pressed", tocando ? "true" : "false");
      dica.textContent = tocando ? "♪ clique para parar" : "clique na garrafa para brindar";
    }
    function recolher(sim){
      box.classList.toggle("mini", sim);
      try{ if(sim) localStorage.setItem("morais_ano_novo_canto", "mini"); else localStorage.setItem("morais_ano_novo_canto", "aberto"); }catch(e){}
    }
    estado(false);
    try{ var g = localStorage.getItem("morais_ano_novo_canto"); if(g === "mini" || (!g && window.innerWidth <= 600)) box.classList.add("mini"); }catch(e){}   /* no celular começa recolhido, para não cobrir os setores */
    bt.addEventListener("click", function(){
      if(som){ fimFogos = 0; parar(); return; }
      if(tocar(function(){ estado(false); })) estado(true);
      fogos(9000);
    });
    box.querySelector(".an-x").addEventListener("click", function(){ fimFogos = 0; parar(); recolher(true); });
    box.querySelector(".an-volta").addEventListener("click", function(){ recolher(false); });
    document.addEventListener("visibilitychange", function(){ if(document.hidden) parar(); });
  }

  /* ── liga tudo ──────────────────────────────────────────── */
  var espera = null;
  function enfeitar(){ espera = null; cabecalho(); estrelas(); }
  function agendar(){ if(espera === null) espera = setTimeout(enfeitar, 350); }
  function iniciar(){
    estilo();
    enfeitar();
    fogos(7000);
    canto();
    try{ new MutationObserver(agendar).observe(document.body, { childList: true, subtree: true }); }catch(e){}
    window.addEventListener("resize", agendar);
  }
  if(document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar);
  else iniciar();
})();
