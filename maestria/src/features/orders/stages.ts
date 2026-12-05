import { supabase } from '@/lib/supabase';

/**
 * Этапы работы над заказом.
 *
 * Между «принял» и «выполнен» проходят недели, и всё это время статус один —
 * «в работе». Для клиента это недели тишины и пик тревоги: он пишет «как
 * там?», мастер отвлекается от машинки, чтобы ответить «шью». Отметка этапа
 * занимает секунду и отвечает на вопрос до того, как его задали.
 *
 * Этапы — из списка, а не свободным текстом: клиент должен понимать подпись
 * без пояснений мастера, а мы — рисовать одинаковую полосу у всех заказов.
 */

export type OrderStage = 'cutting' | 'sewing' | 'fitting' | 'finishing' | 'ready';

export const ORDER_STAGES: { key: OrderStage; label: string; hint: string }[] = [
  { key: 'cutting', label: 'Раскрой', hint: 'ткань раскроена' },
  { key: 'sewing', label: 'Пошив', hint: 'детали собираются' },
  { key: 'fitting', label: 'К примерке', hint: 'можно мерить' },
  { key: 'finishing', label: 'Отделка', hint: 'петли, подшив, отпаривание' },
  { key: 'ready', label: 'Готово', hint: 'вещь можно забирать' },
];

export const STAGE_LABEL: Record<OrderStage, string> = ORDER_STAGES.reduce(
  (acc, s) => ({ ...acc, [s.key]: s.label }),
  {} as Record<OrderStage, string>,
);

export interface OrderStageRow {
  id: string;
  order_id: string;
  stage: OrderStage;
  note: string | null;
  photo_urls: string[];
  created_at: string;
}

export async function getStages(orderId: string): Promise<OrderStageRow[]> {
  const { data, error } = await supabase
    .from('order_stages')
    .select('*')
    .eq('order_id', orderId)
    .order('created_at', { ascending: true });

  if (error || !data) return [];
  return data as OrderStageRow[];
}

/** Этапы сразу по нескольким заказам — для списка одним запросом. */
export async function getStagesFor(orderIds: string[]): Promise<Record<string, OrderStageRow[]>> {
  if (orderIds.length === 0) return {};

  const { data, error } = await supabase
    .from('order_stages')
    .select('*')
    .in('order_id', orderIds)
    .order('created_at', { ascending: true });

  if (error || !data) return {};

  const byOrder: Record<string, OrderStageRow[]> = {};
  for (const row of data as OrderStageRow[]) {
    (byOrder[row.order_id] ??= []).push(row);
  }
  return byOrder;
}

/**
 * Отметить этап. Повторная отметка того же этапа — это правка первой, а не
 * вторая запись: в базе на пару «заказ + этап» стоит уникальность.
 */
export async function markStage(input: {
  orderId: string;
  stage: OrderStage;
  note: string;
  photoUrls: string[];
}): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('order_stages').upsert(
    {
      order_id: input.orderId,
      stage: input.stage,
      note: input.note.trim() || null,
      photo_urls: input.photoUrls,
    },
    { onConflict: 'order_id,stage' },
  );
  return { error: error as Error | null };
}

export async function removeStage(id: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('order_stages').delete().eq('id', id);
  return { error: error as Error | null };
}

/** Сколько этапов из всех уже отмечено — для полосы прогресса. */
export function stageProgress(rows: OrderStageRow[]): { done: number; total: number } {
  const marked = new Set(rows.map((r) => r.stage));
  return { done: marked.size, total: ORDER_STAGES.length };
}

/** Последний отмеченный этап — то, что показывается в свёрнутой карточке. */
export function lastStage(rows: OrderStageRow[]): OrderStageRow | null {
  if (rows.length === 0) return null;
  // Порядок важен именно из списка, а не по времени: мастер мог отметить
  // «отделку», забыв про «пошив», — показываем дальний по списку
  const order = ORDER_STAGES.map((s) => s.key);
  return [...rows].sort((a, b) => order.indexOf(a.stage) - order.indexOf(b.stage)).at(-1) ?? null;
}
