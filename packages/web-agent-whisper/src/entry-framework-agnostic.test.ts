import { describe, it, expect, afterAll } from "vitest";
import path from "path";

// esbuild checks `new TextEncoder().encode("") instanceof Uint8Array` at module load time.
// In jsdom environment, globalThis.Uint8Array is replaced with jsdom's window Uint8Array,
// while TextEncoder returns Node's realm Uint8Array. Restore Node's Uint8Array before importing esbuild.
const origUint8Array = globalThis.Uint8Array;
const nodeUint8ArrayProto = Object.getPrototypeOf(new TextEncoder().encode("")) as { constructor: typeof Uint8Array };
globalThis.Uint8Array = nodeUint8ArrayProto.constructor;

/** Framework packages the vanilla `.` entry must never reach. */
const FRAMEWORK = /^(@cuatoi\/web-agent-lit|lit-html|lit|@lit\/)/;

interface FrameworkImport { specifier: string; importer: string }

async function frameworkImportsOf(source: { entry: string } | { stdin: string }): Promise<FrameworkImport[]> {
  const esbuild = (await import("esbuild")).default;
  const seen: FrameworkImport[] = [];
  await esbuild.build({
    ...("entry" in source
      ? { entryPoints: [path.resolve(__dirname, source.entry)] }
      : { stdin: { contents: source.stdin, resolveDir: __dirname } }),
    bundle: true,
    write: false,
    format: "esm",
    platform: "browser",
    logLevel: "silent",
    plugins: [
      {
        name: "record-framework-imports",
        setup(build) {
          build.onResolve({ filter: /.*/ }, (args) => {
            if (args.kind === "entry-point") return null;
            if (args.path.startsWith(".") || path.isAbsolute(args.path)) return null;
            if (FRAMEWORK.test(args.path)) {
              seen.push({ specifier: args.path, importer: path.relative(__dirname, args.importer) });
            }
            return { path: args.path, external: true };
          });
        },
      },
    ],
  });
  return seen;
}

describe("whisper entry point", () => {
  afterAll(() => {
    globalThis.Uint8Array = origUint8Array;
  });

  it("the `.` entry reaches no framework package", async () => {
    expect(await frameworkImportsOf({ entry: "./index.ts" })).toEqual([]);
  }, 30_000); // esbuild bundles the whole graph; a busy host runs every package at once

  // Positive control: the same detector must fire on a graph that DOES import
  // lit-html, otherwise a green first assertion would prove nothing.
  it("the detector finds a framework import (positive control)", async () => {
    const found = await frameworkImportsOf({ stdin: 'import "lit-html";' });
    expect(found.map((f) => f.specifier)).toContain("lit-html");
  });
});
