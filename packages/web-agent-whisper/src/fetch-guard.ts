import type { FetchGuard, FetchGuardScope } from "./kokoro.types.js";

/**
 * Replaces `scope.fetch`. A request goes through when its address is blob: or data:, or its origin is the
 * scope's own origin (a worker's script is always on the page's origin) or an origin added with `allow`.
 * Every other request is refused with "blocked request to <host>". `rewrite` sends one address prefix to
 * another address instead; it is checked first.
 */
export function installFetchGuard(scope: FetchGuardScope): FetchGuard {
  const real = scope.fetch.bind(scope);
  const origins = new Set<string>([new URL(scope.location.href).origin]);
  const rewrites: Array<{ from: string; to: string }> = [];

  function guarded(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
    const raw = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    for (const r of rewrites) {
      if (raw.startsWith(r.from)) return real(r.to + raw.slice(r.from.length), init);
    }
    let url: URL;
    try {
      url = new URL(raw, scope.location.href);
    } catch {
      return Promise.reject(new TypeError(`blocked request to ${raw}`));
    }
    if (url.protocol === "blob:" || url.protocol === "data:" || origins.has(url.origin)) return real(input, init);
    return Promise.reject(new TypeError(`blocked request to ${url.host}`));
  }

  scope.fetch = guarded;
  return {
    allow(address) {
      origins.add(new URL(address, scope.location.href).origin);
    },
    rewrite(from, to) {
      rewrites.push({ from, to: new URL(to, scope.location.href).href });
    },
  };
}
