-- Пустой проект: применять после FRESH_AUTH.sql и ADMINS.sql.
-- Проверку документов подключает MASTER_DOCUMENTS.sql после этого файла.
begin;

create table if not exists public.profile_contacts (
  profile_id uuid primary key references public.profiles(id) on delete cascade,
  phone text
);
alter table public.profile_contacts enable row level security;
revoke all on public.profile_contacts from public, anon, authenticated;
grant select, insert (profile_id, phone), update (profile_id, phone)
  on public.profile_contacts to authenticated;

-- Старый номер остаётся в исходной строке для сохранности, но через API
-- его можно прочитать только в отдельной записи с собственными правилами.
insert into public.profile_contacts (profile_id, phone)
select id, phone from public.profiles where phone is not null
on conflict (profile_id) do nothing;

drop policy if exists profile_contacts_owner on public.profile_contacts;
create policy profile_contacts_owner on public.profile_contacts
  for all to authenticated
  using (profile_id = (select auth.uid()))
  with check (profile_id = (select auth.uid()));

drop policy if exists profile_contacts_admin_read on public.profile_contacts;
create policy profile_contacts_admin_read on public.profile_contacts
  for select to authenticated using ((select public.is_admin()));

revoke select on public.profiles from public, anon, authenticated;
revoke select (phone) on public.profiles from public, anon, authenticated;
revoke update (phone) on public.profiles from authenticated;
grant select (id, role, full_name, city, avatar_url, created_at)
  on public.profiles to anon, authenticated;

drop policy if exists profiles_admin_read on public.profiles;
create policy profiles_admin_read on public.profiles
  for select to authenticated using ((select public.is_admin()));

-- Имя, город и телефон сохраняются вместе, если запрос оборвётся на середине.
create or replace function public.update_my_profile(
  p_full_name text, p_city text, p_phone text, p_change_phone boolean
)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  profile_owner uuid := auth.uid();
begin
  update public.profiles set full_name = p_full_name, city = p_city
   where id = profile_owner;
  if not found then
    raise exception 'Профиль не найден' using errcode = 'P0002';
  end if;
  if p_change_phone then
    insert into public.profile_contacts (profile_id, phone)
    values (profile_owner, p_phone)
    on conflict (profile_id) do update set phone = excluded.phone;
  end if;
end;
$$;
revoke all on function public.update_my_profile(text, text, text, boolean) from public, anon;
grant execute on function public.update_my_profile(text, text, text, boolean) to authenticated;

create table if not exists public.master_profiles (
  id uuid primary key references public.profiles(id) on delete cascade,
  specializations text[] not null default '{}',
  services text[] not null default '{}',
  work_styles text[] not null default '{}',
  fabrics text[] not null default '{}',
  works_any_type boolean not null default false,
  exclusions text[],
  bio text,
  experience_years integer not null default 0,
  price_from numeric,
  price_to numeric,
  turnaround_days integer,
  accepts_orders boolean not null default true,
  verification_level text not null default 'beginner'
    check (verification_level in ('beginner', 'verified', 'maestro', 'top')),
  rating numeric not null default 0,
  reviews_count integer not null default 0,
  response_minutes integer,
  answered_orders integer not null default 0,
  needs_documents boolean not null default true,
  documents_kind text,
  documents_verified_at timestamptz,
  free_from date,
  metro text,
  district text,
  pickup text[] not null default '{}',
  active_orders integer not null default 0,
  fabric_by_master boolean,
  created_at timestamptz not null default now(),
  updated_at timestamptz
);
alter table public.master_profiles enable row level security;
revoke all on public.master_profiles from public, anon, authenticated;
grant select on public.master_profiles to anon, authenticated;
-- Уровень, рейтинг и факт проверки выставляет база, поэтому они вне списка.
grant insert (id, specializations, services, work_styles, works_any_type, exclusions,
  bio, experience_years, price_from, price_to, turnaround_days, accepts_orders,
  metro, district, pickup, fabric_by_master, updated_at),
  update (id, specializations, services, work_styles, works_any_type, exclusions,
  bio, experience_years, price_from, price_to, turnaround_days, accepts_orders,
  metro, district, pickup, fabric_by_master, updated_at)
  on public.master_profiles to authenticated;

drop policy if exists master_profiles_owner on public.master_profiles;
create policy master_profiles_owner on public.master_profiles
  for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

drop policy if exists master_profiles_catalog_read on public.master_profiles;
create policy master_profiles_catalog_read on public.master_profiles
  for select to anon, authenticated
  using (not needs_documents or documents_verified_at is not null);

drop policy if exists profiles_catalog_read on public.profiles;
create policy profiles_catalog_read on public.profiles
  for select to anon, authenticated using (
    role = 'master' and exists (
      select 1 from public.master_profiles m
      where m.id = profiles.id
        and (not m.needs_documents or m.documents_verified_at is not null)
    )
  );

create table if not exists public.portfolio (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null references public.profiles(id) on delete cascade,
  photo_url text not null,
  title text,
  tags text[] not null default '{}',
  description text,
  featured boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists portfolio_master_created_idx on public.portfolio (master_id, created_at desc);
create index if not exists portfolio_created_idx on public.portfolio (created_at desc);
alter table public.portfolio enable row level security;
revoke all on public.portfolio from public, anon, authenticated;
grant select on public.portfolio to anon, authenticated;
grant insert (master_id, photo_url, title, tags, description),
  update (title, tags, description, featured), delete
  on public.portfolio to authenticated;

drop policy if exists portfolio_owner on public.portfolio;
create policy portfolio_owner on public.portfolio
  for all to authenticated
  using (master_id = (select auth.uid()))
  with check (
    master_id = (select auth.uid()) and exists (
      select 1 from public.profiles p where p.id = portfolio.master_id and p.role = 'master'
    )
  );

drop policy if exists portfolio_catalog_read on public.portfolio;
create policy portfolio_catalog_read on public.portfolio
  for select to anon, authenticated using (
    exists (
      select 1 from public.profiles p
      join public.master_profiles m on m.id = p.id
      where p.id = portfolio.master_id and p.role = 'master'
        and (not m.needs_documents or m.documents_verified_at is not null)
    )
  );

-- Публичные ссылки используются для витрины. Менять файлы можно только
-- в своей папке, включая замену аватара и сохранение уменьшенных копий.
insert into storage.buckets (id, name, public)
values ('avatars', 'avatars', true), ('portfolio', 'portfolio', true)
on conflict (id) do update set public = true;

drop policy if exists public_catalog_images_owner on storage.objects;
create policy public_catalog_images_owner on storage.objects
  for all to authenticated
  using (
    bucket_id in ('avatars', 'portfolio')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id in ('avatars', 'portfolio')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

commit;
