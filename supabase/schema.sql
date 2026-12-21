-- OpportunityVault initial schema. Run in Supabase SQL Editor.
create extension if not exists pgcrypto;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  avatar_url text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.opportunities (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  title text not null,
  institution text not null,
  department text,
  category text not null default 'Other',
  description text,
  country text,
  city text,
  location text,
  research_area text,
  funding_info text,
  salary text,
  requirements text,
  contact_name text,
  contact_email text,
  application_url text,
  source_url text,
  deadline date,
  deadline_type text not null default 'unknown' check (deadline_type in ('fixed','rolling','none','unknown')),
  start_date date,
  status text not null default 'Saved' check (status in ('Saved','Interested','Shortlisted','Contacted','Preparing application','Applied','Interview','Offer','Rejected','Withdrawn')),
  source_type text not null default 'manual' check (source_type in ('manual','url_import','extension')),
  captured_at timestamptz not null default now(),
  extraction_metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz
);

create index if not exists opportunities_user_created_idx on public.opportunities(user_id, created_at desc);
create index if not exists opportunities_user_deadline_idx on public.opportunities(user_id, deadline);
create index if not exists opportunities_user_status_idx on public.opportunities(user_id, status);
create index if not exists opportunities_user_category_idx on public.opportunities(user_id, category);
create unique index if not exists opportunities_user_source_url_unique on public.opportunities(user_id, source_url) where source_url is not null and source_url <> '';

create table if not exists public.collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  description text,
  color text,
  created_at timestamptz not null default now(),
  unique(user_id, name)
);

create table if not exists public.opportunity_collections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  collection_id uuid not null references public.collections(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(opportunity_id, collection_id)
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null unique references public.opportunities(id) on delete cascade,
  status text not null default 'Saved',
  applied_at date,
  interview_at timestamptz,
  outcome text,
  personal_notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.notes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  content text not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.reminders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  title text not null,
  remind_at timestamptz not null,
  reminder_type text not null default 'follow_up',
  is_completed boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique(user_id, name)
);

create table if not exists public.opportunity_tags (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  tag_id uuid not null references public.tags(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique(opportunity_id, tag_id)
);

create table if not exists public.activity_logs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  opportunity_id uuid not null references public.opportunities(id) on delete cascade,
  action text not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- Automatically create a profile when a new Supabase Auth user registers.
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', ''))
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute procedure public.handle_new_user();

-- Enable Row Level Security on every user-owned table.
alter table public.profiles enable row level security;
alter table public.opportunities enable row level security;
alter table public.collections enable row level security;
alter table public.opportunity_collections enable row level security;
alter table public.applications enable row level security;
alter table public.notes enable row level security;
alter table public.reminders enable row level security;
alter table public.activity_logs enable row level security;
alter table public.tags enable row level security;
alter table public.opportunity_tags enable row level security;

create policy "Users manage own profile" on public.profiles for all using (auth.uid() = id) with check (auth.uid() = id);
create policy "Users manage own opportunities" on public.opportunities for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own collections" on public.collections for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own collection links" on public.opportunity_collections for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid())
    and exists (select 1 from public.collections c where c.id = collection_id and c.user_id = auth.uid())
  );
create policy "Users manage own applications" on public.applications for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));
create policy "Users manage own notes" on public.notes for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));
create policy "Users manage own reminders" on public.reminders for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));
create policy "Users manage own activity logs" on public.activity_logs for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid()));
create policy "Users manage own tags" on public.tags for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "Users manage own opportunity tags" on public.opportunity_tags for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.opportunities o where o.id = opportunity_id and o.user_id = auth.uid())
    and exists (select 1 from public.tags t where t.id = tag_id and t.user_id = auth.uid())
  );


-- After running this file, also run supabase/003_grants_and_triggers.sql (table privileges, updated_at triggers, account deletion).
