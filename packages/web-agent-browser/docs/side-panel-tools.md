---
title: Side panel tools
---

# Side panel tools

The side panel agent carries these tool groups: core's default tools, minus the ones the side panel drops (`show_generative_ui`); the five tab tools; the three
page-agent tools; the page tools, which act on any tab you started debugging;
and the file tools from `@cuatoi/web-agent-vfs`.

## Manage browser tabs from the side panel

The agent in the side panel can inspect and control browser tabs using five built-in tab tools:

- `read_tabs`: Lists all open tabs across all normal browser windows with their ID, window ID, title, URL, and active status.
- `open_tab`: Opens a new tab at a given URL. The optional `active` argument decides whether the new tab becomes the active tab. It defaults to `true`.
- `navigate_tab`: Navigates an existing tab to a new URL. The tool waits until the tab finishes loading, for at most 10 seconds, then reports the tab's final URL.
- `refresh_tab`: Reloads an existing tab. The optional `bypassCache` argument skips the browser cache. It defaults to `false`.
- `close_tab`: Closes a tab after asking for your confirmation in the panel.


The side panel agents also include six reference skills:

- `tab_management` guides it to read tabs before acting, use the returned tab
  IDs, and handle restricted browser URLs such as `chrome://`.
- `page_agent` teaches the 5-step send, wait, read loop for in-page tasks. See
  [Page agent tools](./page-agent-tools.md).
- `website_edit` teaches it to restyle a page and check the result. See
  [Website edit skill](./website-edit.md).
- `explore_app` teaches it to explore an app, record its site map and
  `pages/<page>.md` locator tables, propose suites and cases, and write one
  `TC-<nn>-<slug>.md` file per approved case.
- `test_plan` teaches it to run and maintain saved `TC-<nn>-<slug>.md` cases
  with the page tools and `page_verify`, and report each case with evidence.
- `test_report` teaches it to build the run's HTML report with every screenshot
  inlined, and where the user downloads it.

What the `tab_management` skill actually says:

- Read tabs before acting, and never guess a tab ID.
- Act on one tab at a time.
- `navigate_tab` is blocked by Chrome on `chrome://`, `edge://` and
  `chrome-extension://` URLs, and that is an expected limit, not a crash.
- `close_tab` needs the user's confirmation before it runs.

## Before a page tool runs

Every page tool now runs through Chrome's debugger (`chrome.debugger`), not the
page script, so they need `start_debugging` on the tab first, not the
extension turned on for that origin:

1. Call `start_debugging` with the tab ID. Chrome shows its own debugging bar;
   this is the consent, and it works on any tab Chrome allows, whether or not
   the extension is turned on there.
2. Until you do, `page_eval`, `page_fetch` and `page_console` return
   `Debugging is not started on tab #<id>. Call start_debugging first.`
3. If the user presses Cancel on Chrome's debugging bar, the tools return
   `Debugging stopped on tab #<id>: the user pressed Cancel on Chrome's bar.
   Call start_debugging to continue.` until `start_debugging` runs again.

The ref tools (`page_snapshot`, `page_click`, `page_drag`, `page_fill_form`,
`page_select_option`, `page_hover`, `page_verify`, `page_generate_locator`,
`page_upload_file`, and `page_screenshot` with a `ref`) run through Chrome's
debugger as well, so they need `start_debugging` and not the extension turned
on for the origin. `page_snapshot` reads Chrome's accessibility tree, and each
`[ref=<number>]` it prints is that element's Chrome node id: the ref keeps
working for as long as the element is on the page, across snapshots. A ref
whose element has gone returns `Ref <n> is no longer on the page. Take a new
snapshot.`

### Iframes

`page_snapshot` reaches into every iframe, same-site and cross-site. Each one
prints as `- iframe "<name>" · <origin> [ref=<ref>]`, and its content follows
one level deeper.

- An element inside a **cross-site** iframe gets a prefixed ref, `f1:12`. The
  number after `f` is that frame's number in the tab, in attach order. Pass the
  ref exactly as printed.
- An element inside a **same-site** iframe gets a plain ref, like any element
  in the top page.
- Every ref tool takes both forms, and clicks, fills and screenshots land in
  the right frame.
