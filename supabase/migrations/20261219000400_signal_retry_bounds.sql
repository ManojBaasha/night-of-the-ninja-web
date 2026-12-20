create or replace function private.signal_room_change(room uuid, changed_revision bigint)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  current_topic uuid;
  last_sent timestamptz;
  sent_at timestamptz;
  cooldown constant interval := interval '500 milliseconds';
  remaining interval;
begin
  select topic, last_signal_at into current_topic, last_sent
  from private.rooms
  where id = room and revision = changed_revision and status <> 'closed'
  for no key update;
  if not found then
    return null;
  end if;

  sent_at := clock_timestamp();
  if last_sent > sent_at - cooldown then
    -- Bound the interval before converting to integer milliseconds.
    remaining := cooldown - (sent_at - least(last_sent, sent_at));
    return ceil(extract(epoch from remaining) * 1000)::integer;
  end if;

  update private.rooms set last_signal_at = sent_at where id = room;
  perform realtime.send(jsonb_build_object('revision', changed_revision), 'revision', 'room:' || current_topic, true);
  return null;
end;
$$;
