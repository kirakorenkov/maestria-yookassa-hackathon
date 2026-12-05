import { useEffect, useState } from 'react';

import { getVerifiedClients } from '@/features/profile/client-card';
import { getPresenceMany, type Presence } from '@/features/profile/presence';
import { supabase } from '@/lib/supabase';

/**
 * Две вещи, которые видно рядом с именем собеседника в списке переписок:
 * был ли он в сети и заслуживает ли доверия.
 *
 * Зачем в списке, а не только внутри переписки: по нему решают, кому
 * ответить первым. «Заходил минуту назад» значит, что ответ прочтут сейчас;
 * галочка — что человек не первый день на площадке.
 *
 * Спрашиваем на весь список разом. По запросу на строку десяток чатов стоил
 * бы десяток запросов, а список перечитывается на каждое новое сообщение.
 *
 * Доверие у двух сторон считается по-разному, и это не небрежность. У
 * мастера уровень уже есть — он растёт от выполненных заказов и виден в
 * каталоге. У клиента такого уровня нет и быть не должно: клиент ничего не
 * продаёт, ему нечего показывать — есть только «человек настоящий», и оно
 * складывается из телефона и доведённого до конца заказа.
 */
export function usePeerBadges(peerIds: string[], isClient: boolean) {
  const [presence, setPresence] = useState<Record<string, Presence>>({});
  const [verified, setVerified] = useState<Set<string>>(new Set());

  // Строка ключей, а не сам массив: массив каждый раз новый, и эффект
  // перезапускался бы на каждую отрисовку списка
  const key = peerIds.slice().sort().join(',');

  useEffect(() => {
    const ids = key ? key.split(',') : [];
    if (ids.length === 0) {
      setPresence({});
      setVerified(new Set());
      return;
    }

    let alive = true;

    const readSeen = () =>
      getPresenceMany(ids).then((byUser) => {
        if (alive) setPresence(byUser);
      });

    async function readVerified() {
      if (isClient) {
        // Собеседники клиента — мастера: у них уровень доверия уже есть,
        // и он открыт всем, как в каталоге
        const { data } = await supabase
          .from('master_profiles')
          .select('id, verification_level')
          .in('id', ids);

        const trusted = new Set(
          ((data ?? []) as { id: string; verification_level: string }[])
            .filter((m) => m.verification_level && m.verification_level !== 'beginner')
            .map((m) => m.id),
        );
        if (alive) setVerified(trusted);
        return;
      }

      const trusted = await getVerifiedClients(ids);
      if (alive) setVerified(trusted);
    }

    readSeen();
    readVerified();

    // Присутствие живое, доверие — нет: уровень не меняется, пока человек
    // смотрит на список
    const timer = setInterval(readSeen, 60_000);

    return () => {
      alive = false;
      clearInterval(timer);
    };
  }, [key, isClient]);

  return { presence, verified };
}
