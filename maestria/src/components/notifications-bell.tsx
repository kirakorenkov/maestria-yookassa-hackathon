import {
  ClipboardCheck,
  Clock,
  LifeBuoy,
  MessageCircle,
  ShieldAlert,
  Star,
  X,
  type LucideIcon,
} from 'lucide-react-native';
import { useFocusEffect } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  Modal,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { TOP_NAV_FROM } from '@/components/app-nav';
import { GentlefaceBell } from '@/components/gentleface-icons';
import { Appear } from '@/components/motion';
import { StarPicker } from '@/components/rating';
import { FontFamily, Radius, Space } from '@/constants/design';
import {
  getNotifications,
  markAllNotificationsRead,
  markNotificationRead,
} from '@/features/notifications/notifications';
import { type AppNotification, type NotificationType } from '@/features/notifications/types';
import { countActions, sectionNotifications } from '@/features/notifications/grouping';
import { supabase } from '@/lib/supabase';
import { makeStyles, useTheme } from '@/features/theme/theme';

// Иконка отличает тип уведомления формой, а не цветом: четыре разноцветных
// кружка в одном списке — это ёлка, а не панель уведомлений.
const ICONS: Record<NotificationType, LucideIcon> = {
  new_message: MessageCircle,
  new_order: ClipboardCheck,
  order_status: Clock,
  new_review: Star,
  support: LifeBuoy,
  moderation: ShieldAlert,
};

function timeAgo(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const mins = Math.floor((now.getTime() - d.getTime()) / 60000);
  if (mins < 1) return 'только что';
  if (mins < 60) return `${mins} мин`;
  const hours = Math.floor(mins / 60);
  if (d.getDate() === now.getDate() && hours < 24) return `${hours} ч`;
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (d.getDate() === yest.getDate() && d.getMonth() === yest.getMonth() && d.getFullYear() === yest.getFullYear())
    return 'вчера';
  return d.toLocaleDateString('ru-RU', { day: '2-digit', month: '2-digit' });
}

