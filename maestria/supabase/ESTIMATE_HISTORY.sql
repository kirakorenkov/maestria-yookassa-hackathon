-- История согласованных смет: что именно клиент принял и когда.
--
-- Зачем. Сейчас смета живёт в одном экземпляре: мастер правит строки — итог
-- пересчитывается, согласие клиента сбрасывается, и клиента спрашивают
-- заново. Это правильно, но у него не остаётся ничего, на что можно
-- сослаться: прежние строки стёрты, и разговор «мы же договаривались на
-- двенадцать» упирается в то, что доказательств нет ни у кого.
--
-- Поэтому храним снимок ровно в тот момент, когда клиент нажал «Принять».
-- Не каждую правку мастера — их бывает десяток, пока он считает, — а именно
-- согласие: только оно и имеет вес.
--
-- Применять целиком в Supabase → SQL Editor.

-- ———————————————————————————————————————————————————————————————
-- 1. Таблица снимков
-- ———————————————————————————————————————————————————————————————
create table if not exists order_agreed_estimates (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  -- Какая это по счёту согласованная версия: 1, 2, 3…
  version int not null,
  -- Итог на момент согласия. Отдельным числом, а не суммой из снимка:
  -- сумма считается по строкам, а согласились именно с этим числом
  total int not null,
  -- Снимок строк: [{kind, title, amount, sort}]. Именно копия, а не ссылка на
  -- строки сметы — те мастер перепишет, и снимок перестанет быть снимком
  items jsonb not null default '[]'::jsonb,
  agreed_at timestamptz not null default now()
);

create index if not exists order_agreed_estimates_order_idx
  on order_agreed_estimates (order_id, version desc);

-- ———————————————————————————————————————————————————————————————
-- 2. Снимок делает база, а не приложение
-- ———————————————————————————————————————————————————————————————
-- Если бы снимок писало приложение, его можно было бы не написать: сеть
-- оборвалась, человек закрыл вкладку — и согласие есть, а доказательства
-- нет. База пишет его в той же транзакции, что и само согласие.
create or replace function public.snapshot_agreed_estimate()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_version int;
  v_items jsonb;
  v_total int;
begin
  -- Только переход в «согласовано». Отказ и повторное согласие на ту же
  -- сумму снимка не создают
  if new.price_accepted is distinct from true then
    return new;
  end if;
  if old.price_accepted is not distinct from true then
    return new;
  end if;

  select coalesce(
           jsonb_agg(
             jsonb_build_object('kind', kind, 'title', title, 'amount', amount, 'sort', sort)
             order by sort, id
           ),
           '[]'::jsonb
         ),
         coalesce(sum(amount), 0)
    into v_items, v_total
    from order_estimate_items
   where order_id = new.id;

  -- Сметы может не быть вовсе: цену назвали одним числом, по-старому.
  -- Снимок всё равно нужен — важна сумма, с которой согласились
  select coalesce(max(version), 0) + 1 into v_version
    from order_agreed_estimates where order_id = new.id;

  insert into order_agreed_estimates (order_id, version, total, items)
  values (new.id, v_version, coalesce(new.price, v_total), v_items);

  return new;
end;
$function$;

drop trigger if exists trg_snapshot_agreed_estimate on orders;

create trigger trg_snapshot_agreed_estimate
  after update of price_accepted on orders
  for each row
  execute function public.snapshot_agreed_estimate();

-- ———————————————————————————————————————————————————————————————
-- 3. Права: читают участники заказа, пишет только триггер
-- ———————————————————————————————————————————————————————————————
alter table order_agreed_estimates enable row level security;

drop policy if exists "participants read agreed estimates" on order_agreed_estimates;

create policy "participants read agreed estimates"
  on order_agreed_estimates for select
  using (
    exists (
      select 1 from orders o
       where o.id = order_agreed_estimates.order_id
         and (o.client_id = auth.uid() or o.master_id = auth.uid())
    )
  );

-- Ни insert, ни update, ни delete не разрешаем НИКОМУ: политик на них нет,
-- а значит их нельзя. Снимок пишет триггер с security definer — он правила
-- обходит по определению. Смысл в этом и есть: запись, которую нельзя
-- подправить задним числом ни одной из сторон.
