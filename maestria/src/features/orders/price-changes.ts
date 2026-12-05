import { supabase } from '@/lib/supabase';

/**
 * Почему цена изменилась.
 *
 * Смета у нас согласовывается: мастер называет сумму, клиент принимает или
 * отклоняет, принятое сохраняется снимком. Не хватало причины — мастер менял
 * сумму молча, у клиента просто заново загоралось «подтвердите цену», и
 * объяснение приходилось искать в переписке, если оно там вообще было.
 *
 * Причина выбирается из списка, а не пишется словами. Две выгоды. По
 * свободному тексту ничего не сгруппировать — а нам важно знать, из-за чего
 * на площадке чаще всего дорожает. И главное: список сам подсказывает
 * мастеру, что объяснение вообще требуется. Пояснение словами остаётся, но
 * отдельной строкой и необязательно.
 */

export type PriceReason =
  | 'fabric'
  | 'work_added'
  | 'design_changed'
  | 'miscalculated'
  | 'discount'
  | 'other';

/**
 * Формулировки — от лица мастера, который объясняет клиенту.
 *
 * Не «удорожание материалов», а «ткань вышла дороже, чем считали»: человек
 * читает это в тот момент, когда у него просят больше денег, и казённый
 * язык здесь читается как попытка спрятаться за словами.
 *
 * Список должен совпадать с `check (reason in (...))` в
 * supabase/PRICE_CHANGES.sql: новую причину без правки проверки база не
 * примет.
 */
export const PRICE_REASONS: { key: PriceReason; label: string; hint: string }[] = [
  {
    key: 'fabric',
    label: 'Ткань или фурнитура вышли дороже',
    hint: 'посчитали по прайсу, а в лавке цена другая',
  },
  {
    key: 'work_added',
    label: 'Добавилась работа',
    hint: 'по вашей просьбе или вскрылось при раскрое',
  },
  {
    key: 'design_changed',
    label: 'Изменили фасон',
    hint: 'другой крой, отделка, детали',
  },
  {
    key: 'miscalculated',
    label: 'Ошибка в моём расчёте',
    hint: 'посчитал неверно, признаю',
  },
  {
    key: 'discount',
    label: 'Снижаю цену',
    hint: 'скидка или часть работы не понадобилась',
  },
  { key: 'other', label: 'Другое', hint: 'объясню словами ниже' },
];

export const PRICE_REASON_LABEL: Record<PriceReason, string> = Object.fromEntries(
  PRICE_REASONS.map((r) => [r.key, r.label]),
) as Record<PriceReason, string>;

export interface PriceChange {
  id: string;
  order_id: string;
  author_id: string;
  old_price: number | null;
  new_price: number;
  reason: PriceReason;
  comment: string | null;
  created_at: string;
}

/**
 * Записать, что цена изменилась и почему.
 *
 * Отдельным вызовом, а не внутри сохранения цены: сама цена должна лечь в
 * заказ даже если запись о причине не пройдёт. Потерять объяснение
 * досадно, не сохранить цену — сломать заказ.
 */
export async function logPriceChange(input: {
  orderId: string;
  authorId: string;
  oldPrice: number | null;
  newPrice: number;
  reason: PriceReason;
  comment?: string;
}): Promise<void> {
  const comment = input.comment?.trim();

  await supabase.from('order_price_changes').insert({
    order_id: input.orderId,
    author_id: input.authorId,
    old_price: input.oldPrice,
    new_price: input.newPrice,
    reason: input.reason,
    comment: comment ? comment.slice(0, 300) : null,
  });
}

/**
 * История изменений цены, свежие первыми.
 *
 * Пустой список и при ошибке: пока SQL не применён, таблицы нет, и экран
 * заказа должен работать как раньше, а не падать.
 */
export async function getPriceChanges(orderId: string): Promise<PriceChange[]> {
  const { data, error } = await supabase
    .from('order_price_changes')
    .select('*')
    .eq('order_id', orderId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as PriceChange[];
}

/** «стало дороже на 2 400 ₽» / «стало дешевле на 500 ₽» — словами. */
export function formatPriceDelta(oldPrice: number | null, newPrice: number): string | null {
  if (oldPrice == null || oldPrice === newPrice) return null;

  const diff = Math.abs(newPrice - oldPrice).toLocaleString('ru-RU');
  return newPrice > oldPrice ? `дороже на ${diff} ₽` : `дешевле на ${diff} ₽`;
}
