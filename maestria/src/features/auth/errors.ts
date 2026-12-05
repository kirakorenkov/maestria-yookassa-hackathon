// Простая проверка формата почты — чтобы ловить опечатки до обращения к серверу.
export function isValidEmail(email: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim());
}

// Переводит технические ошибки Supabase/сети в понятные человеку фразы по-русски.
export function friendlyAuthError(error: { message?: string } | null | undefined): string {
  const raw = (error?.message ?? '').toLowerCase();
  if (!raw) return 'Что-то пошло не так. Попробуйте ещё раз.';

  const secs = raw.match(/after (\d+) seconds/)?.[1];
  if (secs) return `Слишком часто. Подождите ${secs} сек. и попробуйте снова.`;
  if (raw.includes('rate limit') || raw.includes('too many'))
    return 'Слишком много попыток. Подождите немного и попробуйте снова.';

  if (raw.includes('unable to validate email') || (raw.includes('email') && raw.includes('invalid')))
    return 'Проверьте адрес почты — кажется, он введён неверно.';

  if (raw.includes('invalid login credentials') || raw.includes('invalid credentials'))
    return 'Неверная почта или пароль.';

  if (raw.includes('already registered') || raw.includes('already been registered') || raw.includes('user already'))
    return 'Аккаунт с такой почтой уже есть — попробуйте войти.';

  if (raw.includes('password') && (raw.includes('at least') || raw.includes('should be')))
    return 'Пароль слишком короткий — минимум 6 символов.';

  if (raw.includes('email not confirmed')) return 'Почта ещё не подтверждена.';

  if (raw.includes('expired') || (raw.includes('token') && raw.includes('invalid')) || raw.includes('otp'))
    return 'Неверный или просроченный код. Запросите новый.';

  if (raw.includes('network') || raw.includes('fetch') || raw.includes('failed to fetch') || raw.includes('load failed'))
    return 'Нет связи с сервером. Проверьте интернет и попробуйте снова.';

  return 'Что-то пошло не так. Попробуйте ещё раз.';
}
