-- OpportunityVault migration 004: usage quotas (AI/import), email reminder support, input hardening.
-- Run once in the Supabase SQL Editor (after schema.sql and 003_grants_and_triggers.sql). Safe to re-run.

-- 1. Per-user daily usage counters (used by the extract-url function). Not readable or writable by clients.
create table if not exists public.usage_counters (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null default current_date,
  kind text not null,
  count integer not null default 0,
  primary key (user_id, day, kind)
);
alter table public.usage_counters enable row level security;
revoke all on public.usage_counters from anon, authenticated;

create or replace function public.bump_usage(p_kind text)
returns integer language plpgsql security definer set search_path = '' as $$
declare n integer;
begin
  if auth.uid() is null then raise exception 'Not signed in'; end if;
  if p_kind not in ('import', 'ai') then raise exception 'Unknown usage kind'; end if;
  insert into public.usage_counters (user_id, day, kind, count) values (auth.uid(), current_date, p_kind, 1)
  on conflict (user_id, day, kind) do update set count = public.usage_counters.count + 1
  returning count into n;
  delete from public.usage_counters where user_id = auth.uid() and day < current_date - 7;
  return n;
end;
$$;
revoke all on function public.bump_usage(text) from public, anon;
grant execute on function public.bump_usage(text) to authenticated;

-- 2. Email reminder preferences and bookkeeping.
alter table public.profiles add column if not exists email_reminders boolean not null default true;
alter table public.reminders add column if not exists sent_at timestamptz;

create table if not exists public.deadline_notices (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  deadline date not null,
  days_before integer not null,
  sent_at timestamptz not null default now(),
  unique (opportunity_id, deadline, days_before)
);
alter table public.deadline_notices enable row level security;
revoke all on public.deadline_notices from anon, authenticated; -- only the server (service role) touches this table

create index if not exists reminders_due_idx on public.reminders (remind_at) where is_completed = false and sent_at is null;

-- 3. Input hardening: only http(s) links, sane lengths. NOT VALID = applies to new/changed rows, existing rows are left alone.
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'opp_source_url_http') then
    alter table public.opportunities add constraint opp_source_url_http check (source_url is null or source_url = '' or source_url ~* '^https?://') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'opp_application_url_http') then
    alter table public.opportunities add constraint opp_application_url_http check (application_url is null or application_url = '' or application_url ~* '^https?://') not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'opp_lengths') then
    alter table public.opportunities add constraint opp_lengths check (length(title) <= 500 and length(coalesce(description, '')) <= 60000 and length(coalesce(requirements, '')) <= 20000 and length(coalesce(source_url, '')) <= 2000) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'notes_length') then
    alter table public.notes add constraint notes_length check (length(content) <= 20000) not valid;
  end if;
end $$;

-- 4. Make sure the tags and tag-link policies also check ownership of what they link.
drop policy if exists "Users manage own opportunity tags" on public.opportunity_tags;
create policy "Users manage own opportunity tags" on public.opportunity_tags for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid())
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = auth.uid())
  );

-- 5. Daily email job (needs the pg_cron and pg_net extensions: Dashboard > Database > Extensions).
-- Replace <PROJECT_REF> and <CRON_SECRET> (the same value you set as the CRON_SECRET function secret), then run this block once:
--
-- select cron.schedule('opportunityvault-reminders', '0 * * * *', $job$
--   select net.http_post(
--     url := 'https://<PROJECT_REF>.supabase.co/functions/v1/send-reminders',
--     headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', '<CRON_SECRET>'),
--     body := '{}'::jsonb);
-- $job$);
