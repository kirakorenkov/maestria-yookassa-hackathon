import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';

import { getModerationAlerts, type ModerationAlerts } from './alerts';

const EMPTY: ModerationAlerts = { reports: 0, messages: 0, total: 0 };

/**
 * Сколько дел ждёт разбора — живьём.
 *
 * Подписываемся на обе таблицы, а не опрашиваем по таймеру: жалоба приходит
 * редко, но узнать о ней надо сразу, а не через минуту. Realtime здесь уже
 * работает для чатов и уведомлений, так что цена подписки известная.
 *
 * У неадминов хук молчит и запросов не делает.
 */
export function useModerationAlerts(): ModerationAlerts {
  const { isAdmin, session } = useAuth();
  const [alerts, setAlerts] = useState<ModerationAlerts>(EMPTY);
  const userId = session?.user.id;

  useEffect(() => {
    if (!isAdmin || !userId) {
      setAlerts(EMPTY);
      return;
    }

    let active = true;
    const refresh = () => {
      getModerationAlerts().then((a) => {
        if (active) setAlerts(a);
      });
    };
    refresh();

    // Каналы раздельные и имена уникальные на каждый монт. Две таблицы на
    // одном канале опасны: не поднялась подписка на одну — молчат обе.
    const suffix = Math.random().toString(36).slice(2);
    const onReports = supabase
      .channel(`alerts-reports-${userId}-${suffix}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'reports' }, refresh)
      .subscribe();

    const onMessages = supabase
      .channel(`alerts-support-${userId}-${suffix}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, refresh)
      .subscribe();

    // Подстраховка: счётчик дел не должен зависеть от того, включена ли
    // таблица в публикацию Realtime
    const timer = setInterval(refresh, 30_000);

    return () => {
      active = false;
      clearInterval(timer);
      supabase.removeChannel(onReports);
      supabase.removeChannel(onMessages);
    };
  }, [isAdmin, userId]);

  return alerts;
}
