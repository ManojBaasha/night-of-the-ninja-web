create table private.rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique check (code collate "C" ~ '^[A-HJ-NP-Z2-9]{6}$'),
  host_id uuid references private.profiles(user_id),
  status text not null default 'lobby' check (status in ('lobby', 'playing', 'results', 'closed')),
  revision bigint not null default 0 check (revision >= 0),
  roster_epoch bigint not null default 0 check (roster_epoch >= 0),
  match_id uuid,
  topic uuid not null unique default gen_random_uuid(),
  last_signal_at timestamptz,
  created_at timestamptz not null default now()
);

create table private.members (
  room_id uuid not null references private.rooms(id),
  user_id uuid not null references private.profiles(user_id),
  joined_at timestamptz not null default now(),
  ready boolean not null default false,
  last_seen timestamptz not null default now(),
  connected boolean not null default true,
  active boolean not null default true,
  primary key (room_id, user_id),
  check (connected or not ready),
  check (active or not connected)
);

create unique index members_one_active_room on private.members(user_id) where active;
create index members_active_roster on private.members(room_id, joined_at, user_id) where active;

create table private.matches (
  id uuid primary key default gen_random_uuid(),
  room_id uuid not null references private.rooms(id),
  rules_version text not null,
  status text not null check (status in ('live', 'completed', 'void')),
  step_id uuid not null,
  state jsonb,
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  unique (room_id, id),
  check ((ended_at is null) = (status = 'live'))
);

create unique index matches_one_live on private.matches(room_id) where status = 'live';
alter table private.rooms add foreign key (id, match_id) references private.matches(room_id, id);

create table private.seats (
  match_id uuid not null references private.matches(id),
  user_id uuid not null references private.profiles(user_id),
  seat_no smallint not null check (seat_no between 1 and 11),
  retired boolean not null default false,
  retired_at timestamptz,
  primary key (match_id, user_id),
  unique (match_id, seat_no),
  check (retired = (retired_at is not null))
);

create table private.receipts (
  user_id uuid not null references private.profiles(user_id),
  request_id uuid not null,
  payload_hash text not null check (payload_hash ~ '^[0-9a-f]{64}$'),
  room_id uuid not null references private.rooms(id),
  applied_revision bigint not null check (applied_revision >= 0),
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create index receipts_expiry on private.receipts(created_at);

create table private.votes (
  room_id uuid not null,
  target_id uuid not null,
  voter_id uuid not null,
  kind text not null check (kind in ('RETIRE', 'ABANDON')),
  roster_epoch bigint not null check (roster_epoch >= 0),
  primary key (room_id, target_id, voter_id, kind, roster_epoch),
  foreign key (room_id, voter_id) references private.members(room_id, user_id),
  check ((kind = 'ABANDON' and target_id = room_id) or kind = 'RETIRE')
);

revoke all on private.rooms, private.members, private.matches, private.seats, private.receipts, private.votes
from public, anon, authenticated, service_role;
grant select, insert on private.rooms, private.members, private.matches, private.seats, private.receipts to night_app;
grant update (host_id, status, revision, roster_epoch, match_id, topic) on private.rooms to night_app;
grant update (joined_at, ready, last_seen, connected, active) on private.members to night_app;
grant update (status) on private.matches to night_app;
grant delete on private.receipts to night_app;
