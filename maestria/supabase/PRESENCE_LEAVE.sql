-- «Вышел — значит не в сети».
--
-- До сих пор присутствие считалось по одному лишь времени последнего
-- движения: отметился человек минуту назад — значит «в сети». Выход из
-- аккаунта при этом ничего не менял, и собеседник ещё пять минут видел
-- зелёную точку у того, кто уже ушёл. Это не мелочь: на «в сети» смотрят,
-- решая, ждать ответа сейчас или писать и закрывать приложение.
--
-- Лечится отдельным признаком: время говорит «когда был», признак — «здесь
-- ли сейчас». Одного времени мало, одного признака — тоже: приложение
-- закрывают крестиком, не выходя, и признак остался бы вечно правдивым.
-- Поэтому «в сети» = признак стоит И отметка свежая.

-- 1. Признак присутствия
alter table user_presence
  add column if not exists online boolean not null default true;

-- 2. Отметка «я здесь» — теперь ещё и поднимает признак.
--    Заменяем функцию целиком (create or replace), права не трогаем.
create or replace function touch_presence()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return; -- гость: отмечать нечего
  end if;

  insert into user_presence (user_id, last_seen_at, online)
  values (auth.uid(), now(), true)
  on conflict (user_id) do update set last_seen_at = now(), online = true;
end;
$$;

-- 3. Отметка «я ушёл» — при выходе из аккаунта.
--
-- Время последнего движения при этом НЕ подделывается: человек правда был
-- здесь только что, и «был минуту назад» — правда. Гасится только признак
-- «сейчас у экрана».
create or replace function leave_presence()
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null then
    return;
  end if;

  insert into user_presence (user_id, last_seen_at, online)
  values (auth.uid(), now(), false)
  on conflict (user_id) do update set last_seen_at = now(), online = false;
end;
$$;

-- Права как у соседней функции: вошедшим — да, гостям — нет
revoke all on function leave_presence() from public;
revoke all on function leave_presence() from anon;
grant execute on function leave_presence() to authenticated;
