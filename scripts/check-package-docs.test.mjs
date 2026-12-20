import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { markdownLinks, checkLinks } from "./check-package-docs.mjs";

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
