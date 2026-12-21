import { html } from "../ui/template.js";

/** One wrapper template per message role, so lit-html treats them as
 *  different templates: a position whose role changes gets a new
 *  `<agent-message-view>` instead of reusing the old one, which would keep the
 *  old reply's tool rows. This replaces a keyed `repeat()`, because the
 *  package uses no lit-html directive: a host may share directives apart from
 *  lit-html.
 *
 *  Each wrapper needs its own static text. lit-html 1 caches a template by
 *  its joined strings, so three wrappers that all read `${row}` would be one
 *  template there and the row would be reused. The role comment makes the
 *  strings differ. */
const ROLE_ROW: Record<string, (row: unknown) => unknown> = {
  user: (row) => html`<!--user-->${row}`,
  assistant: (row) => html`<!--assistant-->${row}`,
  system: (row) => html`<!--system-->${row}`,
};

/** Wraps one message row in its role's template. An unknown role uses the
 *  `system` wrapper. */
export function roleRow(role: string, row: unknown): unknown {
  return (ROLE_ROW[role] ?? ROLE_ROW.system)(row);
}
