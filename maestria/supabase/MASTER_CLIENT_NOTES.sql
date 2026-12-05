-- Личная заметка мастера о клиенте.
--
-- Зачем она. Мастер держит в голове десятки мелочей, которых нет ни в
-- заявке, ни в мерках: «не звонить до 11», «просил рукав чуть длиннее»,
-- «в прошлый раз забрал только через неделю». Сейчас это живёт в его
-- собственной памяти и теряется между заказами — а нужно ровно в тот
-- момент, когда он открывает карточку клиента и решает, браться ли.
--
-- Заметка ЛИЧНАЯ. Клиент её не видит и не узнает о ней: правила доступа
-- ниже пускают к строке только её автора. Это не «отзыв о клиенте» и не
-- рейтинг — рейтингов людей мы не делаем; это записка мастера самому себе.
--
-- Экран без этой таблицы работает: если её ещё не применили, запрос
-- вернёт ошибку, приложение молча спрячет карточку заметки, а остальная
-- карточка клиента останется как была.

create table if not exists master_client_notes (
  master_id uuid not null references profiles(id) on delete cascade,
  client_id uuid not null references profiles(id) on delete cascade,
  text text not null default '',
  updated_at timestamptz not null default now(),
  -- Одна заметка на пару «мастер — клиент»: не история и не переписка,
  -- а одна записка, которую переписывают
  primary key (master_id, client_id)
);

alter table master_client_notes enable row level security;

-- Читать и писать может только автор. Отдельных политик на select/insert/
-- update/delete не пишем: правило одно и то же, и разнесённое по четырём
-- политикам оно разъезжается при первой же правке.
drop policy if exists "own notes" on master_client_notes;
create policy "own notes" on master_client_notes
  for all
  using (auth.uid() = master_id)
  with check (auth.uid() = master_id);

-- Время правки ставит база, а не приложение: часы на телефоне могут врать,
-- а «когда я это записал» — единственное, ради чего поле нужно.
create or replace function touch_master_client_note()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists master_client_notes_touch on master_client_notes;
create trigger master_client_notes_touch
  before update on master_client_notes
  for each row execute function touch_master_client_note();
