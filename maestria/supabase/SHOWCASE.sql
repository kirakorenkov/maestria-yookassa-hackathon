-- ———————————————————————————————————————————————————————————————
-- «Сшито недавно»: клиент разрешает показать свою вещь
-- ———————————————————————————————————————————————————————————————
--
-- Зачем.
--
-- У половины мастеров портфолио пустое, а каталог теперь показывает три
-- работы в карточке — пустая карточка не отвечает на главный вопрос «как он
-- шьёт». При этом фотографии есть: их выложил клиент, когда заводил бирку
-- вещи или оставлял отзыв. Лежат они в его личном разделе и не видны никому.
--
-- Просто взять их нельзя. Это чужие фотографии: на них бывает сам человек,
-- его квартира, его дети. Поэтому разрешение спрашивается явно, и даёт его
-- тот, кому фото принадлежит, — клиент.
--
-- Что получается на выходе, кроме портфолио: лента «сшито недавно» на
-- витрине. Портфолио говорит «я так умею», лента — «вот это сшили в прошлый
-- вторник, вот кто». Для страницы, которую находят из поиска, второе
-- убедительнее любого текста.
--
-- Устройство.
--
-- Отдельная таблица, а не колонка `is_public` в бирке. Разрешение — это
-- поступок клиента с датой, и его можно отозвать; а бирка принадлежит заказу
-- и живёт своей жизнью. Смешивать «что за вещь» и «кому её можно показывать»
-- значит потерять второе при любой правке первого.

create table if not exists public.showcase_items (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders (id) on delete cascade,
  -- Кто разрешил и кого показываем. Дублируем сюда из заказа, чтобы витрина
  -- не читала заказы: гостю доступ к ним закрыт, и правильно.
  --
  -- Ссылаемся на `profiles`, а не на `auth.users`, хотя человек один и тот же.
  -- Ленте нужно имя мастера рядом с фотографией, а имя лежит в `profiles`;
  -- подтянуть его одним запросом можно только по внешнему ключу, ведущему
  -- прямо туда. Со ссылкой на `auth.users` такого ключа нет, и витрина
  -- отвечала ошибкой вместо списка. Остальные таблицы связаны так же.
  client_id uuid not null references public.profiles (id) on delete cascade,
  master_id uuid not null references public.profiles (id) on delete cascade,
  -- Что именно показываем: снимок на момент разрешения, а не ссылка на бирку.
  -- Клиент может позже отредактировать бирку или удалить фото — витрина от
  -- этого не должна меняться задним числом.
  photos text[] not null default '{}',
  title text not null default '',
  -- Мастер решает сам, брать ли вещь в своё портфолио: разрешение клиента
  -- не обязывает его показывать то, чем он недоволен.
  taken_by_master boolean not null default false,
  created_at timestamptz not null default now(),
  -- Одна вещь — одно разрешение
  unique (order_id)
);

-- Если таблица уже создана с прежними ключами — переводим их на `profiles`.
-- `create table if not exists` выше такую таблицу не тронет, а витрина без
-- этого продолжит отвечать ошибкой. Для новой базы блок ничего не меняет.
alter table public.showcase_items
  drop constraint if exists showcase_items_client_id_fkey,
  drop constraint if exists showcase_items_master_id_fkey;

alter table public.showcase_items
  add constraint showcase_items_client_id_fkey
    foreign key (client_id) references public.profiles (id) on delete cascade,
  add constraint showcase_items_master_id_fkey
    foreign key (master_id) references public.profiles (id) on delete cascade;

create index if not exists showcase_master_idx
  on public.showcase_items (master_id, created_at desc);
create index if not exists showcase_recent_idx
  on public.showcase_items (created_at desc);

-- ———————————————————————————————————————————————————————————————
-- Доступ
-- ———————————————————————————————————————————————————————————————
--
-- Читать может кто угодно, включая гостя: в этом и смысл — вещь показывают
-- на витрине. В таблице нет ничего личного: фотографии вещи, название и два
-- идентификатора. Мерки, переписка и цена остаются в заказе, куда витрина
-- не заглядывает.
--
-- Создаёт и удаляет запись ТОЛЬКО клиент этого заказа. Мастер не может
-- разрешить показ за клиента — иначе разрешение перестало бы что-то значить.

