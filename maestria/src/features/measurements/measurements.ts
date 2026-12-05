import { supabase } from '@/lib/supabase';
import { copyObject, shareInFlight } from '@/lib/in-flight';

import { type MeasurementKey, type Measurements } from './types';

async function getMeasurementsOnce(userId: string): Promise<Measurements | null> {
  const { data, error } = await supabase
    .from('client_measurements')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error || !data) return null;
  return data as Measurements;
}
// Одновременные одинаковые вызовы — одним запросом (см. lib/in-flight)
export const getMeasurements = shareInFlight(getMeasurementsOnce, copyObject);

/**
 * Мерки сразу нескольких клиентов — для списка заказов у мастера.
 *
 * Одним запросом, а не по мерке на карточку: у мастера на экране бывает
 * десяток заявок, и столько же отдельных запросов заметно на глаз.
 *
 * Кого пускают к чужим меркам, решает база (см.
 * supabase/MEASUREMENTS_FOR_MASTER.sql): клиенты, с которыми у мастера нет
 * живого заказа, просто не попадут в ответ.
 */
export async function getMeasurementsFor(
  userIds: string[],
): Promise<Record<string, Measurements>> {
  if (userIds.length === 0) return {};

  const { data, error } = await supabase
    .from('client_measurements')
    .select('*')
    .in('user_id', [...new Set(userIds)]);

  if (error || !data) return {};
  return Object.fromEntries((data as Measurements[]).map((m) => [m.user_id, m]));
}

export type MeasurementsInput = Partial<Record<MeasurementKey, number | null>> & {
  notes?: string | null;
};

// Создать/обновить строку мерок клиента (одна на пользователя — upsert по user_id)
export async function upsertMeasurements(
  userId: string,
  input: MeasurementsInput,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('client_measurements')
    .upsert(
      { user_id: userId, ...input, updated_at: new Date().toISOString() },
      { onConflict: 'user_id' },
    );
  return { error: error as Error | null };
}
