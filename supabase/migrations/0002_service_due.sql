-- Next major service: due at a Tach (or Hobbs) reading, with a reminder window.
-- Additive only: existing rows and the current app keep working.
alter table public.aircraft
  add column service_due_hours numeric(8,1),
  add column service_due_basis text not null default 'tach' check (service_due_basis in ('tach', 'hobbs')),
  add column service_warn_hours numeric(5,1) not null default 10 check (service_warn_hours >= 0),
  add column service_booked_date date,
  add column service_note text;
