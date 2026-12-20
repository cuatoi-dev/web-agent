---
title: Airgap and bundling
---

# Airgap and bundling

This page explains how the package ships inside an airgapped host that has
no network access at install or at runtime.

## The resolver has no way to reach the network

`$ref` resolution lives in `src/resolve-local-refs.ts`, inside this package.
It follows a `$ref` only when the ref starts with `#/`, and resolves it against
the same in-memory document. The module contains no `fetch`, no `import()`,
no file API and no URL handling, so an external reference cannot be followed. This
is a property of the code, not a setting — there is nothing to misconfigure.

The package has one runtime dependency, `@cuatoi/web-agent-core`.

## What a broken or external `$ref` does

When you load a source, the parse function resolves every `$ref` that a
**whitelisted** operation reaches. It uses `resolveRefObject` for a parameter or
a request body, and `resolveSchema` for a schema. The source load fails in two
cases:

- The `$ref` does not start with `#/`, for example an `https://` URL or another
  file: `operation <id>: external $ref "<ref>" is not supported`.
- The local `$ref` points to nothing, for example
  `#/components/schemas/Gone`: `operation <id>: unresolved $ref "<ref>"`.

The parse function does not resolve operations that are not whitelisted. A
broken `$ref` in an unused operation does not stop the load.

`resolveLocalRefs`, an internal function of the same module, does not throw. It
leaves an external or unresolved `$ref` in the document as written.

## The guard

The "rejects an external `$ref` reached by a whitelisted operation and never
fetches it" test spies on `globalThis.fetch` and asserts
`expect(fetchSpy).not.toHaveBeenCalled()`. **This test must never be weakened
to make an example work** — it is the standing proof that the package makes
zero network calls while parsing.

## Nothing is fetched at install or build

At runtime this package requests only two things: the host's own `specUrl`,
and the operation URLs derived from it. Those are the two `resolveApiFetch`
call sites — `fetchOpenApiDocument` for the document, and the operation
executor for each request. Everything else ships in the npm tarball, and the
only runtime dependency is `@cuatoi/web-agent-core`.

## Bundling

The resolver is a first-party module of this package, reached through a normal
static import. There is no dynamic `import()` and no separate chunk to configure,
so a host bundler needs no special setting for it.

This package has no dynamic `import()`, and a lazy import would buy nothing:
`apps/docs-site/webpack.config.cjs` sets
`parser: { javascript: { dynamicImportMode: "eager" } }`, which inlines every
dynamic import, and `apps/cat-store/webpack.config.js` sets
`splitChunks.chunks: 'all'` with a fixed `vendors` chunk name, which hoists
asynchronously imported `node_modules` code into the one initial bundle. Neither
host loads this code lazily.

## Documents must be objects, not strings

`parseOpenApiOperations` takes a parsed document (`Record<string, unknown>`).
`fetchOpenApiDocument` produces one with `response.json()`. A YAML or JSON
**string** is not parsed. Pass a parsed document. This package ships no YAML
parser, so it has no `yaml` dependency.