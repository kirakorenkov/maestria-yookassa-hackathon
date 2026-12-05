import { useEffect, useRef } from 'react';
import { Animated, Easing, Text, View } from 'react-native';

import { FontFamily, Space } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';

/**
 * Экран загрузки: логотип и бегущая строка.
 *
 * Раньше здесь крутился системный спиннер — он выглядит как «приложение
 * думает», а не как бренд. Полоска волосяная (1,5 пикселя) и бежит слева
 * направо: тонкость и есть признак дорогого, поэтому не делаем её толще.
 */
export function BrandLoader({ caption = 'Подбираем мастеров' }: { caption?: string }) {
  const styles = useStyles();
  const progress = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    const run = Animated.loop(
      Animated.timing(progress, {
        toValue: 1,
        duration: 1500,
        easing: Easing.bezier(0.65, 0, 0.35, 1),
        useNativeDriver: true,
      }),
    );
    run.start();
    return () => run.stop();
  }, [progress]);

  // Полоска длиной 40% прогоняется от левого края за правый
  const translateX = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [-TRACK * 0.4, TRACK],
  });

  return (
    <View style={styles.wrap}>
      <Text style={styles.logo}>maestria</Text>
      <View style={styles.track}>
        <Animated.View style={[styles.bar, { transform: [{ translateX }] }]} />
      </View>
      <Text style={styles.caption}>{caption}</Text>
    </View>
  );
}

const TRACK = 190;

const useStyles = makeStyles(({ P, T }) => ({
  wrap: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xl,
    backgroundColor: P.bg,
  },
  logo: {
    fontFamily: FontFamily.logo,
    fontSize: 40,
    letterSpacing: -1.4,
    color: P.brand,
  },
  track: { width: TRACK, height: 1.5, backgroundColor: P.line, overflow: 'hidden' },
  bar: { width: TRACK * 0.4, height: 1.5, backgroundColor: P.brand },
  caption: {
    fontFamily: FontFamily.semibold,
    fontSize: 11,
    letterSpacing: 1.3,
    textTransform: 'uppercase',
    color: P.faint,
  },
}));
