/**
 * Local-only JSON Pointer `$ref` resolution for a single OpenAPI document.
 *
 * WHY THIS EXISTS: this package ships with a single runtime dependency
 * (`@cuatoi/web-agent-core`) and no third-party OpenAPI parser. This module
 * resolves local `$ref` pointers without fetching external documents.
 *
 * WHY IT IS AIRGAP-SAFE: a `$ref` is followed only when it starts with `#/`, and
 * it is resolved against the same in-memory document. There is no `fetch`, no
 * `import()`, no file API and no URL handling anywhere in this file, so an
 * external reference cannot be followed. That is a property of the code, not of
 * how it is configured. `resolveSchema` and `resolveRefObject` throw when a
 * whitelisted operation reaches an external or unresolved `$ref`.
 * `resolveLocalRefs` leaves external or unresolved refs in place.
 *
 * ATTRIBUTION: the resolution algorithm (the `$ref` follow loop with its key
 * merge, the visited-object set, the local/external split, and the JSON Pointer
 * unescape order) is adapted from `@scalar/openapi-parser` 0.28.10, file
 * `dist/utils/resolve-references.js` — https://github.com/scalar/scalar — used
 * under the MIT licence:
 *
 *   MIT License
 *
 *   Copyright (c) 2023-present Scalar
 *
 *   Permission is hereby granted, free of charge, to any person obtaining a copy
 *   of this software and associated documentation files (the "Software"), to deal
 *   in the Software without restriction, including without limitation the rights
 *   to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
 *   copies of the Software, and to permit persons to whom the Software is
 *   furnished to do so, subject to the following conditions:
 *
 *   The above copyright notice and this permission notice shall be included in all
 *   copies or substantial portions of the Software.
 *
 *   THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
 *   IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
 *   FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
 *   AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
 *   LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
 *   OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
 *   SOFTWARE.
 */

import type { JsonRecord } from "./types.js";

function isObjectLike(value: unknown): value is JsonRecord {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Unescape one JSON Pointer segment (RFC 6901). The order matters: `~1` becomes
 * `/` first, then `~0` becomes `~`. The other order turns `~01` into `/`.
 */
function unescapePointerSegment(segment: string): string {
  return decodeURI(segment.replace(/~1/g, "/").replace(/~0/g, "~"));
}

/** `"/paths/~1cats/get"` -> `["paths", "/cats", "get"]`. */
function pointerSegments(pointer: string): string[] {
  return pointer.split("/").slice(1).map(unescapePointerSegment);
}

/** Last unescaped segment of a local JSON Pointer, e.g. `"#/components/schemas/Node"` -> `"Node"`. */
function pointerName(ref: string): string {
  try {
    const segments = pointerSegments(ref.slice(1));
    return segments[segments.length - 1] ?? ref;
  } catch {
    const parts = ref.split("/");
    return parts[parts.length - 1] ?? ref;
  }
}

/**
 * Resolve a local JSON Pointer (`"#/..."`) against `root`. Returns `undefined`
 * when the ref does not start with `"#/"`, when the pointer addresses nothing,
 * or when percent-decoding fails.
 */
function resolveLocalPointer(ref: string, root: unknown): unknown {
  // Not local: another file, an absolute URL, or bare "#". Never followed, never fetched.
  if (!ref.startsWith("#/")) return undefined;
  try {
    return pointerSegments(ref.slice(1)).reduce<unknown>((accumulator, key) => {
      if (
        typeof accumulator !== "object" ||
        accumulator === null ||
        !Object.prototype.hasOwnProperty.call(accumulator, key)
      ) {
        throw new Error("unresolved pointer");
      }
      return (accumulator as JsonRecord)[key];
    }, root);
  } catch {
    // A malformed percent-escape also lands here, via `decodeURI`.
    return undefined;
  }
}

function resolveNode(
  node: unknown,
  doc: Record<string, unknown>,
  operationId: string,
  path: readonly string[],
  strict: boolean,
): unknown {
  if (Array.isArray(node)) {
    return node.map((child) => resolveNode(child, doc, operationId, path, strict));
  }
  if (!isObjectLike(node)) {
    return node;
  }
  if (typeof node["$ref"] === "string") {
    const ref = node["$ref"];
    if (!ref.startsWith("#/")) {
      if (strict) {
        throw new Error(`operation ${operationId}: external $ref "${ref}" is not supported`);
      }
      return { ...node };
    }
    if (path.includes(ref)) {
      return {
        type: "object",
        description: `${pointerName(ref)} (recursive, not expanded)`,
      };
    }
    const target = resolveLocalPointer(ref, doc);
    if (target === undefined) {
      if (strict) {
        throw new Error(`operation ${operationId}: unresolved $ref "${ref}"`);
      }
      return { ...node };
    }
    // Sibling keys next to `$ref` are ignored (OpenAPI 3.0).
    return resolveNode(target, doc, operationId, [...path, ref], strict);
  }
  const copy: JsonRecord = {};
  for (const key of Object.keys(node)) {
    copy[key] = resolveNode(node[key], doc, operationId, path, strict);
  }
  return copy;
}

/**
 * Resolve a schema subtree against `doc` for one whitelisted operation.
 * Always returns a new, finite tree with no object cycles.
 * A recursive `$ref` expands once and then becomes
 * `{ type: "object", description: "<Name> (recursive, not expanded)" }`.
 * Throws `Error` on any external or unresolved `$ref`.
 */
export function resolveSchema(
  node: unknown,
  doc: Record<string, unknown>,
  operationId: string,
  path: readonly string[] = [],
): unknown {
  return resolveNode(node, doc, operationId, path, true);
}

/**
 * Follow `$ref` on a parameter or request-body object against `doc`.
 * Enforces the same local-only and must-exist rules as `resolveSchema`,
 * and never mutates `doc`.
 */
export function resolveRefObject(
  node: unknown,
  doc: Record<string, unknown>,
  operationId: string,
  path: readonly string[] = [],
): unknown {
  if (!isObjectLike(node) || typeof node["$ref"] !== "string") {
    return node;
  }
  const ref = node["$ref"];
  if (!ref.startsWith("#/")) {
    throw new Error(`operation ${operationId}: external $ref "${ref}" is not supported`);
  }
  if (path.includes(ref)) {
    throw new Error(`operation ${operationId}: circular $ref "${ref}" is not supported`);
  }
  const target = resolveLocalPointer(ref, doc);
  if (!isObjectLike(target)) {
    throw new Error(`operation ${operationId}: unresolved $ref "${ref}"`);
  }
  return resolveRefObject(target, doc, operationId, [...path, ref]);
}

/**
 * Resolve every local `$ref` in `document` and return a new, finite copy.
 * The input is not modified. External and unresolved `$ref`s are left in place.
 * Recursive schemas expand once and stop at
 * `{ type: "object", description: "<Name> (recursive, not expanded)" }`.
 */
export function resolveLocalRefs(
  document: Record<string, unknown>,
): Record<string, unknown> {
  return resolveNode(document, document, "", [], false) as Record<string, unknown>;
}
