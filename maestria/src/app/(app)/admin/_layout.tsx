import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/constants/navigation';

// Раздел модерации. Кто сюда допущен — решает охранник маршрутов
// (route-guard), а что видно внутри — правила доступа в базе.
export default function AdminLayout() {
  return <Stack screenOptions={useStackScreenOptions()} />;
}
