-- Пустой проект: применять после настройки каталога и модерации.
begin;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  number integer generated always as identity unique,
  client_id uuid not null references public.profiles(id) on delete cascade,
  master_id uuid not null references public.profiles(id) on delete cascade,
  description text not null,
  photo_urls text[] not null default '{}',
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  measurements jsonb check (jsonb_typeof(measurements) = 'object'),
  reference_work_id uuid references public.portfolio(id) on delete set null,
  price numeric check (price >= 0),
  price_accepted boolean,
  deadline date,
  fitting_invited boolean not null default false,
  status text not null default 'pending'
    check (status in ('pending', 'accepted', 'in_progress', 'completed', 'declined', 'cancelled')),
  fabric_buyer text check (fabric_buyer in ('client', 'master')),
  responded_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz,
  completed_at timestamptz,
  check (client_id <> master_id)
);

create index if not exists orders_client_created_idx on public.orders (client_id, created_at desc);
create index if not exists orders_master_created_idx on public.orders (master_id, created_at desc);
create index if not exists orders_reference_work_idx on public.orders (reference_work_id);

alter table public.orders enable row level security;
revoke all on public.orders from public, anon, authenticated;
grant select, insert (client_id, master_id, description, photo_urls, attachments, measurements, reference_work_id),
  update (status, price, price_accepted, deadline, fitting_invited, fabric_buyer, updated_at)
  on public.orders to authenticated;

drop policy if exists orders_participant_read on public.orders;
create policy orders_participant_read on public.orders
  for select to authenticated using (
    (select auth.uid()) in (client_id, master_id) or (select public.is_admin())
  );

-- Профили участников сами читаются через заказ. Проверяем роли отдельно,
-- чтобы при создании заказа политики двух таблиц не ссылались друг на друга.
create or replace function maestria_private.can_create_order(
  p_client uuid, p_master uuid, p_work uuid
)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select p_client = auth.uid()
    and exists (select 1 from public.profiles p where p.id = p_client and p.role = 'client')
    and exists (
      select 1 from public.profiles p
      join public.master_profiles m on m.id = p.id
      where p.id = p_master and p.role = 'master' and m.accepts_orders
        and (not m.needs_documents or m.documents_verified_at is not null)
    )
    and (
      p_work is null or exists (
        select 1 from public.portfolio w where w.id = p_work and w.master_id = p_master
      )
    );
$$;
revoke all on function maestria_private.can_create_order(uuid, uuid, uuid) from public, anon, authenticated;
grant usage on schema maestria_private to authenticated;
grant execute on function maestria_private.can_create_order(uuid, uuid, uuid) to authenticated;

drop policy if exists orders_client_create on public.orders;
create policy orders_client_create on public.orders
  for insert to authenticated with check (maestria_private.can_create_order(client_id, master_id, reference_work_id));

drop policy if exists orders_participant_update on public.orders;
create policy orders_participant_update on public.orders
  for update to authenticated
  using ((select auth.uid()) in (client_id, master_id))
  with check ((select auth.uid()) in (client_id, master_id));

-- Имена и аватары нужны обеим сторонам заказа. Телефон остаётся в закрытых контактах.
drop policy if exists profiles_order_peer_read on public.profiles;
create policy profiles_order_peer_read on public.profiles
  for select to authenticated using (
    exists (
      select 1 from public.orders o
      where (o.client_id = profiles.id and o.master_id = (select auth.uid()))
         or (o.master_id = profiles.id and o.client_id = (select auth.uid()))
    )
  );

