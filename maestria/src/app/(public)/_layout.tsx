import { Slot } from 'expo-router';
import { View } from 'react-native';

import { PublicHeader } from '@/components/public-header';
import { useTheme } from '@/features/theme/theme';

/**
 * Публичная витрина: каталог и карточки мастеров.
 *
 * Единственная часть приложения, доступная без входа. Нужна затем, что
 * маркетплейс, спрятанный за формой входа, не находится в поиске и не даёт
 * посмотреть до регистрации — а мастеру нечего дать в ссылке.
 *
 * Своя шапка вместо стековой: гостю нужны логотип и вход, а не стрелка «назад» —
 * возвращаться ему некуда, он пришёл сюда из поиска или по ссылке.
 */
export default function PublicLayout() {
  const { P } = useTheme();

  return (
    <View style={{ flex: 1, backgroundColor: P.bg }}>
      <PublicHeader />
      <Slot />
    </View>
  );
}
