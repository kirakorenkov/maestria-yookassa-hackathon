-- Только журнал попыток тестового магазина. Здесь нет балансов, статусов
-- заказов или записей о боевых деньгах. Уникальный заказ не даёт отправить
-- второй create_payment, если две вкладки нажали кнопку одновременно.
create table if not exists public.demo_yookassa_attempts (
  order_id uuid primary key references public.orders(id),
  agreed_estimate_id uuid not null references public.order_agreed_estimates(id),
  payment_id text unique,
  created_at timestamptz not null default now()
);

alter table public.demo_yookassa_attempts enable row level security;
revoke all on table public.demo_yookassa_attempts from public, anon, authenticated;
grant select, insert, update on table public.demo_yookassa_attempts to service_role;
