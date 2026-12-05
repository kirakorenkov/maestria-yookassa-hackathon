import { useLocalSearchParams, useRouter } from 'expo-router';

import { AuthFooter, AuthHeader, AuthLayout, FooterText, PrimaryButton, SecondaryButton } from './ui';

// Под какое действие человека попросили войти — чтобы подпись объясняла,
// зачем вообще аккаунт, а не висела абстрактным «войдите».
const SUBTITLE: Record<string, string> = {
  order: 'Чтобы оставить заявку, нужен аккаунт Maestria',
  write: 'Чтобы написать мастеру, нужен аккаунт Maestria',
};

/**
 * Нейтральный экран между действием гостя и формой входа.
 *
 * Раньше гостя вели сразу на «С возвращением» — а мы не знаем, новый это
 * человек или нет, пока он не ввёл данные. Здесь история не предполагается:
 * два равнозначных пути. «С возвращением» осталось на самой форме входа —
 * там его выбирает тот, кто действительно возвращается.
 */
export default function ContinueScreen() {
  const router = useRouter();
  const { intent } = useLocalSearchParams<{ intent?: string }>();
  const subtitle = (intent && SUBTITLE[intent]) || 'Чтобы продолжить, нужен аккаунт Maestria';

  return (
    <AuthLayout>
      <AuthHeader title="Войдите или зарегистрируйтесь" subtitle={subtitle} />

      <PrimaryButton label="Зарегистрироваться" onPress={() => router.push('/(auth)/register')} />
      <SecondaryButton label="Войти" onPress={() => router.push('/(auth)/login')} />

      <AuthFooter>
        <FooterText>Аккаунт нужен один раз — потом вход в одно касание.</FooterText>
      </AuthFooter>
    </AuthLayout>
  );
}
