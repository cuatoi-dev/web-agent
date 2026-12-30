import assert from "node:assert/strict";
import { spawnSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const REAL_SCRIPT = fileURLToPath(new URL("../bin/prepare.mjs", import.meta.url));
const sha = (buf) => createHash("sha256").update(buf).digest("hex");

const CONTENT = {
  "model-a/one.bin": Buffer.from("alpha-content-one"),
  "model-a/sub/two.json": Buffer.from('{"two":2}'),
  "model-b/three.txt": Buffer.from("third file"),
};

function makeManifest(sourceBase = "http://127.0.0.1:1") {
  const entry = (dest) => ({
    dest,
    source: `${sourceBase}/${dest}`,
    bytes: CONTENT[dest].length,
    sha256: sha(CONTENT[dest]),
  });
  return {
    models: {
      "model-a": { files: [entry("model-a/one.bin"), entry("model-a/sub/two.json")] },
      "model-b": { files: [entry("model-b/three.txt")] },
    },
  };
}

// Fresh package copy: bin/prepare.mjs + a synthetic manifest.json.
function setup(manifest = makeManifest()) {
  const root = mkdtempSync(path.join(os.tmpdir(), "prepare-test-"));
  mkdirSync(path.join(root, "bin"));
  copyFileSync(REAL_SCRIPT, path.join(root, "bin", "prepare.mjs"));
  writeFileSync(path.join(root, "manifest.json"), JSON.stringify(manifest));
  const fromDir = path.join(root, "src");
  for (const [dest, buf] of Object.entries(CONTENT)) {
    mkdirSync(path.dirname(path.join(fromDir, dest)), { recursive: true });
    writeFileSync(path.join(fromDir, dest), buf);
  }
  return { root, fromDir, models: path.join(root, "assets", "models") };
}

function run(root, args) {
  const r = spawnSync(process.execPath, [path.join(root, "bin", "prepare.mjs"), ...args], {
    encoding: "utf8",
  });
  return { code: r.status, out: r.stdout, err: r.stderr };
}

function runAsync(root, args) {
  return new Promise((resolve) => {
    const p = spawn(process.execPath, [path.join(root, "bin", "prepare.mjs"), ...args]);
    let out = "";
    let err = "";
    p.stdout.on("data", (d) => (out += d));
    p.stderr.on("data", (d) => (err += d));
    p.on("close", (code) => resolve({ code, out, err }));
  });
}

function listAll(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { recursive: true });
}

const SUMMARY = (n) => `${n} files ready under assets/models/, all sha256 verified`;

test("--from copies, verifies and prints the summary", () => {
  const { root, fromDir, models } = setup();
  const r = run(root, ["--from", fromDir]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(SUMMARY(3)));
  for (const [dest, buf] of Object.entries(CONTENT)) {
    assert.deepEqual(readFileSync(path.join(models, dest)), buf);
  }
});

test("--from with a missing source fails and leaves no .part", () => {
  const { root, models } = setup();
  mkdirSync(path.join(root, "empty"));
  const r = run(root, ["--from", path.join(root, "empty")]);
  assert.equal(r.code, 1);
  assert.match(r.err, /model-a\/one\.bin not found under --from dir/);
  assert.equal(listAll(models).filter((f) => f.endsWith(".part")).length, 0);
});

test("--from with a corrupted file fails, removes .part, keeps a valid target", () => {
  const { root, fromDir, models } = setup();
  assert.equal(run(root, ["--from", fromDir]).code, 0);
  const bad = Buffer.from(CONTENT["model-a/one.bin"]);
  bad[0] ^= 0xff;
  writeFileSync(path.join(fromDir, "model-a/one.bin"), bad);
  const r = run(root, ["--from", fromDir]);
  assert.equal(r.code, 1);
  assert.match(r.err, /model-a\/one\.bin: sha256 [0-9a-f]{64} != [0-9a-f]{64}/);
  assert.equal(listAll(models).filter((f) => f.endsWith(".part")).length, 0);
  assert.deepEqual(readFileSync(path.join(models, "model-a/one.bin")), CONTENT["model-a/one.bin"]);
});

