import { describe, it, expect } from "vitest";
import { GALLERY_STATES } from "./gallery-states";

describe("GALLERY_STATES context gauges", () => {
  it("every demo context gauge agrees with its own percent", () => {
    for (const gs of GALLERY_STATES) {
      const cw = gs.state?.contextWindow;
      if (!cw) continue;
      // See the docs-site copy: `percent` is the 0-1 fraction core sends, `used`
      // must be that fraction of `total`, and a whole-number percent fails the
      // range check.
      expect(cw.percent, `${gs.id} percent >= 0`).toBeGreaterThanOrEqual(0);
      expect(cw.percent, `${gs.id} percent <= 1`).toBeLessThanOrEqual(1);
      expect(cw.used, `${gs.id} used`).toBe(Math.round(cw.percent * cw.total));
    }
  });
});
