/**
 * Один запрос на всех, пока он в пути.
 *
 * Экран собран из частей, и каждая сама просит у базы то, что ей нужно. На
 * вкладке «Заказы» список заказов уходил трижды за одно открытие: сам
 * список, плашка «оцените работу» и счётчик на значке вкладки. Каждый запрос
 * — отдельный путь до сервера, а на мобильном интернете это заметные доли
 * секунды.
 *
 * Здесь одинаковые запросы, заданные одновременно, склеиваются: второй и
 * третий получают ответ первого. Хранится ответ только пока запрос в пути —
 * как только он пришёл, следующий вызов снова идёт в базу. Поэтому
 * устаревших данных после правки не бывает, в отличие от кэша на время.
 *
 * Каждый получает свою копию: ответ общий, и если одна часть экрана
 * поправит свой список (добавит в избранное), у соседей он не должен
 * меняться сам собой.
 */
export function shareInFlight<A extends unknown[], R>(
  fn: (...args: A) => Promise<R>,
  copy: (value: R) => R,
): (...args: A) => Promise<R> {
  const pending = new Map<string, Promise<R>>();
  return (...args: A) => {
    const key = JSON.stringify(args);
    let p = pending.get(key);
    if (!p) {
      p = fn(...args).finally(() => pending.delete(key));
      pending.set(key, p);
    }
    return p.then(copy);
  };
}

export const copyArray = <T>(value: T[]): T[] => value.slice();
export const copySet = <T>(value: Set<T>): Set<T> => new Set(value);
export const copyObject = <T extends object | null>(value: T): T =>
  (value ? { ...value } : value) as T;
