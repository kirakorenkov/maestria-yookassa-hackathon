import { POLICY_VERSION } from '@/features/legal/documents';
import { markDeliberateSignOut, supabase } from '@/lib/supabase';

export async function signInWithEmail(email: string, password: string) {
  const { data, error } = await supabase.auth.signInWithPassword({ email: email.trim(), password });
  return { data, error };
}

export async function signUpWithEmail(email: string, password: string) {
  // Пока почта не подтверждена, сессии может не быть. Версия в данных
  // регистрации позволяет базе записать согласие до первого входа.
  const { data, error } = await supabase.auth.signUp({
    email: email.trim(),
    password,
    options: { data: { maestria_privacy_version: POLICY_VERSION } },
  });
  return { data, error };
}

export async function signOut() {
  markDeliberateSignOut();
  const { error } = await supabase.auth.signOut();
  return { error };
}

export async function getSession() {
  const { data, error } = await supabase.auth.getSession();
  return { data, error };
}

// Шаг 1 сброса пароля: Supabase отправляет письмо с кодом восстановления.
// Ответ одинаков даже если аккаунта нет — чтобы не раскрывать, есть ли такая почта.
export async function sendPasswordResetCode(email: string) {
  const { error } = await supabase.auth.resetPasswordForEmail(email.trim());
  return { error };
}

// Шаг 2: проверяем 6-значный код из письма. При успехе пользователь входит в сессию.
export async function verifyPasswordResetCode(email: string, token: string) {
  const { data, error } = await supabase.auth.verifyOtp({
    email: email.trim(),
    token: token.trim(),
    type: 'recovery',
  });
  return { data, error };
}

// Шаг 3: задаём новый пароль уже вошедшему пользователю.
export async function updatePassword(newPassword: string) {
  const { data, error } = await supabase.auth.updateUser({ password: newPassword });
  return { data, error };
}
