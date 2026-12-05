import { ChevronRight, X } from 'lucide-react-native';
import { Pressable, ScrollView, Text, View } from 'react-native';

import { Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { type ClientCard } from './client-card';
import { ClientAbout } from './ClientAbout';
import { type Presence } from './presence';
import { webHit } from '@/lib/press';

/**
 * «О клиенте» — панелью справа от переписки, а не окном поверх неё.
 *
 * Окно закрывало собой ровно то, ради чего его открыли: мастер смотрит
 * карточку, чтобы решить, как отвечать, — и не видит, на что отвечает.
 * На мониторе для этого есть место: список чатов, переписка и панель
 * встают в три колонки, и ничего никуда не пропадает.
 *
 * На телефоне места нет, и там кнопка ведёт на страницу карточки клиента —
 * с тем же телом внутри (ClientAbout), чтобы два вида не разъехались при
 * первой же правке. Окно, стоявшее там раньше, убрано: оно показывало те же
 * факты, но не вмещало ни общих заказов, ни отзывов, а решают мастера они.
 */
export function ClientPanel({
  name,
  avatarUrl,
  city,
  card,
  presence,
  onClose,
  onOpenCard,
}: {
  name: string;
  avatarUrl?: string | null;
  city?: string | null;
  card: ClientCard | null;
  presence: Presence | null;
  onClose: () => void;
  /** Уйти в карточку клиента целиком. Нет — ссылки нет. */
  onOpenCard?: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={styles.panel}>
      <View style={styles.head}>
        <Text style={styles.label}>О клиенте</Text>
        {/* Крестик, а не кнопка «Закрыть» во всю ширину: единственное
            действие карточки не должно быть её самым заметным элементом */}
        <Pressable onPress={onClose} hitSlop={14} style={webHit(14)} accessibilityLabel="Закрыть панель">
          <X size={16} color={P.faint} strokeWidth={2} />
        </Pressable>
      </View>

      <ScrollView contentContainerStyle={styles.body}>
        <ClientAbout
          name={name}
          avatarUrl={avatarUrl}
          city={city}
          card={card}
          presence={presence}
          surface={P.bgSoft}
        />

        {/* Панель отвечает «что это за человек», а страница — ещё и «что у
            нас с ним было»: общие заказы и его отзывы. Второе в 288 точек
            не влезает, и вместо того чтобы ужимать, ведём туда ссылкой */}
        {onOpenCard ? (
          <Pressable
            style={({ pressed }) => [styles.more, pressed && styles.morePressed]}
            onPress={onOpenCard}
            accessibilityRole="link"
          >
            <Text style={styles.moreText}>Карточка клиента</Text>
            <ChevronRight size={15} color={P.faint} strokeWidth={2} />
          </Pressable>
        ) : null}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  panel: {
    width: 288,
    flexGrow: 0,
    flexShrink: 0,
    borderLeftWidth: 1,
    borderLeftColor: P.line,
    backgroundColor: P.bgSoft,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: 11,
    paddingLeft: 16,
    paddingRight: 14,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  label: { ...T.label },
  body: { paddingVertical: 18, paddingHorizontal: 16 },

  more: {
    marginTop: Space.lg,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    height: 38,
    paddingHorizontal: 12,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  morePressed: { backgroundColor: P.bg },
  moreText: { ...T.meta, fontSize: 13, color: P.ink },
}));
