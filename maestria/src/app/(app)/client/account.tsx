import { AccountView } from '@/features/profile/AccountView';
import { ProfileShell } from '@/features/profile/ProfileShell';

export default function ClientAccountScreen() {
  return (
    <ProfileShell>
      <AccountView />
    </ProfileShell>
  );
}
