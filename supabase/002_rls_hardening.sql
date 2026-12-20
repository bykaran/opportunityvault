-- Run this migration if you already executed an earlier schema.sql.
-- It tightens ownership checks on child records so users can only link
-- their own opportunities, collections and related records.

drop policy if exists "Users manage own collection links" on public.opportunity_collections;
create policy "Users manage own collection links" on public.opportunity_collections for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid())
    and exists (select 1 from public.collections c where c.id = collection_id and c.user_id = auth.uid())
  );

drop policy if exists "Users manage own applications" on public.applications;
create policy "Users manage own applications" on public.applications for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));

drop policy if exists "Users manage own notes" on public.notes;
create policy "Users manage own notes" on public.notes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));

drop policy if exists "Users manage own reminders" on public.reminders;
create policy "Users manage own reminders" on public.reminders for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));

drop policy if exists "Users manage own activity logs" on public.activity_logs;
create policy "Users manage own activity logs" on public.activity_logs for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));
