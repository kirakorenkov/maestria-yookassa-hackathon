/**
 * Срок ответа мастера — по фактам, а не по обещанию.
 *
 * Клиент отправляет заявку и остаётся в тишине: сколько ждать, неясно. Слово
 * мастера тут ничего не стоит, поэтому срок считается базой по его прошлым
 * ответам (медиана — один отпуск не должен портить картину навсегда), а
 * приложение только рассказывает это человеческим языком.
 */

/** Со скольких отвеченных заявок показываем срок. */
const ENOUGH_ANSWERS = 3;

/**
 * Общее для всех видов ниже: округляем ВВЕРХ и до крупных делений.
 *
 * Обещание «за 47 минут» звучит как гарантия, которой у нас нет, и любое
 * опоздание читается как обман. Лучше пообещать час и ответить за сорок
 * минут. И пусто, если ответов слишком мало: срок по одной заявке — это не
 * срок, а совпадение.
 */

/** Короткий вид для карточки в списке: там нет места на целую фразу. */
export function formatResponseShort(minutes: number | null, answered: number): string | null {
  if (minutes == null || answered < ENOUGH_ANSWERS) return null;

  if (minutes <= 15) return 'ответ ~15 мин';
  if (minutes <= 60) return 'ответ за час';
  if (minutes <= 180) return 'ответ за 2–3 часа';
  if (minutes <= 60 * 24) return 'ответ за день';
  if (minutes <= 60 * 24 * 3) return 'ответ за 2–3 дня';
  return 'отвечает медленно';
}

/**
 * Значение для полосы статистики на карточке мастера: «до часа», «2–3 дня».
 *
 * Рядом стоят две колонки с числами — «12 / лет опыта» и «34 / работы», — и
 * в третьей раньше оказывалась целая фраза «в течение часа», набранная тем
 * же крупным шрифтом цифр. Она ломалась на две строки, тянула колонку вверх
 * и сбивала полосу: два аккуратных числа и приплюснутый хвост фразы.
 *
 * Поэтому здесь не сокращение длинной фразы, а свой короткий вид: величина
 * сверху, слово «ответ» подписью снизу — ровно как «12» и «лет опыта».
 */
export function formatResponseValue(minutes: number | null, answered: number): string | null {
  if (minutes == null || answered < ENOUGH_ANSWERS) return null;

  if (minutes <= 15) return '15 мин';
  if (minutes <= 60) return 'до часа';
  if (minutes <= 180) return '2–3 часа';
  if (minutes <= 60 * 24) return 'за день';
  if (minutes <= 60 * 24 * 3) return '2–3 дня';
  return 'дольше';
}

/**
 * Сколько заявка уже ждёт ответа: «ждёт 2 дня».
 *
 * Показываем обеим сторонам, и это намеренно: клиент видит, что молчание
 * замечено, а мастер — что счётчик идёт. Молчание перестаёт быть незаметным.
 */
export function formatWaiting(createdAt: string): string {
  const minutes = Math.max(0, Math.round((Date.now() - new Date(createdAt).getTime()) / 60000));

  if (minutes < 60) return `ждёт ${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')}`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `ждёт ${hours} ${plural(hours, 'час', 'часа', 'часов')}`;

  const days = Math.floor(hours / 24);
  return `ждёт ${days} ${plural(days, 'день', 'дня', 'дней')}`;
}

/** Заявка молчит дольше суток — это уже повод забеспокоиться обеим сторонам. */
export function isWaitingTooLong(createdAt: string): boolean {
  return Date.now() - new Date(createdAt).getTime() > 24 * 60 * 60 * 1000;
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
