import { Modal, Pressable, Text, View } from 'react-native';

import { Radius, Space } from '@/constants/design';
import { SupportThread } from '@/features/support/SupportThread';
import { makeStyles } from '@/features/theme/theme';

export interface ThreadTarget {
  /** Чей канал открываем */
  userId: string;
  name: string;
  /** Пояснение в шапке: «пожаловался» / «на него жалуются» */
  role: string;
  orderNumber?: number;
}

interface ThreadDialogProps {
  /** null — окно закрыто */
  target: ThreadTarget | null;
  /** id модератора: он же автор сообщений от площадки */
  senderId: string;
  onSent: (userId: string, body: string) => void;
  onClose: () => void;
}

/**
 * Переписка с участником со стороны площадки.
 *
 * Канал у каждого свой, поэтому одно и то же окно открывает разговор
 * и с автором жалобы, и с тем, на кого пожаловались. Ни один из них не видит
 * канал другого и вообще не знает о его существовании.
 */
export function ThreadDialog({ target, senderId, onSent, onClose }: ThreadDialogProps) {
  const styles = useStyles();

  return (
    <Modal visible={target !== null} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* внутренний Pressable гасит тап, чтобы клик по окну его не закрывал */}
        <Pressable style={styles.card} onPress={() => {}}>
          <View style={styles.head}>
            <Text style={styles.title}>{target?.name ?? 'Участник'}</Text>
            <Text style={styles.subtitle}>
              {target?.role}
              {target?.orderNumber ? ` · заказ №${target.orderNumber}` : ''}
            </Text>
          </View>

          {target ? (
            <SupportThread
              // key заставляет собрать переписку заново при смене собеседника:
              // иначе в новом окне на миг видны сообщения из предыдущего
              key={target.userId}
              userId={target.userId}
              senderId={senderId}
              asModeration
              maxHeight={260}
              onSent={(body) => onSent(target.userId, body)}
            />
          ) : null}

          <Text style={styles.note}>
            Человек не видит, что на него пожаловались, — только эту переписку.
          </Text>

          <Pressable style={styles.closeBtn} onPress={onClose}>
            <Text style={styles.closeText}>Закрыть</Text>
          </Pressable>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20,18,16,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Space.xl,
  },
  card: {
    width: '100%',
    maxWidth: 460,
    maxHeight: '85%',
    backgroundColor: P.surface,
    borderRadius: Radius.lg,
    padding: Space.xl,
    gap: Space.md,
  },
  head: { gap: 2 },
  title: { ...T.h2, fontSize: 19 },
  subtitle: T.meta,
  note: { ...T.meta, fontSize: 12, color: P.faint },

  closeBtn: { paddingVertical: Space.sm, alignItems: 'center' },
  closeText: { ...T.button, color: P.muted },
}));
