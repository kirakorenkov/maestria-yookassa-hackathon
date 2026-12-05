import { AccountView } from '@/features/profile/AccountView';
import { ProfileShell } from '@/features/profile/ProfileShell';

export default function MasterAccountScreen() {
  return (
    <ProfileShell>
      <AccountView />
    </ProfileShell>
  );
}
