import "@cuatoi/web-agent-lit";
import { agentVoice, liveMode, whisperDictation } from "../dist/index.js";

const q = new URLSearchParams(location.search);
if (q.get("theme")) document.documentElement.dataset.theme = q.get("theme");
const errors = [];
const voiceErrors = [];
const labels = q.get("labels") === "fr" ? { dictate: "Dicter", stop: "Arrêter la dictée", listening: "Écoute..." } : undefined;
const voice = agentVoice({
  ...(q.get("default-on") === "1" ? { defaultOn: true } : {}),
  ...(q.get("lang") ? { lang: q.get("lang") } : {}),
  ...(q.get("voice") ? { voice: q.get("voice") } : {}),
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

// ?live=1&panels=2: a second panel with its own providers, for the "two panels" check.
if (live && q.get("panels") === "2") {
  const voice2 = agentVoice({});
  const dictation2 = whisperDictation({ ...(q.get("base") ? { baseUrl: q.get("base") } : {}) });
  const panel2 = document.createElement("agent-chat-panel");
  panel2.type = "mock";
  panel2.model = "mock";
  panel2.imageInput = false;
  panel2.attachmentProviders = [dictation2, voice2.toggle, liveMode({ dictation: dictation2, voice: voice2, ...liveOptions })];
  panel2.tools = [voice2.sayTool];
  panel2.id = "panel-2";
  document.getElementById("app").appendChild(panel2);
}
