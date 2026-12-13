import { describe, it, expect } from "vitest";
import { GALLERY_STATES } from "./gallery-states";

describe("GALLERY_STATES context gauges", () => {
  it("every demo context gauge agrees with its own percent", () => {
    for (const gs of GALLERY_STATES) {
      const cw = gs.state?.contextWindow;
      if (!cw) continue;
      // See the docs-site copy: `used` must stay the same fraction of `total`
      // that `percent` states.
      expect(cw.used, `${gs.id} used`).toBe(Math.round((cw.percent / 100) * cw.total));
    }
  });
});
