import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';

import { countActions } from './grouping';
import { getUnreadNotifications } from './notifications';

/**
 * Сколько непрочитанного ждёт действия — число на вкладке «Заказы».
 *
 * Раньше здесь считались все непрочитанные уведомления подряд, вместе с
 * новостями вроде «мастер отметил этап». Вышло, что вкладка кричит «10», а
 * колокольчик рядом показывает «4», и активный заказ при этом один: три
 * числа про одно и то же, и все разные. Колокольчик считает только то, где
 * от человека ждут шага (`countActions`), — вкладка теперь считает ровно так
 * же, и два счётчика больше не спорят. Новости по-прежнему видны точкой на
 * колокольчике.
 *
 * Обновляется живьём (Realtime).
 */
export function useUnreadNotifications(): number {
  const { session } = useAuth();
  const [count, setCount] = useState(0);
  const userId = session?.user.id;

  useEffect(() => {
    if (!userId) {
      setCount(0);
      return;
    }

    let active = true;
    const refresh = () => {
      getUnreadNotifications(userId).then((n) => {
        if (active) setCount(countActions(n));
      });
    };
    refresh();

    // Уникальное имя канала на каждый монт — иначе Supabase может вернуть
    // уже подписанный канал с тем же именем, и `.on()` после `subscribe()`
    // бросает ошибку "cannot add postgres_changes callbacks after subscribe()".
    const channel = supabase
      .channel(`notif-badge-${userId}-${Math.random().toString(36).slice(2)}`)
      .on(
        'postgres_changes',
        { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
        refresh,
      )
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return count;
}
