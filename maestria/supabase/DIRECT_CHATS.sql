-- Переписка с мастером ДО заявки.
--
-- Раньше сообщение всегда принадлежало заказу (messages.order_id NOT NULL), и
-- написать мастеру, не оформив заявку, было нельзя. Теперь у сообщения ровно
-- один адресат: либо заказ, либо прямой чат.
--
-- Когда клиент после переписки оставляет заявку этому мастеру, сообщения
-- переезжают в неё (см. merged_order_id) — история остаётся одной лентой.

-- 1. Прямой чат: пара «клиент — мастер», не больше одного на пару
create table if not exists direct_chats (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references profiles(id) on delete cascade,
  master_id uuid not null references profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  -- заказ, в который уехала переписка; пока null — чат живой
  merged_order_id uuid references orders(id) on delete set null,
  unique (client_id, master_id)
);

create index if not exists direct_chats_client_idx on direct_chats (client_id);
create index if not exists direct_chats_master_idx on direct_chats (master_id);

-- 2. Сообщение принадлежит либо заказу, либо прямому чату
alter table messages alter column order_id drop not null;
alter table messages add column if not exists chat_id uuid references direct_chats(id) on delete cascade;

create index if not exists messages_chat_idx on messages (chat_id);

-- Ровно один адресат: и «ничей», и «сразу оба» — ошибка
alter table messages drop constraint if exists messages_one_target;
alter table messages add constraint messages_one_target
  check ((order_id is null) <> (chat_id is null));

-- 3. Доступ: участник чата видит и пишет в него
alter table direct_chats enable row level security;

drop policy if exists direct_chats_select on direct_chats;
create policy direct_chats_select on direct_chats for select
  using (auth.uid() = client_id or auth.uid() = master_id);

drop policy if exists direct_chats_insert on direct_chats;
create policy direct_chats_insert on direct_chats for insert
  with check (auth.uid() = client_id or auth.uid() = master_id);

drop policy if exists direct_chats_update on direct_chats;
create policy direct_chats_update on direct_chats for update
  using (auth.uid() = client_id or auth.uid() = master_id);

-- 4. Сообщения прямого чата. Политики заказов не трогаем: в Postgres
-- разрешающие политики складываются по «или», поэтому просто добавляем случай chat_id.
drop policy if exists messages_direct_select on messages;
create policy messages_direct_select on messages for select
  using (
    chat_id is not null
    and exists (
      select 1 from direct_chats c
      where c.id = messages.chat_id
        and (auth.uid() = c.client_id or auth.uid() = c.master_id)
    )
  );

drop policy if exists messages_direct_insert on messages;
create policy messages_direct_insert on messages for insert
  with check (
    chat_id is not null
    and auth.uid() = sender_id
    and exists (
      select 1 from direct_chats c
      where c.id = messages.chat_id
        and (auth.uid() = c.client_id or auth.uid() = c.master_id)
    )
  );

drop policy if exists messages_direct_update on messages;
create policy messages_direct_update on messages for update
  using (
    chat_id is not null
    and exists (
      select 1 from direct_chats c
      where c.id = messages.chat_id
        and (auth.uid() = c.client_id or auth.uid() = c.master_id)
    )
  );
