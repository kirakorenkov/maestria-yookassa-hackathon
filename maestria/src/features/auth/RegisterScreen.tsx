import { useRouter } from 'expo-router';
import { CircleCheckBig } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { type TextInput } from 'react-native';

import { recordConsent } from '@/features/legal/consent';

import { signUpWithEmail } from './auth';
import { ConsentCheckbox } from './ConsentCheckbox';
import { friendlyAuthError, isValidEmail } from './errors';
import {
  AuthField,
  AuthFooter,
  AuthHeader,
  AuthLayout,
  ErrorText,
  FooterText,
  LinkButton,
  PrimaryButton,
} from './ui';

export default function RegisterScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [done, setDone] = useState(false);
  const [consent, setConsent] = useState(false);
  const passwordRef = useRef<TextInput>(null);

  async function handleRegister() {
    if (!isValidEmail(email)) {
      setErrorMsg('Введите правильную почту, например name@mail.ru');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Пароль должен быть не короче 6 символов.');
      return;
    }
    if (!consent) {
      setErrorMsg('Чтобы создать аккаунт, нужно согласиться с обработкой персональных данных.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    const { data, error } = await signUpWithEmail(email, password);
    // Фиксируем согласие сразу после создания аккаунта: галочка без записи
    // в базе ничего не доказывает. Ошибку записи не показываем — аккаунт уже
    // создан, и человека незачем пугать; согласие переспросим при входе.
    if (!error && data.user) await recordConsent(data.user.id);
    setLoading(false);
    if (error) {
      setErrorMsg(friendlyAuthError(error));
      return;
    }
    setDone(true);
  }

  if (done) {
    return (
      <AuthLayout>
        <AuthHeader
          icon={CircleCheckBig}
          title="Почти готово"
          subtitle="Если потребуется — подтвердите почту, затем войдите."
        />
        <PrimaryButton label="К входу" onPress={() => router.replace('/(auth)/login')} />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthHeader title="Создать аккаунт" subtitle="Регистрация займёт минуту" />

      <AuthField
        label="Почта"
        placeholder="name@mail.ru"
        autoCapitalize="none"
        autoCorrect={false}
        keyboardType="email-address"
        textContentType="username"
        autoComplete="email"
        value={email}
        onChangeText={setEmail}
        returnKeyType="next"
        onSubmitEditing={() => passwordRef.current?.focus()}
      />
      <AuthField
        ref={passwordRef}
        label="Пароль"
        secure
        placeholder="Придумайте пароль"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="newPassword"
        autoComplete="new-password"
        value={password}
        onChangeText={setPassword}
        returnKeyType="go"
        onSubmitEditing={handleRegister}
      />

      <ConsentCheckbox checked={consent} onChange={setConsent} />

      {errorMsg ? <ErrorText>{errorMsg}</ErrorText> : null}

      <PrimaryButton label="Создать аккаунт" onPress={handleRegister} loading={loading} />

      <AuthFooter>
        <FooterText>Уже есть аккаунт? </FooterText>
        <LinkButton label="Войти" onPress={() => router.replace('/(auth)/login')} />
      </AuthFooter>
    </AuthLayout>
  );
}
