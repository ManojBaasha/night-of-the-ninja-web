-- Keep the deciding-round award summary after private match state is cleared so
-- the results screen can show final Honor awards without a recap step.
alter table private.matches
  add column final_recap jsonb;

alter table private.matches
  add constraint matches_live_without_final_recap check (
    status <> 'live' or final_recap is null
  );

grant update (final_recap) on private.matches to night_app;
