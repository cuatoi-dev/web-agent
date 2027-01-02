// gallery-demos-context-menu.ts — a small test provider for the context menu, the
// badge and the preferences of composer buttons. The sessions are real and stay
// in their own IndexedDB database. No model is called.

import type { AttachmentProvider, SessionPreferences } from "@cuatoi/web-agent-lit";
import { agentVoice, liveMode, whisperDictation } from "@cuatoi/web-agent-whisper";
import { kittenRuntime } from "@cuatoi/web-agent-whisper/kitten";

const LANGUAGES = [
  { id: "en", label: "English", badge: "EN" },
  { id: "vi", label: "Vietnamese", badge: "VI" },
  { id: "zh", label: "Chinese", badge: "中" },
];

/** Adds a language menu and a badge to `base`. The choice is saved with the chat. */
function withLanguages(base: AttachmentProvider, key: string): AttachmentProvider {
  const listeners = new Set<() => void>();
  let prefs: SessionPreferences | undefined;
  const current = () => LANGUAGES.find((l) => l.id === prefs?.get(key));
  return {
    ...base,
    view: () => ({ ...base.view?.(), badge: current()?.badge, badgeLabel: current()?.label }),
    subscribe(listener) {
      listeners.add(listener);
      const unsubscribe = base.subscribe?.(listener);
      return () => {
        listeners.delete(listener);
        unsubscribe?.();
      };
    },
    attachPreferences(p) {
      prefs = p;
      base.attachPreferences?.(p);
    },
    contextChoices: () => LANGUAGES.map((l) => ({ ...l, checked: l === current() })),
    pickContext(id) {
      prefs?.set(key, id);
      for (const listener of listeners) listener();
    },
  };
}

export function mountContextMenuDemo(host: HTMLElement): void {
  const baseUrl = "web-agent-whisper/";
  const dictation = whisperDictation({ baseUrl });
  // cat-store copies no Kokoro files any more, so the demo speaks with Kitten.
  const voice = agentVoice({ baseUrl, runtimes: [kittenRuntime()] });
  const plain: AttachmentProvider = {
    id: "demo-language",
    label: "Language test",
    icon: "edit",
    pick: () => {},
    hasPending: () => false,
    onUserPrompt: () => undefined,
  };

  const panel = document.createElement("agent-chat-panel");
  panel.appContext = { appName: "Cat Store" };
  panel.config = { persist: true, sessionNamespace: "context-menu-demo", model: "mock-model" };
  panel.type = "mock";
  panel.attachmentProviders = [
    withLanguages(plain, "demo.language"),
    dictation,
    voice.toggle,
    withLanguages(liveMode({ dictation, voice }), "demo.live-language"),
  ];
  panel.style.cssText = "display:block;height:100vh";
  host.style.cssText = "margin:0;background:var(--wa-background-color)";
  host.appendChild(panel);
}