- When a cross-site iframe leaves the page, its `f<n>:` refs return `Ref
  f<n>:<id> is no longer on the page. Take a new snapshot.`
- An iframe whose content could not be read prints `(content not available)`
  instead of its subtree.

## Run JavaScript in a tab

`page_eval` runs JavaScript in any tab you started debugging with `start_debugging`. Call
`read_tabs` first and pass the tab ID it reports.

- **What it runs**: the code you supply becomes the body of an async function,
  run in the tab through `Runtime.evaluate` over Chrome's debugger. Use `return` to send a value back and
  `await` for anything asynchronous.
- **What it sees**: everything the page's own scripts see — `window`,
  `document`, and every global the site defines.
- **What comes back**: `Result type: <kind>` and the serialized value. A value
  JSON cannot express comes back described. The 6000-character cap and the
  `…(output truncated)` marker are the same ones `page_fetch` uses.
- **`timeoutMs`**: how long to wait, in milliseconds. It defaults to 10000 and
  must be between 1000 and 300000. A value outside that range returns
  `Invalid timeoutMs: <value>. Must be between 1000 and 300000.` and runs
  nothing.
- **`frame`**: the ref of an iframe from `page_snapshot`. The code then runs in
  that frame's own realm instead of the top page's, and the wait applies to that
  frame. A ref that is not an iframe returns `frame must be the ref of an iframe
  from page_snapshot.`
- **When the wait runs out**, `page_eval` stops the script with
  `Runtime.terminateExecution` and returns `page_eval stopped the script after
  <n> ms: it was still running. The tab is responsive again.` The tab is usable
  again right after.
- **Before `start_debugging`**, the tool returns `Debugging is not started on
  tab #<id>. Call start_debugging first.` See "Before a page tool runs" above.
- **A page's Content Security Policy does not stop it.** `page_eval` runs
  through Chrome's debugger, which a page CSP has no authority over, so code
  runs even on a page whose policy forbids `'unsafe-eval'`.

## Call an API from a tab

`page_fetch` performs an HTTP request to the page origin of any tab you started debugging with `start_debugging`. Call `read_tabs` first and pass the tab ID it reports.

- **What it does**: an HTTP request to that tab's own origin, issued from the tab's realm through Chrome's debugger (the `fetch` call runs via `Runtime.evaluate`).
- **Arguments**: `tabId` (number), `url` (relative path or same-origin absolute URL), `method` (GET, POST, PUT, PATCH, DELETE, HEAD, OPTIONS, default GET), `headers`, and `body`.
- **Same-origin only**: requests to a different origin are blocked before any request leaves the browser.
- **Carries session credentials**: uses `credentials: "same-origin"`, so the request carries that site's cookies and authentication.
- **What comes back**: `Status: …`, `Content-Type: …`, and the body.
- **The 6000-character cap**: the whole result, status and content-type lines included, is capped at 6000 characters. A longer result ends with `\n…(output truncated)`.
- **When the tab does not answer within 10 seconds**, the tool returns `page_fetch timed out after 10000 ms waiting for tab #<id>.`
- **When the request fails before a response arrives**, the tool returns `The request failed: <name>: <message>`.
- **Before `start_debugging`**, the tool returns `Debugging is not started on tab #<id>. Call start_debugging first.`

## Read console output from a tab

`page_console` reads the console log and error buffer from any tab you started debugging with `start_debugging`. Call `read_tabs` first and pass the tab ID it reports.

