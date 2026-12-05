import { Image } from 'expo-image';
import { Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { AvatarPalette, FontFamily } from '@/constants/design';
import { useTheme } from '@/features/theme/theme';
import { useThumb } from '@/hooks/use-thumb';

/**
 * Портрет собеседника: фотография, а без неё — буква на цветном кружке.
 *
 * Серый кружок с буквой был у всех одинаковый, и списки — переписки, заявки,
 * отзывы — читались строчками без лиц: чтобы отличить Ирину от Игната,
 * приходилось читать имя. Цвет считается из самого имени, поэтому у человека
 * он всегда один и тот же: собеседника узнают раньше, чем прочтут.
 *
 * Оттенки приглушённые и тёплые, из семьи песочного: портрет служит
 * опознаванию, а не привлечению внимания, и спорить с бордовой кнопкой ему
 * незачем.
 *
 * Фотографию берём уменьшенной копией, если она есть: этот портрет рисуют
 * списки, где его сторона — 42–64 точки, а сам файл сохранён в 512. У
 * портретов, загруженных до появления копий, её нет — покажется оригинал,
 * как и раньше (см. hooks/use-thumb).
 */
export function InitialsAvatar({
  url,
  name,
  size,
  style,
}: {
  url?: string | null;
  name?: string | null;
  size: number;
  style?: StyleProp<ViewStyle>;
}) {
  const { scheme } = useTheme();
  const small = useThumb(url);
  const box = { width: size, height: size, borderRadius: size / 2 };

  if (url && small) {
    return (
      <Image
        source={{ uri: small }}
        style={[box, style as object]}
        contentFit="cover"
        cachePolicy="memory-disk"
      />
    );
  }

  const set = AvatarPalette[scheme];
  const i = tintIndex(name, set.bg.length);

  return (
    <View
      style={[
        box,
        { backgroundColor: set.bg[i], alignItems: 'center', justifyContent: 'center' },
        style,
      ]}
    >
      <Text
        style={{
          fontFamily: FontFamily.semibold,
          fontSize: Math.round(size * 0.4),
          color: set.ink[i],
        }}
      >
        {name?.trim()?.[0]?.toUpperCase() ?? '?'}
      </Text>
    </View>
  );
}

/**
 * Номер оттенка по имени.
 *
 * Сумма кодов букв, а не случайное число: цвет должен быть у человека
 * постоянным, иначе он перестаёт помогать узнавать и начинает мешать —
 * один и тот же собеседник каждый раз выглядел бы по-новому.
 */
function tintIndex(name: string | null | undefined, count: number): number {
  const text = (name ?? '').trim();
  if (!text) return 0;

  let sum = 0;
  for (let i = 0; i < text.length; i++) sum = (sum + text.charCodeAt(i)) % 997;
  return sum % count;
}
