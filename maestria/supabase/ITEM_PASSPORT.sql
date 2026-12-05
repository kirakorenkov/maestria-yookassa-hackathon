-- Паспорт вещи: страничка сшитой вещи, которой можно поделиться.
--
-- Зачем. Человек, которому сшили платье, показывает его знакомым — и сейчас
-- ему нечего дать, кроме фотографии в мессенджере. Паспорт превращает
-- готовый заказ в аккуратную страницу: фото, из чего сшито, как ухаживать и
-- кто мастер. Это единственная наша страница, которую человек захочет
-- отправить сам, — и каждая такая отправка приводит нового клиента.
--
-- ГЛАВНОЕ ЗДЕСЬ — НЕ ФУНКЦИЯ, А ПРИВАТНОСТЬ.
--
-- Заказ — приватная вещь: в нём имя клиента, его мерки, цена, переписка и
-- фотографии, которые он присылал мастеру для себя, а не для публики.
-- Поэтому паспорт НЕ показывает заказ. Это отдельная запись, куда клиент
-- сам кладёт то, что готов показать.
--
-- Из этого три следствия, каждое намеренное:
--
--  1. Цены на паспорте нет и не будет. Сколько человек заплатил за своё
--     платье — не дело тех, кому он его показывает.
--  2. Мерок на паспорте нет. В первоначальной задумке они были, и это была
--     ошибка: обхват груди — персональные данные, а страница публичная.
--     Свои мерки клиент и так видит в «Моих вещах», за входом.
--  3. Фотографии для паспорта загружаются заново, а не берутся из заказа.
--     Фото из заказа лежат в закрытой корзине и присылались мастеру, а не
--     миру. Публикация своей вещи должна быть отдельным осознанным
--     действием, а не следствием того, что заказ закрыт.

-- ———————————————————————————————————————————————————————————————
-- 1. Сам паспорт
-- ———————————————————————————————————————————————————————————————
create table if not exists item_passports (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,

  -- Что за вещь: «Шерстяное пальто», «Свадебное платье»
  title text not null,
  -- Из чего сшито: «шерсть 80%, кашемир 20%»
  fabric text,
  -- Как ухаживать: «стирка 30°, не отжимать, гладить через марлю»
  care text,
  -- Что клиент хочет добавить от себя
  note text,

  -- Фотографии для паспорта: открытая корзина, загружает клиент
  photos text[] not null default '{}',

  /*
   * Ссылка для показа. Пусто — паспорт видят только двое участников заказа.
   *
   * Случайный токен, а не id: по id паспорта можно было бы перебирать чужие,
   * а угадать случайный uuid нельзя. Публикация — действие клиента, и снять
   * её он может тем же движением, обнулив токен.
   */
  public_token uuid,

  created_at timestamptz not null default now(),
  updated_at timestamptz,

  -- Один паспорт на заказ
  unique (order_id)
);

comment on table item_passports is
  'Страница сшитой вещи. Не показывает заказ: только то, что клиент сам положил';
comment on column item_passports.public_token is
  'Ссылка для показа. Пусто — видят только участники заказа';

create index if not exists item_passports_token_idx
  on item_passports (public_token) where public_token is not null;

-- ———————————————————————————————————————————————————————————————
-- 2. Права доступа
-- ———————————————————————————————————————————————————————————————
alter table item_passports enable row level security;

/*
 * Читают: участники заказа всегда, остальные — только опубликованный.
 *
 * Опубликованный паспорт может прочитать любой, включая гостя. Это и значит
 * «поделиться»: ссылку пересылают в мессенджере, и получатель не входит в
 * приложение. Личного в такой строке нет — имени клиента, цены и мерок
 * здесь просто не хранится, а не «скрыто на экране».
 */
drop policy if exists item_passports_select on item_passports;
create policy item_passports_select on item_passports for select
  using (
    public_token is not null
    or exists (
      select 1 from orders o
       where o.id = item_passports.order_id
         and (auth.uid() = o.client_id or auth.uid() = o.master_id)
    )
  );

-- Заводит и меняет только клиент: вещь его, и решать, что о ней рассказать,
-- тоже ему. Мастер видит паспорт, но не правит — иначе он мог бы опубликовать
-- вещь клиента без спроса
drop policy if exists item_passports_insert on item_passports;
create policy item_passports_insert on item_passports for insert
  with check (
    exists (
      select 1 from orders o
       where o.id = item_passports.order_id
         and auth.uid() = o.client_id
         and o.status = 'completed'
    )
  );

drop policy if exists item_passports_update on item_passports;
create policy item_passports_update on item_passports for update
  using (
    exists (
      select 1 from orders o
       where o.id = item_passports.order_id
         and auth.uid() = o.client_id
    )
  );

drop policy if exists item_passports_delete on item_passports;
create policy item_passports_delete on item_passports for delete
  using (
    exists (
      select 1 from orders o
       where o.id = item_passports.order_id
         and auth.uid() = o.client_id
    )
  );

-- ———————————————————————————————————————————————————————————————
-- 3. Открытая корзина для фотографий паспорта
-- ———————————————————————————————————————————————————————————————
-- Отдельная от order-photos по той же причине, что и у отзывов: там чужие
-- вещи в работе и переписка, и открывать её нельзя. Здесь — то, что клиент
-- сам решил показать.
insert into storage.buckets (id, name, public)
values ('passport-photos', 'passport-photos', true)
on conflict (id) do update set public = true;

drop policy if exists passport_photos_read on storage.objects;
create policy passport_photos_read on storage.objects for select
  using (bucket_id = 'passport-photos');

-- Пишет вошедший и только в свою папку: путь начинается с его id
drop policy if exists passport_photos_write on storage.objects;
create policy passport_photos_write on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'passport-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists passport_photos_delete on storage.objects;
create policy passport_photos_delete on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'passport-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

-- ———————————————————————————————————————————————————————————————
-- 4. Кто мастер — без обращения к заказу
-- ———————————————————————————————————————————————————————————————
-- Паспорт ведёт на карточку мастера, а гость не имеет права читать заказ,
-- чтобы узнать его id. Дублируем master_id в самой записи: одно поле вместо
-- дырки в правах доступа к заказам.
alter table item_passports add column if not exists master_id uuid references profiles(id);

comment on column item_passports.master_id is
  'Мастер, сшивший вещь. Копия из заказа: гостю нужно имя мастера, а читать заказ он не вправе';
