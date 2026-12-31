import test from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import {
  availableDtypesInFiles, detectMultilingual, dtypeSuffix, findLocalModelDir,
  isLocalSpec, parseRepoSpec, resolveAndPrepareVad, resolveAndPrepareWhisper,
  safeFetchWithToken, safeFolderName, SUPPORTED_DTYPES, validateDtype, verifyFileHash, walkFiles,
} from "./model-store.mjs";

const COMMIT = "0123456789abcdef0123456789abcdef01234567";
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");
const gitBlob = (buf) => {
  const h = createHash("sha1");
  h.update(`blob ${buf.length}\0`);
  h.update(buf);
  return h.digest("hex");
};
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), "wa-ms-"));

const FILES = {
  "config.json": Buffer.from('{"vocab_size":51864}'),
  "generation_config.json": Buffer.from('{"is_multilingual":false}'),
  "preprocessor_config.json": Buffer.from('{"feature_size":80}'),
  "tokenizer.json": Buffer.from('{"tok":1}'),
  "tokenizer_config.json": Buffer.from('{"cfg":1}'),
  "onnx/encoder_model_quantized.onnx": Buffer.from("encoder-weights-q8"),
  "onnx/decoder_model_merged_quantized.onnx": Buffer.from("decoder-weights-q8"),
  "onnx/encoder_model_quantized.onnx_data": Buffer.from("external-data"),
  "vocab.json": Buffer.from('{"vocab":1}'),
};

function makeManifest(sourceBase = "http://127.0.0.1:9") {
  const files = Object.entries(FILES).map(([p, b]) => ({ path: p, bytes: b.length, sha256: sha256(b) }));
  const vad = Buffer.from("silero-vad-v5");
  return {
    version: 1,
    defaultWhisper: "tiny-q8",
    models: {
      "tiny-q8": { repo: "acme/tiny", commit: COMMIT, dtype: "q8", multilingual: false, files },
    },
    vad: {
      file: "silero-vad/silero_vad_v5.onnx",
      source: `${sourceBase}/silero.onnx`,
      bytes: vad.length,
      sha256: sha256(vad),
    },
  };
}

function writeDir(dir, files) {
  for (const [rel, buf] of Object.entries(files)) {
    const p = path.join(dir, rel);
    fs.mkdirSync(path.dirname(p), { recursive: true });
    fs.writeFileSync(p, buf);
  }
}

async function startServer(handler) {
  const requests = [];
  const server = http.createServer((req, res) => {
    requests.push({ url: req.url, auth: req.headers.authorization });
    handler(req, res);
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, origin: url, requests, close: () => new Promise((r) => server.close(r)) };
}

function hfTree(files, big = (p) => p.includes("onnx")) {
  return Object.entries(files).map(([p, b]) => ({
    path: p,
    type: "file",
    size: b.length,
    ...(big(p) ? { lfs: { oid: sha256(b) } } : { oid: gitBlob(b) }),
  }));
}

function hfHandler({ repo = "acme/repo", files = FILES, entries, status = {}, redirects = {}, contentOverrides = {} } = {}) {
  const list = entries ?? hfTree(files);
  return (req, res) => {
    const url = new URL(req.url, "http://x");
    const p = url.pathname;
    const rev = /^\/api\/models\/(.+)\/revision\/([^/]+)$/.exec(p);
    if (rev) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ sha: COMMIT }));
      return;
    }
    const tree = /^\/api\/models\/(.+)\/tree\/([^/]+)$/.exec(p);
    if (tree) {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(JSON.stringify(list));
      return;
    }
    const resolve = /^\/([^/]+\/[^/]+)\/resolve\/([^/]+)\/(.+)$/.exec(p);
    if (resolve) {
      const rel = resolve[3];
      if (status[rel]) { res.writeHead(status[rel]); res.end("err"); return; }
      if (redirects[rel]) {
        res.writeHead(302, { location: redirects[rel] });
        res.end();
        return;
      }
      const body = contentOverrides[rel] ?? files[rel];
      if (!body) { res.writeHead(404); res.end("not found"); return; }
      res.writeHead(200);
      res.end(body);
      return;
    }
    res.writeHead(404);
    res.end("not found");
  };
}

