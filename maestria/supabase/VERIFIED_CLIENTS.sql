-- Признак доверия у клиента — сразу на список, а не по одному.
--
-- Галочка нужна не только на экране заказа, но и в списке переписок: мастер
-- решает, кому отвечать первым, глядя как раз на этот список. Спрашивать
-- карточку по каждой строке нельзя — это десяток запросов на открытие
-- экрана; поэтому здесь функция, которой отдают все id разом.
--
-- Применять ПОСЛЕ supabase/CLIENT_CARD.sql: она пересоздаёт client_card,
-- чтобы определение «подтверждён» жило в одном месте на обе функции.

-- 1. Само определение. Одно на всю площадку.
--
-- «Подтверждён» — не галочка, которую кто-то ставит руками (модерация у нас
-- один человек), и не проверенный кодом телефон (мы этого пока не умеем).
-- Это то, что нельзя подделать: указан телефон и хотя бы один доведённый до
-- конца заказ. Через выполненный заказ прошли заявка, согласование цены,
-- работа и отзыв — случайный человек столько не пройдёт.
--
-- Захотим строже (два заказа, без жалоб, подтверждённая почта) — правится
-- здесь, и меняется сразу везде, где галочка показывается.
create or replace function is_client_verified(p_client uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from profiles p
    where p.id = p_client
      and p.phone is not null
      and length(btrim(p.phone)) > 0
      and exists (
        select 1 from orders o
        where o.client_id = p.id and o.status = 'completed'
      )
  );
$$;

revoke all on function is_client_verified(uuid) from public;
revoke all on function is_client_verified(uuid) from anon;
grant execute on function is_client_verified(uuid) to authenticated;

-- 2. Карточка клиента — та же, что была, но определение доверия берёт сверху,
-- а не повторяет его у себя.
create or replace function client_card(p_client uuid)
returns table (
  member_since timestamptz,
  completed_orders int,
  total_orders int,
  verified boolean
)
language plpgsql
security definer
set search_path = public
as $$
begin
  if not exists (
    select 1 from orders o
    where o.master_id = auth.uid() and o.client_id = p_client
  ) and not exists (
    select 1 from direct_chats c
    where c.master_id = auth.uid() and c.client_id = p_client
  ) then
    raise exception 'Карточка клиента доступна только мастеру этого заказа';
  end if;

  return query
  select
    p.created_at,
    (select count(*)::int from orders o
      where o.client_id = p_client and o.status = 'completed'),
    (select count(*)::int from orders o
      where o.client_id = p_client),
    is_client_verified(p_client)
  from profiles p
  where p.id = p_client;
end;
$$;

revoke all on function client_card(uuid) from public;
revoke all on function client_card(uuid) from anon;
grant execute on function client_card(uuid) to authenticated;

-- 3. Кто из этих людей подтверждён.
--
-- Отвечает только про тех, с кем спрашивающего уже что-то связывает: заказ
-- или переписка. Остальные id молча выпадают из ответа — иначе функция
-- превратилась бы в способ проверять по площадке любого человека пачками.
create or replace function verified_clients(p_clients uuid[])
returns table (client_id uuid)
language sql
security definer
set search_path = public
as $$
  select p.id
  from profiles p
  where p.id = any(p_clients)
    and is_client_verified(p.id)
    and (
      exists (
        select 1 from orders o
        where o.master_id = auth.uid() and o.client_id = p.id
      )
      or exists (
        select 1 from direct_chats c
        where c.master_id = auth.uid() and c.client_id = p.id
      )
    );
$$;

revoke all on function verified_clients(uuid[]) from public;
revoke all on function verified_clients(uuid[]) from anon;
grant execute on function verified_clients(uuid[]) to authenticated;
