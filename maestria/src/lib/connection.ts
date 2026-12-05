import { useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

/**
 * Есть ли связь с сервером — одно общее знание на всё приложение.
 *
 * Без него пропавший интернет выглядел как поломка: каждое нажатие
 * заканчивалось своей ошибкой под своей кнопкой («Не удалось сохранить…»,
 * «Не удалось отправить…»), и человек не понимал, что дело не в приложении
 * и не в нём. Одна спокойная строка сверху объясняет всё разом.
 *
 * Узнаём двумя путями:
 * — браузер сам сообщает о пропаже и возвращении сети (online/offline);
 * — каждый запрос к базе идёт через trackedFetch: сетевая ошибка значит
 *   «связи нет», любой ответ сервера — «связь есть». Это работает и на
 *   телефоне, где отдельной библиотеки слежения за сетью у нас нет.
 *
 * Пока связи нет, раз в 10 секунд тихо проверяем, не вернулась ли она:
 * иначе плашка висела бы до первого нажатия человека.
 */
let offline = false;
const listeners = new Set<() => void>();
let probeTimer: ReturnType<typeof setInterval> | null = null;
let probeUrl: string | null = null;
let probeHeaders: Record<string, string> = {};

function set(next: boolean) {
  if (next === offline) return;
  offline = next;
  if (offline) startProbe();
  else stopProbe();
  listeners.forEach((l) => l());
}

function startProbe() {
  if (probeTimer || !probeUrl) return;
  probeTimer = setInterval(() => {
    // Через обычный fetch, а не trackedFetch: результат разбираем сами
    fetch(probeUrl as string, { headers: probeHeaders, cache: 'no-store' })
      .then(() => set(false))
      .catch(() => {});
  }, 10000);
}

function stopProbe() {
  if (probeTimer) clearInterval(probeTimer);
  probeTimer = null;
}

/** Адрес для тихой проверки — лёгкий ответ самой базы. */
export function configureConnectionProbe(url: string, headers: Record<string, string>) {
  probeUrl = url;
  probeHeaders = headers;
}

/**
 * fetch для клиента базы: тот же запрос, но с отметкой о связи.
 *
 * Сетевая ошибка у fetch — это TypeError («Failed to fetch», «Network
 * request failed»). Ответ с кодом 4xx/5xx — не пропажа связи: сервер
 * ответил, просто отказал, и об этом скажет сам экран.
 */
export const trackedFetch: typeof fetch = async (input, init) => {
  try {
    const res = await fetch(input, init);
    set(false);
    return res;
  } catch (error) {
    // Запрос, который сам экран отменил (ушли со страницы), — не пропажа связи
    const aborted = error instanceof Error && error.name === 'AbortError';
    if (!aborted) void confirmOffline();
    throw error;
  }
};

/**
 * Сетевая ошибка одного запроса — ещё не пропажа связи: так же выглядит
 * запрос, который браузер не пропустил (CORS), например к функции базы,
 * которую ещё не развернули. Плашка мигала бы при живом интернете. Поэтому
 * переспрашиваем лёгким запросом к самой базе: не ответила и она — связи
 * правда нет.
 */
async function confirmOffline() {
  if (offline) return;
  if (!probeUrl) return set(true);
  try {
    await fetch(probeUrl, { headers: probeHeaders, cache: 'no-store' });
  } catch {
    set(true);
  }
}

if (Platform.OS === 'web' && typeof window !== 'undefined') {
  window.addEventListener('offline', () => set(true));
  window.addEventListener('online', () => set(false));
  if (typeof navigator !== 'undefined' && navigator.onLine === false) offline = true;
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** true — связи с сервером сейчас нет. */
export function useOffline(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => offline,
    // При серверной отрисовке сети «нет» не бывает: страница только собирается
    () => false,
  );
}

/** Для обычного кода вне компонентов: переводчик ошибок, например. */
export function isOffline(): boolean {
  return offline;
}
