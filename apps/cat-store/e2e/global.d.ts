export {};

/** Counter installed by `installDescribeCounter()` in e2e/helpers.ts to gate
 *  on the agent's describe fetches. */
interface DescribeCounter {
  issued: number;
  inFlight: number;
}

declare global {
  interface Window {
    __WA_E2E_DESCRIBE__?: DescribeCounter;
    /** The `messages` array the mock LLM's next call received, captured by
     *  genui-tool.mock.spec.ts to assert on the real image part the loop
     *  appends. The mock script itself is untyped (`opts: any`), so the
     *  captured value stays unknown[] rather than pretending to a shape the
     *  test does not check at this boundary. */
    __WA_GENUI_NEXT_CALL_MESSAGES__?: unknown[];
    /** The pending confirm-scrim decision promise; fenced-ui.mock.spec.ts
     *  reads the resolved boolean without touching a member. */
    __scrim?: unknown;
    /** Toast messages captured off the `agent-toast` DOM event. */
    __toasts?: string[];
    /** True when the panel had a host `notify` callback at probe time. */
    __hadNotify?: boolean;
    /** `snapshot_page` tool-result text captured by the shadow-host mock
     *  script in fenced-ui.mock.spec.ts. */
    __SHADOW_HOST_SNAPSHOT__?: string;
    /** `click` tool-result text for the block-tier refusal, same script. */
    __SHADOW_HOST_BLOCK_RESULT__?: string;
    /** create-skill-no-owner.mock.spec.ts: the create_skill
     *  input_schema from the first model call's tool list. */
    __CAT_CREATE_SKILL_SCHEMA__?: Record<string, unknown> | null;
    /** attach-folder.mock.spec.ts and memory-loader.mock.spec.ts: the text of
     *  every user message the model received, in order. */
    __USER_TEXTS__?: string[];
    /** memory-skills.mock.spec.ts: the system prompt of every model call, in
     *  order. */
    __SYSTEM_PROMPTS__?: string[];
    /** vfs-backend-search.demo.spec.ts: backend call counters for the /kb mount. */
    __kbCalls?: { search: number; get: number; list: number };
    /** agent-voice.mock.spec.ts: fake Web Speech synthesis controller. */
    __WA_FAKE_SPEECH__?: {
      setVoices(voices: Array<{ name: string; lang: string; localService: boolean }>): void;
      endCurrent(): void;
      hasCurrent(): boolean;
      spoken: Array<{ text: string; lang: string; rate: number; pitch: number; voiceName: string | null }>;
      cancels: number;
    };
    /** live-mode.mock.spec.ts: every audio track getUserMedia returned, in order. */
    __WA_LIVE_TRACKS__?: MediaStreamTrack[];
    /** live-mode.mock.spec.ts: true makes the wrapped getUserMedia reject with NotAllowedError. */
    __WA_DENY_MIC__?: boolean;
    /** live-mode.mock.spec.ts: callbacks of the held mock-response timers. */
    __WA_HELD_TIMERS__?: Array<() => void>;
    /** live-mode.mock.spec.ts: after this is true the mock LLM answers at once. */
    __WA_LIVE_RELEASED__?: boolean;
    /** live-mode.mock.spec.ts: messages of every model call the mock LLM received. */
    __WA_LIVE_REQS__?: Array<Array<{ role: string; text: string }>>;
    /** kokoro-harness.mock.spec.ts: the Web Audio buffers the page played, in order. */
    __WA_KOKORO_PLAYED__?: Array<{
      sampleRate: number;
      samples: number[];
      at: number;
      endedAt: number | null;
      stoppedAt: number | null;
    }>;
  }
}
