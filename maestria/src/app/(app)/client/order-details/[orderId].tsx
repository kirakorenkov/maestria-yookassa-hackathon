import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import {
  CalendarCheck,
  ChevronRight,
  Clock,
  FileText,
  Layers,
  MessageSquare,
  RotateCcw,
  Scissors,
  Star,
  Timer,
  Users,
  Wallet,
} from 'lucide-react-native';
import { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { AttachmentList } from '@/components/attachment-list';
import { CollapsibleRow } from '@/components/collapsible-row';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { MoreMenu } from '@/components/more-menu';
import { OrderStatusTracker } from '@/components/order-status-tracker';
import { PhotoGallery } from '@/components/photo-gallery';
import { useScreenFrame } from '@/components/screen-width';
import { ContentWidth, ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/features/auth/auth-context';
import { getUnreadCounts } from '@/features/chat/messages';
import { formatPastDay } from '@/lib/dates';
import { cancelBooking, formatSlot, getMyBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { createNotification } from '@/features/notifications/notifications';
import { EstimateView } from '@/features/orders/EstimateView';
import { YooKassaDemoPayment } from '@/features/orders/YooKassaDemoPayment';
import { FabricBuyerRow } from '@/features/orders/FabricBuyerRow';
import {
  getAgreedEstimates,
  getEstimates,
  ESTIMATE_LABEL,
  type AgreedEstimate,
  type EstimateItem,
} from '@/features/orders/estimate';
import { clientNextStep, isPastSlot } from '@/features/orders/next-step';
import {
  OrderActions,
  OrderRow,
  OrderWaiting,
  useOrderCardStyles,
} from '@/features/orders/order-card';
import {
  getMastersAcceptance,
  getMyOrderById,
  setFittingInvited,
  setPriceAccepted,
  updateOrderStatus,
  type OrderWithMaster,
} from '@/features/orders/orders';
import { getPassportByOrder, type ItemPassport } from '@/features/orders/passport';
import {
  chooseMaster,
  getRequestById,
  getRequestOrderIds,
  type OrderRequest,
} from '@/features/orders/requests';
import { formatWaiting, isWaitingTooLong } from '@/features/orders/response-time';
import { getStagesFor, STAGE_LABEL, type OrderStageRow } from '@/features/orders/stages';
import { StageTimeline } from '@/features/orders/StageTimeline';
import { deadlineShort, formatDeadline, isDeadlinePast } from '@/features/orders/status';
import { type OrderStatus } from '@/features/orders/types';
import { OnlineDot, PresenceText } from '@/features/profile/ClientFacts';
import { usePresenceOf } from '@/features/profile/use-presence';
import {
  formatPriceDelta,
  getPriceChanges,
  PRICE_REASON_LABEL,
  type PriceChange,
} from '@/features/orders/price-changes';
import { PriceHistory } from '@/features/orders/PriceHistory';
import { getMyReportStatuses, REPORT_STATUS_LABEL } from '@/features/reports/reports';
import { type ReportStatus } from '@/features/reports/types';
import { getMyReviewedOrderIds } from '@/features/reviews/reviews';
import { CardsSkeleton } from '@/components/skeletons';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';
import { webHit } from '@/lib/press';

/**
 * Один заказ целиком.
 *
 * Раньше всё это жило прямо в списке «Мои заказы»: у заказа в работе на
 * одной карточке разом стояли смета, лента этапов, блок примерки, вопрос
 * про ткань и четыре кнопки. Список из трёх таких карточек прокручивался
 * дольше, чем читался, и человек терял в нём главное — что от него ждут
 * сейчас.
 *
 * Поэтому список отвечает на вопрос «что с моими заказами», а этот экран —
 * на вопрос «что с этим заказом и что я могу с ним сделать». Ни одна
 * возможность не убрана: всё, что было в карточке, собрано здесь, и теперь
 * его видно целиком, а не по кусочкам между соседними заказами.
 */

const ACTIVE_STATUSES: OrderStatus[] = ['pending', 'accepted', 'in_progress'];

export default function ClientOrderScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const insets = useSafeAreaInsets();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  useScreenFrame(styles.page);

  const [order, setOrder] = useState<OrderWithMaster | null>(null);

  /**
   * «Был в сети» у мастера.
   *
   * Ждёт ответа клиент, и ему эта строчка нужнее всех: она отвечает на
   * «меня вообще заметили?». Раньше присутствие видел только мастер — у себя
   * на экране заказа и в переписке.
   *
   * Стоит среди хуков, а не рядом с разметкой: ниже по файлу есть выходы
   * «загружаем» и «заказ не найден», и хук после них существовал бы не при
   * каждой отрисовке — экран падал бы целиком.
   */
  const masterLastSeen = usePresenceOf(order?.master_id);

  /**
   * Чем мастер объяснил изменение цены.
   *
   * Раньше цена менялась молча: у клиента заново загоралось «подтвердите»,
   * а почему — искать в переписке. Теперь объяснение лежит рядом с суммой,
   * в том самом месте, где человек решает, соглашаться ли.
   */
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [estimate, setEstimate] = useState<EstimateItem[]>([]);
  /** Что клиент уже согласовывал: снимки сметы на момент каждого «Принять» */
  const [agreed, setAgreed] = useState<AgreedEstimate[]>([]);
  const [stages, setStages] = useState<OrderStageRow[]>([]);
  const [fitting, setFitting] = useState<FittingSlot | null>(null);
  const [reviewed, setReviewed] = useState(false);
  const [reportStatus, setReportStatus] = useState<ReportStatus | null>(null);
  const [masterAccepting, setMasterAccepting] = useState<boolean | undefined>(undefined);
  const [unread, setUnread] = useState(0);
  const [passport, setPassport] = useState<ItemPassport | null>(null);
  const [request, setRequest] = useState<OrderRequest | null>(null);
  const [siblings, setSiblings] = useState(0); // сколько мастеров ответило на один запрос

  const [confirmCancel, setConfirmCancel] = useState(false);

  /**
   * Какие строки человек раскрыл или закрыл сам.
   *
   * Именно сам: пусто здесь не значит «всё свёрнуто». Одна строка —
   * главная на сейчас — открыта по умолчанию, и её имя считается ниже,
   * когда известно состояние заказа (см. primaryRow).
   *
   * Закрывать соседние за человека не беремся: если он раскрыл смету и
   * сроки, значит сверяет одно с другим.
   */
  const [openRows, setOpenRows] = useState<Record<string, boolean>>({});

  // Куда прокрутить, когда кнопка «Сейчас» раскрывает строку: снизу строки
  // не видно, и человек решил бы, что нажатие не сработало
  const scrollRef = useRef<ScrollView>(null);
  const rowsTop = useRef(0);
  const rowY = useRef<Record<string, number>>({});

  const openAndScroll = (id: string) => {
    setOpenRows((prev) => ({ ...prev, [id]: true }));
    // Кадр на перерисовку: до неё строка ещё свёрнута и стоит выше
    requestAnimationFrame(() => {
      const y = rowsTop.current + (rowY.current[id] ?? 0);
      scrollRef.current?.scrollTo({ y: Math.max(0, y - Space.lg), animated: true });
    });
  };


  const load = useCallback(async () => {
    if (!session || !orderId) return;
    const data = await getMyOrderById(orderId);
    setOrder(data);

    // Заказа нет — ждать больше нечего, экран покажет «не найден»
    if (!data) {
      setLoading(false);
      return;
    }

    // Мелочи вокруг заказа — одним заходом. Каждый запрос отвечает на свой
    // вопрос экрана, и ни один не нужен списку заказов: там их незачем
    // было грузить вовсе
    const [
      estimates,
      stageRows,
      slots,
      reviewedIds,
      reports,
      counts,
      acceptance,
      itemPassport,
      agreedVersions,
      changes
    ] = await Promise.all([
        getEstimates([data.id]),
        getStagesFor([data.id]),
        getMyBookings(session.user.id),
        getMyReviewedOrderIds(session.user.id),
        getMyReportStatuses(session.user.id),
        getUnreadCounts(session.user.id),
        data.status === 'pending'
          ? getMastersAcceptance([data.master_id])
          : Promise.resolve({} as Record<string, boolean>),
        getPassportByOrder(data.id),
        getAgreedEstimates(data.id),
        getPriceChanges(data.id),
      ]);

    setEstimate(estimates[data.id] ?? []);
    setAgreed(agreedVersions);
    setPriceChanges(changes);
    setStages(stageRows[data.id] ?? []);
    setFitting(slots.find((s) => s.order_id === data.id) ?? null);
    setReviewed(reviewedIds.has(data.id));
    setReportStatus(reports[data.id] ?? null);
    setUnread(counts[data.id] ?? 0);
    setMasterAccepting(acceptance[data.master_id]);
    setPassport(itemPassport);

    // Заявка нескольким мастерам: показываем только пока выбор не сделан
    if (data.request_id) {
      const [req, all] = await Promise.all([
        getRequestById(data.request_id),
        getRequestOrderIds(data.request_id),
      ]);
      setRequest(req);
      setSiblings(all.length);
    }

    /**
     * Заготовку убираем, когда приехало ВСЁ, а не только сам заказ.
     *
     * Раньше флаг снимался сразу после заказа, и экран показывался
     * наполовину: без сметы, этапов, примерки и счётчика непрочитанных.
     * Через долю секунды приезжало остальное, блоки возникали между уже
     * нарисованными, и страница прыгала под пальцем — человек видел «то,
     * чего нет», и нажимал не туда, куда целился.
     */
    setLoading(false);
  }, [session, orderId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function handlePrice(accepted: boolean) {
    if (!order) return;
    setErrorMsg(null);
    setBusy(true);
    const { error } = await setPriceAccepted(order.id, accepted);
    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось сохранить. ${humanError(error)}`);
      return;
    }
    setOrder({ ...order, price_accepted: accepted });
    if (accepted && order.id === process.env.EXPO_PUBLIC_YOOKASSA_DEMO_ORDER_ID) {
      setAgreed(await getAgreedEstimates(order.id));
    }
  }

  async function handleCancel() {
    if (!order) return;
    setErrorMsg(null);
    setBusy(true);
    const { error } = await updateOrderStatus(order.id, 'cancelled');

    // Мастер должен узнать: иначе заказ просто пропадает из его списка,
    // и он может продолжать работу над отменённым
    if (!error) {
      await createNotification({
        userId: order.master_id,
        orderId: order.id,
        title: 'Заказ отменён',
        body: `Клиент отменил заказ №${order.number}.`,
      });
    }

    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось отменить. ${humanError(error)}`);
      return;
    }
    setOrder({ ...order, status: 'cancelled' });
  }

  async function handleCancelFitting() {
    if (!fitting) return;
    setErrorMsg(null);
    setBusy(true);
    const { error } = await cancelBooking(fitting.id);
    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось отменить примерку. ${humanError(error)}`);
      return;
    }
    setFitting(null);
  }

  /**
   * Клиент подтвердил, что примерка состоялась: освобождаем слот и снимаем
   * приглашение — мастер сможет позвать ещё раз. Заказ остаётся «в работе».
   */
  async function handleFittingDone() {
    if (!order || !fitting) return;
    setErrorMsg(null);
    setBusy(true);
    const [{ error: e1 }, { error: e2 }] = await Promise.all([
      cancelBooking(fitting.id),
      setFittingInvited(order.id, false),
    ]);
    setBusy(false);
    if (e1 || e2) {
      setErrorMsg('Не удалось сохранить. Попробуйте ещё раз.');
      return;
    }
    setFitting(null);
    setOrder({ ...order, fitting_invited: false });
  }

  /**
   * Клиент выбрал этого мастера из нескольких ответов.
   *
   * Остальным заявка отменяется сразу: мастер, которого не выбрали, должен
   * узнать об этом, а не ждать неделю.
   */
  async function handleChoose() {
    if (!order || !request) return;
    setErrorMsg(null);
    setBusy(true);
    const all = await getRequestOrderIds(request.id);
    const others = all
      .filter((o) => o.id !== order.id && ACTIVE_STATUSES.includes(o.status as OrderStatus))
      .map((o) => o.id);

    const { error } = await chooseMaster({
      requestId: request.id,
      chosenOrderId: order.id,
      otherOrderIds: others,
    });
    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось выбрать мастера. ${humanError(error)}`);
      return;
    }
    load();
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Заказ' }} />
        <CardsSkeleton />
      </>
    );
  }

  if (!order) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: 'Заказ' }} />
        <Text style={styles.empty}>Заказ не найден</Text>
      </View>
    );
  }

  const masterName = order.master?.full_name ?? 'Мастер';
  const step = clientNextStep(order, {
    fitting: fitting ?? undefined,
    reviewed,
    masterAccepting,
  });
  const active = ACTIVE_STATUSES.includes(order.status);

  /** Цена названа, а ответа на неё нет — строка сметы просит внимания */
  const priceWaiting = order.price != null && order.price_accepted == null;
  // Сдан или отменён — срок уже ни о чём не говорит
  const deadlinePast =
    (order.status === 'accepted' || order.status === 'in_progress') && isDeadlinePast(order.deadline);

  /**
   * Объяснение, относящееся к цене, которая стоит сейчас.
   *
   * Именно к текущей, а не просто последнее: мастер мог передумать и
   * вернуть прежнюю сумму, и тогда старое объяснение только запутает.
   */
  const lastChange = priceChanges.find((c) => c.new_price === order.price) ?? null;
  /**
   * Мастер отметил этап «К примерке», но записаться ещё некуда.
   *
   * Отметка этапа и приглашение выбрать время — разные вещи, и клиент
   * видел их рядом как противоречие: «Ход работы · К примерке» и
   * «Примерка · мастер не звал». Оба утверждения верны, но вместе читаются
   * поломкой. Теперь строка говорит, чего именно ждать.
   */
  const readyToTry = stages.some((row) => row.stage === 'fitting');

  /** От клиента ждут либо выбора времени, либо ответа «состоялась ли» */
  const fittingWaiting =
    order.status === 'in_progress' &&
    (fitting ? isPastSlot(fitting.starts_at) : order.fitting_invited === true);

  const openFitting = (fromSlotId?: string) =>
    router.push({
      pathname: '/(app)/client/fitting/[orderId]',
      params: { orderId: order.id, masterId: order.master_id, masterName, fromSlotId },
    });

  const openReview = () =>
    router.push({
      pathname: '/(app)/client/review/[orderId]',
      params: { orderId: order.id, masterId: order.master_id, masterName },
    });

  /**
   * Кнопка карточки «Сейчас».
   *
   * Куда вести, решаем по машинному имени шага, а не по его тексту: тексты
   * меняются, и разбирать их заново на каждом экране — верный способ
   * разойтись с логикой. Часть шагов раскрывает строку здесь же (цена,
   * примерка «состоялась?»), часть уводит на свой экран (выбор времени,
   * отзыв) — туда, где дело и делается.
   */
  /**
   * Какую строку раскрывает кнопка «Сейчас» и есть ли она вообще.
   *
   * Отдельными значениями, а не полями объекта `hero`: его кнопка замыкает
   * на себе рефы прокрутки, и читать его поля при отрисовке компилятор
   * React справедливо запрещает. Эти два значения — просто данные шага.
   */
  const heroRow =
    step.key === 'price' ? 'price' : step.key === 'fitting-confirm' ? 'fitting' : null;
  const hasHero =
    Boolean(step.action) &&
    ['price', 'fitting-confirm', 'fitting-pick', 'review'].includes(step.key ?? '');

  const hero = !step.action
    ? null
    : step.key === 'price'
      ? { label: step.action, run: () => openAndScroll('price') }
      : step.key === 'fitting-confirm'
        ? { label: step.action, run: () => openAndScroll('fitting') }
        : step.key === 'fitting-pick'
          ? { label: step.action, run: () => openFitting() }
          : step.key === 'review'
            ? { label: step.action, run: openReview }
            : null;

  /**
   * Строка, раскрытая при открытии экрана, — ровно одна.
   *
   * Свернуть всё подряд оказалось перебором в другую сторону: пока вещь
   * шьётся, «что там с ней сейчас» и есть тот вопрос, ради которого человек
   * зашёл, и раскрывать его нажатием — лишний шаг. Поэтому экран
   * открывается на ответе: ждут решения по цене — раскрыта смета, идёт
   * работа — ход работы, вещь сдана — отзыв.
   *
   * Всё остальное свёрнуто и отвечает строкой, как и было.
   */
  const primaryRow =
    step.key === 'price'
      ? 'price'
      : step.key === 'fitting-confirm' || step.key === 'fitting-pick'
        ? 'fitting'
        : step.key === 'review'
          ? 'review'
          : stages.length && order.status === 'in_progress'
            ? 'stages'
            : null;

  const isRowOpen = (id: string) => openRows[id] ?? id === primaryRow;
  // Нажатие переключает то, что человек видит сейчас, — поэтому от
  // видимого состояния, а не от пустого места в openRows
  const toggleRow = (id: string) => setOpenRows((prev) => ({ ...prev, [id]: !isRowOpen(id) }));

  return (
    // Рама на всю высоту: без неё прокрутка занимает ровно столько, сколько
    // в ней содержимого, и полоса с чатом уезжает вместе с ней вместо того,
    // чтобы стоять у нижнего края
    <View style={styles.root}>
    <ScrollView ref={scrollRef} contentContainerStyle={styles.page}>
      <Stack.Screen options={{ title: `Заказ №${order.number}` }} />

      {/* ——— кто и в каком состоянии ——— */}
      <View style={styles.head}>
        {/* Портрет и имя — ссылка на витрину мастера.
            Заказ идёт неделями, и вопрос «а что он вообще шьёт, какие
            отзывы» возникает не один раз. Из заказа пути к карточке не было
            вовсе: приходилось возвращаться в каталог и искать мастера
            заново, будто он незнакомый. Портрет для этого — самое
            естественное место: по лицу и жмут. */}
        <Pressable
          style={({ pressed }) => [styles.headWho, pressed && styles.headPressed]}
          onPress={() =>
            router.push({
              pathname: '/(app)/client/master/[id]',
              params: { id: order.master_id },
            })
          }
          accessibilityRole="link"
          accessibilityLabel={`Карточка мастера ${masterName}`}
        >
        {/* Лицо мастера в шапке: заказ — это работа человека, а экран
            начинался с одного имени серым по белому. Портрет стоит там же,
            где он в каталоге и на странице мастера, поэтому узнаётся сразу */}
        {order.master?.avatar_url ? (
          <View style={styles.headFace}>
            <Image
              source={{ uri: order.master.avatar_url }}
              style={styles.headAvatar}
              contentFit="cover"
            />
            {/* «Здесь сейчас» — точкой на портрете, как в переписке */}
            <OnlineDot presence={masterLastSeen} size={46} />
          </View>
        ) : null}
        <View style={styles.headText}>
          <Text style={styles.masterName} numberOfLines={1}>
            {masterName}
          </Text>
          {/* Город и «был в сети» одной строкой: это одна мысль «кто и где»,
              а две серые строки подряд читаются как список */}
          <View style={styles.metaRow}>
            {order.master?.city ? (
              <Text style={styles.masterMeta} numberOfLines={1}>
                {order.master.city}
              </Text>
            ) : null}
            {order.master?.city && masterLastSeen ? <Text style={styles.metaDot}>·</Text> : null}
            <PresenceText presence={masterLastSeen} />
          </View>
        </View>
        <ChevronRight size={18} color={P.faint} strokeWidth={2} />
        </Pressable>
        <MoreMenu
          items={[
            reportStatus
              ? { label: REPORT_STATUS_LABEL[reportStatus], disabled: true, onPress: () => {} }
              : {
                  label: `Пожаловаться на ${masterName}`,
                  destructive: true,
                  onPress: () =>
                    router.push({
                      pathname: '/(app)/client/report/[orderId]',
                      params: {
                        orderId: order.id,
                        orderNumber: String(order.number),
                        peerId: order.master_id,
                        peerName: masterName,
                      },
                    }),
                },
          ]}
        />
      </View>

      {/* Трекер статуса — только пока лента этапов его не заменила.
          У заказа в работе обе полосы говорят одно: «идёт работа». Лента
          при этом подробнее — она называет этап и срок, — поэтому трекер
          на это время уходит, а не дублирует её точка в точку. */}
      {stages.length && order.status === 'in_progress' ? null : (
        <OrderStatusTracker status={order.status} />
      )}

      {/* ——— сейчас ———
          Единственное цветное пятно экрана и единственная кнопка-действие.
          Раньше здесь была та же фраза, но без кнопки: блок называл шаг, а
          искать его человек шёл сам — вниз, мимо сметы, этапов и сроков.
          Теперь кнопка либо разворачивает нужную строку, либо ведёт прямо
          туда, где дело делается.

          Если от человека ничего не ждут («мастер шьёт»), кнопки нет вовсе:
          цветная плашка без действия заставляет искать в ней кнопку. */}
      {/* Когда строка этого шага уже раскрыта прямо ниже (смета с «Принять»),
          розовая карточка повторяла её слово в слово: «Мастер изменил цену —
          теперь 24 000 ₽» дважды подряд. Тогда карточки нет вовсе — ответ
          и кнопки стоят в раскрытой строке; свернёт человек смету —
          карточка вернётся */}
      {hasHero && heroRow && isRowOpen(heroRow) ? null : hero ? (
        <View style={styles.nextBox}>
          <View style={styles.rowLeft}>
            <step.icon size={13} color={P.brand} strokeWidth={2} />
            <Text style={styles.nextLabel}>Сейчас</Text>
          </View>
          <Text style={styles.nextText}>{step.text}</Text>
          <Pressable
            style={({ pressed }) => [styles.heroBtn, pressed && styles.heroBtnPressed]}
            onPress={hero.run}
            accessibilityRole="button"
          >
            <Text style={styles.heroBtnText}>{hero.label}</Text>
          </Pressable>
        </View>
      ) : (
        <View style={styles.stepRow}>
          <step.icon size={15} color={P.faint} strokeWidth={1.8} />
          <Text style={styles.stepText}>{step.text}</Text>
        </View>
      )}

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {/* Сколько заявка уже ждёт. Тишина без счётчика выглядит как поломка
          приложения; со счётчиком видно, что заявка жива */}
      {order.status === 'pending' && !order.responded_at ? (
        <OrderWaiting
          icon={Timer}
          text={formatWaiting(order.created_at)}
          note="мы напомнили мастеру. Можно написать ему или выбрать другого"
          warn={isWaitingTooLong(order.created_at)}
        />
      ) : null}

      {/* ——— один запрос нескольким мастерам ———
          Не сворачиваем: пока выбор не сделан, это второй вопрос экрана —
          человек должен понимать, почему у него четыре одинаковых заказа */}
      {request && !request.chosen_order_id ? (
        <View style={styles.requestBox}>
          <View style={styles.rowLeft}>
            <Users size={13} color={P.brand} strokeWidth={2} />
            <Text style={styles.label}>Один из {siblings} ответов</Text>
          </View>
          <Text style={styles.requestHint}>
            {order.price != null
              ? 'Выберите этого мастера — остальным заявка отменится.'
              : 'Ждём цену от этого мастера. Сравните ответы и выберите одного.'}
          </Text>
          {order.price != null ? (
            /* Пока карточка «Сейчас» показывает своё действие, эта кнопка
               уходит в обводку: два бордовых пятна на экране означают два
               главных дела, и человек выбирает не между ними, а между
               цветами. Когда сверху ничего не ждут — выбор мастера и есть
               главное действие, и кнопка заливается */
            <Pressable
              style={[styles.chooseBtn, hero && styles.chooseBtnQuiet, busy && styles.disabledBtn]}
              onPress={handleChoose}
              disabled={busy}
            >
              <Text style={[styles.chooseText, hero && styles.chooseTextQuiet]}>
                {busy ? 'Выбираем…' : 'Выбрать этого мастера'}
              </Text>
            </Pressable>
          ) : null}
        </View>
      ) : null}

      {/* ——— всё остальное строками ———
          Раньше это были десять блоков подряд, и экран читался досье. Но
          заходят сюда с коротким вопросом — «сколько стоит», «когда
          примерка», «что там с ней сейчас», — и ответ помещается в строку.
          Подробности ждут за нажатием, ни одна не убрана. */}
      <View
        style={styles.rows}
        onLayout={(e) => {
          rowsTop.current = e.nativeEvent.layout.y;
        }}
      >
        {/* ——— деньги ——— */}
        {estimate.length || order.price != null ? (
          <CollapsibleRow
            icon={Wallet}
            label="Смета"
            value={
              order.price != null
                ? `${order.price.toLocaleString('ru-RU')} ₽${
                    priceWaiting ? ' · ждёт ответа' : order.price_accepted ? ' · согласована' : ''
                  }`
                : 'мастер ещё не назвал'
            }
            accent={priceWaiting}
            open={isRowOpen('price')}
            onToggle={() => toggleRow('price')}
            onLayout={(e) => {
              rowY.current.price = e.nativeEvent.layout.y;
            }}
          >
            {estimate.length ? <EstimateView items={estimate} /> : null}

            {/* ——— на что соглашались раньше ———
                Показываем, только когда сумма разошлась с согласованной: пока
                всё совпадает, напоминать не о чем. Как только мастер переписал
                смету после согласия — у клиента есть на что сослаться, и это
                не его слово против мастера: снимок пишет база в момент
                согласия, и изменить его не может ни одна из сторон. */}
            <AgreedHistory versions={agreed} current={order.price} />

            {/* Чем и когда объясняли изменения — свёрнутой строкой: читают
                её раз за заказ, а место занимала бы всегда */}
            <PriceHistory changes={priceChanges} />

            {order.price != null &&
              (order.price_accepted === true ? (
                <OrderRow
                  icon={Wallet}
                  label="Цена согласована"
                  value={`${order.price.toLocaleString('ru-RU')} ₽`}
                  strong
                />
              ) : order.price_accepted === false ? (
                <Text style={styles.note}>
                  Вы отклонили цену {order.price.toLocaleString('ru-RU')} ₽ — мастер может предложить другую
                </Text>
              ) : (
                // Предложение цены в рамке: тут от клиента ждут решения.
                // Заказ уже в работе — значит цену меняли после согласия,
                // и человеку надо объяснить, почему его снова спрашивают
                <View style={styles.offer}>
                  <View style={styles.rowLeft}>
                    <Wallet size={13} color={P.brand} strokeWidth={2} />
                    <Text style={styles.label}>
                      {order.status === 'in_progress' ? 'Мастер изменил цену' : 'Мастер предложил цену'}
                    </Text>
                  </View>
                  <View style={styles.offerMoney}>
                    <Text style={styles.offerPrice}>{order.price.toLocaleString('ru-RU')} ₽</Text>
                    {/* Разница от прежней суммы — рядом, мелким. Человек и так
                        помнит, на что соглашался, но считать в уме, стоя перед
                        решением, ему не нужно */}
                    {lastChange && formatPriceDelta(lastChange.old_price, order.price) ? (
                      <Text
                        style={[
                          styles.offerDelta,
                          lastChange.old_price != null &&
                            order.price < lastChange.old_price &&
                            styles.offerDeltaDown,
                        ]}
                      >
                        {formatPriceDelta(lastChange.old_price, order.price)}
                      </Text>
                    ) : null}
                  </View>

                  {/* Чем мастер объяснил. Это главное, чего тут не хватало:
                      цифра без причины читается как «передумал», а с причиной —
                      как обстоятельство, которое можно принять или обсудить */}
                  {lastChange ? (
                    <View style={styles.offerReason}>
                      <Text style={styles.offerReasonLabel}>
                        {PRICE_REASON_LABEL[lastChange.reason]}
                      </Text>
                      {lastChange.comment ? (
                        <Text style={styles.offerReasonNote}>{lastChange.comment}</Text>
                      ) : null}
                    </View>
                  ) : order.status === 'in_progress' ? (
                    <Text style={styles.offerNote}>
                      Вы соглашались на другую сумму. Работа идёт — если новая цена не подходит,
                      сначала напишите мастеру.
                    </Text>
                  ) : null}

                  <OrderActions
                    declineLabel="Отклонить"
                    acceptLabel="Принять"
                    onDecline={() => handlePrice(false)}
                    onAccept={() => handlePrice(true)}
                    busy={busy}
                  />

                  {/* Третий ответ — и он не «между да и нет», а вместо спешки.
                      Раньше несогласный человек либо отклонял цену (и заказ
                      вставал), либо шёл искать переписку сам. Теперь можно
                      спросить, не решая прямо сейчас */}
                  <Pressable
                    style={({ pressed }) => [styles.offerDiscuss, pressed && styles.offerDiscussPressed]}
                    onPress={() =>
                      router.push({
                        pathname: '/(app)/client/chat/[orderId]',
                        params: { orderId: order.id },
                      })
                    }
                  >
                    <MessageSquare size={14} color={P.ink} strokeWidth={1.9} />
                    <Text style={styles.offerDiscussText}>Обсудить с мастером</Text>
                  </Pressable>
                </View>
              ))}
            {order.id === process.env.EXPO_PUBLIC_YOOKASSA_DEMO_ORDER_ID &&
            order.price_accepted === true && agreed[0]?.total === order.price &&
            (order.status === 'accepted' || order.status === 'in_progress' || order.status === 'completed') ? (
              <YooKassaDemoPayment key={agreed[0].id} orderId={order.id} estimateId={agreed[0].id} />
            ) : null}
          </CollapsibleRow>
        ) : null}

        {/* ——— примерка (только пока заказ в работе) ——— */}
        {order.status === 'in_progress' ? (
          <CollapsibleRow
            icon={CalendarCheck}
            label="Примерка"
            value={
              fitting
                ? isPastSlot(fitting.starts_at)
                  ? 'состоялась?'
                  : formatSlot(fitting.starts_at)
                : order.fitting_invited
                  ? 'выберите время'
                  : readyToTry
                    ? 'мастер откроет запись'
                    : 'пока не назначена'
            }
            accent={fittingWaiting}
            open={isRowOpen('fitting')}
            onToggle={() => toggleRow('fitting')}
            onLayout={(e) => {
              rowY.current.fitting = e.nativeEvent.layout.y;
            }}
          >
            {fitting ? (
              isPastSlot(fitting.starts_at) ? (
                <>
                  {/* время примерки прошло — уточняем, состоялась ли она */}
                  <Text style={styles.fittingWhen}>{formatSlot(fitting.starts_at)}</Text>
                  <Text style={styles.fittingAsk}>Произошла ли примерка?</Text>
                  <View style={styles.askActions}>
                    <Pressable
                      style={({ pressed }) => [styles.askYes, pressed && styles.acceptPressed]}
                      onPress={handleFittingDone}
                      disabled={busy}
                    >
                      <Text style={styles.askYesText}>Да</Text>
                    </Pressable>
                    <Pressable style={styles.askNo} onPress={() => openFitting(fitting.id)}>
                      <Text style={styles.askNoText}>Нет, другое время</Text>
                    </Pressable>
                  </View>
                </>
              ) : (
                <>
                  {/* предстоящая примерка — перенести или отменить */}
                  <Text style={styles.fittingWhen}>{formatSlot(fitting.starts_at)}</Text>
                  <View style={styles.fittingActions}>
                    <Pressable onPress={() => openFitting(fitting.id)}>
                      <Text style={styles.linkText}>Перенести</Text>
                    </Pressable>
                    <Pressable onPress={handleCancelFitting} disabled={busy}>
                      <Text style={styles.linkDanger}>Отменить</Text>
                    </Pressable>
                  </View>
                </>
              )
            ) : order.fitting_invited ? (
              <Pressable style={styles.ghostBtn} onPress={() => openFitting()}>
                <Text style={styles.ghostText}>Записаться на примерку</Text>
              </Pressable>
            ) : (
              <Text style={styles.note}>
                {readyToTry
                  ? 'Мастер отметил, что вещь можно мерить. Время откроется, когда он назначит свободные окна, — придёт уведомление.'
                  : 'Мастер позовёт, когда вещь будет готова мерить. Он же назначает время.'}
              </Text>
            )}
          </CollapsibleRow>
        ) : null}

        {/* Ход работы: пока вещь шьётся, человека занимает не цена, а
            «что там с ней сейчас» */}
        {stages.length ? (
          <CollapsibleRow
            icon={Scissors}
            label="Ход работы"
            value={STAGE_LABEL[stages[stages.length - 1].stage]}
            open={isRowOpen('stages')}
            onToggle={() => toggleRow('stages')}
            onLayout={(e) => {
              rowY.current.stages = e.nativeEvent.layout.y;
            }}
          >
            <StageTimeline
              rows={stages}
              deadline={order.deadline}
              masterName={masterName}
              done={order.status !== 'in_progress'}
            />
          </CollapsibleRow>
        ) : null}

        {/* ——— что заказывали ——— */}
        <CollapsibleRow
          icon={FileText}
          label="Заявка"
          value={order.description}
          open={isRowOpen('request')}
          onToggle={() => toggleRow('request')}
          onLayout={(e) => {
            rowY.current.request = e.nativeEvent.layout.y;
          }}
        >
          <Text style={styles.desc}>{order.description}</Text>
          <PhotoGallery urls={order.photo_urls} />
          <AttachmentList attachments={order.attachments} />
          <Text style={styles.date}>Отправлена {formatPastDay(order.created_at)}</Text>
        </CollapsibleRow>

        {/* Кто покупает ткань — вопрос, который иначе всплывает, когда уже
            поздно. На отклонённом и отменённом его нет: покупать нечего */}
        {order.status === 'accepted' || order.status === 'in_progress' ? (
          <CollapsibleRow
            icon={Layers}
            label="Ткань"
            value={
              order.fabric_buyer === 'client'
                ? 'покупаю я'
                : order.fabric_buyer === 'master'
                  ? 'покупает мастер'
                  : 'кто покупает?'
            }
            accent={!order.fabric_buyer}
            open={isRowOpen('fabric')}
            onToggle={() => toggleRow('fabric')}
            onLayout={(e) => {
              rowY.current.fabric = e.nativeEvent.layout.y;
            }}
          >
            <FabricBuyerRow
              orderId={order.id}
              buyer={order.fabric_buyer}
              viewer="client"
              onChange={(next) => setOrder({ ...order, fabric_buyer: next })}
              onOpenCalc={
                order.fabric_buyer === 'client'
                  ? () =>
                      router.push({
                        pathname: '/(app)/client/fabric/[orderId]',
                        params: { orderId: order.id },
                      })
                  : undefined
              }
            />
          </CollapsibleRow>
        ) : null}

        {/* ——— вещь сшита ——— */}
        {order.status === 'completed' ? (
          <>
            <CollapsibleRow
              icon={Star}
              label="Отзыв"
              value={reviewed ? 'оставлен' : 'не оставлен'}
              accent={!reviewed}
              open={isRowOpen('review')}
              onToggle={() => toggleRow('review')}
              onLayout={(e) => {
                rowY.current.review = e.nativeEvent.layout.y;
              }}
            >
              {reviewed ? (
                <Text style={styles.note}>
                  Спасибо — отзыв виден на странице мастера и в каталоге.
                </Text>
              ) : (
                <>
                  <Text style={styles.note}>
                    По отзывам вас находят другие клиенты, а мастеру они приносят заказы.
                  </Text>
                  <Pressable style={styles.ghostBtn} onPress={openReview}>
                    <Text style={styles.ghostText}>Оставить отзыв</Text>
                  </Pressable>
                </>
              )}
            </CollapsibleRow>

            {/* Бирка вещи: состав ткани и уход. Раньше сюда можно было попасть
                только из «Моих вещей» — то есть из другого раздела, хотя
                заводится бирка по этому заказу */}
            <Pressable
              style={({ pressed }) => [styles.passport, pressed && styles.passportPressed]}
              onPress={() =>
                router.push({
                  pathname: '/(app)/client/passport/[orderId]',
                  params: { orderId: order.id },
                })
              }
            >
              <View style={styles.passportText}>
                <Text style={styles.passportTitle}>Бирка вещи</Text>
                <Text style={styles.passportHint}>
                  {passport?.public_token
                    ? 'Открыта по ссылке — можно показывать'
                    : passport
                      ? 'Состав и уход на месте, ссылка ещё закрыта'
                      : 'Состав ткани и уход. Заполняет мастер'}
                </Text>
              </View>
              <ChevronRight size={16} color={P.faint} strokeWidth={2} />
            </Pressable>
          </>
        ) : null}

        {/* ——— сроки ———
            Три даты, разбросанные по экрану, человек собирал в голове.
            Списком видно всю дорогу разом, а незакрытый пункт выделен
            бордовым: это и есть то, что стоит */}
        {order.status !== 'declined' && order.status !== 'cancelled' ? (
          <CollapsibleRow
            icon={Clock}
            label="Сроки"
            value={
              !order.deadline
                ? 'срока пока нет'
                : deadlinePast || !isDeadlinePast(order.deadline)
                  ? deadlineShort(order.deadline)
                  : `срок был ${formatDeadline(order.deadline)}`
            }
            accent={deadlinePast}
            open={isRowOpen('dates')}
            onToggle={() => toggleRow('dates')}
            onLayout={(e) => {
              rowY.current.dates = e.nativeEvent.layout.y;
            }}
          >
            <View style={styles.dateRow}>
              <Text style={styles.dateLabel}>Заявка отправлена</Text>
              <Text style={styles.dateValue}>
                {formatPastDay(order.created_at)}
              </Text>
            </View>

            {order.status === 'in_progress' || fitting ? (
              <View style={[styles.dateRow, styles.dateRowDivided]}>
                <Text style={styles.dateLabel}>Примерка</Text>
                <Text style={[styles.dateValue, !fitting && styles.dateValueOpen]}>
                  {fitting ? formatSlot(fitting.starts_at) : 'не выбрана'}
                </Text>
              </View>
            ) : null}

            <View style={[styles.dateRow, styles.dateRowDivided]}>
              <Text style={styles.dateLabel}>{isDeadlinePast(order.deadline) ? 'Срок был' : 'Будет готово до'}</Text>
              <Text
                style={[
                  styles.dateValue,
                  (!order.deadline || deadlinePast) && styles.dateValueOpen,
                ]}
              >
                {order.deadline ? formatDeadline(order.deadline) : 'мастер ещё не назвал'}
              </Text>
            </View>
          </CollapsibleRow>
        ) : null}
      </View>

      {/* «Сшить ещё раз» — у портного главный доход в постоянных клиентах,
          а повторный заказ иначе требует заново искать мастера в каталоге
          и набирать описание с нуля */}
      {order.status === 'completed' ? (
        <Pressable
          style={({ pressed }) => [styles.repeatBtn, pressed && styles.repeatPressed]}
          onPress={() =>
            router.push({
              pathname: '/(app)/client/order/[masterId]',
              params: { masterId: order.master_id, masterName, repeat: order.id },
            })
          }
        >
          <RotateCcw size={15} color={P.brand} strokeWidth={2} />
          <Text style={styles.repeatText}>Сшить ещё раз</Text>
        </Pressable>
      ) : null}

      {/* ——— отказ ———
          Отмена — только пока заказ жив, и текстом, а не кнопкой в рамке:
          рамка ставит отказ вровень с главным действием экрана. Внизу
          прокрутки, а не в липкой панели: до опасного действия человек
          должен дойти сам, а не найти его под пальцем. */}
      {active ? (
        <View style={styles.bottom}>
          <Pressable onPress={() => setConfirmCancel(true)} disabled={busy} hitSlop={8} style={webHit(8)}>
            <Text style={styles.dangerText}>
              {busy
                ? 'Отменяем…'
                : order.status === 'in_progress'
                  ? 'Отказаться от заказа'
                  : 'Отменить заявку'}
            </Text>
          </Pressable>
        </View>
      ) : null}

      <ConfirmDialog
        visible={confirmCancel}
        title={
          order.status === 'in_progress' ? 'Отказаться от заказа?' : 'Точно хотите отменить заявку?'
        }
        message={
          order.status === 'in_progress'
            ? 'Мастер уже начал работу и мог купить ткань. Сначала напишите ему — возможно, вопрос решится без отмены.'
            : undefined
        }
        confirmLabel={order.status === 'in_progress' ? 'Отказаться' : 'Отменить заявку'}
        cancelLabel={order.status === 'in_progress' ? 'Не отказываться' : 'Не отменять'}
        destructive
        onConfirm={() => {
          setConfirmCancel(false);
          handleCancel();
        }}
        onCancel={() => setConfirmCancel(false)}
      />


    </ScrollView>

    {/* ——— разговор всегда под пальцем ———
        Чат — самое частое, зачем на этот экран заходят: спросить про срок,
        про ткань, про уход за вещью уже после сдачи. Он был последней
        кнопкой длинной прокрутки, и, чтобы написать мастеру, приходилось
        прокручивать мимо сметы, этапов и сроков. Та же полоса, что на
        карточке мастера: край у экрана, содержимое — в колонке страницы. */}
    <View style={styles.dockBand}>
      <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}>
        {/* Когда от человека ждут решения (цена, примерка, отзыв), главное
            действие экрана — оно, а не переписка. Тогда полоса чата тихая:
            белая с рамкой. Иначе на одном экране горели три бордовые
            кнопки, и глазу было не за что зацепиться. */}
        <Pressable
          style={({ pressed }) => [
            styles.dockBtn,
            hasHero && styles.dockBtnQuiet,
            pressed && (hasHero ? styles.dockQuietPressed : styles.dockPressed),
          ]}
          onPress={() =>
            router.push({
              pathname: '/(app)/client/chat/[orderId]',
              params: { orderId: order.id },
            })
          }
        >
          <MessageSquare size={16} color={hasHero ? P.ink : P.onBrand} strokeWidth={2} />
          <Text style={[styles.dockText, hasHero && styles.dockTextQuiet]}>
            Перейти в чат{unread > 0 ? ` · ${unread}` : ''}
          </Text>
        </Pressable>
      </View>
    </View>
    </View>
  );
}

