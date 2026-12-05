-- Сколько ткани купить: расчёт клиента, подтверждение мастера.
--
-- Зачем. Ткань почти всегда покупает клиент — сам, до начала работы, в
-- магазине, где никто не подскажет. Ошибиться можно в обе стороны, и обе
-- плохие: не хватило — второй отрез из другой партии отличается по оттенку и
-- вещь приходится перекраивать; взял вдвое больше — деньги выброшены.
-- Спросить мастера мешает не лень, а неловкость: вопрос кажется глупым.
--
-- Поэтому приложение считает прикидку по типу изделия, меркам и ширине
-- рулона, а мастер подтверждает её одной кнопкой или правит число. Расчёт
-- без подтверждения — совет; расчёт с подтверждением — обещание мастера,
-- и это разные вещи, поэтому они и хранятся раздельно.

create table if not exists fabric_estimates (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,

  -- Что шьём и из чего считали: без этого подтверждённое число
  -- невозможно перепроверить через месяц
  garment text not null,
  fabric_width int not null,

  -- Прикидка приложения, метры
  meters numeric(5,2) not null,
  -- Сколько сказал мастер. Пусто — он ещё не смотрел
  master_meters numeric(5,2),
  confirmed_at timestamptz,
  -- Пояснение мастера: «возьмите на 30 см больше, ткань в клетку»
  note text,

  created_at timestamptz not null default now(),

  -- Один расчёт на заказ: два числа по одному заказу — это спор,
  -- а не польза. Пересчёт переписывает существующую строку
  unique (order_id)
);

comment on table fabric_estimates is
  'Расход ткани по заказу: прикидка приложения и подтверждение мастера';
comment on column fabric_estimates.master_meters is
  'Число мастера. Пусто — расчёт ещё не подтверждён, и клиенту это показывается прямо';

create index if not exists fabric_estimates_order_idx on fabric_estimates (order_id);

-- ———————————————————————————————————————————————————————————————
-- Права доступа
-- ———————————————————————————————————————————————————————————————
-- Расчёт виден только двоим участникам заказа. Само по себе число метров
-- не тайна, но оно лежит рядом с order_id, а через него — с именем клиента,
-- описанием вещи и ценой. Правила те же, что у этапов работы.
alter table fabric_estimates enable row level security;

-- Читают оба участника заказа
drop policy if exists fabric_estimates_select on fabric_estimates;
create policy fabric_estimates_select on fabric_estimates for select
  using (
    exists (
      select 1 from orders o
       where o.id = fabric_estimates.order_id
         and (auth.uid() = o.client_id or auth.uid() = o.master_id)
    )
  );

-- Считает клиент — ткань покупает он
drop policy if exists fabric_estimates_insert on fabric_estimates;
create policy fabric_estimates_insert on fabric_estimates for insert
  with check (
    exists (
      select 1 from orders o
       where o.id = fabric_estimates.order_id
         and auth.uid() = o.client_id
    )
  );

-- Менять могут оба, но разное: клиент пересчитывает (другая ширина рулона),
-- мастер подтверждает и правит число. Разделять это на уровне прав нельзя —
-- политики работают со строкой целиком, а не с отдельными колонками.
-- Ограничение «клиент не подтверждает сам за мастера» держит приложение,
-- и здесь это честно записано, чтобы никто не считал иначе.
drop policy if exists fabric_estimates_update on fabric_estimates;
create policy fabric_estimates_update on fabric_estimates for update
  using (
    exists (
      select 1 from orders o
       where o.id = fabric_estimates.order_id
         and (auth.uid() = o.client_id or auth.uid() = o.master_id)
    )
  );

-- Удаляет только клиент: расчёт — его, мастер к нему приложился
drop policy if exists fabric_estimates_delete on fabric_estimates;
create policy fabric_estimates_delete on fabric_estimates for delete
  using (
    exists (
      select 1 from orders o
       where o.id = fabric_estimates.order_id
         and auth.uid() = o.client_id
    )
  );

-- ———————————————————————————————————————————————————————————————
-- Мастер узнаёт, что его просят подтвердить
-- ———————————————————————————————————————————————————————————————
-- Иначе расчёт повиснет: клиент ждёт подтверждения, мастер не знает, что его
-- ждут. Ровно та тишина, из-за которой человек и не спрашивает про ткань.
create or replace function public.notify_fabric_estimate()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_master uuid; v_number int;
begin
  select o.master_id, o.number into v_master, v_number
    from orders o where o.id = new.order_id;

  if v_master is null then
    return new;
  end if;

  -- Тип order_status, а не свой: нажатие по нему уже ведёт в заказ, а новый
  -- тип пришлось бы учить приложение открывать. Смысл «что-то произошло по
  -- заказу» он передаёт точно
  insert into notifications (user_id, type, order_id, title, body)
  values (
    v_master,
    'order_status',
    new.order_id,
    'Проверьте расход ткани',
    'Клиент посчитал, сколько ткани купить по заказу №' || coalesce(v_number::text, '') ||
      '. Подтвердите или поправьте.'
  );

  return new;
end $function$;

drop trigger if exists trg_notify_fabric_estimate on fabric_estimates;
create trigger trg_notify_fabric_estimate
  after insert on fabric_estimates
  for each row execute function public.notify_fabric_estimate();
