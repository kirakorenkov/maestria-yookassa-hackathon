import { Check, X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { Animated, PanResponder, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Свайп по карточке: влево — отклонить, вправо — принять.
 *
 * Зачем он нужен именно мастеру и именно на заявках. Заявка требует одного
 * из двух ответов, и оба уже есть кнопками на карточке — но кнопки стоят в
 * её низу, и до них надо доехать прокруткой, а потом попасть пальцем в
 * одну из двух рядом стоящих. Мастер разбирает очередь заявок по дороге, с
 * телефона в одной руке; движение большим пальцем вбок он делает не глядя.
 *
 * Кнопки при этом остаются на месте и остаются главным путём. Свайп —
 * ускорение для тех, кто его нашёл, а не единственный способ ответить:
 * жест, которого не видно, не может быть единственной дверью.
 *
 * Сделан на штатной Animated и PanResponder, а не на отдельной библиотеке
 * жестов. Не из экономии: в проекте вся анимация до сих пор устроена
 * так же, и второй движок с собственными правилами пришлось бы держать в
 * голове ради одного экрана.
 */

/** Сколько нужно утащить карточку, чтобы ответ засчитался. */
const THRESHOLD = 96;

/** С какого сдвига жест считается горизонтальным, а не прокруткой списка. */
const CLAIM = 14;

export function SwipeActions({
  onAccept,
  onDecline,
  enabled = true,
  children,
}: {
  onAccept: () => void;
  onDecline: () => void;
  /** Выключен — карточка ведёт себя как обычная. Ответить можно не всегда */
  enabled?: boolean;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const [dx] = useState(() => new Animated.Value(0));
  /**
   * Куда тянут прямо сейчас — для подписи под карточкой.
   *
   * Отдельным состоянием, потому что читать Animated.Value во время
   * отрисовки нельзя: она живёт своей жизнью и меняется между кадрами.
   */
  const [side, setSide] = useState<'accept' | 'decline' | null>(null);

  /**
   * Свежие обработчики — в коробочке, которую жест читает в момент нажатия.
   *
   * Сам жест создаётся один раз: пересобирать его на каждой отрисовке нельзя,
   * посреди движения он потерял бы палец. Но созданный однажды, он навсегда
   * запомнил бы обработчики первой отрисовки — и «Принять» отвечало бы по
   * заявке, которая была в этой строке когда-то. Коробочка обновляется
   * после каждой отрисовки, а читают её только в ответ на касание.
   */
  const latest = useRef({ onAccept, onDecline, enabled });
  useEffect(() => {
    latest.current = { onAccept, onDecline, enabled };
  });

  /**
   * Правило «не читать ref во время отрисовки» здесь выключено осознанно.
   *
   * Читаем мы его не во время отрисовки: строки ниже — это обработчики
   * касания, они выполняются, когда палец уже на экране. Линтер этого не
   * различает, потому что сам жест собирается один раз при первой
   * отрисовке. Собирать его заново на каждой — как раз то, чего делать
   * нельзя: посреди движения он потеряет палец.
   */
  // eslint-disable-next-line react-hooks/refs
  const [responder] = useState(() =>
    PanResponder.create({
      /**
       * Забираем жест не сразу, а когда стало ясно, что он горизонтальный.
       *
       * Список заявок прокручивается вертикально, и карточка, хватающая
       * любое касание, отняла бы у него прокрутку. Поэтому решаем по
       * первым точкам пути: вбок дальше, чем вверх-вниз, — наш.
       */
      onMoveShouldSetPanResponder: (_e, g) =>
        latest.current.enabled && Math.abs(g.dx) > CLAIM && Math.abs(g.dx) > Math.abs(g.dy) * 1.5,

      onPanResponderMove: (_e, g) => {
        dx.setValue(g.dx);
        setSide(g.dx > CLAIM ? 'accept' : g.dx < -CLAIM ? 'decline' : null);
      },

      onPanResponderRelease: (_e, g) => {
        const passed = Math.abs(g.dx) >= THRESHOLD;
        const accept = g.dx > 0;

        if (!passed) {
          setSide(null);
          Animated.spring(dx, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
          return;
        }

        /**
         * Сначала ответ, потом движение — а не наоборот.
         *
         * Сперва было наоборот: карточка уезжала за край, и ответ срабатывал
         * в конце её пути, чтобы список не перестроился под пальцем. Но
         * анимация — вещь необязательная: пока экран не рисуется (свернули
         * приложение, вкладка ушла в фон), она не доигрывает никогда, а
         * вместе с ней не случается и ответ. Заявка молча остаётся без
         * ответа, и мастер об этом не узнает. Движение не имеет права быть
         * условием, при котором действие происходит.
         *
         * Карточку всё равно ведём за пальцем и возвращаем на место: после
         * ответа она либо меняет плашку статуса, либо уходит из списка сама.
         */
        setSide(null);
        if (accept) latest.current.onAccept();
        else latest.current.onDecline();

        Animated.spring(dx, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
      },

      onPanResponderTerminate: () => {
        setSide(null);
        Animated.spring(dx, { toValue: 0, useNativeDriver: false, bounciness: 0 }).start();
      },
    }),
  );

  if (!enabled) return <>{children}</>;

  return (
    <View style={styles.wrap}>
      {/* Подложка с ответом — под карточкой, а не рядом: она проступает
          ровно настолько, насколько карточку утащили, и по её цвету видно,
          что произойдёт, ещё до того как палец оторвётся */}
      {side ? (
        <View
          style={[
            styles.under,
            side === 'accept' ? styles.underAccept : styles.underDecline,
            side === 'accept' ? styles.underLeft : styles.underRight,
          ]}
          pointerEvents="none"
        >
          {side === 'accept' ? (
            <>
              <Check size={16} color={P.accentGreen} strokeWidth={2.2} />
              <Text style={[styles.label, { color: P.accentGreen }]}>Принять</Text>
            </>
          ) : (
            <>
              <X size={16} color={P.brandOnTint} strokeWidth={2.2} />
              <Text style={[styles.label, { color: P.brandOnTint }]}>Отклонить</Text>
            </>
          )}
        </View>
      ) : null}

      <Animated.View style={{ transform: [{ translateX: dx }] }} {...responder.panHandlers}>
        {children}
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { position: 'relative' },
  under: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.xl,
  },
  // Ответ проступает с той стороны, откуда пришёл палец
  underLeft: { left: 0, right: 0, justifyContent: 'flex-start' },
  underRight: { left: 0, right: 0, justifyContent: 'flex-end' },
  /**
   * Зелёная подложка у «принять», разбавленное бордо у «отклонить».
   *
   * Зелёный по общему правилу акцентов значит «сделано». Отказ красим не
   * плашкой опасности в полную силу, а тем же тихим тоном, каким в проекте
   * набраны все подложки: отклонить заявку — обычная работа мастера, а не
   * авария, и кричать об этом цветом незачем.
   */
  underAccept: { backgroundColor: P.accentGreenBg },
  underDecline: { backgroundColor: P.brandTint },
  label: { ...T.meta, fontSize: 13, fontFamily: FontFamily.medium },
}));
