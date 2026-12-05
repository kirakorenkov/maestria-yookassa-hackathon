import { BadgeCheck } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Text, View } from 'react-native';

import { Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { getClientCard, type ClientCard } from './client-card';
import { formatLastSeen, isOnline, type Presence } from './presence';
import { usePresenceOf } from './use-presence';

/**
 * Кто этот человек — то, что мастер вправе знать о клиенте.
 *
 * Клиент про мастера знает всё: опыт, работы, отзывы, срок ответа. Мастер
 * про клиента — имя и город, а решать «браться ли» ему. Здесь ровно то, что
 * отвечает на его настоящий вопрос: человек на площадке давно или зашёл
 * вчера, доводил ли заказы до конца, у экрана ли сейчас.
 *
 * Чего здесь нет и не будет: у кого он шился, что заказывал и за сколько.
 * Это не про доверие, а про чужие дела.
 *
 * Разложено на части не ради красоты кода: сведения садятся в разных
 * местах. Признак доверия и присутствие — рядом с именем, потому что
 * читаются вместе с ним; всё остальное — в карточке окном
 * (см. страницу master/client/[id] и панель ClientPanel), потому что читают
 * это один раз, когда решают, браться ли, а не при каждом открытии заказа.
 */

/** Данные для карточки. Пусто — блоков просто нет, экран как раньше. */
export function useClientFacts(clientId: string | null | undefined) {
  const [card, setCard] = useState<ClientCard | null>(null);
  // Присутствие — общим хуком: оно нужно и клиенту про мастера, и не
  // должно жить двумя копиями с разными правилами обновления
  const presence = usePresenceOf(clientId);

  useEffect(() => {
    if (!clientId) return;
    let alive = true;

    // Карточка, в отличие от присутствия, пока экран открыт не меняется
    getClientCard(clientId).then((c) => alive && setCard(c));

    return () => {
      alive = false;
    };
  }, [clientId]);

  return { card, presence };
}

/**
 * Галочка рядом с именем.
 *
 * Значком, а не плашкой со словом «Подтверждён»: плашка под именем — это
 * ещё одна строка, и она спорит с самим именем за внимание. Значок читается
 * тем же движением глаза, что и имя, и ровно это означает — «с этим именем
 * всё в порядке».
 *
 * Цвет свой, не бордовый: бордо у нас значит «сюда нажимать», а тут нажимать
 * некуда. Приглушённый чернильный — факт, сказанный тихо.
 */
export function VerifiedMark({ verified }: { verified: boolean }) {
  const { P } = useTheme();
  if (!verified) return null;
  return <BadgeCheck size={15} color={P.muted} strokeWidth={2.2} />;
}

/**
 * «в сети» / «был два часа назад» — просто подписью.
 *
 * Точки здесь больше нет, и это главное изменение. Была строка «● в сети»
 * второй строчкой под именем: точка висела сама по себе слева, у неё не
 * было никакой связи с портретом или именем, и вместе с галочкой у имени
 * получалась россыпь мелких значков в углу. Теперь присутствие показывает
 * сам портрет — точкой в его углу (см. OnlineDot), а здесь остаётся только
 * фраза, которую читают.
 */
export function PresenceText({ presence }: { presence: Presence | null }) {
  const styles = useStyles();
  const text = formatLastSeen(presence);
  if (!text) return null;

  return (
    <Text style={[styles.presence, isOnline(presence) && styles.presenceOn]} numberOfLines={1}>
      {text}
    </Text>
  );
}

/**
 * Зелёная точка в углу портрета — «человек здесь прямо сейчас».
 *
 * Ставится поверх портрета, поэтому у неё обводка цветом фона: без неё
 * зелёное пятно сливается с тёмной фотографией и выглядит грязью на щеке.
 * Размер считается от портрета, а не задаётся числом: на портрете 52 точки
 * и на портрете 28 нужна разная точка, а правило одно — примерно четверть.
 *
 * Когда человека нет, точки нет вовсе: серая точка «не в сети» — это
 * значок, который ничего не сообщает, но занимает место и тянет взгляд.
 */
export function OnlineDot({
  presence,
  size = 44,
  surface,
}: {
  presence: Presence | null;
  size?: number;
  /**
   * Цвет подложки, на которой лежит портрет.
   *
   * Обводка точки должна совпадать с фоном ЗА портретом, а не быть белой:
   * на панели «О клиенте» подложка `bgSoft`, в тёмной теме — `surface`, и
   * белое кольцо там читалось бы как ошибка вёрстки. По умолчанию — фон
   * страницы, как было.
   */
  surface?: string;
}) {
  const styles = useStyles();
  if (!isOnline(presence)) return null;

  const d = Math.max(8, Math.round(size * 0.26));
  const border = d >= 12 ? 2.5 : 2;

  return (
    <View
      style={[
        styles.dot,
        { width: d, height: d, borderRadius: d / 2, borderWidth: border },
        surface ? { borderColor: surface } : null,
      ]}
    />
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  presence: { ...T.meta, fontSize: 13, color: P.muted },
  // «В сети» — зелёным словом, а не только точкой: цвет здесь означает
  // «сейчас», и он же горит на портрете. Остальные состояния серые
  presenceOn: { color: P.success },
  dot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    backgroundColor: P.success,
    borderColor: P.bg,
  },
}));
