import "server-only";
import { NextResponse } from "next/server";
import type { z } from "zod";
import { appOrigin } from "./config";

const maxBodyBytes = 4096;
const headers = { "Cache-Control": "private, no-store" };

export class AuthResponseError extends Error {
  constructor(readonly status: number, readonly code: string, readonly retryAfter?: number) {
    super(code);
  }
}

export function json(data: object, status = 200) {
  return NextResponse.json(data, { status, headers });
}

export async function respond(action: () => Promise<Response>) {
  try {
    return await action();
  } catch (error) {
    if (error instanceof AuthResponseError) {
      return NextResponse.json({ code: error.code }, {
        status: error.status,
        headers: error.retryAfter ? { ...headers, "Retry-After": String(error.retryAfter) } : headers,
      });
    }
    console.error("Account request unavailable");
    return json({ code: "UNAVAILABLE" }, 503);
  }
}

export async function readWrite<T>(request: Request, schema: z.ZodType<T>) {
  if (request.headers.get("origin") !== appOrigin()) {
    throw new AuthResponseError(403, "ORIGIN_FORBIDDEN");
  }
  if (request.headers.get("content-type")?.split(";")[0].trim().toLowerCase() !== "application/json") {
    throw new AuthResponseError(415, "JSON_REQUIRED");
  }

  const reader = request.body?.getReader();
  if (!reader) throw new AuthResponseError(422, "INVALID_INPUT");
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let bytes = 0;
  let text = "";
  let body: unknown;

  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > maxBodyBytes) {
        await reader.cancel();
        throw new AuthResponseError(413, "BODY_TOO_LARGE");
      }
      text += decoder.decode(value, { stream: true });
    }
    body = JSON.parse(text + decoder.decode());
  } catch (error) {
    if (error instanceof AuthResponseError) throw error;
    throw new AuthResponseError(422, "INVALID_INPUT");
  } finally {
    reader.releaseLock();
  }

  const parsed = schema.safeParse(body);
  if (!parsed.success) throw new AuthResponseError(422, "INVALID_INPUT");
  return parsed.data;
}
