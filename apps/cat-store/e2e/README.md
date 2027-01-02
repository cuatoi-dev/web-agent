# cat-store e2e

Playwright end-to-end tests for the cat-store host app. Self-contained: helpers,
fixtures, and config live in this folder (`helpers.ts`, `fixtures/`, `../playwright.config.ts`).

## Suites
- `smoke.mock.spec.ts` — panel opens, basic chat reply.
- `functional.mock.spec.ts` — chat, agent tool-loop (snapshot/click/fill/select/wait_for),
  query_data/state, UI blocks + chart, add-to-cart + cart badge, mobile viewport.
- `image-ui.mock.spec.ts` and `image-interaction.mock.spec.ts` — attach/paste/drag,
  downscale-hint toast, transcript thumbnail, panel image overlay, and image turns.
- `voice-dictation.mock.spec.ts` — offline dictation using Chrome's fake
  microphone and `fixtures/voice-jfk.wav`: test 1 with Whisper (`models-json-route.ts`
  puts `whisper-base.en` first), tests 2 and 3 with TinyASR. The model files come from
  `copy-whisper-assets`, which downloads the TinyASR models, `whisper-base.en`, the
  voices and Silero VAD, or reads them from `WEB_AGENT_MODELS_DIR`. Copy them with
  `pnpm --filter @web-agent/cat-store copy-whisper-assets` (or `build`).
- `speech-below-path.mock.spec.ts` — serves the app below `/sub/cat-store/` through a
  small proxy and proves that TinyASR dictation and the Kitten voice ask only for
  addresses below that path.
- `kokoro-harness.mock.spec.ts` — the Kokoro voice on the web-agent-whisper harness
  page (port 10046), because cat-store no longer copies Kokoro. It skips with the
  `copy-assets` command when the harness folder lacks the Kokoro files.
- `voice-loading.mock.spec.ts` — with the voice off the page loads no eSpeak code, and
  a `models.json` that never answers does not block the chat.
- `agent-voice.mock.spec.ts` — agent voice wiring, speaker toggle states, and the
  six `say` scenarios using a fake `speechSynthesis` installed before page scripts run.
- `live-mode.mock.spec.ts` — the seven Live mode tests: idle speech to one message,
  two spoken messages queued behind a hand-typed one, hidden instructions in the
  request only, the stop paths with the speaker restored, a slow model load,
  microphone and model failures with Retry, and an offline check. It uses
  Whisper (`models-json-route.ts` puts `whisper-base.en` first) and the
  same `copy-whisper-assets` model files as `voice-dictation.mock.spec.ts`, and
  skips with a message that names `copy-assets` when they are missing.
- Additional `*.mock.spec.ts` files cover sessions, themes, charts, MCP/OpenAPI tools, and layout.

## Running
```bash
# Mock tier (default) — runs all mock e2e specs against local dev server.
pnpm --filter @web-agent/cat-store test:e2e

# Gallery capture — captures theme gallery screenshots on local dev server.
pnpm --filter @web-agent/cat-store test:e2e:gallery
```
Env switch: `E2E_ENV` (default `mock`; `local` uses `http://localhost:10030/`).

## Notes
- Playwright runs **serial** (`workers: 1`) with `retries: 0` (`../playwright.config.ts`).
- The composer is a **Material Web `<md-outlined-text-field>` (shadow DOM)** — the
  `sendChat` helper focuses the host and uses `keyboard.type` (not `.fill()`) so the
  Send button enables. Assistant replies are read from `.message-container.assistant .content`.

## Prompt-cache smoke (non-gating)

Anthropic prompt caching (system breakpoints A/B + one rolling history
breakpoint) is verified deterministically by the core unit suite
(`anthropic-provider.test.ts` — `cache_control` placement on the system blocks
and on the last message). The **live** cache-hit magnitude is checked by hand
and is **non-gating** (the Anthropic-format traffic routes through a translating
gateway that may strip `cache_control`):

1. Open the deployed cat-store panel; start ONE persisted session.
2. Send a multi-turn conversation that triggers at least one tool call
   (e.g. "how many cats are in the catalog?" then a follow-up), so the agent's
   tool loop makes 2+ model calls within the session.
3. Inspect usage on the **2nd+** request (network panel / usage readout).
   - **Expected (best case):** `cache_read_input_tokens > 0` on call 2 — cache
     hit on the reused system + history prefix.
   - **Caveat (not a defect):** if the upstream gateway ignores/strips
     `cache_control`, `cache_read_input_tokens` stays `0`. That is an
     **upstream-support finding**, not a code bug — placement is already proven
     by the gating unit tests. Do NOT convert this into a gating e2e assertion.
