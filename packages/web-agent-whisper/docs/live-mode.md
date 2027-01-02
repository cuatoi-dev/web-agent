---
title: Live voice conversation
---

# Live voice conversation

`liveMode()` adds a button that starts a spoken conversation with the agent. One
press turns on the microphone, turns on the agent voice for the current chat, and
adds short instructions for the agent to every message you send while Live is
on. You speak, the text goes into the input box, and a pause sends it. While the
agent works, you can speak again. The next message waits in the queue.

Live uses the same Whisper model as dictation. The browser finds speech with
Silero voice detection and turns each piece into text with Whisper. Audio stays
in the page. Live sends the message as text, through the endpoint you configured
for the agent. The agent voice is Kokoro by default, and it starts loading when
Live turns the voice on. Live does not wait for it.

## Before you start

Live needs the dictation model files and the same page setup. Do the steps in
[Getting started with dictation](./dictation-setup.md):

1. Install `@cuatoi/web-agent-core`, `@cuatoi/web-agent-lit`,
   `@cuatoi/web-agent-whisper` and `lit-html`, and `kokoro-js` for the Kokoro voice.
2. Copy the model files with `web-agent-whisper copy-assets`.
3. Set the two response headers in step 3 of
   [Getting started with dictation](./dictation-setup.md#3-set-the-response-headers).
4. Add the webpack `resolve.conditionNames` setting.
5. Serve the page on HTTPS or `localhost`.
6. Allow WebAssembly in the Content Security Policy.

Your bundler adds the speech detection worker and the audio worklet to your build
output. Deploy these files with your JavaScript. The model and runtime files come
from the same `baseUrl` as dictation.

## Add Live to a chat panel

Create one dictation provider, one agent voice and one Live provider for each
panel. Add `voice.sayTool` to the panel tools, so the agent can speak.

```ts
import "@cuatoi/web-agent-lit/themes/wa-tokens.css";
import "@cuatoi/web-agent-lit";
import { agentVoice, liveMode, whisperDictation } from "@cuatoi/web-agent-whisper";
import { kokoroRuntime } from "@cuatoi/web-agent-whisper/kokoro";

const panel = document.createElement("agent-chat-panel");
const dictation = whisperDictation({ baseUrl: "/web-agent-whisper/" });
const voice = agentVoice({ defaultOn: false, runtimes: [kokoroRuntime()] });
panel.attachmentProviders = [dictation, voice.toggle, liveMode({ dictation, voice })];
panel.tools = [voice.sayTool];
document.body.append(panel);
```

The first import loads the theme. The second import registers the
`<agent-chat-panel>` element. `panel` is that element. Set its model endpoint as
you do for any chat panel.

The theme is a CSS file. In webpack, add a rule for `.css` files, for example with
`style-loader` and `css-loader`.

`liveMode()` returns an `AttachmentProvider`. The Live button appears in the
composer row, in the order of the `attachmentProviders` list. When dictation is
not available on the page, the Live button is disabled and shows the same reason.

On one page, starting Live in one panel stops Live in the other panel.

## Button states

The button shows one of five states.

| State | What you see | Label and tooltip |
|---|---|---|
| Off | Light circle with the voice icon | `Start live conversation` |
| Starting | Same as off, while the microphone opens | `Start live conversation` |
| Loading | Filled circle with a progress ring | `Live: loading {pct}%. Press to stop.` |
| Silent | Filled circle with faint arcs | `Live: listening. Press to stop.` |
| Hearing | Filled circle with arcs that fade in and out | `Live: hearing you · {time}. Press to stop.` |

- `{pct}` is the load percent of the Whisper model, from 0 to 100.
- `{time}` is the length of the piece you are speaking now, for example `0:04`.
- A click, Enter or Space starts and stops Live.
- `aria-pressed` is true in the loading, silent and hearing states.
- With reduced motion, the arcs do not move. Silent shows faint arcs and hearing
  shows full arcs.

## Options

`liveMode(options)` takes two required objects and the options below. All other
options are optional.

| Option | Default | Meaning |
|---|---|---|
| `dictation` | none (required) | The provider that `whisperDictation()` returned. Live uses its model and its messages. |
| `voice` | none (required) | The object that `agentVoice()` returned. |
| `pauseMs` | `500` | After a pause this long, Live transcribes what you said so far, in milliseconds. |
| `sendAfterMs` | `2000` | After this much silence, Live sends the message, in milliseconds. If it is smaller than `pauseMs`, Live raises it to `pauseMs` and logs one warning. |
| `idleTimeoutMs` | `300000` | Live turns off after this long with no speech, in milliseconds. `0` means never. |
| `prompt` | The default instructions | Replaces the instructions that Live adds to each message. `""` adds none and turns the Live reminder off. |
| `labels` | English strings | Replaces any button string. Missing keys keep the default. |
| `onError` | none | Called with `{ code, message }` when a piece of speech cannot be turned into text. `code` is `"transcribe-failed"`. |

The speech model options, such as `baseUrl` and `language`, belong to the dictation
provider. See [Dictation options and API](./dictation-options.md).

## How a pause sends the text

1. When Live starts, the microphone opens and the speech models load. Speech that
   you speak during the load is kept and processed after the load.
2. After a pause of `pauseMs`, Live transcribes the whole message from its
   start and puts the text in the input box. Live adds one space before the
   text when the box needs it. After each later pause, Live transcribes the
   whole message again and replaces its earlier text in the box with the new
   text. The same word never appears twice.
3. A message can hold several pauses. A pause shorter than `sendAfterMs` does
   not end the message.
4. Whisper reads at most 30 seconds in one pass. When a message reaches 28
   seconds, Live cuts it at the quietest point of the last second. The left
   side is final, and the right side starts a new part of the same message.
5. After `sendAfterMs` of silence (2 seconds by default), Live sends the
   message as soon as its last transcription is done. It sends only when Live
   added text since the last send, and the input box is unchanged since Live
   last added text. The next speech starts a new message.

A long pause for thought, longer than `sendAfterMs`, sends the first half of
your thought as its own message. Set a larger `sendAfterMs`, for example
`5000`, if you pause often.

While the text is in the box:

- If you type in the box, Live does not send. It checks again after 8 seconds,
  unless you start to speak before that.
- If you change a word that Live wrote, your change stays. Live adds only the
  words that you speak later, after your text.
- If you press Send yourself, the message is sent once and the box is empty.
  Live does not repeat the sent text. The words that you speak later are the
  next message.
- If a transcription fails, Live keeps the text that is in the box, calls
  `onError` with `"transcribe-failed"` once, and does not send that message.
- Text that you type and never speak is never sent by Live.

The instructions for the agent are hidden prompt text. They go with every message
that you send while Live is on, spoken or typed. The agent reads them. The
transcript, the input box, the queued rows and the chat bubbles do not show them.
With Live off, no message has them.

The default instructions tell the agent that the user is talking by voice and
that more words can arrive while it works. With them, the agent speaks with the
`say` tool like this:

- Before it starts, it says a short acknowledgement, for example "On it." It
  does not repeat your request.
- At the end, it says the result in one or two sentences. The written reply
  still has all the detail.
- When it needs you to choose, it asks by voice.
- For a question that needs no tool, such as "hello", it says only the answer.

Replace the instructions with `prompt`. Set `prompt: ""` to add none.

### The Live reminder

While Live runs, the agent can work through many tools before it speaks. After
4 tool calls without a `say`, Live adds one line to the result of the 4th call:
a note for the agent to say in one short sentence what it does next. The agent
then gives a short progress update, for example "I found the order. Now I'm
matching its items to the catalog." A `say` and each new message start the
count again. A failed tool does not get the note.

- The note is for the agent. The chat bubbles and the tool rows do not show it.
  It is saved with that tool's result in the chat, and the debug log shows it.
  A tool with its own `renderer` gets the result with the note at the end.
- There is no note when Live is off, when the voice is off, or when `prompt`
  is `""`.
- Each `say` holds the agent's work until the sentence is spoken, so a progress
  update adds a few seconds to a long request.

## Headphones

Use headphones while Live is on. Live turns echo cancellation off, so the
microphone does not cut your words when the agent speaks. For the same reason, the
microphone can also hear the agent's voice from the speakers. Live does not remove
the agent's speech from the microphone. Headphones keep the agent's voice out of
the next message.

## Privacy

Audio stays in the page. The browser sends the audio to a Web Worker in the same
page, and the speech models load from your own web server. No audio leaves the
browser. Live sends the transcript to the model as an ordinary text message,
through the endpoint you configured for the agent.

## When Live stops

Live stops and releases the microphone in these cases:

- You press the Live button again.
- You do not speak for `idleTimeoutMs`. The default is 5 minutes. Set `0` to never
  stop for silence.
- Another chat becomes the active chat.
- The panel is hidden or removed. For the bubble, this is when the bubble closes.
- Your code calls `dispose()` on the provider.
- The microphone is lost, for example when you unplug it.
- You start Live in another panel on the same page.

When Live stops:

- Every microphone track ends and speech detection stops.
- The open piece, the Live queue and any transcript that is still running are
  dropped.
- Text that is already in the input box stays there.
- The agent voice returns to the state saved with the chat. Live never changes
  that state. When you press the speaker button while Live is on, your choice is
  saved and stays after Live.
- The dictation button is enabled again.

While Live is on, the dictation button is disabled, neither the microphone nor the
speaker offers its language menu, and the prompt suggestions are hidden. To change
the language, end Live, choose on the microphone or the speaker, and start Live
again.

## Labels

`labels` replaces any of the strings below. Missing keys keep the English default.

| Key | English default |
|---|---|
| `start` | Start live conversation |
| `loading` | Live: loading {pct}%. Press to stop. |
| `listening` | Live: listening. Press to stop. |
| `hearing` | Live: hearing you · {time}. Press to stop. |
| `transcribeFailed` | Part of the speech could not be turned into text. |

## Common problems

| What you see | Cause | What to do |
|---|---|---|
| The Live button is disabled, with the tooltip "Dictation needs an HTTPS page" | The page is on plain HTTP | Use HTTPS or `localhost`. |
| "Microphone access is blocked." | The user or a browser policy refused the microphone | Allow the microphone in the site settings, then press the Live button again. |
| "No microphone found." | The browser found no microphone, or the microphone was unplugged | Connect a microphone, then press the Live button again. |
| "Speech model failed to load." with Retry | A model file under `baseUrl` is missing, or `models.json` is missing or invalid | Repeat the `copy-assets` step and check `baseUrl`. Press Retry to start Live again. |
| "Speech model failed to load." after you added the `Cross-Origin-Embedder-Policy` header | Only the page has the header | Send the headers with every response. See [Set the response headers](./dictation-setup.md#3-set-the-response-headers). |
| The agent answers in text when it should speak | The speaker button is off, the Kokoro model cannot load and the browser has no local voice, or the model was not copied with copy-assets | See [Agent voice](./agent-voice.md). |
| The text arrives some seconds after you speak | Whisper runs on one thread and the model needs time | See "Speed and model choice" in [Getting started with dictation](./dictation-setup.md). |
| Live stops by itself after some minutes of silence | `idleTimeoutMs` reached its limit, and Live is off, so speaking does nothing | Press the Live button again. Set a longer `idleTimeoutMs`, or `0` for no limit. |
| Live stops when you change chat or close the bubble | Live stops in these cases by design | Press the Live button again to start Live in the chat. |
| Speech is sent as two messages | You paused for longer than `sendAfterMs` (2 seconds by default), so a long pause for thought sent the first half | Pause for less time, or set a larger `sendAfterMs`, for example `5000`. |
| The agent's voice is in your next message | The microphone heard the speakers | Use headphones. |
| Some words of your speech are missing from the chat | The speech model can leave out quiet or unclear words. This gives no error | Speak closer to the microphone, or say the words again. |
| A whole part of a message is missing, and `onError` received `"transcribe-failed"` | The speech model failed on that part | The text already in the input box stays, and Live does not send that message. The next message is still handled. |
