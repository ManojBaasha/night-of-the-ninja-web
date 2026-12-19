import "server-only";
import postgres from "postgres";
import { z } from "zod";

let connection: ReturnType<typeof postgres> | undefined;

export function database() {
  connection ??= postgres(z.url().parse(process.env.DATABASE_URL), {
    max: 3,
    prepare: false,
    idle_timeout: 20,
    connect_timeout: 5,
  });
  return connection;
}
