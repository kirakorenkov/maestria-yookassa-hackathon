-- Смета по заказу: цена не одним числом, а строками.
--
-- Зачем. Сейчас мастер называет одну цифру, и клиент видит только её. Главный
-- спор в пошиве — «почему так дорого»: из числа не видно, что половина суммы
-- это ткань, которую мастер купит на свои. Смета снимает спор до того, как он
-- начался, и мастеру проще назвать честную цену, а не ту, которую не страшно
-- произнести.

-- ———————————————————————————————————————————————————————————————
-- 1. Строки сметы
-- ———————————————————————————————————————————————————————————————
create table if not exists order_estimate_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  -- Вид строки из списка, а не свободным текстом: иначе «ткань», «Ткани» и
  -- «матерьял» окажутся тремя разными вещами, и ничего потом не посчитать
  kind text not null check (kind in ('fabric', 'work', 'notions', 'rush', 'other')),
  -- Уточнение: «шерсть, 3 м». Необязательно
  title text,
  amount int not null check (amount >= 0),
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists order_estimate_items_order_idx on order_estimate_items (order_id);

-- ———————————————————————————————————————————————————————————————
-- 2. Итог сметы — это и есть цена заказа
-- ———————————————————————————————————————————————————————————————
-- Держим orders.price суммой строк, а не отдельным числом: два источника
-- правды разъедутся в первый же день, и клиент увидит смету на 12 000 при
-- цене 15 000.
--
-- Побочный эффект нужный: цена меняется — согласие клиента сбрасывается
-- (это уже работает на orders). Правка сметы после согласия и должна
-- требовать нового согласия.
create or replace function public.sync_order_price_from_estimate()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_order uuid; v_total int;
begin
  v_order := coalesce(new.order_id, old.order_id);

  select coalesce(sum(amount), 0) into v_total
    from order_estimate_items where order_id = v_order;

  -- Пустая смета не должна обнулять цену, названную по-старому, одним числом
  if v_total > 0 then
    update orders set price = v_total where id = v_order and price is distinct from v_total;
  end if;

  return null;
end $function$;

drop trigger if exists trg_sync_order_price on order_estimate_items;
create trigger trg_sync_order_price
  after insert or update or delete on order_estimate_items
  for each row execute function public.sync_order_price_from_estimate();

-- ———————————————————————————————————————————————————————————————
-- 3. Доступ: смотрят обе стороны заказа, правит только мастер
-- ———————————————————————————————————————————————————————————————
alter table order_estimate_items enable row level security;

drop policy if exists estimate_select on order_estimate_items;
create policy estimate_select on order_estimate_items for select
  using (
    exists (
      select 1 from orders o
       where o.id = order_estimate_items.order_id
         and (auth.uid() = o.client_id or auth.uid() = o.master_id)
    )
  );

-- Клиент смету не пишет: цену называет мастер. Иначе «согласование цены»
-- перестало бы что-либо значить.
drop policy if exists estimate_insert on order_estimate_items;
create policy estimate_insert on order_estimate_items for insert
  with check (
    exists (
      select 1 from orders o
       where o.id = order_estimate_items.order_id and auth.uid() = o.master_id
    )
  );

drop policy if exists estimate_update on order_estimate_items;
create policy estimate_update on order_estimate_items for update
  using (
    exists (
      select 1 from orders o
       where o.id = order_estimate_items.order_id and auth.uid() = o.master_id
    )
  );

drop policy if exists estimate_delete on order_estimate_items;
create policy estimate_delete on order_estimate_items for delete
  using (
    exists (
      select 1 from orders o
       where o.id = order_estimate_items.order_id and auth.uid() = o.master_id
    )
  );
