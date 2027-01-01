import "@cuatoi/web-agent-lit";
import { agentVoice, liveMode, whisperDictation } from "../dist/index.js";

const q = new URLSearchParams(location.search);
if (q.get("theme")) document.documentElement.dataset.theme = q.get("theme");
const errors = [];
const voiceErrors = [];
const labels = q.get("labels") === "fr" ? { dictate: "Dicter", stop: "Arrêter la dictée", listening: "Écoute..." } : undefined;
// Kokoro is on by default; ?kokoro=0 uses the system voice only. ?kokoro-base=/x/ and
// ?kokoro-voice=af_bella pass the options.
function kokoroOption() {
  if (q.get("kokoro") === "0") return { kokoro: false };
  const o = {};
  if (q.get("kokoro-base")) o.baseUrl = q.get("kokoro-base");
  if (q.get("kokoro-voice")) o.voice = q.get("kokoro-voice");
  return Object.keys(o).length ? { kokoro: o } : {};
}

// ?tap=1 keeps every buffer the page plays, with its start and end time, for the live proof.
if (q.get("tap") === "1") {
  window.__played = [];
  const start = AudioBufferSourceNode.prototype.start;
  AudioBufferSourceNode.prototype.start = function (...args) {
    const rec = { at: performance.now(), end: 0, rate: this.buffer.sampleRate, samples: this.buffer.getChannelData(0).slice() };
    window.__played.push(rec);
    this.addEventListener("ended", () => { rec.end = performance.now(); });
    return start.apply(this, args);
  };
}

const voice = agentVoice({
  ...(q.get("default-on") === "1" ? { defaultOn: true } : {}),
  ...(q.get("lang") ? { lang: q.get("lang") } : {}),
  ...(q.get("voice") ? { voice: q.get("voice") } : {}),
  ...kokoroOption(),
  onError: (e) => { voiceErrors.push(e); window.__voiceErrors = voiceErrors; },
});
const panel = document.createElement("agent-chat-panel");
panel.type = "mock";
panel.model = "mock";
panel.imageInput = false;
const dictation = whisperDictation({
  ...(q.get("max") ? { maxSeconds: Number(q.get("max")) } : {}),
  ...(q.get("base") ? { baseUrl: q.get("base") } : {}),
  ...(labels ? { labels } : {}),
  onError: (e) => { errors.push(e); window.__dictationErrors = errors; },
});
const liveOptions = q.get("idle") ? { idleTimeoutMs: Number(q.get("idle")) } : {};
const live = q.get("live") === "1" ? liveMode({ dictation, voice, ...liveOptions }) : null;
panel.attachmentProviders = live ? [dictation, voice.toggle, live] : [dictation, voice.toggle];
panel.tools = [voice.sayTool];
if (q.get("noplugin") === "1") panel.attachmentProviders = [];
window.__dictationErrors = errors;
window.__voiceErrors = voiceErrors;
window.__voice = voice;
document.getElementById("app").appendChild(panel);

// ?panels=2: a second panel with its own providers, for the "two panels" check.
if (q.get("panels") === "2") {
  const voice2 = agentVoice({ ...kokoroOption() });
  const dictation2 = whisperDictation({ ...(q.get("base") ? { baseUrl: q.get("base") } : {}) });
  const panel2 = document.createElement("agent-chat-panel");
  panel2.type = "mock";
  panel2.model = "mock";
  panel2.imageInput = false;
  panel2.attachmentProviders = live ? [dictation2, voice2.toggle, liveMode({ dictation: dictation2, voice: voice2, ...liveOptions })] : [dictation2, voice2.toggle];
  panel2.tools = [voice2.sayTool];
  panel2.id = "panel-2";
  window.__voice2 = voice2;
  document.getElementById("app").appendChild(panel2);
}
