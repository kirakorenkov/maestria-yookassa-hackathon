import { useRouter } from 'expo-router';
import { ChevronRight } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { parseDay } from '@/lib/dates';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { deadlineLine } from './status';
import { type OrderWithClient } from './orders';

/**
 * Заказы в работе, у которых срок уже прошёл, — от самого давнего.
 *
 * Экраны мастера смотрят вперёд: календарь — по дням этой недели, загрузка —
 * по неделям. Просроченный заказ стоит на дне, который уже прошёл, и из
 * обоих пропадал: «Моя загрузка» при сорванном сроке писала «Пока ничего не
 * назначено». Это самое срочное, что у мастера есть, поэтому оно наверху.
 */
export function overdueOrders(orders: OrderWithClient[], now = new Date()): OrderWithClient[] {
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return orders
    .filter(
      (o) =>
        (o.status === 'accepted' || o.status === 'in_progress') &&
        o.deadline &&
        parseDay(o.deadline) < start,
    )
    .sort((a, b) => (a.deadline ?? '').localeCompare(b.deadline ?? ''));
}

/** Рамка «Срок прошёл» со строками заказов — одинаковая в календаре и загрузке. */
export function OverdueList({ orders }: { orders: OrderWithClient[] }) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();

  if (orders.length === 0) return null;

  return (
    <View style={styles.overdue}>
      <Text style={styles.overdueTitle}>Срок прошёл</Text>
      {orders.map((o) => (
        <Pressable
          key={o.id}
          style={({ pressed }) => [styles.overdueRow, pressed && styles.overduePressed]}
          onPress={() =>
            router.push({
              pathname: '/(app)/master/order-details/[orderId]',
              params: { orderId: o.id },
            })
          }
          accessibilityRole="link"
        >
          <View style={styles.overdueText}>
            <Text style={styles.overdueWho} numberOfLines={1}>
              {o.client?.full_name ?? 'Клиент'} · №{o.number}
            </Text>
            <Text style={styles.overdueWhen}>{deadlineLine(o.deadline)}</Text>
          </View>
          <ChevronRight size={16} color={P.faint} strokeWidth={2} />
        </Pressable>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  overdue: {
    borderWidth: 1,
    borderColor: P.warning,
    borderRadius: Radius.lg,
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
    paddingBottom: Space.xs,
  },
  overdueTitle: { ...T.label, color: P.warning, marginBottom: Space.xs },
  overdueRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingVertical: Space.sm + 2,
  },
  overduePressed: { opacity: 0.6 },
  overdueText: { flex: 1, minWidth: 0, gap: 2 },
  overdueWho: { ...T.body, fontFamily: FontFamily.medium, color: P.ink },
  overdueWhen: { ...T.meta, color: P.warning },
}));
