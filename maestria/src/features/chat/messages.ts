import { type OrderAttachment } from '@/features/orders/types';
import { supabase } from '@/lib/supabase';

// Сообщение чата (таблица messages)
export interface ChatMessage {
  id: string;
  /** Заказ, если переписка внутри заявки; null у прямого чата */
  order_id: string | null;
  /** Прямой чат «клиент — мастер» до заявки; null у переписки по заказу */
  chat_id: string | null;
  sender_id: string;
  text: string;
  photo_urls: string[];
  attachments: OrderAttachment[]; // файлы: [{name, url}]
  read_at: string | null;
  created_at: string;
  reactions: Record<string, string[]>; // эмодзи → id пользователей
  reply_to: string | null; // id сообщения, на которое отвечаем
  edited_at: string | null;
  deleted_at: string | null;
  hidden_for: string[]; // id пользователей, которые «удалили только у себя»
}

/**
 * Куда адресована переписка: заказ или прямой чат с мастером (до заявки).
 * Ровно одно из двух — это же требует и ограничение в базе.
 */
export type ChatTarget = { orderId: string; chatId?: undefined } | { chatId: string; orderId?: undefined };

/** Колонка и значение для запроса — чтобы не повторять ветвление в каждом месте */
export function targetColumn(t: ChatTarget): { column: 'order_id' | 'chat_id'; value: string } {
  return t.orderId ? { column: 'order_id', value: t.orderId } : { column: 'chat_id', value: t.chatId! };
}

// История переписки. Новые первыми — так удобнее для «перевёрнутого»
// списка, где чат прокручен вниз, к последнему сообщению.
export async function getMessages(target: ChatTarget): Promise<ChatMessage[]> {
  const { column, value } = targetColumn(target);
  const { data, error } = await supabase
    .from('messages')
    .select('*')
    .eq(column, value)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as ChatMessage[];
}


/** Найденное в переписке сообщение: где лежит, что в нём и когда написано. */
export interface MessageHit {
  /** id переписки в списке: заказ или прямой чат */
  conversationId: string;
  text: string;
  createdAt: string;
}

/**
 * Поиск по текстам сообщений.
 *
 * Ищет база, а не приложение. Списку чатов достаётся только последняя
 * строка каждой переписки, и искать по ней — значит искать по одной фразе
 * из двухсот: человек помнит «мы договаривались про пуговицы», а последнее
 * сообщение совсем о другом.
 *
 * Чужого не найдётся: правила доступа отдают человеку только те сообщения,
 * где он одна из сторон, — тот же запрос, что и у самого списка чатов.
 *
 * Удалённые и скрытые «только у меня» отсеиваем здесь же: находить то,
 * чего человек в переписке уже не увидит, — обещание, которое не сдержать.
 */
export async function searchMessages(userId: string, query: string, limit = 40): Promise<MessageHit[]> {
  const q = query.trim();
  if (q.length < 2) return [];

  // Проценты и подчёркивания в запросе — это подстановочные знаки ilike:
  // без экранирования «100%» нашло бы вообще всё
  const escaped = q.replace(/[%_\\]/g, (ch) => `\\${ch}`);

  const { data, error } = await supabase
    .from('messages')
    .select('order_id, chat_id, text, created_at, hidden_for, deleted_at')
    .ilike('text', `%${escaped}%`)
    .is('deleted_at', null)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];

  const rows = data as {
    order_id: string | null;
    chat_id: string | null;
    text: string;
    created_at: string;
    hidden_for: string[] | null;
  }[];

  const hits: MessageHit[] = [];
  for (const m of rows) {
    const id = m.order_id ?? m.chat_id;
    if (!id) continue;
    if ((m.hidden_for ?? []).includes(userId)) continue;
    hits.push({ conversationId: id, text: m.text, createdAt: m.created_at });
  }
  return hits;
}

export interface SendMessageInput {
  /** заказ или прямой чат — одно из двух */
  target: ChatTarget;
  senderId: string;
  text: string;
  photoUrls?: string[];
  attachments?: OrderAttachment[];
  replyTo?: string;
}

// Отправить сообщение; возвращаем созданную запись, чтобы сразу показать её
export async function sendMessage(
  input: SendMessageInput,
): Promise<{ message: ChatMessage | null; error: Error | null }> {
  const { column, value } = targetColumn(input.target);
  const { data, error } = await supabase
    .from('messages')
    .insert({
      [column]: value,
      sender_id: input.senderId,
      text: input.text,
      photo_urls: input.photoUrls ?? [],
      attachments: input.attachments ?? [],
      reply_to: input.replyTo ?? null,
    })
    .select()
    .single();

  if (error || !data) return { message: null, error: (error as Error) ?? new Error('нет данных') };
  return { message: data as ChatMessage, error: null };
}

// Поставить/снять реакцию (может любой участник заказа)
export async function toggleReaction(messageId: string, emoji: string) {
  const { error } = await supabase.rpc('toggle_reaction', { p_message_id: messageId, p_emoji: emoji });
  return { error };
}

// Редактировать своё сообщение
export async function editMessage(messageId: string, text: string) {
  const { error } = await supabase.rpc('edit_message', { p_message_id: messageId, p_text: text });
  return { error };
}

// Удалить своё сообщение для всех (мягко)
export async function deleteMessage(messageId: string) {
  const { error } = await supabase.rpc('delete_message', { p_message_id: messageId });
  return { error };
}

// Скрыть сообщение только у себя (может любой участник заказа)
export async function hideMessage(messageId: string) {
  const { error } = await supabase.rpc('hide_message', { p_message_id: messageId });
  return { error };
}

// Пометить входящие сообщения заказа прочитанными (свои не трогаем — RLS и не даст)
export async function markMessagesRead(target: ChatTarget, myId: string): Promise<void> {
  const { column, value } = targetColumn(target);
  await supabase
    .from('messages')
    .update({ read_at: new Date().toISOString() })
    .eq(column, value)
    .neq('sender_id', myId)
    .is('read_at', null);
}

// Сколько непрочитанных в каждом моём заказе: { orderId: количество }.
// RLS сама ограничивает выборку моими заказами.
export async function getUnreadCounts(myId: string): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('messages')
    .select('order_id')
    .neq('sender_id', myId)
    .is('read_at', null);

  if (error || !data) return {};
  const counts: Record<string, number> = {};
  for (const row of data as { order_id: string }[]) {
    counts[row.order_id] = (counts[row.order_id] ?? 0) + 1;
  }
  return counts;
}
