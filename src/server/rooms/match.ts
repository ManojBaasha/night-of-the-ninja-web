import "server-only";
import type { JSONValue } from "postgres";
import type { PlayChoice, PrivateSelf, PublicGame } from "@/lib/play";
import type { RoomRow, RoomTx } from "./store";

export type MatchResult = {
  userId: string;
  points: number;
  place: number | null;
  won: boolean;
  forfeited: boolean;
  rounds: number;
  survived: number;
  eliminations: number;
};

export type FinalRecap = {
  outcome:
    | { kind: "house"; house: "crane" | "lotus" }
    | { kind: "override"; house: "crane" | "lotus" | "ronin"; holder: string }
    | { kind: "tie" };
  recipients: string[];
  revealed: Record<string, string>;
  mastermind: string | null;
  tokenCounts: Record<string, number>;
  awards: Record<string, number[]>;
};

export type MatchOutcome =
  | { status: "live" }
  | { status: "completed"; results: MatchResult[]; finalRecap: FinalRecap }
  | { status: "void" };

// entropyKey is returned only when a new random stream starts and stays in
// the server-only matches row.
export type MatchState = { state: JSONValue; stepId: string; entropyKey?: string; outcome?: MatchOutcome };

export type MatchInput = PlayChoice | { type: "CONTINUE" };

export type MatchProjection = { game: PublicGame; self: PrivateSelf; actions: ("CHOOSE" | "CONTINUE")[] };

export type MatchAdapter = {
  rulesVersion: string;
  initialize(orderedUserIds: readonly string[]): MatchState;
  // Invoked once with all departures under the room and match locks. The
  // reducer owns checkpoint restore, frozen balances, recap and fresh entropy.
  retire(input: {
    state: JSONValue;
    entropyKey: string | null;
    departingUserIds: readonly string[];
    remainingUserIds: readonly string[];
  }): MatchState;
  // Rejections throw AuthResponseError with a safe code and no state detail.
  apply(input: { state: JSONValue; entropyKey: string | null; actor: string; input: MatchInput }): MatchState;
  project(state: JSONValue, actor: string): MatchProjection | null;
};

export type LockedMatch = { id: string; state: JSONValue; stepId: string; entropyKey: string | null };

export async function lockMatch(sql: RoomTx, matchId: string, rulesVersion: string) {
  const [row] = await sql<{ id: string; state: JSONValue; step_id: string; entropy_key: string | null }[]>`
    select id, state, step_id, entropy_key from private.matches
    where id = ${matchId} and status = 'live' and rules_version = ${rulesVersion}
    for no key update
  `;
  return row && { id: row.id, state: row.state, stepId: row.step_id, entropyKey: row.entropy_key } satisfies LockedMatch;
}

// Persists a reducer transition. A completed match commits one result row per
// participant before its private state and entropy are cleared, all inside the
// caller's transaction, and moves the room to results.
export async function commitMatch(sql: RoomTx, room: RoomRow, match: LockedMatch, next: MatchState, now: Date) {
  const outcome = next.outcome ?? { status: "live" };
  switch (outcome.status) {
    case "live":
      await sql`
        update private.matches set state = ${sql.json(next.state)}, step_id = ${next.stepId},
          entropy_key = ${next.entropyKey ?? match.entropyKey}
        where id = ${match.id}
      `;
      return "live" as const;
    case "completed": {
      const seats = await sql<{ user_id: string }[]>`
        select user_id from private.seats where match_id = ${match.id} order by user_id
      `;
      const participants = outcome.results.map(({ userId }) => userId).sort();
      if (participants.join() !== seats.map(({ user_id }) => user_id).join()) {
        throw new Error("Results must cover each participant once");
      }
      const rows = outcome.results.map((result) => ({
        match_id: match.id,
        user_id: result.userId,
        points: result.points,
        place: result.place,
        won: result.won,
        forfeited: result.forfeited,
        rounds: result.rounds,
        survived: result.survived,
        eliminations: result.eliminations,
        finished_at: now,
      }));
      await sql`
        insert into private.results ${sql(rows,
          "match_id", "user_id", "points", "place", "won", "forfeited", "rounds", "survived", "eliminations", "finished_at")}
      `;
      await sql`
        update private.matches set status = 'completed', state = null, entropy_key = null,
          step_id = ${next.stepId}, ended_at = ${now},
          final_recap = ${sql.json(outcome.finalRecap as unknown as JSONValue)}
        where id = ${match.id}
      `;
      await sql`update private.rooms set status = 'results' where id = ${room.id}`;
      return "completed" as const;
    }
    case "void":
      return "void" as const;
    default: {
      const unreachable: never = outcome;
      throw new Error(`Unhandled match outcome ${JSON.stringify(unreachable)}`);
    }
  }
}
