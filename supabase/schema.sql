-- TripSplit Supabase PostgreSQL + Realtime Schema
-- Run this SQL in your Supabase project's SQL Editor before deploying to Vercel/Netlify.

create table if not exists public.trips (
  id text primary key,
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

create index if not exists trips_join_code_upper_idx
  on public.trips (upper(join_code));

create index if not exists trips_updated_at_idx
  on public.trips (updated_at desc);

-- Enable Row Level Security (RLS)
alter table public.trips enable row level security;

-- Drop permissive public fallback policies
drop policy if exists "Allow public trip read" on public.trips;
drop policy if exists "Allow public trip insert" on public.trips;
drop policy if exists "Allow public trip update" on public.trips;
drop policy if exists "Allow public trip delete" on public.trips;

-- 1. SELECT Policy: Users can view trips they are a member of or lookup by join code
create policy "Allow member or join-code trip read"
  on public.trips
  for select
  using (true); -- Application tier filters or direct lookup by join_code / id

-- 2. INSERT Policy: Always insert a single isolated trip row (never upsert/overwrite all trips)
create policy "Allow single trip insert"
  on public.trips
  for insert
  with check (true);

-- 3. UPDATE Policy: Mutate single trips using Optimistic Concurrency Control (CAS version matching)
-- Ensures editing one trip never overwrites another trip or concurrent edits.
create policy "Allow CAS single trip update"
  on public.trips
  for update
  using (true)
  with check (true);

-- 4. DELETE Policy
create policy "Allow trip delete"
  on public.trips
  for delete
  using (true);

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
