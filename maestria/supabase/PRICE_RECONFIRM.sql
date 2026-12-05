-- ———————————————————————————————————————————————————————————————
-- Изменилась цена — согласие клиента спрашиваем заново
-- ———————————————————————————————————————————————————————————————
--
-- Что было не так.
--
-- Сброс согласия (`price_accepted = null`) жил только в коде приложения —
-- в функции `updateOrderPrice`, которой мастер задаёт цену одним числом.
-- Но цену заказа давно считает база: итог сметы переносится в `orders.price`
-- триггером `trg_sync_order_price`. Этот путь про согласие не знал ничего.
--
-- Отсюда и поведение, которое заметил живой человек: клиент принял 60 000 ₽,
-- мастер поправил в смете строку «Ткань» — в заказе стало 67 000 ₽ и рядом
-- по-прежнему «Цена согласована». Согласия на новую сумму никто не давал,
-- а приложение утверждало обратное. В комментарии к старому триггеру было
-- написано, что сброс «уже работает на orders», — но работал он на другом
-- пути, и это разошлось молча.
--
-- Что делаем.
--
-- Сброс переносим в саму базу — туда же, где считается цена. Тогда правило
-- одно на все пути: цена изменилась → согласие снято, каким бы способом
-- мастер её ни поменял. Приложению больше не нужно об этом помнить, и новый
-- способ задать цену (если появится) получит правильное поведение даром.
--
-- Условие `where price is distinct from v_total` в обновлении уже стояло:
-- значит внутрь мы попадаем ровно тогда, когда сумма ДЕЙСТВИТЕЛЬНО другая.
-- Сохранение сметы без изменений (мастер открыл и закрыл) согласия не
-- трогает — иначе клиента дёргали бы на пустом месте.
--
-- Первое выставление цены тоже проходит здесь: было `null`, стало число,
-- согласие и так `null` — записываем то же самое.

create or replace function public.sync_order_price_from_estimate()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_order uuid; v_total int;
begin
  -- При замене всей сметы итог посчитает функция после записи всех строк.
  if current_setting('maestria.replacing_estimate', true) = 'on' then
    return null;
  end if;

  v_order := coalesce(new.order_id, old.order_id);

  select coalesce(sum(amount), 0) into v_total
    from order_estimate_items where order_id = v_order;

  -- Пустая смета не должна обнулять цену, названную по-старому, одним числом
  if v_total > 0 then
    update orders
       set price = v_total,
           -- Сумма другая — прежнее согласие к ней не относится
           price_accepted = null,
           updated_at = now()
     where id = v_order
       and price is distinct from v_total;
  end if;

  return null;
end $function$;

drop trigger if exists trg_sync_order_price on order_estimate_items;
create trigger trg_sync_order_price
  after insert or update or delete on order_estimate_items
  for each row execute function public.sync_order_price_from_estimate();

-- ———————————————————————————————————————————————————————————————
-- Проверка после применения
-- ———————————————————————————————————————————————————————————————
-- Заказов с согласованной ценой, у которых итог сметы уже разошёлся с ценой,
-- быть не должно. Если такие найдутся — это следы старого поведения; их
-- согласие снимет запрос ниже.
--
-- select o.id, o.number, o.price, o.price_accepted,
--        (select coalesce(sum(amount), 0) from order_estimate_items e where e.order_id = o.id) as estimate_total
--   from orders o
--  where o.price_accepted = true;

-- Разовая уборка следов: снять согласие там, где смета уже не совпадает
-- с ценой. Запускать по желанию — на живых заказах это заставит клиента
-- подтвердить сумму, которую он на деле не подтверждал.
--
-- update orders o
--    set price_accepted = null
--  where o.price_accepted = true
--    and o.price is distinct from (
--      select coalesce(sum(amount), 0) from order_estimate_items e where e.order_id = o.id
--    )
--    and exists (select 1 from order_estimate_items e where e.order_id = o.id);
