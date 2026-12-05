-- Пустой проект: применять после FRESH_ORDERS.sql.
begin;

create table if not exists public.direct_chats (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.profiles(id) on delete cascade,
  master_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  merged_order_id uuid references public.orders(id) on delete set null,
  unique (client_id, master_id),
  check (client_id <> master_id)
);
create index if not exists direct_chats_master_idx on public.direct_chats (master_id);
create index if not exists direct_chats_merged_order_idx on public.direct_chats (merged_order_id);

alter table public.direct_chats enable row level security;
revoke all on public.direct_chats from public, anon, authenticated;
grant select, insert (client_id, master_id) on public.direct_chats to authenticated;

-- Клиент может написать мастеру из каталога, мастер — клиенту, с которым
-- уже был заказ. Обе стороны заводят один чат с одинаковым порядком id.
create or replace function maestria_private.can_open_direct_chat(p_client uuid, p_master uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select auth.uid() in (p_client, p_master) and (
    exists (
      select 1 from public.orders o where o.client_id = p_client and o.master_id = p_master
    )
    or (
      auth.uid() = p_client
      and exists (select 1 from public.profiles p where p.id = p_client and p.role = 'client')
      and exists (
        select 1 from public.profiles p join public.master_profiles m on m.id = p.id
        where p.id = p_master and p.role = 'master'
          and (not m.needs_documents or m.documents_verified_at is not null)
      )
    )
  );
$$;
revoke all on function maestria_private.can_open_direct_chat(uuid, uuid) from public, anon, authenticated;
grant execute on function maestria_private.can_open_direct_chat(uuid, uuid) to authenticated;

drop policy if exists direct_chats_participant_read on public.direct_chats;
create policy direct_chats_participant_read on public.direct_chats
  for select to authenticated using ((select auth.uid()) in (client_id, master_id));

drop policy if exists direct_chats_participant_create on public.direct_chats;
create policy direct_chats_participant_create on public.direct_chats
  for insert to authenticated with check (maestria_private.can_open_direct_chat(client_id, master_id));

drop policy if exists profiles_direct_chat_peer_read on public.profiles;
create policy profiles_direct_chat_peer_read on public.profiles
  for select to authenticated using (
    exists (
      select 1 from public.direct_chats c
      where (c.client_id = profiles.id and c.master_id = (select auth.uid()))
         or (c.master_id = profiles.id and c.client_id = (select auth.uid()))
    )
  );

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid references public.orders(id) on delete cascade,
  chat_id uuid references public.direct_chats(id) on delete cascade,
  sender_id uuid not null references public.profiles(id) on delete cascade,
  text text not null default '',
  photo_urls text[] not null default '{}',
  attachments jsonb not null default '[]'::jsonb check (jsonb_typeof(attachments) = 'array'),
  read_at timestamptz,
  created_at timestamptz not null default now(),
  reactions jsonb not null default '{}'::jsonb check (jsonb_typeof(reactions) = 'object'),
  reply_to uuid references public.messages(id) on delete set null,
  edited_at timestamptz,
  deleted_at timestamptz,
  hidden_for uuid[] not null default '{}',
  constraint messages_one_target check ((order_id is null) <> (chat_id is null))
);
create index if not exists messages_order_created_idx on public.messages (order_id, created_at desc);
create index if not exists messages_chat_created_idx on public.messages (chat_id, created_at desc);
create index if not exists messages_reply_to_idx on public.messages (reply_to);
create index if not exists messages_sender_idx on public.messages (sender_id);

