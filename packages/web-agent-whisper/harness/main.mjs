import { setMockScript } from "@cuatoi/web-agent-lit";
import { agentVoice, liveMode, whisperDictation } from "../dist/index.js";
import { tinyasrRuntime } from "../dist/tinyasr/index.js";
import { kittenRuntime } from "../dist/kitten/index.js";
import { kokoroRuntime } from "../dist/kokoro.js";
import { pocketRuntime } from "../dist/pocket/index.js";

const q = new URLSearchParams(location.search);
if (q.get("theme")) document.documentElement.dataset.theme = q.get("theme");
const errors = [];
const voiceErrors = [];
const labels = q.get("labels") === "fr" ? { dictate: "Dicter", stop: "Arrêter la dictée", listening: "Écoute..." } : undefined;
// Kitten is the default voice. ?kitten=0 passes no kittenRuntime(), ?kokoro=1 adds kokoroRuntime(),
// ?kokoro=0 keeps Kokoro off even then (kokoro: false). ?kokoro-base=/x/ and ?kokoro-voice=af_bella pass
// the Kokoro options. ?voice-languages=vi,en, ?voice-lang=vi, ?voice-speaker=danny, ?voice-base=/x/ and
// ?language-prompt=<text> pass the voice options. With no runtime the console names it (the hint line).
function voiceOption() {
  const runtimes = [];
  if (q.get("kitten") !== "0") runtimes.push(kittenRuntime());
  if (q.get("pocket") !== "0" && q.get("testvoices") !== "1") runtimes.push(pocketRuntime());
  if (q.get("kokoro") === "1" && q.get("kokoro-runtime") !== "0") runtimes.push(kokoroRuntime());
  if (q.get("testvoices") === "1") {
    window.__made = window.__made || [];
    runtimes.push({
      id: "pocket",
      createVoice: (model) => ({
        load: async () => {},
        make: async (sentence, { signal } = {}) => {
          window.__made.push([model.id, sentence]);
          const delay = Number(window.__makeDelayMs || 0);
          if (delay > 0) {
            await new Promise((resolve, reject) => {
              const t = setTimeout(resolve, delay);
              signal?.addEventListener("abort", () => { clearTimeout(t); reject(new Error("aborted")); }, { once: true });
            });
          }
          const n = Number(window.__makeSamples || 2400);
          return { samples: new Float32Array(n), sampleRate: 24000 };
        },
        dispose() {},
      }),
    });
  }
  const o = { runtimes };
  if (q.get("kokoro") === "0") o.kokoro = false;
  const kokoro = {};
  if (q.get("kokoro-base")) kokoro.baseUrl = q.get("kokoro-base");
  if (q.get("kokoro-voice")) kokoro.voice = q.get("kokoro-voice");
  if (Object.keys(kokoro).length) o.kokoro = { ...kokoro };
  if (q.get("voice-languages")) o.languages = q.get("voice-languages").split(",");
  if (q.get("voice-lang")) o.language = q.get("voice-lang");
  if (q.get("voice-speaker")) o.voices = { "kitten-nano-en": { speaker: q.get("voice-speaker") } };
  if (q.get("pocket-vi-speaker")) o.voices = { ...(o.voices ?? {}), "pocket-vi": { speaker: q.get("pocket-vi-speaker") } };
  if (q.get("pocket-zh-speaker")) o.voices = { ...(o.voices ?? {}), "pocket-zh": { speaker: q.get("pocket-zh-speaker") } };
  if (q.get("voice-base")) o.baseUrl = q.get("voice-base");
  if (q.get("language-prompt") !== null) o.languagePrompt = q.get("language-prompt");
  return o;
}
// TinyASR is on; ?tinyasr=0 passes no tinyasrRuntime(). ?words=pounds,pence, ?dictation-lang=vi and ?languages=en,vi pass the options.
function speechOptions() {
  return {
    ...(q.get("tinyasr") === "0" ? {} : { runtimes: [tinyasrRuntime()] }),
    ...(q.get("words") ? { words: q.get("words").split(",") } : {}),
    ...(q.get("dictation-lang") ? { language: q.get("dictation-lang") } : {}),
    // The menu offers English, Chinese and Vietnamese. ?languages=all offers every language of models.json.
    ...(q.get("languages") === "all" ? {} : { languages: q.get("languages") ? q.get("languages").split(",") : ["en", "zh", "vi"] }),
  };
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
  ...voiceOption(),
  onError: (e) => { voiceErrors.push(e); window.__voiceErrors = voiceErrors; },
});
const panel = document.createElement("agent-chat-panel");
panel.type = "mock";
panel.model = "mock";
panel.imageInput = false;
// The browser-tier seam (kokoro-harness.mock.spec.ts): a scripted model, and ?agent-name=Whiskers.
if (window.__WA_MOCK_SCRIPT__) setMockScript(window.__WA_MOCK_SCRIPT__);
if (q.get("agent-name")) {
  panel.agentName = q.get("agent-name");
  panel.agentShortName = q.get("agent-name"); // the say line uses the short name
}
// ?persist=1 keeps the chats in the browser, for the reload check.
if (q.get("persist") === "1") panel.config = { persist: true, sessionNamespace: "whisper-harness" };
const dictation = whisperDictation({
  ...(q.get("max") ? { maxSeconds: Number(q.get("max")) } : {}),
  ...(q.get("base") ? { baseUrl: q.get("base") } : {}),
  ...(labels ? { labels } : {}),
  ...speechOptions(),
  onError: (e) => { errors.push(e); window.__dictationErrors = errors; },
});
const liveOptions = q.get("idle") ? { idleTimeoutMs: Number(q.get("idle")) } : {};
const live = q.get("live") === "1" ? liveMode({ dictation, voice, ...liveOptions }) : null;
panel.attachmentProviders = live ? [dictation, voice.toggle, live] : [dictation, voice.toggle];
// The say tool with `model` comes from the provider, after one read of models.json.
panel.toolProviders = [voice.toolProvider];
panel.tools = [];
if (q.get("noplugin") === "1") panel.attachmentProviders = [];
window.__dictationErrors = errors;
window.__voiceErrors = voiceErrors;
window.__voice = voice;
document.getElementById("app").appendChild(panel);

// ?panels=2: a second panel with its own providers, for the "two panels" check.
if (q.get("panels") === "2") {
  const voice2 = agentVoice({ ...voiceOption() });
  const dictation2 = whisperDictation({ ...(q.get("base") ? { baseUrl: q.get("base") } : {}), ...speechOptions() });
  const panel2 = document.createElement("agent-chat-panel");
  panel2.type = "mock";
  panel2.model = "mock";
  panel2.imageInput = false;
  panel2.attachmentProviders = live ? [dictation2, voice2.toggle, liveMode({ dictation: dictation2, voice: voice2, ...liveOptions })] : [dictation2, voice2.toggle];
  panel2.toolProviders = [voice2.toolProvider];
  panel2.tools = [];
  panel2.id = "panel-2";
  window.__voice2 = voice2;
  document.getElementById("app").appendChild(panel2);
}
