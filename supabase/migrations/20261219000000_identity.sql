create role night_app login nosuperuser nocreatedb nocreaterole noinherit noreplication nobypassrls;
create schema private;
revoke all on schema private from public, anon, authenticated, service_role;
grant usage on schema private to night_app;

create table private.profiles (
  user_id uuid primary key references auth.users(id) on delete cascade,
  username text not null check (username collate "C" ~ '^[A-Za-z0-9_]{3,20}$'),
  name_key text generated always as (lower(username collate "C")) stored unique,
  avatar_id smallint not null check (avatar_id between 1 and 12),
  created_at timestamptz not null default now()
);

revoke all on private.profiles from public, anon, authenticated, service_role;
grant select (user_id, username, avatar_id), update (avatar_id) on private.profiles to night_app;

create function private.create_profile()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
declare
  display_name text;
  avatar smallint;
begin
  -- Auth writes trusted app metadata later in the same admin-create transaction.
  select raw_app_meta_data ->> 'username', (raw_app_meta_data ->> 'avatar_id')::smallint
  into display_name, avatar
  from auth.users where id = new.id;

  if display_name is null or
     new.email is distinct from lower(display_name collate "C") || '@players.example.com' then
    raise exception 'Invalid profile identity';
  end if;

  insert into private.profiles (user_id, username, avatar_id)
  values (new.id, display_name, avatar);
  return new;
end;
$$;

revoke all on function private.create_profile() from public, anon, authenticated, service_role;
create constraint trigger create_profile_after_signup
after insert on auth.users
deferrable initially deferred
for each row execute function private.create_profile();

create table private.rate_limits (
  bucket text not null check (bucket ~ '^[0-9a-f]{64}$'),
  window_start timestamptz not null,
  count integer not null check (count between 0 and 10),
  expires_at timestamptz not null,
  primary key (bucket, window_start)
);
create index rate_limits_expiry on private.rate_limits (expires_at);
revoke all on private.rate_limits from public, anon, authenticated, service_role;

create function private.reserve_auth_attempt(buckets text[])
returns table (reserved_window timestamptz, retry_after integer)
language plpgsql security definer
set search_path = ''
as $$
declare
  current_timepoint timestamptz := statement_timestamp();
  window_start_at timestamptz := date_bin('10 minutes', current_timepoint, '2000-01-01 UTC');
  window_end_at timestamptz := window_start_at + interval '10 minutes';
  bucket_key text;
begin
  delete from private.rate_limits where expires_at <= current_timepoint;

  -- Create and lock both buckets in the same order before reserving either.
  for bucket_key in select distinct unnest(buckets) order by 1 loop
    insert into private.rate_limits (bucket, window_start, count, expires_at)
    values (bucket_key, window_start_at, 0, window_end_at)
    on conflict do nothing;

    perform 1 from private.rate_limits
    where bucket = bucket_key and window_start = window_start_at
    for update;
  end loop;

  if exists (
    select 1 from private.rate_limits
    where bucket = any(buckets) and window_start = window_start_at and count >= 10
  ) then
    return query select null::timestamptz, ceil(extract(epoch from window_end_at - current_timepoint))::integer;
    return;
  end if;

  update private.rate_limits
  set count = count + 1
  where bucket = any(buckets) and window_start = window_start_at;

  return query select window_start_at, 0;
end;
$$;

create function private.release_auth_attempt(buckets text[], reserved_window timestamptz)
returns void
language sql security definer
set search_path = ''
as $$
  update private.rate_limits
  set count = count - 1
  where bucket = any(buckets) and window_start = reserved_window and count > 0;
$$;

revoke all on function private.reserve_auth_attempt(text[]), private.release_auth_attempt(text[], timestamptz)
from public, anon, authenticated, service_role;
grant execute on function private.reserve_auth_attempt(text[]), private.release_auth_attempt(text[], timestamptz)
to night_app;
