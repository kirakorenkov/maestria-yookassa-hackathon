import { supabase } from '@/lib/supabase';

import { type AppNotification } from './types';

// Недавние уведомления пользователя (и прочитанные, и нет) — для панели-колокольчика
export async function getNotifications(userId: string, limit = 30): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return data as AppNotification[];
}

// Непрочитанные уведомления пользователя (новые сверху)
export async function getUnreadNotifications(userId: string): Promise<AppNotification[]> {
  const { data, error } = await supabase
    .from('notifications')
    .select('*')
    .eq('user_id', userId)
    .is('read_at', null)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as AppNotification[];
}

// Создать уведомление контрагенту по заказу (срок, приглашение на примерку).
// RLS разрешает вставку только участнику заказа (см. политику notifications).
export async function createNotification(input: {
  userId: string;
  orderId: string;
  title: string;
  body: string;
}): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('notifications').insert({
    user_id: input.userId,
    type: 'order_status',
    order_id: input.orderId,
    title: input.title,
    body: input.body,
  });
  return { error: error as Error | null };
}

// Пометить одно уведомление прочитанным
export async function markNotificationRead(id: string): Promise<void> {
  await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', id);
}

// Пометить все уведомления пользователя прочитанными
export async function markAllNotificationsRead(userId: string): Promise<void> {
  await supabase
    .from('notifications')
    .update({ read_at: new Date().toISOString() })
    .eq('user_id', userId)
    .is('read_at', null);
}