// Колокольчик с бейджем + панель со всеми уведомлениями (в одном месте).
export function NotificationsBell({
  userId,
  onOpen,
  awaitingReview,
  onRate,
}: {
  userId: string;
  onOpen: (n: AppNotification) => void;
  /**
   * Заказы, по которым от человека ждут отзыва. Пусто — звёзд в панели нет.
   *
   * Передаёт сторона клиента: у мастера отзывов не спрашивают, и знать про
   * них колокольчику незачем. Здесь он только рисует то, что ему дали.
   */
  awaitingReview?: Set<string>;
  /** Нажата звезда: снаружи открывают форму отзыва с этой оценкой. */
  onRate?: (n: AppNotification, rating: number) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  // Та же граница, что у навигации: ниже неё — телефон
  const narrow = width < TOP_NAV_FROM;
  const [items, setItems] = useState<AppNotification[]>([]);
  const [open, setOpen] = useState(false);
  const bell = useRef<View>(null);
  const [anchor, setAnchor] = useState<{ right: number; bottom: number }>();
  const panelWidth = Math.min(420, width - Space.lg * 2);

  function showNotifications() {
    if (narrow || !bell.current) {
      setOpen(true);
      return;
    }

    bell.current.measureInWindow((x, y, buttonWidth, buttonHeight) => {
      setAnchor({ right: x + buttonWidth, bottom: y + buttonHeight });
      setOpen(true);
    });
  }

  const refresh = useCallback(() => {
    getNotifications(userId, 30).then(setItems);
  }, [userId]);

  /**
   * Слушаем базу, только пока экран на виду.
   *
   * Колокольчик стоит на трёх вкладках, а вкладки не закрываются при уходе
   * с них. С useEffect каждый держал свою живую подписку: три канала сразу,
   * и на каждое новое уведомление список перезагружался трижды — в том
   * числе на невидимых экранах. При возвращении на вкладку список и так
   * обновляется заново.
   */
  useFocusEffect(
    useCallback(() => {
      refresh();
      const channel = supabase
        .channel(`notif-bell-${userId}-${Math.random().toString(36).slice(2)}`)
        .on(
          'postgres_changes',
          { event: '*', schema: 'public', table: 'notifications', filter: `user_id=eq.${userId}` },
          refresh,
        )
        .subscribe();
      return () => {
        supabase.removeChannel(channel);
      };
    }, [userId, refresh]),
  );

  /**
   * Уходя с экрана, шторку закрываем.
   *
   * Экран, с которого ушли, замирает вместе со своим последним состоянием.
   * Шторка, закрытая в том же кадре, что и переход, успевала замереть
   * открытой и висела поверх следующего экрана — форма отзыва открывалась
   * из-под неё. Закрытие по потере фокуса случается заведомо раньше, чем
   * экран замрёт, и одинаково работает для всех путей отсюда, а не только
   * для звёзд.
   */
  useFocusEffect(
    useCallback(
      () => () => setOpen(false),
      [],
    ),
  );

  const unread = items.filter((n) => !n.read_at).length;

  /**
   * Значок считает дела, а не письма.
   *
   * «12» на колокольчике не значит ничего, если одиннадцать из них —
   * «мастер отметил этап»: человек открывает список, не находит там дела и
   * в следующий раз не открывает вовсе. Бордовым горит только то, где его
   * ждут; остальное непрочитанное — тихая точка без числа.
   */
  const unreadItems = items.filter((n) => !n.read_at);
  const actions = countActions(unreadItems);

  /**
   * Три раздела: чего ждут, что нового, что уже видел.
   *
   * Порядок по времени ставил рядом «примите цену» и «отмечен этап», а
   * прочитанное — вперемешку с новым: панель, открытая второй раз за день,
   * выглядела так же, как в первый.
   */
  const sections = sectionNotifications(items);

  const openItem = async (n: AppNotification) => {
    if (!n.read_at) {
      await markNotificationRead(n.id);
      setItems((prev) => prev.map((x) => (x.id === n.id ? { ...x, read_at: new Date().toISOString() } : x)));
    }
    setOpen(false);
    onOpen(n);
  };

  const readAll = async () => {
    await markAllNotificationsRead(userId);
    setItems((prev) => prev.map((x) => ({ ...x, read_at: x.read_at ?? new Date().toISOString() })));
  };

  return (
    <>
      <Pressable
        ref={bell}
        style={styles.bell}
        onPress={showNotifications}
        accessibilityRole="button"
        accessibilityLabel={unread ? `Уведомления, непрочитанных: ${unread}` : 'Уведомления'}
        aria-expanded={open}
      >
        <GentlefaceBell size={20} color={P.ink2} />
        {actions > 0 ? (
          <View style={styles.badge}>
            <Text style={styles.badgeText}>{actions}</Text>
          </View>
        ) : unread > 0 ? (
          <View style={styles.badgeQuiet} />
        ) : null}
      </Pressable>

      {/* На телефоне — шторка снизу, на мониторе — панель из-под колокольчика.
          Выпадающая панель в правом верхнем углу телефона это приём с
          монитора: она висит там, куда большой палец не дотягивается, а
          читать её приходится, перехватывая телефон второй рукой. Шторка
          приходит оттуда, где палец уже лежит, и занимает всю ширину. */}
      <Modal
        visible={open}
        transparent
        animationType="none"
        onRequestClose={() => setOpen(false)}
      >
        {/* Затемнение — отдельный слой ПОД шторкой, а не её родитель.

            Пока шторка лежала внутри нажимаемого затемнения, палец,
            опущенный на список, доставался нажатию, а не прокрутке. Попытка
            отобрать жест через `onStartShouldSetResponder` сделала хуже: в
            браузере такой блок получает `touch-action: none` и не
            прокручивается пальцем вовсе. Без вложенности прокруткой снова
            занимается сам браузер. */}
        {/* `box-none`: сам слой нажатий не принимает, а его дети — принимают.
            Окно снаружи помечено «сквозным для нажатий», и обычный блок внутри
            унаследовал бы это на всю панель — кнопки перестали бы работать. */}
        <View style={[styles.overlay, narrow && styles.overlaySheet]} pointerEvents="box-none">
          <Pressable style={styles.backdrop} onPress={() => setOpen(false)} />
          {open ? (
            <Appear
              fromTop={!narrow}
              style={
                narrow
                  ? [styles.sheet, { maxHeight: height * 0.8, paddingBottom: insets.bottom + Space.md }]
                  : [
                      styles.panel,
                      {
                        top: (anchor?.bottom ?? insets.top + 48) + Space.sm,
                        right: Math.max(Space.lg, Math.min(width - panelWidth - Space.lg, width - (anchor?.right ?? width))),
                        width: panelWidth,
                        maxHeight: height * 0.7,
                      },
                    ]
              }
            >
              <View style={styles.head}>
                <Text accessibilityRole="header" style={styles.title}>Уведомления</Text>
                {unread > 0 ? (
                  <Pressable accessibilityRole="button" onPress={readAll} style={styles.readAllAction}>
                    <Text style={styles.readAll}>Прочитать всё</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  onPress={() => setOpen(false)}
                  accessibilityRole="button"
                  accessibilityLabel="Закрыть уведомления"
                  style={styles.close}
                >
                  <X size={20} color={P.ink} />
                </Pressable>
              </View>

              {items.length === 0 ? (
                <Text style={styles.empty}>Пока нет уведомлений</Text>
              ) : (
                <ScrollView style={styles.listScroll} contentContainerStyle={styles.list}>
                  {sections.map((section) => (
                    <View key={section.key} style={styles.section}>
                      <Text style={styles.sectionTitle}>{section.title}</Text>

                      {section.items.map(({ head: n, more, kind }) => {
                        const Icon = ICONS[n.type] ?? ICONS.order_status;
                        const isUnread = !n.read_at;
                        return (
                          <Pressable
                            key={n.id}
                            style={({ pressed }) => [
                              styles.card,
                              isUnread && styles.cardUnread,
                              // Бордовая полоска слева — только у дел и только
                              // пока не прочитано: это метка «здесь вас ждут»,
                              // а не украшение строки
                              isUnread && kind === 'action' && styles.cardAction,
                              pressed && styles.cardPressed,
                            ]}
                            onPress={() => openItem(n)}
                          >
                            <View style={[styles.iconWrap, kind === 'action' && isUnread && styles.iconWrapAction]}>
                              <Icon
                                size={16}
                                color={kind === 'action' && isUnread ? P.brand : P.muted}
                                strokeWidth={1.8}
                              />
                            </View>

                            <View style={styles.cardText}>
                              <Text style={[styles.cardTitle, !isUnread && styles.cardTitleRead]}>
                                {n.title}
                              </Text>
                              {n.body ? (
                                <Text style={styles.cardBody} numberOfLines={2}>
                                  {n.body}
                                </Text>
                              ) : null}
                              <Text style={styles.cardTime}>
                                {timeAgo(n.created_at)}
                                {more > 0 ? ` · и ещё ${more} по этому заказу` : ''}
                              </Text>

                              {/* Звёзды прямо здесь.
                                  До этого дорога к оценке шла через три
                                  экрана — заказы, заказ, форма отзыва, — и
                                  отзывы почти не оставляли: желание похвалить
                                  мастера живёт минуту, а три экрана дольше.
                                  Нажатие открывает форму уже с оценкой, и
                                  человеку остаётся одно движение. */}
                              {n.order_id && awaitingReview?.has(n.order_id) && onRate ? (
                                <View style={styles.rateRow}>
                                  {/* Обёртка не забирает жест: у звёзд свой
                                      обработчик, и до карточки нажатие не
                                      доходит и так. Если забрать, список
                                      перестаёт прокручиваться пальцем в этом
                                      месте. */}
                                  <Text style={styles.rateLabel}>Как вам работа?</Text>
                                  <StarPicker
                                    value={0}
                                    size={26}
                                    onPick={(v) => {
                                      setOpen(false);
                                      onRate(n, v);
                                    }}
                                  />
                                </View>
                              ) : null}
                            </View>
                          </Pressable>
                        );
                      })}
                    </View>
                  ))}
                </ScrollView>
              )}
            </Appear>
          ) : null}
        </View>
      </Modal>
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  rateRow: { marginTop: Space.sm, gap: Space.xs + 2 },
  rateLabel: { ...T.meta, fontSize: 12.5, color: P.ink },

  bell: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  // ——— список ———
  /**
   * Прокрутка списка не уходит на страницу под шторкой.
   *
   * Позади остаётся обычный экран, и он прокручивается. На телефоне палец,
   * доехавший до конца уведомлений, продолжал двигать его — под затемнением,
   * где этого не видно: со стороны список будто застревает.
   */
  listScroll: { overscrollBehavior: 'contain' } as ViewStyle,
  list: { padding: Space.sm + 2, gap: Space.lg },
  section: { gap: Space.sm - 2 },
  sectionTitle: { ...T.label, paddingHorizontal: Space.sm },

  /**
   * Карточка, а не строка.
   *
   * Строками список читался как системный журнал: одинаковый шрифт, серый
   * текст, ничего не выделено — глазу не за что зацепиться, и панель
   * закрывали, не прочитав. Карточка даёт границу вокруг события: видно,
   * где оно кончается, и сколько их всего.
   */
  card: {
    flexDirection: 'row',
    gap: Space.md - 2,
    padding: Space.md,
    borderRadius: Radius.lg,
    // Прочитанное — прозрачное: оно не должно спорить за внимание с новым
    backgroundColor: 'transparent',
  },
  cardUnread: { backgroundColor: P.bgSoft },
  // Полоска слева — метка «здесь вас ждут», а не украшение
  cardAction: { borderLeftWidth: 3, borderLeftColor: P.brand, paddingLeft: Space.md - 3 },
  cardPressed: { backgroundColor: P.lineSoft },

  iconWrap: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: P.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapAction: { backgroundColor: P.brandTint },

  cardText: { flex: 1, gap: 2 },
  cardTitle: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  cardTitleRead: { fontFamily: FontFamily.regular, color: P.muted },
  cardBody: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  cardTime: { ...T.meta, fontSize: 11.5, color: P.faint, marginTop: 1 },

  // Тихая точка: непрочитанное есть, но дела за ним нет
  badgeQuiet: {
    position: 'absolute',
    top: 1,
    right: 1,
    width: 8,
    height: 8,
    borderRadius: 4,
    backgroundColor: P.faint,
  },
  badge: {
    position: 'absolute',
    top: -2,
    right: -2,
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 4,
  },
  badgeText: { fontFamily: FontFamily.semibold, color: P.onBrand, fontSize: 10.5 },

  overlay: { flex: 1 },
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.25)',
  },
  /**
   * Шторка снизу — телефонная раскладка того же списка.
   *
   * Прижата к низу и во всю ширину: до верхнего угла на современном телефоне
   * большим пальцем не достать, а список уведомлений листают одной рукой.
   */
  sheet: {
    // Не absolute: внутри модалки абсолютная привязка ловит не тот
    // контейнер, и шторка уезжала ниже экрана. Её к низу прижимает сама
    // подложка (backdropSheet), а здесь только ширина и вид
    width: '100%',
    backgroundColor: P.surface,
    borderTopLeftRadius: Radius.xl + 4,
    borderTopRightRadius: Radius.xl + 4,
    paddingTop: Space.sm,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  overlaySheet: { justifyContent: 'flex-end' },
  panel: {
    position: 'absolute',
    backgroundColor: P.bg,
    borderRadius: Radius.lg + 2,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: P.line,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 10 },
    shadowOpacity: 0.14,
    shadowRadius: 28,
    elevation: 14,
  },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingStart: Space.lg,
    paddingEnd: Space.sm,
    paddingVertical: Space.sm,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
  },
  title: { ...T.title, fontSize: 16, flex: 1 },
  close: { width: 40, height: 40, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  readAllAction: { paddingHorizontal: Space.xs, flexShrink: 1 },
  readAll: {
    ...T.meta,
    fontFamily: FontFamily.semibold,
    color: P.ink,
    textDecorationLine: 'underline',
    paddingVertical: Space.sm,
  },
  empty: { ...T.meta, textAlign: 'center', paddingVertical: 30 },

  // Строка дышит: раньше три кегля (14/12,5/11,5) толкались в 44 точках
  // высоты, и панель читалась как список системных ошибок
  // Прочитанное тише, но не серее некуда: это всё ещё заголовок
  // Время ушло под текст: справа оно ломало длинные заголовки переносом
}));
