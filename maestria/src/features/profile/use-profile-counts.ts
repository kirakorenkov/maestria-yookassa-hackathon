import { useCallback, useEffect, useState } from 'react';

import { getFreeSlots } from '@/features/fittings/fittings';
import { getFavoriteIds } from '@/features/masters/favorites';
import { getMeasurements } from '@/features/measurements/measurements';
import { MEASUREMENT_FIELDS } from '@/features/measurements/types';
import { getMyOrders } from '@/features/orders/orders';

/**
 * Числа рядом с разделами кабинета: сколько вещей, сколько мерок из восьми,
 * сколько мастеров в избранном, сколько свободных окон.
 *
 * Числа маленькие, а работы за ними много: без них строка «Мои мерки» ничего
 * не сообщает, и человек открывает раздел просто чтобы посмотреть, надо ли
 * туда заходить.
 *
 * Считаем один раз на минуту и держим в общей памяти. Боковая колонка живёт
 * на шести экранах, и каждый переход между ними — это новое построение
 * колонки: без общей памяти те же три запроса уходили бы при каждом нажатии
 * на пункт меню.
 */

export interface ProfileCounts {
  /** Сшитые вещи — по завершённым заказам, как их считает экран «Мои вещи» */
  things?: number;
  /** Заполнено мерок из восьми */
  measurements?: { filled: number; total: number };
  favorites?: number;
  /** Свободные окна для записи на примерку — у мастера */
  slots?: number;
}

const TTL = 60 * 1000;

const cache = new Map<string, { at: number; value: ProfileCounts }>();
const asking = new Map<string, Promise<ProfileCounts>>();

async function loadCounts(userId: string, isMaster: boolean): Promise<ProfileCounts> {
  if (isMaster) {
    const slots = await getFreeSlots(userId);
    return { slots: slots.length };
  }

  const [orders, measurements, favorites] = await Promise.all([
    getMyOrders(userId),
    getMeasurements(userId),
    getFavoriteIds(userId),
  ]);

  const filled = measurements
    ? MEASUREMENT_FIELDS.filter(({ key }) => measurements[key] != null).length
    : 0;

  return {
    things: orders.filter((order) => order.status === 'completed').length,
    measurements: { filled, total: MEASUREMENT_FIELDS.length },
    favorites: favorites.size,
  };
}

async function counts(userId: string, isMaster: boolean): Promise<ProfileCounts> {
  const key = `${userId}:${isMaster ? 'master' : 'client'}`;
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < TTL) return cached.value;

  const running = asking.get(key);
  if (running) return running;

  const ask = loadCounts(userId, isMaster)
    .then((value) => {
      cache.set(key, { at: Date.now(), value });
      return value;
    })
    // Сеть отвалилась — возвращаем пустые числа: строки покажутся без них,
    // а следующий заход попробует снова
    .catch(() => ({}) as ProfileCounts)
    .finally(() => {
      asking.delete(key);
    });

  asking.set(key, ask);
  return ask;
}

/** Сбросить память — после правки мерок, избранного или слотов. */
export function forgetProfileCounts(): void {
  cache.clear();
}

export function useProfileCounts(userId: string | undefined, isMaster: boolean): ProfileCounts {
  const key = userId ? `${userId}:${isMaster ? 'master' : 'client'}` : null;
  // Готовое число ставим сразу: иначе при каждом переходе строки на миг
  // теряли бы счётчики и колонка «дёргалась»
  const ready = key ? cache.get(key) : undefined;
  const [value, setValue] = useState<ProfileCounts>(
    ready && Date.now() - ready.at < TTL ? ready.value : {},
  );

  const load = useCallback(() => {
    if (!userId) return;
    let alive = true;
    counts(userId, isMaster).then((next) => {
      if (alive) setValue(next);
    });
    return () => {
      alive = false;
    };
  }, [userId, isMaster]);

  useEffect(load, [load]);

  return value;
}
