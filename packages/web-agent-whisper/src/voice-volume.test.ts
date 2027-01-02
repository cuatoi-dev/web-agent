import { describe, expect, it } from "vitest";
import { createVoiceVolume, VOICE_VOLUME_KEY, volumeValue } from "./voice-volume.js";
import type { SessionPreferences } from "@cuatoi/web-agent-core";

function prefsOf(store: Map<string, unknown>, chat = "A"): SessionPreferences {
  return { get: (k) => (chat === "A" ? store.get(k) : undefined), set: (k, v) => void store.set(k, v) };
}

describe("createVoiceVolume", () => {
  it("V1 a value is a step of 5 in 0..100; anything else is the default", () => {
    expect([volumeValue(0, 100), volumeValue(100, 100), volumeValue(48, 100), volumeValue(52, 100), volumeValue(120, 100), volumeValue(-5, 100)]).toEqual([0, 100, 50, 50, 100, 0]);
    expect([volumeValue(undefined, 80), volumeValue("loud", 80), volumeValue(NaN, 80), volumeValue(Infinity, 80)]).toEqual([80, 80, 80, 80]);
  });

  it("V2 a change is in memory at once and saved only when it ends; a drag saves once", () => {
    const store = new Map<string, unknown>();
    const writes: unknown[] = [];
    const prefs: SessionPreferences = { get: (k) => store.get(k), set: (k, v) => { writes.push(v); store.set(k, v); } };
    const v = createVoiceVolume(100);
    v.attach(prefs);
    v.open("A");
    expect(v.current()).toBe(100);
    for (const n of [95, 90, 85]) v.set(n, false);
    expect(v.current()).toBe(85);
    expect(writes).toEqual([]);
    v.set(85, true);
    expect(writes).toEqual([85]);
    expect(store.get(VOICE_VOLUME_KEY)).toBe(85);
  });

  it("V3 each chat keeps its own volume, a new chat uses the default, and a saved value survives a reload", () => {
    const store = new Map<string, unknown>([["voice.volume", 40]]);
    const v = createVoiceVolume(100);
    v.attach(prefsOf(store));
    v.open("A");
    expect(v.current()).toBe(40);
    v.set(65, true);
    // another chat: the stored map is per chat, so this prefs returns nothing for B
    v.attach({ get: () => undefined, set: () => undefined });
    v.open("B");
    expect(v.current()).toBe(100);
  });

  it("V4 a change made before the chat settles is saved when that chat opens again", () => {
    const store = new Map<string, unknown>();
    const writes: unknown[] = [];
    const prefs: SessionPreferences = { get: (k) => store.get(k), set: (k, v) => { writes.push(v); store.set(k, v); } };
    const v = createVoiceVolume(100);
    v.attach(prefs);
    v.open("A");
    v.set(70, false); // the chat changes before the drag or the wheel settle ends
    v.open("B");
    expect(v.current()).toBe(100);
    expect(writes).toEqual([]);
    v.open("A");
    expect(writes).toEqual([70]);
    expect(v.current()).toBe(70);
  });
});
