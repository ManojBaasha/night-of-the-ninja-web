alter table private.members add column retirement_eligible boolean not null default false;

grant update (retirement_eligible) on private.members to night_app;
grant update (step_id, state, ended_at) on private.matches to night_app;
grant update (retired, retired_at) on private.seats to night_app;
grant select, insert, delete on private.votes to night_app;

create function private.can_receive_room_signal(channel text)
returns boolean
language sql stable security definer set search_path = ''
as $$
  select exists (
    select 1
    from private.rooms as r
    join private.members as m on m.room_id = r.id
    where r.topic = case when channel ~ '^room:[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                        then substring(channel from 6)::uuid end
      and m.user_id = auth.uid() and m.active and r.status <> 'closed'
      and (r.status = 'lobby' or exists (
        select 1 from private.seats as s
        where s.match_id = r.match_id and s.user_id = m.user_id and not s.retired
      ))
  );
$$;

revoke all on function private.can_receive_room_signal(text) from public;
grant execute on function private.can_receive_room_signal(text) to authenticated;

alter table realtime.messages enable row level security;
grant select on realtime.messages to authenticated;
create policy "active room members receive revision broadcasts"
on realtime.messages for select to authenticated
-- Realtime probes read policy with a synthetic row whose private flag is unset.
using (extension = 'broadcast' and topic = realtime.topic() and private.can_receive_room_signal(topic));

-- The app can only request a revision broadcast. It cannot choose a topic or
-- payload, and the room lock orders this claim with any concurrent rotation.
create function private.signal_room_change(room uuid, changed_revision bigint)
returns void
language plpgsql security definer set search_path = ''
as $$
declare current_topic uuid;
begin
  update private.rooms
    set last_signal_at = clock_timestamp()
    where id = room and revision = changed_revision and status <> 'closed'
      and (last_signal_at is null or last_signal_at <= clock_timestamp() - interval '500 milliseconds')
    returning topic into current_topic;
  if found then
    perform realtime.send(jsonb_build_object('revision', changed_revision), 'revision', 'room:' || current_topic, true);
  end if;
end;
$$;

revoke all on function private.signal_room_change(uuid, bigint) from public;
grant execute on function private.signal_room_change(uuid, bigint) to night_app;
