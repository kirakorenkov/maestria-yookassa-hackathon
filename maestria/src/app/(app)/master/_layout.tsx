import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/constants/navigation';

export default function MasterLayout() {
  return (
    <Stack screenOptions={useStackScreenOptions()}>
      {/* вкладки — без шапки; edit-profile и чат кладутся поверх со стрелкой «назад» */}
      <Stack.Screen name="(tabs)" options={{ headerShown: false }} />
    </Stack>
  );
}
