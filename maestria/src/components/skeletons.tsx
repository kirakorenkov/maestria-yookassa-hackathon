import { View } from 'react-native';

import { Skeleton } from '@/components/motion';
import { ContentWidth, Radius, Space } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';

/**
 * Готовые заготовки экранов на время загрузки.
 *
 * Их пять, по числу форм содержимого на площадке: карточки (заказы,
 * заявки), люди (мастера в избранном), поля (мерки, расчёт ткани), плитки с
 * фотографиями (портфолио, гардероб, лента работ) и переписка. Заводить
 * шестую заготовку под каждый новый экран не нужно — если он не похож ни на
 * одну из пяти, стоит сначала спросить, почему.
 *
 * Переписка стала пятой не сразу: сначала на её месте крутился кружок.
 * Подставить туда карточки было нельзя — сообщение не карточка: пузыри
 * разной ширины и по разным краям, и заготовка из карточек не спасла бы от
 * прыжка страницы, ради которого всё и делается.
 *
 * Общее правило для всех: заготовка повторяет форму настоящего содержимого
 * и его отступы. Иначе она не выполняет главной работы — когда данные
 * приходят, страница всё равно прыгает.
 *
 * Числа маленькие: три-четыре штуки, а не полный экран. Заготовка обещает
 * содержимое, и обещать десять заказов человеку, у которого их два, —
 * обман, пусть и на секунду.
 */

/** Карточки: заказы, заявки, блоки внутри заказа. */
export function CardsSkeleton({ count = 3 }: { count?: number }) {
  const styles = useStyles();

  return (
    <View style={styles.wrap}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.card}>
          <View style={styles.row}>
            <Skeleton height={13} width={90} radius={Radius.pill} />
            <Skeleton height={13} width={64} radius={Radius.pill} />
          </View>
          <Skeleton height={16} width="65%" />
          <Skeleton height={12} width="90%" />
          <Skeleton height={12} width="40%" />
        </View>
      ))}
    </View>
  );
}

/**
 * Переписка: пузыри разной ширины, по очереди у левого и правого края.
 *
 * Ширины неровные намеренно — сообщения одинаковой длины не бывают, а
 * ровная лесенка читается как таблица. Последним идёт свой пузырь: чат
 * открывают чаще всего сразу после того, как написали.
 */
export function ChatSkeleton({ count = 5 }: { count?: number }) {
  const styles = useStyles();
  const widths: `${number}%`[] = ['62%', '45%', '78%', '38%', '55%'];

  return (
    <View style={styles.chat}>
      {Array.from({ length: count }).map((_, i) => (
        /* Ширину задаёт обёртка, а не сама полоска: доля считается от
           родителя, а у полоски, прижатой к краю, ширины нет вовсе — она
           получалась нулевой, и пузыри не рисовались */
        <View
          key={i}
          style={[
            i % 2 === 0 ? styles.bubbleLeft : styles.bubbleRight,
            { width: widths[i % widths.length] },
          ]}
        >
          <Skeleton height={i % 3 === 0 ? 52 : 34} width="100%" radius={Radius.xl} />
        </View>
      ))}
    </View>
  );
}

