import "@cuatoi/web-agent-lit";
import { whisperDictation } from "../dist/index.js";

const q = new URLSearchParams(location.search);
if (q.get("theme")) document.documentElement.dataset.theme = q.get("theme");
const errors = [];
const labels = q.get("labels") === "fr" ? { dictate: "Dicter", stop: "Arrêter la dictée", listening: "Écoute..." } : undefined;
const panel = document.createElement("agent-chat-panel");
panel.type = "mock";
panel.model = "mock";
panel.imageInput = false;
panel.attachmentProviders = [whisperDictation({
  ...(q.get("max") ? { maxSeconds: Number(q.get("max")) } : {}),
  ...(q.get("base") ? { baseUrl: q.get("base") } : {}),
  ...(labels ? { labels } : {}),
  onError: (e) => { errors.push(e); window.__dictationErrors = errors; },
})];
if (q.get("noplugin") === "1") panel.attachmentProviders = [];
window.__dictationErrors = errors;
document.getElementById("app").appendChild(panel);
