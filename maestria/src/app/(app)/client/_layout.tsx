import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/constants/navigation';

export default function ClientLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* вкладки — без шапки; детальные экраны кладутся поверх и получают стрелку «назад» */}
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
      {/* У примерки свой вложенный навигатор со своей шапкой. Внешняя шапка
          над ним пустая, и когда стрелка «назад» научилась вести к заказу
          без истории, их стало две — одна над другой */}
      <Stack.Screen name="fitting" options={{ headerShown: false }} />
    </Stack>
  );
}
