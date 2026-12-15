// RuleTester cases for `wa/no-path-outside-repo`.
//
// Run with `node --test` (see `packages/web-agent-lit/package.json`). Each
// case sets a file path under a fixed root, because whether a path leaves the
// repository depends on how deep the file is. The case lines hold paths that
// leave the repository on purpose, so each carries the allow marker that the
// pre-commit hook honours.
import { describe, it } from "node:test";
import { RuleTester } from "eslint";
import rule from "./no-path-outside-repo.mjs";

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: "latest", sourceType: "module" },
});

const root = "/repo";
const options = [{ root }];
const spec = `${root}/packages/web-agent-browser/e2e/x.spec.ts`;
const messageId = "outside";

ruleTester.run("no-path-outside-repo", rule, {
  valid: [
    // Three levels up from packages/<pkg>/e2e is the repository root.
    { code: 'const dir = "../../../eslint-rules";', filename: spec, options }, // check-repo-paths: allow
    // A sibling package, still inside the repository.
    { code: 'import x from "../../web-agent-core/src/a.js";', filename: spec, options },
    // Three ".." literals reach the root, not past it. // check-repo-paths: allow
    { code: 'path.join(__dirname, "..", "..", "..");', filename: spec, options }, // check-repo-paths: allow
    // Spread syntax and prose dots are not paths.
    { code: "const a = [...b]; // wait..", filename: spec, options },
    // A documented bad example carries the allow marker.
    {
      code: '// "../../../../tasks/x" (check-repo-paths: allow)',
      filename: spec,
      options,
    },
  ],
  invalid: [
    {
      // The leak this rule was written for.
      code: 'const ARTIFACTS_DIR = path.resolve(__dirname, "../../../../../tasks/artifacts/x");', // check-repo-paths: allow
      filename: spec,
      options,
      errors: [{ messageId, line: 1 }],
    },
    {
      // Four ".." literals from packages/<pkg>/e2e leave the repository. // check-repo-paths: allow
      code: ["const a = 1;", 'path.join(__dirname, "..", "..", "..", "..");'].join("\n"), // check-repo-paths: allow
      filename: spec,
      options,
      errors: [{ messageId, line: 2 }],
    },
    {
      // A path in a comment is reported too.
      code: "// see ../../../../temp/notes.md", // check-repo-paths: allow
      filename: spec,
      options,
      errors: [{ messageId, line: 1 }],
    },
  ],
});
