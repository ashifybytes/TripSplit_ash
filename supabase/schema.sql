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

-- Collaborative hackathon-ready policy: allow read/write access via the public anon key.
-- For multi-tenant production hardening with Supabase Auth, scope policies to authenticated trip members.
drop policy if exists "Allow public trip read" on public.trips;
create policy "Allow public trip read"
  on public.trips
  for select
  using (true);

drop policy if exists "Allow public trip insert" on public.trips;
create policy "Allow public trip insert"
  on public.trips
  for insert
  with check (true);

drop policy if exists "Allow public trip update" on public.trips;
create policy "Allow public trip update"
  on public.trips
  for update
  using (true)
  with check (true);

drop policy if exists "Allow public trip delete" on public.trips;
create policy "Allow public trip delete"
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
