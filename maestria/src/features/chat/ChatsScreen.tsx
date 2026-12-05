import { MessageCircle } from 'lucide-react-native';
import { useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { BackButton } from '@/components/back-button';
import { GridWidth, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';

import { ConversationList } from './ConversationList';
import { ConversationPane, pickConversation, type Selected } from './conversation-pane';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Вкладка «Чаты» — вся переписка в одном месте.
 *
 * Раньше добраться до переписки можно было только из карточки заказа или
 * через плавающее окно, которое живёт лишь на экране заказов. То есть чтобы
 * ответить человеку, надо было сначала вспомнить, по какому он заказу.
 * Плавающее окно осталось: оно нужно, когда переписка требуется, не уходя с
 * заказа, — а вкладка отвечает на «где мои сообщения».
 *
 * На широком окне — две панели, как в мессенджерах: список слева, переписка
 * справа. Это единственная раскладка, при которой чат заполняет монитор и не
 * превращается в строку текста во всю ширину: расширять надо число панелей,
 * а не длину строки.
 */
export function ChatsScreen({ isClient }: { isClient: boolean }) {
  const styles = useStyles();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { session } = useAuth();
  const twoPane = width >= WideScreen;

  const [selected, setSelected] = useState<Selected>(null);
  // Список пересобирается после возврата: прочитанное должно погаснуть
  const [listKey, setListKey] = useState(0);

  const me = session?.user.id ?? '';

  if (twoPane) {
    return (
      <View style={[styles.root, { paddingTop: insets.top + Space.md }]}>
        <View style={styles.page}>
          <Text style={styles.heading}>Чаты</Text>
          <View style={styles.panes}>
            <View style={styles.listPane}>
              <ConversationList isClient={isClient} selectedId={selected?.id} onSelect={(c) => setSelected(pickConversation(c))} />
            </View>
            <View style={styles.chatPane}>
              {selected ? (
                <ConversationPane selected={selected} me={me} />
              ) : (
                <View style={styles.placeholder}>
                  <MessageCircle color={P.line} size={40} strokeWidth={1.5} />
                  <Text style={styles.placeholderText}>Выберите переписку слева</Text>
                </View>
              )}
            </View>
          </View>
        </View>
      </View>
    );
  }

  // Телефон: сначала список, потом переписка на весь экран со стрелкой назад
  return (
    <View style={[styles.root, { paddingTop: insets.top + Space.md }]}>
      {selected ? (
        <View style={styles.flex}>
          <View style={styles.mobileHead}>
            <BackButton
              label="Назад к списку чатов"
              onBack={() => {
                setSelected(null);
                setListKey((k) => k + 1);
              }}
            />
            <Text style={styles.mobileTitle} numberOfLines={1}>
              {selected.peerName}
            </Text>
          </View>
          <ConversationPane selected={selected} me={me} />
        </View>
      ) : (
        <View style={styles.flex}>
          <Text style={styles.headingMobile}>Чаты</Text>
          <ConversationList key={listKey} isClient={isClient} onSelect={(c) => setSelected(pickConversation(c))} />
        </View>
      )}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  root: { flex: 1, backgroundColor: P.bg },
  flex: { flex: 1 },
  page: {
    flex: 1,
    width: '100%',
    maxWidth: GridWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
  },
  heading: { ...T.h1, marginBottom: Space.md },
  headingMobile: { ...T.h1, fontSize: 24, paddingHorizontal: Space.lg, marginBottom: Space.sm },

  panes: { flex: 1, flexDirection: 'row', gap: Space.lg, paddingBottom: Space.lg },
  // Список фиксированной ширины: он читается взглядом по краю, и «резиновый»
  // список рядом с перепиской только мешает
  listPane: {
    width: 320,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  chatPane: {
    flex: 1,
    minWidth: 0,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    overflow: 'hidden',
  },
  placeholder: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: Space.sm },
  placeholderText: T.meta,

  mobileHead: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.lg,
    paddingBottom: Space.sm,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
  },
  mobileTitle: { ...T.title, flexShrink: 1 },
}));
