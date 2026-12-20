"use client";

import { useEffect, useRef, useState } from "react";
import { roomAckSchema, type RoomAck } from "@/lib/rooms";

const messages: Record<string, string> = {
  INVITE_UNKNOWN: "This invitation could not be found.",
  ALREADY_SEATED: "You already have a seat in another room.",
  ROOM_LOCKED: "This room is no longer open for that action.",
  ROOM_FULL: "All 11 seats are taken.",
  ROOM_CHANGED: "The room changed. Refresh the lobby before trying again.",
  READY_UNAVAILABLE: "Your seat must be connected before you can get ready.",
  SEAT_UNAVAILABLE: "This seat is no longer available.",
  SIGN_IN_REQUIRED: "Your session ended. Sign in again to continue.",
  SESSION_CHANGED: "Your account changed. Refresh to continue.",
  THROTTLED: "Too many attempts. Wait a few minutes and try again.",
  VOTE_UNAVAILABLE: "The available vote changed. Check the current room before trying again.",
  VOTE_TARGET_INVALID: "That player is no longer eligible for this vote.",
  DEPARTURE_UNAVAILABLE: "Couldn’t complete the departure. Try again.",
  REQUEST_TIME_INVALID: "Check your device clock, then refresh and try again.",
  HOST_REQUIRED: "Only the host can do that.",
  GAME_UNAVAILABLE: "The match isn’t accepting moves right now.",
  GAME_NOT_REQUIRED: "Your move for this step is already locked in.",
  GAME_WRONG_PHASE: "The table moved on. Check the current step.",
  GAME_CARD_NOT_HELD: "That charm is no longer in your hand.",
  GAME_INVALID_TARGET: "That target isn’t allowed for this charm.",
  GAME_INVALID_ACTION: "That move isn’t allowed.",
  GAME_NOT_PARTICIPANT: "You no longer have a seat in this match.",
};

export function newRoomRequest() {
  return { requestId: crypto.randomUUID(), issuedAt: new Date().toISOString() };
}

export function useRoomWrite(
  endpoint: string,
  actor: string,
  onSuccess: (result: RoomAck) => void,
  session?: { id: string; onError: (code: string) => void },
) {
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState("");
  const [uncertain, setUncertain] = useState(false);
  const saved = useRef<object | undefined>(undefined);
  const inFlight = useRef<AbortController | undefined>(undefined);
  useEffect(() => () => inFlight.current?.abort(), []);

  async function send(input: object) {
    if (inFlight.current) return;
    const controller = new AbortController();
    inFlight.current = controller;
    setPending(true);
    setMessage("");
    setUncertain(false);
    saved.current = input;
    try {
      const response = await fetch(endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-Expected-User-Id": actor,
          ...(session && { "X-Expected-Session-Id": session.id }),
        },
        body: JSON.stringify(input),
        signal: controller.signal,
      });
      if (response.status >= 500) throw new Error("Response unavailable");
      const result = await response.json();
      if (controller.signal.aborted) return;
      if (!response.ok) {
        saved.current = undefined;
        const code = typeof result.code === "string" ? result.code : "";
        setMessage(Object.hasOwn(messages, code) ? messages[code] : "This action could not be completed.");
        session?.onError(code);
        return;
      }
      const ack = roomAckSchema.parse(result);
      if (ack.view && ack.view.selfId !== actor) throw new Error("Session changed");
      saved.current = undefined;
      onSuccess(ack);
    } catch {
      if (!controller.signal.aborted) {
        setMessage("The response was interrupted. Retry the same action.");
        setUncertain(true);
      }
    } finally {
      inFlight.current = undefined;
      if (!controller.signal.aborted) setPending(false);
    }
  }

  return {
    send, pending, message, uncertain,
    retry: () => saved.current && send(saved.current),
  };
}
