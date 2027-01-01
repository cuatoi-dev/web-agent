// Dev-only harness server for the dictation live proof. Node stdlib only.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.WHISPER_HARNESS_PORT ?? 10046);
const brokenFixed = process.env.WHISPER_BROKEN_FIXED === "1";
// COOP/COEP on every response: the page is cross-origin isolated, ORT uses 4 threads.
const isolated = process.env.WHISPER_HARNESS_ISOLATED === "1";
// Bytes per second for files under /models/kokoro* (the slow-download proof). 0 = no limit.
const kokoroRate = Number(process.env.WHISPER_HARNESS_KOKORO_RATE ?? 0);
// Send 64 KB of a /models/kokoro* model file, then nothing more (the 60 s stall proof).
const kokoroStall = process.env.WHISPER_HARNESS_KOKORO_STALL === "1";
// Serve the page scripts from another webpack output (the no-guard build of the proxy proof).
const distDir = path.resolve(here, process.env.WHISPER_HARNESS_DIST ?? "dist");
// Cache-Control max-age in seconds on every /web-agent-whisper/ file. Unset = no header.
const maxAge = process.env.WHISPER_HARNESS_MAX_AGE;
// The Content Security Policy of docs/dictation-setup.md on every response (the policy proof).
const csp = process.env.WHISPER_HARNESS_CSP === "1"
  ? "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self'; connect-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:"
  : null;
const require = createRequire(import.meta.url);

const MIME = {
  ".js": "text/javascript", ".mjs": "text/javascript", ".wasm": "application/wasm",
  ".json": "application/json", ".onnx": "application/octet-stream", ".txt": "application/octet-stream",
  ".css": "text/css", ".html": "text/html", ".wav": "audio/wav",
};

function tokensCss() {
  try {
    return require.resolve("@cuatoi/web-agent-lit/themes/wa-tokens.css");
  } catch {
    return path.join(here, "../../web-agent-lit/src/themes/wa-tokens.css");
  }
}

const PAGE = `<!doctype html><html data-theme="wa2-light"><head><meta charset="utf-8"><title>whisper harness</title>
<link rel="stylesheet" href="/wa-tokens.css"></head><body>
<div id="app" style="width:380px;height:560px"></div><script src="/main.js"></script></body></html>`;

const BENCH_PAGE = `<!doctype html><html data-theme="wa2-light"><head><meta charset="utf-8"><title>whisper benchmark</title>
<link rel="stylesheet" href="/wa-tokens.css"></head><body>
<div id="bench"></div><script src="/bench.js"></script></body></html>`;

const LIVE_PAGE = `<!doctype html><html data-theme="wa2-light"><head><meta charset="utf-8"><title>whisper live</title>
<link rel="stylesheet" href="/wa-tokens.css"></head><body>
<div id="live"></div><script src="/live.js"></script></body></html>`;

function send(res, status, file, slow) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end("not found"); console.log(`404 ${file}`); return; }
    res.writeHead(status, {
      "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream",
      "Content-Length": st.size,
      ...(maxAge && slow !== undefined ? { "Cache-Control": `max-age=${maxAge}` } : {}),
    });
    const stream = fs.createReadStream(file, { highWaterMark: 64 * 1024 });
    if (slow && kokoroStall && file.endsWith(".onnx")) {
      stream.once("data", (chunk) => { res.write(chunk); stream.destroy(); }); // then silence; the socket stays open
      return;
    }
    if (!slow || kokoroRate <= 0) { stream.pipe(res); return; }
    stream.on("data", (chunk) => {
      stream.pause();
      res.write(chunk);
      setTimeout(() => stream.resume(), (chunk.length / kokoroRate) * 1000);
    });
    stream.on("end", () => res.end());
  });
}

function inside(root, rel) {
  const p = path.normalize(path.join(root, rel));
  return p.startsWith(root + path.sep) ? p : null;
}

http.createServer((req, res) => {
  const url = new URL(req.url, "http://localhost");
  const p = decodeURIComponent(url.pathname);
  res.on("finish", () => console.log(`${res.statusCode} ${p}`));
  if (isolated) {
    res.setHeader("Cross-Origin-Opener-Policy", "same-origin");
    res.setHeader("Cross-Origin-Embedder-Policy", "require-corp");
  }
  if (csp) res.setHeader("Content-Security-Policy", csp);
  const www = path.join(here, "www");
  if (p === "/") {
    res.writeHead(200, { "Content-Type": "text/html", "Content-Length": Buffer.byteLength(PAGE) });
    res.end(PAGE);
  } else if (p === "/bench.html") {
    res.writeHead(200, { "Content-Type": "text/html", "Content-Length": Buffer.byteLength(BENCH_PAGE) });
    res.end(BENCH_PAGE);
  } else if (p === "/live.html") {
    res.writeHead(200, { "Content-Type": "text/html", "Content-Length": Buffer.byteLength(LIVE_PAGE) });
    res.end(LIVE_PAGE);
  } else if (p === "/voice-jfk.wav") {
    send(res, 200, path.join(here, "../../../apps/cat-store/e2e/fixtures/voice-jfk.wav"));
  } else if (p === "/wa-tokens.css") {
    send(res, 200, tokensCss());
  } else if (p.startsWith("/web-agent-whisper-broken/")) {
    if (!brokenFixed) { res.writeHead(404); res.end("broken on purpose"); return; }
    const f = inside(path.join(www, "web-agent-whisper"), p.slice("/web-agent-whisper-broken/".length));
    if (f) send(res, 200, f); else { res.writeHead(404); res.end(); }
  } else if (p.startsWith("/web-agent-whisper/")) {
    const f = inside(path.join(www, "web-agent-whisper"), p.slice("/web-agent-whisper/".length));
    if (f) send(res, 200, f, p.includes("/models/kokoro")); else { res.writeHead(404); res.end(); }
  } else {
    const f = inside(distDir, p.slice(1));
    if (f) send(res, 200, f); else { res.writeHead(404); res.end(); }
  }
}).listen(port, "0.0.0.0", () => console.log(`whisper harness on :${port} isolated=${isolated} csp=${csp !== null} kokoroRate=${kokoroRate} stall=${kokoroStall}`));
