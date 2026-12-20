-- Final standings for completed Lanterns & Moths matches. Written once, in the
-- same transaction as the move that ends the match, under the room lock.
-- Void matches never produce rows. Forfeited seats are recorded with no place.

create table private.results (
  match_id uuid not null references private.matches(id),
  user_id uuid not null references private.profiles(user_id),
  seat_no smallint not null check (seat_no between 1 and 11),
  place smallint check (place between 1 and 11),
  embers integer not null check (embers >= 0),
  winner boolean not null,
  forfeit boolean not null,
  rounds integer not null check (rounds >= 0),
  created_at timestamptz not null default now(),
  primary key (match_id, user_id),
  unique (match_id, seat_no),
  check (forfeit = (place is null)),
  check (not (forfeit and winner))
);

create index results_user_history on private.results(user_id, created_at desc);

revoke all on private.results from public, anon, authenticated, service_role;
grant select, insert on private.results to night_app;
