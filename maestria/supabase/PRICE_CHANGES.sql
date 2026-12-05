-- Почему цена изменилась — записью в заказе, а не словами в переписке.
--
-- Зачем. Смета у нас уже согласовывается: мастер называет цену, клиент
-- принимает или отклоняет, а снимок принятого хранится (ESTIMATE_HISTORY).
-- Не хватает одного — причины. Мастер меняет сумму молча, у клиента просто
-- заново загорается «подтвердите цену», и объяснение приходится искать в
-- переписке, если оно вообще там было. Отсюда «мы так не договаривались»
-- через месяц: цифры есть у обоих, причины — ни у кого.
--
-- Причина выбирается из списка, а не пишется словами: по свободному тексту
-- ничего не сгруппировать, а главное — список подсказывает мастеру, что
-- объяснение вообще требуется. Пояснение словами остаётся, но отдельно и
-- необязательно.
--
-- Применять целиком в Supabase → SQL Editor.

-- ———————————————————————————————————————————————————————————————
-- 1. Таблица изменений цены
-- ———————————————————————————————————————————————————————————————
create table if not exists order_price_changes (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  -- Кто изменил. Сейчас это всегда мастер, но поле нужно: в записи о деньгах
  -- «кто» — не мелочь, и через год ответить на него по косвенным признакам
  -- будет уже нельзя
  author_id uuid not null references profiles(id) on delete cascade,
  -- Было и стало. Прежняя цена может отсутствовать: первое называние цены
  -- это тоже изменение, просто с пустым «было»
  old_price int,
  new_price int not null,
  -- Причина из списка. Проверка здесь, а не только в приложении: запись о
  -- деньгах должна быть разборчивой даже если её создаст другой клиент
  reason text not null check (
    reason in ('fabric', 'work_added', 'design_changed', 'miscalculated', 'discount', 'other')
  ),
  -- Пояснение словами — необязательное. Ограничение по длине намеренное:
  -- это подпись под причиной, а не переписка
  comment text check (comment is null or length(comment) <= 300),
  created_at timestamptz not null default now()
);

create index if not exists order_price_changes_order_idx
  on order_price_changes (order_id, created_at desc);

alter table order_price_changes enable row level security;

-- ———————————————————————————————————————————————————————————————
-- 2. Кто это видит и кто может писать
-- ———————————————————————————————————————————————————————————————
--
-- Видят обе стороны заказа — и только они. Это часть их общей истории:
-- клиенту она нужна, чтобы помнить, на что соглашался, мастеру — чтобы
-- показать, что он предупреждал.
drop policy if exists order_price_changes_select on order_price_changes;
create policy order_price_changes_select on order_price_changes for select
  using (
    exists (
      select 1 from orders o
      where o.id = order_price_changes.order_id
        and (o.client_id = auth.uid() or o.master_id = auth.uid())
    )
  );

-- Писать может только мастер этого заказа и только от своего имени.
-- Клиент цену не назначает — ему нечего здесь создавать.
drop policy if exists order_price_changes_insert on order_price_changes;
create policy order_price_changes_insert on order_price_changes for insert
  with check (
    author_id = auth.uid()
    and exists (
      select 1 from orders o
      where o.id = order_price_changes.order_id and o.master_id = auth.uid()
    )
  );

-- Менять и удалять записи нельзя никому.
--
-- Правил на update и delete тут нет намеренно: при включённой построчной
-- защите отсутствие правила означает запрет. Запись о деньгах, которую
-- можно задним числом поправить, не стоит ничего — весь смысл в том, что
-- она неизменна для обеих сторон.
