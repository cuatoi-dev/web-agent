import { z } from "zod";
import type { CustomToolDef, ToolContext, ToolOutcome, ToolProvider } from "@cuatoi/web-agent-core";
import type { VoiceModel } from "./runtime.types.js";
import { englishName } from "./voice-prompt.js";
import type { SpeechGate, SayDeps, VoiceLoadEnd, VoiceRecord } from "./voice.types.js";
import { createSpeechGate } from "./voice-gate.js";
import { enterSpeechQueue } from "./voice-queue.js";
import { createLiveReminder } from "./live-reminder.js";
import {
  SAY_DESCRIPTION, stopResult, STOPPED_TEXT, UNAVAILABLE_TEXT, unknownModelText, VOICE_OFF_TEXT,
} from "./voice-texts.js";

const SAY_INPUT_SCHEMA = z.object({ text: z.string() }).strict();

/** Maximum time the chat or `say` waits for `models.json`. A late read still updates the menu and next sentence. */
export const MANIFEST_WAIT_MS = 2000;

/** The `say` tool: the plain one, and the one `toolProvider` builds once `models.json` is read. */
export function createSay(deps: SayDeps): {
  plain: CustomToolDef;
  provider: ToolProvider;
} {
  /** The schema with `model`: only when there are 2 or more usable voices. `id: language` in the description. */
  function schemaWithModel(): z.ZodTypeAny {
    const models = deps.selector.models();
    if (models.length < 2) return SAY_INPUT_SCHEMA;
    const ids = models.map((m) => m.id) as [string, ...string[]];
    const list = models.map((m) => {
      const lang = englishName(m.languages[0] ?? "en");
      return m.id === "pocket-zh"
        ? `${m.id}: ${lang} (write names and terms in Chinese where a common Chinese word exists, and numbers in the usual Chinese way)`
        : `${m.id}: ${lang}`;
    }).join(", ");
    return z.object({
      text: z.string(),
      model: z.enum(ids).optional().describe(`Voice model. One of: ${list}.`),
    }).strict();
  }

  function makeDef(withModel: boolean): CustomToolDef {
    return {
      name: "say",
      description: SAY_DESCRIPTION,
      inputSchema: withModel ? schemaWithModel() : SAY_INPUT_SCHEMA,
      promptSnippet: SAY_DESCRIPTION,
      icon: "volume_up",
      phrase: (step, agent) => {
        const text = typeof step.input.text === "string" ? step.input.text : "";
        if (step.failed) {
          // "Reply in text." is an instruction for the model; the user sees only the cause.
          if (step.outcomeSummary === VOICE_OFF_TEXT) return `${agent} could not speak: the agent voice is off.`;
          return `${agent} could not speak: ${step.outcomeSummary}`;
        }
        return text ? `${agent} said: "${text}"` : `${agent} said something`;
      },
      inProgressPhrase: (agent, step) => {
        const raw = step ? step.input.text : undefined;
        const text = typeof raw === "string" ? raw : "";
        return text ? `${agent} is saying "${text}"` : `${agent} is speaking…`;
      },
      phraseWraps: () => true,
      execute: (input, ctx) => executeSay(input, ctx),
    };
  }

  /** Waits for the one read of models.json for at most MANIFEST_WAIT_MS. Does not cancel the read. */
  function waitManifest(signal?: AbortSignal): Promise<"ready" | "timeout" | "stop"> {
    if (deps.selector.isRead()) return Promise.resolve("ready");
    if (signal?.aborted) return Promise.resolve("stop");
    return new Promise<"ready" | "timeout" | "stop">((resolve) => {
      let done = false;
      const timer = deps.setTimeout
        ? deps.setTimeout(() => finish("timeout"), MANIFEST_WAIT_MS)
        : setTimeout(() => finish("timeout"), MANIFEST_WAIT_MS);
      const finish = (result: "ready" | "timeout" | "stop"): void => {
        if (done) return;
        done = true;
        if (deps.clearTimeout) deps.clearTimeout(timer);
        else clearTimeout(timer);
        signal?.removeEventListener("abort", onAbort);
        resolve(result);
      };
      const onAbort = (): void => finish("stop");
      signal?.addEventListener("abort", onAbort, { once: true });
      deps.selector.read().then(() => finish("ready"), () => finish("ready"));
    });
  }

  async function executeSay(input: Record<string, unknown>, ctx: ToolContext): Promise<ToolOutcome> {
    const t = (typeof input.text === "string" ? input.text : "").trim();
    if (t.length === 0 || t.length > deps.maxChars) {
      return { content: `Text must be 1-${deps.maxChars} characters.`, isError: true };
    }
    // Wait up to MANIFEST_WAIT_MS for models.json so a hanging file never blocks speech.
    if ((await waitManifest(ctx.signal)) === "stop") return { content: STOPPED_TEXT, isError: true };
    const sessionId = ctx.sessionId ?? deps.active();
    const requested = typeof input.model === "string" ? input.model : undefined;
    let model: VoiceModel | null;
    if (requested !== undefined) {
      const found = deps.selector.modelById(requested);
      if (!found) {
        return { content: unknownModelText(deps.selector.models().map((m) => m.id)), isError: true };
      }
      model = found; // this call only; the user's choice does not change
    } else {
      model = deps.selector.model();
    }
    if (!model) return await saySystem(t, sessionId, ctx.signal);
    if (!deps.isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
    const release = await enterSpeechQueue();
    try {
      if (ctx.signal.aborted) return { content: STOPPED_TEXT, isError: true };
      if (!deps.isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
      const gate = createSpeechGate(sessionId, ctx.signal, (speaker) => deps.setActive(speaker));
      try {
        return await sayVoice(model, t, gate);
      } finally {
        gate.close();
      }
    } finally {
      release();
    }
  }

  /** Today's path: the system voice, in the language of `systemLanguage()`. */
  async function saySystem(t: string, sessionId: string, signal: AbortSignal): Promise<ToolOutcome> {
    const language = deps.systemLanguage();
    await deps.system.wait(signal);
    const voice = deps.system.pick(language);
    if (!voice || !deps.system.synthesis()) return { content: UNAVAILABLE_TEXT, isError: true };
    if (!deps.isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
    const release = await enterSpeechQueue();
    try {
      if (signal.aborted) return { content: STOPPED_TEXT, isError: true };
      if (!deps.isOn(sessionId)) return { content: VOICE_OFF_TEXT, isError: true };
      const gate = createSpeechGate(sessionId, signal, (speaker) => deps.setActive(speaker));
      try {
        return await deps.system.speak(voice, t, gate, language);
      } finally {
        gate.close();
      }
    } finally {
      release();
    }
  }

  /** A voice model: its engine speaks. When it cannot load, the system voice of its language speaks. */
  async function sayVoice(model: VoiceModel, t: string, gate: SpeechGate): Promise<ToolOutcome> {
    const language = model.languages[0] ?? deps.selector.current() ?? deps.systemLanguage();
    let rec: VoiceRecord;
    try {
      rec = deps.voices.acquire(model);
    } catch {
      return await speakSystemFallback(language, t, gate);
    }
    deps.voices.touch(rec);
    rec.inUse = true; // a running `say` waits for this voice: it is not replaced while it loads or speaks
    try {
      if (rec.state !== "failed") {
        const loaded: VoiceLoadEnd = await Promise.race([
          deps.voices.load(rec).then((): VoiceLoadEnd => ({ kind: "ok" }), (): VoiceLoadEnd => ({ kind: "failed" })),
          gate.stopped.then((reason): VoiceLoadEnd => ({ kind: "stop", reason })),
        ]);
        const stopReason = loaded.kind === "stop" ? loaded.reason : gate.reason();
        if (stopReason !== undefined) return stopResult(stopReason);
        if (loaded.kind === "ok") return await deps.voices.speak(rec, t, language, gate);
      }
      // failed (and starting no new attempt here): the system voice whose language matches the model's
      return await speakSystemFallback(language, t, gate);
    } finally {
      rec.inUse = false;
    }
  }

  async function speakSystemFallback(language: string, t: string, gate: SpeechGate): Promise<ToolOutcome> {
    const waited = await Promise.race([
      deps.system.wait(gate.signal).then(() => null),
      gate.stopped,
    ]);
    if (waited) return stopResult(waited);
    const voice = deps.system.pick(language);
    if (!voice || !deps.system.synthesis()) return { content: UNAVAILABLE_TEXT, isError: true };
    return await deps.system.speak(voice, t, gate, language);
  }

  const plain = makeDef(false);
  const reminder = createLiveReminder(() => deps.liveReminder());
  const provider: ToolProvider = {
    name: "agent-voice",
    label: "Agent voice",
    required: false,
    load: async () => {
      await waitManifest();
      return [makeDef(true)];
    },
    hooks: {
      // A new user message starts a new count.
      onUserPrompt: () => {
        reminder.reset();
        return undefined;
      },
      onPostTool: (payload) => reminder.onPostTool(payload),
    },
  };
  return { plain, provider };
}
