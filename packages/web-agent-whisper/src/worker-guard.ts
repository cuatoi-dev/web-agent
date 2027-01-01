import { installFetchGuard } from "./fetch-guard.js";

/**
 * The fetch guard of this worker. Each worker imports this module FIRST, with a named import that it uses
 * (the package has "sideEffects": false), so the guard is in place before any library module runs.
 * In a worker, `globalThis` is the worker's global scope, and a library's bare `fetch(...)` reads it.
 */
export const guard = installFetchGuard(globalThis);
