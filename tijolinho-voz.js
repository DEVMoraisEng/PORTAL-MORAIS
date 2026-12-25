/* ===== TIJOLINHO: vozes gratuitas Dora e Alex (24/12/26, pedido do Felipe) =====================
 * Roda num TRABALHADOR separado da tela (Worker): não enxerga a sessão, o login nem a página.
 * A voz é o Kokoro (código aberto, licença Apache 2.0). O arquivo da voz (uns 330 MB) é baixado
 * uma vez do Hugging Face e fica guardado no navegador; nada do que é falado sai do computador.
 * Só funciona bem com placa de vídeo (WebGPU): sem ela é lento demais e a tela usa a voz do navegador.
 * A pronúncia em português vem do espeak-ng (o mesmo conversor usado pelo Piper).
 * Versões presas (não atualizam sozinhas): kokoro-js 1.2.1, vits-web 1.0.3, piper-wasm 1.0.0.
 * Recebe:  {t:"carregar"} | {t:"falar", id, frases:[...], voz:"pf_dora"|"pm_alex"} | {t:"parar"}
 * Devolve: {t:"progresso", pct} | {t:"pronto"} | {t:"audio", id, i, pcm, taxa, ms} | {t:"fim", id} | {t:"erro", id, erro}
 * ============================================================================================ */
const KOKORO = "https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js";
const PIPER = "https://cdn.jsdelivr.net/npm/@diffusionstudio/vits-web@1.0.3/dist/piper-DeOu3H9E.js";
const FON = "https://cdn.jsdelivr.net/npm/@diffusionstudio/piper-wasm@1.0.0/build/piper_phonemize";
const MODELO = "onnx-community/Kokoro-82M-v1.0-ONNX";
let tts = null, pp = null, carregando = null, atual = 0;

function carregar() {
  if (carregando) return carregando;
  carregando = (async () => {
    if (!self.navigator || !navigator.gpu) throw new Error("SEM_PLACA");
    const ad = await navigator.gpu.requestAdapter();
    if (!ad) throw new Error("SEM_PLACA");
    const [k, p] = await Promise.all([import(KOKORO), import(PIPER)]);
    pp = p;
    const visto = {};
    tts = await k.KokoroTTS.from_pretrained(MODELO, {
      dtype: "fp32", device: "webgpu",
      progress_callback: (x) => {
        if (!x || x.status !== "progress" || !/\.onnx/.test(x.file || "")) return;
        const pct = Math.round(x.progress || 0);
        if (visto.p !== pct) { visto.p = pct; postMessage({ t: "progresso", pct }); }
      },
    });
    postMessage({ t: "pronto" });
  })();
  carregando.catch(() => { carregando = null; });
  return carregando;
}

/* texto → fonemas, todas as frases numa chamada só (abrir o conversor é a parte demorada) */
function fonemas(frases) {
  return new Promise(async (ok, ruim) => {
    const out = [];
    try {
      const m = await pp.createPiperPhonemize({
        print: (l) => { try { out.push((JSON.parse(l).phonemes || []).join("")); } catch (e) { out.push(""); } },
        printErr: () => {},
        locateFile: (u) => (u.endsWith(".wasm") ? FON + ".wasm" : u.endsWith(".data") ? FON + ".data" : u),
      });
      m.callMain(["-l", "pt-br", "--input", JSON.stringify(frases.map((t) => ({ text: t }))), "--espeak_data", "/espeak-ng-data"]);
      setTimeout(() => ok(out), 0);
    } catch (e) { ruim(e); }
  });
}

async function falar(m) {
  const meu = ++atual;
  try {
    await carregar();
    if (meu !== atual) return;
    let fon = await fonemas(m.frases);
    if (fon.length !== m.frases.length) { fon = []; for (const f of m.frases) fon.push((await fonemas([f]))[0] || ""); }
    for (let i = 0; i < m.frases.length; i++) {
      if (meu !== atual) return;
      let ph = String(fon[i] || "").replace(/ʲ/g, "j").trim();
      if (!ph) continue;
      if (!/[.!?…,;:]$/.test(ph)) ph += (m.frases[i].match(/[.!?…]$/) || ["."])[0];
      const t0 = performance.now();
      const { input_ids } = tts.tokenizer(ph, { truncation: true });
      const a = await tts.generate_from_ids(input_ids, { voice: m.voz, speed: m.vel || 1 });
      if (meu !== atual) return;
      const pcm = new Float32Array(a.audio);
      postMessage({ t: "audio", id: m.id, i, pcm, taxa: a.sampling_rate || 24000, ms: Math.round(performance.now() - t0) }, [pcm.buffer]);
    }
    postMessage({ t: "fim", id: m.id });
  } catch (e) {
    postMessage({ t: "erro", id: m.id, erro: String((e && e.message) || e).slice(0, 200) });
  }
}

self.onmessage = (ev) => {
  const m = ev.data || {};
  if (m.t === "carregar") carregar().catch((e) => postMessage({ t: "erro", id: 0, erro: String((e && e.message) || e).slice(0, 200) }));
  else if (m.t === "falar") falar(m);
  else if (m.t === "parar") atual++;
};
