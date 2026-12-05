import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarClock, ChevronRight, Inbox, MessageCircle, Timer } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { MoreMenu } from '@/components/more-menu';
import { SwipeActions } from '@/components/swipe-actions';
import { PullToRefresh } from '@/components/pull-to-refresh';
import { NotificationsBell } from '@/components/notifications-bell';
import { StatusBadge } from '@/components/status-badge';
import { ContentWidth, FontFamily, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { useCachedList } from '@/hooks/use-cached-list';
import { isGridGap, padToGrid } from '@/lib/grid';
import { stopPress } from '@/lib/press';
import { getUnreadCounts, sendMessage } from '@/features/chat/messages';
import { getMasterBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { ChoiceDialog } from '@/components/choice-dialog';
import { createNotification } from '@/features/notifications/notifications';
import {
  getIncomingOrders,
  updateOrderStatus,
  type OrderWithClient,
} from '@/features/orders/orders';
import { masterNextStep } from '@/features/orders/next-step';
import {
  OrderActions,
  OrderCard,
  OrderCardHead,
  OrderWaiting,
  useOrderCardStyles,
} from '@/features/orders/order-card';
import { getPassportsForOrders, type ItemPassport } from '@/features/orders/passport';
import { formatWaiting, isWaitingTooLong } from '@/features/orders/response-time';
import { type OrderStatus } from '@/features/orders/types';
import { ADMIN_ROUTE } from '@/features/admin/admin';
import { getMyReportStatuses, REPORT_STATUS_LABEL } from '@/features/reports/reports';
import { type ReportStatus } from '@/features/reports/types';
import { CardsSkeleton } from '@/components/skeletons';
import { deadlineLine } from '@/features/orders/status';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { useScrollTop } from '@/hooks/use-scroll-top';
import { humanError } from '@/lib/errors';

/**
 * «Заявки» — очередь, а не стопка экранов.
 *
 * Карточка вмещала весь заказ: смету с редактором, поле цены, срок,
 * примерку, отметку этапов, ткань с расчётом, бирку и до четырёх кнопок —
 * тринадцать нажимаемых мест на одну заявку. Мастер открывает вкладку,
 * чтобы ответить на новое, а прокручивал вместо этого свою же работу.
 *
 * Осталось то, ради чего сюда заходят: кто, что просит, что дальше — и
 * «Принять / Отклонить» прямо в списке. Отвечать на заявки нужно быстро, и
 * ради этого лишний переход не оправдан; всё остальное на экране заказа.
 */
/**
 * Причины отказа — короткий закрытый список.
 *
 * Формулировки от первого лица и без оценки заявки: «не шью такие вещи», а
 * не «неподходящий заказ». Отказ и так неприятен, и каждое слово здесь
 * читается как сказанное лично.
 *
 * Их четыре, потому что дальше начинается редкое: длинный список
 * прокручивают и выбирают первый попавшийся, а короткий читают целиком.
 */
const DECLINE_REASONS = [
  'Сейчас загружен, не возьму в срок',
  'Не шью такие вещи',
  'Слишком срочно',
  'Не мой размерный ряд',
];

/** Первая буква строчной: причина встаёт в середину фразы, а не в её начало. */
function lower(text: string): string {
  return text.charAt(0).toLowerCase() + text.slice(1);
}

export default function MasterOrdersScreen() {
  const styles = useStyles();
  const scrollTop = useScrollTop();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { session } = useAuth();
  /**
   * Заявки показываются сразу, если мастер их уже видел, — то же, что у
   * клиента на его экране заказов (см. use-cached-list). Запрос всё равно
   * уходит и обновляет список молча.
   */
  const {
    items: orders,
    loading,
    put: putOrders,
  } = useCachedList<OrderWithClient>(session ? `orders:master:${session.user.id}` : null);
  const [unread, setUnread] = useState<Record<string, number>>({});
  const [bookings, setBookings] = useState<Record<string, FittingSlot>>({}); // orderId → назначенная примерка
  const [labels, setLabels] = useState<Record<string, ItemPassport>>({}); // бирки: заполнена или ещё нет
  /**
   * Что показываем: активные заявки или прошлые. Сегменты вместо кнопки
   * «Прошлые заказы» под списком: у мастера архив за год длиннее очереди,
   * и раньше, чтобы узнать о нём, требовалось долистать до конца.
   */
  const [segment, setSegment] = useState<'active' | 'past'>('active');
  const [busyId, setBusyId] = useState<string | null>(null); // заявка, статус которой меняем сейчас
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  // Заказ → стадия моей жалобы на него
  const [reported, setReported] = useState<Record<string, ReportStatus>>({});
  /**
   * Карточки заявок в два столбца на широком окне. Короткая карточка это
   * терпит легко: строк «подпись … значение», которые на ширине монитора
   * теряли друг друга, в ней больше нет.
   */
  const { width } = useWindowDimensions();

  /**
   * Возвращает обещание: жест «потянуть, чтобы обновить» держит кружок
   * ровно столько, сколько идёт загрузка, — иначе он гаснет мгновенно и
   * жест читается как «не сработало».
   */
  const load = useCallback(async () => {
    if (!session) return;
    const userId = session.user.id;
    await Promise.all([
      getIncomingOrders(userId).then(async (data) => {
        putOrders(data);
        setLabels(await getPassportsForOrders(data.map((o) => o.id)));
      }),
      getUnreadCounts(userId).then(setUnread),
      getMasterBookings(userId).then(setBookings),
      getMyReportStatuses(userId).then(setReported),
    ]);
  }, [session]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  // активные заявки видны всегда, прошлые — за кнопкой «Прошлые заказы»
  const ACTIVE: OrderStatus[] = ['pending', 'accepted', 'in_progress'];
  const activeOrders = orders.filter((o) => ACTIVE.includes(o.status));
  const pastOrders = orders.filter((o) => !ACTIVE.includes(o.status));
  const visibleOrders = segment === 'active' ? activeOrders : pastOrders;
  const cols = width >= 1100 && visibleOrders.length > 1 ? 2 : 1;

  // Тот же расчёт, что у клиента: новый массив на каждую отрисовку заставлял
  // FlatList перерисовывать все карточки — см. соседний экран заказов
  const listData = useMemo(() => padToGrid(visibleOrders, cols), [visibleOrders, cols]);

  /** Заявка, по которой мастер нажал «Отклонить» и выбирает причину */
  const [declining, setDeclining] = useState<OrderWithClient | null>(null);

  async function handleStatus(order: OrderWithClient, status: OrderStatus, reason?: string) {
    setErrorMsg(null);
    setBusyId(order.id);
    const { error } = await updateOrderStatus(order.id, status);

    // Отказ по заявке клиент должен увидеть: он ждёт ответа и, пока молчим,
    // держит место в своих планах за этим мастером
    if (!error && status === 'declined') {
      await createNotification({
        userId: order.client_id,
        orderId: order.id,
        title: 'Мастер отклонил заявку',
        body: reason
          ? `Заявка №${order.number} отклонена: ${lower(reason)}. Можно выбрать другого мастера в каталоге.`
          : `Заявка №${order.number} отклонена. Можно выбрать другого мастера в каталоге.`,
      });

      /**
       * Причина уходит и в переписку — от имени мастера.
       *
       * Уведомление человек читает один раз и закрывает; переписка остаётся.
       * Через неделю, выбирая мастера заново, он открывает разговор и видит,
       * почему в тот раз не вышло, — а не пустую ветку с одной своей заявкой.
       *
       * Если сообщение не отправится, отказ всё равно состоялся: заказ уже
       * помечен, уведомление ушло. Мешать этому из-за неотправленной строки
       * нельзя, поэтому ошибку здесь не показываем.
       */
      if (reason && session) {
        await sendMessage({
          target: { orderId: order.id },
          senderId: session.user.id,
          text: `Не берусь за эту заявку: ${lower(reason)}`,
        });
      }
    }

    setBusyId(null);
    if (error) {
      setErrorMsg(`Не удалось обновить заявку. ${humanError(error)}`);
      return;
    }
    // обновляем карточку на месте, без перезагрузки всего списка
    putOrders(orders.map((o) => (o.id === order.id ? { ...o, status } : o)));
  }

  if (loading) {
    return <CardsSkeleton />;
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + 12 }]}>
      <View style={[styles.headerRow, cols > 1 && styles.listWide]}>
        <Text style={styles.heading}>Заявки</Text>
        {session ? (
          <NotificationsBell
            userId={session.user.id}
            onOpen={(n) => {
              // Ответ поддержки ведёт в переписку с площадкой: заказа
              // у такого разговора нет, и открывать по нему чат нечего
              if (n.type === 'support') {
                router.push('/(app)/master/support');
                return;
              }
              // Жалоба или сообщение в поддержку — владельцу площадки в панель
              if (n.type === 'moderation') {
                router.push(ADMIN_ROUTE);
                return;
              }
              // Решение по проверке документов: заказа у него нет, а
              // заголовок задаёт база (supabase/MASTER_DOCUMENTS.sql)
              if (!n.order_id && n.title.startsWith('Документы')) {
                router.push('/(app)/master/documents');
                return;
              }
              if (n.order_id) {
                router.push({
                  pathname: '/(app)/master/chat/[orderId]',
                  params: { orderId: n.order_id },
                });
                return;
              }
              // Сообщение из переписки до заявки: заказа у неё ещё нет,
              // поэтому ведём во вкладку «Чаты». Раньше такое уведомление
              // просто не открывалось — нажатие в никуда.
              router.push('/(app)/master/(tabs)/chats');
            }}
          />
        ) : null}
      </View>
      {errorMsg ? <Text accessibilityRole="alert" style={[styles.error, cols > 1 && styles.listWide]}>{errorMsg}</Text> : null}

      {/* Заливка у выбранного сегмента — состояние, а не действие: чёрная,
          а не бордовая. Бордо на экране одно, оно у «Принять» в карточке */}
      <View style={[styles.segments, cols > 1 && styles.listWide]}>
        <Pressable
          style={[styles.segment, segment === 'active' && styles.segmentActive]}
          onPress={() => setSegment('active')}
          // Для чтения с экрана: это вкладки, и видно, какая выбрана
          accessibilityRole="tab"
          aria-selected={segment === 'active'}
        >
          <Text style={[styles.segmentText, segment === 'active' && styles.segmentTextActive]}>
            Активные{activeOrders.length > 0 ? ` · ${activeOrders.length}` : ''}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segment, segment === 'past' && styles.segmentActive]}
          onPress={() => setSegment('past')}
          accessibilityRole="tab"
          aria-selected={segment === 'past'}
        >
          <Text style={[styles.segmentText, segment === 'past' && styles.segmentTextActive]}>
            Прошлые{pastOrders.length > 0 ? ` · ${pastOrders.length}` : ''}
          </Text>
        </Pressable>
      </View>

      {/* В браузере системного жеста нет — обновление тянем сами
          (см. components/pull-to-refresh) */}
      <PullToRefresh onRefresh={load}>
      <FlatList
        ref={scrollTop}
        // Пустышки в конце — иначе неполная последняя строка растянет карточку
        // на всю ширину (см. lib/grid)
        data={listData}
        keyExtractor={(item) => item.id}
        // numColumns нельзя менять на живом списке — FlatList требует
        // пересоздать его, поэтому число столбцов входит в key
        key={`cols-${cols}`}
        numColumns={cols}
        columnWrapperStyle={cols > 1 ? styles.gridRow : undefined}
        /**
         * Потянуть вниз — обновить.
         *
         * На телефоне это первое, что пробуют, когда ждут ответа мастера:
         * человек тянет список и ждёт, что появится новая заявка или цена.
         * Раньше единственным способом было уйти с вкладки и вернуться —
         * список перечитывается при возврате на экран.
         */
        refreshing={loading}
        onRefresh={load}
        contentContainerStyle={[styles.list, cols > 1 && styles.listWide]}
        ListEmptyComponent={
          orders.length === 0 ? (
            <EmptyState
              icon={Inbox}
              title="Заявок пока нет"
              hint="Заполните карточку и добавьте работы в портфолио — так вас найдут клиенты."
              action={{
                label: 'Заполнить карточку',
                onPress: () => router.push('/(app)/master/edit-profile'),
              }}
            />
          ) : (
            // заказы есть, но все — в архиве: спокойная заглушка без «колхоза»
            <View style={styles.calmEmpty}>
              <Text style={styles.calmTitle}>Нет активных заявок</Text>
              <Text style={styles.calmSub}>Новые заявки от клиентов появятся здесь.</Text>
            </View>
          )
        }
        renderItem={({ item }) => {
          // Пустое место в последней строке сетки — та же карточка, но невидимая
          if (isGridGap(item)) return <OrderCard tile invisible />;
          const busy = busyId === item.id;
          const step = masterNextStep(item, {
            fitting: bookings[item.id],
            hasLabel: labels[item.id] != null,
          });

          return (
            /* Свайп только по заявке, которая ждёт ответа: на карточке заказа
               в работе тащить вбок нечего — там нет ни «принять», ни
               «отклонить», и жест, который иногда работает, а иногда нет,
               хуже отсутствующего.
               На широком экране карточки стоят плиткой в ряд, и жест вбок
               там мешает: соседняя плитка уезжает вместе с этой. Мышью же
               кнопки нажимаются точнее любого движения. */
            <SwipeActions
              enabled={item.status === 'pending' && cols === 1 && !busy}
              onAccept={() => handleStatus(item, 'accepted')}
              onDecline={() => setDeclining(item)}
            >
            <OrderCard
              tile={cols > 1}
              onPress={() =>
                router.push({
                  pathname: '/(app)/master/order-details/[orderId]',
                  params: { orderId: item.id },
                })
              }
            >
              <OrderCardHead
                number={item.number}
                name={item.client?.full_name ?? 'Клиент'}
                meta={item.client?.city}
                photo={item.photo_urls?.[0]}
                right={
                  <View style={styles.headerRight}>
                    <StatusBadge status={item.status} />
                    {/* Чат прямо из списка: мастер отвечает на сообщения
                        чаще, чем открывает заказ целиком */}
                    <Pressable
                      style={styles.chatIcon}
                      onPress={(e) => {
                        stopPress(e);
                        router.push({
                          pathname: '/(app)/master/chat/[orderId]',
                          params: { orderId: item.id, peerName: item.client?.full_name ?? 'Клиент' },
                        });
                      }}
                    >
                      <MessageCircle size={19} color={P.muted} />
                      {unread[item.id] ? (
                        <View style={styles.chatUnread}>
                          <Text style={styles.chatUnreadText}>{unread[item.id]}</Text>
                        </View>
                      ) : null}
                    </Pressable>
                    <MoreMenu
                      items={[
                        // Первым — карточка клиента: список заявок и есть то
                        // место, где мастер решает «браться ли», а решал он
                        // до сих пор по одному имени с городом
                        {
                          label: 'Карточка клиента',
                          onPress: () =>
                            router.push({
                              pathname: '/(app)/master/client/[id]',
                              params: {
                                id: item.client_id,
                                name: item.client?.full_name ?? '',
                              },
                            }),
                        },
                        reported[item.id]
                          ? {
                              label: REPORT_STATUS_LABEL[reported[item.id]],
                              disabled: true,
                              onPress: () => {},
                            }
                          : {
                              label: `Пожаловаться на ${item.client?.full_name ?? 'клиента'}`,
                              destructive: true,
                              onPress: () =>
                                router.push({
                                  pathname: '/(app)/master/report/[orderId]',
                                  params: {
                                    orderId: item.id,
                                    orderNumber: String(item.number),
                                    peerId: item.client_id,
                                    peerName: item.client?.full_name ?? 'Клиент',
                                  },
                                }),
                            },
                      ]}
                    />
                  </View>
                }
              />

              {/* Сколько заявка ждёт ответа. У мастера это не справка, а
                  напоминание: клиент обычно пишет нескольким, и первый ответ
                  забирает заказ. После суток строка становится тревожной —
                  туда же смотрит и клиент со своей стороны. */}
              {item.status === 'pending' && !item.responded_at ? (
                <OrderWaiting
                  icon={Timer}
                  text={formatWaiting(item.created_at)}
                  note="клиент мог уйти к другому мастеру"
                  warn={isWaitingTooLong(item.created_at)}
                />
              ) : null}

              <Text style={styles.desc} numberOfLines={2}>
                {item.description}
              </Text>

              {/* Срок — и у мастера. Клиент видел в своём списке «Готово до
                  20 сентября · 3 дня», а мастер, который как раз и шьёт к
                  этой дате, — нет: за сроком приходилось открывать заказ.
                  Только у живых заказов, как у клиента */}
              {(item.status === 'accepted' || item.status === 'in_progress') &&
              deadlineLine(item.deadline) ? (
                <View style={styles.whenRow}>
                  <CalendarClock size={14} color={P.faint} strokeWidth={1.8} />
                  <Text style={styles.whenText}>{deadlineLine(item.deadline)}</Text>
                </View>
              ) : null}

              {/* Ответ на заявку остаётся в списке: это работа очереди, и
                  гнать ради неё на отдельный экран значит замедлить то
                  единственное, что здесь по-настоящему срочно */}
              {item.status === 'pending' ? (
                <View style={styles.answer}>
                  <OrderActions
                    declineLabel="Отклонить"
                    acceptLabel={busy ? 'Сохраняем…' : 'Принять'}
                    onDecline={() => setDeclining(item)}
                    onAccept={() => handleStatus(item, 'accepted')}
                    busy={busy}
                  />
                </View>
              ) : (
                <View style={styles.stepRow}>
                  <step.icon size={15} color={step.accent ? P.brand : P.faint} strokeWidth={1.8} />
                  <Text style={[styles.stepText, step.accent && styles.stepAccent]}>
                    {step.text}
                  </Text>
                  <ChevronRight size={15} color={P.faint} strokeWidth={2} />
                </View>
              )}
            </OrderCard>
            </SwipeActions>
          );
        }}
      />
      </PullToRefresh>

      {/* ПОЧЕМУ НЕ БЕРУСЬ — одним нажатием.
          Отказ был молчанием: заявка просто пропадала из списка, а клиент
          получал уведомление «отклонена» без единого слова о причине. Дальше
          он гадал — дорого ли просит, не тот ли размер, не то ли шьёт, — и
          чаще всего писал следующему мастеру то же самое.
          Причина занимает у мастера одно нажатие, а клиенту говорит, что
          делать: ждать, идти к другому или переписать заявку. Своими словами
          он тоже может — последний пункт просто закрывает окно и оставляет
          отказ без объяснения, как было. */}
      <ChoiceDialog
        visible={declining !== null}
        title="Почему не берётесь?"
        message="Клиент увидит причину в переписке — ему это скажет, что делать дальше."
        choices={DECLINE_REASONS.map((reason) => ({
          label: reason,
          onPress: () => {
            const order = declining;
            setDeclining(null);
            if (order) void handleStatus(order, 'declined', reason);
          },
        })).concat({
          label: 'Отклонить без объяснения',
          onPress: () => {
            const order = declining;
            setDeclining(null);
            if (order) void handleStatus(order, 'declined');
          },
        })}
        cancelLabel="Не отклонять"
        onCancel={() => setDeclining(null)}
      />
    </View>
  );
}

