-- ———————————————————————————————————————————————————————————————
-- Проверка документов мастера
-- ———————————————————————————————————————————————————————————————
--
-- Макет: design/Verification.dc.html.
--
-- Мастер выбирает, кто он (самозанятый, ИП, ателье, частный мастер),
-- самозанятые, ИП и ателье вводят ИНН — функция check-inn сверяет его с
-- налоговой, — и все присылают разворот паспорта и живое селфи с
-- паспортом и жестом. Модератор сверяет имя в реестре с паспортом и лицо
-- с селфи. После одобрения мастер появляется в каталоге.
--
-- Правило «в каталоге только проверенные» — для НОВЫХ мастеров. Те, что
-- уже есть, остаются как были (решение владельцев: они тестовые).
--
-- Файл можно применять повторно.

-- ———————————————————————————————————————————————————————————————
-- 1. Отметка в карточке мастера
-- ———————————————————————————————————————————————————————————————
--
-- needs_documents: нужна ли проверка, чтобы попасть в каталог. Колонка
-- добавляется со значением false — так все уже существующие карточки её
-- не требуют, — а потом значение по умолчанию меняется на true: каждая
-- новая карточка требует.

alter table public.master_profiles
  add column if not exists needs_documents boolean not null default false;
alter table public.master_profiles
  alter column needs_documents set default true;

alter table public.master_profiles
  add column if not exists documents_kind text,
  add column if not exists documents_verified_at timestamptz;

alter table public.master_profiles drop constraint if exists master_profiles_documents_kind_check;
alter table public.master_profiles
  add constraint master_profiles_documents_kind_check
  check (documents_kind is null or documents_kind in ('self_employed', 'ip', 'ooo', 'private'));

-- ———————————————————————————————————————————————————————————————
-- 2. Отметку ставит только модератор
-- ———————————————————————————————————————————————————————————————
--
-- Карточку мастер правит сам (цены, что шьёт), и без этой защиты вместе с
-- ценой он дописал бы себе «проверен». Триггер возвращает три колонки к
-- прежним значениям, если правит не админ. При создании карточки — ставит
-- «нужна проверка», что бы ни прислали.
--
-- auth.uid() пуст у запросов из SQL Editor и от сервисного ключа — это
-- владельцы базы, им можно.

create or replace function public.guard_master_documents()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;

  if tg_op = 'INSERT' then
    new.needs_documents := true;
    new.documents_kind := null;
    new.documents_verified_at := null;
  else
    new.needs_documents := old.needs_documents;
    new.documents_kind := old.documents_kind;
    new.documents_verified_at := old.documents_verified_at;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_master_documents on public.master_profiles;
create trigger guard_master_documents
  before insert or update on public.master_profiles
  for each row execute function public.guard_master_documents();

-- ———————————————————————————————————————————————————————————————
-- 3. Заявки на проверку
-- ———————————————————————————————————————————————————————————————

create table if not exists public.master_verifications (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null references auth.users (id) on delete cascade,
  kind text not null check (kind in ('self_employed', 'ip', 'ooo', 'private')),
  inn text,
  -- Какой жест приложение попросило показать на селфи — модератор сверяет
  gesture text not null,
  passport_path text,
  selfie_path text,
  -- Когда сняты фото и сняты ли камерой сейчас, а не взяты готовым файлом:
  -- в браузере на компьютере сайт не может запретить выбрать файл, и
  -- модератору нужно это видеть
  passport_taken_at timestamptz,
  selfie_taken_at timestamptz,
  from_camera boolean not null default false,
  status text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  reject_reason text,
  created_at timestamptz not null default now(),
  decided_at timestamptz
);

create index if not exists master_verifications_master_idx
  on public.master_verifications (master_id, created_at desc);
create index if not exists master_verifications_pending_idx
  on public.master_verifications (created_at) where status = 'pending';

alter table public.master_verifications enable row level security;
-- В новых проектах доступ через API выдаётся явно, а строки защищают политики ниже.
grant select, insert on public.master_verifications to authenticated;

-- Читают: сам мастер — свои заявки (чтобы видеть статус и причину отказа),
-- админ — все
drop policy if exists master_verifications_read on public.master_verifications;
create policy master_verifications_read on public.master_verifications for select
  to authenticated
  using (master_id = auth.uid() or public.is_admin());

-- Создаёт мастер — только свою и только «на проверке». Решение в заявку
-- он записать не может: обновлять заявки нельзя никому, кроме функции
-- решения ниже
drop policy if exists master_verifications_insert on public.master_verifications;
create policy master_verifications_insert on public.master_verifications for insert
  to authenticated
  with check (
    master_id = auth.uid()
    and status = 'pending'
    and reject_reason is null
    and decided_at is null
  );

