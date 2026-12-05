import { supabase } from '@/lib/supabase';

/**
 * Прямая переписка с мастером — до того, как появилась заявка.
 *
 * Живёт до первой заявки этому мастеру: когда клиент её отправляет, сообщения
 * переезжают в заказ (mergeDirectChatIntoOrder), и дальше всё общение идёт там.
 * Так у мастера не остаётся двух параллельных веток об одном и том же.
 */
export interface DirectChat {
  id: string;
  client_id: string;
  master_id: string;
  created_at: string;
  /** заказ, в который уехала переписка; null — чат ещё живой */
  merged_order_id: string | null;
}

/** Открыть чат с мастером: находим существующий или заводим новый. */
export async function getOrCreateDirectChat(
  clientId: string,
  masterId: string,
): Promise<{ chat: DirectChat | null; error: Error | null }> {
  const found = await supabase
    .from('direct_chats')
    .select('*')
    .eq('client_id', clientId)
    .eq('master_id', masterId)
    .maybeSingle();

  if (found.data) return { chat: found.data as DirectChat, error: null };

  const created = await supabase
    .from('direct_chats')
    .insert({ client_id: clientId, master_id: masterId })
    .select()
    .single();

  // Две вкладки могут одновременно нажать «Написать». После конфликта
  // уникальной пары нужен чат, который уже успела создать другая вкладка.
  if (created.error?.code === '23505') {
    const existing = await supabase
      .from('direct_chats')
      .select('*')
      .eq('client_id', clientId)
      .eq('master_id', masterId)
      .single();
    return { chat: existing.data as DirectChat | null, error: existing.error as Error | null };
  }

  if (created.error || !created.data) {
    return { chat: null, error: (created.error as Error) ?? new Error('не удалось открыть чат') };
  }
  return { chat: created.data as DirectChat, error: null };
}

/** Живой (ещё не влитый в заказ) чат клиента с мастером, если он есть. */
export async function getOpenDirectChat(
  clientId: string,
  masterId: string,
): Promise<DirectChat | null> {
  const { data } = await supabase
    .from('direct_chats')
    .select('*')
    .eq('client_id', clientId)
    .eq('master_id', masterId)
    .is('merged_order_id', null)
    .maybeSingle();
  return (data as DirectChat) ?? null;
}

/**
 * Переписка переезжает в заказ: у сообщений появляется order_id, чат
 * помечается влитым. Вызывается сразу после создания первой заявки мастеру.
 *
 * Если перенос сорвётся, заявка всё равно уже создана — поэтому ошибку
 * возвращаем, но заявку из-за неё не отменяем.
 */
export async function mergeDirectChatIntoOrder(
  chatId: string,
  orderId: string,
): Promise<{ error: Error | null }> {
  const { error: mergeError } = await supabase.rpc('merge_direct_chat_into_order', {
    p_chat_id: chatId,
    p_order_id: orderId,
  });
  if (mergeError?.code !== 'PGRST202') return { error: mergeError as Error | null };

  // Пока новый SQL не применён, исходная база переносит чат двумя запросами.
  const moved = await supabase
    .from('messages')
    .update({ order_id: orderId, chat_id: null })
    .eq('chat_id', chatId);
  if (moved.error) return { error: moved.error as Error };

  const { error } = await supabase
    .from('direct_chats')
    .update({ merged_order_id: orderId })
    .eq('id', chatId);
  return { error: (error as Error) ?? null };
}