/**
 * Только то, что есть у мастера и нет у клиента. Общая часть карточки —
 * рама, шапка, строки, кнопки, архив — лежит в features/orders/order-card
 * и подмешивается ниже: иначе копии снова начнут расходиться по мелочам,
 * как уже было со скруглением кнопок и размером значка в архиве.
 */
const useOwn = makeStyles(({ P, T }) => ({
  desc: { ...T.body, fontSize: 14, lineHeight: 21 },
  whenRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  whenText: { ...T.meta, flex: 1, lineHeight: 19 },

  // ——— сегменты ———
  segments: {
    flexDirection: 'row',
    gap: Space.sm,
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    marginBottom: Space.md,
  },
  segment: {
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  segmentActive: { backgroundColor: P.fill, borderColor: P.fill },
  segmentText: { ...T.meta, fontSize: 13.5, color: P.muted },
  segmentTextActive: { color: P.onFill, fontFamily: FontFamily.medium },

  headerRight: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  chatIcon: {
    position: 'relative',
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chatUnread: {
    position: 'absolute',
    top: -3,
    right: -3,
    minWidth: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 3,
  },
  chatUnreadText: { fontFamily: FontFamily.semibold, color: P.onBrand, fontSize: 9.5 },

  // ——— что дальше ———
  // Отделено линией сверху: это не часть описания, а вывод из него
  stepRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.md,
  },
  stepText: { ...T.meta, flex: 1, lineHeight: 19 },
  stepAccent: { color: P.ink, fontFamily: FontFamily.medium },
  // Пара «принять/отклонить» отбита той же линией, что и строка «что дальше»
  answer: { borderTopWidth: 1, borderTopColor: P.lineSoft, paddingTop: Space.md },

  // ——— пусто, но спокойно ———
  calmEmpty: { alignItems: 'center', gap: Space.xs, marginTop: 60 },
  calmTitle: { ...T.title, fontSize: 16 },
  calmSub: { ...T.meta, textAlign: 'center' },
}));

/**
 * Общая часть карточки плюс своя.
 *
 * Хук, а не объект: оба набора зависят от темы, а объект, собранный
 * при загрузке файла, застыл бы со светлыми цветами.
 */
function useStyles() {
  return { ...useOrderCardStyles(), ...useOwn() };
}
