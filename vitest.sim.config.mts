import { defineConfig } from "vitest/config";
import unitConfig from "./vitest.config.mts";

export default defineConfig({
  ...unitConfig,
  test: {
    ...unitConfig.test,
    include: ["tests/sim/**/*.test.ts"],
    testTimeout: 3_600_000,
    hookTimeout: 60_000,
  },
});
