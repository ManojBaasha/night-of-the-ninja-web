"use client";

import { useRouter } from "next/navigation";
import type { RoomCommand, RoomView } from "@/lib/rooms";
import type { useRoom } from "@/client/useRoom";
import { newRoomRequest, useRoomWrite } from "./use-room-write";

export type RoomChoice<Command extends RoomCommand = RoomCommand> =
  Command extends RoomCommand ? Pick<Command, "kind" | "payload"> : never;

export type RoomDelivery = ReturnType<typeof useRoom>;

export function useRoomCommand(roomId: string, view: RoomView, sessionId: string, delivery: RoomDelivery) {
  const router = useRouter();
  const action = useRoomWrite(`/api/rooms/${roomId}/commands`, view.selfId, (result) => {
    if (result.view) delivery.accept(result.view, sessionId);
    else router.replace("/");
  }, {
    id: sessionId,
    onError(code) {
      if (code === "SIGN_IN_REQUIRED" || code === "SESSION_CHANGED") delivery.deny("signedOut");
      else if (code === "SEAT_UNAVAILABLE") delivery.deny("denied");
      else void delivery.refresh();
    },
  });

  function command(choice: RoomChoice) {
    const input: RoomCommand = {
      ...newRoomRequest(),
      matchId: view.matchId,
      stepId: view.stepId,
      expectedRevision: view.revision,
      rosterEpoch: view.rosterEpoch,
      ...choice,
    };
    void action.send(input);
  }

  return { action, command, disabled: action.pending || action.uncertain || delivery.reconnecting };
}
