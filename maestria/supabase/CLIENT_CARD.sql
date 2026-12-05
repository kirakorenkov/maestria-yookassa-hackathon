-- Карточка клиента для мастера: с какого года на площадке, сколько заказов,
-- подтверждён ли профиль.
--
-- Зачем: мастер решает, браться ли за заявку, зная о человеке ровно ничего —
-- имя и город. Клиент при этом видит про мастера всё: опыт, работы, отзывы,
-- срок ответа. Перекос лечится не тем, чтобы раскрыть клиента, а тем, чтобы
-- ответить на единственный вопрос мастера: это живой человек, который
-- доводит заказы до конца, или случайный?
--
-- Поэтому наружу выходят только числа, и ни одного чужого заказа: ни у кого
-- шился, ни что заказывал, ни за сколько.

-- Считает база, а не приложение: заказы клиента у ДРУГИХ мастеров правила
-- доступа мастеру не показывают — и правильно делают. Функция с
-- `security definer` обходит их сама и отдаёт наружу только итог.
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
  -- Спрашивать может только мастер, которого с этим клиентом уже что-то
  -- связывает: пришла заявка или идёт переписка. Иначе функция превратилась
  -- бы в способ пробить по площадке любого человека, зная его id.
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
    /**
     * «Профиль подтверждён» — не галочка в базе, а факт.
     *
     * Ставить её вручную некому: модерация у нас — один человек. Проверять
     * телефон кодом мы пока не умеем. Зато есть то, что подделать нельзя:
     * доведённый до конца заказ. Через него прошли заявка, согласование
     * цены, работа и отзыв — случайный человек столько не пройдёт.
     *
     * Плюс заполненный телефон: без него мастеру не с чем сверяться при
     * встрече, и «подтверждённым» такой профиль называть рано.
     */
    (
      p.phone is not null and length(btrim(p.phone)) > 0
      and exists (
        select 1 from orders o
        where o.client_id = p_client and o.status = 'completed'
      )
    )
  from profiles p
  where p.id = p_client;
end;
$$;

revoke all on function client_card(uuid) from public;
grant execute on function client_card(uuid) to authenticated;

-- Гостю вызывать нечего.
--
-- Права на новые функции Supabase раздаёт сам — и `anon` в этом списке,
-- поэтому одного `revoke ... from public` мало: право у неё выдано отдельно.
-- Внутри функция и так ничего не делает без вошедшего, но лишняя открытая
-- дверь ни к чему.
revoke all on function client_card(uuid) from anon;
