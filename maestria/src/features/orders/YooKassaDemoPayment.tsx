import { useState } from 'react';
import { Linking, Pressable, Text, View } from 'react-native';

import { ControlHeight, Radius, Space } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';
import { supabase } from '@/lib/supabase';

const descriptions = {
  ready: 'Можно создать ссылку на тестовую оплату.',
  pending: 'Ждём тестовую оплату.',
  succeeded: 'ЮKassa подтвердила тестовую оплату.',
  canceled: 'ЮKassa отменила платёж.',
  waiting_for_capture: 'ЮKassa ожидает завершения платежа.',
  review: 'Требуется сверка в тестовом магазине. Повторное создание заблокировано.',
};

type Payment = { status: keyof typeof descriptions; link: string | null };

export function YooKassaDemoPayment({ orderId, estimateId }: { orderId: string; estimateId: string }) {
  const styles = useStyles();
  const [payment, setPayment] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false);
  const [errorText, setErrorText] = useState('');

  async function requestPayment(action: 'create' | 'view') {
    if (busy) return;
    setBusy(true);
    setErrorText('');
    try {
      const { data, error } = await supabase.functions.invoke<Payment>('yookassa-demo', {
        body: { orderId, estimateId, action },
      });
      if (error || !data || !Object.hasOwn(descriptions, data.status)) {
        setPayment({ status: 'review', link: null });
        setErrorText('Не удалось получить ответ от ЮKassa. Проверьте статус или откройте заказ заново.');
        return;
      }
      setPayment(data);
    } catch {
      setPayment({ status: 'review', link: null });
      setErrorText('Не удалось получить ответ от ЮKassa. Проверьте статус платежа.');
    } finally {
      setBusy(false);
    }
  }

  async function openPayment(link: string) {
    try {
      const url = new URL(link);
      if (url.protocol !== 'https:' || url.username || url.password || url.port ||
          !['yookassa.ru', 'yoomoney.ru'].includes(url.hostname)) throw new Error();
      await Linking.openURL(url.href);
    } catch {
      setErrorText('Не удалось открыть ссылку. Проверьте статус платежа.');
    }
  }

  const canCreate = !payment || payment.status === 'ready';
  const paymentLink = payment?.link;
  return (
    <View style={styles.section}>
      <Text style={styles.title}>Тестовая оплата через ЮKassa</Text>
      <Text accessibilityLiveRegion="polite" style={styles.note}>
        {errorText || (payment ? descriptions[payment.status] : 'Для проверки используйте тестовую карту ЮKassa.')}
      </Text>
      <View style={styles.actions}>
        {canCreate ? (
          <Pressable style={styles.button} disabled={busy} onPress={() => void requestPayment('create')}>
            <Text style={styles.buttonText}>{busy ? 'Проверяем…' : 'Создать тестовую ссылку'}</Text>
          </Pressable>
        ) : null}
        {paymentLink ? (
          <Pressable style={styles.button} onPress={() => void openPayment(paymentLink)}>
            <Text style={styles.buttonText}>Открыть тестовую оплату</Text>
          </Pressable>
        ) : null}
        <Pressable style={styles.secondary} disabled={busy} onPress={() => void requestPayment('view')}>
          <Text style={styles.secondaryText}>Проверить статус</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  section: { gap: Space.sm, paddingTop: Space.md, borderTopWidth: 1, borderTopColor: P.line },
  title: T.title,
  note: T.meta,
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  button: {
    minHeight: ControlHeight, justifyContent: 'center', paddingHorizontal: Space.md,
    backgroundColor: P.brand, borderRadius: Radius.md,
  },
  buttonText: T.button,
  secondary: { minHeight: ControlHeight, justifyContent: 'center', paddingHorizontal: Space.sm },
  secondaryText: T.body,
}));
