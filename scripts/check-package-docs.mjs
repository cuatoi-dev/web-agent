#!/usr/bin/env node
// Checks the Markdown that each package under packages/ really ships to npm.
// Rule 1: a relative link must not leave its package. On npm each package
// is installed alone, so such a link is broken.
// Rule 2: a relative link must point at a file that ships.
// Rule 3: a shipped doc must not cite a repository-only path, line number or
// host setting.
// Rule 4: every name each export entry declares in its built .d.ts is named
// in the package's shipped README.md or docs/*.md. Needs `pnpm -r build` first.
// Node standard library only. "npm pack --dry-run" makes no network call.
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import { createRequire } from "node:module";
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

/** The export entries to check, as [entry, typesPath]. Skips "./package.json" and
 *  every entry whose target is a string (CSS and source files) or has no "types". */
export function coverageEntries(pkgJson) {
  return Object.entries(pkgJson.exports ?? {})
    .filter(([entry, target]) => entry !== "./package.json"
      && target !== null && typeof target === "object" && typeof target.types === "string")
    .map(([entry, target]) => [entry, target.types]);
}

/** Escapes the RegExp metacharacters of one literal string. */
function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** The built .d.ts files one export entry covers, as "./"-prefixed
 *  package-relative paths. A "*" matches at any depth, because a Node exports
 *  pattern lets "*" match "/" ("./ui-blocks/*" reaches
 *  dist/ui-blocks/renderer/*.d.ts). Returns [] when a glob matches nothing. */
export function entryDtsFiles(pkgDir, types) {
  if (!types.includes("*")) return [types];
  const star = types.indexOf("*");
  const dirPart = types.slice(0, star).replace(/[^/]*$/, "");
  const pattern = types.slice(star);
  const re = new RegExp("^" + pattern.split("*").map(escapeRe).join(".*") + "$");
  const dir = path.join(pkgDir, dirPart);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      const relToDir = path.relative(dir, full).split(path.sep).join("/");
      if (re.test(relToDir)) out.push("./" + path.relative(pkgDir, full).split(path.sep).join("/"));
    }
  };
  walk(dir);
  return out.sort();
}

/** The names that `docsText` does not contain as a whole word. */
export function undocumentedNames(names, docsText) {
  return names.filter((name) => !new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`).test(docsText));
}

/** Every name a built .d.ts file exports, sorted. `ts` is the TypeScript module. */
export function exportedNames(ts, dtsPath) {
  const program = ts.createProgram([dtsPath], { noEmit: true, skipLibCheck: true });
  const checker = program.getTypeChecker();
  const moduleSymbol = checker.getSymbolAtLocation(program.getSourceFile(dtsPath));
  return checker.getExportsOfModule(moduleSymbol).map((s) => s.name).sort();
}

/** Applies rule 4 to one package. Returns { failures, names } (names = how many were checked). */
export function checkCoverage(label, pkgDir, shipped, ts) {
  const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
  const docsText = [...shipped]
    .filter((p) => p === "README.md" || (p.startsWith("docs/") && p.endsWith(".md")))
    .sort()
    .map((p) => fs.readFileSync(path.join(pkgDir, p), "utf8"))
    .join("\n");
  const failures = [];
  let names = 0;
  for (const [entry, types] of coverageEntries(pkgJson)) {
    const files = entryDtsFiles(pkgDir, types);
    if (files.length === 0) {
      failures.push(`${label} ${entry}: no built .d.ts matches ${types}, run pnpm -r build first`);
      continue;
    }
    const seen = new Set();
    for (const file of files) {
      const dtsPath = path.join(pkgDir, file);
      if (!fs.existsSync(dtsPath)) {
        failures.push(`${label} ${entry}: ${file} is missing, run pnpm -r build first`);
        continue;
      }
      for (const name of exportedNames(ts, dtsPath)) seen.add(name);
    }
    const exported = [...seen].sort();
    names += exported.length;
    for (const name of undocumentedNames(exported, docsText)) {
      failures.push(`${label} ${entry}: ${name} is not documented`);
    }
  }
  return { failures, names };
}

export function main(root = REPO_ROOT, packagesDir = path.join(root, "packages")) {
  const failures = [];
  let files = 0;
  let links = 0;
  let exportNames = 0;
  const ts = createRequire(path.join(root, "packages/web-agent-core/package.json"))("typescript");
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
    const coverage = checkCoverage(label, pkgDir, shipped, ts);
    failures.push(...coverage.failures);
    exportNames += coverage.names;
  }
  for (const f of failures) console.error(f);
  if (failures.length > 0) {
    console.error(`check:docs: ${failures.length} problem(s)`);
    return 1;
  }
  console.log(`check:docs: ${files} files, ${links} links, ${exportNames} export names, OK`);
  return 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  process.exit(main(REPO_ROOT, process.argv[2] ? path.resolve(process.argv[2]) : undefined));
}
