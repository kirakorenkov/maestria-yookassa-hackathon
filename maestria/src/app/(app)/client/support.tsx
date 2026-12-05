import { SupportScreen } from '@/features/support/SupportScreen';
import { ProfileShell } from '@/features/profile/ProfileShell';

// Экран один на обе роли — здесь только маршрут (как у «Аккаунта»)
export default function ClientSupportScreen() {
  return (
    <ProfileShell>
      <SupportScreen />
    </ProfileShell>
  );
}