function noFetch() {
  let calls = 0;
  const fn = () => { calls += 1; throw new Error("network must not be used"); };
  return { fn, calls: () => calls };
}

async function closedPortUrl() {
  const server = http.createServer();
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const port = server.address().port;
  await new Promise((r) => server.close(r));
  return `http://127.0.0.1:${port}`;
}

function assertNetworkError(err, { what, url, code }) {
  assert.ok(err instanceof Error, "expected an Error");
  const m = err.message;
  assert.ok(m.includes(what), `missing what (${what}): ${m}`);
  assert.ok(m.includes(url), `missing url (${url}): ${m}`);
  if (code) assert.ok(m.includes(code), `missing code (${code}): ${m}`);
  assert.ok(m.includes("--models <dir>"), `missing --models hint: ${m}`);
  assert.ok(m.includes("download-models"), `missing download-models hint: ${m}`);
}

test("isLocalSpec and parseRepoSpec parse every supported shape", () => {
  for (const s of ["/abs/model", "./my-model", "../other", "C:\\models\\x", "c:/models/x"]) {
    assert.equal(isLocalSpec(s), true, s);
  }
  for (const s of ["whisper-base.en", "acme/repo", "acme/repo@main"]) {
    assert.equal(isLocalSpec(s), false, s);
  }
  assert.deepEqual(parseRepoSpec("acme/repo"), { owner: "acme", name: "repo", repo: "acme/repo", revision: "main" });
  assert.deepEqual(parseRepoSpec("acme/repo@v1.2"), { owner: "acme", name: "repo", repo: "acme/repo", revision: "v1.2" });
});

test("parseRepoSpec refuses dot names, whitespace and other invalid owner/name parts", async () => {
  for (const spec of ["acme/..", "acme/.", "../x", "acme/a b"]) {
    assert.throws(() => parseRepoSpec(spec, makeManifest()), (e) => /unknown model/.test(e.message), spec);
  }
  const nf = noFetch();
  for (const spec of ["acme/..", "acme/.", "acme/a b"]) {
    await assert.rejects(
      resolveAndPrepareWhisper({
        spec, dtype: "q8", manifest: makeManifest(), cacheDir: tmp(), offline: false,
        endpoint: "https://hf.test", fetchFn: nf.fn,
      }),
      /unknown model/,
    );
  }
  assert.equal(nf.calls(), 0);
  assert.deepEqual(parseRepoSpec("onnx-community/whisper-small.en@main", makeManifest()), {
    owner: "onnx-community",
    name: "whisper-small.en",
    repo: "onnx-community/whisper-small.en",
    revision: "main",
  });
});

test("a network failure on the revision call names the call, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const err = await resolveAndPrepareWhisper({
    spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
    endpoint: closed, offline: false, log: () => undefined,
  }).catch((e) => e);
  assertNetworkError(err, {
    what: "revision",
    url: `${closed}/api/models/acme/repo/revision/main`,
    code: "ECONNREFUSED",
  });
});

test("a network failure on the file-list call names the call, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const srv = await startServer(hfHandler());
  try {
    const fetchFn = (url, init) => {
      const s = String(url);
      if (s.includes("/tree/")) return globalThis.fetch(`${closed}/tree-failed`, init);
      return globalThis.fetch(url, init);
    };
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: srv.url, offline: false, fetchFn, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, {
      what: "file list",
      url: `${srv.url}/api/models/acme/repo/tree/${COMMIT}`,
      code: "ECONNREFUSED",
    });
  } finally {
    await srv.close();
  }
});

