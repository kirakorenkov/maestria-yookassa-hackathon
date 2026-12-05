import { Stack } from 'expo-router';
import { View } from 'react-native';

import { useAuth } from '@/features/auth/auth-context';
import { MasterCardView } from '@/features/masters/MasterCardView';

/**
 * Своя карточка глазами клиента.
 *
 * Раньше это была модалка внутри профиля, открытая его локальным состоянием, —
 * то есть попасть сюда можно было только нажав кнопку на том же экране. С
 * главной «Моя карточка» вела просто на вкладку профиля, где мастеру надо было
 * ещё раз найти ту же кнопку. Отдельный экран решает это разом: на него ведут
 * оба входа, работает стрелка «назад», а на вебе у страницы появляется адрес.
 */
export default function MasterPreviewScreen() {
  const { session } = useAuth();

  return (
    <>
      <Stack.Screen options={{ title: 'Моя карточка' }} />
      <View style={{ flex: 1 }}>
        {session ? <MasterCardView masterId={session.user.id} preview /> : null}
      </View>
    </>
  );
}
