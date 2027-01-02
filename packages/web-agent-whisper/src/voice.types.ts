import type { SessionPreferences, ToolOutcome } from "@cuatoi/web-agent-core";
import type { AudioPlayer, StopReason } from "./kokoro.types.js";
import type { VoiceContext, VoiceEngine, VoiceModel, VoiceRuntime } from "./runtime.types.js";
import type { PageManifest } from "./speech.types.js";
import type { ActiveSpeaker, AgentVoiceErrorInfo, SpeechSynthesisLike, SpeechVoiceLike, SpeechUtteranceLike } from "./types.js";

/** The result of waiting for a voice load beside the stop gate. */
export type VoiceLoadEnd = { kind: "ok" } | { kind: "failed" } | { kind: "stop"; reason: StopReason };

/** One piece of work or a stop while a sentence is being made. */
export type VoiceWait =
  | { kind: "piece"; piece: VoicePiece }
  | { kind: "error"; error: unknown }
  | { kind: "stop"; reason: StopReason }
  | { kind: "timeout" };

/** The stop gate of one `say` call: an AbortSignal, the stop reason, and the active speaker. */
export interface SpeechGate {
  readonly sessionId: string;
  readonly signal: AbortSignal;
  readonly stopped: Promise<StopReason>;
  /** The reason of a stop, or undefined while running. */
  reason(): StopReason | undefined;
  /** Stops the call now with `reason`. Safe to call twice. */
  stop(reason: StopReason): void;
  /** Releases the gate after the call ends. Safe to call twice. */
  close(): void;
  /** Called at once when the gate stops, with the reason. Returns an unsubscribe function. */
  onStop(listener: (reason: StopReason) => void): () => void;
}

export interface VoiceSelectorOptions {
  /** Absolute folder of `models.json`, ending in "/". */
  modelUrl: string;
  language: string | undefined;
  languages?: string[];
  runtimes: VoiceRuntime[];
  /** `<modelUrl>models.json`. A test may answer at once instead of with a Promise. */
  readManifest: (modelUrl: string) => PageManifest | null | Promise<PageManifest | null>;
  documentLang: () => string;
  /** False for a model the host turned off, such as Kokoro with `kokoro: false`. */
  accept: (model: VoiceModel) => boolean;
  /** What the runtime gets for this model. */
  context: (model: VoiceModel) => VoiceContext;
}

/** Which voice speaks and in which language, and the language the user chose in this chat. */
export interface VoiceSelector {
  read(): Promise<void>;
  /** True after the one read of models.json finished (even if missing or invalid). */
  isRead(): boolean;
  attach(prefs: SessionPreferences): void;
  /** The voice models the page can use, in the order of models.json. */
  models(): VoiceModel[];
  /** The languages of the menu: 2 or more, else [] (no badge and no menu). */
  languages(): string[];
  /** The voice language of the active chat. */
  current(): string | undefined;
  /** The language the user chose in this chat, or undefined when the user chose none. */
  chosen(): string | undefined;
  /** Saves the user's choice in the active chat. */
  set(code: string): void;
  /** The voice model of the active chat's language; null when there is none. */
  model(): VoiceModel | null;
  modelById(id: string): VoiceModel | undefined;
  contextOf(model: VoiceModel): VoiceContext;
  runtimeOf(model: VoiceModel): VoiceRuntime | undefined;
}

export type VoiceLoadState = "idle" | "loading" | "ready" | "failed";

/** One voice model on the page: its engine, its load state and its place in the cache. */
export interface VoiceRecord {
  model: VoiceModel;
  engine: VoiceEngine;
  state: VoiceLoadState;
  percent: number;
  attempt: number;
  reported: number;
  lastUsed: number;
  /** The voice is speaking now: a speaking voice is never replaced or disposed by the cache. */
  speaking: boolean;
  /** A running `say` waits for this voice (its load or its speech): it is in use and not replaced. */
  inUse: boolean;
  /** The cache disposed this voice. A late load result or failure is ignored, not reported. */
  disposed: boolean;
  loading: Promise<void> | null;
}

