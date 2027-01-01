// RuleTester cases for `wa/no-nothing-in-attribute`.
//
// Run with `node --test` (see `packages/web-agent-lit/package.json`). The
// invalid cases bind `nothing` in an attribute, a property, an event and a
// boolean binding, directly and through a conditional or a logical
// expression. The valid cases keep `nothing` as a child, and keep other values
// in attributes.
import { describe, it } from "node:test";
import { RuleTester } from "eslint";
import rule from "./no-nothing-in-attribute.mjs";

RuleTester.describe = describe;
RuleTester.it = it;

const ruleTester = new RuleTester({
  languageOptions: { ecmaVersion: "latest", sourceType: "module" },
});

const messageId = "nothing";

ruleTester.run("no-nothing-in-attribute", rule, {
  valid: [
    // As a child, `nothing` is right in every lit-html version.
    "const t = html`<div>${ok ? html`<b>x</b>` : nothing}</div>`;",
    "const t = html`<p>${nothing}</p>`;",
    // A value in an attribute.
    'const t = html`<div title=${tip ?? ""}></div>`;',
    'const t = html`<div class="a ${b}"></div>`;',
    // A text with an equals sign is not a binding.
    "const t = html`<p>a = ${nothing}</p>`;",
    // A template that is not `html` or `svg`.
    "const t = other`<div title=${nothing}></div>`;",
    // An arrow function in an earlier expression does not open a tag.
    "const t = html`<i @click=${() => 1}></i>${nothing}`;",
  ],
  invalid: [
    { code: "const t = html`<div title=${nothing}></div>`;", errors: [{ messageId }] },
    { code: 'const t = html`<div title="${nothing}"></div>`;', errors: [{ messageId }] },
    { code: 'const t = html`<div class="a ${nothing}"></div>`;', errors: [{ messageId }] },
    { code: "const t = svg`<circle r=${ok ? 1 : nothing}></circle>`;", errors: [{ messageId }] },
    { code: "const t = html`<b data-x=${v ?? nothing}></b>`;", errors: [{ messageId }] },
    { code: "const t = html`<b data-x=${v || nothing}></b>`;", errors: [{ messageId }] },
    { code: "const t = html`<b .value=${nothing}></b>`;", errors: [{ messageId }] },
    { code: "const t = html`<b ?hidden=${nothing}></b>`;", errors: [{ messageId }] },
    { code: "const t = html`<b @click=${nothing}></b>`;", errors: [{ messageId }] },
    {
      // Two bindings on separate lines: both are reported, the child is not.
      code: [
        "const t = html`<wa-icon-button",
        "  data-badge=${badge || nothing}",
        "  title=${tip ? tip : nothing}",
        ">${nothing}</wa-icon-button>`;",
      ].join("\n"),
      errors: [{ messageId, line: 2 }, { messageId, line: 3 }],
    },
  ],
});