- **What it captures**: `console.log`, `console.info`, `console.warn`, `console.error`, uncaught runtime exceptions, and unhandled promise rejections, through Chrome's debugger (`Runtime.consoleAPICalled` and `Runtime.exceptionThrown`).
- **Buffer starts at `start_debugging`**: Chrome replays everything logged before `Runtime.enable`, so the buffer holds the whole document from load, not just what happened after `start_debugging`, and retains the most recent 200 entries. Entries falling out of the window increment a dropped counter.
- **Arguments**: `tabId` (number), optional `level` ("log", "info", "warn", or "error"), and optional `limit` (1 to 200, defaults to 50).
- **Invalid arguments**: an unknown level returns `Invalid level: <level>. Use log, info, warn or error, or omit it for all.`, and a limit outside 1 to 200 returns `Invalid limit: <limit>. Must be between 1 and 200.`
- **Output format**: `Console (<n> matching):`, then one `[<level>] <text>` line per entry, oldest first.
- **Reload detection**: the tool remembers the document ID per tab. If the tab has reloaded since the previous read, the output is prefixed with: `The page reloaded since the last read; entries below start from that load.`
- **Dropped entries header**: if entries were dropped from the 200-entry buffer, the output includes: `<dropped> earlier entries fell out of the 200-entry buffer.`
- **Empty buffer**: when no matching logs exist, returns `No console output captured for this document.` (or with the level named).
- **Character limits**: individual entries longer than 2,000 characters are capped to 2,000. Total output exceeding 6,000 characters is truncated with `\n…(output truncated)`.
- **A line logged inside an iframe is prefixed `(frame <origin>) `.** Only the top page's own navigation clears the buffer; an iframe navigating does not.
- **Before `start_debugging`**, the tool returns `Debugging is not started on tab #<id>. Call start_debugging first.` It cannot time out waiting for the tab any more — it reads the session's own buffer.

## Take a screenshot of a tab

`page_screenshot` takes a picture of what is visible in a browser tab, or of
the whole page or of one element. Call `read_tabs` first and pass the tab ID it
reports, and call `start_debugging` on that tab first.

- **What it does**: captures the real rendered pixels of the tab
  (through the Chrome DevTools Protocol).
  Canvas, video and cross-origin images appear exactly as the user sees them.
- **Arguments**: `tabId` (number), optional `save_to` (string), optional
  `highlight` (array of snapshot refs), and at most one capture target:
  - `ref` (string) captures only the element a `page_snapshot` call reported,
    for example `"3"`.
  - `css` (string) captures the first element the CSS selector matches. The
    tool queries the top document first. If nothing matches there, it searches
    open shadow roots, each root's own tree before the roots nested in it.
  - `xpath` (string) captures the first element the XPath matches in the top
    document. XPath does not enter shadow roots.
  - `fullPage: true` captures the whole scrollable page rather than the
    viewport.
  - Passing more than one target returns `Use only one of ref, css, xpath or
    fullPage.` and captures nothing. `fullPage: false` is not a target.
  - When a selector matches more than one element, the tool captures the first
    and adds the line `<N> elements match; captured the first.` before `Saved`.
    A selector that matches nothing, is invalid, or (for XPath) selects
    something that is not an element returns an error and captures nothing.
  - `highlight` draws a temporary `3px solid red` outline, with a `2px` offset,
    around each ref while the picture is taken, then puts back the previous
    inline outline. A viewport capture first scrolls the first highlighted ref
    into view. Element and full-page captures do not scroll. A highlighted
    element outside the captured area adds the line `Highlighted element <ref>
    is outside the screenshot.` The outline is removed even when the capture
    fails. A stale ref in `highlight` returns the stale-ref error and captures
    nothing.
  - `save_to` (string) chooses where the PNG is stored. Without it the file
    goes to `/tmp/screenshots/<local timestamp>-tab<tabId>.png`, for example
    `/tmp/screenshots/2026-01-02-030405-tab7.png`. The timestamp is the local
    date and time to the second, so two captures in the same second overwrite
    the same file.
- **Every capture is saved**, whether or not `save_to` is given. The result is
  the caption, then the path:

  ```text
  Viewport screenshot, 1280 × 720.
  Saved /tmp/screenshots/2026-01-02-030405-tab7.png
  ```

  A selector capture that matched several elements:

  ```text
  Screenshot of CSS .card, 240 × 320.
  3 elements match; captured the first.
  Saved /tmp/screenshots/2026-01-02-030405-tab7.png
  ```

  The user opens Files in the side panel to see the new file, and downloads it
  from there.
- **A failed save fails the call.** A path on a read-only mount, a path no
  mount covers, and storage that rejects all return an error result and send no
  image, so the agent never reports a file that is not there.
- **Offered only when the model accepts images.** The tool is left out of the
  tool list entirely when the configured model cannot receive an image, so the
  agent never sees a tool it cannot use.
