import { defineConfig } from "vitest/config";
import path from "path";

export default defineConfig({
  resolve: {
    alias: {
      "@cuatoi/web-agent-core": path.resolve(__dirname, "./src"),
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.ts"],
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
