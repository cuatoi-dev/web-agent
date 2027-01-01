import type { ToolOutcome } from "@cuatoi/web-agent-core";
import type { StopReason } from "./kokoro.types.js";

// The result text is written for the model. The chat shows a different line for it (see `phrase`).
export const VOICE_OFF_TEXT = "The user turned the agent voice off. Reply in text.";
export const VOICE_OFF_PHRASE = "the agent voice is off.";
export const UNAVAILABLE_TEXT = "Speech is not available on this computer.";
export const STOPPED_TEXT = "Stopped.";
export const TIMEOUT_TEXT = "Speech timed out.";
export const BLOCKED_TEXT = "Speech failed: audio is blocked.";
export const VOICE_LOAD_TEXT = "The natural voice could not load. The system voice speaks instead.";
export const SAY_DESCRIPTION =
  "Use say for short spoken updates to the user. It does not replace your written reply.";

/** The error of `say` for a `model` that is not one of the voices of `models.json`. */
export function unknownModelText(ids: readonly string[]): string {
  return `Unknown voice model. Use one of: ${ids.join(", ")}.`;
}

/** What a stopped `say` call returns: the voice off gives its own line, every other stop "Stopped.". */
export function stopResult(reason: StopReason): ToolOutcome {
  return { content: reason === "off" ? VOICE_OFF_TEXT : STOPPED_TEXT, isError: true };
}
