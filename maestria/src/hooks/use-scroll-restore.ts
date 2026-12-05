import { usePathname, useScrollToTop } from 'expo-router';
import { useCallback, useEffect, useRef } from 'react';
import { Platform, type NativeScrollEvent, type NativeSyntheticEvent } from 'react-native';

/**
 * Сохраняет и возвращает положение прокрутки экрана.
 *
 * Зачем: на вебе списки прокручиваются внутренним контейнером, а не окном,
 * поэтому браузер их положение не восстанавливает. После перезагрузки или
 * возврата назад человек оказывался в начале длинного списка и заново искал,
 * где остановился.
 *
 * Возврат сделан не через onContentSizeChange, а прямой работой с узлом
 * прокрутки: содержимое приходит из сети порциями, и момент «уже можно
 * прокручивать» надёжнее поймать проверкой высоты, чем событием.
 *
 * Только веб и только текущая вкладка (sessionStorage): на телефоне экраны
 * не размонтируются при переходах, там положение сохраняется само.
 */
export function useScrollRestore<T>() {
  const pathname = usePathname();
  const ref = useRef<T | null>(null);

  // Повторное нажатие на вкладку возвращает список в начало — как в любой
  // ленте, к которой человек привык. Ссылка на прокрутку у нас уже есть,
  // и заводить вторую ради этого незачем
  useScrollToTop(ref as never);
  const key = `scroll:${pathname}`;
  const enabled = Platform.OS === 'web' && typeof sessionStorage !== 'undefined';

  const onScroll = useCallback(
    (e: NativeSyntheticEvent<NativeScrollEvent>) => {
      if (!enabled) return;
      try {
        sessionStorage.setItem(key, String(Math.round(e.nativeEvent.contentOffset.y)));
      } catch {
        // Приватный режим может запрещать запись — молча живём без сохранения
      }
    },
    [enabled, key],
  );

  useEffect(() => {
    if (!enabled) return;
    const saved = Number(sessionStorage.getItem(key) ?? 0);
    if (!saved) return;

    // Ждём, пока список дорастёт до сохранённой высоты: данные приходят
    // из сети, и в первый момент прокручивать ещё некуда
    let tries = 0;
    const timer = setInterval(() => {
      const node = scrollNode(ref.current);
      if (node && node.scrollHeight - node.clientHeight >= saved) {
        node.scrollTop = saved;
        clearInterval(timer);
        return;
      }
      // Три секунды — и сдаёмся: список короче, чем был, или не загрузился
      if (++tries > 30) clearInterval(timer);
    }, 100);

    return () => clearInterval(timer);
  }, [enabled, key]);

  return { ref, onScroll, scrollEventThrottle: 200 as const };
}

/** DOM-узел, который реально прокручивается (FlatList и ScrollView отдают его по-разному) */
function scrollNode(instance: unknown): HTMLElement | null {
  if (!instance || Platform.OS !== 'web') return null;
  const holder = instance as {
    getScrollableNode?: () => HTMLElement;
    getScrollResponder?: () => { getScrollableNode?: () => HTMLElement };
  };
  return (
    holder.getScrollableNode?.() ??
    holder.getScrollResponder?.()?.getScrollableNode?.() ??
    null
  );
}
