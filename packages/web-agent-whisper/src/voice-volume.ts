import type { SessionPreferences } from "@cuatoi/web-agent-core";
import type { VoiceVolume } from "./voice.types.js";

/** The key of the voice volume in the chat's preferences. */
export const VOICE_VOLUME_KEY = "voice.volume";
/** The range of the volume, in percent. */
export const VOICE_VOLUME_MIN = 0;
export const VOICE_VOLUME_MAX = 100;
export const VOICE_VOLUME_STEP = 5;

/** A value as a whole step of 5 in 0..100. `fallback` for anything that is not a number. */
export function volumeValue(value: unknown, fallback: number): number {
  const n = typeof value === "number" && Number.isFinite(value) ? value : fallback;
  const clamped = Math.min(VOICE_VOLUME_MAX, Math.max(VOICE_VOLUME_MIN, n));
  return Math.round(clamped / VOICE_VOLUME_STEP) * VOICE_VOLUME_STEP;
}

export function createVoiceVolume(defaultVolume: number): VoiceVolume {
  const known = new Map<string, number>(); // the values this page has seen, per chat
  const unsaved = new Set<string>(); // chats whose last change waits to be saved
  let prefs: SessionPreferences | null = null;
  let active = "";

  return {
    active: () => active,
    current: () => known.get(active) ?? defaultVolume,
    set(value, done) {
      const v = volumeValue(value, defaultVolume);
      known.set(active, v);
      if (done) {
        unsaved.delete(active);
        prefs?.set(VOICE_VOLUME_KEY, v);
      } else {
        unsaved.add(active); // the chat may change before the change ends
      }
    },
    attach(p) {
      prefs = p;
    },
    open(sessionId) {
      // What happened before the first chat belongs to this chat, as in voice-state.ts.
      const early = active === "" ? known.get("") : undefined;
      if (active === "") known.delete("");
      active = sessionId;
      if (early !== undefined) {
        known.set(sessionId, early);
        return;
      }
      if (unsaved.delete(sessionId)) {
        prefs?.set(VOICE_VOLUME_KEY, known.get(sessionId));
        return;
      }
      known.set(sessionId, volumeValue(prefs?.get(VOICE_VOLUME_KEY), defaultVolume));
    },
  };
}
