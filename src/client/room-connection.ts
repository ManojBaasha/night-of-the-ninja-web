import { RealtimeClient } from "@supabase/supabase-js";
import { z } from "zod";
import {
  roomHeartbeatInterval, roomHeartbeatSchema, roomRealtimeSchema, roomSignalEvent, roomSignalSchema,
  roomTopic, roomViewSchema, type RoomView,
} from "@/lib/rooms";

export type RoomResource =
  | { kind: "loading" | "signedOut" | "denied" | "unavailable" }
  | { kind: "ready"; data: RoomView; sessionId: string };

type Binding = { selfId: string; sessionId: string };
type Socket = { client: RealtimeClient; topic: string; healthy: boolean; expiresAt: number };

export function openRoomConnection(
  roomId: string,
  render: (resource: RoomResource) => void,
  renderConnection: (value: boolean) => void,
) {
  const base = `/api/rooms/${roomId}`;
  const lifetime = new AbortController();
  let binding: Binding | undefined;
  let snapshot: RoomView | undefined;
  let knownRevision = -1;
  let desiredTopic: string | undefined;
  let socket: Socket | undefined;
  let authorizing = false;
  let fetching = false;
  let enqueued = false;
  let heartbeatRunning = false;
  let pollTimer: ReturnType<typeof setTimeout> | undefined;
  let initialRetryTimer: ReturnType<typeof setTimeout> | undefined;
  let initialRetryUsed = false;
  let pollDelay = 0;
  let reconnecting = false;

  function setReconnecting(value: boolean) {
    if (value === reconnecting) return;
    reconnecting = value;
    renderConnection(value);
  }

  function detach() {
    const previous = socket;
    socket = undefined;
    void previous?.client.disconnect().catch(() => undefined);
  }

  function stop() {
    lifetime.abort();
    detach();
    clearInterval(heartbeats);
    clearTimeout(pollTimer);
    clearTimeout(initialRetryTimer);
    snapshot = undefined;
    binding = undefined;
  }

  function deny(kind: "signedOut" | "denied") {
    stop();
    render({ kind });
  }

  function valid(identity: Binding) {
    if (lifetime.signal.aborted) return false;
    if (binding && (binding.sessionId !== identity.sessionId || binding.selfId !== identity.selfId)) {
      deny("signedOut");
      return false;
    }
    binding = identity;
    return true;
  }

  async function request(path: string, write = false) {
    if (lifetime.signal.aborted) return;
    const headers = new Headers();
    if (binding) {
      headers.set("X-Expected-User-Id", binding.selfId);
      headers.set("X-Expected-Session-Id", binding.sessionId);
    }
    if (write) headers.set("Content-Type", "application/json");

    const controller = new AbortController();
    const abort = () => controller.abort();
    const timeout = setTimeout(abort, 10_000);
    lifetime.signal.addEventListener("abort", abort, { once: true });
    try {
      const response = await fetch(base + path, {
        cache: "no-store", headers, method: write ? "POST" : "GET", body: write ? "{}" : undefined,
        signal: controller.signal,
      });
      if (lifetime.signal.aborted) return;
      if (response.status === 401 || response.status === 409 || response.status === 403) {
        deny(response.status === 403 ? "denied" : "signedOut");
        return;
      }
      if (!response.ok) throw new Error("Room connection unavailable");
      const data: unknown = await response.json();
      return { data, headers: response.headers };
    } finally {
      clearTimeout(timeout);
      lifetime.signal.removeEventListener("abort", abort);
    }
  }

  function adopt(view: RoomView, sessionId: string) {
    if (!valid({ selfId: view.selfId, sessionId })) return;
    if (view.revision < knownRevision || (snapshot && view.revision <= snapshot.revision)) return;
    clearTimeout(initialRetryTimer);
    knownRevision = view.revision;
    changeTopic(view.topic);
    snapshot = view;
    render({ kind: "ready", data: view, sessionId });
    setReconnecting(!navigator.onLine || !view.roster.some((member) => member.userId === view.selfId && member.connected));
  }

  async function fetchView(allowCatchUp = true) {
    if (lifetime.signal.aborted) return;
    if (fetching) {
      enqueued = true;
      return;
    }
    fetching = true;
    let behind = false;
    try {
      const response = await request("");
      if (!response) return;
      const view = roomViewSchema.parse(response.data);
      const sessionId = z.uuid().parse(response.headers.get("X-Room-Session-Id"));
      if (lifetime.signal.aborted) return;
      adopt(view, sessionId);
      behind = (snapshot?.revision ?? -1) < knownRevision;
    } catch {
      if (!lifetime.signal.aborted) {
        if (!snapshot) {
          render({ kind: "unavailable" });
          if (!initialRetryUsed && navigator.onLine) {
            initialRetryUsed = true;
            initialRetryTimer = setTimeout(() => { void fetchView(); }, 500);
          }
        }
        setReconnecting(true);
      }
    } finally {
      fetching = false;
      const catchUp = (behind && allowCatchUp) || enqueued;
      enqueued = false;
      if (catchUp && (snapshot?.revision ?? -1) < knownRevision) void fetchView(false);
    }
  }

  function schedulePoll() {
    if (lifetime.signal.aborted || pollTimer || socket?.healthy) return;
    pollTimer = setTimeout(() => {
      pollTimer = undefined;
      void poll();
    }, pollDelay || 3000 + Math.random() * 2000);
  }

  async function poll() {
    const ok = await probe(false);
    pollDelay = ok ? 0 : Math.min(pollDelay ? pollDelay * 2 : 5000, 15_000);
    schedulePoll();
  }

  function changeTopic(topic: string) {
    desiredTopic = topic;
    if (socket && socket.topic !== desiredTopic) detach();
    if (!socket) void authorize();
  }

  async function authorize() {
    if (lifetime.signal.aborted || authorizing || !desiredTopic || !navigator.onLine) return;
    authorizing = true;
    try {
      const startedAt = performance.now();
      const response = await request("/realtime", true);
      if (!response) return;
      const credentials = roomRealtimeSchema.parse(response.data);
      if (!valid(credentials) || credentials.topic !== desiredTopic) return;
      const expiresAt = startedAt + credentials.validForMs;
      if (socket) {
        const current = socket;
        await current.client.setAuth(credentials.accessToken);
        if (socket === current) current.expiresAt = expiresAt;
        return;
      }

      const endpoint = new URL(credentials.url);
      endpoint.protocol = endpoint.protocol === "https:" ? "wss:" : "ws:";
      const client = new RealtimeClient(new URL("/realtime/v1", endpoint).href, {
        params: { apikey: credentials.publishableKey }, timeout: 5000,
      });
      const current = { client, topic: credentials.topic, healthy: false, expiresAt };
      socket = current;
      await client.setAuth(credentials.accessToken);
      if (socket !== current) return;
      client.channel(roomTopic(current.topic), { config: { private: true } })
        .on("broadcast", { event: roomSignalEvent }, ({ payload }) => {
          if (socket !== current) return;
          // Supabase adds a message ID to Database Broadcast payloads.
          const signal = roomSignalSchema.extend({ id: z.uuid().optional() }).safeParse(payload);
          if (signal.success && signal.data.revision > knownRevision) {
            knownRevision = signal.data.revision;
            void fetchView();
          }
        })
        .subscribe((status) => {
          if (socket !== current) return;
          if (status === "SUBSCRIBED") {
            current.healthy = true;
            clearTimeout(pollTimer);
            pollTimer = undefined;
            void fetchView();
          } else {
            detach();
            schedulePoll();
            void fetchView();
          }
        });
    } catch {
      if (!lifetime.signal.aborted) {
        detach();
        void fetchView();
      }
    } finally {
      authorizing = false;
      schedulePoll();
    }
  }

  async function probe(renew: boolean) {
    if (lifetime.signal.aborted) return false;
    try {
      const response = await request("/heartbeat", renew);
      if (!response) return false;
      const hint = roomHeartbeatSchema.parse(response.data);
      if (!valid(hint)) return false;
      if (hint.revision >= knownRevision) {
        knownRevision = hint.revision;
        changeTopic(hint.topic);
      } else if (!socket) {
        void authorize();
      }
      if (socket && socket.expiresAt - performance.now() < 90_000) void authorize();
      if (!hint.connected && !renew) void heartbeat();
      if (snapshot ? snapshot.revision < knownRevision : !renew || socket?.healthy) void fetchView();
      if (snapshot && hint.connected && snapshot.revision === hint.revision) setReconnecting(false);
      return true;
    } catch {
      if (!lifetime.signal.aborted) {
        if (!snapshot) render({ kind: "unavailable" });
        setReconnecting(true);
        schedulePoll();
      }
      return false;
    }
  }

  async function heartbeat() {
    if (heartbeatRunning) return;
    heartbeatRunning = true;
    try {
      await probe(true);
    } finally {
      heartbeatRunning = false;
    }
  }

  const heartbeats = setInterval(() => void heartbeat(), roomHeartbeatInterval);
  schedulePoll();
  void heartbeat();

  return {
    stop,
    refresh: fetchView,
    accept(view: RoomView, sessionId: string) {
      // Command acknowledgements can overtake a GET on the same session.
      if (binding?.sessionId === sessionId) adopt(view, sessionId);
    },
    offline() {
      detach();
      setReconnecting(true);
      schedulePoll();
    },
    deny,
  };
}
