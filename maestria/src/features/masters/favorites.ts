import { supabase } from '@/lib/supabase';
import { copySet, shareInFlight } from '@/lib/in-flight';

import { getMastersByIds } from './masters';
import { type MasterCard } from './types';

/**
 * Избранные мастера.
 *
 * Пошив выбирают не за вечер: человек находит двух-трёх подходящих и
 * возвращается к ним через неделю. Возвращаться было некуда — приходилось
 * вспоминать имя или заново перебирать каталог теми же фильтрами.
 *
 * Мастер о своих отметках не знает: список читает только владелец (см.
 * supabase/FAVORITES.sql). Это заметка для себя, а не заявка, и превращать
 * её в повод написать первым нельзя.
 */

/** Кого этот человек отметил — множеством, чтобы каталог красил сердечки. */
async function getFavoriteIdsOnce(clientId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('favorites')
    .select('master_id')
    .eq('client_id', clientId);

  if (error || !data) return new Set();
  return new Set((data as { master_id: string }[]).map((r) => r.master_id));
}
// Одновременные одинаковые вызовы — одним запросом (см. lib/in-flight)
export const getFavoriteIds = shareInFlight(getFavoriteIdsOnce, copySet);

/**
 * Избранные мастера целиком — для экрана списка.
 *
 * Два запроса, а не join: связка ссылается на пользователя (`auth.users`),
 * а карточка лежит в `master_profiles` — прямой связи между таблицами нет,
 * и построить её одним запросом PostgREST не может. Заодно так сохраняется
 * порядок «сначала отмеченные последними»: его задаёт первый запрос.
 */
export async function getFavoriteMasters(clientId: string): Promise<MasterCard[]> {
  const { data, error } = await supabase
    .from('favorites')
    .select('master_id')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  const ids = (data as { master_id: string }[]).map((r) => r.master_id);
  const masters = await getMastersByIds(ids);
  const byId = new Map(masters.map((m) => [m.id, m]));

  // Возвращаем в порядке отметок, а не в том, в каком их отдала база
  return ids.map((id) => byId.get(id)).filter((m): m is MasterCard => m != null);
}

/**
 * Отметить или снять отметку. Возвращает новое состояние — экран красит
 * сердечко сразу, не дожидаясь ответа, и по нему же откатывает при ошибке.
 */
export async function toggleFavorite(
  clientId: string,
  masterId: string,
  next: boolean,
): Promise<{ error: Error | null }> {
  if (next) {
    const { error } = await supabase
      .from('favorites')
      .upsert({ client_id: clientId, master_id: masterId }, { onConflict: 'client_id,master_id' });
    return { error: (error as Error) ?? null };
  }

  const { error } = await supabase
    .from('favorites')
    .delete()
    .eq('client_id', clientId)
    .eq('master_id', masterId);

  return { error: (error as Error) ?? null };
}