- **Empty capture**: a capture with no image data, for example during a
  navigation, is discarded, nothing is saved and no image is sent. The tool asks
  the agent to try again.

### Which models get `page_screenshot`

The side panel offers `page_screenshot` only when the current model has
`vision: true` in the model table (`vision` in `brand/model.yml`). Switching the
model in the kebab menu updates the tool list for the next message.

## Snapshot and ref actions

All nine tools below require `start_debugging` on the tab first. If debugging is
not started, they return `Debugging is not started on tab #<id>. Call start_debugging first.`
If the user pressed Cancel on Chrome's debugging bar, they return
`Debugging stopped on tab #<id>: the user pressed Cancel on Chrome's bar. Call start_debugging to continue.`

### `page_snapshot`

- **Purpose**: Take a text snapshot of a browser tab's page from Chrome's
  accessibility tree, with `[ref=<id>]` markers for ref-based tools. Refs stay
  valid while the element remains on the page, across snapshots. Cross-site
  iframe refs use the form `f1:12`.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `scope` (string, optional): A ref from an earlier `page_snapshot` to expand
    only that subtree.
  - `include_text` (string, optional): Include only elements whose text, label,
    placeholder, or value contains this term (case-insensitive), plus their
    ancestors.
- **Returns**: The accessibility tree text (up to 12,000 characters), or
  `The page has no accessible content.` Longer snapshots end with
  `(Snapshot cut at 12,000 characters. Pass scope with a ref, or include_text, to see more.)`.
- **Pointer targets**: An unnamed element that a user can point at prints as
  `- generic (<kind>) [ref=<id>]`, with its content one level deeper. `<kind>` is
  the CSS cursor (`pointer`, `move`, `grab` or a `-resize` cursor), `resizable`
  for an element with CSS `resize`, or both, for example `(move, resizable)`. An
  element that only inherits its cursor has no line of its own. A target prints
  even when it is off screen. An element that Chrome ignores in its
  accessibility tree, such as some empty elements with no mouse listener, has
  no line.
- **Errors**:
  - Invalid `scope` shape: `Invalid ref "<ref>". Take a new snapshot and pass a ref it prints.`
  - Missing `scope` node: `Ref <ref> is not on the page. Take a new snapshot.`
  - Debugger command failure: the gate message or Chrome's error text.

### `page_click`

- **Purpose**: Click an element by its `page_snapshot` ref. Elements with an
  `"ask"` interaction policy prompt the user to confirm first; `"block"`
  refuses.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `ref` (string, required): A ref from `page_snapshot`, e.g. `"3"`.
  - `doubleClick` (boolean, optional): Double-click instead of single-click.
    Works with the left button only.
  - `button` (string, optional): `"left"` (default) or `"right"`.
- **Returns**: `Clicked [<ref>] <desc>.`, `Double-clicked [<ref>] <desc>.`, or
  `Right-clicked [<ref>] <desc>.` If another element covered the target, it
  appends `Warning: [<ref>] was covered by <desc>, so the click may have landed on that element instead.`
  If the user declines confirmation, it returns (not an error)
  `Action "<action>" on [<ref>][ "<name>"] was not confirmed by the user; not performed.`
- **Errors**:
  - Invalid `button`: `button must be "left" or "right".`
  - `doubleClick` with `"right"`: `doubleClick works with the left button only.`
  - Stale ref: `Ref <ref> is no longer on the page. Take a new snapshot.`
  - Blocked element or invalid ref format: the refusal or invalid-ref message.

### `page_drag`

- **Purpose**: Drag an element by its `page_snapshot` ref onto another element
  (`endRef`) or by a CSS pixel offset (`dx`/`dy`). Supports HTML drag-and-drop
  and mouse drags. Elements with an `"ask"` policy prompt for confirmation;
  `"block"` refuses.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `startRef` (string, required): Ref of the element to drag.
  - `endRef` (string, optional): Ref of the drop target (centre). Pass `endRef`
    or `dx`/`dy`, not both.
  - `dx` (number, optional): Horizontal offset in CSS pixels (negative: left).
  - `dy` (number, optional): Vertical offset in CSS pixels (negative: up).
  - `startAt` (`"center"` or `"bottom-right"`, optional): Where the drag
    starts on `startRef`. The default is `"center"`. Use `"bottom-right"`
    with `dx`/`dy` to resize an element that `page_snapshot` marks
    `(resizable)`: the tool scrolls the corner into view and presses 5 CSS
    pixels inside it.
