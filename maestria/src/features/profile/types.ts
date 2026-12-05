export type UserRole = 'client' | 'master';

export interface Profile {
  id: string;
  role: UserRole;
  full_name: string;
  city: string;
  phone: string | null;
  avatar_url: string | null;
  created_at: string;
}