/**
 * Прежние согласованные сметы.
 *
 * Не «история изменений»: правок у мастера бывает десяток, пока он считает,
 * и они клиента не касаются. Здесь только то, под чем он сам подписался.
 */
function AgreedHistory({
  versions,
  current,
}: {
  versions: AgreedEstimate[];
  current: number | null;
}) {
  const styles = useStyles();
  const [open, setOpen] = useState(false);

  const last = versions[0];
  if (!last || current == null || last.total === current) return null;

  return (
    <View style={styles.agreedBox}>
      <Pressable onPress={() => setOpen((v) => !v)} hitSlop={6} style={webHit(6)}>
        <Text style={styles.agreedTitle}>
          Раньше вы согласовали {last.total.toLocaleString('ru-RU')} ₽
        </Text>
        <Text style={styles.agreedHint}>
          {formatAgreedDate(last.agreed_at)} · {open ? 'скрыть строки' : 'посмотреть строки'}
        </Text>
      </Pressable>

      {open ? (
        <View style={styles.agreedRows}>
          {last.items.length === 0 ? (
            <Text style={styles.agreedEmpty}>
              Смета тогда была одним числом, без разбора по строкам.
            </Text>
          ) : (
            last.items.map((item, i) => (
              <View key={`${item.kind}-${i}`} style={styles.agreedRow}>
                <Text style={styles.agreedRowLabel}>
                  {item.title?.trim() || ESTIMATE_LABEL[item.kind]}
                </Text>
                <Text style={styles.agreedRowValue}>
                  {item.amount.toLocaleString('ru-RU')} ₽
                </Text>
              </View>
            ))
          )}
        </View>
      ) : null}
    </View>
  );
}

