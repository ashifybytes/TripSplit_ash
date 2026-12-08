-- TripSplit Supabase PostgreSQL + Realtime Schema & Privacy Migration
-- Safe to run on both fresh databases and existing TripSplit projects.

create table if not exists public.trips (
  id text primary key,
  owner_id uuid null,
  member_user_ids uuid[] not null default '{}'::uuid[],
  name text not null,
  origin text not null,
  destination text not null,
  start_date text not null,
  end_date text not null,
  base_currency text not null default 'USD',
  join_code text not null unique,
  cover_image text not null default '',
  status text not null default 'active' check (status in ('active', 'closed')),
  closed_at timestamptz null,
  version integer not null default 1 check (version >= 1),
  updated_at timestamptz not null default timezone('utc', now()),
  members jsonb not null default '[]'::jsonb,
  stops jsonb not null default '[]'::jsonb,
  expenses jsonb not null default '[]'::jsonb,
  settled_transfers jsonb not null default '{}'::jsonb
);

-- Migration for existing tables missing ownership columns
alter table public.trips
  add column if not exists owner_id uuid null,
  add column if not exists member_user_ids uuid[] not null default '{}'::uuid[];

create index if not exists trips_join_code_upper_idx
  on public.trips (upper(join_code));

create index if not exists trips_updated_at_idx
  on public.trips (updated_at desc);

create index if not exists trips_owner_id_idx
  on public.trips (owner_id);

create index if not exists trips_member_user_ids_gin_idx
  on public.trips using gin (member_user_ids);

-- Enable Row Level Security (RLS)
alter table public.trips enable row level security;

-- Drop older permissive policies
drop policy if exists "Allow public trip read" on public.trips;
drop policy if exists "Allow public trip insert" on public.trips;
drop policy if exists "Allow public trip update" on public.trips;
drop policy if exists "Allow public trip delete" on public.trips;
drop policy if exists "Allow member or join-code trip read" on public.trips;
drop policy if exists "Allow single trip insert" on public.trips;
drop policy if exists "Allow CAS single trip update" on public.trips;
drop policy if exists "Allow trip delete" on public.trips;

-- 1. SELECT: Users only read trips they own, are a member of, or legacy/demo unowned trips (owner_id is null)
create policy "Allow owner or member trip read"
  on public.trips
  for select
  using (
    owner_id is null
    or auth.uid() = owner_id
    or auth.uid() = any(member_user_ids)
  );

-- 2. INSERT: Single isolated trip insert; owner_id must match signed-in user or remain null for pre-auth/demo trips
create policy "Allow isolated single trip insert"
  on public.trips
  for insert
  with check (
    owner_id is null
    or auth.uid() = owner_id
  );

-- 3. UPDATE: Single-trip CAS updates allowed for owner, members, or unowned trips
create policy "Allow owner or member CAS trip update"
  on public.trips
  for update
  using (
    owner_id is null
    or auth.uid() = owner_id
    or auth.uid() = any(member_user_ids)
  )
  with check (
    owner_id is null
    or auth.uid() = owner_id
    or auth.uid() = any(member_user_ids)
  );

-- 4. DELETE: Owner only (or unowned demo rows)
create policy "Allow owner trip delete"
  on public.trips
  for delete
  using (
    owner_id is null
    or auth.uid() = owner_id
  );

-- Safe join-code preview RPC (exposes only summary metadata, never expenses or budgets)
create or replace function public.lookup_trip_by_code(p_join_code text)
returns table (
  id text,
  name text,
  origin text,
  destination text,
  start_date text,
  end_date text,
  base_currency text,
  join_code text,
  member_count integer,
  status text
)
language plpgsql
security definer
set search_path = public
as $$
begin
  return query
  select
    t.id,
    t.name,
    t.origin,
    t.destination,
    t.start_date,
    t.end_date,
    t.base_currency,
    t.join_code,
    coalesce(jsonb_array_length(t.members), 0)::integer as member_count,
    t.status
  from public.trips t
  where upper(t.join_code) = upper(trim(coalesce(p_join_code, '')))
  limit 1;
end;
$$;

