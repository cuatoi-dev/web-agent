import type { SessionPreferences } from "@cuatoi/web-agent-core";
import type { VoiceState } from "./voice-state.types.js";

const ON_KEY = "agent-voice.on";

export function createVoiceState(defaultOn: boolean): VoiceState {
  const known = new Map<string, boolean>(); // the choices this page has seen, per chat
  const unsaved = new Set<string>(); // chats whose choice waits until the chat opens
  const held = new Set<string>(); // chats where Live keeps the voice on
  let prefs: SessionPreferences | null = null;
  let active = "";

  return {
    active: () => active,
    isOn: (sessionId) => held.has(sessionId) || (known.get(sessionId) ?? defaultOn),
    choose(sessionId, on) {
      held.delete(sessionId);
      known.set(sessionId, on);
      // `prefs` always means the active chat, so another chat has to wait.
      if (sessionId === active) prefs?.set(ON_KEY, on);
      else unsaved.add(sessionId);
    },
    hold: (sessionId) => void held.add(sessionId),
    release: (sessionId) => void held.delete(sessionId),
    attach(p) {
      prefs = p;
    },
    open(sessionId) {
      // What happened before the first chat belongs to this chat. Core has
      // already moved the saved value in the same way.
      const early = active === "" ? known.get("") : undefined;
      if (active === "") {
        known.delete("");
        if (held.delete("")) held.add(sessionId);
      }
      active = sessionId;
      const waited = unsaved.delete(sessionId);
      if (early !== undefined) {
        known.set(sessionId, early);
        return;
      }
      if (waited) {
        prefs?.set(ON_KEY, known.get(sessionId));
        return;
      }
      const stored = prefs?.get(ON_KEY);
      if (typeof stored === "boolean") known.set(sessionId, stored);
    },
  };
}
