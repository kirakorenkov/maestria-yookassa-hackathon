-- Когда мастер сможет взяться: одна дата в карточке вместо чужих заказов.
--
-- Зачем. Клиент выбирает мастера по цене и работам, а упирается в срок:
-- «возьмусь через месяц» выясняется уже в переписке, после того как человек
-- выбрал, написал и подождал ответа. Загрузку по неделям мы уже считаем, но
-- она видна только самому мастеру.
--
-- Почему нельзя посчитать это в приложении. Чтобы понять, свободен ли мастер,
-- надо посмотреть его заказы — а чужие заказы клиенту не видны и видны быть
-- не должны: там имя заказчика, описание вещи и цена. Поэтому считает база,
-- а наружу отдаёт ровно одно число — дату. По ней нельзя узнать ни сколько у
-- мастера заказов, ни какие они.
--
-- Тот же приём, которым уже посчитан срок ответа (RESPONSE_TIME.sql):
-- считаем в security definer функции, результат кладём в master_profiles.

-- ———————————————————————————————————————————————————————————————
-- 1. Поле в карточке мастера
-- ———————————————————————————————————————————————————————————————
alter table master_profiles add column if not exists free_from date;

comment on column master_profiles.free_from is
  'Понедельник первой недели, на которой у мастера меньше 3 сдач. Пусто — значит занят все ближайшие 8 недель';

-- ———————————————————————————————————————————————————————————————
-- 2. Пересчёт
-- ———————————————————————————————————————————————————————————————
-- Плотной считаем неделю с тремя и более сдачами — тот же порог, что в
-- приложении (features/orders/workload.ts, BUSY_FROM). Если поменяете здесь,
-- поменяйте и там, иначе мастер увидит у себя одно, а клиент другое.
create or replace function public.refresh_master_free_from(p_master uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_week date;
  v_first date := null;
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

  update master_profiles set free_from = v_first where id = p_master;
end $function$;

-- ———————————————————————————————————————————————————————————————
-- 3. Пересчитываем, когда меняются заказы
-- ———————————————————————————————————————————————————————————————
create or replace function public.on_order_changed_refresh_free_from()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if tg_op = 'DELETE' then
    perform public.refresh_master_free_from(old.master_id);
    return old;
  end if;

  perform public.refresh_master_free_from(new.master_id);

  -- Заказ мог перейти к другому мастеру — тогда у прежнего освободилось место
  if tg_op = 'UPDATE' and new.master_id is distinct from old.master_id then
    perform public.refresh_master_free_from(old.master_id);
  end if;

  return new;
end $function$;

drop trigger if exists trg_order_refresh_free_from on orders;
create trigger trg_order_refresh_free_from
  after insert or update or delete on orders
  for each row execute function public.on_order_changed_refresh_free_from();

-- ———————————————————————————————————————————————————————————————
-- 4. Посчитать всем один раз прямо сейчас
-- ———————————————————————————————————————————————————————————————
-- Без этого поле останется пустым у всех, кто не менял заказы после
-- применения файла, и подбор никого не найдёт
select public.refresh_master_free_from(id) from master_profiles;

-- ———————————————————————————————————————————————————————————————
-- Права доступа
-- ———————————————————————————————————————————————————————————————
-- Отдельных правил не нужно и добавлять их не надо. Поле лежит в
-- master_profiles, которую и так читают все — это витрина. Наружу уходит
-- только дата: ни числа заказов, ни имён, ни сумм по ней не восстановить.
--
-- Обратной стороной: дата стареет сама по себе. Она пересчитывается при
-- изменении заказов, поэтому у мастера, который давно ничего не менял, в поле
-- останется дата в прошлом. Это не ошибка — прошедшая дата читается как
-- «свободен сейчас», и приложение так её и понимает.