test("--from with a wrong-size file reports the size mismatch", () => {
  const { root, fromDir } = setup();
  writeFileSync(path.join(fromDir, "model-a/one.bin"), "short");
  const r = run(root, ["--from", fromDir]);
  assert.equal(r.code, 1);
  assert.match(r.err, /model-a\/one\.bin: size 5 != 17/);
});

test("--check passes when every file is valid", () => {
  const { root, fromDir } = setup();
  assert.equal(run(root, ["--from", fromDir]).code, 0);
  const r = run(root, ["--check"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(SUMMARY(3)));
});

test("--check names a missing file and writes nothing", () => {
  const { root, models } = setup();
  const r = run(root, ["--check"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /model-a\/one\.bin missing — run prepare first/);
  assert.equal(existsSync(models), false);
});

test("--check reports a flipped byte and leaves the file untouched", () => {
  const { root, fromDir, models } = setup();
  assert.equal(run(root, ["--from", fromDir]).code, 0);
  const file = path.join(models, "model-b/three.txt");
  const bad = Buffer.from(CONTENT["model-b/three.txt"]);
  bad[0] ^= 0xff;
  writeFileSync(file, bad);
  const r = run(root, ["--check"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /model-b\/three\.txt: sha256 [0-9a-f]{64} != [0-9a-f]{64}/);
  assert.deepEqual(readFileSync(file), bad);
});

test("--model limits the work to one model; unknown model fails", () => {
  const { root, fromDir, models } = setup();
  const r = run(root, ["--from", fromDir, "--model", "model-b"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, new RegExp(SUMMARY(1)));
  assert.equal(existsSync(path.join(models, "model-a")), false);
  const bad = run(root, ["--model", "nope"]);
  assert.equal(bad.code, 1);
  assert.match(bad.err, /unknown model "nope" in manifest\.json/);
});

test("auto-download follows a redirect and fails cleanly on 404", async () => {
  const server = http.createServer((req, res) => {
    const dest = req.url.slice(1);
    if (dest.startsWith("redir/")) {
      res.writeHead(302, { location: `/${dest.slice(6)}` });
      res.end();
    } else if (dest === "model-b/three.txt") {
      res.writeHead(404);
      res.end();
    } else if (CONTENT[dest]) {
      res.writeHead(200);
      res.end(CONTENT[dest]);
    } else {
      res.writeHead(404);
      res.end();
    }
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const manifest = makeManifest(`${base}/redir`);
    const ok = setup(manifest);
    const r = await runAsync(ok.root, ["--model", "model-a"]);
    assert.equal(r.code, 0, r.err);
    assert.match(r.out, new RegExp(SUMMARY(2)));
    assert.deepEqual(readFileSync(path.join(ok.models, "model-a/one.bin")), CONTENT["model-a/one.bin"]);

    const nf = setup(makeManifest(base));
    const r404 = await runAsync(nf.root, ["--model", "model-b"]);
    assert.equal(r404.code, 1);
    assert.match(r404.err, /model-b\/three\.txt: HTTP 404 from http:\/\/127\.0\.0\.1:\d+\/model-b\/three\.txt/);
    assert.equal(listAll(nf.models).filter((f) => f.endsWith(".part")).length, 0);
  } finally {
    server.close();
  }
});

test("invalid arguments print usage and exit 1", () => {
  const { root } = setup();
  for (const args of [["--bogus"], ["--check", "--from", "x"], ["--from"], ["--model"], ["extra"]]) {
    const r = run(root, args);
    assert.equal(r.code, 1, args.join(" "));
    assert.match(r.err, /usage: node bin\/prepare\.mjs/);
  }
});
