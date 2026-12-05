-- Пустой проект: применять после основы заказов, перед REVIEW_REPLIES.sql.
begin;

create table if not exists public.reviews (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null unique references public.orders(id) on delete cascade,
  client_id uuid not null references public.profiles(id) on delete cascade,
  master_id uuid not null references public.profiles(id) on delete cascade,
  rating integer not null check (rating between 1 and 5),
  text text not null default '',
  photo_urls text[] not null default '{}',
  author_name text not null,
  created_at timestamptz not null default now()
);
create index if not exists reviews_master_created_idx on public.reviews (master_id, created_at desc);
create index if not exists reviews_client_idx on public.reviews (client_id);
create index if not exists reviews_recent_idx on public.reviews (created_at desc);

alter table public.reviews enable row level security;
revoke all on public.reviews from public, anon, authenticated;
grant select on public.reviews to anon, authenticated;
grant insert (order_id, client_id, master_id, rating, text, photo_urls)
  on public.reviews to authenticated;

drop policy if exists reviews_read on public.reviews;
create policy reviews_read on public.reviews for select to anon, authenticated using (
  (select auth.uid()) in (client_id, master_id)
  or exists (
    select 1 from public.master_profiles m join public.profiles p on p.id = m.id
    where m.id = reviews.master_id and p.role = 'master'
      and (not m.needs_documents or m.documents_verified_at is not null)
  )
);

drop policy if exists reviews_client_insert on public.reviews;
create policy reviews_client_insert on public.reviews for insert to authenticated with check (
  client_id = (select auth.uid()) and exists (
    select 1 from public.orders o where o.id = reviews.order_id
      and o.client_id = reviews.client_id and o.master_id = reviews.master_id and o.status = 'completed'
  )
);

-- Имя подписывает сама база. Чтобы показать его рядом с отзывом, открывать
-- профиль автора целиком не нужно.
create or replace function maestria_private.set_review_author()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  select p.full_name into new.author_name from public.profiles p where p.id = new.client_id;
  return new;
end;
$$;
revoke all on function maestria_private.set_review_author() from public, anon, authenticated;
drop trigger if exists set_review_author on public.reviews;
create trigger set_review_author before insert on public.reviews
  for each row execute function maestria_private.set_review_author();

-- На карточке показывается средняя оценка. Один мастер может получить
-- несколько отзывов одновременно, поэтому их итог записывается по очереди.
create or replace function maestria_private.update_master_reviews()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  reviewed_master uuid;
begin
  reviewed_master := case when tg_op = 'DELETE' then old.master_id else new.master_id end;
  perform 1 from public.master_profiles where id = reviewed_master for no key update;
  update public.master_profiles m
  set rating = coalesce(r.rating, 0), reviews_count = r.review_count
  from (select avg(rating) as rating, count(*) as review_count
        from public.reviews where master_id = reviewed_master) r
  where m.id = reviewed_master;

  if tg_op = 'INSERT' then
    insert into public.notifications (user_id, type, order_id, title, body)
    values (new.master_id, 'new_review', new.order_id, 'Новый отзыв',
      'Клиент оставил отзыв о выполненном заказе.');
  end if;
  return null;
end;
$$;
revoke all on function maestria_private.update_master_reviews() from public, anon, authenticated;
drop trigger if exists update_master_reviews on public.reviews;
create trigger update_master_reviews after insert or delete on public.reviews
  for each row execute function maestria_private.update_master_reviews();

-- Уровень в карточке — результат выполненных заказов. Проверка документов
-- остаётся отдельной отметкой и от количества заказов не зависит.
create or replace function maestria_private.update_master_level()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  order_master uuid;
  completed_count bigint;
begin
  if tg_op = 'UPDATE' then
    if (new.status = 'completed') = (old.status = 'completed') then
      return null;
    end if;
    order_master := new.master_id;
  else
    if old.status <> 'completed' then
      return null;
    end if;
    order_master := old.master_id;
  end if;

  perform 1 from public.master_profiles where id = order_master for no key update;
  select count(*) into completed_count
  from public.orders where master_id = order_master and status = 'completed';
  update public.master_profiles set verification_level = case
    when completed_count >= 10 then 'maestro'
    when completed_count >= 3 then 'verified'
    else 'beginner' end
  where id = order_master;
  return null;
end;
$$;
revoke all on function maestria_private.update_master_level() from public, anon, authenticated;
drop trigger if exists update_master_level on public.orders;
create trigger update_master_level after update of status or delete on public.orders
  for each row execute function maestria_private.update_master_level();

commit;
