# Contributing to web-agent

This page explains how to set up the repository, run the checks and follow the
code rules.

## How to contribute

1. Fork the repository on GitHub.
2. Create a branch in your fork.
3. Make the change, with tests.
4. Open a pull request against `main`.

Keep a pull request small and about one change. Say what changes and why.

## Set up your clone

You need Node.js 24 and pnpm 10.33.0. The version is pinned in `packageManager`
in the root `package.json` file.

```bash
git clone https://github.com/cuatoi-dev/web-agent.git
cd web-agent
pnpm install
git config core.hooksPath .githooks
```

Run every pnpm command from the repository root. It is the pnpm workspace root,
and it holds the only `pnpm-lock.yaml` file.

The pre-commit hook runs [gitleaks](https://github.com/gitleaks/gitleaks) on the
staged change and blocks a commit that contains a secret. Install gitleaks
before your first commit, or the hook blocks every commit.

## Build and test

```bash
pnpm build        # typecheck and build
pnpm test         # fast unit tests
pnpm test:dom     # unit tests that mount DOM elements
pnpm lint
pnpm test:e2e:mock
```

The unit tests run in two tiers:

- `pnpm test` is the fast tier. It excludes `test-dom/`.
- `pnpm test:dom` runs the specs that mount an element and await its update
  (`await element.updateComplete`). A spec like that can hang instead of failing
  in a headless container, so it gets its own command and its own timeout.

Install the browser once for the end-to-end tests:

```bash
npx playwright install chromium
```

## Package-specific build and test notes

Each package has build and test notes that live here instead of in its shipped documentation.

### web-agent-lit

The package has a lit-html 1.x reference suite. `pnpm --filter
@cuatoi/web-agent-lit test:lit1` runs `vitest.config.lit1.ts`, which aliases
`lit-html` to `lit-html-v1` (`npm:lit-html@1.0.0`) and executes
`test-dom/**/*.lit1-compat.test.ts`.

The docs-site app uses two lit-html 1.x copies. `apps/docs-site/webpack.config.cjs`
points `lit-html` at `lit-html-v1` for the `web-agent-lit` source only. The alias
is non-exact on purpose, so it also rewrites `lit-html/directives/*`.
`src/engine/app.ts` uses the app's own `lit-html` 1.4.1, because `lit-element` v2
renders its templates with that copy. Do not point `app.ts` at `lit-html-v1`: the
pages then render as `[object Object]`.

The vendor-free checks for this package:

```bash
grep -rn '@material/web' packages/web-agent-lit/src   # nothing — @material/web only appears in apps/cat-store
grep -rn 'acme-' packages/web-agent-lit/src/chat-ui/  # must find nothing
```

### web-agent-charting

Two tests guard the import split.
`packages/web-agent-charting/src/entry-framework-agnostic.test.ts` walks the
real import graph with esbuild and asserts the `.` entry reaches no framework
package (`@cuatoi/web-agent-lit`, `lit-html`, `lit`, `@lit/`). The `./lit`
entry is the positive control: the same detector must find
`@cuatoi/web-agent-lit` there. Type-only imports do not count, because esbuild
erases them.

`packages/web-agent-charting/src/datasource/entry-no-runtime-deps.test.ts` runs
the same kind of walk but records every bare specifier, not only framework
ones, and asserts the `./datasource` entry reaches zero: no `chart.js`, no
`ajv`, no `@cuatoi/web-agent-core`. Its positive control is the `.` entry,
which reaches `ajv` (not `chart.js`; `chart.js` is imported only by the `./lit`
entry).

`chart-schema-drift.test.ts` forces each drift witness's schema property or
enum set to track the hand-written type.

### web-agent-whisper

The model files are not in the repository or in an npm package. `copy-assets`
downloads Whisper `base.en` and Silero VAD into the cache folder
`.cache/web-agent/models` under your home folder, checks every size and sha256,
and copies them to the host folder. `pnpm build` of `cat-store` runs
`copy-assets`, so a build on a machine with no network needs a filled cache or
`WEB_AGENT_MODELS_DIR` pointing to a folder made by `download-models`.

To try dictation without a host app, run the harness and open
`http://127.0.0.1:10046/`:

```bash
pnpm --filter @cuatoi/web-agent-whisper harness:build
pnpm --filter @cuatoi/web-agent-whisper exec node bin/copy-assets.mjs copy-assets harness/www/web-agent-whisper
pnpm --filter @cuatoi/web-agent-whisper harness:serve
```

The harness also serves `/bench.html`. That page runs the JFK clip cut to 3, 5
and 8 seconds, three times each, and shows the browser, the thread count, the
load time and the times. Open it on the maintainer's desktop machine.

`apps/cat-store/e2e/voice-dictation.mock.spec.ts` runs the real model on a recorded
clip through Chrome's fake microphone.

`pnpm-workspace.yaml` pins the versions of the ONNX Runtime packages and leaves out
`onnxruntime-node` and `sharp`. These overrides apply to this repository only. A
host app that installs from npm does not get them.

### web-agent-mcp

`apps/docs-site/webpack.config.cjs` sets `dynamicImportMode: "eager"`; the
docs-site does not use this package. `apps/cat-store/webpack.config.js` puts
every `node_modules` module into one `vendors` chunk, and its `index.html` loads
`vendors.js` with a `<script>` tag at page start. In the cat-store build the MCP
SDK is in `vendors.js`, and no separate `mcp-sdk-client` or `mcp-sdk-transport`
file exists.

### web-agent-openapi

The "rejects an external `$ref` reached by a whitelisted operation and never
fetches it" test spies on `globalThis.fetch` and asserts
`expect(fetchSpy).not.toHaveBeenCalled()`. Do not weaken it to make an example
work; it is the proof that the package makes zero network calls while parsing.

Both sample apps bundle this package eagerly. `apps/docs-site/webpack.config.cjs`
sets `parser: { javascript: { dynamicImportMode: "eager" } }`, which inlines
every dynamic import. `apps/cat-store/webpack.config.js` sets
`splitChunks.chunks: 'all'` with a fixed `vendors` chunk name, which hoists
asynchronously imported `node_modules` code into the one initial bundle. Neither
host loads this code lazily.

### web-agent-browser

#### Build and test from this repository

Build the extension before you run the end-to-end tests. The Playwright fixture
loads the unpacked extension from `dist/` (`packages/web-agent-browser/e2e/extension.fixture.ts`),
and `dist/` is not committed.

```bash
pnpm --filter @cuatoi/web-agent-browser build
pnpm --filter @cuatoi/web-agent-browser test
pnpm --filter @cuatoi/web-agent-browser test:e2e:mock
```

The build runs the type check, bundles the extension into `dist-template/`, then
builds the repository's own `brand/` into `dist/` (the `build` script in
`packages/web-agent-browser/package.json`). Load `dist/` unpacked to try it.

