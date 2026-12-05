import { type NativeStackHeaderProps } from 'expo-router/build/react-navigation/native-stack/types';
import { createElement } from 'react';

import { AppHeader } from '@/components/app-header';
import { useTheme } from '@/features/theme/theme';

import { FontFamily } from './design';

/**
 * Оформление навигации — одно на всё приложение, чтобы клиент и мастер
 * не разъехались по виду.
 */

// Шапка стеков — своя (см. AppHeader): стандартная прибивает стрелку «назад»
// к краю окна, а содержимое у нас в узкой колонке по центру, и на мониторе
// стрелка оказывалась далеко от заголовка, к которому относится.
//
// Именно createElement, а не `header: AppHeader`: навигация ждёт здесь
// функцию-рендер и вызывает её напрямую. Передашь компонент — его хуки
// засчитаются вызывающему компоненту, и на экранах без шапки React падает
// с «Rendered more hooks than during the previous render».
//
// Хук, а не готовый объект: цвет подложки зависит от темы, а объект,
// собранный один раз при загрузке файла, застыл бы со светлым фоном.
export function useStackScreenOptions() {
  const { P } = useTheme();

  return {
    header: (props: NativeStackHeaderProps) => createElement(AppHeader, props),
    contentStyle: { backgroundColor: P.bg },
  } as const;
}

/**
 * Нижние вкладки.
 *
 * Активная вкладка — единственное место, где бордо значит не «действие»,
 * а «вы здесь». Это оправдано: вкладки — главный ориентир в приложении,
 * и других бордовых пятен рядом нет.
 */
export function useTabScreenOptions() {
  const { P } = useTheme();

  return {
    headerShown: false,
    tabBarActiveTintColor: P.brand,
    tabBarInactiveTintColor: P.faint,
    tabBarLabelStyle: { fontFamily: FontFamily.medium, fontSize: 11 },
    tabBarStyle: { backgroundColor: P.bg, borderTopColor: P.line },
    tabBarBadgeStyle: { backgroundColor: P.brand, fontFamily: FontFamily.semibold, fontSize: 10 },
  } as const;
}