test("a network failure on a model file names the file, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const srv = await startServer(hfHandler());
  try {
    const fetchFn = (url, init) => {
      const s = String(url);
      if (s.includes("/resolve/")) return globalThis.fetch(`${closed}/file-failed`, init);
      return globalThis.fetch(url, init);
    };
    const cacheDir = tmp();
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srv.url, offline: false, fetchFn, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, {
      what: "config.json",
      url: `${srv.url}/acme/repo/resolve/${COMMIT}/config.json`,
      code: "ECONNREFUSED",
    });
  } finally {
    await srv.close();
  }
});

test("a network failure on Silero names the file, URL, cause code and hint", async () => {
  const closed = await closedPortUrl();
  const manifest = makeManifest(closed);
  const err = await resolveAndPrepareVad({
    manifest, cacheDir: tmp(), offline: false,
  }).catch((e) => e);
  assertNetworkError(err, {
    what: "silero-vad/silero_vad_v5.onnx",
    url: `${closed}/silero.onnx`,
    code: "ECONNREFUSED",
  });
});

test("network failure messages report other cause codes without leaking the token or URL credentials", async () => {
  for (const code of ["ENOTFOUND", "UNABLE_TO_VERIFY_LEAF_SIGNATURE"]) {
    const fetchFn = () => Promise.reject(Object.assign(new TypeError("fetch failed"), {
      cause: Object.assign(new Error("lookup failed"), { code }),
    }));
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: ["http://", "user", ":", "secretpw", "@", "127.0.0.1:9"].join(""),
      token: "hf_super_secret_token",
      offline: false, fetchFn, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, { what: "revision", url: "http://127.0.0.1:9", code });
    assert.ok(!err.message.includes("hf_super_secret_token"), err.message);
    assert.ok(!err.message.includes("secretpw"), err.message);
    assert.ok(!err.message.includes("user:"), err.message);
  }
});

test("a redirected signed URL drops its query string and hash from network errors", async () => {
  const closed = await closedPortUrl();
  const srv = await startServer((req, res) => {
    res.writeHead(302, { location: `${closed}/download?X-Amz-Signature=secret#frag` });
    res.end();
  });
  try {
    const err = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: srv.url, offline: false, log: () => undefined,
    }).catch((e) => e);
    assertNetworkError(err, {
      what: "revision",
      url: `${closed}/download`,
      code: "ECONNREFUSED",
    });
    assert.ok(!err.message.includes("X-Amz-Signature"), err.message);
    assert.ok(!err.message.includes("secret"), err.message);
    assert.ok(!err.message.includes("#frag"), err.message);
  } finally {
    await srv.close();
  }
});

test("unknown model spec names the manifest models and the repository syntax", async () => {
  const manifest = makeManifest();
  const nf = noFetch();
  await assert.rejects(
    resolveAndPrepareWhisper({
      spec: "nope", dtype: "q8", manifest, cacheDir: tmp(), offline: true,
      endpoint: "http://127.0.0.1:9", fetchFn: nf.fn,
    }),
    (e) => /tiny-q8/.test(e.message) && /<owner>\/<name>/.test(e.message),
  );
  assert.equal(nf.calls(), 0);
});

test("unknown dtype names every supported type", async () => {
  assert.throws(() => validateDtype("bogus"), (e) => SUPPORTED_DTYPES.every((d) => e.message.includes(d)));
  await assert.rejects(
    resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "bogus", manifest: makeManifest(), cacheDir: tmp(),
      endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn,
    }),
    /available types:.*fp32/,
  );
});

test("dtypeSuffix maps fp32, q8 and every other type", () => {
  assert.equal(dtypeSuffix("fp32"), "");
  assert.equal(dtypeSuffix("q8"), "_quantized");
  assert.equal(dtypeSuffix("q4f16"), "_q4f16");
  assert.equal(dtypeSuffix("fp16"), "_fp16");
});

