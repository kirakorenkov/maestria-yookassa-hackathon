import { type OrderAttachment } from '@/features/orders/types';
import { createSignedUrls } from '@/lib/storage';
import { supabase } from '@/lib/supabase';

/**
 * Закрытое хранилище вложений переписки с поддержкой.
 *
 * Файлы лежат в папке с id ВЛАДЕЛЬЦА КАНАЛА, а не отправителя. Иначе ответ
 * площадки попадал бы в папку модератора, куда человеку хода нет, и своё же
 * вложение он бы не открыл.
 */
export const SUPPORT_BUCKET = 'support-attachments';

// Сообщение в переписке с поддержкой (таблица support_messages)
export interface SupportMessage {
  id: string;
  /** Чей это канал — с кем именно площадка переписывается */
  user_id: string;
  sender_id: string;
  /** true — написала площадка, false — сам человек */
  from_moderation: boolean;
  body: string;
  /** Пути к фото в хранилище (бакет закрытый, ссылки подписываются) */
  photo_urls: string[];
  attachments: OrderAttachment[];
  created_at: string;
  read_at: string | null;
  /** id сообщения, на которое отвечают */
  reply_to: string | null;
  reactions: Record<string, string[]>; // эмодзи → id пользователей
  edited_at: string | null;
  deleted_at: string | null;
  hidden_for: string[]; // кто удалил сообщение только у себя
  /** Готовые к показу ссылки на фото — заполняются при чтении */
  photos: string[];
}

/**
 * Переписка с поддержкой, старые сверху.
 *
 * Канал привязан к человеку, а не к жалобе. Сначала было наоборот, и это
 * оказалось тупиком: у того, на кого пожаловались, своей жалобы нет, а в чужую
 * пускать нельзя — он увидел бы текст жалобы на себя. В итоге площадка могла
 * ему написать, а он ответить не мог.
 *
 * Теперь канал есть у каждого: и у автора жалобы, и у второй стороны, и у того,
 * кто просто хочет что-то спросить. Про жалобу в канале нет ни слова — только
 * то, что написали друг другу.
 */
export async function getSupportMessages(userId: string): Promise<SupportMessage[]> {
  const { data, error } = await supabase
    .from('support_messages')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: true });

  if (error || !data) return [];
  const rows = data as SupportMessage[];

  // Ссылки на фото подписываем одной пачкой на всю переписку, а не по запросу
  // на каждое сообщение
  const paths = rows.flatMap((m) => m.photo_urls ?? []);
  const signed = await createSignedUrls(SUPPORT_BUCKET, paths);
  const byPath = new Map(paths.map((p, i) => [p, signed[i]]));

  return rows.map((m) => ({
    ...m,
    photos: (m.photo_urls ?? []).map((p) => byPath.get(p) ?? null).filter((u): u is string => !!u),
  }));
}

/**
 * Написать в канал.
 *
 * fromModeration подделать нельзя ни с одной стороны: правила доступа требуют
 * от площадки true, а от человека false. Поэтому здесь признак передаётся,
 * а не проверяется.
 */
export async function sendSupportMessage(input: {
  userId: string;
  senderId: string;
  body: string;
  fromModeration: boolean;
  photoPaths?: string[];
  attachments?: OrderAttachment[];
  replyTo?: string | null;
}): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('support_messages').insert({
    user_id: input.userId,
    sender_id: input.senderId,
    body: input.body,
    from_moderation: input.fromModeration,
    photo_urls: input.photoPaths ?? [],
    attachments: input.attachments ?? [],
    reply_to: input.replyTo ?? null,
  });
  return { error: error as Error | null };
}

/*
 * Действия над сообщением делает база отдельными функциями, а не UPDATE
 * из приложения. Причина: разрешить правку строки целиком — значит разрешить
 * поменять в ней что угодно, вплоть до признака «написано площадкой».
 * Каждая функция меняет ровно одно и сама проверяет, кому это можно.
 */

/** Изменить своё сообщение */
export async function editSupportMessage(id: string, body: string) {
  const { error } = await supabase.rpc('edit_support_message', { p_id: id, p_text: body });
  return { error };
}

/** Удалить своё сообщение у всех (текст и вложения стираются) */
export async function deleteSupportMessage(id: string) {
  const { error } = await supabase.rpc('delete_support_message', { p_id: id });
  return { error };
}

/** Скрыть сообщение только у себя (можно и чужое) */
export async function hideSupportMessage(id: string) {
  const { error } = await supabase.rpc('hide_support_message', { p_id: id });
  return { error };
}

/** Поставить или снять реакцию */
export async function toggleSupportReaction(id: string, emoji: string) {
  const { error } = await supabase.rpc('toggle_support_reaction', { p_id: id, p_emoji: emoji });
  return { error };
}

/** Пометить входящие сообщения канала прочитанными */
export async function markSupportRead(userId: string) {
  await supabase.rpc('mark_support_read', { p_user_id: userId });
}

/** Сколько сообщений в канале каждого — для подписи на кнопках в панели */
export async function getSupportCounts(userIds: string[]): Promise<Record<string, number>> {
  if (userIds.length === 0) return {};

  const { data, error } = await supabase
    .from('support_messages')
    .select('user_id')
    .in('user_id', userIds);

  if (error || !data) return {};

  const counts: Record<string, number> = {};
  for (const row of data as { user_id: string }[]) {
    counts[row.user_id] = (counts[row.user_id] ?? 0) + 1;
  }
  return counts;
}
