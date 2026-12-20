import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";
import { loadEnvConfig } from "@next/env";
import { defineConfig } from "@playwright/test";

loadEnvConfig(process.cwd());
// Optional local overrides so a hosted .env.local used for deploy does not
// point playthroughs at production Auth.
if (existsSync(".env.play.local")) loadEnvFile(".env.play.local");
const baseURL = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
const supabaseUrl = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "http://127.0.0.1:54321");
const dbUrl = new URL(process.env.DATABASE_URL ?? "postgresql://night_app@127.0.0.1:54322/postgres");
if (baseURL !== "http://127.0.0.1:3000" || supabaseUrl.origin !== "http://127.0.0.1:54321" ||
    dbUrl.hostname !== "127.0.0.1" || dbUrl.port !== "54322" || dbUrl.username !== "night_app") {
  throw new Error("Browser playthroughs require the documented local Supabase and app endpoints.");
}

// Full games in real time. Select one case with `pnpm test:play --grep B1`.
// B2 continues B1's room: use `--grep "B1|B2"`; `--grep B2` runs B1 as setup.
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
    env: {
      ...process.env,
      NEXT_PUBLIC_SUPABASE_URL: process.env.NEXT_PUBLIC_SUPABASE_URL!,
      NEXT_PUBLIC_SUPABASE_ANON_KEY: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "",
      SUPABASE_SECRET_KEY: process.env.SUPABASE_SECRET_KEY!,
      SUPABASE_SERVICE_ROLE_KEY: process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY!,
      DATABASE_URL: process.env.DATABASE_URL!,
    },
  },
});
