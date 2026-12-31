// Dev-only harness server for the dictation live proof. Node stdlib only.
import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const here = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.WHISPER_HARNESS_PORT ?? 10046);
const brokenFixed = process.env.WHISPER_BROKEN_FIXED === "1";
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

function send(res, status, file) {
  fs.stat(file, (err, st) => {
    if (err || !st.isFile()) { res.writeHead(404); res.end("not found"); console.log(`404 ${file}`); return; }
    res.writeHead(status, {
      "Content-Type": MIME[path.extname(file)] ?? "application/octet-stream",
      "Content-Length": st.size,
    });
    fs.createReadStream(file).pipe(res);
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
    if (f) send(res, 200, f); else { res.writeHead(404); res.end(); }
  } else {
    const f = inside(path.join(here, "dist"), p.slice(1));
    if (f) send(res, 200, f); else { res.writeHead(404); res.end(); }
  }
}).listen(port, "0.0.0.0", () => console.log(`whisper harness on :${port}`));
