import "server-only";
import type { Sql } from "postgres";

export async function publishRoomRevision(sql: Sql, roomId: string, revision: number) {
  try {
    await sql`select private.signal_room_change(${roomId}, ${revision})`;
  } catch {
    // The change is already committed. Heartbeat recovery does not depend on Broadcast.
    console.warn("Room revision signal unavailable");
  }
}
