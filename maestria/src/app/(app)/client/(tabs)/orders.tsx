import { useFocusEffect, useRouter } from 'expo-router';
import { CalendarClock, ChevronRight, Inbox } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import {
  FlatList,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { ADMIN_ROUTE } from '@/features/admin/admin';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState } from '@/components/empty-state';
import { MoreMenu } from '@/components/more-menu';
import { NotificationsBell } from '@/components/notifications-bell';
import { PullToRefresh } from '@/components/pull-to-refresh';
import { OrderStatusTracker } from '@/components/order-status-tracker';
import { ContentWidth, FontFamily, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { useAwaitingReview } from '@/features/reviews/use-awaiting-review';
import { useCachedList } from '@/hooks/use-cached-list';
import { isGridGap, padToGrid } from '@/lib/grid';
import { getMyBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { getMyReviewedOrderIds } from '@/features/reviews/reviews';
import { getMastersAcceptance, getMyOrders, type OrderWithMaster } from '@/features/orders/orders';
import { formatDraftTime, listDrafts, removeDraft, type OrderDraft } from '@/features/orders/draft';
import { clientNextStep } from '@/features/orders/next-step';
import {
  OrderCard,
  OrderCardHead,
  useOrderCardStyles,
} from '@/features/orders/order-card';
import { getMyRequests, type OrderRequest } from '@/features/orders/requests';
import { deadlineLine } from '@/features/orders/status';
import { type OrderStatus } from '@/features/orders/types';
import { getMyReportStatuses, REPORT_STATUS_LABEL } from '@/features/reports/reports';
import { type ReportStatus } from '@/features/reports/types';
import { ReviewReminder } from '@/features/reviews/ReviewReminder';
import { CardsSkeleton } from '@/components/skeletons';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { useScrollTop } from '@/hooks/use-scroll-top';
import { webHit } from '@/lib/press';

const ACTIVE_STATUSES: OrderStatus[] = ['pending', 'accepted', 'in_progress'];

/**
 * «Мои заказы» — список, а не стопка экранов.
 *
 * Раньше каждая карточка вмещала весь заказ целиком: смету, ленту этапов,
 * блок примерки, вопрос про ткань и до четырёх кнопок. Три таких карточки
 * прокручивались минуту, и на вопрос «что вообще с моими заказами» список
 * не отвечал — на него приходилось отвечать себе самому, читая каждую.
 *
 * Теперь карточка отвечает ровно на три вопроса: чей заказ, на какой он
 * стадии и что дальше. Всё остальное — на экране заказа, куда ведёт сама
 * карточка. Ни одна возможность не пропала, они просто перестали лежать
 * все сразу на виду.
 */
export default function ClientOrdersScreen() {
  const styles = useStyles();
  const scrollTop = useScrollTop();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const router = useRouter();
  const { session } = useAuth();
  /**
   * По каким заказам от человека ждут отзыва — чтобы прямо в уведомлении
   * стояли звёзды. Без этого до оценки было три экрана, и отзывов почти
   * не оставляли.
   */
  const awaiting = useAwaitingReview(session?.user.id);

  /**
   * Заказы показываются сразу, если человек их уже видел.
   *
   * Вкладка при уходе размонтируется, и раньше возврат на неё начинался с
   * пустоты: скелет, запрос, ожидание сети — при том что ровно этот список
   * был на экране минуту назад. Теперь известное рисуется мгновенно, а
   * запрос уходит как обычно и молча заменяет данные (см. use-cached-list).
   */
  const {
    items: orders,
    loading,
    put: putOrders,
  } = useCachedList<OrderWithMaster>(session ? `orders:client:${session.user.id}` : null);
  const [reviewed, setReviewed] = useState<Set<string>>(new Set());
  const [bookings, setBookings] = useState<Record<string, FittingSlot>>({}); // orderId → слот примерки
  /**
   * Что показываем: активные или прошлые.
   *
   * Раньше прошлые открывались кнопкой «Прошлые заказы · 10» под списком —
   * то есть их надо было сначала долистать, чтобы узнать, что они вообще
   * есть. Два сегмента наверху отвечают на это сразу и заодно говорят,
   * сколько всего заказов у человека было.
   */
  const [segment, setSegment] = useState<'active' | 'past'>('active');
  // Заказ → стадия моей жалобы на него
  const [reported, setReported] = useState<Record<string, ReportStatus>>({});
  const [pausedMasters, setPausedMasters] = useState<Record<string, boolean>>({}); // id мастера → принимает ли заказы
  const [drafts, setDrafts] = useState<OrderDraft[]>([]); // незаконченные заявки
  const [requests, setRequests] = useState<OrderRequest[]>([]); // запросы нескольким мастерам
  const [confirmDropDraft, setConfirmDropDraft] = useState<OrderDraft | null>(null);
  /**
   * Карточки заказов в два столбца на широком окне. Короткая карточка это
   * терпит легко: в ней нет строк «подпись … значение», которые на ширине
   * монитора теряли друг друга.
   */
  const { width } = useWindowDimensions();

  /**
   * Возвращает обещание, а не просто запускает запросы: жест «потянуть,
   * чтобы обновить» держит кружок ровно столько, сколько идёт загрузка.
   * Без этого кружок гас мгновенно и жест выглядел как «не сработало».
   */
  const load = useCallback(async () => {
    if (!session) return;
    const userId = session.user.id;
    await Promise.all([
      getMyOrders(userId).then(async (data) => {
        putOrders(data);
        // Кто из мастеров сейчас на паузе — чтобы объяснить молчание по заявке
        const waiting = data.filter((o) => o.status === 'pending').map((o) => o.master_id);
        setPausedMasters(await getMastersAcceptance([...new Set(waiting)]));
      }),
      getMyReviewedOrderIds(userId).then(setReviewed),
      getMyReportStatuses(userId).then(setReported),
      listDrafts(userId).then(setDrafts),
      getMyRequests(userId).then(setRequests),
      getMyBookings(userId).then((slots) => {
        const map: Record<string, FittingSlot> = {};
        for (const s of slots) if (s.order_id) map[s.order_id] = s;
        setBookings(map);
      }),
    ]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session]);

  // перезагружаем список каждый раз при открытии вкладки
  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );

  const active = orders.filter((o) => ACTIVE_STATUSES.includes(o.status));
  const past = orders.filter((o) => !ACTIVE_STATUSES.includes(o.status));
  const visibleOrders = segment === 'active' ? active : past;
  const cols = width >= 1100 && visibleOrders.length > 1 ? 2 : 1;

  /**
   * Список для FlatList считается один раз на набор заказов, а не на каждую
   * отрисовку экрана.
   *
   * `padToGrid` возвращает новый массив, и без запоминания он получался
   * новым при любом обновлении состояния — например, когда открывается
   * окно «Удалить черновик?». Для FlatList новый массив означает «данные
   * сменились»: он перерисовывал все карточки разом, и на этом экран
   * заметно спотыкался в браузере.
   */
  const listData = useMemo(() => padToGrid(visibleOrders, cols), [visibleOrders, cols]);

  if (loading) {
    return <CardsSkeleton />;
  }

  return (
    <View style={[styles.container, { paddingTop: insets.top + Space.md }]}>
      <View style={[styles.headerRow, cols > 1 && styles.listWide]}>
        <Text style={styles.heading}>Мои заказы</Text>
        {session ? (
          <NotificationsBell
            userId={session.user.id}
            awaitingReview={awaiting.ids}
            onRate={(n, rating) => {
              const info = n.order_id ? awaiting.orders.get(n.order_id) : undefined;
              if (!n.order_id || !info) return;
              router.push({
                pathname: '/(app)/client/review/[orderId]',
                params: {
                  orderId: n.order_id,
                  masterId: info.masterId,
                  masterName: info.masterName,
                  rating: String(rating),
                },
              });
            }}
            onOpen={(n) => {
              // Ответ поддержки ведёт в переписку с площадкой: заказа
              // у такого разговора нет, и открывать по нему чат нечего
              if (n.type === 'support') {
                router.push('/(app)/client/support');
                return;
              }
              // Жалоба или сообщение в поддержку — владельцу площадки в панель
              if (n.type === 'moderation') {
                router.push(ADMIN_ROUTE);
                return;
              }
              if (n.order_id) {
                router.push({
                  pathname: '/(app)/client/chat/[orderId]',
                  params: { orderId: n.order_id },
                });
                return;
              }
              // Сообщение из переписки до заявки: заказа у неё ещё нет,
              // поэтому ведём во вкладку «Чаты». Раньше такое уведомление
              // просто не открывалось — нажатие в никуда.
              router.push('/(app)/client/(tabs)/chats');
            }}
          />
        ) : null}
      </View>

      {/* Сегменты: заливка у выбранного — это состояние, а не действие,
          поэтому чёрная, а не бордовая. Бордо на экране одно и принадлежит
          кнопкам в карточках */}
      <View style={[styles.segments, cols > 1 && styles.listWide]}>
        <Pressable
          style={[styles.segment, segment === 'active' && styles.segmentActive]}
          onPress={() => setSegment('active')}
          // Для чтения с экрана: это вкладки, и видно, какая выбрана
          accessibilityRole="tab"
          aria-selected={segment === 'active'}
        >
          <Text style={[styles.segmentText, segment === 'active' && styles.segmentTextActive]}>
            Активные{active.length > 0 ? ` · ${active.length}` : ''}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.segment, segment === 'past' && styles.segmentActive]}
          onPress={() => setSegment('past')}
          accessibilityRole="tab"
          aria-selected={segment === 'past'}
        >
          <Text style={[styles.segmentText, segment === 'past' && styles.segmentTextActive]}>
            Прошлые{past.length > 0 ? ` · ${past.length}` : ''}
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
        // numColumns нельзя менять на живом списке — FlatList требует пересоздать
        // его, поэтому число столбцов входит в key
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
        ListHeaderComponent={
          <>
            {/* Просьба оставить отзыв — над списком, а не внутри карточки
                закрытого заказа: туда человек больше не заходит, заказ ведь
                закончен (см. features/reviews/ReviewReminder) */}
            <ReviewReminder
              orders={orders}
              reviewed={reviewed}
              onReview={(order) =>
                router.push({
                  pathname: '/(app)/client/review/[orderId]',
                  params: {
                    orderId: order.id,
                    masterId: order.master_id,
                    masterName: order.master?.full_name ?? 'Мастер',
                  },
                })
              }
            />
            {drafts.length > 0 && segment === 'active' ? (
            <View style={styles.drafts}>
              <Text style={styles.draftsLabel}>Незаконченные заявки</Text>
              {drafts.map((draft) => (
                <View key={draft.masterId} style={styles.draftCard}>
                  <View style={styles.draftText}>
                    <Text style={styles.draftMaster} numberOfLines={1}>
                      {draft.masterName || 'Мастер'}
                    </Text>
                    <Text style={styles.draftPreview} numberOfLines={1}>
                      {draft.description.trim() || 'Без описания, но с вложениями'}
                    </Text>
                    <Text style={styles.draftTime}>Сохранён {formatDraftTime(draft.updatedAt)}</Text>
                  </View>
                  <View style={styles.draftActions}>
                    <Pressable
                      style={({ pressed }) => [styles.draftContinue, pressed && styles.draftPressed]}
                      onPress={() =>
                        router.push({
                          pathname: '/(app)/client/order/[masterId]',
                          params: { masterId: draft.masterId, masterName: draft.masterName },
                        })
                      }
                    >
                      <Text style={styles.draftContinueText}>Продолжить</Text>
                    </Pressable>
                    <Pressable onPress={() => setConfirmDropDraft(draft)} hitSlop={6} style={webHit(6)}>
                      <Text style={styles.draftDrop}>Удалить</Text>
                    </Pressable>
                  </View>
                </View>
              ))}
            </View>
            ) : null}
          </>
        }
        ListEmptyComponent={
          drafts.length > 0 && segment === 'active' ? null : (
            <EmptyState
              icon={Inbox}
              title={segment === 'active' ? 'Пока нет заказов' : 'Прошлых заказов нет'}
              action={
                segment === 'active'
                  ? {
                      label: 'Найти мастера',
                      onPress: () => router.push('/(app)/client/(tabs)/catalog'),
                    }
                  : undefined
              }
              hint={
                segment === 'active'
                  ? 'Найдите мастера в вашем городе и отправьте заявку на пошив.'
                  : 'Здесь будут заказы, которые уже завершены или отменены.'
              }
            />
          )
        }
        renderItem={({ item }) => {
          // Пустое место в последней строке сетки — та же карточка, но невидимая
          if (isGridGap(item)) return <OrderCard tile invisible />;

          const step = clientNextStep(item, {
            fitting: bookings[item.id],
            reviewed: reviewed.has(item.id),
            masterAccepting: pausedMasters[item.master_id],
          });

          /**
           * Один запрос нескольким мастерам даёт несколько одинаковых на вид
           * заказов. Без пометки человек решает, что приложение задвоило
           * заявку; выбор мастера и сравнение смет — уже на экране заказа.
           */
          const request = requests.find((r) => r.id === item.request_id);
          const siblings = request
            ? orders.filter((o) => o.request_id === request.id).length
            : 0;
          const meta =
            request && !request.chosen_order_id && siblings > 1
              ? `Один из ${siblings} ответов`
              : null;

          /* Срок показываем, пока заказ живой: принят или в работе. У
             отправленной заявки срока ещё нет, у сданной он уже не нужен */
          const waiting =
            item.status === 'accepted' || item.status === 'in_progress'
              ? (deadlineLine(item.deadline) ?? 'Мастер ещё не назвал срок')
              : null;

          return (
            <OrderCard
              tile={cols > 1}
              onPress={() =>
                router.push({
                  pathname: '/(app)/client/order-details/[orderId]',
                  params: { orderId: item.id },
                })
              }
            >
              {/* Номер заказа — один ориентир на всё приложение: он же в чате */}
              <OrderCardHead
                number={item.number}
                name={item.master?.full_name ?? 'Мастер'}
                meta={meta}
                photo={item.photo_urls?.[0]}
                right={
                  <MoreMenu
                    items={[
                      reported[item.id]
                        ? {
                            label: REPORT_STATUS_LABEL[reported[item.id]],
                            disabled: true,
                            onPress: () => {},
                          }
                        : {
                            label: `Пожаловаться на ${item.master?.full_name ?? 'мастера'}`,
                            destructive: true,
                            onPress: () =>
                              router.push({
                                pathname: '/(app)/client/report/[orderId]',
                                params: {
                                  orderId: item.id,
                                  orderNumber: String(item.number),
                                  peerId: item.master_id,
                                  peerName: item.master?.full_name ?? 'Мастер',
                                },
                              }),
                          },
                    ]}
                  />
                }
              />
              {/* Только полоса: словами состояние назовёт строка «что
                  дальше» ниже, и повторять его тут незачем */}
              <OrderStatusTracker status={item.status} view="bar" />
              <Text style={styles.desc} numberOfLines={2}>
                {item.description}
              </Text>

              {/* КОГДА ЖДАТЬ — на карточке, а не только внутри заказа.
                  Полоса этапов говорит «в работе», но не отвечает на главный
                  вопрос заказчика, и за ответом он шёл в переписку спрашивать
                  мастера — хотя дата уже стоит в заказе. Показываем только у
                  живых заказов: у сданного срок уже ничего не значит, а у
                  ждущей ответа заявки его ещё нет. */}
              {waiting ? (
                <View style={styles.whenRow}>
                  <CalendarClock size={14} color={P.faint} strokeWidth={1.8} />
                  <Text style={styles.whenText}>{waiting}</Text>
                </View>
              ) : null}

              {/* Что дальше — единственная строка, ради которой сюда заходят.
                  Стрелка справа говорит, что за ней есть продолжение, а не
                  просто подпись */}
              <View style={styles.stepRow}>
                <step.icon size={15} color={step.accent ? P.brand : P.faint} strokeWidth={1.8} />
                <Text style={[styles.stepText, step.accent && styles.stepAccent]}>{step.text}</Text>
                <ChevronRight size={15} color={P.faint} strokeWidth={2} />
              </View>
            </OrderCard>
          );
        }}
      />
      </PullToRefresh>

      {/* Черновик — это работа человека: спрашиваем, прежде чем стереть */}
      <ConfirmDialog
        visible={confirmDropDraft !== null}
        title="Удалить черновик?"
        message={
          confirmDropDraft
            ? `Заявка мастеру ${confirmDropDraft.masterName || ''} будет стёрта. Вернуть её нельзя.`
            : undefined
        }
        confirmLabel="Удалить"
        cancelLabel="Оставить"
        destructive
        onConfirm={async () => {
          const draft = confirmDropDraft;
          setConfirmDropDraft(null);
          if (!draft || !session) return;
          await removeDraft(session.user.id, draft.masterId);
          setDrafts((prev) => prev.filter((d) => d.masterId !== draft.masterId));
        }}
        onCancel={() => setConfirmDropDraft(null)}
      />


    </View>
  );
}

