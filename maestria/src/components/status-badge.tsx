import { Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { ORDER_STATUS_INFO } from '@/features/orders/status';
import { type OrderStatus } from '@/features/orders/types';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Статус заказа — тихой цветной плашкой.
 *
 * Была точка 6×6 цветом и чёрная подпись рядом. Смысл читался, но только
 * чтением: шесть состояний выглядели шестью одинаковыми серыми строчками, и
 * в списке из десяти заказов «ждёт ответа» ничем не отличался от
 * «выполнен», пока не прочтёшь. Цвет отвечает на это быстрее слова.
 *
 * Почему плашка тихая, а не залитая в полный цвет: когда-то от насыщенных
 * заливок отказались, и правильно — шесть ярких прямоугольников на экране
 * складываются в радугу и перекрикивают бордовую кнопку. Здесь пара
 * «подложка в одну восьмую силы + тёмный текст того же тона»: цвет виден,
 * но по громкости плашка остаётся ниже кнопки и ниже цены.
 */
export function StatusBadge({ status }: { status: OrderStatus }) {
  const styles = useStyles();
  const { P } = useTheme();
  const info = ORDER_STATUS_INFO[status];

  return (
    <View style={[styles.pill, { backgroundColor: P[info.bg] }]}>
      <Text style={[styles.label, { color: P[info.ink] }]} numberOfLines={1}>
        {info.label}
      </Text>
    </View>
  );
}

const useStyles = makeStyles(({ T }) => ({
  pill: {
    alignSelf: 'flex-start',
    flexShrink: 1,
    minWidth: 0,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.sm + 2,
    paddingVertical: 4,
  },
  label: { ...T.meta, fontSize: 12.5, fontFamily: FontFamily.medium },
}));