- **Returns**: `Dragged [<startRef>] <desc> to [<endRef>] <desc>.` or
  `Dragged [<startRef>] <desc> by <dx>, <dy>.` With `startAt: "bottom-right"`
  the sentence ends `from the bottom-right corner.` before the final period
  (for example `... by 0, 300 from the bottom-right corner.`). Adds a `Warning:` sentence when
  either element was covered at its drag or drop point. If the user declines
  confirmation, it returns (not an error)
  `Action "drag" on [<startRef>][ "<name>"] was not confirmed by the user; not performed.`
- **Errors**:
  - Neither target given: `page_drag needs endRef, or dx/dy.`
  - Both targets given: `Give endRef or dx/dy, not both.`
  - Cross-frame drag: `startRef and endRef must be in the same frame.`
  - Same ref: `startRef and endRef are the same element.`
  - Stale/invalid ref or `"block"` policy: the stale-ref, invalid-ref, or
    refusal message.

### `page_fill_form`

- **Purpose**: Fill one or more fields by their `page_snapshot` refs in one
  call. Every field is validated before any field is filled, so a bad ref leaves
  the form untouched. Elements with an `"ask"` policy prompt for confirmation.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `fields` (array of `{ ref: string, value: string }`, required): One or more
    fields to fill.
- **Returns**: `Filled <n> field(s): [<ref>] <desc>, ...` If a field's read-back
  value differs from what was typed, appends a line per mismatch:
  `[<ref>] <desc>: set "<expected>" but value read back as "<actual>".`
  If the user declines confirmation, it returns (not an error)
  `Action "fill" on [<ref>][ "<name>"] was not confirmed by the user; no fields filled.`
- **Errors**:
  - Empty `fields`: `page_fill_form needs at least one field.`
  - Invalid/stale ref or `"block"` policy during pre-pass: no field is filled.
  - Failure while typing a field: `Filled <k> of <n> fields[: ...]. Field [<ref>] failed: <message>`.

### `page_select_option`

- **Purpose**: Choose one or more options in a `<select>` element by its
  `page_snapshot` ref. Single-choice selects take one value; multi-selects take
  one or more. Respects `"ask"` and `"block"` policies.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `ref` (string, required): Ref of the `<select>` element.
  - `values` (array of strings, required): Option value(s) or label(s) to select.
- **Returns**: Confirmation text listing the selected option(s). If the user
  declines confirmation, it returns (not an error)
  `Action "select_option" on [<ref>][ "<name>"] was not confirmed by the user; not performed.`
- **Errors**:
  - Empty `values`: `page_select_option needs at least one value.`
  - Stale/invalid ref, `"block"` policy, non-`<select>` element, multiple values
    on a single-choice select, or unknown option: returns the error message.

### `page_hover`

- **Purpose**: Move the mouse over an element by its `page_snapshot` ref.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `ref` (string, required): A ref from `page_snapshot`, e.g. `"3"`.
- **Returns**: `Hovered [<ref>] <desc>.`
- **Errors**:
  - Stale/invalid ref or `"block"` policy: the stale-ref, invalid-ref, or
    refusal message.

### `page_press_key`

- **Purpose**: Press a key or key combination in the tab.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `key` (string, required): Named key (`Enter`, `Escape`, `Tab`, `Backspace`,
    `Delete`, `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Home`, `End`,
    `PageUp`, `PageDown`, `Space`, `F1`–`F12`) or a single character.
  - `modifiers` (array of strings, optional): Any of `"Alt"`, `"Control"`,
    `"Meta"`, `"Shift"`.
- **Returns**: `Pressed <combo>.` (for example `Pressed Control+a.` or
  `Pressed Enter.`).
