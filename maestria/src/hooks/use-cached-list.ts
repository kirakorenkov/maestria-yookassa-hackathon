import { useEffect, useState } from 'react';

import { loadScreenCache, readScreenCache, writeScreenCache } from '@/lib/screen-cache';

/**
 * Список, который показывается сразу, а обновляется в фоне.
 *
 * Экраны со списками устроены одинаково: состояние `items`, состояние
 * `loading` и запрос при открытии вкладки. Пока запрос идёт, человек видит
 * скелет — даже если этот же список он смотрел минуту назад, а вкладка
 * просто размонтировалась при уходе.
 *
 * Хук меняет только начало: если известно, что показывали в прошлый раз,
 * оно и рисуется, а `loading` сразу false. Запрос при этом никто не
 * отменяет — он уходит как обычно и молча заменяет данные, когда ответит.
 * Свежесть не страдает, пропадает только ожидание.
 *
 * Ключ обязан содержать id человека: на общем компьютере следующий вошедший
 * не должен увидеть чужой список (см. lib/screen-cache).
 */
export function useCachedList<T>(key: string | null) {
  // Из памяти — синхронно, ещё до первого кадра: переход между вкладками
  // внутри одного захода не должен моргать вовсе
  const [items, setItems] = useState<T[]>(() => (key ? readScreenCache<T[]>(key) ?? [] : []));
  const [loading, setLoading] = useState(() => !(key && readScreenCache<T[]>(key)));

  // С диска — через мгновение: это спасает обновление страницы, когда память
  // пуста, но список всё равно появляется раньше ответа сети
  useEffect(() => {
    if (!key) return;
    let alive = true;

    loadScreenCache<T[]>(key).then((saved) => {
      if (!alive || !saved) return;
      setItems((current) => (current.length > 0 ? current : saved));
      setLoading(false);
    });

    return () => {
      alive = false;
    };
  }, [key]);

  /** Показать пришедшее из сети и запомнить его на следующий раз. */
  function put(next: T[]) {
    setItems(next);
    setLoading(false);
    if (key) writeScreenCache(key, next);
  }

  return { items, loading, put };
}