const formatAgreedDate = formatPastDay;

const useOwn = makeStyles(({ P, T }) => ({
  page: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingBottom: Space.xxl,
    gap: Space.lg,
  },

  head: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.md },
  // Портрет, имя и шеврон — одна ссылка; меню «три точки» остаётся снаружи,
  // иначе нажатие «пожаловаться» открывало бы карточку
  headWho: { flex: 1, minWidth: 0, flexDirection: 'row', alignItems: 'center', gap: Space.md },
  headPressed: { opacity: 0.6 },
  headFace: { position: 'relative' },
  headAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: P.lineSoft },
  headText: { flex: 1, flexShrink: 1 },
  masterName: { ...T.h2, flexShrink: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 1, marginTop: 1 },
  metaDot: { ...T.meta, fontSize: 13, color: P.faint },
  masterMeta: T.meta,

  // Строка «что дальше» — над всеми блоками, как заголовок к состоянию
  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  stepText: { ...T.meta, flex: 1, lineHeight: 19 },

  // ——— что дальше ———
  // Фон brandTint, а не рамка: рамок на экране и так семь, восьмая
  // потерялась бы среди них
  nextBox: {
    backgroundColor: P.brandTint,
    borderRadius: Radius.lg,
    padding: Space.lg,
    gap: Space.xs + 2,
  },
  nextLabel: { ...T.label, color: P.brandOnTint },
  // Кнопка карточки «Сейчас» — единственное бордовое пятно экрана
  heroBtn: {
    alignSelf: 'flex-start',
    minHeight: 38,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.sm + 1,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.xs,
  },
  heroBtnPressed: { backgroundColor: P.brandPress },
  heroBtnText: { ...T.button, fontSize: 14, color: P.onBrand },
  // Строки стоят вплотную друг к другу — это один список, а не восемь
  // отдельных карточек, разбросанных по экрану
  rows: { gap: Space.sm },
  nextText: { ...T.title, fontSize: 16, lineHeight: 22 },

  // ——— сроки ———
  dateRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: Space.md,
    paddingVertical: 11,
  },
  dateRowDivided: { borderTopWidth: 1, borderTopColor: P.lineSoft },
  dateLabel: { ...T.meta, flexShrink: 1 },
  dateValue: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium, textAlign: 'right' },
  // Незакрытый пункт бордовым: он же становится шагом в блоке «Что дальше»
  dateValueOpen: { color: P.brandOnTint },

  /**
   * Разделы экрана — блоки, разделённые линией-волосинкой сверху.
   *
   * Рамка вокруг каждого превратила бы экран в стопку коробок: их тут семь,
   * и семь рамок читаются как семь разных приложений. Линия отделяет ровно
   * так, как нужно, — и ничего не обещает.
   */
  block: {
    gap: Space.md,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.lg,
  },
  blockLabel: T.label,
  label: T.label,
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  desc: T.body,
  date: { ...T.meta, fontSize: 12, color: P.faint },
  note: T.meta,
  linkText: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium },

  // ——— заявка нескольким мастерам ———
  requestBox: {
    gap: Space.sm,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    padding: Space.md,
  },
  requestHint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  chooseBtn: {
    height: ControlHeight - 8,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  chooseBtnQuiet: { backgroundColor: 'transparent', borderWidth: 1, borderColor: P.line },
  chooseText: { ...T.button, fontSize: 14, color: P.onBrand },
  chooseTextQuiet: { color: P.ink },
  disabledBtn: { opacity: 0.5 },

  // ——— цена ———
  offer: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    padding: Space.md,
    gap: Space.sm,
  },
  offerMoney: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm },
  offerPrice: { ...T.h2, fontSize: 22 },
  // Подорожание — чернильным, а не красным: это факт, а не ошибка.
  // Красный читался бы как «с заказом что-то не так»
  offerDelta: { ...T.meta, fontSize: 12.5, color: P.muted },
  offerDeltaDown: { color: P.success },
  offerNote: { ...T.meta, fontSize: 12.5, lineHeight: 18 },

  // ——— объяснение мастера ———
  // Подложкой, а не рамкой: внутри карточки предложения вторая рамка
  // читалась бы как ещё одно окно
  offerReason: {
    backgroundColor: P.bgSoft,
    borderRadius: Radius.md,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    gap: 2,
  },
  offerReasonLabel: { ...T.body, fontSize: 13.5, lineHeight: 18, color: P.ink },
  offerReasonNote: { ...T.meta, fontSize: 12.5, lineHeight: 17 },

  offerDiscuss: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: 38,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  offerDiscussPressed: { backgroundColor: P.bgSoft },
  offerDiscussText: { ...T.button, fontSize: 13.5, color: P.ink },

  // ——— примерка ———
  fittingBox: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  fittingInfo: { flexShrink: 1, gap: 2 },
  fittingWhen: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium },
  fittingActions: { flexDirection: 'row', alignItems: 'center', gap: Space.lg },
  fittingAsk: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium },
  askActions: { flexDirection: 'row', gap: Space.sm },
  askYes: {
    flex: 1,
    paddingVertical: Space.md - 2,
    alignItems: 'center',
    borderRadius: Radius.sm,
    backgroundColor: P.brand,
  },
  acceptPressed: { backgroundColor: P.brandPress },
  askYesText: { ...T.meta, color: P.onBrand, fontFamily: FontFamily.semibold, fontSize: 14 },
  askNo: {
    flex: 1,
    paddingVertical: Space.md - 2,
    alignItems: 'center',
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: P.line,
  },
  askNoText: { ...T.meta, color: P.ink, fontFamily: FontFamily.semibold, fontSize: 14 },
  linkDanger: {
    ...T.meta,
    color: P.danger,
    fontFamily: FontFamily.semibold,
    textDecorationLine: 'underline',
    paddingVertical: Space.sm,
  },

  // ——— бирка ———
  passport: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg - 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  passportPressed: { backgroundColor: P.bgSoft },
  passportText: { flex: 1, gap: 2 },
  passportTitle: { ...T.meta, fontSize: 15, color: P.ink, fontFamily: FontFamily.semibold },
  passportHint: { ...T.meta, fontSize: 12.5 },

  // ——— кнопки ———
  repeatBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight - 6,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.brand,
  },
  repeatPressed: { backgroundColor: P.brandTint },
  repeatText: { ...T.button, fontSize: 14, color: P.brandOnTint },
  ghostBtn: {
    paddingVertical: Space.md - 1,
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  ghostText: { ...T.meta, color: P.ink, fontFamily: FontFamily.semibold, fontSize: 14 },
  dangerBtn: {
    paddingVertical: Space.md - 1,
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  dangerText: { ...T.meta, color: P.danger, fontFamily: FontFamily.semibold, fontSize: 14 },
  bottom: {
    flexDirection: 'row',
    gap: Space.sm,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.lg,
  },

  root: { flex: 1, backgroundColor: P.bg },

  // ——— прежняя согласованная смета ———
  // Песочная подложка, а не бордовая рамка: это не ошибка и не тревога, а
  // справка. Бордовое на экране одно — кнопка
  agreedBox: {
    marginTop: Space.md,
    padding: Space.md,
    borderRadius: Radius.lg,
    backgroundColor: P.sand,
    gap: 2,
  },
  agreedTitle: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.semibold },
  agreedHint: { ...T.meta, fontSize: 12.5 },
  agreedRows: { marginTop: Space.sm, gap: 2 },
  agreedRow: { flexDirection: 'row', justifyContent: 'space-between', gap: Space.md },
  agreedRowLabel: { ...T.meta, fontSize: 13, flexShrink: 1 },
  agreedRowValue: { ...T.number, fontSize: 13 },
  agreedEmpty: { ...T.meta, fontSize: 12.5 },

  // ——— липкая полоса с чатом ———
  // Фон и линия во всю ширину, содержимое — в колонке страницы: край полосы
  // должен совпадать с краем экрана, а кнопка — с текстом над ней
  dockBand: { borderTopWidth: 1, borderTopColor: P.line, backgroundColor: P.bgSoft },
  dock: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
    paddingBottom: Space.lg,
  },
  dockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  dockPressed: { backgroundColor: P.brandPress },
  dockBtnQuiet: { backgroundColor: P.bg, borderWidth: 1, borderColor: P.line },
  dockQuietPressed: { backgroundColor: P.bgSoft },
  dockText: { ...T.button, fontSize: 14.5, color: P.onBrand },
  dockTextQuiet: { color: P.ink },
  rowBtn: { flex: 1 },
  doneNote: { ...T.meta, color: P.success, textAlign: 'center' },
}));

function useStyles() {
  return { ...useOrderCardStyles(), ...useOwn() };
}
