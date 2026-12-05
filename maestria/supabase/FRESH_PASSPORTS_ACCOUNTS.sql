-- Пустой проект: применять поверх ITEM_PASSPORT.sql и ITEM_PASSPORT_ROLES.sql.
begin;

revoke all on public.item_passports from public, anon, authenticated;
grant select, insert (order_id, master_id, title, fabric, care, note, photos, updated_at),
  update (order_id, master_id, title, fabric, care, note, photos, updated_at, public_token), delete
  on public.item_passports to authenticated;

drop policy if exists item_passports_select on public.item_passports;
create policy item_passports_select on public.item_passports for select to authenticated
  using (exists (
    select 1 from public.orders o where o.id = item_passports.order_id
      and (select auth.uid()) in (o.client_id, o.master_id)
  ));

-- Публичная страница открывается по секрету из ссылки. Разрешить чтение
-- самой таблицы гостю значило бы выдать список всех ссылок.
create unique index if not exists item_passports_unique_token_idx
  on public.item_passports (public_token) where public_token is not null;

create or replace function public.get_item_passport(p_token uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'title', b.title, 'fabric', b.fabric, 'care', b.care, 'note', b.note,
    'photos', b.photos, 'master_id', b.master_id,
    'master', case when p.id is not null then
      jsonb_build_object('full_name', p.full_name, 'avatar_url', p.avatar_url)
    else null end
  )
  from public.item_passports b
  left join public.profiles p on p.id = b.master_id
  where b.public_token = p_token;
$$;
revoke all on function public.get_item_passport(uuid) from public, anon, authenticated;
grant execute on function public.get_item_passport(uuid) to anon, authenticated;

-- Поля совпадают с заказом, даже если бирку записывают напрямую через API.
-- Секрет новой ссылки выдаёт Postgres, а не случайное число на телефоне.
create or replace function maestria_private.guard_passport_identity()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  order_master uuid;
begin
  if tg_op = 'UPDATE' and new.order_id is distinct from old.order_id then
    raise exception 'Нельзя перенести бирку в другой заказ' using errcode = '42501';
  end if;
  select o.master_id into order_master from public.orders o where o.id = new.order_id;
  if not found or (new.master_id is not null and new.master_id <> order_master) then
    raise exception 'Мастер не совпадает с заказом' using errcode = '42501';
  end if;
  new.master_id := order_master;
  if tg_op = 'UPDATE' and new.public_token is not null
      and new.public_token is distinct from old.public_token then
    new.public_token := gen_random_uuid();
  end if;
  return new;
end;
$$;
revoke all on function maestria_private.guard_passport_identity() from public, anon, authenticated;
drop trigger if exists guard_passport_identity on public.item_passports;
create trigger guard_passport_identity before insert or update on public.item_passports
  for each row execute function maestria_private.guard_passport_identity();

-- Прямые ссылки нужны бирке и витрине. Список файлов видит только владелец.
drop policy if exists passport_photos_read on storage.objects;
create policy passport_photos_read on storage.objects for select to authenticated
  using (bucket_id = 'passport-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

create table if not exists public.push_tokens (
  token text primary key,
  user_id uuid not null references public.profiles(id) on delete cascade,
  platform text,
  updated_at timestamptz not null default now()
);
create index if not exists push_tokens_user_id_idx on public.push_tokens (user_id);
alter table public.push_tokens enable row level security;
revoke all on public.push_tokens from public, anon, authenticated;
grant select, insert (token, user_id, platform, updated_at),
  update (token, user_id, platform, updated_at), delete on public.push_tokens to authenticated;
grant select on public.push_tokens to service_role;
grant select (id, user_id, order_id, title, body) on public.notifications to service_role;

drop policy if exists push_tokens_owner on public.push_tokens;
create policy push_tokens_owner on public.push_tokens for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- После удаления у старой сессии ещё может быть действующий короткий токен.
-- Новые файлы принимает только существующий профиль. Та же блокировка
-- не даёт начать загрузку одновременно с удалением аккаунта.
create or replace function maestria_private.can_upload_with_profile()
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
begin
  perform 1 from public.profiles where id = auth.uid() for key share;
  return found;
end;
$$;
revoke all on function maestria_private.can_upload_with_profile() from public, anon, authenticated;
grant execute on function maestria_private.can_upload_with_profile() to authenticated;
drop policy if exists maestria_storage_requires_profile on storage.objects;
create policy maestria_storage_requires_profile on storage.objects
  as restrictive for insert to authenticated with check (
    bucket_id not in ('avatars', 'portfolio', 'order-photos', 'order-stages', 'review-photos',
      'passport-photos', 'report-attachments', 'support-attachments', 'master-documents')
    or (select maestria_private.can_upload_with_profile())
  );

-- Удаляем по текущей сессии, только когда все заказы закрыты. Если есть
-- файлы, сначала их нужно обработать через Storage API: удаление строк из
-- storage.objects не удалило бы сами файлы.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  account_id uuid := auth.uid();
  active_count bigint;
begin
  perform 1 from auth.users where id = account_id for update;
  if not found then
    raise exception 'Войдите заново и повторите удаление' using errcode = '42501';
  end if;
  perform 1 from public.profiles where id = account_id for update;

  select count(*) into active_count from public.orders
  where account_id in (client_id, master_id) and status in ('pending', 'accepted', 'in_progress');
  if active_count > 0 then
    raise exception 'active_orders:%', active_count using errcode = '22023';
  end if;
  if exists (
    select 1 from storage.objects f where f.owner_id = account_id::text
      or (f.bucket_id = 'support-attachments' and (storage.foldername(f.name))[1] = account_id::text)
  ) then
    raise exception 'В аккаунте есть файлы. Напишите в поддержку, чтобы завершить удаление.'
      using errcode = '22023';
  end if;

  delete from auth.users where id = account_id;
end;
$$;
revoke all on function public.delete_my_account() from public, anon, authenticated;
grant execute on function public.delete_my_account() to authenticated;

commit;
