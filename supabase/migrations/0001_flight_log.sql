-- Flight log schema. Any signed-in user can read and write all records:
-- this is a private app, and public sign-ups are turned off in Supabase.

create table public.aircraft (
  id uuid primary key default gen_random_uuid(),
  registration text not null unique,
  type text,
  notes text,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table public.flights (
  id uuid primary key default gen_random_uuid(),
  aircraft_id uuid not null references public.aircraft(id) on delete restrict,
  flight_date date not null default current_date,
  description text,
  pilot text not null,
  passenger_2 text,
  passenger_3 text,
  passenger_4 text,
  tach_start numeric(8,1),
  tach_end numeric(8,1),
  hobbs_start numeric(8,1) not null,
  hobbs_end numeric(8,1) not null,
  hours_flown numeric(6,1) generated always as (hobbs_end - hobbs_start) stored,
  oil_added numeric(5,2) not null default 0,   -- quarts/litres, see app setting
  fuel_remaining numeric(6,1),                 -- litres/gallons, see app setting
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint hobbs_order check (hobbs_end >= hobbs_start),
  constraint tach_order check (tach_end is null or tach_start is null or tach_end >= tach_start)
);

create index flights_aircraft_date_idx on public.flights (aircraft_id, flight_date desc, hobbs_end desc);

create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

create trigger flights_touch before update on public.flights
for each row execute function public.touch_updated_at();

alter table public.aircraft enable row level security;
alter table public.flights enable row level security;

create policy "signed in users manage aircraft" on public.aircraft
  for all to authenticated using (true) with check (true);
create policy "signed in users manage flights" on public.flights
  for all to authenticated using (true) with check (true);
