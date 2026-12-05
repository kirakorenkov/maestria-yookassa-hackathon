import { WifiOff } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Animated, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/components/motion';
import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { useOffline } from '@/lib/connection';

/**
 * «Нет соединения» — одна строка поверх всех экранов.
 *
 * Пилюлей сверху по центру, а не полосой во всю ширину: полоса сдвигала бы
 * или перекрывала шапку экрана с кнопкой «назад», а пилюля занимает место
 * над заголовком и нажатия не ловит — всё под ней работает как было.
 *
 * Чёрной, а не бордовой: бордо у нас — «сюда нажать», а здесь нажимать
 * нечего. Показывается с задержкой в секунду: короткий провал сети при
 * переходе между вышками иначе мигал бы плашкой на каждом шагу.
 */
export function OfflineBanner() {
  const styles = useStyles();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const offline = useOffline();
  const reduced = useReducedMotion();
  const [waited, setWaited] = useState(false);
  const shown = offline && waited;
  // Значение анимации — в состоянии, а не в ref: читать ref при отрисовке
  // компилятор React запрещает
  const [fade] = useState(() => new Animated.Value(0));

  useEffect(() => {
    if (!offline) return;
    const t = setTimeout(() => setWaited(true), 1000);
    return () => {
      clearTimeout(t);
      setWaited(false);
    };
  }, [offline]);

  useEffect(() => {
    Animated.timing(fade, {
      toValue: shown ? 1 : 0,
      duration: reduced ? 0 : 220,
      useNativeDriver: true,
    }).start();
  }, [shown, reduced, fade]);

  return (
    <View pointerEvents="none" style={[styles.wrap, { top: insets.top + Space.sm }]}>
      <Animated.View
        style={[
          styles.pill,
          {
            opacity: fade,
            transform: [{ translateY: fade.interpolate({ inputRange: [0, 1], outputRange: [-8, 0] }) }],
          },
        ]}
        // Прозрачная плашка остаётся в разметке ради плавного появления, но
        // программа чтения с экрана должна её не замечать: иначе «Нет
        // соединения» зачитывалось бы на каждой странице при живой сети.
        // accessibilityElementsHidden в браузере не работает — нужен aria-hidden
        accessibilityRole={shown ? 'alert' : undefined}
        accessibilityLiveRegion="polite"
        aria-hidden={!shown}
        accessibilityElementsHidden={!shown}
        importantForAccessibility={shown ? 'yes' : 'no-hide-descendants'}
      >
        <WifiOff size={15} color={P.onFill} strokeWidth={2} />
        <Text style={styles.text}>Нет соединения с интернетом — проверьте сеть</Text>
      </Animated.View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: {
    position: 'absolute',
    left: 0,
    right: 0,
    alignItems: 'center',
    zIndex: 1000,
    paddingHorizontal: Space.lg,
  },
  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    maxWidth: 520,
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md + 2,
    borderRadius: Radius.pill,
    backgroundColor: P.fill,
  },
  text: { ...T.meta, fontSize: 13, color: P.onFill, fontFamily: FontFamily.medium, flexShrink: 1 },
}));
