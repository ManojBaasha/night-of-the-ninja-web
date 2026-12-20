import "server-only";
import { setTimeout as delay } from "node:timers/promises";
import type { Sql } from "postgres";

export async function publishRoomRevision(sql: Sql, roomId: string, revision: number) {
  const claim = () => sql<{ retry_ms: number | null }[]>`
    select private.signal_room_change(${roomId}, ${revision}) as retry_ms
  `;
  try {
    const [{ retry_ms }] = await claim();
    if (retry_ms !== null) {
      // The first query has released its lock. Keep the request alive for
      // one retry, where PostgreSQL rechecks the revision and current topic.
      await delay(retry_ms + 5);
      await claim();
    }
  } catch {
    // The change is already committed. Heartbeat recovery does not depend on Broadcast.
    console.warn("Room revision signal unavailable");
  }
}