test("Hugging Face repository resolution: API, tree, hashes, optional files, cache records", async () => {
  const srv = await startServer(hfHandler());
  try {
    const cacheDir = tmp();
    const logs = [];
    const res = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srv.url, offline: false, log: (l) => logs.push(l),
    });
    assert.ok(logs.includes(`acme/repo@${COMMIT}`), logs.join("\n"));
    assert.equal(res.folderName, `acme-repo-${COMMIT.slice(0, 8)}`);
    assert.equal(res.commit, COMMIT);
    assert.deepEqual(res.missing, []);
    assert.deepEqual(res.files.slice().sort(), Object.keys(FILES).sort());
    assert.equal(res.multilingual, false);
    for (const rel of res.files) {
      assert.ok(fs.existsSync(path.join(cacheDir, res.folderName, rel)), rel);
    }
    assert.ok(fs.existsSync(path.join(cacheDir, ".refs", "acme--repo--main.json")));
    const tree = JSON.parse(fs.readFileSync(path.join(cacheDir, res.folderName, ".tree.json"), "utf8"));
    assert.equal(tree.commit, COMMIT);
    assert.ok(tree.files.some((f) => f.path === "onnx/encoder_model_quantized.onnx" && f.sha256));
    assert.ok(tree.files.some((f) => f.path === "config.json" && f.gitBlobSha1 === gitBlob(FILES["config.json"])));

    const nf = noFetch();
    const offline = await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srv.url, offline: true, fetchFn: nf.fn,
    });
    assert.equal(nf.calls(), 0);
    assert.equal(offline.folderName, res.folderName);
    assert.deepEqual(offline.files.slice().sort(), res.files.slice().sort());
  } finally {
    await srv.close();
  }
});

test("missing required ONNX file names it and lists the available types", async () => {
  const fp32 = {
    ...FILES,
    "onnx/encoder_model.onnx": Buffer.from("enc-fp32"),
    "onnx/decoder_model_merged.onnx": Buffer.from("dec-fp32"),
  };
  delete fp32["onnx/encoder_model_quantized.onnx"];
  delete fp32["onnx/decoder_model_merged_quantized.onnx"];
  const entries = hfTree(fp32).filter((e) => !e.path.includes("_quantized"));
  const srv = await startServer(hfHandler({ entries }));
  try {
    await assert.rejects(
      resolveAndPrepareWhisper({
        spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
        endpoint: srv.url, offline: false, log: () => undefined,
      }),
      (e) => /onnx\/encoder_model_quantized\.onnx/.test(e.message) && /fp32/.test(e.message),
    );
  } finally {
    await srv.close();
  }
});

