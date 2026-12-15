-- Everyone signed in can see all flights, but only the person who logged a flight
-- can change or delete it. (Admin edits go through the Supabase dashboard.)
drop policy "signed in users manage flights" on public.flights;

create policy "signed in users read flights" on public.flights
  for select to authenticated using (true);
create policy "signed in users log flights as themselves" on public.flights
  for insert to authenticated with check (created_by = (select auth.uid()));
create policy "users edit their own flights" on public.flights
  for update to authenticated using (created_by = (select auth.uid())) with check (created_by = (select auth.uid()));
create policy "users delete their own flights" on public.flights
  for delete to authenticated using (created_by = (select auth.uid()));