The default brand lists `http://localhost:10040/*` under `hosts`
(`packages/web-agent-browser/brand/plugin.yml`). That origin is the end-to-end
fixtures server. Playwright cannot select the Chrome permission prompt, so the
tests need that origin granted at install.

#### Build a brand package from a copy of this repository

If you work in this repository, you can build a brand package with the local
toolkit instead of the published one. Run the commands in steps 1 and 2 from the
root of the repository.

1. Build the extension once. This writes the bundles to `dist-template/`:

   ```bash
   pnpm --filter @cuatoi/web-agent-browser build
   ```

2. Create the brand package:

   ```bash
   node packages/web-agent-browser/bin/web-agent-brand.mjs init <folder>
   ```

3. Edit the brand as in steps 2 to 7 of the branding guide.
4. Build it. Run this in the brand package folder:

   ```bash
   node <path-to>/packages/web-agent-browser/bin/web-agent-brand.mjs build
   ```

The build copies `dist-template/` from the toolkit into your package's `dist/`.
Step 1 also builds the repository's own `brand/` into
`packages/web-agent-browser/dist/`.

## Code rules

These are the rules a pull request is most often asked to change. [`AGENTS.md`](AGENTS.md)
holds the same list for coding agents.

- **Dependencies point into core, never out of it.** Core must not import an
  enhancement package. A package's `.` entry must not reach a framework package;
  put a framework binding behind a subpath, such as
  `@cuatoi/web-agent-charting/lit`.
- **Add tool and skill sources through the seams.** Use `ToolProvider` and
  `SkillRegistry` on `SessionConfig`. Core has no built-in tool sources.
- **Take every colour, font and spacing value from a `--wa-*` token.** The
  `wa/*` ESLint rules under `eslint-rules/` enforce this.
- **Nothing may fetch at install time or at run time.** The packages run on
  networks with no internet access. A dynamic `import()` must use a literal
  specifier.
- **Put a spec that awaits `updateComplete` in the unit's `test-dom/` folder.**
  The `wa/dom-test-in-test-dom` rule enforces this.
- **Never write a unit test that reads a source file to check its text.** Write a
  lint rule under `eslint-rules/rules/` instead.

## Add a changeset

A change to a published package needs a changeset, so the release notes and the
version bump stay correct:

```bash
pnpm changeset
```

Choose the packages and the bump (`patch`, `minor` or `major`), write one line
about the change, and commit the generated file in `.changeset/`. A change to
either sample app needs no changeset; both are private and are not published.

## Pull request checklist

- [ ] Tests added or updated for the change.
- [ ] `pnpm test`, `pnpm test:dom` and `pnpm lint` pass.
- [ ] A changeset is added when a published package changes.
- [ ] No secret, credential or absolute path with a personal folder in the diff.
- [ ] `git diff --cached` read before the commit.

## Code of conduct

This project follows the [Contributor Covenant 2.1](CODE_OF_CONDUCT.md).
