"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { flushSync } from "react-dom";
import type { RoomView } from "@/lib/rooms";
import { sessionChannel, sessionEventKey } from "@/lib/session-events";
import { openRoomConnection, type RoomResource } from "./room-connection";

export function useRoom(roomId: string) {
  const [resource, setResource] = useState<RoomResource>({ kind: "loading" });
  const [reconnecting, setReconnecting] = useState(false);
  const current = useRef<ReturnType<typeof openRoomConnection> | undefined>(undefined);

  useEffect(() => {
    function start() {
      if (document.visibilityState === "visible" && !current.current) {
        current.current = openRoomConnection(roomId, setResource, setReconnecting);
      }
    }

    function cover() {
      current.current?.stop();
      current.current = undefined;
      flushSync(() => {
        setResource({ kind: "loading" });
        setReconnecting(false);
      });
    }

    function recheck() {
      cover();
      start();
    }

    function onStorage(event: StorageEvent) {
      if (event.key === sessionEventKey) recheck();
    }

    function onPageShow(event: PageTransitionEvent) {
      if (event.persisted) recheck();
    }

    function offline() {
      current.current?.offline();
    }

    const channel = "BroadcastChannel" in window ? new BroadcastChannel(sessionChannel) : undefined;
    channel?.addEventListener("message", recheck);
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", cover);
    window.addEventListener("pageshow", onPageShow);
    window.addEventListener("focus", recheck);
    window.addEventListener("online", recheck);
    window.addEventListener("offline", offline);
    document.addEventListener("visibilitychange", recheck);
    start();

    return () => {
      current.current?.stop();
      current.current = undefined;
      channel?.close();
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", cover);
      window.removeEventListener("pageshow", onPageShow);
      window.removeEventListener("focus", recheck);
      window.removeEventListener("online", recheck);
      window.removeEventListener("offline", offline);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [roomId]);

  return {
    resource, reconnecting,
    refresh: useCallback(() => current.current?.refresh(), []),
    accept: useCallback((view: RoomView, sessionId: string) => current.current?.accept(view, sessionId), []),
    deny: useCallback((kind: "signedOut" | "denied") => current.current?.deny(kind), []),
  };
}
