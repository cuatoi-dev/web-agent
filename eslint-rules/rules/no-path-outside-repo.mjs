// ---------------------------------------------------------------------------
// wa/no-path-outside-repo
//
// A relative path must not lead outside the repository. A test that saves its
// screenshots to a folder above the repository writes into, and names, a
// folder that is not part of this repository.
//
// The rule scans the file text, not the AST, so it also finds such a path in
// a comment or a template string. The matching lives in
// `lib/repo-path.mjs`, shared with `.githooks/check-repo-paths.mjs`, which
// makes the same check on every staged file at commit time.
// ---------------------------------------------------------------------------

import path from "node:path";
import { findPathOutsideRepo, ALLOW_MARKER } from "../lib/repo-path.mjs";

export default {
  meta: {
    type: "problem",
    docs: {
      description: "Never use a relative path that leads outside the repository.",
    },
    schema: [
      {
        type: "object",
        properties: { root: { type: "string" } },
        additionalProperties: false,
      },
    ],
    messages: {
      outside:
        "`{{ref}}` leads outside the repository. Keep the file inside it, for example with testInfo.outputPath() in a Playwright test. If the line names the path on purpose, add the comment `" +
        ALLOW_MARKER +
        "`.",
    },
  },
  create(context) {
    const root = context.options[0]?.root ?? process.cwd();
    const filename = context.filename ?? context.getFilename();
    const file = path.relative(root, filename).split(path.sep).join("/");
    return {
      Program() {
        const lines = context.sourceCode.lines;
        lines.forEach((line, i) => {
          const ref = findPathOutsideRepo(file, line);
          if (ref) {
            context.report({
              loc: { start: { line: i + 1, column: 0 }, end: { line: i + 1, column: line.length } },
              messageId: "outside",
              data: { ref },
            });
          }
        });
      },
    };
  },
};
