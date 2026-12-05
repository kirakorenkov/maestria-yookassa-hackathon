import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * Последнее, что экран уже показывал, — чтобы показать это снова сразу.
 *
 * Жалоба, из-за которой это появилось: «переходишь на вкладку — всё ещё
 * подгружается». Так и было. Вкладка при уходе размонтируется, состояние
 * пропадает, и на возврате экран начинал с пустоты: скелет, запрос, ожидание
 * сети — при том что ровно эти заказы человек видел минуту назад. После
 * обновления страницы то же самое.
 *
 * Работает по правилу «покажи известное, проверь в фоне»: экран рисуется
 * мгновенно из памяти, а запрос уходит параллельно и молча заменяет данные,
 * когда ответит. Скелет остаётся только для первого в жизни захода, когда
 * показывать действительно нечего.
 *
 * Два слоя. Память — на переходы между вкладками внутри одного захода,
 * мгновенная. Хранилище устройства — чтобы пережить обновление страницы;
 * оно асинхронное, поэтому данные оттуда приходят через мгновение после
 * первого кадра, но всё равно сильно раньше сети.
 *
 * ЧТО СЮДА КЛАСТЬ. Только то, что человек и так видит на своём экране:
 * его заказы, его переписки. Ключ обязан содержать id владельца — иначе на
 * общем компьютере следующий вошедший увидит чужое. И всё это стирается
 * при выходе (см. clearScreenCache): вход закончился — память о нём тоже.
 */

const PREFIX = 'screen-cache';

/** Дольше суток держать незачем: это ускорение показа, а не хранилище. */
const MAX_AGE_MS = 24 * 60 * 60 * 1000;

type Entry = { value: unknown; at: number };

const memory = new Map<string, Entry>();

const keyFor = (key: string) => `${PREFIX}:${key}`;

/** Что экран показывал в прошлый раз, или undefined. */
export function readScreenCache<T>(key: string): T | undefined {
  const hit = memory.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > MAX_AGE_MS) {
    memory.delete(key);
    return undefined;
  }
  return hit.value as T;
}

/**
 * То же, но с диска: переживает обновление страницы.
 *
 * Ответ асинхронный — на вебе это localStorage, но обёртка над ним всё
 * равно возвращает обещание. Заодно кладём прочитанное в память, чтобы
 * следующий заход был мгновенным.
 */
export async function loadScreenCache<T>(key: string): Promise<T | undefined> {
  const fromMemory = readScreenCache<T>(key);
  if (fromMemory !== undefined) return fromMemory;

  try {
    const raw = await AsyncStorage.getItem(keyFor(key));
    if (!raw) return undefined;

    const entry = JSON.parse(raw) as Entry;
    if (Date.now() - entry.at > MAX_AGE_MS) {
      await AsyncStorage.removeItem(keyFor(key));
      return undefined;
    }

    memory.set(key, entry);
    return entry.value as T;
  } catch {
    // Испорченная запись или закрытое хранилище — просто нет кэша
    return undefined;
  }
}

/** Запомнить то, что экран только что показал. */
export function writeScreenCache(key: string, value: unknown): void {
  const entry: Entry = { value, at: Date.now() };
  memory.set(key, entry);

  // На диск — молча и не дожидаясь: не записалось, значит в следующий раз
  AsyncStorage.setItem(keyFor(key), JSON.stringify(entry)).catch(() => {});
}

/**
 * Забыть всё. Зовётся при выходе из аккаунта.
 *
 * Не «почистим при следующем входе»: между выходом и следующим входом
 * компьютером может воспользоваться другой человек, и заказы предыдущего
 * не должны лежать у него под рукой.
 */
export async function clearScreenCache(): Promise<void> {
  memory.clear();
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mine = keys.filter((k) => k.startsWith(`${PREFIX}:`));
    if (mine.length > 0) await AsyncStorage.multiRemove(mine);
  } catch {
    // см. writeScreenCache
  }
}
