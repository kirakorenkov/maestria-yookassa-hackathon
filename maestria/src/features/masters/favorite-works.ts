import { supabase } from '@/lib/supabase';

import { type RecentWork } from './masters';

/**
 * Избранные вещи — отложенные работы мастеров.
 *
 * Выбор почти никогда не начинается с мастера: человек видит вещь и думает
 * «вот такое хочу», а заказывать пока не готов. Вернуться к этой вещи было
 * некуда — ни имени мастера, ни названия работы никто не запоминает.
 *
 * Мастер об отметках не знает: список читает только владелец (см.
 * supabase/FAVORITE_WORKS.sql). Это заметка для себя, а не заявка.
 *
 * ВАЖНО: всё здесь работает и до применения SQL. Пока таблицы нет, запрос
 * возвращает ошибку — мы отвечаем пустым списком, и экраны просто не
 * показывают сердечки и раздел. Так весь код можно влить раньше, чем
 * человек выполнит файл в Supabase.
 */

/**
 * Что этот человек отметил — множеством, чтобы сетка красила сердечки.
 *
 * `null` означает «спросить не удалось»: чаще всего таблицы ещё нет, потому
 * что SQL не применён. Пустое множество для этого случая не годится — экран
 * решил бы, что отметок просто нет, нарисовал сердечки, и каждое нажатие
 * отскакивало бы обратно. Получив null, экран не показывает их вовсе.
 */
export async function getFavoriteWorkIds(clientId: string): Promise<Set<string> | null> {
  const { data, error } = await supabase
    .from('favorite_works')
    .select('work_id')
    .eq('client_id', clientId);

  if (error || !data) return null;
  return new Set((data as { work_id: string }[]).map((r) => r.work_id));
}

/**
 * Отмеченные вещи целиком — для экрана списка.
 *
 * Два запроса, а не join: связка ссылается на `portfolio`, но имя и город
 * мастера лежат в профиле, и собрать всё одним запросом PostgREST не может
 * без вложенных связей через `auth.users`. Заодно так сохраняется порядок
 * «сначала отмеченные последними» — его задаёт первый запрос.
 */
export async function getFavoriteWorks(clientId: string): Promise<RecentWork[]> {
  const { data, error } = await supabase
    .from('favorite_works')
    .select('work_id')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];

  const ids = (data as { work_id: string }[]).map((r) => r.work_id);
  if (ids.length === 0) return [];

  const { data: works, error: worksError } = await supabase
    .from('portfolio')
    .select('*, profiles(full_name, avatar_url, city)')
    .in('id', ids);

  if (worksError || !works) return [];

  const byId = new Map((works as unknown as RecentWork[]).map((w) => [w.id, w]));
  // Возвращаем в порядке отметок, а не в том, в каком их отдала база
  return ids.map((id) => byId.get(id)).filter((w): w is RecentWork => w != null);
}

/**
 * Отметить или снять отметку. Возвращает ошибку — экран красит сердечко
 * сразу, не дожидаясь ответа, и по ней же откатывает.
 */
export async function toggleFavoriteWork(
  clientId: string,
  workId: string,
  next: boolean,
): Promise<{ error: Error | null }> {
  if (next) {
    const { error } = await supabase
      .from('favorite_works')
      .upsert({ client_id: clientId, work_id: workId }, { onConflict: 'client_id,work_id' });
    return { error: (error as Error) ?? null };
  }

  const { error } = await supabase
    .from('favorite_works')
    .delete()
    .eq('client_id', clientId)
    .eq('work_id', workId);

  return { error: (error as Error) ?? null };
}