- **Errors**:
  - Unknown key: `Unknown key "<key>". Use a Playwright key name such as Enter, Escape, Tab, ArrowDown, or one character.`
  - Unknown modifier: `Unknown modifier "<m>". Use Alt, Control, Meta or Shift.`

### `page_verify`

- **Purpose**: Run a visible assertion against the tab's page and return one
  `PASS` or `FAIL` line. A `FAIL` is a normal result, not an error.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `kind` (`"element_visible" | "text_visible" | "value" | "list"`, required):
    Check to run.
  - `role` (string, optional): ARIA role as printed by `page_snapshot`, e.g.
    `"button"` or `"list"`.
  - `name` (string, optional): Part of the accessible name (ignores case and
    extra spaces).
  - `text` (string, optional): Required for `text_visible`.
  - `ref` (string, optional): A ref from `page_snapshot`.
  - `value` (string, optional): Required for `value`; exact expected field value.
  - `items` (array of strings, optional): Required for `list`; texts the list
    must show.
- **Returns**: One line starting with `PASS ` or `FAIL `.
- **Errors**:
  - Missing required field for `kind`: `page_verify kind "<kind>" needs <field>.`
    (`element_visible` needs `ref` or `role`; `text_visible` needs `text`;
    `value` needs `ref` and `value`; `list` needs `items`, and `ref` or `role`).
  - Stale ref (when `ref` is passed): `Ref <ref> is no longer on the page. Take a new snapshot.`

### `page_generate_locator`

- **Purpose**: List stable locators for one element from a `page_snapshot` ref.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `ref` (string, required): A ref from `page_snapshot`, e.g. `"7"`.
- **Returns**: `[<ref>] <desc>`, followed by indented lines for `role+name` (with
  match count), optional `text`, `id`, `data-testid`, `name`, `css`, `xpath`
  (`—` when not unique or absent), `frames` (CSS chain joined by ` >> ` for
  elements inside iframes), and `shadow` (host CSS chain joined by ` >> `
  instead of `css` and `xpath` for shadow-DOM elements).
- **Errors**:
  - Stale/invalid ref or `"block"` policy: the stale-ref, invalid-ref, or
    refusal message.

## Page environment

All four tools require `start_debugging` on the tab first.

### `page_emulate`

- **Purpose**: Emulate a mobile or desktop device's viewport, scale factor,
  mobile mode, touch events, and user agent (for presets), or reset to browser
  defaults.
- **Arguments** (pass `preset`, OR all five custom fields, OR `reset: true`):
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `preset` (string, optional): `"iPhone 15"`, `"iPad Mini landscape"`, or
    `"Desktop Chrome"`.
  - `width` (number, optional): Viewport width in CSS pixels (1–4096).
  - `height` (number, optional): Viewport height in CSS pixels (1–4096).
  - `scale` (number, optional): Device scale factor (> 0 and ≤ 4).
  - `mobile` (boolean, optional): Emulate a mobile viewport.
  - `touch` (boolean, optional): Enable touch event emulation.
  - `reset` (boolean, optional): Reset emulation to browser defaults.
- **Returns**:
  - Preset: `Emulating <preset> (<w> × <h>, scale <s>, <mobile|desktop>, <touch|no touch>).`
  - Custom: `Emulating a custom device (<w> × <h>, scale <s>, <mobile|desktop>, <touch|no touch>).`
  - Reset: `Emulation was reset.`
- **Errors**:
  - Ambiguous or incomplete arguments: `Pass preset, or width, height, scale, mobile and touch, or reset: true.`
  - Unknown preset: `Unknown preset "<preset>". Use iPhone 15, iPad Mini landscape or Desktop Chrome.`
  - Out-of-range dimensions or scale: `Width and height must be 1 to 4096, and scale 0 to 4.`

### `page_network`

- **Purpose**: Read HTTP requests made by the tab since `start_debugging`
  (200-entry buffer; includes page requests answered by a service worker, not
  requests initiated by a service worker). Also lists dialogs answered while
  debugging.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `filter` (string, optional): Only list requests whose URL contains this
    text (case-insensitive).
  - `index` (number, optional): Show one request in full by sequence number,
    e.g. `3` for `#3`.
