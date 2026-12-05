import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';

import { getMyOrders, type OrderWithMaster } from '@/features/orders/orders';

import { getMyReviewedOrderIds } from './reviews';

/**
 * Заказы, по которым от клиента ждут отзыва: сданные и ещё не оценённые.
 *
 * Живёт отдельным хуком, потому что нужен в двух местах сразу — на главной
 * и в заказах, где стоит колокольчик. Считать это внутри самого колокольчика
 * нельзя: он общий для обеих ролей, а у мастера отзывов не спрашивают, и
 * лишний запрос на каждом его экране был бы платой ни за что.
 */
export interface AwaitingReview {
  /** Заказы, ждущие оценки: id → мастер, которого оценивают */
  orders: Map<string, { masterId: string; masterName: string }>;
  /** Только идентификаторы — колокольчику больше ничего не нужно */
  ids: Set<string>;
  /** Позвать после отправки отзыва: строка со звёздами должна исчезнуть */
  refresh: () => void;
}

export function useAwaitingReview(clientId: string | null | undefined): AwaitingReview {
  const [orders, setOrders] = useState<Map<string, { masterId: string; masterName: string }>>(
    new Map(),
  );

  const load = useCallback(() => {
    if (!clientId) return;

    Promise.all([getMyOrders(clientId), getMyReviewedOrderIds(clientId)]).then(([list, done]) => {
      const map = new Map<string, { masterId: string; masterName: string }>();
      for (const o of list as OrderWithMaster[]) {
        if (o.status === 'completed' && !done.has(o.id)) {
          map.set(o.id, { masterId: o.master_id, masterName: o.master?.full_name ?? '' });
        }
      }
      setOrders(map);
    });
  }, [clientId]);

  /**
   * Пересчитываем при каждом возврате на экран, а не один раз при открытии.
   *
   * Человек уходит отсюда ставить оценку и возвращается назад — на тот же
   * экран, который не перезапускается. Со счётом «один раз» звёзды остались
   * бы висеть в уведомлении по уже оценённому заказу.
   */
  useFocusEffect(useCallback(() => load(), [load]));

  return { orders, ids: new Set(orders.keys()), refresh: load };
}
