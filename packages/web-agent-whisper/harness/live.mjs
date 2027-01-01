// Dev page: always-on microphone -> Silero -> segments -> Whisper. Shows every segment and break.
import { startCapture } from "../dist/capture.js";
import { createSpeechDetector } from "../dist/vad.js";
import { createSegmenter } from "../dist/segmenter.js";
import { createWhisperEngine } from "../dist/engine.js";

const MODEL_URL = "/web-agent-whisper/models/";
const WASM_URL = "/web-agent-whisper/ort/";

window.__liveLog = [];
window.__liveMaxLagMs = 0;
window.__liveLagMs = 0;

const root = document.getElementById("live");
root.innerHTML = `
  <style>
    body { font-family: var(--wa-font-family, system-ui, sans-serif); margin: 16px; background: var(--wa-bg, #fff); color: var(--wa-text-color, #111); }
    #rows { margin: 12px 0 0; padding: 0; list-style: none; max-width: 900px; }
    #rows li { padding: 6px 8px; border-bottom: 1px solid var(--wa-border-color, #ccc); }
    #rows .break { font-weight: 600; }
    #rows .time { font-variant-numeric: tabular-nums; margin-right: 8px; }
  </style>
  <button id="toggle" type="button">Start</button>
  <span id="status" role="status" style="margin-left:12px">Idle</span>
  <ul id="rows"></ul>`;
const toggle = root.querySelector("#toggle");
const statusEl = root.querySelector("#status");
const rows = root.querySelector("#rows");

let capture = null;
let detector = null;
let engine = null;
let running = false;
let queue = [];
let working = false;
let streamSamples = 0;
let capSamples = 0;
let startWall = 0;

function addRow(label, text, cls) {
  const li = document.createElement("li");
  if (cls) li.className = cls;
  const time = document.createElement("span");
  time.className = "time";
  time.textContent = label;
  li.append(time, document.createTextNode(text));
  rows.append(li);
  return li;
}

function showError(e) {
  statusEl.textContent = "Error: " + (e && e.message ? e.message : String(e));
}

async function work() {
  if (working) return;
  working = true;
  while (running && queue.length > 0) {
    const item = queue.shift();
    if (item.type === "break") {
      addRow("BREAK", `at ${item.atMs.toFixed(1)} ms`, "break");
      window.__liveLog.push({ type: "break", atMs: item.atMs });
      continue;
    }
    let text = "";
    try {
      text = await engine.transcribe(item.audio);
    } catch (e) {
      if (!running) break;
      text = "(error: " + (e && e.message ? e.message : String(e)) + ")";
    }
    if (!running) break;
    const startMs = item.startMs;
    const endMs = item.endMs;
    addRow(`SEGMENT ${startMs.toFixed(1)}-${endMs.toFixed(1)} ms`, text);
    window.__liveLog.push({ type: "segment", startMs, endMs, text });
  }
  working = false;
}

async function start() {
  statusEl.textContent = "Starting...";
  try {
    window.__liveTiming = { clickAt: performance.now() };
    capture = await startCapture({
      getUserMedia: async (c) => {
        const st = await navigator.mediaDevices.getUserMedia(c);
        window.__liveTiming.gumMs = performance.now() - window.__liveTiming.clickAt;
        return st;
      },
    });
    window.__liveTiming.captureReadyMs = performance.now() - window.__liveTiming.clickAt;
  } catch (e) {
    showError(e);
    capture = null;
    return;
  }
  running = true;
  streamSamples = 0;
  startWall = performance.now();
  toggle.textContent = "Stop";
  statusEl.textContent = "Listening";
  detector = createSpeechDetector(MODEL_URL, WASM_URL);
  engine = createWhisperEngine(MODEL_URL, WASM_URL);
  void detector.ensureLoaded().catch(showError);
  void engine.ensureLoaded().catch(showError);
  const onFrame = createSegmenter((event) => {
    if (event.type === "hearing") {
      statusEl.textContent = "Hearing...";
    } else if (event.type === "request") {
      queue.push({
        type: "segment",
        audio: event.audio,
        startMs: event.start / 16,
        endMs: event.end / 16,
      });
      void work();
    } else if (event.type === "close") {
      const atMs = streamSamples / 16;
      queue.push({ type: "break", atMs }); // after the requests before it, so the rows stay in order
      void work();
      statusEl.textContent = "Listening";
    }
  });
  capture.onSamples((s) => {
    const t = window.__liveTiming;
    if (t.firstSampleMs === undefined) {
      t.firstSampleMs = performance.now() - t.clickAt;
      t.gumToFirstSampleMs = t.firstSampleMs - t.gumMs;
    }
    capSamples += s.length;
    const tNow = performance.now();
    window.__capMaxGapMs = Math.max(window.__capMaxGapMs ?? 0, tNow - (window.__lastChunkAt ?? startWall));
    window.__lastChunkAt = tNow;
    window.__liveCapLagMs = performance.now() - startWall - (capSamples / capture.sampleRate) * 1000;
    detector.post(s, capture.sampleRate);
  });
  capture.onError((code) => showError(new Error(code)));
  detector.onFrame((f) => {
    streamSamples += f.samples.length;
    const lag = performance.now() - startWall - streamSamples / 16;
    window.__liveLagMs = lag; // the newest frame's lag; the maximum includes the one-time model load
    if (lag > window.__liveMaxLagMs) window.__liveMaxLagMs = lag;
    onFrame(f.samples, f.score);
  });
}

async function stop() {
  running = false;
  queue = [];
  toggle.textContent = "Start";
  statusEl.textContent = "Idle";
  const c = capture;
  capture = null;
  await c?.stop();
  detector?.dispose();
  engine?.dispose();
  detector = null;
  engine = null;
}

toggle.addEventListener("click", () => {
  void (running ? stop() : start());
});
