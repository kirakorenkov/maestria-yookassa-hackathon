import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/constants/navigation';

/**
 * У примерки свой вложенный навигатор — и он должен выглядеть как весь
 * остальной проект.
 *
 * Стоял голый `<Stack />` с настройками по умолчанию: заголовок рисовала
 * сама навигация — мелким кеглем, у левого края окна, мимо колонки
 * содержимого. Экран из-за этого выглядел чужим среди прочих, где название
 * набрано как название раздела.
 */
export default function FittingStackLayout() {
  return <Stack screenOptions={useStackScreenOptions()} />;
}
