-- Ответ мастера на отзыв.
--
-- Отзыв до сих пор был монологом: клиент высказался, мастер молчит. Хуже
-- всего это работает на единичной низкой оценке — она висит без объяснения и
-- читается как приговор. Ответ мастера виден всем наравне с самим отзывом,
-- поэтому спор превращается в разговор, который может прочитать следующий
-- клиент.
--
-- Один ответ на отзыв, без ветки переписки: обсуждать заказ есть где, а тут
-- нужна ровно одна реплика второй стороны.

-- 1. Поля ответа
alter table reviews add column if not exists master_reply text;
alter table reviews add column if not exists master_reply_at timestamptz;

-- 2. Дата ответа — факт, а не поле формы: её ставит база.
--
-- Если бы дату присылал клиент, мастер мог бы задним числом «ответить сразу»
-- на отзыв полугодовой давности. Заодно правка ответа обновляет дату — так
-- честнее: под ответом стоит время, когда написан этот текст, а не первый.
create or replace function set_master_reply_at()
returns trigger
language plpgsql
as $$
begin
  if new.master_reply is distinct from old.master_reply then
    new.master_reply_at := case when new.master_reply is null then null else now() end;
  end if;
  return new;
end;
$$;

drop trigger if exists reviews_master_reply_at on reviews;
create trigger reviews_master_reply_at
  before update on reviews
  for each row execute function set_master_reply_at();

-- 3. Доступ: мастер правит ответ на отзыв о себе — и только ответ.
--
-- Одной политики RLS здесь мало. Политика решает, какую СТРОКУ можно менять,
-- а не какие поля: с правом update на всю таблицу мастер переписал бы себе
-- rating на пятёрку. Поэтому право выдаётся на одну колонку (master_reply),
-- а master_reply_at всё равно ставит триггер.
alter table reviews enable row level security;

revoke update on reviews from authenticated;
grant update (master_reply) on reviews to authenticated;

drop policy if exists reviews_master_reply on reviews;
create policy reviews_master_reply on reviews
  for update to authenticated
  using (auth.uid() = master_id)
  with check (auth.uid() = master_id);
