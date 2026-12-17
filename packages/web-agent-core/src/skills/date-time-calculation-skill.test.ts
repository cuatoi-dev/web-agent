import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  DATE_TIME_EXAMPLES_OK,
  DATE_TIME_EXAMPLES_FAIL,
  dateTimeCalculationSkill,
} from "./date-time-calculation-skill.js";
import { dateTimeCalculationSkill as exportedSkill } from "../date-time.js";
import { dateTimeCalcTool, runDateTimeCalc } from "../tools/date-time-calc.js";
import { coreSkills } from "./default-skills.js";
import type { ToolContext } from "../tools/build-tools.js";

const FIXED_ZONE = "Asia/Singapore";
const FIXED_NOW_MS = Date.parse("2026-09-14T22:41:07+08:00");
const fixedClock = () => FIXED_NOW_MS;

function makeContext(signal?: AbortSignal): ToolContext {
  return { app: {}, signal: signal ?? new AbortController().signal };
}

function jsonText(obj: Record<string, string | number>): string {
  return "{" + Object.entries(obj)
    .map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`)
    .join(", ") + "}";
}

beforeEach(() => {
  const original: (this: Intl.DateTimeFormat) => Intl.ResolvedDateTimeFormatOptions =
    Reflect.get(Intl.DateTimeFormat.prototype, "resolvedOptions");
  vi.spyOn(Intl.DateTimeFormat.prototype, "resolvedOptions").mockImplementation(function (
    this: Intl.DateTimeFormat,
  ) {
    return { ...original.call(this), timeZone: FIXED_ZONE };
  });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("dateTimeCalculationSkill", () => {
  it("is exported from core index with the expected name", () => {
    expect(exportedSkill).toBe(dateTimeCalculationSkill);
    expect(dateTimeCalculationSkill.name).toBe("date_time_calculation");
  });

  it("every OK example returns its stated result with the fixed clock", () => {
    for (const ex of DATE_TIME_EXAMPLES_OK) {
      const out = runDateTimeCalc(ex.input, makeContext(), fixedClock);
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(ex.result);
    }
  });

  it("every FAIL example errors and its fix succeeds", () => {
    for (const ex of DATE_TIME_EXAMPLES_FAIL) {
      expect(runDateTimeCalc(ex.input, makeContext(), fixedClock).isError).toBe(true);
      expect(runDateTimeCalc(ex.fix, makeContext(), fixedClock).isError).toBeFalsy();
    }
  });

  it("definition contains every example input and FAIL fix as compact JSON", () => {
    for (const ex of DATE_TIME_EXAMPLES_OK) {
      expect(dateTimeCalculationSkill.definition).toContain(jsonText(ex.input));
    }
    for (const ex of DATE_TIME_EXAMPLES_FAIL) {
      expect(dateTimeCalculationSkill.definition).toContain(jsonText(ex.input));
      expect(dateTimeCalculationSkill.definition).toContain(jsonText(ex.fix));
    }
    expect(dateTimeCalculationSkill.definition).toContain(
      '{"operation": "difference", "from": "2026-09-14T09:30", "to": "2026-09-15T14:15", "unit": "hours"}',
    );
  });

  it("stays opt-in and out of coreSkills()", () => {
    expect(coreSkills().map((s) => s.name)).not.toContain("date_time_calculation");
  });

  it("dateTimeCalcTool.promptSnippet points at load_skill for this skill", () => {
    expect(dateTimeCalcTool.promptSnippet).toContain(`load_skill("${dateTimeCalculationSkill.name}")`);
  });
});
