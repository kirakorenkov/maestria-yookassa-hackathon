import { type SlotWithClient } from '@/features/fittings/types';

import { itemLabel } from './item-label';
import { type OrderWithClient } from './orders';

/**
 * Дела мастера по дням: примерки и сроки сдачи в одном ряду.
 *
 * Порознь они уже есть — примерки в «Слотах», сроки внутри заказов, — и
 * ровно поэтому мастер их регулярно сталкивает: примерка живёт во времени,
 * срок в дате, и вместе они не показаны нигде. «Моя загрузка» отвечает на
 * другой вопрос («когда смогу взяться») и считает неделями, а здесь нужен
 * день: во сколько прийти, что отдать.
 *
 * День здесь — местный день календаря, а не отрезок всемирного времени.
 * Ключ собирается из чисел местной даты: у строки «2026-09-20», прочитанной
 * как дата, восточнее Гринвича получается предыдущий день, и дело уезжает
 * в чужие сутки.
 */

export type CalendarKind = 'fitting' | 'deadline';

export interface CalendarItem {
  id: string;
  kind: CalendarKind;
  /** Ключ дня «ГГГГ-ММ-ДД» по местному времени */
  day: string;
  /** Во сколько — только у примерки: у срока времени нет, есть день */
  time: string | null;
  /** Кого касается: имя клиента */
  who: string;
  /** Что именно: вещь или номер заказа */
  what: string;
  /** Куда ведёт нажатие */
  orderId: string | null;
  /** Для порядка внутри дня */
  at: number;
}

/** Ключ дня по местному времени. */
export function dayKey(d: Date): string {
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${m}-${day}`;
}

/** Понедельник той недели, в которую попадает день. */
export function weekStart(d: Date): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  // getDay(): 0 — воскресенье. У нас неделя с понедельника, поэтому
  // воскресенье отступает на шесть дней назад, а не на минус один вперёд
  const shift = (out.getDay() + 6) % 7;
  out.setDate(out.getDate() - shift);
  return out;
}

/** Сдвиг на сколько-то дней, без правки исходной даты. */
export function addDays(d: Date, days: number): Date {
  const out = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  out.setDate(out.getDate() + days);
  return out;
}

const HH_MM = new Intl.DateTimeFormat('ru-RU', { hour: '2-digit', minute: '2-digit' });

/**
 * Собрать дела из того, что уже есть в базе: занятые слоты примерок и сроки
 * живых заказов.
 *
 * Свободные слоты сюда не попадают: это не дело, а предложение. Им место на
 * экране «Слоты для примерки», где ими и управляют.
 *
 * Сроки берём только у заказов в работе. У отправленной заявки срока ещё
 * нет, у сданной он уже ничего не значит, а отклонённая и отменённая
 * засоряли бы календарь тем, чего не будет.
 */
export function buildCalendar(
  orders: OrderWithClient[],
  slots: SlotWithClient[],
): Record<string, CalendarItem[]> {
  const out: Record<string, CalendarItem[]> = {};

  const push = (item: CalendarItem) => {
    if (!out[item.day]) out[item.day] = [];
    out[item.day].push(item);
  };

  /**
   * Примерка по отменённому заказу — не дело, а мусор.
   *
   * Слот остаётся занятым и после того, как заказ отклонили или отменили:
   * запись живёт своей строкой в базе. В календаре это выглядело как живая
   * примерка, на которую надо прийти, — и мастер держал под неё время.
   * Прошедшие примерки по сданным заказам оставляем: они были.
   */
  const dead = new Set(
    orders.filter((o) => o.status === 'declined' || o.status === 'cancelled').map((o) => o.id),
  );

  for (const slot of slots) {
    if (!slot.order_id || dead.has(slot.order_id)) continue;
    const at = new Date(slot.starts_at);
    if (Number.isNaN(at.getTime())) continue;

    push({
      id: `fitting-${slot.id}`,
      kind: 'fitting',
      day: dayKey(at),
      time: HH_MM.format(at),
      who: slot.client?.full_name ?? 'Клиент',
      what: 'Примерка',
      orderId: slot.order_id,
      at: at.getHours() * 60 + at.getMinutes(),
    });
  }

  for (const order of orders) {
    if (order.status !== 'accepted' && order.status !== 'in_progress') continue;
    if (!order.deadline) continue;

    const [y, m, d] = order.deadline.split('-').map(Number);
    if (!y || !m || !d) continue;

    push({
      id: `deadline-${order.id}`,
      kind: 'deadline',
      day: dayKey(new Date(y, m - 1, d)),
      time: null,
      who: order.client?.full_name ?? 'Клиент',
      what: itemLabel(order.description, 40),
      orderId: order.id,
      // Срок в конце дня: примерка в этот день случится раньше, чем сдача
      at: 24 * 60,
    });
  }

  for (const day of Object.keys(out)) {
    out[day].sort((a, b) => a.at - b.at);
  }

  return out;
}
