#!/usr/bin/env node
// Blocks a commit that adds a relative path leading outside this repository,
// such as a test that saves screenshots to a folder above the repository.
// The `wa/no-path-outside-repo` lint rule makes the same check on the files
// eslint lints; this hook covers every staged file. Both use
// eslint-rules/lib/repo-path.mjs.
//
// Usage:
//   node .githooks/check-repo-paths.mjs            check the staged changes
//   node .githooks/check-repo-paths.mjs --all      check every tracked file
import { execFileSync } from "node:child_process";
import { findPathOutsideRepo } from "../eslint-rules/lib/repo-path.mjs";

const git = (...args) =>
  execFileSync("git", args, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024 });

function* stagedLines() {
  const diff = git("diff", "--cached", "-U0", "--no-color", "--diff-filter=ACMR");
  let file = null;
  let lineNo = 0;
  for (const raw of diff.split("\n")) {
    if (raw.startsWith("+++ ")) {
      file = raw === "+++ /dev/null" ? null : raw.slice(6);
    } else if (raw.startsWith("@@")) {
      lineNo = Number(/\+(\d+)/.exec(raw)?.[1] ?? 0);
    } else if (file && raw.startsWith("+")) {
      yield { file, lineNo, text: raw.slice(1) };
      lineNo += 1;
    }
  }
}

function* trackedLines() {
  const out = git("grep", "-n", "-I", "--no-color", "-e", "\\.\\.");
  for (const raw of out.split("\n")) {
    const m = /^(.*?):(\d+):(.*)$/.exec(raw);
    if (m) yield { file: m[1], lineNo: Number(m[2]), text: m[3] };
  }
}

const lines = process.argv.includes("--all") ? trackedLines() : stagedLines();
const problems = [];
for (const { file, lineNo, text } of lines) {
  const hit = findPathOutsideRepo(file, text);
  if (hit) problems.push(`  ${file}:${lineNo}: ${hit}`);
}

if (problems.length > 0) {
  console.error("pre-commit: these lines use a relative path that leads outside the repository:");
  console.error(problems.join("\n"));
  console.error("Write the file inside the repository instead, for example with testInfo.outputPath() in a Playwright test.");
  process.exit(1);
}