- **Returns**:
  - List mode: `Requests since debugging started (<n>[ matching "<filter>"]):`
    followed by `#<seq> <method> <where> → <status|pending|failed: ...> [(<ms> ms)]`
    lines, plus `Dialogs:` if any occurred. Empty result:
    `No requests captured since debugging started.` (or with `matching "<filter>".`).
  - Detail mode (`index`): the summary line plus request headers, optional
    request body (capped at 4000 characters), response headers, and response
    body (capped at 8000 characters; binary bodies show
    `(binary, <n> bytes)`). Missing index:
    `Request #<index> was not seen, or it fell out of the 200-entry buffer.`
- **Errors**: The debugger gate error when debugging is not active.

### `page_dialog`

- **Purpose**: Choose how the next `alert`, `confirm`, `prompt`, or `"Leave site?"`
  dialog on the tab is answered (in any frame). Applies to one dialog only; a
  dialog with no answer set is dismissed.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `accept` (boolean, required): `true` to accept, `false` to dismiss.
  - `promptText` (string, optional): Text sent to a prompt when accepted.
- **Returns**: `The next dialog will be <accepted|dismissed>.[ A prompt will receive "<promptText>".][ Last dialog: <last>]`
- **Errors**: The debugger gate error when debugging is not active.

### `page_upload_file`

- **Purpose**: Set files on an `<input type="file">` element by its
  `page_snapshot` ref and dispatch its `input` and `change` events. Total limit:
  10 MB per call.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
  - `ref` (string, required): Ref of the `<input type="file">` element.
  - `files` (array, required): Each entry passes exactly one source form:
    - `path` (string): Absolute path in the agent file system (for example a
      screenshot from `page_screenshot`). `name` and `mimeType` default from the
      path (unknown extension falls back to `application/octet-stream`).
    - `text` (string): UTF-8 content (requires `name` and `mimeType`).
    - `base64` (string): Base64 content (requires `name` and `mimeType`).
    - `size` (number) and `fill` (string, one character): Generated file
      (requires `name` and `mimeType`).
- **Returns**: `Uploaded <n> file(s) to [<ref>] <desc>: <name> (<size>[, from <path>]), ...`
- **Errors**:
  - Empty `files`: `Pass at least one file.`
  - Bad source combination: `File "<label>": pass exactly one of text, base64, size and fill, or path.`
  - Missing `name` or `mimeType` (non-`path` forms): `File "<name>": pass name and mimeType.`
  - Bad `fill` length: `File "<name>": fill must be one character.`
  - Missing VFS file: `No file at <path>. Use glob_files to find it.`
  - VFS read failure: `Cannot read <path>: <reason>`
  - Over 10 MB: `Uploads are limited to 10 MB in total.`
  - Stale/invalid ref, `"block"` policy, or non-file input: returns the error
    message.

## Debugging

### `start_debugging`

- **Purpose**: Attach Chrome's debugger to a tab so page tools can run. Chrome
  shows its debugging bar; while debugging is active, unanswered page dialogs
  (`alert`, `confirm`, `prompt`) are dismissed.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
- **Returns**: `Debugging tab #<tabId> (<host>).` If already attached:
  `Tab #<tabId> is already being debugged.`
- **Errors**:
  - Unknown tab: `No tab with ID <tabId>. Call read_tabs and pass the ID it reports.`
  - Attach failure: `start_debugging could not attach to tab #<tabId>: <reason>.`
    (A stale attach from an earlier panel is detached and retried once.)

### `stop_debugging`

- **Purpose**: Reset emulation and detach Chrome's debugger from a tab.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
- **Returns**: `Stopped debugging tab #<tabId>. Emulation was reset.` Calling it
  on a tab that is not being debugged is not an error: it returns
  `Tab #<tabId> is not being debugged.`
- **Errors**: None for an unattached tab.

## Recording

### `start_recording`

- **Purpose**: Watch the user work in a debugged tab and record clicks, typing,
  selections, file uploads, key presses, scrolling, hovers, single-page-app
  route changes, double-clicks, right-clicks, and drag-and-drop. Asks the user
  to confirm first. Agent tool calls are never recorded.
- **Arguments**:
  - `tabId` (number, required): ID of the tab to record from `read_tabs`.
