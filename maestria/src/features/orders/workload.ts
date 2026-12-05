import { type FittingSlot } from '@/features/fittings/types';
import { type OrderWithClient } from './orders';

/**
 * Загрузка мастера по неделям.
 *
 * У мастера есть сроки заказов и назначенные примерки, но нет ответа на
 * вопрос «сколько я уже на себя взял». Лишнее берут не по жадности, а
 * потому что не видят картины: три заказа со сроком в одну неделю по
 * отдельности выглядят безобидно.
 *
 * Срыв срока — самый быстрый способ потерять репутацию, поэтому считаем не
 * «сколько заказов всего», а «сколько сдач приходится на каждую неделю».
 */

/** Сколько сдач в неделю считаем плотной загрузкой. */
const BUSY_FROM = 3;

export interface WeekLoad {
  /** Понедельник этой недели */
  start: Date;
  /** Сдачи заказов на этой неделе */
  deadlines: { orderId: string; number: number; clientName: string; deadline: string }[];
  /** Назначенные примерки на этой неделе */
  fittings: number;
  busy: boolean;
}

/** Понедельник недели, в которую попадает дата. */
export function weekStart(date: Date): Date {
  const d = new Date(date);
  d.setHours(0, 0, 0, 0);
  // getDay(): 0 — воскресенье. У нас неделя начинается с понедельника
  const shift = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - shift);
  return d;
}

export function buildWorkload(
  orders: OrderWithClient[],
  slots: FittingSlot[],
  weeks = 6,
): WeekLoad[] {
  const first = weekStart(new Date());

  const result: WeekLoad[] = Array.from({ length: weeks }, (_, i) => {
    const start = new Date(first);
    start.setDate(start.getDate() + i * 7);
    return { start, deadlines: [], fittings: 0, busy: false };
  });

  const indexOf = (iso: string): number => {
    const target = weekStart(new Date(iso)).getTime();
    return result.findIndex((w) => w.start.getTime() === target);
  };

  // Считаем только живые заказы: выполненный и отменённый ничего не занимают
  for (const order of orders) {
    if (!order.deadline) continue;
    if (order.status !== 'accepted' && order.status !== 'in_progress') continue;

    const i = indexOf(order.deadline);
    if (i < 0) continue;

    result[i].deadlines.push({
      orderId: order.id,
      number: order.number,
      clientName: order.client?.full_name ?? 'Клиент',
      deadline: order.deadline,
    });
  }

  for (const slot of slots) {
    if (!slot.order_id) continue; // свободное окно загрузкой не считается
    const i = indexOf(slot.starts_at);
    if (i >= 0) result[i].fittings += 1;
  }

  for (const week of result) {
    week.busy = week.deadlines.length >= BUSY_FROM;
  }

  return result;
}

/**
 * Первая неделя, где сдач меньше плотного порога, — «когда я смогу взяться».
 * Это то самое число, которое мастер называет клиенту, и до сих пор он
 * называл его по памяти.
 */
export function firstFreeWeek(weeks: WeekLoad[]): WeekLoad | null {
  return weeks.find((w) => !w.busy) ?? null;
}

/** «14–20 июля» */
export function formatWeek(start: Date): string {
  const end = new Date(start);
  end.setDate(end.getDate() + 6);

  const sameMonth = start.getMonth() === end.getMonth();
  const dayMonth = (d: Date) => d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

  return sameMonth
    ? `${start.getDate()}–${dayMonth(end)}`
    : `${dayMonth(start)} — ${dayMonth(end)}`;
}

/** Эта неделя, следующая или дальняя — чтобы не считать даты глазами. */
export function weekTitle(start: Date, index: number): string {
  if (index === 0) return 'Эта неделя';
  if (index === 1) return 'Следующая';
  return formatWeek(start);
}
