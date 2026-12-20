/**
 * OpenAPI 3.x document parsing: whitelist of operationIds -> operation descriptors.
 *
 * `$ref` resolution is done by `./resolve-local-refs.js`, a module inside this
 * package. There is no third-party parser: this package has one runtime
 * dependency, `@cuatoi/web-agent-core`.
 *
 * THE AIRGAP GUARANTEE IS STRUCTURAL. The resolver follows a `$ref` only when it
 * starts with `#/`, and resolves it against the same in-memory document. It holds
 * no `fetch`, no `import()`, no file API and no URL handling, so an external
 * `https://` `$ref` cannot be followed — `resolveSchema` and `resolveRefObject`
 * reject it if a whitelisted operation reaches it. The "never fetches" test in
 * `parse-openapi.test.ts` asserts `globalThis.fetch` is called zero times; keep it.
 */
import type {
  ApiHttpMethod,
  ApiOperationDescriptor,
  ApiOperationParameter,
  ApiOperationRequestBody,
  ApiParameterLocation,
  ApiSourceConfig,
  IndexedOperation,
} from "./types.js";
import { resolveRefObject, resolveSchema } from "./resolve-local-refs.js";

const HTTP_METHODS: readonly ApiHttpMethod[] = [
  "get",
  "put",
  "post",
  "delete",
  "options",
  "head",
  "patch",
  "trace",
];

const SUPPORTED_LOCATIONS: readonly ApiParameterLocation[] = ["path", "query"];

const JSON_MEDIA_TYPE = "application/json";

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === "object" && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function indexOperations(doc: Record<string, unknown>): Map<string, IndexedOperation> {
  const index = new Map<string, IndexedOperation>();
  const paths = asRecord(doc["paths"]);
  if (!paths) return index;
  for (const [path, rawPathItem] of Object.entries(paths)) {
    const pathItem = asRecord(rawPathItem);
    if (!pathItem) continue;
    const pathItemParameters = asArray(pathItem["parameters"]);
    for (const method of HTTP_METHODS) {
      const operation = asRecord(pathItem[method]);
      if (!operation) continue;
      const operationId = asString(operation["operationId"]);
      if (!operationId) continue;
      // First occurrence in document order wins; a duplicate id is not a rejection case.
      if (index.has(operationId)) continue;
      index.set(operationId, { method, path, operation, pathItemParameters });
    }
  }
  return index;
}

function effectiveParameters(
  indexed: IndexedOperation,
  doc: Record<string, unknown>,
  operationId: string,
): unknown[] {
  const merged = new Map<string, unknown>();
  const keyOf = (raw: unknown): string | null => {
    const record = asRecord(raw);
    if (!record) return null;
    return `${asString(record["in"]) ?? ""} ${asString(record["name"]) ?? ""}`;
  };
  for (const raw of [...indexed.pathItemParameters, ...asArray(indexed.operation["parameters"])]) {
    const resolved = resolveRefObject(raw, doc, operationId);
    const key = keyOf(resolved);
    if (key) merged.set(key, resolved); // operation-level entries overwrite path-item ones
  }
  return [...merged.values()];
}

/**
 * Resolve a source's `operations` whitelist against a fetched OpenAPI 3.x document.
 * Returns one descriptor per whitelisted operationId, in whitelist order.
 * Operations that are not whitelisted are never turned into descriptors.
 */
export function parseOpenApiOperations(
  source: ApiSourceConfig,
  doc: Record<string, unknown>,
): Promise<ApiOperationDescriptor[]> {
  try {
    // Only whitelisted operations are resolved, so broken `$ref`s in unused
    // operations do not fail the load. `resolveRefObject` never mutates `doc`,
    // and `resolveSchema` always returns a new, finite tree.
    const index = indexOperations(doc);
    const descriptors: ApiOperationDescriptor[] = [];

    for (const operationId of source.operations) {
      const indexed = index.get(operationId);
      if (!indexed) {
        throw new Error(
          `API source "${source.name}" whitelists operation "${operationId}", which the OpenAPI document does not define.`,
        );
      }

      const parameters: ApiOperationParameter[] = [];
      for (const raw of effectiveParameters(indexed, doc, operationId)) {
        const param = asRecord(raw);
        if (!param) continue;
        const name = asString(param["name"]) ?? "";
        const location = asString(param["in"]) ?? "";
        if (!SUPPORTED_LOCATIONS.includes(location as ApiParameterLocation)) {
          throw new Error(
            `API source "${source.name}" operation "${operationId}" uses unsupported parameter location "${location}" for parameter "${name}". Only "path" and "query" parameters and an application/json request body are supported.`,
          );
        }
        const resolvedParamSchema =
          param["schema"] !== undefined
            ? resolveSchema(param["schema"], doc, operationId)
            : undefined;
        parameters.push({
          name,
          in: location as ApiParameterLocation,
          required: param["required"] === true,
          schema: asRecord(resolvedParamSchema) ?? {},
          ...(asString(param["description"]) !== undefined
            ? { description: asString(param["description"]) }
            : {}),
        });
      }

      let requestBody: ApiOperationRequestBody | undefined;
      const rawBody =
        indexed.operation["requestBody"] !== undefined
          ? asRecord(resolveRefObject(indexed.operation["requestBody"], doc, operationId))
          : null;
      if (rawBody) {
        const content = asRecord(rawBody["content"]);
        const mediaTypes = content ? Object.keys(content) : [];
        if (mediaTypes.length > 0) {
          let jsonSchema: unknown;
          for (const mediaType of mediaTypes) {
            const mediaEntry = asRecord(content?.[mediaType]);
            if (!mediaEntry) continue;
            const resolved =
              mediaEntry["schema"] !== undefined
                ? resolveSchema(mediaEntry["schema"], doc, operationId)
                : undefined;
            if (mediaType === JSON_MEDIA_TYPE) {
              jsonSchema = resolved;
            }
          }
          const json = asRecord(content?.[JSON_MEDIA_TYPE]);
          if (!json) {
            throw new Error(
              `API source "${source.name}" operation "${operationId}" has a request body with no "${JSON_MEDIA_TYPE}" media type (found: ${mediaTypes.join(", ")}). Only JSON request bodies are supported.`,
            );
          }
          requestBody = {
            required: rawBody["required"] === true,
            schema: asRecord(jsonSchema) ?? {},
          };
        }
      }

      descriptors.push({
        operationId,
        method: indexed.method,
        path: indexed.path,
        ...(asString(indexed.operation["summary"]) !== undefined
          ? { summary: asString(indexed.operation["summary"]) }
          : {}),
        ...(asString(indexed.operation["description"]) !== undefined
          ? { description: asString(indexed.operation["description"]) }
          : {}),
        parameters,
        ...(requestBody ? { requestBody } : {}),
      });
    }

    return Promise.resolve(descriptors);
  } catch (err: unknown) {
    return Promise.reject(err instanceof Error ? err : new Error(String(err)));
  }
}
