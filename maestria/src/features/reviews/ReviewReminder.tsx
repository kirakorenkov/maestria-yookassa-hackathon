import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import { Star } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ContentWidth, FontFamily, Radius, Space } from '@/constants/design';
import { type OrderWithMaster } from '@/features/orders/orders';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * «Как всё прошло?» — просьба оставить отзыв.
 *
 * Отзывов у нас мало не потому, что люди недовольны, а потому что их никто
 * не просит. Человек забрал вещь и ушёл жить дальше; предложение оценить
 * работу лежит внутри карточки заказа, куда он больше не заходит — заказ
 * ведь закончен.
 *
 * Поэтому просьба вынесена наверх списка заказов, где её видно с порога.
 * Ровно одна: даже если отзыва ждут три заказа, показываем самый свежий и
 * упоминаем остальные строкой. Три просьбы подряд — это уже не просьба,
 * а требование, и его закрывают не читая.
 *
 * И не в первый же день. Сутки — время, за которое вещь успевают надеть:
 * оценка «на выходе из ателье» — это оценка вежливости, а не работы.
 */

/** Через сколько после «выполнено» имеет смысл спрашивать. */
const ASK_AFTER_MS = 24 * 60 * 60 * 1000;

/** На сколько прячем просьбу, когда человек говорит «позже». */
const SNOOZE_MS = 7 * 24 * 60 * 60 * 1000;

const SNOOZE_KEY = 'review-reminder-snooze';

/**
 * Отложенные просьбы: id заказа → до какого времени молчим.
 *
 * Лежит на устройстве, а не в базе: «напомните позже» — это про экран, а не
 * про заказ. Второй человек тут ни при чём, и синхронизировать нечего.
 */
async function readSnoozed(): Promise<Record<string, number>> {
  try {
    const raw = await AsyncStorage.getItem(SNOOZE_KEY);
    return raw ? (JSON.parse(raw) as Record<string, number>) : {};
  } catch {
    return {};
  }
}

async function snooze(orderId: string): Promise<void> {
  try {
    const all = await readSnoozed();
    all[orderId] = Date.now() + SNOOZE_MS;
    await AsyncStorage.setItem(SNOOZE_KEY, JSON.stringify(all));
  } catch {
    // Не записалось — попросим в следующий раз, ничего страшного
  }
}

/** Заказы, по которым сейчас уместно попросить отзыв, свежий первым. */
function waitingForReview(
  orders: OrderWithMaster[],
  reviewed: Set<string>,
  snoozed: Record<string, number>,
): OrderWithMaster[] {
  const now = Date.now();

  return orders
    .filter((o) => {
      if (o.status !== 'completed' || reviewed.has(o.id)) return false;
      if ((snoozed[o.id] ?? 0) > now) return false;

      // Когда заказ закрыли. Отдельного поля у нас нет, и заводить его ради
      // одной просьбы незачем: последнее изменение выполненного заказа и
      // есть его завершение
      const done = o.updated_at ?? o.created_at;
      return now - new Date(done).getTime() >= ASK_AFTER_MS;
    })
    .sort((a, b) => ((a.updated_at ?? a.created_at) < (b.updated_at ?? b.created_at) ? 1 : -1));
}


/** «и ещё один заказ ждёт отзыва» — с правильными окончаниями. */
function restWaiting(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `и ещё один заказ ждёт отзыва`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) {
    return `и ещё ${n} заказа ждут отзыва`;
  }
  return `и ещё ${n} заказов ждут отзыва`;
}

export function ReviewReminder({
  orders,
  reviewed,
  onReview,
}: {
  orders: OrderWithMaster[];
  reviewed: Set<string>;
  onReview: (order: OrderWithMaster) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [snoozed, setSnoozed] = useState<Record<string, number> | null>(null);

  useEffect(() => {
    let alive = true;
    readSnoozed().then((s) => alive && setSnoozed(s));
    return () => {
      alive = false;
    };
  }, []);

  // Пока не прочитали отложенное — молчим: показать просьбу и тут же
  // убрать её хуже, чем показать на полсекунды позже
  if (!snoozed) return null;

  const waiting = waitingForReview(orders, reviewed, snoozed);
  if (waiting.length === 0) return null;

  const order = waiting[0];
  const masterName = order.master?.full_name ?? 'мастером';

  return (
    <View style={styles.card}>
      <View style={styles.row}>
        {order.master?.avatar_url ? (
          <Image source={{ uri: order.master.avatar_url }} style={styles.avatar} contentFit="cover" />
        ) : (
          <View style={[styles.avatar, styles.avatarEmpty]}>
            <Star size={18} color={P.brand} strokeWidth={1.8} />
          </View>
        )}

        <View style={styles.text}>
          {/* Имя не ставим после предлога: «работа с Тест Мастер» — имя
              не склоняется строкой, и фраза выходит неграмотной. Имя
              переехало в подпись, где падеж не нужен */}
          <Text style={styles.title} numberOfLines={2}>
            Как вам работа мастера?
          </Text>
          <Text style={styles.sub} numberOfLines={1}>
            {masterName} · заказ №{order.number}
            {waiting.length > 1 ? ` · ${restWaiting(waiting.length - 1)}` : ''}
          </Text>
        </View>
      </View>

      {/* Кнопки под текстом, а не сбоку: на телефоне сбоку им достаётся
          половина ширины, и «Оценить работу» ломается на две строки */}
      <View style={styles.actions}>
        <Pressable
          style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed]}
          onPress={() => onReview(order)}
        >
          <Star size={15} color={P.onBrand} strokeWidth={2} />
          <Text style={styles.primaryText}>Оценить работу</Text>
        </Pressable>

        {/* «Позже» — тихой строкой: отказ не должен весить столько же,
            сколько согласие, но и прятать его нельзя, иначе просьба
            превращается в требование */}
        <Pressable
          style={styles.later}
          onPress={() => {
            void snooze(order.id);
            setSnoozed((prev) => ({ ...(prev ?? {}), [order.id]: Date.now() + SNOOZE_MS }));
          }}
          hitSlop={6}
        >
          <Text style={styles.laterText}>Позже</Text>
        </Pressable>
      </View>

      <Text style={styles.hint}>
        Отзыв видят все, кто смотрит карточку мастера. Это главное, по чему его выбирают.
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * Карточка с бордовой полосой слева — тот же приём, что у действия в
   * переписке: «это важно», сказанное тише, чем рамка по кругу.
   */
  card: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    marginBottom: Space.md,
    padding: Space.lg,
    paddingLeft: Space.lg + 4,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.surface,
    gap: Space.md,
    overflow: 'hidden',
  },
  row: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: P.lineSoft },
  avatarEmpty: { alignItems: 'center', justifyContent: 'center', backgroundColor: P.brandTint },
  text: { flex: 1, flexShrink: 1, gap: 2 },
  title: { ...T.title, fontSize: 16 },
  sub: { ...T.meta, fontSize: 12.5 },

  actions: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    flexGrow: 1,
    flexBasis: 'auto',
    height: 40,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  primaryPressed: { backgroundColor: P.brandPress },
  primaryText: { ...T.button, fontSize: 14, color: P.onBrand },
  later: { paddingHorizontal: Space.sm, paddingVertical: Space.sm },
  laterText: { ...T.meta, fontSize: 13, color: P.muted, fontFamily: FontFamily.medium },

  hint: { ...T.meta, fontSize: 11.5, lineHeight: 16, color: P.faint },
}));
