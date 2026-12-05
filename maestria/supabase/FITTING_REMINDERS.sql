-- Напоминание о примерке.
--
-- Зачем. Примерка — это встреча в назначенное время, а напоминания нет
-- никакого: договорились неделю назад и забыли оба. Неявка стоит дня обеим
-- сторонам — клиент отпросился с работы, мастер держал час свободным.
--
-- Требует расширение pg_cron (Dashboard → Database → Extensions → pg_cron).

alter table fitting_slots add column if not exists reminded_day_before_at timestamptz;
alter table fitting_slots add column if not exists reminded_morning_at timestamptz;

create extension if not exists pg_cron;

/**
 * Напоминаем дважды: накануне и утром в день примерки.
 *
 * Одного напоминания мало: накануне человек планирует день, а утром —
 * собирается. Два раза — это не назойливость, а два разных решения.
 * Каждое шлём один раз, что и стерегут отметки в таблице.
 */
create or replace function public.remind_about_fittings()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  -- ——— накануне: слот через 20–28 часов ———
  with due as (
    select s.id, s.starts_at, s.order_id, o.client_id, o.master_id, o.number
      from fitting_slots s
      join orders o on o.id = s.order_id
     where s.order_id is not null
       and o.status in ('accepted', 'in_progress')
       and s.reminded_day_before_at is null
       and s.starts_at between now() + interval '20 hours' and now() + interval '28 hours'
     limit 500
     for update of s skip locked
  ), sent as (
    insert into notifications (user_id, type, order_id, title, body)
    select p.user_id, 'order_status', d.order_id, 'Завтра примерка',
           'Заказ №' || d.number || ' · ' ||
           to_char(d.starts_at at time zone 'Europe/Moscow', 'DD.MM в HH24:MI')
      from due d
      cross join lateral (values (d.client_id), (d.master_id)) as p(user_id)
    returning order_id
  )
  update fitting_slots set reminded_day_before_at = now()
   where id in (select id from due);

  -- ——— утром: слот сегодня, до него меньше 12 часов ———
  with due as (
    select s.id, s.starts_at, s.order_id, o.client_id, o.master_id, o.number
      from fitting_slots s
      join orders o on o.id = s.order_id
     where s.order_id is not null
       and o.status in ('accepted', 'in_progress')
       and s.reminded_morning_at is null
       and s.starts_at between now() and now() + interval '12 hours'
     limit 500
     for update of s skip locked
  ), sent as (
    insert into notifications (user_id, type, order_id, title, body)
    select p.user_id, 'order_status', d.order_id, 'Сегодня примерка',
           'Заказ №' || d.number || ' · в ' ||
           to_char(d.starts_at at time zone 'Europe/Moscow', 'HH24:MI')
      from due d
      cross join lateral (values (d.client_id), (d.master_id)) as p(user_id)
    returning order_id
  )
  update fitting_slots set reminded_morning_at = now()
   where id in (select id from due);
end $function$;

revoke all on function public.remind_about_fittings() from public, anon, authenticated;

-- Раз в час: точность до часа для напоминания за день и за утро достаточна,
-- а чаще — лишняя нагрузка на базу
select cron.schedule(
  'remind-about-fittings',
  '0 * * * *',
  $$ select public.remind_about_fittings(); $$
);
