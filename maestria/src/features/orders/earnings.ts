import { type Order } from './types';

/**
 * Деньги мастера: сколько сдано за месяц и за год.
 *
 * Отдельным файлом, а не внутри экрана, по одной причине: «заработано» —
 * это утверждение о деньгах, и считать его надо в одном месте и одинаково.
 * Как только такая же цифра понадобится в отчёте или в профиле, разошедшиеся
 * копии дадут разные суммы, а верить человек перестанет обеим.
 *
 * Считаем только по выполненным заказам с согласованной ценой: заказ, где
 * цену так и не назвали, деньгами не был.
 */

/**
 * Когда заказ закрыт.
 *
 * Столбца `completed_at` в базе пока нет, и пока его нет, за дату сдачи
 * сходит последняя правка заказа: у закрытого заказа она почти всегда и есть
 * его закрытие. Как только столбец появится, эта функция начнёт брать его —
 * менять экраны не придётся.
 */
export function completedAt(o: Order): string {
  return o.completed_at ?? o.updated_at ?? o.created_at;
}

function sumCompleted(orders: Order[], within: (d: Date) => boolean): number {
  return orders.reduce((sum, o) => {
    if (o.status !== 'completed' || o.price == null) return sum;
    const day = new Date(completedAt(o));
    return within(day) ? sum + o.price : sum;
  }, 0);
}

export interface Earnings {
  /** Сумма за текущий календарный месяц */
  month: number;
  /** Сколько заказов сдано в этом месяце */
  monthOrders: number;
  /** Сумма с 1 января */
  year: number;
}

/**
 * Месяц, а не «всего за время».
 *
 * Сумма за всё время не меняется неделями и перестаёт быть новостью: мастер
 * видит одно и то же число и перестаёт его замечать. Месяц — живая величина,
 * ради которой на экран и заходят.
 */
export function earnings(orders: Order[], now = new Date()): Earnings {
  const month = now.getMonth();
  const year = now.getFullYear();

  const inMonth = (d: Date) => d.getFullYear() === year && d.getMonth() === month;

  return {
    month: sumCompleted(orders, inMonth),
    monthOrders: orders.filter(
      (o) => o.status === 'completed' && o.price != null && inMonth(new Date(completedAt(o))),
    ).length,
    year: sumCompleted(orders, (d) => d.getFullYear() === year),
  };
}

/** «68 000 ₽» — разряды пробелами, как везде в приложении. */
export function money(value: number): string {
  return `${value.toLocaleString('ru-RU')} ₽`;
}