-- Safe join-code redemption RPC (links auth.uid() into member_user_ids + members without overwriting other fields)
create or replace function public.join_trip_by_code(
  p_join_code text,
  p_member_name text,
  p_joined_at text default null
)
returns table (
  trip jsonb,
  member_id text
)
language plpgsql
security definer
set search_path = public
as $$
declare
  v_trip public.trips%rowtype;
  v_uid uuid := auth.uid();
  v_clean_name text := left(trim(coalesce(p_member_name, '')), 60);
  v_members jsonb;
  v_existing_id text;
  v_new_id text;
  v_joined_at text;
  v_idx integer;
  v_colors text[] := array['#E65D45', '#0F766E', '#7C3AED', '#D97706', '#2563EB', '#DB2777'];
  v_color text;
  v_new_members jsonb := '[]'::jsonb;
  v_elem jsonb;
  v_member_user_ids uuid[];
begin
  if v_clean_name = '' then
    raise exception 'Your display name is required.';
  end if;

  select *
  into v_trip
  from public.trips t
  where upper(t.join_code) = upper(trim(coalesce(p_join_code, '')))
  for update;

  if not found then
    raise exception 'No trip found matching that join code.';
  end if;

  v_members := coalesce(v_trip.members, '[]'::jsonb);

  -- Check if authenticated user or display name already exists in trip members
  if v_uid is not null then
    select elem->>'id'
    into v_existing_id
    from jsonb_array_elements(v_members) elem
    where elem->>'userId' = v_uid::text
    limit 1;
  end if;

  if v_existing_id is null then
    select elem->>'id'
    into v_existing_id
    from jsonb_array_elements(v_members) elem
    where lower(elem->>'name') = lower(v_clean_name)
    limit 1;
  end if;

  if v_existing_id is not null then
    -- Link userId if missing on existing member
    for v_idx in 0 .. jsonb_array_length(v_members) - 1 loop
      v_elem := v_members->v_idx;
      if (v_elem->>'id') = v_existing_id and v_uid is not null and coalesce(v_elem->>'userId', '') = '' then
        v_elem := v_elem || jsonb_build_object('userId', v_uid::text);
      end if;
      v_new_members := v_new_members || jsonb_build_array(v_elem);
    end loop;
    v_new_id := v_existing_id;
  else
    if v_trip.status = 'closed' then
      raise exception 'This trip is already closed for new members.';
    end if;

    v_new_id := 'mem_' || substr(replace(gen_random_uuid()::text, '-', ''), 1, 10);
    v_joined_at := coalesce(nullif(trim(coalesce(p_joined_at, '')), ''), timezone('utc', now())::text);
    v_color := v_colors[1 + (jsonb_array_length(v_members) % array_length(v_colors, 1))];
    v_new_members := v_members || jsonb_build_array(
      jsonb_build_object(
        'id', v_new_id,
        'userId', case when v_uid is not null then v_uid::text else null end,
        'name', v_clean_name,
        'role', 'member',
        'joinedAt', v_joined_at,
        'leftAt', null,
        'color', v_color
      )
    );
  end if;

  v_member_user_ids := coalesce(v_trip.member_user_ids, '{}'::uuid[]);
  if v_uid is not null and not (v_uid = any(v_member_user_ids)) then
    v_member_user_ids := array_append(v_member_user_ids, v_uid);
  end if;

  update public.trips
  set
    members = v_new_members,
    member_user_ids = v_member_user_ids,
    version = v_trip.version + 1,
    updated_at = timezone('utc', now())
  where id = v_trip.id
  returning * into v_trip;

  return query
  select to_jsonb(v_trip), v_new_id;
end;
$$;

grant execute on function public.lookup_trip_by_code(text) to anon, authenticated;
grant execute on function public.join_trip_by_code(text, text, text) to anon, authenticated;

-- Enable Supabase Realtime replication for live multi-user sync
do $$
begin
  if not exists (
    select 1
    from pg_publication_tables
    where pubname = 'supabase_realtime'
      and schemaname = 'public'
      and tablename = 'trips'
  ) then
    alter publication supabase_realtime add table public.trips;
  end if;
end $$;
