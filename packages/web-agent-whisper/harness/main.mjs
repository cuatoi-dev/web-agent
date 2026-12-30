import "@cuatoi/web-agent-lit";
import { agentVoice, whisperDictation } from "../dist/index.js";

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
panel.attachmentProviders = [whisperDictation({
  ...(q.get("max") ? { maxSeconds: Number(q.get("max")) } : {}),
  ...(q.get("base") ? { baseUrl: q.get("base") } : {}),
  ...(labels ? { labels } : {}),
  onError: (e) => { errors.push(e); window.__dictationErrors = errors; },
}), voice.toggle];
panel.tools = [voice.sayTool];
if (q.get("noplugin") === "1") panel.attachmentProviders = [];
window.__dictationErrors = errors;
window.__voiceErrors = voiceErrors;
window.__voice = voice;
document.getElementById("app").appendChild(panel);
