import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { markdownLinks, checkLinks, checkRepoRefs } from "./check-package-docs.mjs";

const shipped = new Set([
  "README.md",
  "docs/a.md",
  "docs/b.md",
  "src/README.md",
  "src/themes/TOKENS.md",
]);
const label = "packages/demo";
const mdPath = "docs/a.md";

describe("markdownLinks", () => {
  it("finds an inline link with its 1-based line", () => {
    const result = markdownLinks("a\n[x](./b.md)\n");
    assert.deepEqual(result, [{ line: 2, target: "./b.md" }]);
  });

  it("strips a link title", () => {
    const result = markdownLinks('[x](./b.md "Title")');
    assert.deepEqual(result, [{ line: 1, target: "./b.md" }]);
  });

  it("finds an HTML anchor href", () => {
    const result = markdownLinks('<a href="./c.md">c</a>');
    assert.deepEqual(result, [{ line: 1, target: "./c.md" }]);
  });

  it("ignores links inside backtick and tilde fences", () => {
    const text = [
      "```",
      "[x](../../out.md)", // check-repo-paths: allow
      "```",
      "~~~",
      "[z](../../z.md)", // check-repo-paths: allow
      "~~~",
      "[y](./y.md)",
    ].join("\n");
    const result = markdownLinks(text);
    assert.deepEqual(result, [{ line: 7, target: "./y.md" }]);
  });

  it("finds two links on one line", () => {
    const result = markdownLinks("[a](./a.md) and [b](./b.md)");
    assert.deepEqual(result, [
      { line: 1, target: "./a.md" },
      { line: 1, target: "./b.md" },
    ]);
  });
});

describe("checkLinks", () => {
  it("reports a link that leaves the package", () => {
    // Fixture strings name a path outside the package on purpose.
    const failures = checkLinks(label, mdPath, "[x](../../web-agent-core/docs/tools.md)", shipped); // check-repo-paths: allow
    assert.deepEqual(failures, [
      "packages/demo/docs/a.md:1 link leaves the package: ../../web-agent-core/docs/tools.md", // check-repo-paths: allow
    ]);
  });

  it("skips external, mailto and in-page links", () => {
    const text = "[a](https://x.org/p) [b](http://x.org) [c](mailto:a@b.c) [d](#sec)";
    assert.deepEqual(checkLinks(label, mdPath, text, shipped), []);
  });

  it("accepts a shipped sibling with an anchor", () => {
    assert.deepEqual(checkLinks(label, mdPath, "[b](./b.md#part)", shipped), []);
  });

  it("accepts links up to the package root", () => {
    const text = "[r](../README.md) [t](../src/themes/TOKENS.md)";
    assert.deepEqual(checkLinks(label, mdPath, text, shipped), []);
  });

  it("accepts a folder link that has a README", () => {
    const text = "[s](../src/) [s2](../src)";
    assert.deepEqual(checkLinks(label, mdPath, text, shipped), []);
  });

  it("reports a target that does not ship", () => {
    const failures = checkLinks(label, mdPath, "[m](./missing.md)", shipped);
    assert.deepEqual(failures, [
      "packages/demo/docs/a.md:1 link target does not ship: ./missing.md",
    ]);
  });

  it("reports the right line in a multi-line file", () => {
    const failures = checkLinks(label, mdPath, "one\ntwo\n[x](../../out.md)", shipped); // check-repo-paths: allow
    assert.equal(failures.length, 1);
    assert.ok(failures[0].startsWith("packages/demo/docs/a.md:3 "));
  });
});

describe("checkRepoRefs", () => {
  it("reports a backticked path with a line number", () => {
    const failures = checkRepoRefs(label, mdPath, "see `src/foo.ts:12`");
    assert.deepEqual(failures, [
      "packages/demo/docs/a.md:1 repository reference: src/foo.ts:12",
    ]);
  });

  it("reports an apps/ path", () => {
    const failures = checkRepoRefs(label, mdPath, "wired in apps/cat-store/src/x.ts");
    assert.equal(failures.length, 1);
    assert.ok(failures[0].startsWith("packages/demo/docs/a.md:1 repository reference: "));
  });

  it("reports another package's path", () => {
    const failures = checkRepoRefs(label, mdPath, "see `packages/web-agent-core/src/a.ts`");
    assert.equal(failures.length, 1);
    assert.ok(failures[0].includes("repository reference: packages/web-agent-"));
  });

  it("reports this host's ports, token and repo wording", () => {
    const text = [
      "at localhost:30000/x",
      "at localhost:28780/y",
      "the key WEB_AGENT_TOKEN",
      "the wiring in this repo",
    ].join("\n");
    const failures = checkRepoRefs(label, mdPath, text);
    assert.deepEqual(failures.map((f) => Number(f.split(":")[1].split(" ")[0])), [1, 2, 3, 4]);
  });

  it("ignores a URL that contains the patterns", () => {
    const text = "[link](https://example.com/apps/foo) and https://example.com/packages/web-agent-core/x";
    assert.deepEqual(checkRepoRefs(label, mdPath, text), []);
  });

  it("ignores a reference inside a fenced code block", () => {
    const text = ["```", "see `src/foo.ts:12`", "```"].join("\n");
    assert.deepEqual(checkRepoRefs(label, mdPath, text), []);
  });

  it("accepts clean prose", () => {
    const text = "Install the package and pass `src/config.ts` as the path.";
    assert.deepEqual(checkRepoRefs(label, mdPath, text), []);
  });

  it("reports a bare src/ path for web-agent-browser only", () => {
    const text = "See `src/content.ts` for details.";
    const browserFails = checkRepoRefs("packages/web-agent-browser", "docs/a.md", text);
    assert.equal(browserFails.length, 1);
    assert.ok(browserFails[0].includes("repository reference: src/"));
    assert.deepEqual(checkRepoRefs("packages/web-agent-core", "docs/a.md", text), []);
  });

  it("ignores a src/ path inside a URL for web-agent-browser", () => {
    const text = "See [content.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-browser/src/content.ts).";
    assert.deepEqual(checkRepoRefs("packages/web-agent-browser", "docs/a.md", text), []);
  });

  it("allows apps/ virtual paths in a starter AGENTS.md while still checking other rules", () => {
    const path = "brand/agents/tesagent.home/AGENTS.md";
    assert.deepEqual(checkRepoRefs("packages/web-agent-browser", path, "- `apps/<app>/AGENTS.md`"), []);
    const srcFail = checkRepoRefs("packages/web-agent-browser", path, "See `src/content.ts`.");
    assert.equal(srcFail.length, 1);
    const lineFail = checkRepoRefs("packages/web-agent-browser", path, "See `foo.ts:12`.");
    assert.equal(lineFail.length, 1);
  });
});
