-- Пустой проект: применять после файлов для смет, ткани, этапов и запросов.
begin;

revoke insert, update, delete on public.order_requests, public.order_estimate_items, public.order_agreed_estimates
  from public, anon, authenticated;
grant select on public.order_requests, public.order_estimate_items, public.order_agreed_estimates,
  public.fabric_estimates, public.order_price_changes, public.order_stages to authenticated;

grant insert (order_id, stage, note, photo_urls), update (order_id, stage, note, photo_urls), delete
  on public.order_stages to authenticated;
grant insert (order_id, author_id, old_price, new_price, reason, comment)
  on public.order_price_changes to authenticated;
grant insert (order_id, garment, fabric_width, meters, master_meters, confirmed_at, note),
  update (order_id, garment, fabric_width, meters, master_meters, confirmed_at, note)
  on public.fabric_estimates to authenticated;

-- Запрос на нескольких адресатов должен появиться весь сразу. Клиент
-- не может привязать посторонний заказ или изменить выбранного мастера через API.
create unique index if not exists orders_request_master_unique
  on public.orders (request_id, master_id) where request_id is not null;

create or replace function public.create_order_request(
  p_master_ids uuid[], p_description text, p_photo_urls text[], p_attachments jsonb
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  client uuid := auth.uid();
  request_id uuid;
begin
  if client is null or coalesce(cardinality(p_master_ids), 0) not between 1 and 5 then
    raise exception 'Выберите от одного до пяти мастеров' using errcode = '22023';
  end if;
  if exists (
    select 1 from unnest(p_master_ids) as masters(master_id)
    where not coalesce(maestria_private.can_create_order(client, masters.master_id, null), false)
  ) then
    raise exception 'Один из мастеров пока не может принять заявку' using errcode = '42501';
  end if;

  insert into public.order_requests (client_id, description, photo_urls, attachments)
  values (client, p_description, p_photo_urls, p_attachments) returning id into request_id;

  insert into public.orders (client_id, master_id, description, photo_urls, attachments, request_id)
  select client, masters.master_id, p_description, p_photo_urls, p_attachments, request_id
  from unnest(p_master_ids) as masters(master_id);
  return request_id;
end;
$$;

create or replace function public.choose_order_master(p_request_id uuid, p_order_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  request public.order_requests%rowtype;
begin
  select * into request from public.order_requests r
  where r.id = p_request_id and r.client_id = auth.uid() for update;
  if not found then
    raise exception 'Запрос недоступен' using errcode = '42501';
  end if;
  if request.chosen_order_id = p_order_id then
    return;
  end if;
  if request.closed_at is not null then
    raise exception 'Мастер уже выбран' using errcode = '22023';
  end if;
  perform 1 from public.orders o where o.id = p_order_id and o.request_id = p_request_id
    and o.client_id = request.client_id and o.price is not null
    and o.status in ('pending', 'accepted', 'in_progress') for update;
  if not found then
    raise exception 'Эту заявку нельзя выбрать' using errcode = '42501';
  end if;

  with cancelled as (
    update public.orders o set status = 'cancelled'
    where o.request_id = p_request_id and o.client_id = request.client_id
      and o.id <> p_order_id and o.status in ('pending', 'accepted', 'in_progress')
    returning o.master_id, o.id, o.number
  )
  insert into public.notifications (user_id, type, order_id, title, body)
  select c.master_id, 'order_status', c.id, 'Заказ отменён',
    'Клиент выбрал другого мастера по заявке №' || c.number || '.'
  from cancelled c;

  update public.order_requests set chosen_order_id = p_order_id, closed_at = now()
  where id = p_request_id;
end;
$$;

-- Сохраняем смету целиком и считаем окончательную сумму один раз. Иначе
-- вставка строк на время завышала сумму и сбрасывала согласие клиента.
create or replace function public.replace_order_estimate(p_order_id uuid, p_items jsonb)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  total bigint;
begin
  perform 1 from public.orders o where o.id = p_order_id and o.master_id = auth.uid() for update;
  if not found then
    raise exception 'Заказ недоступен' using errcode = '42501';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' then
    raise exception 'Нужен список строк сметы' using errcode = '22023';
  end if;

  perform set_config('maestria.replacing_estimate', 'on', true);
  delete from public.order_estimate_items where order_id = p_order_id;
  insert into public.order_estimate_items (order_id, kind, title, amount, sort)
  select p_order_id, i.kind, i.title, i.amount, i.sort
  from jsonb_to_recordset(p_items) as i(kind text, title text, amount integer, sort integer);
  perform set_config('maestria.replacing_estimate', 'off', true);

  select coalesce(sum(amount), 0) into total
  from public.order_estimate_items where order_id = p_order_id;
  if total > 0 then
    update public.orders set price = total, price_accepted = null, updated_at = now()
    where id = p_order_id and price is distinct from total;
  end if;
end;
$$;

revoke all on function public.create_order_request(uuid[], text, text[], jsonb),
  public.choose_order_master(uuid, uuid), public.replace_order_estimate(uuid, jsonb)
  from public, anon, authenticated;
grant execute on function public.create_order_request(uuid[], text, text[], jsonb),
  public.choose_order_master(uuid, uuid), public.replace_order_estimate(uuid, jsonb) to authenticated;

-- Клиент присылает исходный расчёт и может снять прежнее подтверждение
-- при пересчёте. Подтвердить расчёт и написать примечание может только мастер.
create or replace function maestria_private.guard_fabric_estimate()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
declare
  order_row public.orders%rowtype;
begin
  if current_user <> 'authenticated' then
    return new;
  end if;
  select * into order_row from public.orders o where o.id = new.order_id;
  if not found then
    raise exception 'Заказ недоступен' using errcode = '42501';
  end if;
  if tg_op = 'UPDATE' and new.order_id is distinct from old.order_id then
    raise exception 'Нельзя перенести расчёт в другой заказ' using errcode = '42501';
  end if;
  if auth.uid() = order_row.client_id then
    if new.master_meters is not null or new.confirmed_at is not null or new.note is not null then
      raise exception 'Расчёт подтверждает мастер' using errcode = '42501';
    end if;
  elsif auth.uid() = order_row.master_id then
    if tg_op = 'INSERT' or new.garment is distinct from old.garment
       or new.fabric_width is distinct from old.fabric_width or new.meters is distinct from old.meters then
      raise exception 'Исходный расчёт сохраняет клиент' using errcode = '42501';
    end if;
  else
    raise exception 'Заказ недоступен' using errcode = '42501';
  end if;
  return new;
end;
$$;
revoke all on function maestria_private.guard_fabric_estimate() from public, anon, authenticated;
drop trigger if exists guard_fabric_estimate on public.fabric_estimates;
create trigger guard_fabric_estimate before insert or update on public.fabric_estimates
  for each row execute function maestria_private.guard_fabric_estimate();

alter table public.master_profiles alter column free_from set default (date_trunc('week', now())::date);
revoke all on function public.refresh_master_free_from(uuid) from public, anon, authenticated;

commit;
