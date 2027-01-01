// ---------------------------------------------------------------------------
// no-nothing-in-attribute
//
// `nothing` must not be bound in an attribute, a property, an event or a
// boolean binding of an `html` or `svg` template.
//
// In lit-html 2 and 3, `nothing` in an attribute removes the attribute. In
// lit-html 1 it is an empty object, so the attribute gets the text
// "[object Object]". The packages support lit-html 1 to 3, so a binding like
// `title=${tip ?? nothing}` shows "[object Object]" as a tooltip on a host
// with lit-html 1. `nothing` is correct only as a child (`${x ? y : nothing}`
// between tags).
//
// The rule looks at each expression of an `html` or `svg` tagged template. It
// is in a binding when the text before it is inside a tag and ends with
// `name=`, `name="` or `name='`, also with more text after an opened quote.
// It reports the expression when it is `nothing`, or when a conditional or
// logical expression can give `nothing`.
// ---------------------------------------------------------------------------

const TAGS = new Set(["html", "svg"]);

/** True when the text ends inside a tag, at a binding value. */
function endsInBindingValue(before) {
  const lt = before.lastIndexOf("<");
  const gt = before.lastIndexOf(">");
  if (lt < 0 || lt < gt) return false;
  return /[^\s"'<>/=]+\s*=\s*(?:"[^"]*|'[^']*)?$/.test(before.slice(lt));
}

/** True when the expression can evaluate to `nothing`. */
function canBeNothing(node) {
  switch (node.type) {
    case "Identifier":
      return node.name === "nothing";
    case "ConditionalExpression":
      return canBeNothing(node.consequent) || canBeNothing(node.alternate);
    case "LogicalExpression":
      return canBeNothing(node.left) || canBeNothing(node.right);
    case "TSAsExpression":
    case "TSNonNullExpression":
      return canBeNothing(node.expression);
    default:
      return false;
  }
}

export default {
  meta: {
    type: "problem",
    schema: [],
    docs: {
      description: "Do not bind `nothing` in an attribute: lit-html 1 writes \"[object Object]\".",
    },
    messages: {
      nothing:
        "`nothing` in an attribute writes \"[object Object]\" on lit-html 1. Bind an empty string and remove the attribute from code, or set it from code.",
    },
  },
  create(context) {
    return {
      TaggedTemplateExpression(node) {
        if (node.tag.type !== "Identifier" || !TAGS.has(node.tag.name)) return;
        const { quasis, expressions } = node.quasi;
        let before = "";
        expressions.forEach((expression, i) => {
          before += quasis[i].value.raw;
          if (endsInBindingValue(before) && canBeNothing(expression)) {
            context.report({ node: expression, messageId: "nothing" });
          }
          before += "\u0000";
        });
      },
    };
  },
};
