-- Бирку заполняет мастер, публикует клиент.
--
-- Что было не так. В первой версии заполнял клиент. Стимулы оказались
-- перевёрнуты: работу делает клиент, а пользу получает мастер — каждая
-- расшаренная страница ведёт клиентов к нему. И главное, клиент чаще всего
-- просто НЕ ЗНАЕТ состав ткани: её покупал или выбирал мастер.
--
-- Поэтому заполняет тот, у кого есть и данные, и мотив. А публикует тот, чья
-- это вещь: открывать ссылку миру за человека нельзя.
--
-- Применять поверх ITEM_PASSPORT.sql — он должен быть выполнен раньше.

-- ———————————————————————————————————————————————————————————————
-- 1. Заводить бирку может любой участник закрытого заказа
-- ———————————————————————————————————————————————————————————————
drop policy if exists item_passports_insert on item_passports;
create policy item_passports_insert on item_passports for insert
  with check (
    exists (
      select 1 from orders o
       where o.id = item_passports.order_id
         and (auth.uid() = o.client_id or auth.uid() = o.master_id)
         and o.status = 'completed'
    )
  );

-- Менять — тоже оба: мастер пишет состав и уход, клиент добавляет своё
drop policy if exists item_passports_update on item_passports;
create policy item_passports_update on item_passports for update
  using (
    exists (
      select 1 from orders o
       where o.id = item_passports.order_id
         and (auth.uid() = o.client_id or auth.uid() = o.master_id)
    )
  );

-- ———————————————————————————————————————————————————————————————
-- 2. Публикует только владелец вещи
-- ———————————————————————————————————————————————————————————————
-- Правила доступа работают со строкой целиком: разрешив мастеру менять
-- запись, мы разрешили ему менять и public_token, то есть выложить чужую
-- вещь в открытый доступ. Оставлять это на совести приложения нельзя —
-- цена ошибки слишком высока, поэтому запрет стоит в самой базе.
--
-- Триггер, а не политика: политика умеет сказать «нельзя менять строку»,
-- но не «нельзя менять вот это поле».
create or replace function public.guard_passport_publish()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_client uuid;
begin
  if new.public_token is distinct from old.public_token then
    select client_id into v_client from orders where id = new.order_id;

    if auth.uid() is distinct from v_client then
      raise exception 'Открыть или закрыть ссылку может только владелец вещи';
    end if;
  end if;

  return new;
end $function$;

drop trigger if exists trg_guard_passport_publish on item_passports;
create trigger trg_guard_passport_publish
  before update on item_passports
  for each row execute function public.guard_passport_publish();

-- Заводить бирку сразу опубликованной тоже нельзя никому, кроме клиента:
-- иначе запрет обходится одним insert
create or replace function public.guard_passport_publish_insert()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_client uuid;
begin
  if new.public_token is not null then
    select client_id into v_client from orders where id = new.order_id;

    if auth.uid() is distinct from v_client then
      raise exception 'Открыть ссылку может только владелец вещи';
    end if;
  end if;

  return new;
end $function$;

drop trigger if exists trg_guard_passport_publish_insert on item_passports;
create trigger trg_guard_passport_publish_insert
  before insert on item_passports
  for each row execute function public.guard_passport_publish_insert();

-- ———————————————————————————————————————————————————————————————
-- 3. Клиент узнаёт, что бирка готова
-- ———————————————————————————————————————————————————————————————
-- Иначе мастер заполнит, а клиент не узнает — и вещь так и останется без
-- бирки в его руках.
create or replace function public.notify_passport_ready()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_client uuid; v_number int; v_master uuid;
begin
  select o.client_id, o.number, o.master_id into v_client, v_number, v_master
    from orders o where o.id = new.order_id;

  -- Сообщаем, только когда заполнил мастер: клиенту, который завёл бирку
  -- сам, писать «ваша бирка готова» странно
  if v_client is null or auth.uid() is distinct from v_master then
    return new;
  end if;

  insert into notifications (user_id, type, order_id, title, body)
  values (
    v_client,
    'order_status',
    new.order_id,
    'Бирка вещи готова',
    'Мастер описал состав ткани и уход по заказу №' || coalesce(v_number::text, '') || '.'
  );

  return new;
end $function$;

drop trigger if exists trg_notify_passport_ready on item_passports;
create trigger trg_notify_passport_ready
  after insert on item_passports
  for each row execute function public.notify_passport_ready();
