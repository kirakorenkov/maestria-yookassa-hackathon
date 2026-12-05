-- Заявка нескольким мастерам сразу.
--
-- Зачем. Сейчас клиент выбирает одного мастера и ждёт. Мастер молчит — всё
-- начинается заново: искать, писать, ждать. Это главная причина, по которой
-- сделка не случается вовсе.
--
-- Устройство. Запрос НЕ заменяет заказ: он его порождает. Одно описание
-- превращается в обычные заказы — по одному каждому выбранному мастеру, —
-- и дальше работает всё, что уже написано: чат, смета, статусы, сроки
-- ответа. Новая сущность нужна только чтобы связать их между собой и знать,
-- что выбор ещё не сделан.
--
-- Так мы не строим второй мир рядом с заказами. Попытка сделать «запрос» с
-- собственной перепиской и собственными ценами удвоила бы всё приложение.

-- ———————————————————————————————————————————————————————————————
-- 1. Сам запрос — общее описание для всех адресатов
-- ———————————————————————————————————————————————————————————————
create table if not exists order_requests (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references profiles(id) on delete cascade,
  description text not null,
  photo_urls text[] not null default '{}',
  attachments jsonb not null default '[]'::jsonb,
  -- Кого выбрал клиент. Пока null — сравнение ещё идёт
  chosen_order_id uuid references orders(id) on delete set null,
  created_at timestamptz not null default now(),
  closed_at timestamptz
);

create index if not exists order_requests_client_idx on order_requests (client_id);

-- Заказ знает, из какого запроса он вырос. Пусто — обычная одиночная заявка
alter table orders add column if not exists request_id uuid references order_requests(id) on delete set null;
create index if not exists orders_request_idx on orders (request_id);

comment on column orders.request_id is
  'Запрос, из которого вырос заказ. Пусто — заявка отправлена одному мастеру напрямую';

-- ———————————————————————————————————————————————————————————————
-- 2. Доступ
-- ———————————————————————————————————————————————————————————————
alter table order_requests enable row level security;

-- Запрос видит его автор и мастера, которым он отправлен: мастеру полезно
-- знать, что он не единственный, — это меняет и скорость ответа, и цену.
-- Скрывать это нечестно: он всё равно узнает, когда клиент выберет другого.
drop policy if exists order_requests_select on order_requests;
create policy order_requests_select on order_requests for select
  using (
    auth.uid() = client_id
    or exists (
      select 1 from orders o
       where o.request_id = order_requests.id and o.master_id = auth.uid()
    )
  );

drop policy if exists order_requests_insert on order_requests;
create policy order_requests_insert on order_requests for insert
  with check (auth.uid() = client_id);

-- Правит только автор: выбор мастера — его решение и ничьё больше
drop policy if exists order_requests_update on order_requests;
create policy order_requests_update on order_requests for update
  using (auth.uid() = client_id);

-- ———————————————————————————————————————————————————————————————
-- 3. Сколько мастеров в запросе — чтобы не заваливать каталог
-- ———————————————————————————————————————————————————————————————
-- Пять — предел осмысленного сравнения: больше пяти смет человек уже не
-- сравнивает, а закрывает вкладку. И это защита мастеров: рассылка на
-- пятьдесят человек превратила бы площадку в спам-лист.
create or replace function public.check_request_size()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare v_count int;
begin
  if new.request_id is null then
    return new;
  end if;

  -- Сначала занимаем строку запроса, чтобы два одновременных заказа
  -- не прочитали один и тот же счётчик. Чужой или закрытый запрос не подходит.
  perform 1 from public.order_requests r
    where r.id = new.request_id and r.client_id = new.client_id and r.closed_at is null
    for update;
  if not found then
    raise exception 'Запрос недоступен' using errcode = '42501';
  end if;

  select count(*) into v_count from public.orders where request_id = new.request_id;

  if v_count >= 5 then
    raise exception 'В одном запросе не может быть больше пяти мастеров';
  end if;

  return new;
end $function$;

drop trigger if exists trg_check_request_size on orders;
create trigger trg_check_request_size
  before insert on orders
  for each row execute function public.check_request_size();
