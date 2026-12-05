import { Star } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { FontFamily, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { webHit } from '@/lib/press';

/**
 * Рейтинг: звёзды и число.
 *
 * Раньше оценка везде была строкой «4,8 · 12 отзывов» — чтобы понять,
 * хороший мастер или нет, число приходилось читать и сравнивать в уме.
 * Звёзды видно, не читая: четыре с половиной заполненные — это «хорошо»
 * ещё до того, как глаз добрался до цифры.
 *
 * Половинки — обязательно: 4,5 и 5,0 не должны выглядеть одинаково,
 * иначе звёзды врут. Поэтому поверх пустых звёзд лежит слой заполненных,
 * обрезанный по ширине ровно на долю оценки.
 *
 * Цвет золотой, а не бордовый. Бордо в системе значит «сюда нажать»,
 * а рейтинг — это факт, а не кнопка. Исключение — форма отзыва: там
 * звёзды нажимаются, и там они бордовые.
 */

/**
 * Золото рейтинга. Единственное место, где оно живёт.
 *
 * Один и тот же цвет в обеих темах: золото и на тёмном читается золотом,
 * а осветлять его — значит получить жёлтый, который на маркетплейсе значит
 * «внимание», а не «оценка». Пустая звезда, наоборот, идёт от темы:
 * это линия, а линии в тёмной теме свои.
 */
const StarColor = '#C9A227';

const GAP = 2;

export function Stars({ value, size = 14 }: { value: number; size?: number }) {
  const styles = useStyles();
  const { P } = useTheme();
  // Доля заполнения: 4,5 из 5 → 90% ширины ряда
  const ratio = Math.max(0, Math.min(1, value / 5));
  const rowWidth = size * 5 + GAP * 4;

  const row = (fill: boolean) => (
    <View style={[styles.stars, { width: rowWidth }]}>
      {[0, 1, 2, 3, 4].map((i) => (
        <Star
          key={i}
          size={size}
          strokeWidth={1.5}
          color={fill ? StarColor : P.line}
          fill={fill ? StarColor : 'transparent'}
        />
      ))}
    </View>
  );

  return (
    <View style={{ width: rowWidth, height: size }}>
      {row(false)}
      {/* Заполненный слой поверх пустого, обрезанный по доле оценки */}
      <View style={[styles.fillLayer, { width: rowWidth * ratio }]}>{row(true)}</View>
    </View>
  );
}


/**
 * Звёзды, которые нажимают.
 *
 * Общий кирпич, потому что оценку ставят уже в двух местах: в форме отзыва
 * и прямо в уведомлении «заказ выполнен». Своя копия ряда в каждом месте
 * означала бы, что звёзды в них разного размера и с разной зоной нажатия —
 * а это один и тот же жест.
 *
 * Цвет бордовый, вопреки общему правилу «бордо — только действие»: здесь
 * оно и есть действие. Золото рейтинга — это факт, поставленная оценка —
 * нажатие.
 */
export function StarPicker({
  value,
  onPick,
  size = 34,
}: {
  value: number;
  onPick: (value: number) => void;
  size?: number;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={styles.picker}>
      {[1, 2, 3, 4, 5].map((v) => {
        const on = v <= value;
        return (
          <Pressable
            key={v}
            onPress={() => onPick(v)}
            hitSlop={6}
            style={webHit(6)}
            accessibilityRole="button"
            accessibilityLabel={`Оценка ${v} из 5`}
          >
            {/* Золотом, как рейтинг везде в приложении, а не бордо: бордо у
                нас — главное действие экрана, и выбранные звёзды спорили с
                кнопкой «Отправить отзыв» за внимание. Заодно поставленная
                оценка выглядит так же, как потом в карточке мастера */}
            <Star
              size={size}
              strokeWidth={1.5}
              color={on ? StarColor : P.line}
              fill={on ? StarColor : 'transparent'}
            />
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * Строка рейтинга для карточек и шапок: звёзды, число, количество отзывов.
 * Если отзывов нет — честно пишем об этом, а не рисуем пять пустых звёзд.
 */
export function Rating({
  value,
  count,
  size = 14,
  showCount = true,
  emptyLabel = 'Нет отзывов',
}: {
  value: number;
  count: number;
  size?: number;
  /** В списке каталога число отзывов прячем — строка не влезает в узкий экран. */
  showCount?: boolean;
  emptyLabel?: string;
}) {
  const styles = useStyles();

  if (count === 0) return <Text style={styles.empty}>{emptyLabel}</Text>;

  return (
    <View style={styles.row}>
      <Stars value={value} size={size} />
      <Text style={styles.value}>{formatRating(value)}</Text>
      {showCount ? (
        <Text style={styles.count}>
          {count} {plural(count, 'отзыв', 'отзыва', 'отзывов')}
        </Text>
      ) : null}
    </View>
  );
}

/** «4.8» → «4,8»: в русском тексте десятичная запятая. */
export function formatRating(value: number): string {
  return value.toFixed(1).replace('.', ',');
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  stars: { flexDirection: 'row', gap: GAP },
  picker: { flexDirection: 'row', gap: Space.sm },
  // Слой заполненных звёзд: обрезаем по ширине, звёзды внутри не сжимаются
  fillLayer: { position: 'absolute', left: 0, top: 0, overflow: 'hidden' },

  row: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  value: { ...T.meta, color: P.ink, fontFamily: FontFamily.semibold },
  count: T.meta,
  empty: T.meta,
}));
