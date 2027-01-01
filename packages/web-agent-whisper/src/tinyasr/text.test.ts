import { describe, expect, it } from "vitest";
import { tidyTinyasrText, tinyasrWords } from "./text.js";

describe("TinyASR text", () => {
  it("removes the engine's mark of a cut sentence at the end only", () => {
    expect(tidyTinyasrText(" Ask not what your country can do for you... ")).toBe("Ask not what your country can do for you");
    expect(tidyTinyasrText("你好…")).toBe("你好");
    expect(tidyTinyasrText("Wait... what")).toBe("Wait... what");
    expect(tidyTinyasrText("")).toBe("");
  });
  it("sends at most the first words, one per line, without empty ones", () => {
    expect(tinyasrWords([" pounds ", "", "yen", "dong"], 2)).toBe("pounds\nyen");
  });
});
