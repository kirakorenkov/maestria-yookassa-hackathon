import { REPORT_REASONS, type ReportReason, type ReportStatus } from '@/features/reports/types';
import { supabase } from '@/lib/supabase';

// Канал поддержки с конкретным человеком — строка в списке чатов у админа
export interface AdminChannel {
  userId: string;
  name: string;
  avatar: string | null;
  /** Из-за чего разговор: «Грубое поведение · заказ №1042» */
  subject: string;
  /** Есть ли незакрытая жалоба — от этого зависит метка в списке */
  active: boolean;
  lastText: string;
  lastAt: string;
}

type ProfileRow = { id: string; full_name: string; avatar_url: string | null };
type ReportRow = {
  reporter_id: string;
  reported_id: string;
  reason: ReportReason;
  status: ReportStatus;
  created_at: string;
  order: { number: number | null } | null;
};

/** Разбор ещё идёт */
const ACTIVE: ReportStatus[] = ['open', 'in_review'];

function reasonLabel(value: ReportReason): string {
  return REPORT_REASONS.find((r) => r.value === value)?.label ?? value;
}

/**
 * Все переписки площадки с людьми — для списка чатов у админа.
 *
 * Зачем подпись про жалобу: в списке иначе видны просто имена, и понять,
 * почему ты вообще с этим человеком разговариваешь, можно только вспомнив.
 * Жалоба — то, из-за чего разговор начался, и она же ориентир в разборе.
 *
 * Обычный пользователь этот запрос сделать не сможет: правила доступа отдадут
 * ему только его собственный канал.
 */
export async function getAdminSupportChannels(excludeUserId?: string): Promise<AdminChannel[]> {
  const { data: msgs } = await supabase
    .from('support_messages')
    .select('user_id, body, photo_urls, attachments, created_at')
    .order('created_at', { ascending: false });

  const rows = (msgs ?? []) as {
    user_id: string;
    body: string;
    photo_urls: string[] | null;
    attachments: unknown[] | null;
    created_at: string;
  }[];

  // Первое вхождение — самое свежее сообщение канала: список уже отсортирован
  const lastByUser = new Map<string, { body: string; created_at: string }>();
  for (const m of rows) {
    if (!lastByUser.has(m.user_id) && m.user_id !== excludeUserId) {
      // Сообщение может быть без текста — одним вложением
      const body =
        m.body ||
        (m.photo_urls?.length ? 'Фото' : m.attachments?.length ? 'Файл' : 'Сообщение');
      lastByUser.set(m.user_id, { body, created_at: m.created_at });
    }
  }

  const ids = [...lastByUser.keys()];
  if (ids.length === 0) return [];

  const [{ data: profiles }, { data: reports }] = await Promise.all([
    supabase.from('profiles').select('id, full_name, avatar_url').in('id', ids),
    supabase
      .from('reports')
      .select(
        'reporter_id, reported_id, reason, status, created_at, order:orders!reports_order_id_fkey(number)',
      )
      .or(`reporter_id.in.(${ids.join(',')}),reported_id.in.(${ids.join(',')})`)
      .order('created_at', { ascending: false }),
  ]);

  const profileById = new Map(((profiles ?? []) as ProfileRow[]).map((p) => [p.id, p]));
  const reportRows = (reports ?? []) as unknown as ReportRow[];

  return ids.map((userId) => {
    const last = lastByUser.get(userId)!;
    const mine = reportRows.filter((r) => r.reporter_id === userId || r.reported_id === userId);

    // Показываем незакрытую жалобу: разговор идёт из-за неё. Если все разобраны,
    // так и пишем — иначе подпись «жалуются: Грубое поведение» висела бы вечно,
    // и закрытый разбор было не отличить от текущего.
    const active = mine.filter((r) => ACTIVE.includes(r.status));
    const top = active[0] ?? mine[0];

    let subject = 'Без жалобы';
    if (top) {
      const side = top.reporter_id === userId ? 'жалоба' : 'жалуются';
      const order = top.order?.number ? ` · заказ №${top.order.number}` : '';
      const more = active.length > 1 ? ` +${active.length - 1}` : '';
      subject = active.length
        ? `${side}: ${reasonLabel(top.reason)}${order}${more}`
        : `разбор закрыт · ${reasonLabel(top.reason)}${order}`;
    }

    return {
      userId,
      name: profileById.get(userId)?.full_name ?? 'Пользователь',
      avatar: profileById.get(userId)?.avatar_url ?? null,
      subject,
      active: active.length > 0,
      lastText: last.body,
      lastAt: last.created_at,
    };
  });
}
