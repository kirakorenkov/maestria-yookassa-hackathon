import { ShieldCheck } from 'lucide-react-native';
import { Text, View } from 'react-native';

import { useScreenFrame } from '@/components/screen-width';
import { SectionTitle } from '@/components/section-title';
import { ContentWidth, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';

import { SupportThread } from './SupportThread';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Переписка с поддержкой со стороны человека. Одна на обе роли.
 *
 * Сюда же приходят сообщения по разбору жалобы — и той стороне, что
 * пожаловалась, и той, на которую пожаловались. Про саму жалобу здесь ничего
 * не написано: человек видит только то, что ему написали и что ответил он.
 */
export function SupportScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  useScreenFrame(styles.container);
  const { session } = useAuth();
  const userId = session?.user.id ?? '';

  return (
    <>
      <View style={styles.container}>
        {/* Название раздела показывает одна сторона: на мониторе — страница,
            на телефоне — шапка. Раньше на мониторе оно стояло дважды: и в
            полосе сверху, и здесь же, одним и тем же словом */}
        <SectionTitle
          title="Поддержка"
          subtitle="Разбираем споры по заказам и отвечаем на вопросы о площадке"
        />
        {/* Значок щита — не украшение: он отвечает на вопрос «с кем я говорю».
            Человек попадает сюда из того же списка чатов, где лежат мастера, и
            должен видеть отличие раньше, чем прочтёт подпись. */}
        <View style={styles.note}>
          <ShieldCheck size={15} color={P.brand} strokeWidth={1.8} />
          <Text style={styles.noteText}>
            С вами общается администрация Maestria. Второй стороне заказа эта переписка не видна.
          </Text>
        </View>

        {userId ? <SupportThread userId={userId} senderId={userId} asModeration={false} /> : null}
      </View>
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  container: {
    flex: 1,
    width: '100%',
    // Та же ширина, что у переписки с мастером: поддержка — такой же чат,
    // и держать её вдвое уже было не решением, а недосмотром
    maxWidth: ContentWidth,
    alignSelf: 'center',
    padding: Space.xl,
    gap: Space.sm,
    backgroundColor: P.bg,
  },
  heading: { ...T.h1, fontSize: 22 },
  // Та же плашка, что в виджете чатов: человек должен сразу понимать,
  // что говорит с площадкой, а не с мастером
  note: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    backgroundColor: P.brandTint,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    marginBottom: Space.sm,
  },
  noteText: { ...T.meta, fontSize: 12.5, color: P.brandOnTint, flex: 1 },
}));
