-- Customer delivery points offered as Total FTL destinations. Rows hold customer facility names, so they are
-- loaded from a private file (scripts/load-delivery-points.ts) and never committed. Only the service role reads.
create table if not exists public.delivery_points (
  id bigint generated always as identity primary key,
  source_key text not null unique,
  name text not null,
  city text not null,
  county text not null default '',
  lat double precision not null check (lat between -90 and 90),
  lng double precision not null check (lng between -180 and 180),
  address text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.delivery_points enable row level security;
revoke all on public.delivery_points from anon, authenticated;
grant select, insert, update, delete on public.delivery_points to service_role;
