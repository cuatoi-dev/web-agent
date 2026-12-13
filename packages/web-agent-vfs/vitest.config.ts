import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@cuatoi/web-agent-core": path.resolve(__dirname, "../web-agent-core/src"),
      "@cuatoi/web-agent-lit": path.resolve(__dirname, "../web-agent-lit/src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.ts"],
    exclude: ["test-dom/**"],
    // Node 26 defines its own `globalThis.localStorage` (experimental Web
    // Storage) as `undefined`, and Vitest's jsdom environment does not replace
    // an existing global. Disable it in the workers so jsdom provides
    // `localStorage`.
    poolOptions: {
      threads: {
        execArgv: ["--no-experimental-webstorage"],
      },
    },
  },
});
