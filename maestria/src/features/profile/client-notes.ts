import { supabase } from '@/lib/supabase';

/**
 * Личная заметка мастера о клиенте.
 *
 * Мастер держит в голове десятки мелочей, которых нет ни в заявке, ни в
 * мерках: «не звонить до 11», «просил рукав чуть длиннее». Между заказами
 * они теряются, а нужны ровно в тот момент, когда он открывает карточку
 * клиента и решает, браться ли.
 *
 * Клиент заметки не видит: правило доступа в базе пускает к строке только
 * автора (см. supabase/MASTER_CLIENT_NOTES.sql).
 */

/**
 * Пусто — это и «заметки ещё нет», и «таблицы ещё нет».
 *
 * Различать их экрану незачем: в обоих случаях показывать нечего. Так
 * экран продолжает работать на базе, где SQL заметок ещё не применён, —
 * просто без этой карточки, а не с ошибкой во весь блок.
 */
export async function getClientNote(masterId: string, clientId: string): Promise<string | null> {
  const { data, error } = await supabase
    .from('master_client_notes')
    .select('text')
    .eq('master_id', masterId)
    .eq('client_id', clientId)
    .maybeSingle();

  if (error || !data) return null;
  return (data as { text: string }).text;
}

/**
 * Сохранить заметку. Пустую строку тоже сохраняем — это «стёр то, что было»,
 * а не «не тронул».
 */
export async function saveClientNote(
  masterId: string,
  clientId: string,
  text: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('master_client_notes')
    .upsert({ master_id: masterId, client_id: clientId, text }, { onConflict: 'master_id,client_id' });

  return { error: error as Error | null };
}

/**
 * Умеет ли база хранить заметки.
 *
 * Спрашиваем один раз при открытии экрана: пока SQL не применён, карточки
 * заметки не будет вовсе — вместо того чтобы показать пустое поле, которое
 * молча не сохраняет.
 */
export async function notesAvailable(): Promise<boolean> {
  const { error } = await supabase.from('master_client_notes').select('master_id').limit(1);
  return !error;
}
