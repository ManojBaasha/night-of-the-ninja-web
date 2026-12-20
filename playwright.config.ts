import { loadEnvConfig } from "@next/env";
import { defineConfig, devices } from "@playwright/test";

loadEnvConfig(process.cwd());
const baseURL = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
const supabaseUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
if (baseURL !== "http://127.0.0.1:3000" || supabaseUrl.origin !== "http://127.0.0.1:54321" ||
    dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "54322" || dbUrl.username !== "night_app") {
  throw new Error("Identity tests require the documented local Supabase and app endpoints.");
}

export default defineConfig({
  testDir: "./tests/e2e",
  testIgnore: ["play/**"],
  workers: 1,
  retries: 0,
  timeout: 45000,
  reporter: "list",
  use: {
    ...devices["Pixel 7"],
    channel: "chrome",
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
