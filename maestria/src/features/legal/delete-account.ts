import { markDeliberateSignOut, supabase } from '@/lib/supabase';

export type DeleteResult =
  | { ok: true }
  | { ok: false; reason: 'active_orders'; count: number }
  | { ok: false; reason: 'error'; message: string };

/**
 * Удаление своего аккаунта — право отозвать согласие по 152-ФЗ.
 *
 * Всю работу делает функция в базе: клиентское приложение не имеет права
 * удалять запись из auth.users, а везти админский ключ в приложение нельзя.
 * Кого удалять, функция берёт из сессии, а не из параметра — подделать нельзя.
 */
export async function deleteMyAccount(): Promise<DeleteResult> {
  const { error } = await supabase.rpc('delete_my_account');

  if (!error) return { ok: true };

  // Функция отказала из-за незакрытых заказов и передала их число в сообщении
  const active = /active_orders:(\d+)/.exec(error.message);
  if (active) return { ok: false, reason: 'active_orders', count: Number(active[1]) };

  return { ok: false, reason: 'error', message: error.message };
}

/**
 * Выход после удаления аккаунта.
 *
 * Обычный signOut идёт на сервер, а там пользователя уже нет — запрос может
 * ответить ошибкой, и локальная сессия останется. Человек застрянет в
 * приложении под удалённым аккаунтом. Поэтому выходим локально: чистим
 * сохранённую сессию, ничего не спрашивая у сервера.
 */
export async function signOutAfterDelete(): Promise<void> {
  try {
    markDeliberateSignOut();
    await supabase.auth.signOut({ scope: 'local' });
  } catch {
    // Даже если чистка не удалась, сессия всё равно недействительна:
    // любой запрос с ней вернёт ошибку, и приложение уведёт на витрину
  }
}

/** «1 заказ / 2 заказа / 5 заказов» */
export function pluralOrders(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'заказ';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'заказа';
  return 'заказов';
}
