import { defineConfig } from "vitest/config";
import unitConfig from "./vitest.config.mts";

export default defineConfig({
  ...unitConfig,
  test: { ...unitConfig.test, include: ["tests/integration/**/*.test.ts"], testTimeout: 15000 },
});
