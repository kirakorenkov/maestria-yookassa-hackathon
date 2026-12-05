-- Пустой проект: применять после ADMINS.sql, переписки и файлов карточки клиента.
begin;

create table if not exists public.reports (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  reporter_id uuid not null references public.profiles(id) on delete cascade,
  reported_id uuid not null references public.profiles(id) on delete cascade,
  reason text not null check (reason in ('no_contact', 'not_as_described', 'rude_behavior', 'payment_fraud', 'other')),
  description text,
  photo_urls text[] not null default '{}' check (cardinality(photo_urls) <= 3),
  status text not null default 'open' check (status in ('open', 'in_review', 'resolved', 'rejected')),
  created_at timestamptz not null default now(),
  unique (order_id, reporter_id),
  check (reporter_id <> reported_id)
);
create index if not exists reports_reporter_idx on public.reports (reporter_id);
create index if not exists reports_reported_idx on public.reports (reported_id);
create index if not exists reports_status_created_idx on public.reports (status, created_at desc);

alter table public.reports enable row level security;
revoke all on public.reports from public, anon, authenticated;
grant select, insert (order_id, reporter_id, reported_id, reason, description, photo_urls), update (status)
  on public.reports to authenticated;

drop policy if exists reports_read on public.reports;
create policy reports_read on public.reports for select to authenticated
  using (reporter_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists reports_write on public.reports;
create policy reports_write on public.reports for insert to authenticated with check (
  reporter_id = (select auth.uid())
  and exists (
    select 1 from public.orders o where o.id = reports.order_id
      and (
        (o.client_id = reports.reporter_id and o.master_id = reports.reported_id)
        or (o.master_id = reports.reporter_id and o.client_id = reports.reported_id)
      )
  )
  and not exists (
    select 1 from unnest(photo_urls) as photo(path)
    where split_part(photo.path, '/', 1) is distinct from reporter_id::text
  )
);

drop policy if exists reports_moderator_update on public.reports;
create policy reports_moderator_update on public.reports for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));

create table if not exists public.support_messages (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  from_moderation boolean not null default false,
  body text not null default '',
  photo_urls text[] not null default '{}',
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  created_at timestamptz not null default now(),
  read_at timestamptz,
  reply_to uuid references public.support_messages(id) on delete set null,
  reactions jsonb not null default '{}'::jsonb check (jsonb_typeof(reactions) = 'object'),
  edited_at timestamptz,
  deleted_at timestamptz,
  hidden_for uuid[] not null default '{}'
);
create index if not exists support_messages_user_created_idx on public.support_messages (user_id, created_at);
create index if not exists support_messages_sender_idx on public.support_messages (sender_id);
create index if not exists support_messages_reply_idx on public.support_messages (reply_to);

alter table public.support_messages enable row level security;
revoke all on public.support_messages from public, anon, authenticated;
grant select, insert (user_id, sender_id, from_moderation, body, photo_urls, attachments, reply_to)
  on public.support_messages to authenticated;

drop policy if exists support_read on public.support_messages;
create policy support_read on public.support_messages for select to authenticated
  using (user_id = (select auth.uid()) or (select public.is_admin()));

drop policy if exists support_send on public.support_messages;
create policy support_send on public.support_messages for insert to authenticated with check (
  sender_id = (select auth.uid()) and (
    (not from_moderation and user_id = sender_id)
    or (from_moderation and (select public.is_admin()))
  )
);

-- Ответ не может ссылаться на чужой канал. Пути вложений относятся к
-- владельцу канала, чтобы он мог открыть файл, отправленный модератором.
create or replace function maestria_private.check_support_message()
returns trigger language plpgsql set search_path = ''
as $$
begin
  if new.reply_to is not null and not exists (
    select 1 from public.support_messages m where m.id = new.reply_to and m.user_id = new.user_id
  ) then
    raise exception 'Можно отвечать только внутри этой переписки' using errcode = '42501';
  end if;
  if btrim(new.body) = '' and cardinality(new.photo_urls) = 0 and jsonb_array_length(new.attachments) = 0 then
    raise exception 'Сообщение пустое' using errcode = '22023';
  end if;
  if exists (
    select 1 from (
      select unnest(new.photo_urls) as path
      union all
      select file ->> 'url' from jsonb_array_elements(new.attachments) as file
    ) attachments
    where split_part(coalesce(substring(path from '/support-attachments/(.*)$'), path), '/', 1)
      is distinct from new.user_id::text
  ) then
    raise exception 'Вложение не принадлежит этой переписке' using errcode = '42501';
  end if;
  return new;
end;
$$;
drop trigger if exists check_support_message on public.support_messages;
create trigger check_support_message before insert on public.support_messages
  for each row execute function maestria_private.check_support_message();

