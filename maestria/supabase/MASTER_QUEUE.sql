-- ———————————————————————————————————————————————————————————————
-- Очередь мастера: сколько взял и когда ближайшее окно
-- ———————————————————————————————————————————————————————————————
--
-- Что было. В карточке стояла одна дата — «Свободен сейчас» или «Свободен
-- с 12 сентября». Она отвечает на «когда возьмётся», но молчит о главном:
-- насколько мастер занят. «Свободен сейчас» у того, кто ведёт восемь
-- заказов, и у того, кто не ведёт ни одного, выглядит одинаково, хотя это
-- очень разные вещи для человека со сроком.
--
-- Что добавляем. Число живых заказов рядом с датой. Вместе они читаются как
-- очередь: «в работе 4 заказа, ближайшее окно — 12 сентября».
--
-- Почему число, а не «загружен / свободен». Словами это оценка, и мастер
-- справедливо спросит, кто её ставит. Число — факт, который он и так знает
-- про себя, и оно ничего не обещает клиенту от нашего имени.
--
-- Считается тем же триггером, что и `free_from`: одна причина пересчёта —
-- изменился заказ.

alter table master_profiles
  add column if not exists active_orders int not null default 0;

comment on column master_profiles.active_orders is
  'Сколько заказов у мастера сейчас в работе (accepted + in_progress). Считает refresh_master_free_from.';

create or replace function public.refresh_master_free_from(p_master uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_week date;
  v_first date := null;
  v_active int;
begin
  -- Смотрим на 8 недель вперёд. Дальше заглядывать смысла нет: за два месяца
  -- планы всё равно поменяются, а «свободен через полгода» ничем не помогает
  for v_week in
    select (date_trunc('week', now())::date + (i * 7))
      from generate_series(0, 7) as i
  loop
    if (
      select count(*)
        from orders
       where master_id = p_master
         -- Считаем только живые заказы: выполненный и отменённый
         -- ничего не занимают
         and status in ('accepted', 'in_progress')
         and deadline >= v_week
         and deadline < v_week + 7
    ) < 3 then
      v_first := v_week;
      exit;
    end if;
  end loop;

  -- Заказы без срока тоже занимают мастера: он уже взялся, просто дата ещё
  -- не названа. В расчёт окон они не попадают (некуда), а в очередь — да
  select count(*) into v_active
    from orders
   where master_id = p_master
     and status in ('accepted', 'in_progress');

  update master_profiles
     set free_from = v_first,
         active_orders = coalesce(v_active, 0)
   where id = p_master;
end $function$;

-- ———————————————————————————————————————————————————————————————
-- Разовый пересчёт по всем мастерам
-- ———————————————————————————————————————————————————————————————
-- Колонка только что добавлена и у всех равна нулю: триггер сработает лишь
-- при следующем изменении заказа, а до тех пор карточки будут врать.

select public.refresh_master_free_from(id) from master_profiles;

-- ———————————————————————————————————————————————————————————————
-- Проверка
-- ———————————————————————————————————————————————————————————————
-- select p.full_name, m.active_orders, m.free_from
--   from master_profiles m
--   join profiles p on p.id = m.id
--  order by m.active_orders desc;
