import { PersonalScreen } from '@/features/profile/PersonalScreen';
import { ProfileShell } from '@/features/profile/ProfileShell';

// Экран один на обе роли — здесь только маршрут (как у «Аккаунта»)
export default function ClientPersonalScreen() {
  return (
    <ProfileShell>
      <PersonalScreen />
    </ProfileShell>
  );
}
