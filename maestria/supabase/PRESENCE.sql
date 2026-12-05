-- «Был в сети недавно» — время последнего захода человека.
--
-- Видно только тем, с кем этого человека что-то связывает: есть общий заказ
-- или переписка. Это не украшение правил, а суть: время захода — сведения о
-- жизни человека, и открытый доступ к ним означает, что любой желающий может
-- следить, когда мастер или клиент бывает у экрана. В каталоге поэтому
-- ничего не показываем.
--
-- Отдельная таблица, а не колонка в profiles: профили у нас читаются
-- публично (на них стоит витрина), и колонка в них была бы видна всем через
-- обычный запрос к API — сколько бы приложение её ни прятало.

-- 1. Таблица: одна строка на человека
create table if not exists user_presence (
  user_id uuid primary key references profiles(id) on delete cascade,
  last_seen_at timestamptz not null default now()
);

alter table user_presence enable row level security;
-- Время ставят функции ниже, а приложение только читает отметки.
revoke all on public.user_presence from public, anon, authenticated;
grant select on public.user_presence to authenticated;

-- 2. Кто может читать
--
-- Своё — всегда: приложение показывает человеку его же строку без запроса
-- к чужим данным.
drop policy if exists user_presence_select_own on user_presence;
create policy user_presence_select_own on user_presence for select
  using (auth.uid() = user_id);

-- Чужое — только собеседнику. Подзапросы идут от лица того, кто спрашивает,
-- и правила самих таблиц никуда не деваются: чужие заказы и чужие чаты он
-- по-прежнему не видит, а значит и подтвердить связь через них не сможет.
drop policy if exists user_presence_select_peer on user_presence;
create policy user_presence_select_peer on user_presence for select
  using (
    exists (
      select 1 from orders o
      where (o.client_id = auth.uid() and o.master_id = user_presence.user_id)
         or (o.master_id = auth.uid() and o.client_id = user_presence.user_id)
    )
    or exists (
      select 1 from direct_chats c
      where (c.client_id = auth.uid() and c.master_id = user_presence.user_id)
         or (c.master_id = auth.uid() and c.client_id = user_presence.user_id)
    )
  );

-- 3. Писать можно только про себя. Чужую отметку не подделать и не стереть.
drop policy if exists user_presence_insert_own on user_presence;
create policy user_presence_insert_own on user_presence for insert
  with check (auth.uid() = user_id);

drop policy if exists user_presence_update_own on user_presence;
create policy user_presence_update_own on user_presence for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

-- 4. Отметка «я здесь».
--
-- Одна функция вместо upsert из приложения: так у приложения нет ни одного
-- места, где оно пишет в эту таблицу произвольную дату. Время ставит база —
-- «был в сети» нельзя нарисовать себе задним числом или наперёд.
create or replace function touch_presence()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return; -- гость: отмечать нечего
  end if;

  insert into user_presence (user_id, last_seen_at)
  values (auth.uid(), now())
  on conflict (user_id) do update set last_seen_at = now();
end;
$$;

-- Функция обходит правила доступа (security definer), поэтому право вызвать
-- её выдаём поимённо: вошедшим — да, гостям — нет
revoke all on function touch_presence() from public;
grant execute on function touch_presence() to authenticated;

-- Гостю вызывать нечего.
--
-- Права на новые функции Supabase раздаёт сам — и `anon` в этом списке,
-- поэтому одного `revoke ... from public` мало: право у неё выдано отдельно.
-- Внутри функция и так ничего не делает без вошедшего, но лишняя открытая
-- дверь ни к чему.
revoke all on function touch_presence() from anon;
