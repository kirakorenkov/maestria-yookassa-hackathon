import { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Platform, View } from 'react-native';

import { Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * «Потянуть, чтобы обновить» — своё, потому что чужого на вебе нет.
 *
 * В приложении на телефоне жест сделан давно: у списков стоит
 * `refreshControl`, и на iOS с Android он работает. Но наши люди приходят
 * в браузере, а там не работает ничего:
 *
 *  - `RefreshControl` из React Native на вебе — пустышка. Компонент
 *    существует, свойства принимает, `onRefresh` не зовёт никогда;
 *  - собственный жест браузера («потянуть страницу — перезагрузить») тоже
 *    выключен, и не случайно: Expo кладёт приложение в блок высотой ровно
 *    в экран, а прокручивается контейнер внутри. Документ не двигается —
 *    браузеру нечего тянуть.
 *
 * Получалось, что обновить экран нельзя вовсе: ни жестом приложения, ни
 * жестом браузера. Данные приезжают при возвращении на экран, но человек,
 * который уже стоит на нужном экране и ждёт ответа мастера, про это не
 * знает — он тянет вниз, как везде, и ничего не происходит.
 *
 * Поэтому жест собран руками. Слушаем касания на самом узле (на вебе у
 * View это обычный элемент страницы), находим прокручиваемого предка
 * под пальцем и работаем только когда он в самом верху — иначе это
 * обычная прокрутка, и мешать ей нельзя.
 *
 * На телефонном приложении компонент ничего не делает: там уже есть
 * системный жест, и второй поверх него — это две пружины на одной двери.
 */

/** Сколько нужно протянуть, чтобы обновление сработало. */
const THRESHOLD = 64;
/** Дальше не растягиваем: тянуть бесконечно незачем. */
const MAX = 88;
/** Палец проходит вдвое больше, чем уезжает содержимое — так жест «тугой». */
const RESISTANCE = 0.5;

export function PullToRefresh({
  onRefresh,
  disabled,
  children,
}: {
  /** Что перезагрузить. Ждём завершения — пока грузится, кружок крутится. */
  onRefresh: () => void | Promise<unknown>;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const hostRef = useRef<View | null>(null);
  const [pull, setPullState] = useState(0);
  const [refreshing, setRefreshing] = useState(false);

  /**
   * Та же величина, но в ref — чтобы её можно было прочитать в обработчике
   * касания, не заглядывая в функцию обновления состояния. Читать её там
   * казалось удобным, но функция обновления обязана быть чистой: React
   * зовёт её во время отрисовки, и запуск загрузки из неё трогал состояние
   * соседнего экрана прямо посреди рендера («Cannot update a component
   * while rendering a different component»).
   */
  const pullRef = useRef(0);
  const setPull = useCallback((next: number) => {
    pullRef.current = next;
    setPullState(next);
  }, []);

  // Данные жеста держим в ref, а не в состоянии: они меняются на каждое
  // движение пальца, и перерисовывать ради них нечего
  const startY = useRef(0);
  const tracking = useRef(false);

  const run = useCallback(async () => {
    setRefreshing(true);
    setPull(THRESHOLD);
    try {
      await onRefresh();
    } finally {
      setRefreshing(false);
      setPull(0);
    }
  }, [onRefresh]);

  useEffect(() => {
    if (Platform.OS !== 'web' || disabled) return;
    const node = hostRef.current as unknown as HTMLElement | null;
    if (!node) return;

    function scrolledAncestor(target: EventTarget | null): HTMLElement | null {
      let el = target as HTMLElement | null;
      while (el && el !== node) {
        const overflow = window.getComputedStyle(el).overflowY;
        if ((overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight) {
          return el;
        }
        el = el.parentElement;
      }
      return null;
    }

    function onStart(e: TouchEvent) {
      if (refreshing || e.touches.length !== 1) return;
      const scroller = scrolledAncestor(e.target);
      // Тянуть можно только от самого верха: ниже это обычная прокрутка.
      // Прокручиваемого предка может не быть вовсе — либо список короче
      // экрана, либо экран витрины, где ездит сам документ (usePageScroll).
      // Во втором случае «верх» спрашиваем у окна
      if (scroller ? scroller.scrollTop > 0 : window.scrollY > 0) return;
      tracking.current = true;
      startY.current = e.touches[0].clientY;
    }

    function onMove(e: TouchEvent) {
      if (!tracking.current) return;
      const delta = e.touches[0].clientY - startY.current;
      if (delta <= 0) {
        // Палец пошёл вверх — это прокрутка, отпускаем жест списку
        tracking.current = false;
        setPull(0);
        return;
      }
      // Пока тянем — гасим собственную прокрутку браузера, иначе экран
      // дёргается между нашим смещением и его резинкой
      if (e.cancelable) e.preventDefault();
      setPull(Math.min(MAX, delta * RESISTANCE));
    }

    function onEnd() {
      if (!tracking.current) return;
      tracking.current = false;
      if (pullRef.current >= THRESHOLD) void run();
      else setPull(0);
    }

    node.addEventListener('touchstart', onStart, { passive: true });
    node.addEventListener('touchmove', onMove, { passive: false });
    node.addEventListener('touchend', onEnd);
    node.addEventListener('touchcancel', onEnd);

    return () => {
      node.removeEventListener('touchstart', onStart);
      node.removeEventListener('touchmove', onMove);
      node.removeEventListener('touchend', onEnd);
      node.removeEventListener('touchcancel', onEnd);
    };
  }, [disabled, refreshing, run, setPull]);

  // В приложении жест системный — компонент только пропускает содержимое
  if (Platform.OS !== 'web') return <>{children}</>;

  const ready = pull >= THRESHOLD;

  return (
    <View ref={hostRef} style={styles.host}>
      {/* Кружок выезжает из-под шапки вместе с содержимым: так видно, что
          тянут именно страницу, а не появилась плашка поверх неё */}
      <View style={[styles.indicator, { height: pull, opacity: Math.min(1, pull / THRESHOLD) }]}>
        {refreshing ? (
          <ActivityIndicator size="small" color={P.brand} />
        ) : (
          <View style={[styles.dot, ready && styles.dotReady]} />
        )}
      </View>

      <View style={[styles.content, { transform: [{ translateY: pull }] }]}>{children}</View>
    </View>
  );
}

const useStyles = makeStyles(({ P }) => ({
  host: { flex: 1, overflow: 'hidden' },
  indicator: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // Точка вместо стрелки: стрелка требует поворота и обещает жест
  // «отпустите», а нам довольно показать, что порог взят — точка темнеет
  dot: {
    width: 8,
    height: 8,
    borderRadius: Radius.pill,
    backgroundColor: P.line,
    marginTop: Space.sm,
  },
  dotReady: { backgroundColor: P.brand },
  content: { flex: 1 },
}));