-- ———————————————————————————————————————————————————————————————
-- 4. Результат проверки ИНН
-- ———————————————————————————————————————————————————————————————
--
-- Пишет его только функция check-inn (сервисным ключом), а не приложение.
-- Иначе мастер отправил бы в заявку любое имя «из реестра» — ровно то имя,
-- что стоит у него в паспорте. Модератор видит этот ответ налоговой рядом
-- с фото.

create table if not exists public.inn_checks (
  user_id uuid not null references auth.users (id) on delete cascade,
  inn text not null,
  kind text not null,
  -- Ответ налоговой: найден ли, имя, статус, ОГРН, дата регистрации
  result jsonb not null,
  checked_at timestamptz not null default now(),
  primary key (user_id, inn)
);

alter table public.inn_checks enable row level security;
grant select on public.inn_checks to authenticated;
grant select, insert, update on public.inn_checks to service_role;

drop policy if exists inn_checks_read on public.inn_checks;
create policy inn_checks_read on public.inn_checks for select
  to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- ———————————————————————————————————————————————————————————————
-- 5. Закрытая корзина для фото документов
-- ———————————————————————————————————————————————————————————————
--
-- Паспорт — самое чувствительное, что у нас бывает. Читать фото может
-- только админ, даже сам мастер после загрузки их не видит. Кладёт мастер
-- в свою папку (путь начинается с его id). Удаляет админ после решения.

insert into storage.buckets (id, name, public)
values ('master-documents', 'master-documents', false)
on conflict (id) do update set public = false;

drop policy if exists master_documents_write on storage.objects;
create policy master_documents_write on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'master-documents'
    and (storage.foldername(name))[1] = auth.uid()::text
  );

drop policy if exists master_documents_read on storage.objects;
create policy master_documents_read on storage.objects for select
  to authenticated
  using (bucket_id = 'master-documents' and public.is_admin());

drop policy if exists master_documents_delete on storage.objects;
create policy master_documents_delete on storage.objects for delete
  to authenticated
  using (bucket_id = 'master-documents' and public.is_admin());

-- ———————————————————————————————————————————————————————————————
-- 6. Решение модератора
-- ———————————————————————————————————————————————————————————————
--
-- Одной функцией, а не двумя запросами из приложения: заявка и карточка
-- мастера меняются вместе или никак. Отметку в карточке ставит только она
-- (см. защиту выше — админу триггер разрешает).
--
-- Пути к фото функция стирает из заявки: сами файлы удаляет приложение
-- модератора сразу после ответа, а в заявке не должно остаться ссылок на
-- документы, которых уже нет.

create or replace function public.decide_master_verification(
  p_id uuid,
  p_approve boolean,
  p_reason text default null
)
returns table (master_id uuid, passport_path text, selfie_path text)
language plpgsql
security definer
set search_path to 'public'
as $$
#variable_conflict use_column
declare
  v public.master_verifications%rowtype;
begin
  if not public.is_admin() then
    raise exception 'Решать может только модератор';
  end if;

  select * into v from public.master_verifications where id = p_id for update;
  if not found then
    raise exception 'Заявка не найдена';
  end if;
  if v.status <> 'pending' then
    raise exception 'По этой заявке уже есть решение';
  end if;

  update public.master_verifications
     set status = case when p_approve then 'approved' else 'rejected' end,
         reject_reason = case when p_approve then null else p_reason end,
         decided_at = now(),
         passport_path = null,
         selfie_path = null
   where id = p_id;

  if p_approve then
    update public.master_profiles
       set documents_kind = v.kind,
           documents_verified_at = now()
     where id = v.master_id;
  end if;

  -- Сказать мастеру о решении. Уведомление пишет база: приложению писать
  -- уведомления другим людям запрещено (иначе это дверь для спама). Тип
  -- «order_status» без заказа и заголовок «Документы…» — по ним приложение
  -- ведёт на экран проверки. Во внутреннем блоке: если уведомление почему-то
  -- не запишется, решение модератора от этого откатываться не должно.
  begin
    insert into public.notifications (user_id, type, order_id, title, body)
    values (
      v.master_id,
      'order_status',
      null,
      case when p_approve then 'Документы проверены' else 'Документы не прошли проверку' end,
      case when p_approve
        then 'Ваша карточка теперь видна клиентам в каталоге.'
        else coalesce(p_reason, 'Посмотрите причину') || '. Переснимите фото — это займёт пару минут.'
      end
    );
  exception when others then
    null;
  end;

  return query select v.master_id, v.passport_path, v.selfie_path;
end;
$$;

revoke all on function public.decide_master_verification(uuid, boolean, text) from public;
revoke all on function public.decide_master_verification(uuid, boolean, text) from anon;
grant execute on function public.decide_master_verification(uuid, boolean, text) to authenticated;
