import { type ThemePalette } from '@/constants/design';
import { formatWhenDay } from '@/lib/dates';

import { type OrderStatus } from './types';

/**
 * Срок из базы (ГГГГ-ММ-ДД) словами: «завтра», «12 сентября».
 *
 * Собираем дату из чисел, а не из строки через `new Date(d)`: строку вида
 * «2026-09-20» браузер читает как всемирное время, и восточнее Гринвича она
 * превращается в предыдущий день. Срок — это день календаря, а не момент.
 *
 * Дня недели здесь нет: срок почти всегда стоит после предлога («до»,
 * «к»), а готовая форма «в пятницу» с предлогом не сочетается.
 */
export function formatDeadline(d: string): string {
  const [y, m, day] = d.split('-').map(Number);
  return formatWhenDay(new Date(y, m - 1, day), { weekday: false });
}

/** Дни, у которых есть имя: с ними предлог «до» не нужен. */
const NAMED_DAYS = new Set(['вчера', 'сегодня', 'завтра', 'послезавтра']);

/**
 * Срок вместе с предлогом: «сдать завтра», но «сдать до 12 сентября».
 *
 * Предлог отдан помощнику, потому что решает его именно дата: со словом
 * «завтра» он лишний («сдать до завтра» звучит как оговорка), с числом —
 * обязателен. Иначе это условие пришлось бы повторять в семи местах, где
 * срок показывают.
 */
export function deadlineWhen(d: string): string {
  const day = formatDeadline(d);
  return NAMED_DAYS.has(day) ? day : `до ${day}`;
}

/**
 * Срок словами и сколько до него осталось: «Готово до 20 сентября · 11 дней».
 *
 * Полоса этапов отвечает на вопрос «что происходит», но не на главный вопрос
 * заказчика — «когда мне ждать». За ним человек шёл в переписку и спрашивал
 * мастера, хотя дата уже стоит в заказе.
 *
 * Считаем по календарным дням, а не по часам: срок — это день, и «осталось
 * меньше суток» в последний день звучало бы тревожнее, чем есть на самом деле.
 *
 * Про просроченный срок пишем без обвинения: «срок был такого-то». Виноват
 * мастер или заказчик с поздними правками — из даты не видно, а карточка не
 * место для разбирательства.
 */
export function deadlineLine(deadline: string | null, now = new Date()): string | null {
  if (!deadline) return null;

  const [y, m, d] = deadline.split('-').map(Number);
  if (!y || !m || !d) return null;

  const target = new Date(y, m - 1, d);
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const days = Math.round((target.getTime() - today.getTime()) / 86400000);

  if (days < 0) return `Срок был ${formatDeadline(deadline)}`;
  if (days === 0) return 'Готово сегодня';
  if (days === 1) return 'Готово завтра';

  return `Готово ${deadlineWhen(deadline)} · ${days} ${dayWord(days)}`;
}

/** Прошёл ли срок: сегодняшний день ещё не просрочка, вчерашний — уже она. */
export function isDeadlinePast(deadline: string | null, now = new Date()): boolean {
  if (!deadline) return false;
  const [y, m, d] = deadline.split('-').map(Number);
  if (!y || !m || !d) return false;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return new Date(y, m - 1, d).getTime() < today.getTime();
}

/**
 * Короткая строка срока для сводок: «готово до 12 сентября» или «срок прошёл
 * 20 сентября».
 *
 * Экран заказа писал «готово до 20 сентября» и через четыре дня после этого
 * числа — спокойным серым, будто всё идёт по плану, хотя список заказов
 * рядом уже говорил «Срок был 20 сентября». Прошедшая дата с «до» читается
 * как будущая.
 */
export function deadlineShort(deadline: string, now = new Date()): string {
  return isDeadlinePast(deadline, now)
    ? `срок прошёл ${formatDeadline(deadline)}`
    : `готово ${deadlineWhen(deadline)}`;
}

/** «дней», «дня», «день» — по последним цифрам числа. */
function dayWord(n: number): string {
  const tens = n % 100;
  if (tens >= 11 && tens <= 14) return 'дней';
  const ones = n % 10;
  if (ones === 1) return 'день';
  if (ones >= 2 && ones <= 4) return 'дня';
  return 'дней';
}

/**
 * Единый источник подписей и цветов статусов заказа (для клиента и мастера).
 *
 * Раньше каждый статус был пастельной плашкой — шесть разных заливок на экране
 * складывались в радугу и перекрикивали и цену, и кнопки. Теперь цвет несёт
 * только точка 6×6, а подпись всегда чёрная: смысл читается, а экран молчит.
 *
 * Хранится имя цвета, а не сам цвет: код цвета, записанный здесь, застыл бы
 * навсегда и в тёмной теме остался бы от светлой. Имя же разворачивается
 * в цвет уже на экране, который знает про тему.
 */
export const ORDER_STATUS_INFO: Record<
  OrderStatus,
  { label: string; dot: keyof ThemePalette; ink: keyof ThemePalette; bg: keyof ThemePalette }
> = {
  pending: { label: 'Ожидает ответа', dot: 'warning', ink: 'accentAmber', bg: 'accentAmberBg' },
  accepted: { label: 'Принят', dot: 'success', ink: 'accentBlue', bg: 'accentBlueBg' },
  in_progress: { label: 'В работе', dot: 'brand', ink: 'accentPlum', bg: 'accentPlumBg' },
  completed: { label: 'Выполнен', dot: 'success', ink: 'accentGreen', bg: 'accentGreenBg' },
  declined: { label: 'Отклонён', dot: 'danger', ink: 'danger', bg: 'brandTint' },
  cancelled: { label: 'Отменён', dot: 'faint', ink: 'muted', bg: 'bgSoft' },
};