test("HF_TOKEN is sent only to the endpoint origin and never printed", async () => {
  const receivedB = [];
  const srvB = await startServer((req, res) => {
    if (req.url === "/silero.onnx") {
      const body = Buffer.from("silero-vad-v5");
      res.writeHead(200);
      res.end(body);
      return;
    }
    const rel = req.url.replace(/^\/cdn\//, "");
    res.writeHead(FILES[rel] ? 200 : 404);
    res.end(FILES[rel] ?? "not found");
  });
  const redirectPath = "onnx/encoder_model_quantized.onnx";
  const srvA = await startServer(hfHandler({
    redirects: { [redirectPath]: `${srvB.url}/cdn/${redirectPath}` },
  }));
  try {
    const logs = [];
    const cacheDir = tmp();
    await resolveAndPrepareWhisper({
      spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir,
      endpoint: srvA.url, offline: false, token: "hf_secret_token", log: (l) => logs.push(l),
    });
    const apiCalls = srvA.requests.filter((r) => r.url.startsWith("/api/"));
    assert.ok(apiCalls.length > 0);
    for (const r of apiCalls) assert.equal(r.auth, "Bearer hf_secret_token");
    assert.ok(srvA.requests.some((r) => r.url.includes("/resolve/") && r.auth === "Bearer hf_secret_token"));
    assert.ok(srvB.requests.length > 0);
    for (const r of srvB.requests) assert.equal(r.auth, undefined);
    assert.ok(logs.every((l) => !l.includes("hf_secret_token")));

    // An HTTP error must not leak the token either.
    const badSrv = await startServer(hfHandler({ status: { [redirectPath]: 500 } }));
    try {
      const errLogs = [];
      let caught = null;
      try {
        await resolveAndPrepareWhisper({
          spec: "acme/repo", dtype: "q8", manifest: makeManifest(), cacheDir: tmp(),
          endpoint: badSrv.url, offline: false, token: "hf_secret_token", log: (l) => errLogs.push(l),
        });
      } catch (e) {
        caught = e;
      }
      assert.ok(caught, "expected a failure");
      assert.ok(!caught.message.includes("hf_secret_token"));
      assert.ok(errLogs.every((l) => !l.includes("hf_secret_token")));
    } finally {
      await badSrv.close();
    }

    // The Silero fetch never carries a token, even with a token configured.
    const vadManifest = makeManifest(srvB.url);
    await resolveAndPrepareVad({
      manifest: vadManifest, cacheDir: tmp(), offline: false, fetchFn: (url, init) => {
        assert.equal(init.headers?.Authorization, undefined);
        return fetch(url, init);
      },
    });
    const sileroReq = srvB.requests.find((r) => r.url === "/silero.onnx");
    assert.ok(sileroReq);
  } finally {
    await srvA.close();
    await srvB.close();
  }
});

test("offline with an empty cache lists every missing file and URL and makes 0 requests", async () => {
  const manifest = makeManifest();
  const nf = noFetch();
  const res = await resolveAndPrepareWhisper({
    spec: "tiny-q8", dtype: "q8", manifest, cacheDir: tmp(), offline: true,
    endpoint: "https://hf.test", fetchFn: nf.fn,
  });
  assert.equal(nf.calls(), 0);
  const expected = manifest.models["tiny-q8"].files;
  assert.equal(res.missing.length, expected.length);
  for (const f of expected) {
    const hit = res.missing.find((m) => m.file === `tiny-q8/${f.path}`);
    assert.ok(hit, f.path);
    assert.equal(hit.url, `https://hf.test/acme/tiny/resolve/${COMMIT}/${f.path}`);
  }
  const vad = await resolveAndPrepareVad({
    manifest, cacheDir: tmp(), offline: true, fetchFn: nf.fn,
  });
  assert.equal(nf.calls(), 0);
  assert.equal(vad.missing.length, 1);
  assert.equal(vad.missing[0].file, "silero-vad/silero_vad_v5.onnx");
  assert.equal(vad.missing[0].url, manifest.vad.source);
});

test("wrong bytes on download delete .part, name the file and URL, and rethrow", async () => {
  const srv = await startServer(hfHandler({
    repo: "acme/tiny",
    contentOverrides: { "onnx/decoder_model_merged_quantized.onnx": Buffer.from("wrong-bytes-entirely") },
  }));
  try {
    const cacheDir = tmp();
    let caught = null;
    try {
      await resolveAndPrepareWhisper({
        spec: "tiny-q8", dtype: "q8", manifest: makeManifest(), cacheDir,
        endpoint: srv.url, offline: false,
      });
    } catch (e) {
      caught = e;
    }
    assert.ok(caught);
    assert.match(caught.message, /tiny-q8\/onnx\/decoder_model_merged_quantized\.onnx/);
    assert.match(caught.message, /\/resolve\//);
    assert.equal(walkFiles(cacheDir).filter((f) => f.endsWith(".part")).length, 0);
  } finally {
    await srv.close();
  }
});

test("a damaged cached pinned file stops offline, and is downloaded again online", async () => {
  const srv = await startServer(hfHandler({ repo: "acme/tiny" }));
  try {
    const cacheDir = tmp();
    const manifest = makeManifest();
    await resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "q8", manifest, cacheDir, endpoint: srv.url, offline: false,
    });
    const cached = path.join(cacheDir, "tiny-q8", "onnx/encoder_model_quantized.onnx");
    const good = fs.readFileSync(cached);
    const bad = Buffer.from(good);
    bad[0] ^= 0xff;
    fs.writeFileSync(cached, bad);

    await assert.rejects(
      resolveAndPrepareWhisper({
        spec: "tiny-q8", dtype: "q8", manifest, cacheDir, endpoint: srv.url,
        offline: true, fetchFn: noFetch().fn,
      }),
      /damaged.*tiny-q8\/onnx\/encoder_model_quantized\.onnx/,
    );

    await resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "q8", manifest, cacheDir, endpoint: srv.url, offline: false,
    });
    assert.deepEqual(fs.readFileSync(cached), good);
    assert.equal(await verifyFileHash(cached, { bytes: good.length, sha256: sha256(good) }), true);
  } finally {
    await srv.close();
  }
});

