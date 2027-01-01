import type { SessionPreferences } from "@cuatoi/web-agent-core";

/** On or off for each chat: the user's choice, and the time that Live holds the voice on. */
export interface VoiceState {
  /** The chat that the panel shows; "" before the first one. */
  active(): string;
  /** The choice, or the default. Always true while Live holds the voice. */
  isOn(sessionId: string): boolean;
  /** A choice of the user or the host. It is saved with the chat and ends a hold. */
  choose(sessionId: string, on: boolean): void;
  /** Turns the voice on without a choice. Nothing is saved. */
  hold(sessionId: string): void;
  release(sessionId: string): void;
  attach(prefs: SessionPreferences): void;
  /** Another chat is active: read its choice, or save one that was waiting for it. */
  open(sessionId: string): void;
}
