#!/usr/bin/env node
// Checks the Markdown that each package under packages/ really ships to npm.
// Rule 1: a relative link must not leave its package. On npm each package
// is installed alone, so such a link is broken.
// Rule 2: a relative link must point at a file that ships.
// Rule 3: a shipped doc must not cite a repository-only path, line number or
// host setting. Tasks 007-008 add more rules; reuse shippedFiles() and markdownLinks().
// Node standard library only. "npm pack --dry-run" makes no network call.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

/** Package folders in a packages directory. Entries without a package.json (such as .gitkeep) are skipped. */
export function listPackageDirs(packagesDir = path.join(REPO_ROOT, "packages")) {
  return fs.readdirSync(packagesDir)
    .map((name) => path.join(packagesDir, name))
    .filter((dir) => fs.existsSync(path.join(dir, "package.json")))
    .sort();
}

/** The package-relative paths npm would put in the tarball, as a Set. */
export function shippedFiles(pkgDir) {
  const out = execFileSync("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
    cwd: pkgDir,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  });
  return new Set(JSON.parse(out)[0].files.map((f) => f.path));
}

/** Every Markdown link in the text, outside fenced code blocks: [{ line (1-based), target }]. */
export function markdownLinks(text) {
  const links = [];
  let inFence = false;
  text.split("\n").forEach((lineText, i) => {
    if (/^\s*(```|~~~)/.test(lineText)) { inFence = !inFence; return; }
    if (inFence) return;
    const re = /\]\(([^)\s]+)(?:\s+"[^"]*")?\)|<a\s[^>]*href="([^"]+)"/g;
    for (const m of lineText.matchAll(re)) links.push({ line: i + 1, target: m[1] ?? m[2] });
  });
  return links;
}

/** Applies rules 1 and 2 to one shipped Markdown file. Returns failure strings. */
export function checkLinks(label, mdPath, text, shipped) {
  const failures = [];
  for (const { line, target } of markdownLinks(text)) {
    if (/^(https?:|mailto:|#)/.test(target)) continue;
    const file = target.split("#")[0];
    const resolved = path.posix
      .normalize(path.posix.join(path.posix.dirname(mdPath), file))
      .replace(/\/$/, "");
    if (resolved === ".." || resolved.startsWith("../")) {
      failures.push(`${label}/${mdPath}:${line} link leaves the package: ${target}`);
    } else if (!shipped.has(resolved) && !shipped.has(`${resolved}/README.md`)) {
      failures.push(`${label}/${mdPath}:${line} link target does not ship: ${target}`);
    }
  }
  return failures;
}

/** Patterns that make sense only inside the repository, not in a package's docs. */
const APPS_RULE = /(^|[\s(`])apps\//;
export const REPO_REF = [
  /`[^`\s]*\.(ts|js|mjs|cjs|css|json|md)`?:\d+/,          // a path with a line number
  APPS_RULE,                                               // an apps/ path
  /(^|[\s(`])packages\/web-agent-/,                       // another package's path
  /localhost:(28780|30000)|WEB_AGENT_TOKEN|in this repo/, // this host's setup
];

/** Extra rules for packages that do not ship src/ (web-agent-browser). */
export const BROWSER_REPO_REF = [
  /`src\//,                                               // bare src/ path outside a URL
];

/** Packages whose docs still hold repository references. */
export const PENDING = [];

/** Starter agent workspace files use virtual paths such as apps/<app>/, not repository paths. */
const STARTER_AGENTS_MD = /^brand\/agents\/[^/]+\.home\/AGENTS\.md$/;

/** Applies the repository-reference rules to one shipped Markdown file. Returns failure strings. */
export function checkRepoRefs(label, mdPath, text) {
  const failures = [];
  const rules = label === "packages/web-agent-browser"
    ? [...REPO_REF, ...BROWSER_REPO_REF]
    : REPO_REF;
  const skipApps = STARTER_AGENTS_MD.test(mdPath);
  let inFence = false;
  text.split("\n").forEach((lineText, i) => {
    if (/^\s*(```|~~~)/.test(lineText)) { inFence = !inFence; return; }
    if (inFence) return;
    const masked = lineText.replace(/https?:\/\/[^\s)`]+/g, (url) => " ".repeat(url.length));
    for (const rule of rules) {
      if (skipApps && rule === APPS_RULE) continue;
      const m = masked.match(rule);
      if (m) failures.push(`${label}/${mdPath}:${i + 1} repository reference: ${m[0].replace(/`/g, "").trim()}`);
    }
  });
  return failures;
}

export function main(root = REPO_ROOT, packagesDir = path.join(root, "packages")) {
  const failures = [];
  let files = 0;
  let links = 0;
  for (const pkgDir of listPackageDirs(packagesDir)) {
    const label = path.relative(path.dirname(packagesDir), pkgDir).split(path.sep).join("/"); // e.g. packages/web-agent-dom
    const pending = PENDING.includes(label);
    const shipped = shippedFiles(pkgDir);
    for (const md of [...shipped].filter((p) => p.endsWith(".md")).sort()) {
      const text = fs.readFileSync(path.join(pkgDir, md), "utf8");
      files += 1;
      links += markdownLinks(text).length;
      failures.push(...checkLinks(label, md, text, shipped));
      if (!pending) failures.push(...checkRepoRefs(label, md, text));
    }
  }
  for (const f of failures) console.error(f);
  if (failures.length > 0) {
    console.error(`check:docs: ${failures.length} problem(s)`);
    return 1;
  }
  console.log(`check:docs: ${files} files, ${links} links, OK`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(REPO_ROOT, process.argv[2] ? path.resolve(process.argv[2]) : undefined));
}
