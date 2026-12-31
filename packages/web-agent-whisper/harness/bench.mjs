import { createWhisperEngine } from "../dist/engine.js";

const root = document.getElementById("bench");

function el(tag, text) {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  root.appendChild(node);
  return node;
}

el("h1", "Whisper benchmark");

function addInfoRow(table, label, value) {
  const row = document.createElement("tr");
  const th = document.createElement("th");
  th.textContent = label;
  th.style.textAlign = "left";
  th.style.padding = "2px 12px 2px 0";
  const td = document.createElement("td");
  td.textContent = value;
  row.appendChild(th);
  row.appendChild(td);
  table.appendChild(row);
  return td;
}

// Same rule as onnxruntime-web initializeFlags when env.wasm.numThreads is unset.
const cpuThreads = navigator.hardwareConcurrency || 1;
const threadsUsedByWhisper = !self.crossOriginIsolated
  ? 1
  : Math.min(4, Math.ceil(cpuThreads / 2));

const meta = el("table");
meta.style.borderCollapse = "collapse";
addInfoRow(meta, "Browser", navigator.userAgent);
addInfoRow(meta, "CPU threads available", String(navigator.hardwareConcurrency));
addInfoRow(meta, "Cross-origin isolated", String(crossOriginIsolated));
addInfoRow(meta, "Threads used by Whisper", String(threadsUsedByWhisper));

el("h2", "Model");
const modelTable = el("table");
modelTable.style.borderCollapse = "collapse";
const modelFolder = addInfoRow(modelTable, "Model folder", "loading...");
const modelType = addInfoRow(modelTable, "Model type", "loading...");
async function loadModelInfo() {
  try {
    const res = await fetch("/web-agent-whisper/models/models.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const metaJson = await res.json();
    modelFolder.textContent = metaJson?.whisper?.dir ?? "(missing)";
    modelType.textContent = metaJson?.whisper?.dtype ?? "(missing)";
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    modelFolder.textContent = `unavailable (${message})`;
    modelType.textContent = "unavailable";
  }
}
void loadModelInfo();

const button = el("button", "Run benchmark");
button.style.margin = "12px 0 12px";
const status = el("p", "Ready.");
const loadLine = el("p", "Load time: not run");

const results = el("table");
results.style.borderCollapse = "collapse";
const head = document.createElement("tr");
for (const h of ["Duration (s)", "Run", "Time (ms)", "Transcript"]) {
  const th = document.createElement("th");
  th.textContent = h;
  th.style.textAlign = "left";
  th.style.padding = "2px 12px 2px 0";
  head.appendChild(th);
}
results.appendChild(head);

function addResult(seconds, run, ms, text) {
  const tr = document.createElement("tr");
  for (const v of [String(seconds), String(run), ms.toFixed(0), text]) {
    const td = document.createElement("td");
    td.textContent = v;
    td.style.padding = "2px 12px 2px 0";
    tr.appendChild(td);
  }
  results.appendChild(tr);
}

function parseWav(arrayBuffer) {
  const view = new DataView(arrayBuffer);
  const tag = (offset) => String.fromCharCode(
    view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3),
  );
  if (view.byteLength < 12 || tag(0) !== "RIFF" || tag(8) !== "WAVE") {
    throw new Error("not a RIFF/WAVE file");
  }
  let offset = 12;
  let fmt = null;
  let dataOffset = -1;
  let dataLength = 0;
  while (offset + 8 <= view.byteLength) {
    const id = tag(offset);
    const size = view.getUint32(offset + 4, true);
    const body = offset + 8;
    if (id === "fmt ") {
      fmt = {
        audioFormat: view.getUint16(body, true),
        channels: view.getUint16(body + 2, true),
        sampleRate: view.getUint32(body + 4, true),
        bitsPerSample: view.getUint16(body + 14, true),
      };
    } else if (id === "data") {
      dataOffset = body;
      dataLength = size;
      break;
    }
    offset = body + size + (size % 2);
  }
  if (!fmt || dataOffset < 0) throw new Error("WAV file has no fmt or data chunk");
  if (fmt.audioFormat !== 1 || fmt.bitsPerSample !== 16) {
    throw new Error(`expected 16-bit PCM WAV, got format ${fmt.audioFormat} and ${fmt.bitsPerSample} bits`);
  }
  if (fmt.sampleRate !== 16000) throw new Error(`expected 16 kHz audio, got ${fmt.sampleRate} Hz`);
  const frames = Math.floor(dataLength / (2 * fmt.channels));
  const out = new Float32Array(frames);
  for (let i = 0; i < frames; i += 1) {
    let sum = 0;
    for (let c = 0; c < fmt.channels; c += 1) {
      sum += view.getInt16(dataOffset + (i * fmt.channels + c) * 2, true);
    }
    out[i] = sum / fmt.channels / 32768;
  }
  return out;
}

let running = false;
button.addEventListener("click", async () => {
  if (running) return;
  running = true;
  button.disabled = true;
  while (results.rows.length > 1) results.deleteRow(1);
  status.textContent = "Loading sample audio...";
  loadLine.textContent = "Load time: not run";
  let engine = null;
  try {
    const res = await fetch("/voice-jfk.wav");
    if (!res.ok) throw new Error(`HTTP ${res.status} for /voice-jfk.wav`);
    const audio = parseWav(await res.arrayBuffer());
    status.textContent = "Loading model...";
    engine = createWhisperEngine("/web-agent-whisper/models/", "/web-agent-whisper/ort/");
    const loadStart = performance.now();
    await engine.ensureLoaded();
    const loadMs = performance.now() - loadStart;
    loadLine.textContent = `Load time: ${loadMs.toFixed(0)} ms (${(audio.length / 16000).toFixed(1)} s of audio available)`;
    for (const seconds of [3, 5, 8]) {
      const slice = audio.subarray(0, Math.min(audio.length, seconds * 16000));
      for (let run = 1; run <= 3; run += 1) {
        status.textContent = `Transcribing ${seconds} s, run ${run} of 3...`;
        const start = performance.now();
        const text = await engine.transcribe(slice);
        addResult(seconds, run, performance.now() - start, text);
        await new Promise((r) => setTimeout(r, 0));
      }
    }
    status.textContent = "Done.";
  } catch (e) {
    status.textContent = `Failed: ${e instanceof Error ? e.message : String(e)}`;
  } finally {
    engine?.dispose();
    running = false;
    button.disabled = false;
  }
});
