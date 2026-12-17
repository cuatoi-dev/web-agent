import type { SkillDef } from "../tools/skill-def.types.js";
import { formatInputJson } from "../tools/date-time-calc.js";
import type {
  DateTimeCalculationExampleFail,
  DateTimeCalculationExampleOk,
} from "./date-time-calculation-skill.types.js";

export const DATE_TIME_EXAMPLES_OK: readonly DateTimeCalculationExampleOk[] = [
  {
    input: { operation: "now" },
    result: "2026-09-14 22:41:07 (Asia/Singapore, system timezone), Monday",
  },
  {
    input: { operation: "difference", from: "2026-09-14T09:30", to: "2026-09-15T14:15", unit: "hours" },
    result: "From 2026-09-14 09:30:00 to 2026-09-15 14:15:00 (Asia/Singapore, system timezone): 28.75 hours (1 day 4 hours 45 minutes)",
  },
  {
    input: { operation: "difference", from: "now", to: "2026-12-25" },
    result: "From 2026-09-14 22:41:07 to 2026-12-25 00:00:00 (Asia/Singapore, system timezone): 101.05 days (101 days 1 hour 18 minutes 53 seconds)",
  },
  {
    input: { operation: "subtract", date: "2026-09-14", amount: 3, unit: "business_days" },
    result: "2026-09-14 00:00:00 minus 3 business days is 2026-09-09 00:00:00 (Asia/Singapore, system timezone), Wednesday. Business days skip Saturday and Sunday; holidays are not known.",
  },
  {
    input: { operation: "add", date: "2026-01-31", amount: 1, unit: "months" },
    result: "2026-01-31 00:00:00 plus 1 month is 2026-02-28 00:00:00 (Asia/Singapore, system timezone), Saturday. The day was clamped to the last day of February.",
  },
];

export const DATE_TIME_EXAMPLES_FAIL: readonly DateTimeCalculationExampleFail[] = [
  {
    input: { operation: "difference", from: "today", to: "tomorrow" },
    fix: { operation: "difference", from: "2026-09-14", to: "2026-09-15" },
  },
  {
    input: { operation: "difference", from: "14/09/2026", to: "now" },
    fix: { operation: "difference", from: "2026-09-14", to: "now" },
  },
  {
    input: { operation: "add", date: "now", amount: 1.5, unit: "months" },
    fix: { operation: "add", date: "now", amount: 45, unit: "days" },
  },
];

function renderDefinition(
  ok: readonly DateTimeCalculationExampleOk[],
  fail: readonly DateTimeCalculationExampleFail[],
): string {
  const [nowEx, hoursEx, nowDiffEx, businessEx, clampEx] = ok;
  return [
    "# date_time_calculation",
    "Use date_time_calc for every date or time question. Never use calc for dates, and never count days in your head.",
    "",
    "## Know today first",
    'Words like "today", "tomorrow" or "next Friday" need today\'s date. Call date_time_calc with operation "now" first:',
    `  ${formatInputJson(nowEx.input)}  →  ${nowEx.result}`,
    "Then write the dates out in full in the next call.",
    "",
    "## Time between two dates",
    'Set "unit" to what the user asked for (hours, days, weeks, months, years, business_days). The default is days.',
    `  ${formatInputJson(hoursEx.input)}  →  ${hoursEx.result}`,
    '"now" works in any date field:',
    `  ${formatInputJson(nowDiffEx.input)}  →  ${nowDiffEx.result}`,
    'If "to" is before "from", the total is negative.',
    "",
    "## Add or subtract",
    `  ${formatInputJson(clampEx.input)}  →  ${clampEx.result}`,
    "A day past the end of a month is moved to the last day of that month; say so in your answer.",
    "",
    "## Business days",
    "Monday to Friday only. Holidays are not known — tell the user when it matters.",
    `  ${formatInputJson(businessEx.input)}  →  ${businessEx.result}`,
    "",
    "## Formats",
    'Dates: YYYY-MM-DD, YYYY-MM-DDTHH:mm, YYYY-MM-DDTHH:mm:ss, optional Z or ±HH:mm, or "now".',
    '"amount" must be a whole number for years, months, weeks and business_days.',
    "",
    "## Timezones",
    'When the user names a place, pass its IANA name in "timezone", for example "America/New_York". Otherwise leave it out to use the system timezone.',
    "",
    "## Do not write",
    ...fail.map((ex) => `- ${formatInputJson(ex.input)} — fails. Write ${formatInputJson(ex.fix)}.`),
  ].join("\n");
}

export const dateTimeCalculationSkill: SkillDef = {
  name: "date_time_calculation",
  description:
    "How to answer date and time questions with date_time_calc: today's date, time between dates, adding a duration, business days, timezones. Load before the first date_time_calc call.",
  definition: renderDefinition(DATE_TIME_EXAMPLES_OK, DATE_TIME_EXAMPLES_FAIL),
};