/** Люди: портрет кружком и несколько строк рядом. */
export function PeopleSkeleton({ count = 4 }: { count?: number }) {
  const styles = useStyles();

  return (
    <View style={styles.wrap}>
      {Array.from({ length: count }).map((_, i) => (
        <View key={i} style={styles.card}>
          <View style={styles.person}>
            <Skeleton height={56} width={56} radius={Radius.pill} />
            <View style={styles.personText}>
              <Skeleton height={15} width="55%" />
              <Skeleton height={12} width="80%" />
              <Skeleton height={12} width="35%" />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

/**
 * Поля: подпись и строка ввода под ней.
 *
 * Подписи разной длины намеренно: одинаковые полоски читаются как
 * таблица, а не как форма, — глаз ищет в них столбцы.
 */
export function FormSkeleton({ rows = 6 }: { rows?: number }) {
  const styles = useStyles();
  const widths = ['45%', '32%', '52%', '38%', '48%', '35%'] as const;

  return (
    <View style={styles.wrap}>
      {Array.from({ length: rows }).map((_, i) => (
        <View key={i} style={styles.field}>
          <Skeleton height={12} width={widths[i % widths.length]} />
          <Skeleton height={44} width="100%" radius={Radius.lg} />
        </View>
      ))}
    </View>
  );
}

/**
 * Растяжка по родителю — размерами, а не абсолютным положением.
 *
 * У заготовки есть своя высота по умолчанию (16), и она перебивала бы
 * растяжку через `inset: 0`: заданная высота в CSS сильнее нижней привязки,
 * и вместо фотографии получалась полоска в 16 точек под самым верхом рамки.
 */
const FILL = { height: '100%' as const, width: '100%' as const };

/**
 * Плитки с фотографиями: портфолио, гардероб, лента работ.
 *
 * Пропорция задаётся снаружи, потому что она разная по смыслу: работы в
 * портфолио квадратные, вещь в гардеробе вытянутая, как на вешалке. Если
 * заготовка нарисует квадрат там, где будет прямоугольник, страница при
 * загрузке прыгнет — ровно то, ради чего заготовки и делались.
 */
export function TilesSkeleton({
  cols = 2,
  rows = 2,
  ratio = 1,
}: {
  cols?: number;
  /** Сколько рядов плиток обещаем. Два — достаточно, чтобы форма читалась */
  rows?: number;
  /** Ширина к высоте: 1 — квадрат, 3/4 — вытянутая вверх */
  ratio?: number;
}) {
  const styles = useStyles();

  return (
    <View style={styles.tiles}>
      {Array.from({ length: cols * rows }).map((_, i) => (
        <View key={i} style={[styles.tile, { width: `${100 / cols}%` }]}>
          {/* Заготовка растянута по рамке нужной пропорции: своей высоты
              она не знает, та зависит от ширины колонки */}
          <View style={{ aspectRatio: ratio }}>
            <Skeleton radius={Radius.xl} style={FILL} />
          </View>
          <Skeleton height={12} width="70%" style={styles.tileLine} />
          <Skeleton height={11} width="45%" style={styles.tileLine} />
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ P }) => ({
  // Ширина та же, что у настоящего содержимого: без ограничения заготовка
  // растягивалась во весь монитор, и в момент загрузки страница сужалась
  // рывком — ровно то, ради чего заготовки и делались
  wrap: {
    padding: Space.lg,
    gap: Space.md,
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
  },
  // Те же рамка, скругление и отступы, что у настоящей карточки
  card: {
    padding: Space.lg,
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
  },
  row: { flexDirection: 'row', justifyContent: 'space-between' },
  /**
   * Сетка на отрицательных полях, а не на `gap`.
   *
   * Ширина плитки задана долей (25%, 33%), и промежуток между колонками
   * долю не уменьшает — четыре плитки по 25% плюс три зазора не помещаются
   * в строку, и последняя уезжает вниз. Тот же приём, что в ленте работ.
   */
  tiles: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Space.sm },
  tile: { paddingHorizontal: Space.sm, marginBottom: Space.lg },
  tileLine: { marginTop: Space.sm },
  person: { flexDirection: 'row', gap: Space.md, alignItems: 'center' },
  // Переписка идёт снизу вверх, как настоящая: последнее сообщение у нижнего
  // края, иначе заготовка «прилипает» к шапке и страница всё равно прыгает
  chat: {
    flex: 1,
    justifyContent: 'flex-end',
    padding: Space.lg,
    gap: Space.md,
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
  },
  bubbleLeft: { alignSelf: 'flex-start' },
  bubbleRight: { alignSelf: 'flex-end' },
  personText: { flex: 1, gap: Space.sm },
  field: { gap: Space.sm },
}));
