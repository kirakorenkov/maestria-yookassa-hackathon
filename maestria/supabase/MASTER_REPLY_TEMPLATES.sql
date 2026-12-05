-- Заготовки ответов мастера.
--
-- Зачем. Мастер отвечает одно и то же по двадцать раз в неделю:
-- «пришлите фото изделия целиком», «сроки от двух недель», «ткань ваша
-- или моя?». Каждый раз он набирает это заново с телефона, и чем чаще
-- набирает, тем короче и суше становится ответ — а первое сообщение
-- решает, останется человек или уйдёт к следующему мастеру.
--
-- Заготовки ЛИЧНЫЕ: это его слова и его манера, а не шаблоны площадки.
-- Клиент их не видит и не узнаёт о них — он видит обычное сообщение.
-- Правило доступа ниже пускает к строке только автора.
--
-- Экран без этой таблицы работает: пока её не применили, запрос вернёт
-- ошибку, приложение молча спрячет ряд заготовок, а переписка останется
-- как была.

create table if not exists master_reply_templates (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null references profiles(id) on delete cascade,
  -- Текст, который подставится в строку ответа. Не отправляется сам:
  -- мастер почти всегда дописывает имя или деталь
  text text not null,
  created_at timestamptz not null default now()
);

-- Ищем всегда по одному мастеру и показываем в порядке добавления
create index if not exists master_reply_templates_by_master
  on master_reply_templates (master_id, created_at);

alter table master_reply_templates enable row level security;

-- Новый Supabase выдаёт доступ явно. Остальные строки скрывает политика ниже.
grant select, insert, update, delete on public.master_reply_templates to authenticated;

-- Читать и писать может только автор. Одна политика на все действия:
-- правило одно и то же, а разнесённое по четырём оно разъезжается при
-- первой же правке.
drop policy if exists "own reply templates" on master_reply_templates;
create policy "own reply templates" on master_reply_templates
  for all
  using (auth.uid() = master_id)
  with check (auth.uid() = master_id);