/**
 * Только то, что есть у клиента и нет у мастера. Общая часть карточки лежит
 * в features/orders/order-card и подмешивается ниже.
 */
const useOwn = makeStyles(({ P, T }) => ({
  desc: { ...T.body, fontSize: 14, lineHeight: 21 },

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
  // Строка срока — над строкой «что дальше»: сначала «когда», потом «что»
  whenRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  whenText: { ...T.meta, flex: 1, lineHeight: 19 },
  stepText: { ...T.meta, flex: 1, lineHeight: 19 },
  stepAccent: { color: P.ink, fontFamily: FontFamily.medium },

  // ——— незаконченные заявки ———
  // Отдельным блоком над заказами: это ещё не заказ, но и не пустота.
  // Пунктир отличает их от отправленного, не крича при этом.
  drafts: { gap: Space.sm, marginBottom: Space.md },
  draftsLabel: T.label,
  draftCard: {
    borderWidth: 1,
    borderColor: P.line,
    borderStyle: 'dashed',
    borderRadius: Radius.lg,
    padding: Space.lg - 2,
    gap: Space.md,
    backgroundColor: P.bgSoft,
  },
  draftText: { gap: 2 },
  draftMaster: { ...T.title, fontSize: 15.5 },
  draftPreview: { ...T.meta, fontSize: 13 },
  draftTime: { ...T.meta, fontSize: 12, color: P.faint },
  draftActions: { flexDirection: 'row', alignItems: 'center', gap: Space.lg },
  draftContinue: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm + 2,
    borderRadius: Radius.sm,
    backgroundColor: P.brand,
  },
  draftPressed: { backgroundColor: P.brandPress },
  draftContinueText: { ...T.meta, fontSize: 14, color: P.onBrand, fontFamily: FontFamily.semibold },
  draftDrop: { ...T.meta, fontSize: 13, color: P.danger, textDecorationLine: 'underline' },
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
