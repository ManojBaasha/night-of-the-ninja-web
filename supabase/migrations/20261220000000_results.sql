-- Server-held entropy key for the current stream of a live match. Cleared with
-- the private state when the match completes or is voided.
alter table private.matches add column entropy_key text
  check (entropy_key is null or entropy_key ~ '^[0-9a-f]{64}$');
alter table private.matches add constraint matches_finished_private_cleared
  check (status = 'live' or (state is null and entropy_key is null));

create table private.results (
  match_id uuid not null,
  user_id uuid not null,
  points integer not null check (points >= 0),
  place smallint check (place between 1 and 11),
  won boolean not null,
  forfeited boolean not null,
  rounds integer not null check (rounds >= 0),
  survived integer not null check (survived between 0 and rounds),
  eliminations integer not null check (eliminations >= 0),
  finished_at timestamptz not null,
  primary key (match_id, user_id),
  foreign key (match_id, user_id) references private.seats(match_id, user_id),
  check ((forfeited and place is null and not won) or (not forfeited and place is not null))
);

create index results_user_history on private.results(user_id, finished_at desc, match_id desc);

revoke all on private.results from public, anon, authenticated, service_role;
grant select, insert on private.results to night_app;
grant update (entropy_key) on private.matches to night_app;