test("an unwritable cache folder names WEB_AGENT_CACHE_DIR", async () => {
  const srv = await startServer(hfHandler({ repo: "acme/tiny" }));
  try {
    const fileAsDir = path.join(tmp(), "cache-is-a-file");
    fs.writeFileSync(fileAsDir, "x");
    await assert.rejects(
      resolveAndPrepareWhisper({
        spec: "tiny-q8", dtype: "q8", manifest: makeManifest(), cacheDir: fileAsDir,
        endpoint: srv.url, offline: false,
      }),
      /WEB_AGENT_CACHE_DIR/,
    );
  } finally {
    await srv.close();
  }
});

test("findLocalModelDir prefers index.json, then the model name, then assets/models", () => {
  const manifest = makeManifest();
  const root = tmp();
  fs.mkdirSync(path.join(root, "custom-folder"));
  fs.mkdirSync(path.join(root, "tiny-q8"));
  fs.writeFileSync(path.join(root, "index.json"), JSON.stringify({
    version: 1, models: { "tiny-q8": { folder: "custom-folder", dtype: "q8" } },
  }));
  const viaIndex = findLocalModelDir(root, "tiny-q8", manifest);
  assert.equal(viaIndex.dir, path.join(root, "custom-folder"));
  assert.equal(viaIndex.fromIndex, true);

  const root2 = tmp();
  fs.mkdirSync(path.join(root2, "tiny-q8"));
  const viaName = findLocalModelDir(root2, "tiny-q8", manifest);
  assert.equal(viaName.dir, path.join(root2, "tiny-q8"));

  const root3 = tmp();
  fs.mkdirSync(path.join(root3, "assets", "models", "tiny-q8"), { recursive: true });
  const viaAssets = findLocalModelDir(root3, "tiny-q8", manifest);
  assert.equal(viaAssets.dir, path.join(root3, "assets", "models", "tiny-q8"));

  const root4 = tmp();
  assert.throws(
    () => findLocalModelDir(root4, "tiny-q8", manifest),
    (e) => e.message.includes(path.join(root4, "tiny-q8"))
      && e.message.includes(path.join(root4, "assets", "models", "tiny-q8")),
  );
});

test("manifest model under --models checks size and sha256", async () => {
  const manifest = makeManifest();
  const modelsDir = tmp();
  writeDir(path.join(modelsDir, "tiny-q8"), FILES);
  const nf = noFetch();
  const res = await resolveAndPrepareWhisper({
    spec: "tiny-q8", dtype: "q8", manifest, modelsDir, cacheDir: tmp(),
    endpoint: "http://127.0.0.1:9", offline: true, fetchFn: nf.fn,
  });
  assert.equal(nf.calls(), 0);
  assert.equal(res.files.length, manifest.models["tiny-q8"].files.length);

  const config = path.join(modelsDir, "tiny-q8", "config.json");
  const corrupted = Buffer.from(FILES["config.json"]);
  corrupted[0] ^= 0xff;
  fs.writeFileSync(config, corrupted);
  await assert.rejects(
    resolveAndPrepareWhisper({
      spec: "tiny-q8", dtype: "q8", manifest, modelsDir, cacheDir: tmp(),
      endpoint: "http://127.0.0.1:9", offline: true, fetchFn: nf.fn,
    }),
    /damaged: config\.json/,
  );
});

