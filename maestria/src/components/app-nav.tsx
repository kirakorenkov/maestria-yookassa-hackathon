import { type BottomTabBarProps } from 'expo-router/build/react-navigation/bottom-tabs/types';
import { useEffect, useRef, useState } from 'react';
import { Animated, Easing, Platform, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { useReducedMotion } from '@/components/motion';
import { FontFamily, GridWidth, Radius, Space } from '@/constants/design';
import { AvatarMenu } from '@/features/profile/AvatarMenu';
import { ThemeToggleButton } from '@/features/theme/theme-switch';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * С этой ширины навигация уезжает наверх — как в макете.
 * Ниже — телефонная раскладка: иконки внизу, под большим пальцем.
 *
 * Было 900 — и в телефонный режим проваливались обычные оконные раскладки
 * на компьютере: браузер считает точки после деления на масштаб системы,
 * и окно в 1100 физических пикселей при масштабе 150% — это 730 точек.
 * Верхнее меню (логотип, три ссылки, аватарка) занимает около 500 точек,
 * так что 600 — честная граница «здесь уже не телефон».
 */
export const TOP_NAV_FROM = 600;

/**
 * Навигация приложения.
 *
 * На широком экране — верхняя строка: логотип слева, текстовые ссылки, тонкая
 * линия снизу. Вкладки с иконками внизу монитора — это телефонный приём,
 * на вебе он выглядит как мобильное приложение, растянутое на десктоп.
 *
 * На узком экране — обычные нижние вкладки: значок активной лежит в бордовой
 * пилюле, подпись под ней бордовая и жирнее.
 */
export function AppNav({ state, descriptors, navigation, insets }: BottomTabBarProps) {
  const styles = useStyles();
  const { P } = useTheme();
  const { width } = useWindowDimensions();
  const wide = width >= TOP_NAV_FROM;
  const reduced = useReducedMotion();
  const [barWidth, setBarWidth] = useState(0);
  const [markX] = useState(() => new Animated.Value(0));
  const previousWidth = useRef(0);
  const bottomPadding = Math.max(insets.bottom, Space.sm);

  useEffect(() => {
    if (wide || !barWidth) return;
    const x = (state.index + 0.5) * barWidth / state.routes.length - 2;
    const resized = previousWidth.current !== barWidth;
    previousWidth.current = barWidth;

    // Смена вкладки ведёт метку к выбранному разделу. При повороте экрана
    // старая позиция уже не соответствует ни одной вкладке.
    if (resized || reduced) {
      markX.setValue(x);
      return;
    }

    const movement = Animated.timing(markX, {
      toValue: x,
      duration: 230,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: Platform.OS !== 'web',
    });
    movement.start();
    return () => movement.stop();
  }, [barWidth, markX, reduced, state.index, state.routes.length, wide]);

  const go = (route: (typeof state.routes)[number], focused: boolean) => {
    const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
    if (!focused && !event.defaultPrevented) navigation.navigate(route.name, route.params);
  };

  const items = state.routes.map((route, index) => {
    const { options } = descriptors[route.key];
    const focused = state.index === index;
    const label =
      typeof options.tabBarLabel === 'string' ? options.tabBarLabel : (options.title ?? route.name);
    return { route, focused, label, options };
  });

  if (wide) {
    // Профиль — не раздел, а «вы». Поэтому справа аватаркой, а не в ряду
    // разделов: иначе он тянет на себя внимание наравне с «Заказами»,
    // хотя заходят туда раз в месяц. Так же устроено везде, где есть аккаунт.
    const profileItem = items.find((i) => i.route.name === 'profile');
    const sections = items.filter((i) => i.route.name !== 'profile');

    return (
      // Шапка помечена «плоской»: подъём с тенью здесь лишний. Разделы —
      // это надписи в один ряд, и приподнятое слово тянет за собой всю
      // строку, отчего шапка выглядит дрожащей. Наведение тут показывает
      // цвет, а не объём.
      <View style={styles.top}>
        <View style={styles.topInner}>
          {/* Логотип ведёт на главную: это первое, во что тыкают, когда
              хотят вернуться в начало, и до сих пор он молчал */}
          <Pressable
            onPress={() => {
              const home = state.routes.findIndex((r) => r.name === 'index');
              if (home >= 0) go(state.routes[home], state.index === home);
            }}
            accessibilityRole="button"
            accessibilityLabel="На главную"
          >
            <Text style={styles.logo}>maestria</Text>
          </Pressable>
          <View accessibilityRole="tablist" style={styles.links}>
            {sections.map(({ route, focused, label, options }) => (
              <Pressable
                key={route.key}
                onPress={() => go(route, focused)}
                style={styles.link}
                accessibilityRole="tab"
                aria-selected={focused}
              >
                <Text style={[styles.linkText, focused && styles.linkTextActive]}>{label}</Text>
                {options.tabBarBadge ? (
                  <View style={styles.dot}>
                    <Text style={styles.dotText}>{options.tabBarBadge}</Text>
                  </View>
                ) : null}
              </Pressable>
            ))}
          </View>

          {/* Оформление рядом с аватаркой, а не среди разделов: это про
              «вас», а не про часть приложения. Тем же значком, что на
              витрине, — человек мог увидеть его ещё до входа.
              Своей группой, потому что между разделами шаг 32: значок
              и аватарка на таком расстоянии читались бы как два раздела */}
          <View style={styles.right}>
            <ThemeToggleButton />

            {/* Нажатие на аватарку открывает меню, а не экран профиля:
                чаще всего оттуда нужен один раздел — мерки, аккаунт, выход, —
                и открывать ради него целую страницу дорого. Сам профиль
                по-прежнему в одном нажатии: он первой строкой меню */}
            {profileItem ? (
              <AvatarMenu
                focused={profileItem.focused}
                onOpenProfile={() => go(profileItem.route, profileItem.focused)}
              />
            ) : null}
          </View>
        </View>
      </View>
    );
  }

  return (
    <View
      style={[styles.bottom, { paddingBottom: bottomPadding }]}
      onLayout={(event) => setBarWidth(event.nativeEvent.layout.width)}
      accessibilityRole="tablist"
    >
      {items.map(({ route, focused, label, options }) => (
        <Pressable
          key={route.key}
          onPress={() => go(route, focused)}
          style={styles.tab}
          accessibilityRole="tab"
          aria-selected={focused}
        >
          {/* Активную вкладку держат цвет и точка под подписью, а не
              подложка. Розовая пилюля под значком читалась как отдельная
              кнопка — пять таких встык выглядели переключателем, а не
              «вы здесь». Бордо здесь только в точке: цвет действия не
              должен быть фоном половины панели */}
          <View style={styles.iconBox}>
            {options.tabBarIcon?.({
              focused,
              color: focused ? P.ink : P.faint,
              size: 22,
            })}
            {options.tabBarBadge ? (
              <View style={styles.badge}>
                <Text style={styles.badgeText}>{options.tabBarBadge}</Text>
              </View>
            ) : null}
          </View>
          <Text style={[styles.tabLabel, focused && styles.tabLabelActive]}>{label}</Text>
          <View style={styles.mark} />
        </Pressable>
      ))}
      {barWidth > 0 ? (
        <Animated.View
          pointerEvents="none"
          {...(Platform.OS === 'web' ? { dataSet: { tabIndicator: 'true' } } : {})}
          style={[styles.markOn, { bottom: bottomPadding, transform: [{ translateX: markX }] }]}
        />
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  // ——— широкий экран: строка сверху ———
  top: {
    borderBottomWidth: 1,
    borderBottomColor: P.line,
    backgroundColor: P.surface,
  },
  topInner: {
    width: '100%',
    // Шапка выравнивается по самой широкой сетке приложения, а не по колонке
    // с текстом: иначе на дашборде и в каталоге меню окажется уже содержимого
    // под ним, и логотип «уедет» внутрь страницы
    maxWidth: GridWidth + Space.xxl * 2,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xxl,
    paddingHorizontal: Space.xl,
    paddingVertical: Space.lg - 2,
  },
  // Логотип крупнее ссылок и бордовый — он не должен читаться как ещё один
  // пункт меню: это подпись бренда, а не раздел
  logo: {
    fontFamily: FontFamily.logo,
    fontSize: 23,
    letterSpacing: -0.8,
    color: P.brand,
  },
  links: { flexDirection: 'row', gap: Space.xl, alignItems: 'center', flex: 1 },
  // Значок темы и аватарка стоят вплотную, отдельно от ряда разделов
  right: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  link: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2, paddingVertical: Space.xs },
  linkText: { ...T.meta, fontSize: 14, color: P.muted },
  // Активный раздел — чёрный, а не бордовый: бордо бережём для действия
  linkTextActive: { color: P.ink, fontFamily: FontFamily.semibold },
  dot: {
    minWidth: 17,
    height: 17,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  dotText: { fontFamily: FontFamily.semibold, fontSize: 10, color: P.onBrand },

  // ——— телефон: вкладки снизу ———
  bottom: {
    flexDirection: 'row',
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.surface,
    paddingTop: Space.sm,
  },
  tab: { flex: 1, alignItems: 'center', gap: 3 },
  // Рамка вокруг значка нужна бейджу: ему надо от чего-то считать угол
  iconBox: { width: 44, height: 24, alignItems: 'center', justifyContent: 'center' },
  tabLabel: { fontFamily: FontFamily.regular, fontSize: 10.5, color: P.faint },
  tabLabelActive: { color: P.ink, fontFamily: FontFamily.semibold },
  /**
   * Точка под активной вкладкой.
   *
   * Место под неё занято всегда — и у активной, и у остальных: иначе при
   * переключении подписи прыгали бы на четыре точки вверх-вниз.
   */
  mark: { width: 4, height: 4, borderRadius: 2, backgroundColor: 'transparent', marginTop: 1 },
  markOn: { position: 'absolute', left: 0, width: 4, height: 4, borderRadius: 2, backgroundColor: P.brand },
  badge: {
    position: 'absolute',
    // Считается от рамки значка: подложки, от которой он отсчитывался
    // раньше, больше нет
    top: -3,
    right: 4,
    minWidth: 15,
    height: 15,
    borderRadius: 8,
    paddingHorizontal: 4,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  badgeText: { fontFamily: FontFamily.semibold, fontSize: 9, color: P.onBrand },
}));
