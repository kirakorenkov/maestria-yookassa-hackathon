import { useRouter } from 'expo-router';
import { CircleCheckBig, KeyRound } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { type TextInput } from 'react-native';

import { sendPasswordResetCode, updatePassword, verifyPasswordResetCode } from './auth';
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

type Step = 'request' | 'reset' | 'done';

export default function ForgotPasswordScreen() {
  const router = useRouter();
  const [step, setStep] = useState<Step>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  async function handleSendCode() {
    if (!isValidEmail(email)) {
      setErrorMsg('Введите правильную почту, например name@mail.ru');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    const { error } = await sendPasswordResetCode(email);
    setLoading(false);
    if (error) {
      setErrorMsg(friendlyAuthError(error));
      return;
    }
    setStep('reset');
  }

  async function handleReset() {
    if (code.trim().length < 4) {
      setErrorMsg('Введите код из письма.');
      return;
    }
    if (password.length < 6) {
      setErrorMsg('Пароль должен быть не короче 6 символов.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);

    const { error: verifyError } = await verifyPasswordResetCode(email, code);
    if (verifyError) {
      setLoading(false);
      setErrorMsg('Неверный или просроченный код. Проверьте письмо ещё раз.');
      return;
    }

    const { error: updateError } = await updatePassword(password);
    setLoading(false);
    if (updateError) {
      setErrorMsg('Не удалось сменить пароль. Попробуйте ещё раз.');
      return;
    }
    setStep('done');
  }

  if (step === 'done') {
    return (
      <AuthLayout>
        <AuthHeader
          icon={CircleCheckBig}
          title="Пароль обновлён"
          subtitle="Теперь можно пользоваться приложением с новым паролем."
        />
        <PrimaryButton label="Продолжить" onPress={() => router.replace('/(auth)/login')} />
      </AuthLayout>
    );
  }

  if (step === 'reset') {
    return (
      <AuthLayout>
        <AuthHeader
          icon={KeyRound}
          title="Введите код"
          subtitle={`Мы отправили код на ${email.trim()}`}
        />

        <AuthField
          label="Код из письма"
          placeholder="12345678"
          keyboardType="number-pad"
          maxLength={8}
          value={code}
          onChangeText={setCode}
          returnKeyType="next"
          onSubmitEditing={() => passwordRef.current?.focus()}
        />
        <AuthField
          ref={passwordRef}
          label="Новый пароль"
          secure
          placeholder="Придумайте новый пароль"
          autoCapitalize="none"
          autoCorrect={false}
          textContentType="newPassword"
          value={password}
          onChangeText={setPassword}
          returnKeyType="go"
          onSubmitEditing={handleReset}
        />

        {errorMsg ? <ErrorText>{errorMsg}</ErrorText> : null}

        <PrimaryButton label="Сменить пароль" onPress={handleReset} loading={loading} />

        <AuthFooter>
          <FooterText>Не пришёл код? </FooterText>
          <LinkButton label="Отправить снова" onPress={handleSendCode} />
        </AuthFooter>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthHeader
        title="Восстановление пароля"
        subtitle="Введите почту — пришлём код для смены пароля."
      />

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
        returnKeyType="go"
        onSubmitEditing={handleSendCode}
      />

      {errorMsg ? <ErrorText>{errorMsg}</ErrorText> : null}

      <PrimaryButton label="Отправить код" onPress={handleSendCode} loading={loading} />

      <AuthFooter>
        <LinkButton label="Вернуться ко входу" onPress={() => router.replace('/(auth)/login')} />
      </AuthFooter>
    </AuthLayout>
  );
}
