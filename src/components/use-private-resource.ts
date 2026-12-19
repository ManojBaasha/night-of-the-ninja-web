"use client";

import { useCallback, useEffect, useState } from "react";
import { flushSync } from "react-dom";
import type { z } from "zod";
import { sessionChannel, sessionEventKey } from "@/lib/session-events";

type Resource<T> =
  | { kind: "loading" | "signedOut" | "denied" | "unavailable" }
  | { kind: "ready"; data: T };

export function usePrivateResource<T>(endpoint: string, schema: z.ZodType<T>) {
  const [resource, setResource] = useState<Resource<T>>({ kind: "loading" });
  const [generation, setGeneration] = useState(0);

  const refresh = useCallback(() => {
    setResource({ kind: "loading" });
    setGeneration((current) => current + 1);
  }, []);

  useEffect(() => {
    let lookup: AbortController | undefined;

    function cover() {
      lookup?.abort();
      flushSync(() => setResource({ kind: "loading" }));
    }

    async function verify() {
      if (document.visibilityState === "hidden") return;
      lookup?.abort();
      const current = new AbortController();
      lookup = current;
      try {
        const response = await fetch(endpoint, { cache: "no-store", signal: current.signal });
        if (current.signal.aborted) return;
        if (response.status === 401 || response.status === 403) {
          setResource({ kind: response.status === 401 ? "signedOut" : "denied" });
          return;
        }
        if (!response.ok) throw new Error("Verification unavailable");
        const data = schema.parse(await response.json());
        if (!current.signal.aborted) setResource({ kind: "ready", data });
      } catch {
        if (!current.signal.aborted) setResource({ kind: "unavailable" });
      }
    }

    function recheck() {
      cover();
      void verify();
    }

    function onStorage(event: StorageEvent) {
      if (event.key === sessionEventKey) recheck();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) recheck();
    }

    const channel = "BroadcastChannel" in window ? new BroadcastChannel(sessionChannel) : undefined;
    channel?.addEventListener("message", recheck);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", cover);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    void verify();

    return () => {
      lookup?.abort();
      channel?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", cover);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [endpoint, generation, schema]);

  return { resource, refresh };
}