test("non-manifest model under --models checks required files only and says hashes were not checked", async () => {
  const modelsDir = tmp();
  const required = {
    "config.json": Buffer.from('{"vocab_size":51865}'),
    "generation_config.json": Buffer.from('{"is_multilingual":true}'),
    "preprocessor_config.json": Buffer.from('{}'),
    "tokenizer.json": Buffer.from('{}'),
    "tokenizer_config.json": Buffer.from('{}'),
    "onnx/encoder_model_quantized.onnx": Buffer.from("anything"),
    "onnx/decoder_model_merged_quantized.onnx": Buffer.from("anything2"),
  };
  writeDir(path.join(modelsDir, "myrepo"), required);
  const logs = [];
  const res = await resolveAndPrepareWhisper({
    spec: "acme/myrepo", dtype: "q8", manifest: makeManifest(), modelsDir, cacheDir: tmp(),
    endpoint: "http://127.0.0.1:9", offline: true, fetchFn: noFetch().fn, log: (l) => logs.push(l),
  });
  assert.equal(res.files.length, 7);
  assert.equal(res.multilingual, true);
  assert.equal(res.folderName, "myrepo");
  assert.ok(logs.some((l) => l.includes("non-manifest model from --models, hashes not checked")));
});

test("detectMultilingual uses is_multilingual, else the vocabulary size", () => {
  const dir = tmp();
  fs.writeFileSync(path.join(dir, "generation_config.json"), JSON.stringify({ is_multilingual: true }));
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ vocab_size: 51864 }));
  assert.equal(detectMultilingual(dir), true);
  fs.writeFileSync(path.join(dir, "generation_config.json"), JSON.stringify({ is_multilingual: false }));
  assert.equal(detectMultilingual(dir), false);
  fs.writeFileSync(path.join(dir, "generation_config.json"), JSON.stringify({}));
  assert.equal(detectMultilingual(dir), false);
  fs.writeFileSync(path.join(dir, "config.json"), JSON.stringify({ vocab_size: 51865 }));
  assert.equal(detectMultilingual(dir), true);
});

test("safeFolderName keeps a folder name valid as a Transformers.js local model id", () => {
  assert.equal(safeFolderName("acme--repo-01234567"), "acme-repo-01234567");
  assert.equal(safeFolderName("local-my model--v2-01234567"), "local-my-model-v2-01234567");
  assert.equal(safeFolderName("a..b"), "a.b");
  assert.ok(safeFolderName("x".repeat(200)).length <= 96);
  assert.equal(safeFolderName("--"), "model");
});

test("availableDtypesInFiles pairs encoder and decoder suffixes", () => {
  assert.deepEqual(availableDtypesInFiles([
    "onnx/encoder_model_quantized.onnx",
    "onnx/decoder_model_merged_quantized.onnx",
    "onnx/encoder_model.onnx",
    "onnx/decoder_model_merged.onnx",
    "onnx/encoder_model_q4.onnx",
    "onnx/decoder_model_merged_q4.onnx",
  ]), ["fp32", "q4", "q8"]);
});

test("safeFetchWithToken follows manual redirects and gates the Authorization header", async () => {
  const seen = [];
  const srvB = await startServer((req, res) => { res.writeHead(200); res.end("ok"); });
  const srvA = await startServer((req, res) => {
    seen.push(req.headers.authorization);
    res.writeHead(302, { location: `${srvB.url}/final` });
    res.end();
  });
  try {
    const res = await safeFetchWithToken(`${srvA.url}/start`, {
      endpointOrigin: srvA.origin, token: "tok", fetchFn: globalThis.fetch,
    });
    assert.equal(res.status, 200);
    assert.equal(seen[0], "Bearer tok");
    assert.equal(srvB.requests[0].auth, undefined);
  } finally {
    await srvA.close();
    await srvB.close();
  }
});
