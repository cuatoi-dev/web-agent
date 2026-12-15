// ---------------------------------------------------------------------------
// Find a relative path that leads outside the repository.
//
// A test that saves screenshots to a folder above the repository writes to,
// and names, a folder that is not part of this repository. Two checks use this
// helper, so they cannot drift apart:
//
//   - the `wa/no-path-outside-repo` lint rule, on every file eslint lints;
//   - `.githooks/check-repo-paths.mjs`, on every staged line of any file.
//
// A line that names such a path on purpose, for example as a documented bad
// example, can carry the marker "check-repo-paths: allow". pnpm-lock.yaml is
// skipped: it is generated, and its links are relative to each package folder.
// ---------------------------------------------------------------------------

import path from "node:path";

export const ALLOW_MARKER = "check-repo-paths: allow";
const SKIPPED_FILES = new Set(["pnpm-lock.yaml"]);

// A path token that starts with "..", for example "../x" or "../..".
// The look-behind and look-ahead skip "..." (spread) and prose like "end..".
const DOT_PATH = /(?<![\w.$~-])\.\.(?:\/\.\.)*(?:\/[\w@.\-/]*)?(?![\w.])/g;
// A string literal that holds only two dots, as path.join() takes them.
const DOT_LITERAL = /(["'`])\.\.\1/g;

/** Returns true when `ref`, read from the folder of `file`, leaves the repository. */
function escapesRepo(file, ref) {
  const resolved = path.posix.normalize(path.posix.join(path.posix.dirname(file), ref));
  return resolved === ".." || resolved.startsWith("../");
}

/**
 * Returns the path text that leads outside the repository, or null.
 *
 * @param {string} file  the file's path relative to the repository root, with "/" separators
 * @param {string} line  one line of the file
 */
export function findPathOutsideRepo(file, line) {
  if (SKIPPED_FILES.has(path.posix.basename(file)) || line.includes(ALLOW_MARKER)) return null;
  for (const m of line.matchAll(DOT_PATH)) {
    if (escapesRepo(file, m[0])) return m[0];
  }
  // path.join() with one literal per level: count those literals in the line.
  const literals = [...line.matchAll(DOT_LITERAL)].length;
  if (literals > 0 && escapesRepo(file, Array(literals).fill("..").join("/"))) {
    return `${literals} ".." segments`;
  }
  return null;
}
