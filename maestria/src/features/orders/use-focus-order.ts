import { useLocalSearchParams } from 'expo-router';
import { useEffect, useRef, useState, type RefObject } from 'react';
import { type FlatList } from 'react-native';

/**
 * Если пришли на экран заказов по «К заказу» из чата или уведомления
 * (?focus=<id>&n=<nonce>) — проскроллить к карточке и подсветить её.
 * nonce гарантирует срабатывание даже при повторном переходе к тому же заказу.
 *
 * ВАЖНО: передавать сюда нужно ТОТ ЖЕ список, что стоит в `data` у FlatList,
 * а не полный. Экраны прячут прошлые заказы в архив, и от полного списка
 * индекс не сходится с отрисованным: FlatList падал с «scrollToIndex out of
 * range: requested index 4 is out of 0 to 2». Если нужного заказа в видимом
 * списке ещё нет, хук просто ждёт — экран раскроет архив, список изменится,
 * и прокрутка сработает следующим заходом.
 */
export function useFocusOrder<T extends { id: string }>(
  visibleOrders: T[],
  listRef: RefObject<FlatList<T> | null>,
): { highlightId: string | null; focusId: string | null } {
  const { focus, n } = useLocalSearchParams<{ focus?: string; n?: string }>();
  const [highlightId, setHighlightId] = useState<string | null>(null);
  const handled = useRef<string | null>(null);

  useEffect(() => {
    if (!focus || !n || visibleOrders.length === 0 || handled.current === n) return;
    const idx = visibleOrders.findIndex((o) => o.id === focus);
    if (idx < 0) return; // ещё не виден — ждём, пока экран раскроет архив
    handled.current = n;
    setHighlightId(focus);
    requestAnimationFrame(() => {
      listRef.current?.scrollToIndex({ index: idx, animated: true, viewPosition: 0.15 });
    });
    const t = setTimeout(() => setHighlightId(null), 2500);
    return () => clearTimeout(t);
  }, [focus, n, visibleOrders, listRef]);

  // focusId — то, что запросили, ещё до прокрутки. По нему экран решает,
  // раскрыть ли архив. На подсветку опираться нельзя: она появляется только
  // когда заказ уже виден, а виден он станет как раз после раскрытия архива.
  return { highlightId, focusId: focus ?? null };
}
