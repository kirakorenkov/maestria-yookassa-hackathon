// Причина жалобы. Значения совпадают со списком, разрешённым в базе
// (check-ограничение колонки reports.reason) — опечатку база не примет.
export type ReportReason =
  | 'no_contact' // не выходит на связь
  | 'not_as_described' // результат не соответствует описанию
  | 'rude_behavior' // грубое поведение
  | 'payment_fraud' // просит оплату мимо приложения
  | 'other';

/**
 * Справочник причин: значение для базы + подпись для человека.
 *
 * Порядок не случайный: сверху то, с чем сталкиваются чаще, «Другое» —
 * последним, иначе его выбирают не глядя и жалоба приходит без сути.
 */
export const REPORT_REASONS: { value: ReportReason; label: string }[] = [
  { value: 'no_contact', label: 'Не выходит на связь' },
  { value: 'not_as_described', label: 'Не соответствует описанию' },
  { value: 'rude_behavior', label: 'Грубое поведение' },
  { value: 'payment_fraud', label: 'Просьба оплаты вне приложения' },
  { value: 'other', label: 'Другое' },
];

/**
 * Закрытый бакет со скриншотами к жалобам.
 *
 * Отдельный от order-photos специально: скрин переписки — это не фото заказа,
 * его не должно быть видно второй стороне. Внутри бакета файлы разложены
 * по папкам с id автора жалобы, и правила доступа пускают человека только
 * в свою папку.
 */
export const REPORT_BUCKET = 'report-attachments';

/** Сколько скриншотов можно приложить к одной жалобе */
export const MAX_REPORT_PHOTOS = 3;

// Стадия разбора жалобы. Пока не используется в приложении: жалобы
// разбираются вручную в Supabase, админ-панели нет.
export type ReportStatus = 'open' | 'in_review' | 'resolved' | 'rejected';

// Жалоба (таблица reports)
export interface Report {
  id: string;
  order_id: string;
  reporter_id: string; // кто пожаловался
  reported_id: string; // на кого пожаловались
  reason: ReportReason;
  description: string | null;
  /** Пути к скриншотам в бакете REPORT_BUCKET (не ссылки — бакет закрытый) */
  photo_urls: string[];
  status: ReportStatus;
  created_at: string;
}
