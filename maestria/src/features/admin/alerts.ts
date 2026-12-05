import { supabase } from '@/lib/supabase';

/** Что ждёт разбора прямо сейчас */
export interface ModerationAlerts {
  /** Жалобы, к которым ещё не притрагивались */
  reports: number;
  /** Непрочитанные сообщения от людей в поддержку */
  messages: number;
  /** Сумма — для значка на пункте меню */
  total: number;
}

/**
 * Сколько дел ждёт владельца площадки.
 *
 * Уведомление можно смахнуть, не открыв, и тогда о жалобе никто не вспомнит.
 * Счётчик этим не страдает: он показывает не «пришло событие», а «осталось
 * незакрытым», и гаснет только когда дело действительно разобрано.
 *
 * Обычному пользователю этот запрос вернёт нули: правила доступа отдадут ему
 * только его собственную жалобу и его собственный канал.
 */
export async function getModerationAlerts(): Promise<ModerationAlerts> {
  const [reports, messages] = await Promise.all([
    supabase.from('reports').select('id', { count: 'exact', head: true }).eq('status', 'open'),
    supabase
      .from('support_messages')
      .select('id', { count: 'exact', head: true })
      .eq('from_moderation', false)
      .is('read_at', null),
  ]);

  const r = reports.count ?? 0;
  const m = messages.count ?? 0;
  return { reports: r, messages: m, total: r + m };
}

/** Сколько непрочитанных сообщений в канале каждого человека — для списка чатов у админа */
export async function getUnreadByUser(): Promise<Record<string, number>> {
  const { data, error } = await supabase
    .from('support_messages')
    .select('user_id')
    .eq('from_moderation', false)
    .is('read_at', null);

  if (error || !data) return {};

  const counts: Record<string, number> = {};
  for (const row of data as { user_id: string }[]) {
    counts[row.user_id] = (counts[row.user_id] ?? 0) + 1;
  }
  return counts;
}