export interface VoiceCacheDeps {
  context: (model: VoiceModel) => VoiceContext;
  runtimeOf: (model: VoiceModel) => VoiceRuntime | undefined;
  player(): AudioPlayer;
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(id: ReturnType<typeof setTimeout>): void;
  rate: number;
  onError?: (info: AgentVoiceErrorInfo) => void;
  /** The progress or state of a voice changed. */
  onChange(record: VoiceRecord): void;
}

export interface VoicePiece {
  samples: Float32Array;
  sampleRate: number;
}

export interface VoiceCache {
  /** The record of a model, made on the first call. Evicts a voice that is not speaking before a third loads. */
  acquire(model: VoiceModel): VoiceRecord;
  /** The record of a model id, or undefined when it was never made. */
  get(id: string): VoiceRecord | undefined;
  /** Marks the record used now: the one unused longest goes first. */
  touch(record: VoiceRecord): void;
  /** Loads the record and reports progress; shares a running load. A failed load rejects.
   *  `restart`: start a new attempt when an earlier one failed (the off-and-on retry). */
  load(record: VoiceRecord, restart?: boolean): Promise<void>;
  /** Speaks the text with the record's engine, piece by piece, inside the gate. */
  speak(record: VoiceRecord, text: string, language: string, gate: SpeechGate): Promise<ToolOutcome>;
  /** Disposes every engine of this voice. An engine another voice on the page shares stays up. */
  dispose(): void;
}

export interface SystemVoiceDeps {
  getSynthesis(): SpeechSynthesisLike | null;
  createUtterance(text: string): SpeechUtteranceLike;
  setTimeout(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout(id: ReturnType<typeof setTimeout>): void;
  rate: number;
  pitch: number;
  sentenceTimeoutMs: number;
  /** The `voice` option: an exact system voice name. An unknown name warns once. */
  voice?: string;
  /** The language the system voice speaks when no voice model is chosen. */
  language: () => string;
  isOn(sessionId: string): boolean;
  /** Loudness of the system voice, 0 to 1, read for each sentence. */
  volume: () => number;
  onError?: (info: AgentVoiceErrorInfo) => void;
  onChange(): void;
}

export interface SystemVoice {
  synthesis(): SpeechSynthesisLike | null;
  /** A local system voice whose language matches `language` (the same tag, then the primary language), or null. */
  pick(language: string): SpeechVoiceLike | null;
  /** Resolves when the voice list is there, after 5 s, or on abort. */
  wait(signal: AbortSignal): Promise<void>;
  /** The system voice, sentence by sentence, inside the gate. */
  speak(voice: SpeechVoiceLike, text: string, gate: SpeechGate, language: string): Promise<ToolOutcome>;
}

/** What the say tool needs from the voice. */
export interface SayDeps {
  selector: VoiceSelector;
  voices: VoiceCache;
  system: SystemVoice;
  maxChars: number;
  /** The language of the system voice when no voice model is chosen: `lang`, the document, then "en-US". */
  systemLanguage: () => string;
  isOn(sessionId: string): boolean;
  active(): string;
  setActive(speaker: ActiveSpeaker | null): void;
  /** True while Live runs with instructions and the voice is on for the active chat. */
  liveReminder(): boolean;
  setTimeout?(fn: () => void, ms: number): ReturnType<typeof setTimeout>;
  clearTimeout?(id: ReturnType<typeof setTimeout>): void;
}

/** The volume of each chat: in memory per chat, saved in the session preferences
 *  when the user ends the change. Mirrors `createVoiceState`. */
export interface VoiceVolume {
  active(): string;
  /** The loudness of the active chat, 0-100. */
  current(): number;
  /** Applies `value` in the active chat now. `done` true saves it. */
  set(value: number, done: boolean): void;
  attach(prefs: SessionPreferences): void;
  open(sessionId: string): void;
}