create or replace function maestria_private.change_support_message(p_id uuid, p_action text, p_value text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  viewer uuid := auth.uid();
  message public.support_messages%rowtype;
  people jsonb;
begin
  select * into message from public.support_messages m where m.id = p_id
    and (m.user_id = viewer or public.is_admin()) for update;
  if not found or (p_action in ('edit', 'delete') and message.sender_id is distinct from viewer) then
    raise exception 'Сообщение недоступно' using errcode = '42501';
  end if;

  case p_action
    when 'edit' then
      if p_value is null or btrim(p_value) = '' or message.deleted_at is not null then
        raise exception 'Сообщение недоступно для редактирования' using errcode = '22023';
      end if;
      update public.support_messages set body = p_value, edited_at = now() where id = p_id;
    when 'delete' then
      update public.support_messages set deleted_at = coalesce(deleted_at, now()),
        body = '', photo_urls = '{}', attachments = '[]', reactions = '{}' where id = p_id;
    when 'hide' then
      update public.support_messages set hidden_for = array_append(message.hidden_for, viewer)
      where id = p_id and not viewer = any(message.hidden_for);
    when 'react' then
      if p_value is null or char_length(btrim(p_value)) not between 1 and 16 or message.deleted_at is not null then
        raise exception 'Реакция недоступна' using errcode = '22023';
      end if;
      people := coalesce(message.reactions -> p_value, '[]'::jsonb);
      if people ? viewer::text then
        people := people - viewer::text;
      else
        people := people || jsonb_build_array(viewer::text);
      end if;
      update public.support_messages set reactions = case when people = '[]'::jsonb then message.reactions - p_value
        else jsonb_set(message.reactions, array[p_value], people) end where id = p_id;
    else
      raise exception 'Неизвестное действие' using errcode = '22023';
  end case;
end;
$$;
revoke all on function maestria_private.change_support_message(uuid, text, text) from public, anon, authenticated;
grant execute on function maestria_private.change_support_message(uuid, text, text) to authenticated;

create or replace function public.edit_support_message(p_id uuid, p_text text)
returns void language sql set search_path = ''
as $$ select maestria_private.change_support_message(p_id, 'edit', p_text); $$;

create or replace function public.delete_support_message(p_id uuid)
returns void language sql set search_path = ''
as $$ select maestria_private.change_support_message(p_id, 'delete', null); $$;

create or replace function public.hide_support_message(p_id uuid)
returns void language sql set search_path = ''
as $$ select maestria_private.change_support_message(p_id, 'hide', null); $$;

create or replace function public.toggle_support_reaction(p_id uuid, p_emoji text)
returns void language sql set search_path = ''
as $$ select maestria_private.change_support_message(p_id, 'react', p_emoji); $$;

create or replace function public.mark_support_read(p_user_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not coalesce(p_user_id = auth.uid(), false) and not public.is_admin() then
    raise exception 'Переписка недоступна' using errcode = '42501';
  end if;
  update public.support_messages m set read_at = now()
  where m.user_id = p_user_id and m.read_at is null
    and m.from_moderation = (p_user_id = auth.uid());
end;
$$;
revoke all on function public.edit_support_message(uuid, text), public.delete_support_message(uuid),
  public.hide_support_message(uuid), public.toggle_support_reaction(uuid, text), public.mark_support_read(uuid)
  from public, anon, authenticated;
grant execute on function public.edit_support_message(uuid, text), public.delete_support_message(uuid),
  public.hide_support_message(uuid), public.toggle_support_reaction(uuid, text), public.mark_support_read(uuid)
  to authenticated;

insert into storage.buckets (id, name, public)
values ('report-attachments', 'report-attachments', false),
  ('support-attachments', 'support-attachments', false)
on conflict (id) do update set public = false;

drop policy if exists moderation_files_read on storage.objects;
create policy moderation_files_read on storage.objects for select to authenticated using (
  bucket_id in ('report-attachments', 'support-attachments')
  and ((storage.foldername(name))[1] = (select auth.uid())::text or (select public.is_admin()))
);

drop policy if exists moderation_files_insert on storage.objects;
create policy moderation_files_insert on storage.objects for insert to authenticated with check (
  (bucket_id in ('report-attachments', 'support-attachments') and (storage.foldername(name))[1] = (select auth.uid())::text)
  or (
    bucket_id = 'support-attachments' and (select public.is_admin())
    and exists (select 1 from public.profiles p where p.id::text = (storage.foldername(objects.name))[1])
  )
);

-- Ответ поддержки и итог жалобы уже отправляет приложение модератора.
-- Обычный участник всё ещё может уведомить только вторую сторону заказа.
drop policy if exists notifications_order_peer_insert on public.notifications;
create policy notifications_order_peer_insert on public.notifications
  as restrictive for insert to authenticated with check (
    (type = 'support' and order_id is null and (select public.is_admin()))
    or (
      type = 'order_status' and exists (
        select 1 from public.orders o where o.id = notifications.order_id
          and (
            (o.client_id = (select auth.uid()) and o.master_id = notifications.user_id)
            or (o.master_id = (select auth.uid()) and o.client_id = notifications.user_id)
          )
      )
    )
  );

create or replace function maestria_private.alert_moderators()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.notifications (user_id, type, title, body)
  select a.user_id, 'moderation', tg_argv[0], tg_argv[1]
  from public.admins a join public.profiles p on p.id = a.user_id;
  return new;
end;
$$;
revoke all on function maestria_private.alert_moderators() from public, anon, authenticated;
drop trigger if exists report_for_moderators on public.reports;
create trigger report_for_moderators after insert on public.reports for each row
  execute function maestria_private.alert_moderators('Новая жалоба', 'Пользователь отправил жалобу по заказу.');
drop trigger if exists support_for_moderators on public.support_messages;
create trigger support_for_moderators after insert on public.support_messages for each row
  when (not new.from_moderation)
  execute function maestria_private.alert_moderators('Сообщение в поддержку', 'Пользователь написал в поддержку.');

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'reports'
  ) then
    alter publication supabase_realtime add table public.reports;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'support_messages'
  ) then
    alter publication supabase_realtime add table public.support_messages;
  end if;
end;
$$;

-- Телефон в новой базе хранится отдельно от публичного профиля. Эту
-- проверку вызывают только функции карточек, которые уже знают собеседника.
create or replace function public.is_client_verified(p_client uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profile_contacts c
    where c.profile_id = p_client and length(btrim(c.phone)) > 0
      and exists (select 1 from public.orders o where o.client_id = p_client and o.status = 'completed')
  );
$$;
revoke all on function public.is_client_verified(uuid) from public, anon, authenticated;

grant select, insert (master_id, client_id, text), update (master_id, client_id, text), delete
  on public.master_client_notes to authenticated;

commit;
