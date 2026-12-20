-- Return the wait for a throttled current revision. Null means sent or obsolete.
drop function private.signal_room_change(uuid, bigint);

create function private.signal_room_change(room uuid, changed_revision bigint)
returns integer
language plpgsql security definer set search_path = ''
as $$
declare
  current_topic uuid;
  last_sent timestamptz;
  sent_at timestamptz;
  retry_ms integer;
begin
  select topic, last_signal_at into current_topic, last_sent
  from private.rooms
  where id = room and revision = changed_revision and status <> 'closed'
  for no key update;
  if not found then
    return null;
  end if;

  sent_at := clock_timestamp();
  retry_ms := ceil(extract(epoch from (last_sent + interval '500 milliseconds' - sent_at)) * 1000);
  if retry_ms > 0 then
    return least(retry_ms, 500);
  end if;

  update private.rooms set last_signal_at = sent_at where id = room;
  perform realtime.send(jsonb_build_object('revision', changed_revision), 'revision', 'room:' || current_topic, true);
  return null;
end;
$$;

revoke all on function private.signal_room_change(uuid, bigint) from public;
grant execute on function private.signal_room_change(uuid, bigint) to night_app;
