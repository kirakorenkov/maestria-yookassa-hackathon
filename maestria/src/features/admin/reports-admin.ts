import { createSignedUrls } from '@/lib/storage';
import { supabase } from '@/lib/supabase';

import { type OrderStatus } from '@/features/orders/types';
import { REPORT_BUCKET, type Report, type ReportStatus } from '@/features/reports/types';

// Жалоба, собранная для разбора: с заказом и обеими сторонами по именам,
// а не по id — иначе модерация превращается в сверку строк из шестнадцати
// цифр между тремя таблицами.
export interface AdminReport extends Report {
  order: { number: number; description: string; status: OrderStatus } | null;
  reporter: { full_name: string; phone: string | null } | null;
  reported: { full_name: string; phone: string | null } | null;
  /** Готовые к показу ссылки на фото (подписанные, живут час) */
  photos: string[];
}

const selectReport = (phone: string) =>
  '*, order:orders!reports_order_id_fkey(number, description, status)' +
  `, reporter:profiles!reports_reporter_id_fkey(full_name, ${phone})` +
  `, reported:profiles!reports_reported_id_fkey(full_name, ${phone})`;

type ReportPerson = NonNullable<AdminReport['reporter']>;
type PersonWithContact = Pick<ReportPerson, 'full_name'> & {
  phone?: string | null;
  profile_contacts?: { phone: string | null } | null;
};

function readReportPerson(person: PersonWithContact | null): ReportPerson | null {
  if (!person) return null;
  return { full_name: person.full_name, phone: person.profile_contacts?.phone ?? person.phone ?? null };
}

/**
 * Все жалобы, новые сверху.
 *
 * Обычному пользователю этот запрос вернёт только его собственные жалобы —
 * так устроены правила доступа. Никакой проверки «а админ ли я» здесь нет
 * намеренно: право решает база, а не приложение.
 */
export async function getAllReports(): Promise<AdminReport[]> {
  const load = (phone: string) =>
    supabase.from('reports').select(selectReport(phone)).order('created_at', { ascending: false });
  const current = await load('profile_contacts(phone)');
  const { data, error } = current.error?.code === 'PGRST200' ? await load('phone') : current;

  if (error || !data) return [];

  const rows = data as unknown as (Omit<AdminReport, 'reporter' | 'reported'> & {
    reporter: PersonWithContact | null;
    reported: PersonWithContact | null;
  })[];

  // Ссылки подписываем одной пачкой на все жалобы, а не по запросу на каждую
  const allPaths = rows.flatMap((r) => r.photo_urls ?? []);
  const signed = await createSignedUrls(REPORT_BUCKET, allPaths);

  // Раскладываем подписанные ссылки обратно по жалобам. Ответ приходит в том же
  // порядке, что и запрос, поэтому позиции сходятся; не подписавшиеся — null.
  const byPath = new Map(allPaths.map((path, i) => [path, signed[i]]));
  return rows.map((r) => ({
    ...r,
    reporter: readReportPerson(r.reporter),
    reported: readReportPerson(r.reported),
    photos: (r.photo_urls ?? [])
      .map((p) => byPath.get(p) ?? null)
      .filter((u): u is string => !!u),
  }));
}

/** Сменить стадию разбора жалобы */
export async function setReportStatus(
  id: string,
  status: ReportStatus,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('reports').update({ status }).eq('id', id);
  return { error: error as Error | null };
}
