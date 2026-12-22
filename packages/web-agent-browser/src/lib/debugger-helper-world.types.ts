// The shape createHelperWorlds() returns. Split out to satisfy
// wa/types-in-types-file; kept import-free so `types.ts` can import it
// with no risk of an import cycle back through the implementation file.

/** Where a ref's element is, once its frame has been checked. */
export interface RefTarget {
  /** undefined = the tab's top target. */
  sessionId?: string;
  frameId: string;
  backendNodeId: number;
  /** "" for the top target, "f<k>:" for a child — the prefix its refs carry. */
  refPrefix: string;
}

export type ScreenshotTargetResult =
  | { ok: true; ref: string; count: number }
  | { ok: false; error: string };

export interface ScreenshotHighlightHandle {
  scroll(): Promise<void>;
  restore(): Promise<void>;
}

export type ScreenshotHighlightResult =
  | { ok: true; handle: ScreenshotHighlightHandle }
  | { ok: false; error: string };

export interface HelperWorlds {
  /** The first element a CSS selector (open shadow roots included) or
   *  an XPath matches in the top document, as a ref, with the match count. */
  selectScreenshotTarget(tabId: number, kind: "css" | "xpath", selector: string): Promise<ScreenshotTargetResult>;
  /** Outline the ref's element in red. The handle owns the element
   *  until `restore()` puts the old outline back and releases it. */
  highlightScreenshotRef(tabId: number, ref: string): Promise<ScreenshotHighlightResult>;
  /** The whole helper source, fetched once per panel page. */
  source(): Promise<string>;
  /** `"23"` → `{ frame: "", backendNodeId: 23 }`, `"f1:23"` →
   *  `{ frame: "f1", backendNodeId: 23 }`. Syntax only: `resolve` is what
   *  checks the frame still exists. */
  parseRef(ref: string): { ok: true; frame: string; backendNodeId: number } | { ok: false; error: string };
  /** The ref's session, frame and node. A `f<k>` whose child has
   *  detached, and a ref with an unreadable shape, both fail here. */
  resolve(
    tabId: number,
    ref: string,
  ): { ok: true; at: RefTarget } | { ok: false; error: string };
  /** The `<iframe>` selectors from the top page down to the ref's own
   *  frame, for `page.frameLocator(...)`. `[]` for a ref in the top frame. */
  frameChain(tabId: number, ref: string): Promise<string[]>;
  /** The same walk, from a frame rather than a ref. A recorded step
   *  has no ref, so the driver passes the frame the binding call came from. */
  frameChainAt(tabId: number, at: { sessionId?: string; frameId: string; refPrefix?: string }): Promise<string[]>;
  /** Drop one frame's isolated world (Page.frameNavigated). */
  forgetFrame(tabId: number, sessionId: string | undefined, frameId: string): void;
  /** Install the helper if needed and run `fn` on the ref's element. */
  call<T>(
    tabId: number,
    ref: string,
    fn: string,
    args?: unknown[],
  ): Promise<{ ok: true; value: T } | { ok: false; error: string }>;
  /** Install the helper if needed and run `fn` on `document.documentElement`. */
  callOnDocument<T>(
    tabId: number,
    fn: string,
    args?: unknown[],
  ): Promise<{ ok: true; value: T } | { ok: false; error: string }>;
  /** DOM.scrollIntoViewIfNeeded + DOM.getBoxModel, in viewport CSS pixels. */
  centre(tabId: number, ref: string): Promise<{ ok: true; x: number; y: number } | { ok: false; error: string }>;
  /** DOM.getBoxModel + DOM.scrollIntoViewIfNeeded on the corner rect, in
   *  viewport CSS pixels. The point is 5 CSS px inside the border box's
   *  bottom-right corner — the browser's resize grip for `resize: both`. */
  corner(tabId: number, ref: string): Promise<{ ok: true; x: number; y: number } | { ok: false; error: string }>;
  /** DOM.getBoxModel's content quad plus the layout-viewport scroll. */
  box(
    tabId: number,
    ref: string,
  ): Promise<
    | { ok: true; x: number; y: number; width: number; height: number; scrollX: number; scrollY: number }
    | { ok: false; error: string }
  >;
  /** Drop a tab's cached context — call on Page.frameNavigated for the main frame. */
  forget(tabId: number): void;
}