- **Returns**: `Recording on <host>. Steps appear when the user stops or the page navigates.`
- **Errors**:
  - Tab read failure: `start_recording could not read tab #<tabId>: <reason>`
  - User declined confirmation: `Recording on <host> was not confirmed by the user; not started.` (error)
  - Not debugging or recording already active: the recorder error text.

### `stop_recording`

- **Purpose**: Stop recording and return all recorded steps in order, keeping
  any `<password>` redaction marker. Saves the report as a Markdown file under
  `/tmp/recordings/<local timestamp>.md`. If the recording already stopped
  because the tab closed or debugging ended, the stored steps are returned with
  the reason.
- **Arguments**:
  - `tabId` (number, required): ID of the tab from `read_tabs`.
- **Returns**: `Recorded <n> step(s) on <host>:` followed by numbered steps
  (with `(frame <origin>) ` prefix for iframes, locator lines, optional
  `drop target:` locators, and closed-shadow offsets) and a final
  `Saved /tmp/recordings/<local timestamp>.md` line.
- **Errors**:
  - Debugger gate error when the recording has not already stopped.
  - Recorder error when no recording exists.
  - File write failure (returned as error).

## Page agent tools

These three tools let the side panel drive the in-page bubble. See
[Page agent tools](./page-agent-tools.md) for arguments, return messages, slash
commands, and the wait loop.

| Tool | Purpose |
|---|---|
| `toggle_page_agent` | Turn the in-page agent on or off in a tab |
| `send_to_page_agent` | Send a message or command (`/compact`, `/new`, `/clear`) to the in-page agent |
| `read_page_agent` | Wait 30 s or 120 s, then read the in-page agent's state and conversation |

## Core tools

The side panel also carries core's default tools (minus `show_generative_ui`,
which the extension's Content Security Policy blocks). A brand can turn off the
`data`, `todo`, and `scheduler` groups in `brand/plugin.yml`. See the
[`@cuatoi/web-agent-core` README on npm](https://www.npmjs.com/package/@cuatoi/web-agent-core)
for argument details.

| Tool | Purpose |
|---|---|
| `wait` | Pause unconditionally for a fixed number of seconds |
| `get_time` | Read the current date and time (optional IANA timezone) |
| `list_data_sources` | List available data sources, or inspect one source's field schemas |
| `get_field_details` | Search and page field schemas for a data source |
| `sample_field_values` | Sample distinct values for a field in a data source |
| `query_data` | Read, filter, sort, paginate, or aggregate rows from a data source |
| `search_skills` | Search the skill registry by name or description |
| `load_skill` | Load the full definition of a skill by exact name |
| `create_skill` | Save or overwrite a skill after user confirmation |
| `delete_skill` | Delete a saved skill after user confirmation |
| `compact_conversation` | Summarise older turns to free context when explicitly asked |
| `set_schedule` | Set a repeating timer or one-off reminder for a prompt or command |
| `list_schedules` | List scheduled jobs and reminders in this session |
| `cancel_schedule` | Cancel a schedule or reminder by name |
| `todo_write` | Set or update the agent's multi-step todo list |
| `todo_read` | Read the current todo list |

## Files

The side panel carries ten file tools from `@cuatoi/web-agent-vfs`. See the
[`@cuatoi/web-agent-vfs` README on npm](https://www.npmjs.com/package/@cuatoi/web-agent-vfs)
for argument details.

| Tool | Purpose |
|---|---|
| `read_file` | Read a text file with line numbers or an image as a picture |
| `write_file` | Create a file or overwrite one read in this chat (UTF-8 or base64) |
| `edit_file` | Replace exact text in a file read in this chat |
| `glob_files` | Find files matching a glob pattern across mounts (newest first, up to 100) |
| `search_files` | Search text file contents with regular expressions |
| `delete_file` | Delete one file from a writable mount |
| `move_file` | Move or rename one file, including across mounts |
| `json_get` | Read a value or a page of list items from a JSON file by path |
| `json_edit` | Apply atomic path-based edits to a JSON file |
| `bundle_html` | Inline `<img src="/path">` assets into one self-contained HTML file |
