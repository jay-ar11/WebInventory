-- ============================================================
-- SARI-SARI STORE POS — SUPABASE SETUP
-- Run this entire file once in Supabase SQL Editor.
-- ============================================================

-- 1) Profiles: one safe public profile per Supabase Auth user.
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text not null unique,
  email text,
  full_name text default '',
  contact_number text default '',
  role text not null default 'Cashier' check (role in ('Administrator', 'Cashier')),
  status text not null default 'active' check (status in ('active', 'disabled', 'archived')),
  permissions jsonb not null default '{}'::jsonb,
  force_password_change boolean not null default false,
  profile_picture text default '',
  archived boolean not null default false,
  created_at timestamptz not null default now(),
  last_updated timestamptz not null default now(),
  last_login timestamptz,
  created_by uuid references auth.users(id) on delete set null
);

-- 2) Generic document store for the existing inventory app.
-- Each old collection becomes rows here, so the existing JS CRUD API can stay intact.
create table if not exists public.pos_documents (
  collection text not null,
  id text not null,
  data jsonb not null,
  updated_at timestamptz not null default now(),
  updated_by uuid references auth.users(id) on delete set null,
  primary key (collection, id)
);

-- 3) Helper functions used by RLS. They run with the function owner's privileges
-- so policies on profiles do not recursively query themselves.
create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and role = 'Administrator'
      and status = 'active'
      and archived = false
  );
$$;

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles
    where id = auth.uid()
      and status = 'active'
      and archived = false
  );
$$;

-- 4) Automatically create a profile whenever a new Auth user is created.
create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  desired_username text;
begin
  desired_username := coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    split_part(coalesce(new.email, new.id::text), '@', 1)
  );

  -- Make the username unique if needed.
  if exists (select 1 from public.profiles where username = desired_username) then
    desired_username := desired_username || '_' || substr(new.id::text, 1, 6);
  end if;

  insert into public.profiles (
    id, username, email, full_name, role, status, permissions
  ) values (
    new.id,
    desired_username,
    new.email,
    coalesce(new.raw_user_meta_data ->> 'full_name', ''),
    'Cashier',
    'active',
    '{}'::jsonb
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute procedure public.handle_new_auth_user();

-- 5) RLS — only authenticated, active users can access inventory data.
alter table public.profiles enable row level security;
alter table public.pos_documents enable row level security;

drop policy if exists "profiles_select_own_or_admin" on public.profiles;
create policy "profiles_select_own_or_admin"
on public.profiles
for select
to authenticated
using ((select auth.uid()) = id or (select public.is_admin()));

drop policy if exists "profiles_admin_insert" on public.profiles;
create policy "profiles_admin_insert"
on public.profiles
for insert
to authenticated
with check ((select public.is_admin()));

drop policy if exists "profiles_admin_update" on public.profiles;
create policy "profiles_admin_update"
on public.profiles
for update
to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "profiles_admin_delete" on public.profiles;
create policy "profiles_admin_delete"
on public.profiles
for delete
to authenticated
using ((select public.is_admin()));

-- Inventory documents:
-- Admins have full access.
-- Cashiers can only write the collections needed by the POS workflow.
drop policy if exists "pos_documents_select_active" on public.pos_documents;
create policy "pos_documents_select_active"
on public.pos_documents
for select
to authenticated
using ((select public.is_active_user()));

drop policy if exists "pos_documents_admin_write" on public.pos_documents;
create policy "pos_documents_admin_write"
on public.pos_documents
for all
to authenticated
using ((select public.is_admin()))
with check ((select public.is_admin()));

drop policy if exists "pos_documents_cashier_insert" on public.pos_documents;
create policy "pos_documents_cashier_insert"
on public.pos_documents
for insert
to authenticated
with check (
  (select public.is_active_user())
  and collection in ('products', 'transactions', 'auditLogs', 'userSessions')
);

drop policy if exists "pos_documents_cashier_update" on public.pos_documents;
create policy "pos_documents_cashier_update"
on public.pos_documents
for update
to authenticated
using (
  (select public.is_active_user())
  and collection in ('products', 'transactions', 'auditLogs', 'userSessions')
)
with check (
  (select public.is_active_user())
  and collection in ('products', 'transactions', 'auditLogs', 'userSessions')
);

drop policy if exists "pos_documents_cashier_delete" on public.pos_documents;
create policy "pos_documents_cashier_delete"
on public.pos_documents
for delete
to authenticated
using (
  (select public.is_active_user())
  and collection in ('auditLogs', 'userSessions')
);

-- 6) Data API grants.
grant select on public.profiles to authenticated;
grant insert, update, delete on public.profiles to authenticated;
grant select, insert, update, delete on public.pos_documents to authenticated;

-- 7) Realtime replication for cross-device updates.
-- If the tables are already in supabase_realtime, these two ALTER statements
-- may say they are already members; that is harmless.
alter publication supabase_realtime add table public.pos_documents;
alter publication supabase_realtime add table public.profiles;

-- ============================================================
-- AFTER RUNNING THIS FILE:
-- 1. Create the first Auth user in Authentication -> Users.
-- 2. Change that user's profile role to Administrator using Table Editor.
-- 3. Create the other authorized users in Authentication -> Users.
-- 4. Turn OFF "Allow new users to sign up" if you want invite-only access.
-- ============================================================
