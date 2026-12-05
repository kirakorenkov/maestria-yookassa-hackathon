import { supabase } from '@/lib/supabase';

import { POLICY_VERSION } from './documents';

/**
 * Запись о согласии на обработку персональных данных.
 *
 * Пишем сразу после создания аккаунта: 152-ФЗ требует, чтобы согласие было
 * зафиксировано — «человек поставил галочку» без следа в базе ничего не
 * доказывает. Версия документа обязательна: согласие даётся на конкретную
 * редакцию, и на новую оно не распространяется.
 */
export async function recordConsent(userId: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('user_consents').insert({
    user_id: userId,
    document: 'privacy',
    version: POLICY_VERSION,
  });
  // Повторная регистрация с тем же документом и версией — не ошибка,
  // уникальный индекс просто не даст задвоить запись
  if (error && error.code === '23505') return { error: null };
  return { error: error as Error | null };
}

/** Согласился ли человек с действующей редакцией. */
export async function hasCurrentConsent(userId: string): Promise<boolean> {
  const { data } = await supabase
    .from('user_consents')
    .select('id')
    .eq('user_id', userId)
    .eq('document', 'privacy')
    .eq('version', POLICY_VERSION)
    .maybeSingle();
  return !!data;
}
