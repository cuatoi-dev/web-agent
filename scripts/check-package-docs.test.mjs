import { describe, it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { createRequire } from "node:module";
import {
  markdownLinks, checkLinks, checkRepoRefs,
  coverageEntries, undocumentedNames, exportedNames, checkCoverage, entryDtsFiles,
} from "./check-package-docs.mjs";

const ts = createRequire(new URL("../packages/web-agent-core/package.json", import.meta.url))("typescript");

/** A throwaway package folder in the OS temp dir: { "rel/path": "content" }. */
function fixturePackage(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "check-docs-"));
  for (const [rel, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, rel)), { recursive: true });
    fs.writeFileSync(path.join(dir, rel), content);
  }
  return dir;
}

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

describe("export coverage", () => {
  it("coverageEntries keeps object entries with types, skips package.json, string targets and entries without types", () => {
    const exportsMap = {
      ".": { types: "./dist/index.d.ts", import: "./dist/index.js" },
      "./lit": { types: "./dist/lit/index.d.ts" },
      "./themes/*": "./src/themes/*",
      "./package.json": "./package.json",
      "./x": { import: "./dist/x.js" },
    };
    assert.deepEqual(coverageEntries({ exports: exportsMap }), [
      [".", "./dist/index.d.ts"],
      ["./lit", "./dist/lit/index.d.ts"],
    ]);
  });

  it("coverageEntries returns nothing for a package without an exports map", () => {
    assert.deepEqual(coverageEntries({ name: "browser" }), []);
  });

  it("undocumentedNames matches whole words only", () => {
    assert.deepEqual(undocumentedNames(["runTurn", "run", "Measure"], "Call `runTurn` and `Measure`."), ["run"]);
  });

  it("undocumentedNames does not count a longer name as the shorter one", () => {
    assert.deepEqual(undocumentedNames(["UIBlock"], "Only `UIBlockSchema` here."), ["UIBlock"]);
  });

  it("undocumentedNames is case-sensitive", () => {
    assert.deepEqual(undocumentedNames(["Measure"], "measure the result"), ["Measure"]);
  });

  it("exportedNames lists functions, types and export-star names of a .d.ts", () => {
    const dir = fixturePackage({
      "index.d.ts": 'export declare function a(): void;\nexport type B = string;\nexport * from "./c.js";\n',
      "c.d.ts": "export declare const c: number;\n",
    });
    assert.deepEqual(exportedNames(ts, path.join(dir, "index.d.ts")), ["B", "a", "c"]);
  });

  it("checkCoverage reports each name that no shipped README or docs page names", () => {
    const dir = fixturePackage({
      "package.json": JSON.stringify({ exports: { ".": { types: "./dist/index.d.ts" } } }),
      "dist/index.d.ts": "export declare function a(): void;\nexport type B = string;\nexport declare const c: number;\n",
      "README.md": "Use `a`.",
      "docs/x.md": "`B` is a type.",
      "src/notes.md": "`c` is named here, but src/ is not a docs page.",
    });
    const shipped = new Set(["package.json", "dist/index.d.ts", "README.md", "docs/x.md", "src/notes.md"]);
    assert.deepEqual(checkCoverage("packages/demo", dir, shipped, ts), {
      failures: ["packages/demo .: c is not documented"],
      names: 3,
    });
  });

  it("checkCoverage passes when every name is documented", () => {
    const dir = fixturePackage({
      "package.json": JSON.stringify({ exports: { ".": { types: "./dist/index.d.ts" } } }),
      "dist/index.d.ts": "export declare function a(): void;\n",
      "README.md": "Use `a`.",
    });
    assert.deepEqual(checkCoverage("packages/demo", dir, new Set(["README.md"]), ts), { failures: [], names: 1 });
  });

  it("checkCoverage tells you to build when the .d.ts is missing", () => {
    const dir = fixturePackage({
      "package.json": JSON.stringify({ exports: { ".": { types: "./dist/index.d.ts" } } }),
      "README.md": "Nothing built yet.",
    });
    assert.deepEqual(checkCoverage("packages/demo", dir, new Set(["README.md"]), ts), {
      failures: ["packages/demo .: ./dist/index.d.ts is missing, run pnpm -r build first"],
      names: 0,
    });
  });

  it("entryDtsFiles returns a plain types path unchanged", () => {
    assert.deepEqual(entryDtsFiles("/tmp/x", "./dist/index.d.ts"), ["./dist/index.d.ts"]);
  });

  it("entryDtsFiles expands a glob at any depth, sorted, with ./ paths", () => {
    const dir = fixturePackage({
      "dist/ui-blocks/renderer/b.d.ts": "export declare const b: number;\n",
      "dist/ui-blocks/renderer/a.d.ts": "export declare const a: number;\n",
      "dist/ui-blocks/top.d.ts": "export declare const top: number;\n",
      "dist/ui-blocks/renderer/a.js": "export const a = 1;\n",
    });
    assert.deepEqual(entryDtsFiles(dir, "./dist/ui-blocks/*.d.ts"), [
      "./dist/ui-blocks/renderer/a.d.ts",
      "./dist/ui-blocks/renderer/b.d.ts",
      "./dist/ui-blocks/top.d.ts",
    ]);
  });

  it("entryDtsFiles returns [] when a glob matches nothing", () => {
    const dir = fixturePackage({ "README.md": "empty" });
    assert.deepEqual(entryDtsFiles(dir, "./dist/embed/*.d.ts"), []);
  });

  it("checkCoverage checks every file a glob entry covers, once per name", () => {
    const dir = fixturePackage({
      "package.json": JSON.stringify({ exports: { "./ui-blocks/*": { types: "./dist/ui-blocks/*.d.ts" } } }),
      "dist/ui-blocks/renderer/a.d.ts": "export declare function a(): void;\nexport type Shared = string;\n",
      "dist/ui-blocks/top.d.ts": "export type Shared = string;\nexport declare const b: number;\n",
      "README.md": "Use `a`.",
    });
    assert.deepEqual(checkCoverage("packages/demo", dir, new Set(["README.md"]), ts), {
      failures: [
        "packages/demo ./ui-blocks/*: Shared is not documented",
        "packages/demo ./ui-blocks/*: b is not documented",
      ],
      names: 3,
    });
  });

  it("checkCoverage reports a glob entry that matches no built file", () => {
    const dir = fixturePackage({
      "package.json": JSON.stringify({ exports: { "./x/*": { types: "./dist/x/*.d.ts" } } }),
      "README.md": "Nothing built yet.",
    });
    assert.deepEqual(checkCoverage("packages/demo", dir, new Set(["README.md"]), ts), {
      failures: ["packages/demo ./x/*: no built .d.ts matches ./dist/x/*.d.ts, run pnpm -r build first"],
      names: 0,
    });
  });
});
