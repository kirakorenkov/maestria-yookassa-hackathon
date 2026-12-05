import { Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';
import { VERIFICATION_LEVELS, type VerificationLevel } from '@/features/masters/constants';

/**
 * Бейдж доверия. У начинающих не показываем.
 *
 * Когда-то он был ярко-синим и золотым и перекрикивал имя мастера и цену —
 * от такого цвета отказались правильно. Но качнулось в другую крайность:
 * серая обводка среди других серых чипов ничего не сообщала, «подтверждён»
 * терялся в ряду «Джинсы · Платья · Аксессуары».
 *
 * Середина: тихая подложка. Цвет виден и означает «этому можно верить», но
 * по громкости бейдж остаётся ниже цены и кнопки. Верхние уровни
 * по-прежнему отличаются ВЕСОМ, а не оттенком: чёрная плашка против
 * тонированной — иначе три уровня превратились бы в три наклейки.
 */
export function VerificationBadge({ level }: { level: VerificationLevel }) {
  const styles = useStyles();

  if (level === 'beginner') return null;
  const info = VERIFICATION_LEVELS[level] ?? VERIFICATION_LEVELS.beginner;
  const solid = level === 'maestro' || level === 'top';

  return (
    <View style={[styles.badge, solid ? styles.solid : styles.outline]}>
      <Text style={[styles.text, solid ? styles.textSolid : styles.textOutline]}>{info.label}</Text>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  badge: {
    alignSelf: 'flex-start',
    borderRadius: Radius.sm - 2,
    paddingHorizontal: Space.sm,
    paddingVertical: 3,
  },
  outline: { backgroundColor: P.accentBlueBg },
  solid: { backgroundColor: P.fill },
  /**
   * 10.5, а не 9.5.
   *
   * Прописные с разгоном читаются мельче своего кегля, и на телефоне
   * «ПОДТВЕРЖДЁННЫЙ» в 9.5 превращался в серую полоску: видно, что что-то
   * написано, а что — нет.
   */
  text: { fontFamily: FontFamily.semibold, fontSize: 10.5, letterSpacing: 0.9, textTransform: 'uppercase' },
  textOutline: { color: P.accentBlue },
  textSolid: { color: P.onFill },
}));
