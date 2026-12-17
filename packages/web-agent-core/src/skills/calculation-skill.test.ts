import { describe, expect, it } from "vitest";
import {
  CALCULATION_EXAMPLES_FAIL,
  CALCULATION_EXAMPLES_OK,
  calculationSkill,
} from "./calculation-skill.js";
import { calculationSkill as exportedCalculationSkill } from "../index.js";
import { coreSkills } from "./default-skills.js";
import { calcTool, runCalc } from "../tools/calc.js";
import { buildSystemPrompt } from "../prompt/system-prompt.js";
import type { ToolContext } from "../tools/build-tools.js";

function makeContext(): ToolContext {
  return {
    app: {},
    signal: new AbortController().signal,
  };
}

describe("calculationSkill", () => {
  it("is exported from the package entry point with name 'calculation'", () => {
    expect(exportedCalculationSkill).toBe(calculationSkill);
    expect(calculationSkill.name).toBe("calculation");
  });

  it("every OK example evaluates to its stated result via runCalc", () => {
    for (const ex of CALCULATION_EXAMPLES_OK) {
      const out = runCalc({ expression: ex.expr }, makeContext());
      expect(out.isError).toBeFalsy();
      expect(out.content).toBe(ex.result);
    }
  });

  it("every FAIL example errors in runCalc and its fix succeeds", () => {
    for (const ex of CALCULATION_EXAMPLES_FAIL) {
      const bad = runCalc({ expression: ex.expr }, makeContext());
      expect(bad.isError).toBe(true);
      const fixed = runCalc({ expression: ex.fix }, makeContext());
      expect(fixed.isError).toBeFalsy();
    }
  });

  it("definition includes every OK and FAIL example expression", () => {
    for (const ex of [...CALCULATION_EXAMPLES_OK, ...CALCULATION_EXAMPLES_FAIL]) {
      expect(calculationSkill.definition).toContain(ex.expr);
    }
  });

  it("is opt-in: omitted from coreSkills() and absent from system prompt unless added", () => {
    expect(coreSkills().map((s) => s.name)).not.toContain("calculation");
    const withoutSkill = buildSystemPrompt({ appName: "Test" }, { skills: coreSkills() });
    expect(withoutSkill).not.toContain("- calculation —");
    const withSkill = buildSystemPrompt({ appName: "Test" }, { skills: [...coreSkills(), calculationSkill] });
    expect(withSkill).toContain(`- calculation — ${calculationSkill.description}`);
  });

  it("calcTool prompt snippet points at load_skill for the calculation skill", () => {
    expect(calcTool.promptSnippet).toContain(`load_skill("${calculationSkill.name}")`);
  });
});
