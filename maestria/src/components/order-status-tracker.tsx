import { Fragment } from 'react';
import { Text, View } from 'react-native';

import { FontFamily, Space } from '@/constants/design';
import { type OrderStatus } from '@/features/orders/types';
import { makeStyles } from '@/features/theme/theme';

// Шаги обычной цепочки заказа
const STEPS: { key: OrderStatus; label: string }[] = [
  { key: 'pending', label: 'Ожидает' },
  { key: 'accepted', label: 'Принят' },
  { key: 'in_progress', label: 'В работе' },
  { key: 'completed', label: 'Готово' },
];

const TITLES: Record<OrderStatus, string> = {
  pending: 'Ожидает ответа мастера',
  accepted: 'Заказ принят',
  in_progress: 'В работе',
  completed: 'Заказ выполнен',
  declined: 'Заявка отклонена',
  cancelled: 'Заказ отменён',
};

/**
 * Путь заказа: где мы сейчас и что впереди.
 *
 * Раньше это была цветная плашка с иконкой в цветном квадрате и ореолом —
 * самый громкий элемент карточки, хотя несёт он справочную информацию.
 * Теперь: подпись, заголовок и тонкая полоса с точками. Пройденное чёрное,
 * текущее бордовое, будущее — серая линия.
 *
 * Сокращённый вид — для списков. Там рядом стоит строка «что дальше», и
 * полный трекер повторял её слово в слово: «Сейчас — В работе», подпись
 * шага «В работе» и «В работе, готово до 26.09». Одно и то же трижды на
 * одной карточке читается не как надёжность, а как сбой. Осталась полоса:
 * она отвечает на «сколько пути пройдено», чего словами не скажешь, а
 * называет состояние строка рядом.
 */
export function OrderStatusTracker({
  status,
  view = 'full',
}: {
  status: OrderStatus;
  /**
   * `full` — подпись, заголовок, полоса и подписи шагов: экран заказа.
   * `labels` — полоса с подписями, но без заголовка: карточка, у которой
   *   состояние уже названо своим заголовком.
   * `bar` — одна полоса: список, где рядом стоит строка «что дальше».
   */
  view?: 'full' | 'labels' | 'bar';
}) {
  const styles = useStyles();
  const isChain = status !== 'declined' && status !== 'cancelled';
  const currentIndex = STEPS.findIndex((s) => s.key === status);

  // Отклонённому и отменённому полоса не положена: пути дальше нет, а
  // словами это уже сказано строкой рядом
  if (view !== 'full' && !isChain) return null;

  const bar = (
    <View style={styles.stepper}>
      {STEPS.map((s, i) => {
        /**
         * У выполненного заказа пройдено ВСЁ, включая последний шаг.
         *
         * Раньше последний шаг считался «текущим» и горел янтарным — цветом
         * «идёт сейчас». На сданном заказе это прямая неправда: работа
         * кончилась, а полоса продолжала обещать движение.
         */
        const finished = status === 'completed';
        const done = i < currentIndex || finished;
        const current = i === currentIndex && !finished;
        return (
          <Fragment key={s.key}>
            {i > 0 ? <View style={[styles.line, i <= currentIndex && styles.lineDone]} /> : null}
            <View style={[styles.dot, done && styles.dotDone, current && styles.dotCurrent]} />
          </Fragment>
        );
      })}
    </View>
  );

  const labels = (
    <View style={styles.labels}>
      {STEPS.map((s, i) => (
        <Text
          key={s.key}
          style={[
            styles.stepLabel,
            i === currentIndex && styles.stepLabelCurrent,
            { textAlign: i === 0 ? 'left' : i === STEPS.length - 1 ? 'right' : 'center' },
          ]}
        >
          {s.label}
        </Text>
      ))}
    </View>
  );

  if (view === 'bar') return bar;

  if (view === 'labels') {
    return (
      <View style={styles.wrap}>
        {bar}
        {labels}
      </View>
    );
  }

  if (!isChain) {
    return (
      <View style={styles.wrap}>
        <Text style={styles.label}>Статус</Text>
        <Text style={[styles.title, status === 'declined' && styles.titleDanger]}>{TITLES[status]}</Text>
        <Text style={styles.note}>
          {status === 'cancelled' ? 'Заявку отменил клиент' : 'Заявку отклонил мастер'}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.label}>Сейчас</Text>
      <Text style={styles.title}>{TITLES[status]}</Text>
      {bar}
      {labels}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: Space.xs, paddingVertical: Space.xs },
  label: T.label,
  title: { ...T.title, fontSize: 16 },
  titleDanger: { color: P.danger },
  note: { ...T.meta, fontSize: 12, color: P.faint },

  stepper: { flexDirection: 'row', alignItems: 'center', marginTop: Space.sm },
  line: { flex: 1, height: 1.5, backgroundColor: P.line },
  /**
   * Пройденное — зелёным, текущее — янтарным, впереди — линия.
   *
   * Была серая полоса с чёрными пройденными точками и бордовой текущей.
   * Читалась она только чтением подписей: чёрный и серый различаются
   * тускло, а бордо в системе значит «сюда нажать» — на состоянии оно
   * сбивало с толку. Зелёный отвечает «это уже сделано», янтарный — «идёт
   * сейчас», и полоса читается на расстоянии, не по буквам.
   */
  lineDone: { backgroundColor: P.accentGreen },
  dot: { width: 8, height: 8, borderRadius: 4, backgroundColor: P.line },
  dotDone: { backgroundColor: P.accentGreen },
  dotCurrent: { width: 11, height: 11, borderRadius: 6, backgroundColor: P.accentAmber },

  labels: { flexDirection: 'row', marginTop: Space.xs + 2 },
  stepLabel: { flex: 1, fontFamily: FontFamily.regular, fontSize: 10.5, color: P.faint },
  stepLabelCurrent: { color: P.ink, fontFamily: FontFamily.semibold },
}));