-- Возвращает собеседника только участнику. Право модератора видеть заказ
-- само по себе не даёт ему читать частную переписку.
create or replace function maestria_private.chat_peer(p_order uuid, p_chat uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select case when t.client_id = auth.uid() then t.master_id else t.client_id end
  from (
    select o.client_id, o.master_id from public.orders o where o.id = p_order and p_chat is null
    union all
    select c.client_id, c.master_id from public.direct_chats c where c.id = p_chat and p_order is null
  ) t
  where auth.uid() in (t.client_id, t.master_id);
$$;
revoke all on function maestria_private.chat_peer(uuid, uuid) from public, anon, authenticated;
grant execute on function maestria_private.chat_peer(uuid, uuid) to authenticated;

alter table public.messages enable row level security;
revoke all on public.messages from public, anon, authenticated;
grant select, insert (order_id, chat_id, sender_id, text, photo_urls, attachments, reply_to),
  update (read_at) on public.messages to authenticated;

drop policy if exists messages_participant_read on public.messages;
create policy messages_participant_read on public.messages
  for select to authenticated using (maestria_private.chat_peer(order_id, chat_id) is not null);

drop policy if exists messages_participant_send on public.messages;
create policy messages_participant_send on public.messages
  for insert to authenticated with check (
    sender_id = (select auth.uid()) and maestria_private.chat_peer(order_id, chat_id) is not null
  );

drop policy if exists messages_recipient_mark_read on public.messages;
create policy messages_recipient_mark_read on public.messages
  for update to authenticated
  using (
    read_at is null and sender_id <> (select auth.uid())
    and maestria_private.chat_peer(order_id, chat_id) is not null
  )
  with check (
    read_at is not null and sender_id <> (select auth.uid())
    and maestria_private.chat_peer(order_id, chat_id) is not null
  );

-- Блокировка строки чата согласована с переносом. Когда заказ уже забрал
-- историю, старый экран не может незаметно отправить сообщение в пустой чат.
create or replace function maestria_private.check_chat_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.sender_id is distinct from auth.uid()
     or maestria_private.chat_peer(new.order_id, new.chat_id) is null then
    raise exception 'Чат недоступен' using errcode = '42501';
  end if;
  if new.chat_id is not null then
    perform 1 from public.direct_chats c where c.id = new.chat_id and c.merged_order_id is null for share;
    if not found then
      raise exception 'Переписка уже перенесена в заказ' using errcode = '42501';
    end if;
  end if;
  if new.reply_to is not null and not exists (
    select 1 from public.messages m where m.id = new.reply_to
      and m.order_id is not distinct from new.order_id and m.chat_id is not distinct from new.chat_id
  ) then
    raise exception 'Можно отвечать только внутри этой переписки' using errcode = '42501';
  end if;
  if btrim(new.text) = '' and cardinality(new.photo_urls) = 0 and jsonb_array_length(new.attachments) = 0 then
    raise exception 'Сообщение пустое' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke all on function maestria_private.check_chat_message() from public, anon, authenticated;
drop trigger if exists check_chat_message on public.messages;
create trigger check_chat_message before insert on public.messages
  for each row execute function maestria_private.check_chat_message();

create or replace function public.merge_direct_chat_into_order(p_chat_id uuid, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  chat public.direct_chats%rowtype;
begin
  select * into chat from public.direct_chats
  where id = p_chat_id and client_id = auth.uid() for update;
  if not found or not exists (
    select 1 from public.orders o where o.id = p_order_id
      and o.client_id = chat.client_id and o.master_id = chat.master_id
  ) then
    raise exception 'Переписка или заказ недоступны' using errcode = '42501';
  end if;
  if chat.merged_order_id = p_order_id then
    return;
  end if;
  if chat.merged_order_id is not null then
    raise exception 'Переписка уже перенесена в другой заказ' using errcode = '42501';
  end if;

  update public.messages set order_id = p_order_id, chat_id = null where chat_id = p_chat_id;
  update public.direct_chats set merged_order_id = p_order_id where id = p_chat_id;
end;
$$;

create or replace function public.edit_message(p_message_id uuid, p_text text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_text is null or btrim(p_text) = '' then
    raise exception 'Сообщение пустое' using errcode = '22023';
  end if;
  update public.messages m set text = p_text, edited_at = now()
  where m.id = p_message_id and m.sender_id = auth.uid() and m.deleted_at is null
    and maestria_private.chat_peer(m.order_id, m.chat_id) is not null;
  if not found then
    raise exception 'Сообщение недоступно' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.delete_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.messages m
  set deleted_at = coalesce(deleted_at, now()), text = '', photo_urls = '{}', attachments = '[]', reactions = '{}'
  where m.id = p_message_id and m.sender_id = auth.uid()
    and maestria_private.chat_peer(m.order_id, m.chat_id) is not null;
  if not found then
    raise exception 'Сообщение недоступно' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.hide_message(p_message_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.messages m
  set hidden_for = case when auth.uid() = any(m.hidden_for) then m.hidden_for else array_append(m.hidden_for, auth.uid()) end
  where m.id = p_message_id and maestria_private.chat_peer(m.order_id, m.chat_id) is not null;
  if not found then
    raise exception 'Сообщение недоступно' using errcode = '42501';
  end if;
end;
$$;

create or replace function public.toggle_reaction(p_message_id uuid, p_emoji text)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_reactions jsonb;
  people jsonb;
  user_id text := auth.uid()::text;
begin
  if p_emoji is null or char_length(btrim(p_emoji)) not between 1 and 16 then
    raise exception 'Неверная реакция' using errcode = '22023';
  end if;
  select m.reactions into current_reactions from public.messages m
  where m.id = p_message_id and m.deleted_at is null
    and maestria_private.chat_peer(m.order_id, m.chat_id) is not null
  for update;
  if not found then
    raise exception 'Сообщение недоступно' using errcode = '42501';
  end if;
  people := coalesce(current_reactions -> p_emoji, '[]'::jsonb);
  if people ? user_id then
    people := people - user_id;
  else
    people := people || jsonb_build_array(user_id);
  end if;
  update public.messages m
  set reactions = case when people = '[]'::jsonb then current_reactions - p_emoji
    else jsonb_set(current_reactions, array[p_emoji], people) end
  where m.id = p_message_id;
end;
$$;

revoke all on function public.merge_direct_chat_into_order(uuid, uuid), public.edit_message(uuid, text),
  public.delete_message(uuid), public.hide_message(uuid), public.toggle_reaction(uuid, text)
  from public, anon, authenticated;
grant execute on function public.merge_direct_chat_into_order(uuid, uuid), public.edit_message(uuid, text),
  public.delete_message(uuid), public.hide_message(uuid), public.toggle_reaction(uuid, text) to authenticated;

-- По данным строки доступ получает только участник чата и только к файлу
-- в папке отправителя. Подстановка чужого пути в сообщение доступ не откроет.
drop policy if exists order_photos_chat_read on storage.objects;
create policy order_photos_chat_read on storage.objects
  for select to authenticated using (
    bucket_id = 'order-photos' and exists (
      select 1 from public.messages m
      where m.deleted_at is null and (storage.foldername(objects.name))[1] = m.sender_id::text
        and exists (
          select 1 from (
            select unnest(m.photo_urls) as url
            union all
            select file ->> 'url' from jsonb_array_elements(m.attachments) as file
          ) as attachment
          where split_part(coalesce(substring(attachment.url from '/order-photos/(.*)$'), attachment.url), '?', 1)
            in (objects.name, regexp_replace(objects.name, '/thumb_', '/'))
        )
    )
  );

create or replace function maestria_private.notify_chat_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.order_id is not null then
    insert into public.notifications (user_id, type, order_id, title, body)
    values (maestria_private.chat_peer(new.order_id, new.chat_id), 'new_message', new.order_id,
      'Новое сообщение', 'В переписке по заказу появилось сообщение.');
  end if;
  return new;
end;
$$;
revoke all on function maestria_private.notify_chat_message() from public, anon, authenticated;
drop trigger if exists notify_chat_message on public.messages;
create trigger notify_chat_message after insert on public.messages
  for each row execute function maestria_private.notify_chat_message();

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'messages'
  ) then
    alter publication supabase_realtime add table public.messages;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'direct_chats'
  ) then
    alter publication supabase_realtime add table public.direct_chats;
  end if;
end;
$$;

commit;