-- Обе стороны меняют часть полей. Поэтому переходы и согласие на цену
-- проверяет база, даже если запрос пришёл напрямую в API.
create or replace function maestria_private.guard_order_update()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if current_user = 'authenticated' then
    if auth.uid() = old.client_id then
      if new.price is distinct from old.price or new.deadline is distinct from old.deadline
         or (new.fitting_invited and not old.fitting_invited)
         or (new.price_accepted is distinct from old.price_accepted and old.price is null)
         or (new.status is distinct from old.status and not (
           old.status in ('pending', 'accepted', 'in_progress') and new.status = 'cancelled'
         )) then
        raise exception 'Клиент не может изменить эти поля заказа' using errcode = '42501';
      end if;
    elsif auth.uid() = old.master_id then
      if (new.price_accepted is distinct from old.price_accepted and new.price_accepted is not null)
         or (new.status is distinct from old.status and not (
           (old.status = 'pending' and new.status in ('accepted', 'declined'))
           or (old.status = 'accepted' and new.status = 'in_progress')
           or (old.status = 'in_progress' and new.status = 'completed')
         )) then
        raise exception 'Мастер не может изменить эти поля заказа' using errcode = '42501';
      end if;
    end if;
  end if;
  if new.price is distinct from old.price then
    new.price_accepted := null;
  end if;
  if old.status = 'pending' and new.status in ('accepted', 'declined') and new.responded_at is null then
    new.responded_at := now();
  end if;
  if old.status <> 'completed' and new.status = 'completed' then
    new.completed_at := now();
  end if;
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function maestria_private.guard_order_update() from public, anon, authenticated;
drop trigger if exists guard_order_update on public.orders;
create trigger guard_order_update before update on public.orders
  for each row execute function maestria_private.guard_order_update();

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  type text not null check (type in ('new_order', 'order_status', 'new_message', 'new_review', 'support', 'moderation')),
  order_id uuid references public.orders(id) on delete cascade,
  title text not null,
  body text not null default '',
  read_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists notifications_user_created_idx on public.notifications (user_id, created_at desc);
create index if not exists notifications_order_idx on public.notifications (order_id);

alter table public.notifications enable row level security;
revoke all on public.notifications from public, anon, authenticated;
grant select, insert (user_id, type, order_id, title, body), update (read_at)
  on public.notifications to authenticated;

drop policy if exists notifications_owner on public.notifications;
create policy notifications_owner on public.notifications
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- У владельца есть право читать и отмечать свои уведомления. Создавать
-- вручную можно только уведомление второй стороне существующего заказа.
drop policy if exists notifications_order_peer_insert on public.notifications;
create policy notifications_order_peer_insert on public.notifications
  as restrictive for insert to authenticated with check (
    type = 'order_status' and exists (
      select 1 from public.orders o where o.id = notifications.order_id
        and (
          (o.client_id = (select auth.uid()) and o.master_id = notifications.user_id)
          or (o.master_id = (select auth.uid()) and o.client_id = notifications.user_id)
        )
    )
  );
drop policy if exists notifications_order_insert on public.notifications;
create policy notifications_order_insert on public.notifications
  for insert to authenticated with check (user_id <> (select auth.uid()));

create or replace function maestria_private.notify_new_order()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, type, order_id, title, body)
  values (new.master_id, 'new_order', new.id, 'Новая заявка',
    'Клиент отправил заявку №' || new.number || '.');
  return new;
end;
$$;
revoke all on function maestria_private.notify_new_order() from public, anon, authenticated;
drop trigger if exists notify_new_order on public.orders;
create trigger notify_new_order after insert on public.orders
  for each row execute function maestria_private.notify_new_order();

-- Черновик загружается до создания заявки. Автор читает свою папку, а
-- получатель — только файлы, приложенные к заказу, который ему доступен.
insert into storage.buckets (id, name, public)
values ('order-photos', 'order-photos', false)
on conflict (id) do update set public = false;

drop policy if exists order_photos_owner on storage.objects;
create policy order_photos_owner on storage.objects
  for all to authenticated
  using (bucket_id = 'order-photos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'order-photos' and (storage.foldername(name))[1] = (select auth.uid())::text);

drop policy if exists order_photos_order_read on storage.objects;
create policy order_photos_order_read on storage.objects
  for select to authenticated using (
    bucket_id = 'order-photos' and exists (
      select 1 from public.orders o
      where (storage.foldername(objects.name))[1] = o.client_id::text
        and exists (
          select 1
          from (
            select unnest(o.photo_urls) as url
            union all
            select file ->> 'url' from jsonb_array_elements(o.attachments) as file
          ) as attachment
          where split_part(coalesce(substring(attachment.url from '/order-photos/(.*)$'), attachment.url), '?', 1)
            in (objects.name, regexp_replace(objects.name, '/thumb_', '/'))
        )
    )
  );

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'orders'
  ) then
    alter publication supabase_realtime add table public.orders;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'notifications'
  ) then
    alter publication supabase_realtime add table public.notifications;
  end if;
end;
$$;

commit;
