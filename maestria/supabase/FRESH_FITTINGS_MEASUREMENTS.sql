-- Пустой проект: применять после основы заказов и переписки.
begin;

create table if not exists public.client_measurements (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null unique references public.profiles(id) on delete cascade,
  height numeric check (height > 0),
  chest numeric check (chest > 0),
  waist numeric check (waist > 0),
  hips numeric check (hips > 0),
  shoulder_width numeric check (shoulder_width > 0),
  arm_length numeric check (arm_length > 0),
  leg_length numeric check (leg_length > 0),
  neck numeric check (neck > 0),
  notes text,
  updated_at timestamptz not null default now()
);
alter table public.client_measurements enable row level security;
revoke all on public.client_measurements from public, anon, authenticated;
grant select, insert (user_id, height, chest, waist, hips, shoulder_width, arm_length, leg_length, neck, notes, updated_at),
  update (user_id, height, chest, waist, hips, shoulder_width, arm_length, leg_length, neck, notes, updated_at)
  on public.client_measurements to authenticated;

drop policy if exists client_measurements_owner on public.client_measurements;
create policy client_measurements_owner on public.client_measurements
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create table if not exists public.fitting_slots (
  id uuid primary key default gen_random_uuid(),
  master_id uuid not null references public.profiles(id) on delete cascade,
  starts_at timestamptz not null,
  order_id uuid unique references public.orders(id) on delete cascade,
  client_id uuid references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  reminded_day_before_at timestamptz,
  reminded_morning_at timestamptz,
  unique (master_id, starts_at),
  check ((order_id is null) = (client_id is null))
);
create index if not exists fitting_slots_client_idx on public.fitting_slots (client_id);

alter table public.fitting_slots enable row level security;
revoke all on public.fitting_slots from public, anon, authenticated;
grant select, insert (master_id, starts_at), delete on public.fitting_slots to authenticated;

drop policy if exists fitting_slots_read on public.fitting_slots;
create policy fitting_slots_read on public.fitting_slots
  for select to authenticated using (
    (select auth.uid()) in (master_id, client_id)
    or (
      order_id is null and starts_at >= now() and exists (
        select 1 from public.orders o where o.master_id = fitting_slots.master_id
          and o.client_id = (select auth.uid())
          and o.status in ('accepted', 'in_progress') and o.fitting_invited
      )
    )
  );

drop policy if exists fitting_slots_master_create on public.fitting_slots;
create policy fitting_slots_master_create on public.fitting_slots
  for insert to authenticated with check (
    master_id = (select auth.uid()) and starts_at >= now() and exists (
      select 1 from public.profiles p where p.id = fitting_slots.master_id and p.role = 'master'
    )
  );

drop policy if exists fitting_slots_master_delete on public.fitting_slots;
create policy fitting_slots_master_delete on public.fitting_slots
  for delete to authenticated using (master_id = (select auth.uid()) and order_id is null);

-- Бронь и перенос записываются вместе. Блокировки стоят в одном порядке:
-- сначала заказ, затем окна по id. Если новое окно занято, прежнее остаётся.
create or replace function public.schedule_fitting(
  p_order_id uuid, p_slot_id uuid, p_previous_slot_id uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  booking_order public.orders%rowtype;
  current_slot uuid;
begin
  select * into booking_order from public.orders o
  where o.id = p_order_id and o.client_id = auth.uid()
    and o.status in ('accepted', 'in_progress') and o.fitting_invited
  for update;
  if not found then
    raise exception 'Запись на примерку недоступна' using errcode = '42501';
  end if;

  perform 1 from public.fitting_slots s
  where s.id = p_slot_id or s.order_id = p_order_id
  order by s.id for update;

  select id into current_slot from public.fitting_slots where order_id = p_order_id;
  if current_slot = p_slot_id then
    return;
  end if;
  if current_slot is distinct from p_previous_slot_id then
    raise exception 'Время примерки уже изменилось. Обновите страницу.' using errcode = '22023';
  end if;
  if not exists (
    select 1 from public.fitting_slots s where s.id = p_slot_id
      and s.master_id = booking_order.master_id and s.order_id is null and s.starts_at > now()
  ) then
    raise exception 'Это время уже недоступно. Выберите другое.' using errcode = '22023';
  end if;

  if current_slot is not null then
    update public.fitting_slots set order_id = null, client_id = null,
      reminded_day_before_at = null, reminded_morning_at = null where id = current_slot;
  end if;
  update public.fitting_slots set order_id = p_order_id, client_id = booking_order.client_id,
    reminded_day_before_at = null, reminded_morning_at = null where id = p_slot_id;
end;
$$;

create or replace function public.cancel_fitting_booking(p_slot_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.fitting_slots s set order_id = null, client_id = null,
    reminded_day_before_at = null, reminded_morning_at = null
  where s.id = p_slot_id and auth.uid() in (s.client_id, s.master_id);
  if not found then
    raise exception 'Запись на примерку недоступна' using errcode = '42501';
  end if;
end;
$$;

revoke all on function public.schedule_fitting(uuid, uuid, uuid), public.cancel_fitting_booking(uuid)
  from public, anon, authenticated;
grant execute on function public.schedule_fitting(uuid, uuid, uuid),
  public.cancel_fitting_booking(uuid) to authenticated;

commit;
