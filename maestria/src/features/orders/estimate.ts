import { supabase } from '@/lib/supabase';

/**
 * Смета по заказу: цена строками, а не одним числом.
 *
 * Главный спор в пошиве — «почему так дорого»: из одной цифры не видно, что
 * половина суммы это ткань, которую мастер покупает на свои. Разбор снимает
 * спор до того, как он начался, и мастеру проще назвать честную цену.
 *
 * Итог сметы держит база: orders.price пересчитывается триггером по строкам
 * (см. supabase/ESTIMATE.sql). Отдельно цену мастер не правит — иначе два
 * источника правды разъедутся, и клиент увидит смету на 12 000 при цене
 * 15 000.
 */

/** Виды строк — списком, а не свободным текстом: иначе «ткань», «Ткани» и
 *  «матерьял» станут тремя разными вещами, и ничего потом не посчитать. */
export type EstimateKind =
  | 'fabric'
  | 'notions'
  | 'supplies'
  | 'delivery'
  | 'work'
  | 'rush'
  | 'other';

/**
 * Порядок — как складывается себестоимость: сперва то, что мастер покупает на
 * свои, потом его труд, потом надбавки. Спор «почему так дорого» почти всегда
 * про первую часть, и она должна идти первой.
 *
 * Список должен совпадать с `check (kind in (...))` в supabase/ESTIMATE.sql:
 * новый вид без правки констрейнта база просто не примет.
 */
export const ESTIMATE_KINDS: { key: EstimateKind; label: string; hint: string }[] = [
  { key: 'fabric', label: 'Ткань', hint: 'например: шерсть, 3 м' },
  { key: 'notions', label: 'Фурнитура', hint: 'пуговицы, молния, подклад' },
  // Расходники отделены от фурнитуры не ради дробности: фурнитура видна в
  // готовой вещи, а нитки, дублерин и обслуживание машины — нет, и вопрос
  // «за что это?» возникает именно к ним
  { key: 'supplies', label: 'Расходники', hint: 'нитки, дублерин, иглы, обслуживание машины' },
  { key: 'delivery', label: 'Логистика', hint: 'закупка и доставка ткани, отправка готового' },
  { key: 'work', label: 'Работа', hint: 'раскрой, пошив, примерки' },
  { key: 'rush', label: 'Срочность', hint: 'надбавка за срок' },
  { key: 'other', label: 'Другое', hint: 'всё, что не подошло выше' },
];

export const ESTIMATE_LABEL: Record<EstimateKind, string> = ESTIMATE_KINDS.reduce(
  (acc, k) => ({ ...acc, [k.key]: k.label }),
  {} as Record<EstimateKind, string>,
);

export interface EstimateItem {
  id: string;
  order_id: string;
  kind: EstimateKind;
  title: string | null;
  amount: number;
  sort: number;
}

/** Строка, которую мастер ещё не сохранил: id у неё появится в базе. */
export interface EstimateDraftItem {
  kind: EstimateKind;
  title: string;
  amount: string; // в поле ввода живёт текст, а не число
}

export async function getEstimate(orderId: string): Promise<EstimateItem[]> {
  const { data, error } = await supabase
    .from('order_estimate_items')
    .select('*')
    .eq('order_id', orderId)
    .order('sort', { ascending: true });

  if (error || !data) return [];
  return data as EstimateItem[];
}

/** Сметы сразу по нескольким заказам — для списка заявок одним запросом. */
export async function getEstimates(orderIds: string[]): Promise<Record<string, EstimateItem[]>> {
  if (orderIds.length === 0) return {};

  const { data, error } = await supabase
    .from('order_estimate_items')
    .select('*')
    .in('order_id', orderIds)
    .order('sort', { ascending: true });

  if (error || !data) return {};

  const byOrder: Record<string, EstimateItem[]> = {};
  for (const row of data as EstimateItem[]) {
    (byOrder[row.order_id] ??= []).push(row);
  }
  return byOrder;
}

/**
 * Заменить смету целиком.
 *
 * Мастер сохраняет смету как один документ, чтобы база пересчитала
 * окончательную сумму один раз и сохранила согласие при прежней сумме.
 */
export async function replaceEstimate(
  orderId: string,
  items: EstimateDraftItem[],
): Promise<{ error: Error | null }> {
  const rows = items
    .map((item, index) => ({
      order_id: orderId,
      kind: item.kind,
      title: item.title.trim() || null,
      amount: parseInt(item.amount.replace(/[^0-9]/g, ''), 10) || 0,
      sort: index,
    }))
    .filter((row) => row.amount > 0);

  const saved = await supabase.rpc('replace_order_estimate', {
    p_order_id: orderId,
    p_items: rows,
  });
  if (saved.error?.code !== 'PGRST202') return { error: saved.error as Error | null };

  // Пока новый SQL не применён, сохраняем прежний способ. Старые строки
  // убираем только после записи новых, чтобы заказ не остался без сметы.
  const existing = await supabase.from('order_estimate_items').select('id').eq('order_id', orderId);
  if (existing.error) return { error: existing.error as Error };
  const oldIds = ((existing.data as { id: string }[] | null) ?? []).map((r) => r.id);

  if (rows.length > 0) {
    const inserted = await supabase.from('order_estimate_items').insert(rows);
    if (inserted.error) return { error: inserted.error as Error };
  }

  if (oldIds.length > 0) {
    const removed = await supabase.from('order_estimate_items').delete().in('id', oldIds);
    if (removed.error) return { error: removed.error as Error };
  }

  return { error: null };
}

export function estimateTotal(items: { amount: number }[]): number {
  return items.reduce((sum, item) => sum + item.amount, 0);
}

/**
 * Согласованная смета: снимок того, что клиент принял.
 *
 * Строки сметы живут в одном экземпляре — мастер их правит, и прежние
 * исчезают. Согласие клиента при этом сбрасывается, и его спрашивают заново,
 * но сослаться ему не на что: «мы договаривались на двенадцать» упирается в
 * то, что двенадцати больше нигде нет. Снимок делает база в момент согласия
 * (см. supabase/ESTIMATE_HISTORY.sql).
 */
export interface AgreedEstimate {
  id: string;
  order_id: string;
  version: number;
  total: number;
  items: { kind: EstimateKind; title: string | null; amount: number; sort: number }[];
  agreed_at: string;
}

/** Что клиент согласовывал по этому заказу — от свежего к старому. */
export async function getAgreedEstimates(orderId: string): Promise<AgreedEstimate[]> {
  const { data, error } = await supabase
    .from('order_agreed_estimates')
    .select('*')
    .eq('order_id', orderId)
    .order('version', { ascending: false });

  // Пустой список и при ошибке: пока SQL не применён, таблицы нет, и экран
  // должен работать как раньше, а не падать
  if (error || !data) return [];
  return data as AgreedEstimate[];
}
