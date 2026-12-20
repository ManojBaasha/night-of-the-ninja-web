import { loadEnvConfig } from "@next/env";
import { defineConfig } from "@playwright/test";

loadEnvConfig(process.cwd());
const baseURL = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
const supabaseUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
if (baseURL !== "http://127.0.0.1:3000" || supabaseUrl.origin !== "http://127.0.0.1:54321" ||
    dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "54322" || dbUrl.username !== "night_app") {
  throw new Error("Browser playthroughs require the documented local Supabase and app endpoints.");
}

// Full games in real time. Select one case with `pnpm test:play --grep B1`.
export default defineConfig({
  testDir: "./tests/e2e/play",
  workers: 1,
  fullyParallel: false,
  retries: 0,
  timeout: 25 * 60_000,
  reporter: "list",
  use: {
    channel: "chrome",
    actionTimeout: 15_000,
    navigationTimeout: 15_000,
    baseURL,
    launchOptions: { ignoreDefaultArgs: ["--disable-back-forward-cache"] },
    screenshot: "off",
    trace: "off",
    video: "off",
  },
  webServer: {
    command: "pnpm start --hostname 127.0.0.1 --port 3000",
    url: baseURL,
    reuseExistingServer: false,
    timeout: 30000,
  },
});
