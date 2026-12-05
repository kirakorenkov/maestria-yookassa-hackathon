-- Первый шаг для нового пустого проекта. Применяется из SQL Editor.
-- Заказы, публичный каталог и файлы подключаются после проверки входа.

begin;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  role text not null check (role in ('client', 'master')),
  full_name text not null check (char_length(btrim(full_name)) > 0),
  city text not null check (char_length(btrim(city)) > 0),
  phone text,
  avatar_url text,
  created_at timestamptz not null default now()
);

alter table public.profiles enable row level security;
revoke all on table public.profiles from public, anon, authenticated;
grant select, insert (id, role, full_name, city),
  update (role, full_name, city, phone, avatar_url)
  on table public.profiles to authenticated;

-- Телефон живёт в той же строке, поэтому на этом шаге профиль читает только владелец.
drop policy if exists profiles_owner on public.profiles;
create policy profiles_owner on public.profiles
  for all to authenticated
  using (id = (select auth.uid()))
  with check (id = (select auth.uid()));

create table if not exists public.user_consents (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  document text not null check (document = 'privacy'),
  version text not null check (version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  created_at timestamptz not null default now(),
  unique (user_id, document, version)
);

alter table public.user_consents enable row level security;
revoke all on table public.user_consents from public, anon, authenticated;
grant select, insert (user_id, document, version) on table public.user_consents to authenticated;

-- Отметку видит только её владелец. Дату проставляет база при записи.
drop policy if exists user_consents_owner on public.user_consents;
create policy user_consents_owner on public.user_consents
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create schema if not exists maestria_private;
revoke all on schema maestria_private from public, anon, authenticated;

-- При регистрации с подтверждением почты сессии ещё нет. Здесь база сама
-- связывает версию документа с новым аккаунтом. Эти данные не дают прав.
create or replace function maestria_private.record_signup_consent()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  consent_version text := new.raw_user_meta_data ->> 'maestria_privacy_version';
begin
  if consent_version ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then
    insert into public.user_consents (user_id, document, version)
    values (new.id, 'privacy', consent_version)
    on conflict (user_id, document, version) do nothing;
  end if;
  return new;
end;
$$;

revoke all on function maestria_private.record_signup_consent() from public, anon, authenticated;
drop trigger if exists maestria_record_signup_consent on auth.users;
create trigger maestria_record_signup_consent
  after insert on auth.users
  for each row execute function maestria_private.record_signup_consent();

commit;
