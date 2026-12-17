import type { SkillDef } from "../tools/skill-def.types.js";
import type { CalculationExampleFail, CalculationExampleOk } from "./calculation-skill.types.js";

export const CALCULATION_EXAMPLES_OK: readonly CalculationExampleOk[] = [
  {
    expr: "subtotal = 3*12.5 + 2*8.75 + 40; taxed = subtotal*1.08; paid = taxed*0.85; [subtotal, roundTo(taxed, 2), roundTo(paid, 2)]",
    result: "95,102.6,87.21",
  },
  {
    expr: "n = [12, 7, 30, 45, 16]; [sum(n), sum(n) / length(n), 2^10]",
    result: "110,22,1024",
  },
  {
    expr: "pow(2, 10)",
    result: "1024",
  },
  {
    expr: "roundTo(95 * 1.08, 2)",
    result: "102.6",
  },
];

export const CALCULATION_EXAMPLES_FAIL: readonly CalculationExampleFail[] = [
  { expr: "2 ** 10", fix: "2^10" },
  { expr: "sum(1, 2, 3)", fix: "sum([1, 2, 3])" },
];

function renderDefinition(
  ok: readonly CalculationExampleOk[],
  fail: readonly CalculationExampleFail[],
): string {
  const [chainEx, multiEx, powEx, roundEx] = ok;
  const failLines = fail
    .map((ex) => `- ${ex.expr} — fails. Write ${ex.fix}.`)
    .join("\n");

  return [
    "# calculation",
    "Do the whole calculation in ONE calc call. Do not copy a result by hand into a second call.",
    "",
    "## Chain the steps",
    'Give each step a name and separate the statements with ";". The call returns the value of the last statement.',
    "",
    "## Return every step you will show",
    "End with an array. The values come back in the same order, separated by commas.",
    `  ${chainEx.expr}  →  ${chainEx.result}`,
    "",
    "## Several results at once",
    `  ${multiEx.expr}  →  ${multiEx.result}`,
    "",
    "## Functions",
    `- Power: 2^10 or ${powEx.expr}.`,
    "- Sum: sum([a, b, c]). The argument is one array.",
    "- Average: n = [...]; sum(n) / length(n)",
    "- Smallest and largest: min(a, b), max([a, b])",
    `- Round a value you will show: ${roundEx.expr}`,
    "",
    "## Do not write",
    failLines,
    "",
    "## When a second call is right",
    "Only when the next step needs a number you do not have yet, for example a value another tool has not returned.",
  ].join("\n");
}

export const calculationSkill: SkillDef = {
  name: "calculation",
  description:
    "How to do a whole calculation in one calc call: chain steps, return every step, power, sum, average, rounding. Load before a calculation with more than one step.",
  definition: renderDefinition(CALCULATION_EXAMPLES_OK, CALCULATION_EXAMPLES_FAIL),
};
