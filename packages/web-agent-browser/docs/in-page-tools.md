---
title: In-page tools
---

# In-page tools

The in-page bubble is the agent mounted on the visited page itself. It carries
the DOM and state tools from `@cuatoi/web-agent-dom`, the file tools from
`@cuatoi/web-agent-vfs`, and two tools of its own, `page_fetch` and
`page_eval`. It also
carries three built-in skill sets: the core skills, the DOM skills, and the
`page_fetch` reference skill.

The side panel agent has its own `page_fetch` and `page_eval`, which take a tab
ID. See [Side panel tools](./side-panel-tools.md). The bubble also has a todo
list and saved skills. See [Using the extension](./using-the-extension.md).

## `page_fetch`

Implemented in [page-fetch-tool.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-browser/src/lib/page-fetch-tool.ts) and [run-fetch.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-browser/src/core/run-fetch.ts):

- **What it does**: an HTTP request to the visited page's own origin, issued
  from the page's realm.
- **Arguments**: `url` (relative path or same-origin absolute URL), `method`
  (one of GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS, default GET), `headers`,
  `body`.
- **Same-origin only.** A URL on another origin is refused before any request
  leaves, with "Cross-origin request blocked: requested origin … does not match
  page origin …".
- **It carries the user's cookies and session**: the call passes
  `credentials: "same-origin"`, so the site sees
  the request as coming from the signed-in user. Anything the user can reach on
  that site by being logged in, this tool can reach.
- **What comes back**: `Status: …`, `Content-Type: …`, then the body.
  When the response has no content type,
  the line reads `Content-Type: (unknown)`.
- **The 6000-character cap**: a longer body is cut and ends with
  `…(output truncated)`. The limit is 6000 characters, applied to the response body.
- **Errors**:
  - An empty `url` returns "No URL or path provided to page_fetch.".
  - A URL that cannot be parsed returns `Invalid URL "<url>": <reason>`.
  - A request that fails before a response arrives returns
    `Network error while fetching "<url>": <message>`.

## `page_eval`

Implemented in [page-eval-tool.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-browser/src/lib/page-eval-tool.ts) and [run-eval.ts](https://github.com/cuatoi-dev/web-agent/blob/main/packages/web-agent-browser/src/core/run-eval.ts):

- **What it runs**: the model supplies JavaScript, which becomes the body of an
  async function built by the page realm's own `AsyncFunction` and called there.
  Use `return` to send a value back and
  `await` for anything asynchronous.
- **It runs in the visited page's own realm**, so `window`, `document` and every
  global, object and function the site defines are in scope, exactly as the
  site's own scripts see them.
- **What comes back**: `Result type: <kind>` and the serialized value; a value
  JSON cannot express is described instead. The same 6000-character cap and the same
  `…(output truncated)` marker apply.
- An error thrown by the code comes back as "The code threw <name>: <message>";
  empty code comes back as
  "No code provided to page_eval.".
- The code runs on the page's own thread and cannot be interrupted once it
  starts. The in-page tool has no timeout
  argument. The side panel's `page_eval` has one.

## How a page Content Security Policy blocks `page_eval`

- A page whose policy does not allow `'unsafe-eval'` refuses the
  `AsyncFunction` construction, so nothing runs.
- The tool reports it as:
  "Blocked by this page's Content Security Policy. The page does not allow 'unsafe-eval', so page_eval cannot run JavaScript here.",
  followed by a `Policy:` line with the page's policy text and a
  `Browser message:` line with the browser's own error. When the browser reports no policy text,
  the `Policy:` line reads "(the browser did not report the policy text)".
- `page_fetch` is not affected by a page's script policy; it is an HTTP request,
  not code.

## What this means for a site you visit

- `page_eval` executes model-supplied JavaScript in the page's own realm, with
  access to everything the page can reach.
- `page_fetch` issues same-origin requests that carry the user's cookies, so it
  can act as the logged-in user on that site.
- Both are available to the in-page bubble on every page it is mounted on. It is
  mounted only on origins the user turned on (the side panel control is described in
  [Using the extension](./using-the-extension.md)), and it is never mounted on a
  page that already carries its own agent.
