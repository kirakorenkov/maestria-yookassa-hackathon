/**
 * Даты словами.
 *
 * «03.09.2026, 14:00» — это не время, это шифр: чтобы понять, когда
 * примерка, человек должен вспомнить сегодняшнее число и вычесть. На экране
 * слотов таких строк подряд шесть, и каждую приходится пересчитывать заново.
 *
 * Слово считает за него: «завтра, 14:00» понятно без арифметики. Дальше
 * трёх дней слова кончаются — там уже честнее число, но месяцем, а не
 * точками: «8 сентября» читается с одного взгляда, «08.09» надо разбирать.
 *
 * Год дописываем только чужой. «3 сентября 2026» в сентябре 2026-го —
 * лишний шум: год человек и так знает, а длинная строка ломает вёрстку
 * узких карточек.
 */

/** Родительный падеж: «3 сентября», а не «3 сентябрь». */
const MONTHS_OF = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

/** Сокращения для тесных мест — списка переписок, где на отметку 40 точек. */
const MONTHS_SHORT = [
  'янв', 'фев', 'мар', 'апр', 'мая', 'июн',
  'июл', 'авг', 'сен', 'окт', 'ноя', 'дек',
];

/**
 * Винительный падеж с предлогом: «в пятницу», «во вторник».
 *
 * Готовыми строками, а не сборкой из «в» + названия дня: у вторника предлог
 * другой («во»), а среда и пятница меняют окончание. Собирать это правилами
 * дороже, чем выписать семь строк один раз.
 */
const WEEKDAY_ON = [
  'в воскресенье', 'в понедельник', 'во вторник', 'в среду',
  'в четверг', 'в пятницу', 'в субботу',
];

/** Полночь этого дня — чтобы считать разницу в сутках календаря, а не в часах. */
function midnight(d: Date): number {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
}

/**
 * Сколько календарных дней между датой и сегодня.
 *
 * Именно календарных: без этого «сегодня в 23:50» и «завтра в 00:10»
 * различались бы двадцатью минутами и обе назывались бы «сегодня».
 */
function daysFromToday(d: Date, now: Date): number {
  return Math.round((midnight(d) - midnight(now)) / 86400000);
}

/** «3 сентября», к чужому году — «3 сентября 2027». */
function dayMonth(d: Date, now: Date): string {
  const base = `${d.getDate()} ${MONTHS_OF[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** «14:00» */
export function formatTime(iso: string | Date): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/**
 * День словами — для того, что впереди: примерка, срок, свободный слот.
 *
 * Ближайшую неделю называем днём недели («в пятницу»), потому что человек
 * планирует неделями и знает, что у него в пятницу. Дальше — числом: «через
 * двенадцать дней» никому ни о чём не говорит, а «15 сентября» говорит.
 *
 * Прошедшее сюда не отдаём: «в пятницу» о прошлом читается как о будущем.
 *
 * `weekday: false` — для строк, где перед днём стоит предлог: «Готово до
 * пятницы» требует родительного падежа, а готовая форма «в пятницу» даёт
 * «готово до в пятницу». Падежи русского языка строкой не склеиваются, и
 * вместо семи форм на каждый предлог проще в таких местах остаться при
 * числе: «Готово до 12 сентября» — правильно при любом предлоге.
 */
/**
 * Дата из базы → день по местному календарю.
 *
 * Колонка типа `date` приходит строкой «2026-09-20», и `new Date` читает её
 * как полночь по всемирному времени. Западнее Гринвича это уже вечер
 * предыдущего дня — срок «до 20 сентября» превращался в «до 19 сентября».
 * Поэтому такую строку собираем из чисел, а полную отметку времени
 * («2026-09-20T14:00:00+03:00») отдаём как есть: в ней пояс указан.
 */
export function parseDay(value: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return m ? new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : new Date(value);
}

export function formatWhenDay(
  iso: string | Date,
  { weekday = true, now = new Date() }: { weekday?: boolean; now?: Date } = {},
): string {
  const d = typeof iso === 'string' ? parseDay(iso) : iso;
  const days = daysFromToday(d, now);
  if (days === 0) return 'сегодня';
  if (days === 1) return 'завтра';
  if (days === 2) return 'послезавтра';
  if (weekday && days > 2 && days <= 6) return WEEKDAY_ON[d.getDay()];
  if (days === -1) return 'вчера';
  return dayMonth(d, now);
}

/** «завтра, 14:00» — день словами и время. */
export function formatWhen(
  iso: string | Date,
  opts: { weekday?: boolean; now?: Date } = {},
): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${formatWhenDay(d, opts)}, ${formatTime(d)}`;
}

/**
 * День того, что уже случилось: заявка, отзыв, смена цены.
 *
 * Дней недели здесь нет намеренно — см. formatWhenDay: у прошлого и будущего
 * «в пятницу» звучит одинаково, и человек не поймёт, была примерка или будет.
 */
export function formatPastDay(iso: string | Date, { now = new Date() } = {}): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const days = daysFromToday(d, now);
  if (days === 0) return 'сегодня';
  if (days === -1) return 'вчера';
  if (days === -2) return 'позавчера';
  return dayMonth(d, now);
}

/** «вчера, 14:03» — прошедшее с точным временем. */
export function formatPast(iso: string | Date, { now = new Date() } = {}): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  return `${formatPastDay(d, { now })}, ${formatTime(d)}`;
}

/**
 * Отметка в списке: время у сегодняшнего, слово у вчерашнего, дальше «3 сен».
 *
 * Строка стоит в углу строки списка и не должна её раздвигать, поэтому
 * месяц сокращён, а год не пишется вовсе: в переписке годичной давности
 * важно «давно», а не «в каком году».
 */
export function formatStamp(iso: string | Date, { now = new Date() } = {}): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const days = daysFromToday(d, now);
  if (days === 0) return formatTime(d);
  if (days === -1) return 'вчера';
  return `${d.getDate()} ${MONTHS_SHORT[d.getMonth()]}`;
}


/** Предложный падеж: «в марте». */
const MONTHS_IN = [
  'январе', 'феврале', 'марте', 'апреле', 'мае', 'июне',
  'июле', 'августе', 'сентябре', 'октябре', 'ноябре', 'декабре',
];

/**
 * «в марте» — когда важен не день, а пора.
 *
 * Для давних дел точный день не значит ничего: «вы шили здесь 14 марта» и
 * «в марте» человек помнит одинаково, но месяц не заставляет вспоминать
 * число. Год дописывается только чужой — иначе строка каждый раз звучала бы
 * как справка из архива.
 */
export function formatMonthOf(iso: string | Date, { now = new Date() } = {}): string {
  const d = typeof iso === 'string' ? new Date(iso) : iso;
  const base = `в ${MONTHS_IN[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

/** «Завтра» в начале строки. Слова с большой буквы в языке нет — есть место в строке. */
export function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
