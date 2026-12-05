-- ———————————————————————————————————————————————————————————————
-- Прайс мастера: ремонт, подшив, подгонка
-- ———————————————————————————————————————————————————————————————
--
-- Зачем.
--
-- Площадка пока умеет одно: сшить вещь с нуля. Это редкая покупка — раз в
-- сезон, а то и в год. Между ними человек ходит к портному чаще: подшить
-- брюки, заменить молнию, ушить пиджак после спортзала. Этих денег площадка
-- не видит вовсе, а мастер как раз ими и живёт между большими заказами.
--
-- Заодно это решает проблему первого заказа. Отдать незнакомому человеку
-- 40 тысяч за пальто страшно; отдать 800 рублей за подшив — нет. Кто принёс
-- брюки и остался доволен, вернётся с пальто.
--
-- Почему отдельная таблица, а не поле в карточке.
--
-- У прайса своя жизнь: строки добавляются и исчезают, у каждой своя цена и
-- срок. Держать это списком в профиле значит переписывать весь профиль ради
-- одной цены — так уже терялся телефон, когда карточку сохраняли целиком.

create table if not exists public.master_services (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null references auth.users (id) on delete cascade,
  -- Что делает. Свободный текст, а не ссылка на справочник: справочник
  -- подсказывает типовое, но у портных есть работы, которых мы не предвидим
  title text not null,
  -- Цена «от»: точную мастер назовёт, увидев вещь. Обещать цифру заранее
  -- нельзя — молния молнии рознь, и в куртке она стоит не как в сумке
  price_from int not null check (price_from >= 0),
  -- За сколько дней сделает. Пусто — «зависит от загрузки»
  days int check (days is null or days > 0),
  note text,
  sort int not null default 0,
  created_at timestamptz not null default now()
);

create index if not exists master_services_master_idx
  on public.master_services (master_id, sort, created_at);

-- ———————————————————————————————————————————————————————————————
-- Доступ
-- ———————————————————————————————————————————————————————————————
--
-- Читают все, включая гостя: прайс — часть витрины, ради него и заходят.
-- Правит только сам мастер.

alter table public.master_services enable row level security;
grant select on public.master_services to anon, authenticated;
grant insert (master_id, title, price_from, days, note, sort),
  update (title, price_from, days, note, sort), delete on public.master_services to authenticated;

drop policy if exists master_services_read on public.master_services;
create policy master_services_read on public.master_services
  for select to anon, authenticated using (
    exists (
      select 1 from public.master_profiles m join public.profiles p on p.id = m.id
      where m.id = master_services.master_id and p.role = 'master'
        and (not m.needs_documents or m.documents_verified_at is not null)
    )
  );

drop policy if exists master_services_own on public.master_services;
create policy master_services_own on public.master_services
  for all
  using (auth.uid() = master_id)
  with check (auth.uid() = master_id);

-- ———————————————————————————————————————————————————————————————
-- Заказ по прайсу — обычная заявка
-- ———————————————————————————————————————————————————————————————
--
-- Отдельной сущности «заказ на ремонт» нет и не будет. Всё, что уже
-- построено вокруг заявки — переписка, смета, статусы, сроки, отзывы, —
-- работает и здесь. Разница только в описании, которое подставляется само:
-- «Подшив брюк». Заводить второй мир рядом ради одной строки значит удвоить
-- приложение и потом чинить его в двух местах.
--
-- Поэтому в orders ничего не добавляем.

-- ———————————————————————————————————————————————————————————————
-- Проверка после применения
-- ———————————————————————————————————————————————————————————————
-- 1. Свои строки пишутся и читаются:
--    insert into master_services (master_id, title, price_from, days)
--    values (auth.uid(), 'Подшив брюк', 800, 2);
--
-- 2. Чужие не пишутся — ожидается ошибка прав:
--    insert into master_services (master_id, title, price_from)
--    values ('<чужой id>', 'Тест', 100);
--
-- 3. Гость видит прайс: открыть страницу мастера, выйдя из аккаунта.
