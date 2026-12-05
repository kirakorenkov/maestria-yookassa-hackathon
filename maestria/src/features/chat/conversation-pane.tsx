import { Text, View } from 'react-native';

import { ContentWidth, Radius, Space } from '@/constants/design';
import { notifySupportReply } from '@/features/admin/moderation';
import { SupportThread } from '@/features/support/SupportThread';

import ChatScreen from './ChatScreen';
import { SUPPORT_NAME, type Conversation } from './conversations';
import { makeStyles } from '@/features/theme/theme';

/**
 * Открытая переписка — одна на плавающее окно и на вкладку «Чаты».
 *
 * Раньше и выбор чата, и отрисовка жили внутри ChatWidget. Когда переписка
 * получила собственную вкладку, всё это понадобилось во втором месте — а две
 * копии разъезжаются: поправишь поддержку в окне, а во вкладке останется
 * по-старому.
 */

/** Что именно открыто: по заказу, до заявки, с площадкой или от лица площадки. */
export type Selected =
  | { kind: 'order'; id: string; orderId: string; peerName: string; subject?: string }
  | { kind: 'direct'; id: string; chatId: string; peerName: string; subject?: string }
  | { kind: 'support'; id: string; peerName: string }
  | { kind: 'moderation'; id: string; peerUserId: string; peerName: string; subject: string }
  | null;

/** Строка списка → что открыть. */
export function pickConversation(c: Conversation): Selected {
  if (c.kind === 'support') return { kind: 'support', id: c.id, peerName: SUPPORT_NAME };

  if (c.kind === 'moderation')
    return {
      kind: 'moderation',
      id: c.id,
      peerUserId: c.peerUserId ?? c.id,
      peerName: c.peerName,
      subject: c.subject,
    };

  if (c.kind === 'direct')
    return { kind: 'direct', id: c.id, chatId: c.chatId ?? c.id, peerName: c.peerName, subject: c.subject };

  return { kind: 'order', id: c.id, orderId: c.orderId ?? c.id, peerName: c.peerName, subject: c.subject };
}

export function ConversationPane({ selected, me }: { selected: Selected; me: string }) {
  const styles = useStyles();
  if (!selected) return null;

  if (selected.kind === 'support') {
    return (
      <View style={styles.support}>
        <View style={styles.noteFrame}>
          <Text style={styles.supportNote}>
            С вами общается администрация Maestria. Второй стороне заказа эта переписка не видна.
          </Text>
        </View>
        <SupportThread userId={me} senderId={me} asModeration={false} />
      </View>
    );
  }

  if (selected.kind === 'moderation') {
    return (
      <View style={styles.support}>
        {/* Из-за какой жалобы разговор — чтобы не поднимать панель модерации
            ради одной строчки */}
        <View style={styles.noteFrame}>
          <Text style={styles.supportNote}>Вы отвечаете от лица Maestria · {selected.subject}</Text>
        </View>
        <SupportThread
          key={selected.peerUserId}
          userId={selected.peerUserId}
          senderId={me}
          asModeration
          onSent={(body) => notifySupportReply(selected.peerUserId, body)}
        />
      </View>
    );
  }

  if (selected.kind === 'direct') {
    return (
      <ChatScreen chatId={selected.chatId} peerName={selected.peerName} subject={selected.subject} embedded />
    );
  }

  return (
    <ChatScreen orderId={selected.orderId} peerName={selected.peerName} subject={selected.subject} embedded />
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  support: { flex: 1 },
  // Плашка идёт по той же линии, что и лента под ней: во всю ширину панели
  // она читалась как большое красное полотно поперёк экрана
  noteFrame: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    padding: Space.sm,
  },
  supportNote: {
    ...T.meta,
    fontSize: 12.5,
    color: P.brandOnTint,
    backgroundColor: P.brandTint,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
}));
