-- Run this once in the Supabase SQL Editor (safe to run again).
--
-- 1. FIXES "403 / permission denied for table opportunities":
--    the browser app talks to the database as the `authenticated` role, which
--    needs table privileges in addition to the row-level-security policies.
-- 2. Keeps updated_at current.
-- 3. Adds delete_my_account() so users can delete their own account + data.

grant usage on schema public to anon, authenticated;

grant select, insert, update, delete on
  public.profiles, public.opportunities, public.collections, public.opportunity_collections,
  public.applications, public.notes, public.reminders, public.activity_logs,
  public.tags, public.opportunity_tags
to authenticated;

-- Anonymous visitors get nothing: all tables are private to signed-in owners (RLS enforces which rows).
revoke all on
  public.profiles, public.opportunities, public.collections, public.opportunity_collections,
  public.applications, public.notes, public.reminders, public.activity_logs,
  public.tags, public.opportunity_tags
from anon;

-- Keep updated_at fresh on every update.
create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

do $$
declare t text;
begin
  foreach t in array array['profiles','opportunities','applications','notes'] loop
    execute format('drop trigger if exists touch_%1$s on public.%1$s', t);
    execute format('create trigger touch_%1$s before update on public.%1$s for each row execute procedure public.touch_updated_at()', t);
  end loop;
end $$;

-- Let a signed-in user delete their own account. Cascades remove all their data.
create or replace function public.delete_my_account()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'Not signed in';
  end if;
  delete from auth.users where id = auth.uid();
end;
$$;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.delete_my_account() to authenticated;
