import { useEffect, useState } from 'react';

import { getPresence, type Presence } from './presence';

/** Как часто перечитываем отметку, пока экран открыт. */
const REFRESH_MS = 60_000;

/**
 * Когда собеседник последний раз был у экрана.
 *
 * Отдельным хуком, потому что нужен обеим сторонам. Сначала «был в сети»
 * появился только у мастера — на экране заказа и в переписке, — и клиент
 * про мастера не видел ничего. А ждёт ответа как раз клиент: ему эта
 * строчка нужнее всех, она отвечает на «меня вообще заметили?».
 *
 * Перечитываем раз в минуту: «в сети» держится пять минут после последнего
 * движения, и без перечитывания оно повисло бы на человеке, который давно
 * закрыл приложение.
 */
export function usePresenceOf(userId: string | null | undefined): Presence | null {
  const [presence, setPresence] = useState<Presence | null>(null);

  useEffect(() => {
    if (!userId) {
      setPresence(null);
      return;
    }

    let alive = true;
    const read = () => getPresence(userId).then((p) => alive && setPresence(p));
    read();
    const timer = setInterval(read, REFRESH_MS);

    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [userId]);

  return presence;
}