alter table public.showcase_items enable row level security;
grant select on public.showcase_items to anon, authenticated;
grant insert (order_id, client_id, master_id, photos, title), update (taken_by_master), delete
  on public.showcase_items to authenticated;

drop policy if exists showcase_read on public.showcase_items;
create policy showcase_read on public.showcase_items
  for select to anon, authenticated using (
    (select auth.uid()) in (client_id, master_id)
    or exists (
      select 1 from public.master_profiles m join public.profiles p on p.id = m.id
      where m.id = showcase_items.master_id and p.role = 'master'
        and (not m.needs_documents or m.documents_verified_at is not null)
    )
  );

drop policy if exists showcase_insert on public.showcase_items;
create policy showcase_insert on public.showcase_items
  for insert with check (
    auth.uid() = client_id
    and exists (
      select 1 from public.orders o
       where o.id = order_id
         and o.client_id = auth.uid()
         and o.master_id = showcase_items.master_id
         and o.status = 'completed'
    )
  );

-- Отозвать разрешение может только тот, кто его дал. Без срока давности:
-- «я передумал» — достаточная причина, спрашивать её мы не будем.
drop policy if exists showcase_delete on public.showcase_items;
create policy showcase_delete on public.showcase_items
  for delete using (auth.uid() = client_id);

-- Единственное, что правит мастер, — берёт ли он вещь в портфолио.
-- Ни фотографии, ни название ему менять нельзя: это не его материал.
drop policy if exists showcase_master_update on public.showcase_items;
create policy showcase_master_update on public.showcase_items
  for update using (auth.uid() = master_id)
  with check (auth.uid() = master_id);

-- ———————————————————————————————————————————————————————————————
-- Мастер узнаёт о разрешении
-- ———————————————————————————————————————————————————————————————
--
-- Без уведомления фича мертва: мастер не проверяет раздел «а не разрешил ли
-- мне кто-нибудь показать вещь». Триггер зовёт его туда сам.

create or replace function public.notify_showcase_permission()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_number int;
begin
  select number into v_number from orders where id = new.order_id;

  -- Тип строго из того же набора, что у остальных уведомлений: колонка
  -- ограничена списком, и выдуманное значение («order») роняло вставку —
  -- а вместе с ней и само разрешение, ради которого всё затевалось.
  insert into notifications (user_id, type, order_id, title, body)
  values (
    new.master_id,
    'order_status',
    new.order_id,
    'Клиент разрешил показать вещь',
    'Заказ №' || coalesce(v_number::text, '') ||
    ': фотографии готовой вещи можно добавить в портфолио.'
  );

  return new;

-- Разрешение важнее уведомления о нём. Если оповестить мастера почему-то
-- не вышло, клиент не должен получать «не удалось сохранить»: он своё
-- действие сделал, а мастер увидит вещь в списке разрешений.
exception when others then
  return new;
end $function$;

drop trigger if exists trg_notify_showcase on public.showcase_items;
create trigger trg_notify_showcase
  after insert on public.showcase_items
  for each row execute function public.notify_showcase_permission();

-- ———————————————————————————————————————————————————————————————
-- Проверка после применения
-- ———————————————————————————————————————————————————————————————
-- 1. Гость видит ленту (выполнить в SQL Editor — он работает от админа,
--    поэтому честнее проверить из приложения, выйдя из аккаунта):
--    select count(*) from public.showcase_items;
--
-- 2. Чужое разрешение создать нельзя — должно вернуть ошибку прав:
--    insert into public.showcase_items (order_id, client_id, master_id)
--    values ('<чужой заказ>', '<чужой клиент>', '<мастер>');
--
-- 3. Уведомление приходит: после вставки строки у мастера в notifications
--    появляется «Клиент разрешил показать вещь».
