# Server contract

## Trust model

Next.js Route Handlers authenticate every read and write. Use Supabase Auth password sessions with server-mediated username signup. Accept 3–20 ASCII letters, digits or underscores, key by lowercase. Map deterministically to lowercase-name@players.example.com internally. No mail flows. Server calls admin createUser with confirmed internal address and a supplied password, then signInWithPassword. Create the profile via an auth.users insert trigger using the validated username and preset avatar ID, unique by lowercase name. Test address acceptance with local and hosted Auth. Never accept an arbitrary email or trust editable metadata for authorization. Use the official SSR cookie client and verified claims, synchronize token refresh with Realtime, clear on logout. Use provider hashing, minimum 12 characters and maximum 72 UTF-8 bytes. No password storage in app tables.

Require same-origin JSON writes, secure cookie settings, no permissive CORS, generic failed login, persistent rate limits on signup, login and code guessing (start with 10 failures per 10 minutes per IP and identifier, tune for shared networks). Never log bodies, credentials, codes, tokens or private state. Use no-store for authenticated pages and APIs. Disable third-party tracking and link referrers on invite pages. Follow [Supabase password guidance](https://supabase.com/docs/guides/auth/password-security) and [Realtime authorization](https://supabase.com/docs/guides/realtime/authorization).

## Postgres migration outline

Use UUID keys, timestamptz, foreign keys, explicit status checks and indexes for lookup paths. Keep application tables in a private schema outside the Data API. Revoke browser grants. Use a least-privilege server database role. Apply RLS to exposed objects.

| Table | Columns and constraints |
|---|---|
| profiles | user_id PK references auth.users, username, name_key unique, avatar_id, created_at |
| rooms | id PK, code unique, host_id nullable, status lobby/playing/results/closed, revision bigint, roster_epoch bigint, both start at zero, match_id nullable, topic random UUID, last_signal_at, created_at |
| members | room_id + user_id PK, joined_at, ready, last_seen, connected, active. Partial unique user_id where active. One live room per account. |
| matches | id PK, room_id, rules_version, status live/completed/void, step_id, state jsonb private, started_at, ended_at. Unique live match per room. |
| seats | match_id + user_id PK, unique match_id + seat_no, retired, retired_at. Immutable order. |
| votes | room_id, target_id (use room_id for ABANDON so never null), voter_id, kind, roster_epoch. Unique per target/voter/kind/epoch. Increment rooms.roster_epoch on membership and connectivity changes. |
| receipts | user_id + request_id PK, payload_hash, room_id, applied_revision, created_at. Never store a private response. |
| results | match_id + user_id PK, points, place, won, forfeited, rounds, survived, eliminations, finished_at. Index user_id + finished_at. |
| rate_limits | hashed bucket key + window PK, count, expires_at. Purge expired rows. |

Derive stats from completed results at this scale. Count games, wins, win percentage (zero before first match), sum rounds, survived and eliminations, mean points including forfeits, current and longest consecutive wins ordered by finished_at then match_id. Joint winners each earn a win. A forfeit breaks a streak. Query last ten personal matches with full final standings, only for participants. No live scores on profile. Clear private match JSON on completion or void after committing summaries. Retain receipts for 24 h, reject command IDs older than that using issuedAt and validate live step IDs independently.

## Routes and consistency

- POST /api/auth/{register,login,logout}, GET /api/me, PATCH /api/me/avatar, GET /api/leaderboard and GET /api/me/history. Avatar changes apply outside matches.
- POST /api/rooms creates a room. POST /api/rooms/join also requires code. Both require requestId and issuedAt. Serialize on the actor profile row before checking the receipt for create/join. Return room ID and projected view. Existing membership in that room resumes even when full. Reject unknown, closed, playing, results, full or other active membership as applicable.
- GET /api/rooms/[id] returns revision, rosterEpoch, topic, status, roster, hostId, selfId, matchId, stepId, publicBoard, privateSelf and legalActions. Explicit allowlist on every nested object. Never spread stored state. POST /api/rooms/[id]/heartbeat returns revision, connection status and topic for active members only.
- POST /api/rooms/[id]/commands accepts requestId UUID, issuedAt, matchId or null, stepId or null, expectedRevision, rosterEpoch, kind and typed payload. Kinds READY(boolean), START, CHOOSE(choice), CONTINUE, LEAVE, FORFEIT, RETIRE_VOTE(targetId,yes), ABANDON_VOTE(yes), REOPEN. Infer actor from session. Host rights only for START and REOPEN. Validate every action including target, ownership and eligibility server-side.
- In a transaction lock room then current match, check the authenticated actor’s receipt, then recheck membership, reconcile disconnects and validate state. For a repeated successful exit after removal return only the acknowledgement. Duplicate ID with identical payload returns acknowledgement and fresh authorized view if still seated. Changed payload conflicts. Serialize joins and enforce DB uniqueness across rooms. Require exact revision for structural commands. For simultaneous choices, recap confirmations, ready flags and votes allow older revision only for matching matchId and stepId on gameplay, or matching rosterEpoch and room status on readiness and votes. Accept one choice per seat per step. Reject future revisions. Persist choice, advance all completed steps, finalize results once, increment revision and write receipt atomically. Terminal exits return acknowledgement only. Roll back on failure. No database lock across network calls.
- Return 401 for expired identity, 403 for unavailable seat, 404 for unknown invite, 409 stale/full/locked, 422 illegal input, 429 throttled. Include safe machine code and retry hint. Refresh on conflict. Retry uncertain writes with same ID. Never replay a choice into another step.

## Gameplay payloads

Wrap game inputs in CHOOSE with a choice.type discriminator. PICK uses cardId, DECLARE uses cardIds, TARGET uses seatId, PAIR uses two distinct seatIds, SWAP/EXPOSE/STRIKE use yes, RECOVER uses cardId and mode immediate/keep, INSPECT uses seatId and item house/token plus tokenHandle for token, TRADE uses none or giveHandle and takeHandle, STEAL uses none or seatId and tokenHandle, REACT uses pass or cardId. CONTINUE is a separate recap command. Validate opaque handles against the authenticated seat and current pending stage. Never accept a card effect, result, role, token value or point amount as client authority. Return publicBoard with phase, round, queue, public events and aggregate progress. privateSelf contains covered tray data, legal choices and observations per [visibility policy](visibility.md). For matching aggregate prompts, supply an empty selection action even when a seat has no suitable card.

LEAVE is lobby/results only. FORFEIT is for a live match. Apply [departure rules](visibility.md) under the room lock with membership removal, vote invalidation, topic rotation and projection refresh in the same transaction. For multiple retirements use one checkpoint restore. If a rejoined client has an old topic, clean up before subscribing to the returned topic. REOPEN clears room match_id and resets lobby readiness, preserving history. Do not expose stored state or unrevealed rank in an error payload.

## Connectivity boundary

Only a join or authenticated heartbeat renews last_seen. Heartbeats lock the room, renew the caller before evaluating other seats, then commit any connection changes and host succession. Return revision, rosterEpoch, connection status and topic. A timestamp refresh alone never increments revision or emits a signal. Measure both thresholds from last_seen. Disconnect at 60 seconds and allow retirement at 180 seconds total. Refresh the room view before voting. A returning player cancels outstanding votes on heartbeat. An already retired seat receives 403.

## Transport

Use one private room channel per active tab. Disable public channels. Allow authenticated SELECT on realtime.messages for Broadcast only when a fixed-search-path membership helper verifies auth.uid() and the current topic. Deny browser sends. Rotate topic on membership removal because authorizations can be cached. Recheck on every HTTP read. Publish only a revision after commit from server, throttle via atomic last_signal_at claim per room (500 ms). If a current revision is throttled, the active request waits outside the database transaction and retries once after the slot opens. Recheck the revision and topic under lock. Heartbeat recovers missed or failed signals. No player names, targets, roles, selections or database row feeds. Do not rely on serverless background timers.

Subscribe then fetch. Coalesce signals during an in-flight read, fetch again if behind, discard out-of-order replies and clear old views on account change. Retry a transient initial snapshot failure once after a short delay, then use ordinary heartbeat recovery even if the socket is healthy. On focus, channel error or reconnect revalidate session and fetch. Fall back to jittered 3–5 s revision polling during socket loss, back off to 15 s on failures. Stop polling on healthy subscription. Stop all transport on exit. Never optimistically reveal outcomes.
