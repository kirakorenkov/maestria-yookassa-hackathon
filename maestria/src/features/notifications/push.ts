import { supabase } from '@/lib/supabase';

// Сохранить/обновить push-токен устройства (одна строка на токен).
// Токен может меняться — обновляем при каждом входе.
export async function savePushToken(
  userId: string,
  token: string,
  platform: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('push_tokens').upsert(
    { token, user_id: userId, platform, updated_at: new Date().toISOString() },
    { onConflict: 'token' },
  );
  return { error: error as Error | null };
}
