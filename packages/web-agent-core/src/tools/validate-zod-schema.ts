import type { z } from "zod";
import type { IssueLike } from "./validate-zod-schema.types.js";
import { schemaViolation } from "./error-messages.js";

/**
 * Argument validation for tools authored with a zod schema — the counterpart of
 * `validateJsonSchemaInput` for the other branch of `ToolInputSchema`.
 *
 * Unlike that module this one is imported statically: `zod` is already in
 * core's static graph (`tools/build-tools.ts` imports it), so there is no
 * bundle cost to defer. Do NOT import `validate-json-schema.js` from here —
 * that would drag `ajv` into the eager graph.
 */

/**
 * Flatten one zod error into `path: message` lines.
 *
 * `error.flatten()` is deliberately NOT used: it collapses a nested path to its
 * top-level key, which would report `config: Invalid input` where the model
 * needs `config.data.datasets.0.data.0: Expected number, received string`.
 *
 * A failed `z.union` arrives as a single `invalid_union` issue whose own
 * message is the useless string "Invalid input". Zod 3 puts the real reasons
 * in `unionErrors` (each a ZodError with absolute paths). Zod 4 puts them in
 * `errors` (an array of issue arrays whose paths are relative to the union).
 * Both shapes are expanded; a Zod 4 inner path is prefixed with the union's
 * own path. Measured against zod 3.25.76 and zod 4.6.7 on 2026-12-20.
 */
function issueLinesForIssue(
  issue: IssueLike,
  basePath: Array<string | number> = [],
): string[] {
  const path = [...basePath, ...(issue.path ?? [])];
  if (issue.code === "invalid_union") {
    if (Array.isArray(issue.unionErrors)) {
      return issue.unionErrors.flatMap((inner) =>
        inner.issues.flatMap((i) => issueLinesForIssue(i)),
      );
    }
    if (Array.isArray(issue.errors)) {
      return issue.errors.flatMap((group) =>
        group.flatMap((i) => issueLinesForIssue(i, path)),
      );
    }
  }
  return [`${path.join(".") || "root"}: ${issue.message}`];
}

function issueLines(error: z.ZodError): string[] {
  return (error.issues as unknown as IssueLike[]).flatMap((issue) =>
    issueLinesForIssue(issue),
  );
}

/**
 * Validate `input` against a zod schema. Returns `null` when valid, or the
 * schema-violation message when not — the same wording the JSON-Schema branch
 * produces, via the same builder.
 *
 * Validation only: `parsed.data` is discarded, so `execute` keeps receiving the
 * object the model actually sent and a valid call behaves exactly as before.
 */
export function validateZodInput(
  name: string,
  schema: z.ZodType,
  input: Record<string, unknown>,
): string | null {
  const parsed = schema.safeParse(input);
  if (parsed.success) return null;
  const detail = [...new Set(issueLines(parsed.error))].join("; ");
  return schemaViolation(name, detail);
}
