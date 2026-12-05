import { useRouter } from 'expo-router';
import { useRef, useState } from 'react';
import { StyleSheet, View, type TextInput } from 'react-native';

import { signInWithEmail } from './auth';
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

export default function LoginScreen() {
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const passwordRef = useRef<TextInput>(null);

  async function handleLogin() {
    if (!isValidEmail(email)) {
      setErrorMsg('Введите правильную почту, например name@mail.ru');
      return;
    }
    if (!password) {
      setErrorMsg('Введите пароль.');
      return;
    }
    setErrorMsg(null);
    setLoading(true);
    const { error } = await signInWithEmail(email, password);
    setLoading(false);
    if (error) {
      setErrorMsg(friendlyAuthError(error));
      return;
    }
    // после успешного входа корневой layout сам перенаправит по сессии
  }

  return (
    <AuthLayout>
      <AuthHeader title="С возвращением" subtitle="Войдите, чтобы продолжить" />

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
        placeholder="Ваш пароль"
        autoCapitalize="none"
        autoCorrect={false}
        textContentType="password"
        autoComplete="password"
        value={password}
        onChangeText={setPassword}
        returnKeyType="go"
        onSubmitEditing={handleLogin}
      />

      <View style={styles.forgotRow}>
        <LinkButton label="Забыли пароль?" onPress={() => router.push('/(auth)/forgot-password')} />
      </View>

      {errorMsg ? <ErrorText>{errorMsg}</ErrorText> : null}

      <PrimaryButton label="Войти" onPress={handleLogin} loading={loading} />

      <AuthFooter>
        <FooterText>Нет аккаунта? </FooterText>
        <LinkButton label="Создать" onPress={() => router.push('/(auth)/register')} />
      </AuthFooter>
    </AuthLayout>
  );
}

const styles = StyleSheet.create({
  forgotRow: { alignItems: 'flex-end', marginBottom: 20, marginTop: -4 },
});
