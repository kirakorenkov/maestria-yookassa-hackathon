import { supabase } from '@/lib/supabase';

import { type ReportReason, type ReportStatus } from './types';

export interface CreateReportInput {
  orderId: string;
  reporterId: string; // кто жалуется
  reportedId: string; // на кого жалуются — вторая сторона этого заказа
  reason: ReportReason;
  description: string;
  photoPaths: string[];
}

export type CreateReportResult =
  | { ok: true }
  | { ok: false; duplicate: boolean; message: string };

/**
 * Отправить жалобу.
 *
 * Подделать «от чьего имени» или «на кого» нельзя: правила доступа в базе
 * сверяют reporter_id с вошедшим, а reported_id — со второй стороной заказа.
 * Поэтому проверять это ещё и здесь незачем: приложение можно обойти, базу нет.
 */
export async function createReport(input: CreateReportInput): Promise<CreateReportResult> {
  const { error } = await supabase.from('reports').insert({
    order_id: input.orderId,
    reporter_id: input.reporterId,
    reported_id: input.reportedId,
    reason: input.reason,
    // Пустые детали храним как «ничего нет», а не пустой строкой
    description: input.description || null,
    photo_urls: input.photoPaths,
  });

  if (!error) return { ok: true };

  // 23505 — нарушено ограничение уникальности: жалоба на этот заказ уже есть.
  // Это не поломка, а нормальный отказ, и человеку надо сказать по-человечески.
  const code = (error as { code?: string }).code;
  if (code === '23505') {
    return { ok: false, duplicate: true, message: 'Вы уже жаловались на этот заказ.' };
  }

  return { ok: false, duplicate: false, message: error.message };
}

/**
 * На какие заказы человек уже жаловался — чтобы не предлагать пожаловаться дважды.
 *
 * Правила доступа отдают только свои жалобы, так что чужие сюда не попадут
 * при всём желании.
 */
/**
 * На каких заказах моя жалоба и в какой она стадии.
 *
 * Раньше отдавался просто список заказов, и человек до конца времён видел
 * «Жалоба уже отправлена». Он не узнавал ни что жалобу взяли в работу, ни что
 * её закрыли: пожаловался — и тишина. Теперь стадия едет вместе с заказом.
 */
export async function getMyReportStatuses(
  reporterId: string,
): Promise<Record<string, ReportStatus>> {
  const { data, error } = await supabase
    .from('reports')
    .select('order_id, status')
    .eq('reporter_id', reporterId);

  if (error || !data) return {};

  const out: Record<string, ReportStatus> = {};
  for (const row of data as { order_id: string; status: ReportStatus }[]) {
    out[row.order_id] = row.status;
  }
  return out;
}

/** Что написать в меню заказа про уже отправленную жалобу */
export const REPORT_STATUS_LABEL: Record<ReportStatus, string> = {
  open: 'Жалоба отправлена, ждёт разбора',
  in_review: 'Жалоба на рассмотрении',
  resolved: 'Жалоба рассмотрена',
  rejected: 'Жалоба отклонена',
};

export async function getMyReportedOrderIds(reporterId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('reports')
    .select('order_id')
    .eq('reporter_id', reporterId);

  if (error || !data) return new Set();
  return new Set((data as { order_id: string }[]).map((r) => r.order_id));
}
