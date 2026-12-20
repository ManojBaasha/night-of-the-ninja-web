import { defineConfig } from "vitest/config";
import unitConfig from "./vitest.config.mts";

// Files share one local database and observe real PostgreSQL lock waits by
// query text, so they run one after another.
export default defineConfig({
  ...unitConfig,
  test: {
    ...unitConfig.test,
    include: ["tests/integration/**/*.test.ts"],
    testTimeout: 15000,
    fileParallelism: false,
  },
});
