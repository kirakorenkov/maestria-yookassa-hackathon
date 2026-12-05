import { Stack } from 'expo-router';

import { useStackScreenOptions } from '@/constants/navigation';

export default function AuthLayout() {
  const stack = useStackScreenOptions();

  // Вход и регистрация рисуют заголовок и стрелку рядом с полями формы.
  return <Stack screenOptions={{ ...stack, headerShown: false }} />;
}
