-- Срок ответа мастера: считаем по факту, показываем клиенту, напоминаем мастеру.
--
-- Зачем. Клиент отправляет заявку и остаётся в тишине: сколько ждать — неясно,
-- отвечать мастер не обязан. Это самая частая причина, по которой сделка не
-- случается вообще. Обещать срок словами мастера нельзя — обещание ничего не
-- стоит; поэтому считаем по фактам его ответов и показываем это число в
-- каталоге.

-- ———————————————————————————————————————————————————————————————
-- 1. Когда мастер впервые ответил на заявку
-- ———————————————————————————————————————————————————————————————
alter table orders add column if not exists responded_at timestamptz;
-- Когда мастеру напомнили о молчащей заявке (чтобы не напоминать дважды)
alter table orders add column if not exists reminder_sent_at timestamptz;

comment on column orders.responded_at is
  'Первый ответ мастера: смена статуса, названная цена или его сообщение в чате';

-- Ответом считаем ЛЮБОЕ действие мастера по заявке: принял, отклонил, назвал
-- цену или просто написал. Иначе мастер, который сразу пишет «уточню и отвечу»,
-- считался бы молчуном.
create or replace function public.mark_order_responded()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.responded_at is null
     and ((old.status = 'pending' and new.status in ('accepted', 'declined'))
          or (new.price is not null and new.price is distinct from old.price)) then
    new.responded_at := now();
  end if;
  return new;
end $function$;

drop trigger if exists trg_mark_order_responded on orders;
create trigger trg_mark_order_responded
  before update on orders
  for each row execute function public.mark_order_responded();

-- Сообщение мастера по заказу — тоже ответ
create or replace function public.mark_responded_by_message()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.order_id is not null then
    update orders o
       set responded_at = now()
     where o.id = new.order_id
       and o.responded_at is null
       and o.master_id = new.sender_id;
  end if;
  return new;
end $function$;

drop trigger if exists trg_mark_responded_by_message on messages;
create trigger trg_mark_responded_by_message
  after insert on messages
  for each row execute function public.mark_responded_by_message();

-- ———————————————————————————————————————————————————————————————
-- 2. Типичный срок ответа мастера
-- ———————————————————————————————————————————————————————————————
alter table master_profiles add column if not exists response_minutes int;
alter table master_profiles add column if not exists answered_orders int not null default 0;

comment on column master_profiles.response_minutes is
  'Медиана времени первого ответа в минутах. Медиана, а не среднее: один отпуск не должен портить картину навсегда';

create or replace function public.refresh_master_response_stats(p_master uuid)
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_median numeric; v_count int;
begin
  select percentile_cont(0.5) within group (
           order by extract(epoch from (responded_at - created_at)) / 60
         ),
         count(*)
    into v_median, v_count
    from orders
   where master_id = p_master
     and responded_at is not null;

  update master_profiles
     set response_minutes = case when v_count > 0 then round(v_median)::int else null end,
         answered_orders  = coalesce(v_count, 0)
   where id = p_master;
end $function$;

create or replace function public.on_order_responded()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  if new.responded_at is not null and old.responded_at is null then
    perform public.refresh_master_response_stats(new.master_id);
  end if;
  return new;
end $function$;

drop trigger if exists trg_on_order_responded on orders;
create trigger trg_on_order_responded
  after update on orders
  for each row execute function public.on_order_responded();

-- ———————————————————————————————————————————————————————————————
-- 3. Напоминание мастеру о заявке, которая ждёт больше суток
-- ———————————————————————————————————————————————————————————————
-- Требует расширение pg_cron. В Supabase его включают в Dashboard →
-- Database → Extensions → pg_cron. Если включить нельзя, весь этот раздел
-- можно пропустить: сроки ответа и предупреждения в приложении работают и
-- без него, не будет только автоматического напоминания.
create extension if not exists pg_cron;

create or replace function public.remind_silent_masters()
returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  with silent as (
    select id, master_id, number
      from orders
     where status = 'pending'
       and responded_at is null
       and reminder_sent_at is null
       and created_at < now() - interval '24 hours'
     limit 500
     for update skip locked
  ), sent as (
    insert into notifications (user_id, type, order_id, title, body)
    select master_id, 'new_order', id,
           'Заявка ждёт ответа',
           'Заказ №' || number || ' ждёт вашего ответа больше суток. Клиенты обычно пишут нескольким мастерам.'
      from silent
    returning order_id
  )
  update orders set reminder_sent_at = now()
   where id in (select order_id from sent);
end $function$;

revoke all on function public.remind_silent_masters(), public.refresh_master_response_stats(uuid)
  from public, anon, authenticated;

-- Раз в час: чаще незачем, реже — напоминание опаздывает
select cron.schedule(
  'remind-silent-masters',
  '0 * * * *',
  $$ select public.remind_silent_masters(); $$
);

-- ———————————————————————————————————————————————————————————————
-- Про старые заказы
-- ———————————————————————————————————————————————————————————————
-- Задним числом сроки НЕ восстанавливаем. По архиву можно было бы взять
-- updated_at, но он меняется и при последней правке заказа — «ответил за две
-- недели» вместо «за час». Неверное число хуже отсутствующего: на него будут
-- смотреть и принимать решения. Статистика начинает копиться с этого момента,
-- а в приложении срок показывается только когда ответов уже несколько.
