-- ———————————————————————————————————————————————————————————————
-- Мерки по любимой вещи
-- ———————————————————————————————————————————————————————————————
--
-- Зачем.
--
-- Снять мерки с себя в одиночку трудно: лента на спине, руки заняты, и
-- половина людей до конца этого не доводит. Зато почти у каждого есть
-- рубашка или брюки, которые сидят хорошо, — и вот их измерить легко:
-- разложил на столе и померил линейкой.
--
-- Для мастера это ценнее, чем кажется. «Сшейте как эта, но рукав длиннее»
-- — обычная и понятная ему просьба: в мерках вещи уже заложены прибавки
-- на свободу, которые по меркам тела он считал бы сам, гадая о желаемой
-- посадке.
--
-- Почему отдельная таблица, а не колонки в мерках тела.
--
-- Это разные величины, и путать их опасно. Обхват груди тела 92 и обхват
-- груди рубашки 104 — не противоречие, а норма: разница и есть свобода
-- облегания. Лежи они в одной строке, рано или поздно кто-нибудь сложил
-- бы их в один набор и раскроил по нему.

create table if not exists public.garment_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,

  /**
   * Что именно измерили: верх (рубашка, платье, пальто) или низ (брюки,
   * юбка). Наборы полей у них разные, и держать их в одной строке значило
   * бы половину колонок всегда оставлять пустыми.
   */
  kind text not null check (kind in ('top', 'bottom')),

  /** Как называется вещь-образец: «серая рубашка», «джинсы Levis» */
  title text not null default '',

  -- ——— верх ———
  chest int,          -- обхват груди изделия
  waist int,          -- обхват талии изделия
  hips int,           -- обхват по низу/бёдрам изделия
  back_length int,    -- длина по спинке
  shoulder int,       -- ширина плеч
  sleeve int,         -- длина рукава
  sleeve_width int,   -- ширина рукава в пройме

  -- ——— низ ———
  thigh int,          -- ширина по бедру
  length int,         -- длина изделия
  inseam int,         -- длина по внутреннему шву
  leg_opening int,    -- ширина по низу штанины

  notes text,
  updated_at timestamptz not null default now(),

  -- Один образец на тип: два комплекта мерок «верха» человек путал бы сам
  unique (user_id, kind)
);

-- ———————————————————————————————————————————————————————————————
-- Доступ
-- ———————————————————————————————————————————————————————————————
--
-- Свои мерки видит и правит их владелец. Мастер видит мерки клиента, с
-- которым у него есть заказ, — и только пока заказ жив: закончились
-- отношения, закончился и доступ. Правило то же, что у мерок тела.

alter table public.garment_measurements enable row level security;
grant select, insert, update, delete on public.garment_measurements to authenticated;

drop policy if exists garment_own on public.garment_measurements;
create policy garment_own on public.garment_measurements
  for all
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

drop policy if exists garment_master_read on public.garment_measurements;
create policy garment_master_read on public.garment_measurements
  for select using (
    exists (
      select 1 from public.orders o
       where o.client_id = garment_measurements.user_id
         and o.master_id = auth.uid()
         and o.status in ('pending', 'accepted', 'in_progress')
    )
  );

create index if not exists garment_user_idx on public.garment_measurements (user_id);

-- ———————————————————————————————————————————————————————————————
-- Проверка
-- ———————————————————————————————————————————————————————————————
-- 1. Свои мерки пишутся:
--    insert into garment_measurements (user_id, kind, title, chest)
--    values (auth.uid(), 'top', 'серая рубашка', 104);
--
-- 2. Чужие не читаются — пустой ответ, а не ошибка (так работает RLS):
--    select * from garment_measurements where user_id <> auth.uid();
