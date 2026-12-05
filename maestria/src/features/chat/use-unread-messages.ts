import { useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';

import { getUnreadCounts } from './messages';

// Общее число непрочитанных сообщений во всех чатах, обновляется живьём (Realtime).
export function useUnreadMessages(): number {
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
      getUnreadCounts(userId).then((counts) => {
        if (active) setCount(Object.values(counts).reduce((a, b) => a + b, 0));
      });
    };
    refresh();

    const channel = supabase
      .channel(`msg-badge-${userId}-${Math.random().toString(36).slice(2)}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, refresh)
      .subscribe();

    return () => {
      active = false;
      supabase.removeChannel(channel);
    };
  }, [userId]);

  return count;
}
