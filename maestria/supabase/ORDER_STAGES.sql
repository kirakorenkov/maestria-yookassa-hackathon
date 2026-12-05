-- Этапы работы и фото процесса.
--
-- Зачем. Между «принял» и «выполнен» у заказа проходят недели, и всё это
-- время статус один — «в работе». Для клиента это недели тишины и пик
-- тревоги: он пишет «как там?», мастер отвлекается от машинки, чтобы
-- ответить «шью». Отметка этапа занимает у мастера секунду и снимает
-- половину этих вопросов, а фото снимает вторую половину.

-- ———————————————————————————————————————————————————————————————
-- 1. Этап и его фотографии
-- ———————————————————————————————————————————————————————————————
create table if not exists order_stages (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references orders(id) on delete cascade,
  -- Этапы из списка, а не свободным текстом: клиент должен понимать
  -- подпись без объяснений мастера, а мы — рисовать одинаковую полосу
  -- прогресса у всех заказов
  stage text not null check (stage in ('cutting', 'sewing', 'fitting', 'finishing', 'ready')),
  -- Что именно сделано: «раскроил, жду ткань на подклад». Необязательно
  note text,
  photo_urls text[] not null default '{}',
  created_at timestamptz not null default now(),
  -- Один и тот же этап дважды не отмечают: вторая отметка — это правка первой
  unique (order_id, stage)
);

create index if not exists order_stages_order_idx on order_stages (order_id);

-- ———————————————————————————————————————————————————————————————
-- 2. Доступ: смотрят обе стороны заказа, отмечает только мастер
-- ———————————————————————————————————————————————————————————————
alter table order_stages enable row level security;

drop policy if exists order_stages_select on order_stages;
create policy order_stages_select on order_stages for select
  using (
    exists (
      select 1 from orders o
       where o.id = order_stages.order_id
         and (auth.uid() = o.client_id or auth.uid() = o.master_id)
    )
  );

drop policy if exists order_stages_insert on order_stages;
create policy order_stages_insert on order_stages for insert
  with check (
    exists (select 1 from orders o where o.id = order_stages.order_id and auth.uid() = o.master_id)
  );

drop policy if exists order_stages_update on order_stages;
create policy order_stages_update on order_stages for update
  using (
    exists (select 1 from orders o where o.id = order_stages.order_id and auth.uid() = o.master_id)
  );

drop policy if exists order_stages_delete on order_stages;
create policy order_stages_delete on order_stages for delete
  using (
    exists (select 1 from orders o where o.id = order_stages.order_id and auth.uid() = o.master_id)
  );

-- ———————————————————————————————————————————————————————————————
-- 3. Клиент узнаёт об этапе сам
-- ———————————————————————————————————————————————————————————————
-- Смысл всей затеи в том, чтобы клиент НЕ спрашивал. Значит, он должен
-- увидеть отметку, не заходя в приложение по своей воле.
create or replace function public.notify_stage_marked()
returns trigger
language plpgsql
security definer
set search_path to 'public'
as $function$
declare v_client uuid; v_number int; v_label text;
begin
  select o.client_id, o.number into v_client, v_number
    from orders o where o.id = new.order_id;

  if v_client is null then
    return new;
  end if;

  v_label := case new.stage
    when 'cutting'   then 'Раскрой'
    when 'sewing'    then 'Пошив'
    when 'fitting'   then 'Готово к примерке'
    when 'finishing' then 'Отделка'
    when 'ready'     then 'Готово'
    else new.stage
  end;

  insert into notifications (user_id, type, order_id, title, body)
  values (
    v_client,
    'order_status',
    new.order_id,
    'Заказ №' || v_number || ': ' || v_label,
    coalesce(nullif(new.note, ''), 'Мастер отметил новый этап работы')
  );

  return new;
end $function$;

drop trigger if exists trg_notify_stage_marked on order_stages;
create trigger trg_notify_stage_marked
  after insert on order_stages
  for each row execute function public.notify_stage_marked();

-- ———————————————————————————————————————————————————————————————
-- 4. Хранилище для фото процесса
-- ———————————————————————————————————————————————————————————————
-- Бакет закрытый: это чужая вещь в работе, показывать её посторонним
-- незачем. Ссылки приложение подписывает тем же хуком, что и фото заказов.
insert into storage.buckets (id, name, public)
values ('order-stages', 'order-stages', false)
on conflict (id) do update set public = false;

drop policy if exists order_stage_photos_read on storage.objects;
create policy order_stage_photos_read on storage.objects for select
  to authenticated
  using (
    bucket_id = 'order-stages' and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(objects.name))[1]
        and (
          o.master_id = (select auth.uid())
          or (
            o.client_id = (select auth.uid()) and exists (
              select 1 from public.order_stages s
              where s.order_id = o.id and objects.name = any(s.photo_urls)
            )
          )
        )
    )
  );

drop policy if exists order_stage_photos_write on storage.objects;
create policy order_stage_photos_write on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'order-stages' and exists (
      select 1 from public.orders o
      where o.id::text = (storage.foldername(objects.name))[1]
        and o.master_id = (select auth.uid())
    )
  );
