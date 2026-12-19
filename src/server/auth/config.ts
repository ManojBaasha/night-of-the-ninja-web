import "server-only";
import { z } from "zod";

const originSchema = z.url().refine((value) => {
  const url = new URL(value);
  return url.origin === value && (
    url.protocol === "https:" ||
    (url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  );
});

export function appOrigin() {
  return originSchema.parse(process.env.APP_ORIGIN);
}

export function providerConfig() {
  return {
    url: z.url().parse(process.env.NEXT_PUBLIC_SUPABASE_URL),
    publishableKey: z.string().min(1).parse(process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY),
  };
}
