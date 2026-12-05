import { supabase } from '@/lib/supabase';

/**
 * «Сшито недавно» — вещи, которые клиенты разрешили показать.
 *
 * У половины мастеров портфолио пустое, а карточка в каталоге показывает три
 * работы: пустая карточка не отвечает на главный вопрос «как он шьёт». Фото
 * при этом есть — их выложил клиент к бирке вещи, но лежат они в его личном
 * разделе и не видны никому.
 *
 * Взять их молча нельзя: это чужие фотографии, на них бывает сам человек и
 * его дом. Поэтому разрешение даёт клиент явно, и он же может его отозвать.
 */

export interface ShowcaseItem {
  id: string;
  order_id: string;
  client_id: string;
  master_id: string;
  photos: string[];
  title: string;
  taken_by_master: boolean;
  created_at: string;
}

/** Разрешение по заказу, если клиент его давал. */
export async function getShowcaseForOrder(orderId: string): Promise<ShowcaseItem | null> {
  const { data, error } = await supabase
    .from('showcase_items')
    .select('*')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error || !data) return null;
  return data as ShowcaseItem;
}

/**
 * Разрешить показ. Фотографии и название копируются снимком, а не ссылкой на
 * бирку: клиент может позже отредактировать её или удалить фото, и витрина
 * не должна меняться задним числом.
 */
export async function allowShowcase(input: {
  orderId: string;
  clientId: string;
  masterId: string;
  photos: string[];
  title: string;
}): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('showcase_items').insert({
    order_id: input.orderId,
    client_id: input.clientId,
    master_id: input.masterId,
    photos: input.photos,
    title: input.title,
  });
  return { error: (error as Error) ?? null };
}

/** Отозвать разрешение. Без вопросов «почему»: «передумал» — достаточная причина. */
export async function revokeShowcase(orderId: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('showcase_items').delete().eq('order_id', orderId);
  return { error: (error as Error) ?? null };
}

/** Что разрешили этому мастеру — для его портфолио. */
export async function getShowcaseForMaster(masterId: string): Promise<ShowcaseItem[]> {
  const { data, error } = await supabase
    .from('showcase_items')
    .select('*')
    .eq('master_id', masterId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as ShowcaseItem[];
}

/** Мастер забрал вещь в портфолио — отметка, чтобы не предлагать снова. */
export async function markShowcaseTaken(id: string): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('showcase_items')
    .update({ taken_by_master: true })
    .eq('id', id);
  return { error: (error as Error) ?? null };
}

/** Вещь на витрине вместе с именем мастера. */
export interface ShowcaseCard extends ShowcaseItem {
  master: { full_name: string; city: string | null } | null;
}

/**
 * Лента «сшито недавно» для витрины без входа.
 *
 * Портфолио говорит «я так умею», лента — «вот это сшили на прошлой неделе,
 * вот кто». Для страницы, которую находят из поиска, второе убедительнее
 * любого текста о площадке.
 */
export async function getRecentShowcase(limit = 12): Promise<ShowcaseCard[]> {
  const { data, error } = await supabase
    .from('showcase_items')
    .select('*, master:profiles!showcase_items_master_id_fkey(full_name, city)')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  // Вещи без фотографий в ленте бессмысленны — это лента картинок
  return (data as unknown as ShowcaseCard[]).filter((i) => i.photos.length > 0);
}
