import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Calendar, CalendarCheck, ChevronRight, FileText, MessageSquare, Timer, Users } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttachmentList } from '@/components/attachment-list';
import { CollapsibleRow } from '@/components/collapsible-row';
import { ConfirmDialog } from '@/components/confirm-dialog';
import { toYMD } from '@/components/date-picker-field';
import { DeadlinePicker } from '@/components/deadline-picker';
import { MoreMenu } from '@/components/more-menu';
import { PhotoGallery } from '@/components/photo-gallery';
import { useScreenFrame } from '@/components/screen-width';
import { ContentWidth, ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getUnreadCounts } from '@/features/chat/messages';
import { cancelBooking, formatSlot, getFreeSlots, getMasterBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { getMeasurementsFor } from '@/features/measurements/measurements';
import { type Measurements } from '@/features/measurements/types';
import {
  GARMENT_FIELDS,
  getGarmentsFor,
  type GarmentMeasurements,
} from '@/features/measurements/garment';
import { createNotification } from '@/features/notifications/notifications';
import { ClientMeasures } from '@/features/orders/ClientMeasures';
import { OnlineDot, PresenceText, useClientFacts, VerifiedMark } from '@/features/profile/ClientFacts';
import { EstimateEditor } from '@/features/orders/EstimateEditor';
import { EstimateView } from '@/features/orders/EstimateView';
import { getEstimates, type EstimateItem } from '@/features/orders/estimate';
import { formatPastDay, parseDay } from '@/lib/dates';
import { FabricBuyerRow } from '@/features/orders/FabricBuyerRow';
import { FabricConfirm } from '@/features/orders/FabricConfirm';
import { getFabricEstimates, type FabricEstimate } from '@/features/orders/fabric-estimate';
import { ItemLabelMaster } from '@/features/orders/ItemLabelMaster';
import { masterNextStep } from '@/features/orders/next-step';
import { logPriceChange, PRICE_REASON_LABEL, type PriceReason } from '@/features/orders/price-changes';
import { PriceReasonDialog } from '@/features/orders/PriceReasonDialog';
import { getPriceChanges, type PriceChange } from '@/features/orders/price-changes';
import { PriceHistory } from '@/features/orders/PriceHistory';
import { OrderActions, OrderWaiting, useOrderCardStyles } from '@/features/orders/order-card';
import {
  getMasterOrderById,
  inviteToFitting,
  setOrderDeadline,
  updateOrderPrice,
  updateOrderStatus,
  type OrderWithClient,
} from '@/features/orders/orders';
import { getPassportByOrder, type ItemPassport } from '@/features/orders/passport';
import { formatWaiting, isWaitingTooLong } from '@/features/orders/response-time';
import { getStagesFor, type OrderStageRow } from '@/features/orders/stages';
import { StageMarker } from '@/features/orders/StageMarker';
import { deadlineWhen, formatDeadline, isDeadlinePast } from '@/features/orders/status';
import { type OrderStatus } from '@/features/orders/types';
import { getMyReportStatuses, REPORT_STATUS_LABEL } from '@/features/reports/reports';
import { type ReportStatus } from '@/features/reports/types';
import { OrderStatusTracker } from '@/components/order-status-tracker';
import { CardsSkeleton } from '@/components/skeletons';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';

/**
 * Один заказ глазами мастера.
 *
 * Карточка в списке «Заявки» вмещала весь заказ: смету с редактором, поле
 * цены, срок, примерку, отметку этапов, ткань с расчётом, бирку и до
 * четырёх кнопок сразу — тринадцать нажимаемых мест на одну заявку. Мастер
 * открывает вкладку, чтобы ответить на новую заявку, а прокручивал вместо
 * этого чужую работу в работе.
 *
 * Здесь всё это лежит целиком и по порядку: сначала что просят, потом
 * деньги, потом работа, потом сдача. Список отвечает за очередь, экран — за
 * заказ.
 */

/** Первая строка заявки — ею и подписываем вещь, пока мастер не переименовал */
function firstLine(text: string): string {
  return text.split('\n')[0].slice(0, 60);
}

export default function MasterOrderScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();
  const insets = useSafeAreaInsets();
  useScreenFrame(styles.page);

  const [order, setOrder] = useState<OrderWithClient | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [measurements, setMeasurements] = useState<Measurements | null>(null);
  /**
   * Мерки образца — вещи, которая клиенту хорошо сидит.
   *
   * Для мастера это иногда полезнее мерок тела: в них уже заложены
   * прибавки на свободу, и «сшейте как эта, но рукав длиннее» перестаёт
   * быть догадкой.
   */
  const [garments, setGarments] = useState<GarmentMeasurements[]>([]);
  const [estimate, setEstimate] = useState<EstimateItem[]>([]);
  const [stages, setStages] = useState<OrderStageRow[]>([]);
  const [fitting, setFitting] = useState<FittingSlot | null>(null);
  const [fabric, setFabric] = useState<FabricEstimate | null>(null);
  const [label, setLabel] = useState<ItemPassport | null>(null);
  const [reportStatus, setReportStatus] = useState<ReportStatus | null>(null);
  const [unread, setUnread] = useState(0);

  const [editingEstimate, setEditingEstimate] = useState(false);
  const [editingPrice, setEditingPrice] = useState(false);
  const [priceDraft, setPriceDraft] = useState('');
  const [editingDeadline, setEditingDeadline] = useState(false);
  const [deadlinePick, setDeadlinePick] = useState<Date | null>(null);
  const [confirmGiveUp, setConfirmGiveUp] = useState(false);
  /**
   * Сдачу заказа переспрашиваем.
   *
   * Кнопка сдавала заказ с одного нажатия, а вернуть его в работу нельзя:
   * клиенту в ту же секунду уходит «оцените работу». Кнопка стоит сразу под
   * отметками этапов — промахнуться мимо «Готово» легко.
   */
  const [confirmComplete, setConfirmComplete] = useState(false);
  /**
   * Спросить ли, звать ли клиента на примерку.
   *
   * Отметка этапа «К примерке» и приглашение выбрать время — две разные
   * вещи, и мастер честно делал одну, не зная про другую. У клиента из-за
   * этого на одном экране стояло «Ход работы · К примерке» и рядом
   * «Примерка · мастер не звал» — два верных утверждения, читающихся как
   * поломка. Спрашиваем в тот момент, когда мастер и так думает о примерке.
   */
  const [askInvite, setAskInvite] = useState(false);

  /**
   * Свёрнута ли заявка. Разворачивается нажатием и остаётся раскрытой,
   * пока мастер не свернёт сам, — на одном экране он может открывать её
   * несколько раз подряд, сверяя мерки со строчкой сметы.
   */
  const [requestOpen, setRequestOpen] = useState(false);
  /**
   * Цена, которую мастер ввёл, но ещё не отправил: ждём объяснения.
   *
   * Спрашиваем причину не всегда. Пока клиент не ответил на цену, мастер
   * просто уточняет собственный расчёт — объяснять нечего и некому.
   * Причина нужна ровно в одном случае: клиент уже согласился, и мы просим
   * его согласиться заново.
   */
  const [priceNeedingReason, setPriceNeedingReason] = useState<number | null>(null);
  // Свои же объяснения мастер видит тем же списком, что и клиент: разговор
  // о деньгах должен выглядеть одинаково с обеих сторон
  const [priceChanges, setPriceChanges] = useState<PriceChange[]>([]);

  /**
   * Кто этот клиент: год на площадке, доведённые до конца заказы, признак
   * доверия и «был в сети». Пока заказ не прочитан — пусто, и блоки просто
   * не показываются.
   *
   * Стоит здесь, среди прочих хуков, а НЕ ниже — рядом с местом, где его
   * значения нужны. Ниже по файлу два досрочных выхода: «загружаем» и
   * «заказ не найден». Вызванный после них хук существует не при каждой
   * отрисовке: пока шла загрузка, его не было, а с приходом данных он
   * появился — и React роняет экран целиком («Rendered more hooks than
   * during the previous render»). Именно так и вышло: белый экран вместо
   * заказа. Хуки не ставят после условного возврата, никакие.
   */
  const clientFacts = useClientFacts(order?.client_id);


  const load = useCallback(async () => {
    if (!session || !orderId) return;
    const data = await getMasterOrderById(orderId);
    setOrder(data);

    // Заказа нет — ждать больше нечего, экран покажет «не найден»
    if (!data) {
      setLoading(false);
      return;
    }

    const [
      estimates,
      stageRows,
      slots,
      measures,
      sampleGarments,
      fabrics,
      passport,
      reports,
      counts,
      changes,
    ] = await Promise.all([
        getEstimates([data.id]),
        getStagesFor([data.id]),
        getMasterBookings(session.user.id),
        // Мерки берём живыми, а не из снимка в заявке: клиент часто заполняет
        // их уже после отправки — как раз по нашей же подсказке
        getMeasurementsFor([data.client_id]),
        getGarmentsFor(data.client_id),
        getFabricEstimates([data.id]),
        getPassportByOrder(data.id),
        getMyReportStatuses(session.user.id),
        getUnreadCounts(session.user.id),
        getPriceChanges(data.id),
      ]);

    setEstimate(estimates[data.id] ?? []);
    setStages(stageRows[data.id] ?? []);
    setFitting(slots[data.id] ?? null);
    setMeasurements(measures[data.client_id] ?? null);
    setGarments(sampleGarments);
    setFabric(fabrics[data.id] ?? null);
    setLabel(passport);
    setReportStatus(reports[data.id] ?? null);
    setUnread(counts[data.id] ?? 0);
    setPriceChanges(changes);

    // Заготовку убираем последней: до этого экран показывался наполовину —
    // без сметы, этапов и мерок, — и достраивался под пальцем
    setLoading(false);
  }, [session, orderId]);

  useFocusEffect(
    useCallback(() => {
      load();
    }, [load]),
  );

  async function handleStatus(status: OrderStatus) {
    if (!order) return;
    setErrorMsg(null);
    setBusy(true);
    const { error } = await updateOrderStatus(order.id, status);

    /**
     * О сдаче заказа клиенту говорим отдельно.
     *
     * Уведомления не было вовсе: статус менялся молча, и человек узнавал о
     * готовой вещи, только зайдя в приложение сам. Заодно это единственный
     * момент, когда уместно просить отзыв, — вещь только что сдана, и
     * впечатление свежее. Прямо в уведомлении стоят звёзды.
     */
    if (!error && status === 'completed') {
      await createNotification({
        userId: order.client_id,
        orderId: order.id,
        title: 'Заказ выполнен',
        body: `Заказ №${order.number} сдан. Оцените работу мастера — это одно нажатие.`,
      });
    }

    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось обновить заявку. ${humanError(error)}`);
      return;
    }
    setOrder({ ...order, status });
  }

  // Мастер выходит из заказа: клиент обязан узнать — он мог ждать вещь к дате
  async function handleGiveUp() {
    if (!order) return;
    setConfirmGiveUp(false);
    setErrorMsg(null);
    setBusy(true);
    const { error } = await updateOrderStatus(order.id, 'declined');
    if (!error) {
      await createNotification({
        userId: order.client_id,
        orderId: order.id,
        title: 'Мастер отказался от заказа',
        body: `Заказ №${order.number} отменён мастером. Можно выбрать другого мастера в каталоге.`,
      });
    }
    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось отказаться. ${humanError(error)}`);
      return;
    }
    setOrder({ ...order, status: 'declined' });
  }

  /**
   * Сказать клиенту, что цена изменилась.
   *
   * «Назвал цену» и «изменил цену» — разные события. Во втором человек уже
   * дал согласие, и оно снято; об этом надо сказать прямо, иначе он решит,
   * что приложение потеряло его ответ.
   */
  async function notifyPrice(price: number, reason?: PriceReason) {
    if (!order || order.price === price) return;
    const changed = order.price != null && order.price_accepted === true;
    // Причина попадает и в уведомление: человек читает его раньше, чем
    // откроет заказ, и «цена выросла» без объяснения пугает сильнее,
    // чем «цена выросла: ткань вышла дороже»
    const why = reason ? ` Причина: ${PRICE_REASON_LABEL[reason].toLowerCase()}.` : '';

    await createNotification({
      userId: order.client_id,
      orderId: order.id,
      title: changed ? 'Цена изменилась' : 'Мастер назвал цену',
      body: changed
        ? `По заказу №${order.number} теперь ${price.toLocaleString('ru-RU')} ₽ вместо ${order.price!.toLocaleString('ru-RU')} ₽.${why} Подтвердите новую цену или откажитесь.`
        : `Заказ №${order.number}: ${price.toLocaleString('ru-RU')} ₽. Примите цену или откажитесь.`,
    });
  }

  async function handleSavePrice() {
    if (!order) return;
    const raw = priceDraft.replace(/[^0-9]/g, '');
    if (!raw) return;
    const price = parseInt(raw, 10);

    // Клиент уже соглашался на другую сумму — прежде чем просить его снова,
    // спрашиваем, что изменилось. Само сохранение произойдёт после ответа
    if (order.price != null && order.price !== price && order.price_accepted === true) {
      setPriceNeedingReason(price);
      return;
    }

    await savePrice(price);
  }

  /** Сохранить цену и, если объяснение было, записать его в историю заказа. */
  async function savePrice(price: number, reason?: PriceReason, comment?: string) {
    if (!order) return;
    setErrorMsg(null);
    setBusy(true);

    const { error } = await updateOrderPrice(order.id, price);
    if (!error) {
      // Причина пишется отдельно от цены: не записалось объяснение — обидно,
      // не записалась цена — сломан заказ. Порядок именно такой
      if (reason && session) {
        await logPriceChange({
          orderId: order.id,
          authorId: session.user.id,
          oldPrice: order.price,
          newPrice: price,
          reason,
          comment,
        });
      }
      await notifyPrice(price, reason);
    }
    setBusy(false);

    if (error) {
      setErrorMsg(`Не удалось сохранить цену. ${humanError(error)}`);
      return;
    }

    // цена изменилась — согласование клиента сбрасывается (как и в базе)
    setOrder({ ...order, price, price_accepted: null });
    setEditingPrice(false);
    setPriceNeedingReason(null);
  }

  async function handleSaveDeadline() {
    if (!order) return;
    setErrorMsg(null);
    const picked = deadlinePick ?? (order.deadline ? parseDay(order.deadline) : null);
    if (!picked) return setErrorMsg('Выберите дату срока');
    const date = toYMD(picked);
    // Дата не изменилась → ничего не сохраняем и не шлём уведомление
    if (date === order.deadline) {
      setEditingDeadline(false);
      return;
    }
    const changed = order.deadline != null; // уже был срок → это перенос
    setBusy(true);
    const { error } = await setOrderDeadline(order.id, date);
    if (!error) {
      await createNotification({
        userId: order.client_id,
        orderId: order.id,
        title: changed ? 'Срок перенесён' : 'Назначен срок',
        body: `Будет готово ${deadlineWhen(date)}`,
      });
    }
    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось сохранить срок. ${humanError(error)}`);
      return;
    }
    setOrder({ ...order, deadline: date });
    setEditingDeadline(false);
  }

  async function handleInviteFitting() {
    if (!order) return;
    setErrorMsg(null);
    setBusy(true);
    const { error } = await inviteToFitting(order.id);
    if (!error) {
      await createNotification({
        userId: order.client_id,
        orderId: order.id,
        title: 'Приглашение на примерку',
        body: 'Мастер приглашает вас записаться на примерку.',
      });
      /**
       * Приглашение без свободных окон — тупик: клиент открывает запись и
       * не находит ни одного времени. Так уже сделано при отмене примерки,
       * а приглашение эту проверку пропускало.
       */
      if (session) {
        const free = await getFreeSlots(session.user.id);
        if (free.length === 0) {
          setErrorMsg(
            'Клиента позвали, но свободных окон нет — добавьте их в разделе «Слоты», иначе записаться не получится.',
          );
        }
      }
    }
    setBusy(false);
    if (error) {
      setErrorMsg(`Не удалось пригласить. ${humanError(error)}`);
      return;
    }
    setOrder({ ...order, fitting_invited: true });
  }

  /**
   * Мастер отменяет неудобное время: слот освобождается, клиенту приходит
   * «выберите другое время». Заодно следим, чтобы этому «другому времени»
   * было куда деться.
   */
  async function handleCancelFitting() {
    if (!order || !fitting || !session) return;
    setErrorMsg(null);
    setBusy(true);
    const { error } = await cancelBooking(fitting.id);
    if (!error) {
      await createNotification({
        userId: order.client_id,
        orderId: order.id,
        title: 'Примерка отменена',
        body: 'Мастер отменил время примерки — выберите другое удобное время.',
      });
      setFitting(null);
      const free = await getFreeSlots(session.user.id);
      if (free.length === 0) {
        setErrorMsg(
          'Добавьте свободные слоты в разделе «Слоты» — иначе клиент не сможет записаться заново.',
        );
      }
    }
    setBusy(false);
    if (error) setErrorMsg(`Не удалось отменить примерку. ${humanError(error)}`);
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Заявка' }} />
        <CardsSkeleton />
      </>
    );
  }

  if (!order) {
    return (
      <View style={styles.center}>
        <Stack.Screen options={{ title: 'Заявка' }} />
        <Text style={styles.empty}>Заявка не найдена</Text>
      </View>
    );
  }

  const clientName = order.client?.full_name ?? 'Клиент';
  const step = masterNextStep(order, { fitting: fitting ?? undefined, hasLabel: label != null });

  /**
   * Заявку сворачиваем, когда решение уже принято: после «в работе» мастер
   * заходит сюда за сметой и этапами, а описание с мерками прокручивает
   * мимо. До этого момента она и есть то, ради чего экран открыт.
   */
  const requestFolded = order.status === 'in_progress' || order.status === 'completed';

  /**
   * Содержимое заявки — одно на оба вида, свёрнутый и раскрытый. Раньше эти
   * два десятка строк стояли в файле дважды, и правка в одном месте молча
   * расходилась с другим.
   */
  const requestBody = (
    <>
      <Text style={styles.desc}>{order.description}</Text>
      <PhotoGallery urls={order.photo_urls} />
      <AttachmentList attachments={order.attachments} />
      <ClientMeasures measurements={measurements} />

      {/* Мерки по образцу — рядом с мерками тела: мастер смотрит их
          вместе и сам решает, по чему кроить */}
      {garments.map((g) => (
        <View key={g.id} style={styles.garment}>
          <Text style={styles.garmentTitle}>
            Мерки по вещи{g.title ? ` · ${g.title}` : ''}
          </Text>
          <Text style={styles.garmentBody}>
            {GARMENT_FIELDS[g.kind]
              .filter(({ key }) => g[key] != null)
              .map(({ key, label }) => `${label}: ${g[key]} см`)
              .join(' · ') || 'Заполнена только заметка'}
          </Text>
          {g.notes ? <Text style={styles.garmentNote}>{g.notes}</Text> : null}
        </View>
      ))}
      {/* «Прислана», а не «Заявка от»: со словом «вчера» предлог «от» не
          вяжется, а именно слово здесь и нужно — мастер решает по свежести */}
      <Text style={styles.date}>Прислана {formatPastDay(order.created_at)}</Text>
    </>
  );

  const working = order.status === 'accepted' || order.status === 'in_progress';
  const deadlinePast = working && isDeadlinePast(order.deadline);
  const priceState =
    order.price_accepted === true
      ? 'цена согласована'
      : order.price_accepted === false
        ? 'клиент отклонил цену'
        : 'ждём ответа клиента';

  return (
    // Рама на всю высоту: без неё прокрутка занимает ровно столько, сколько
    // в ней содержимого, и полоса с чатом уезжает вместе с ней
    <View style={styles.root}>
    <ScrollView contentContainerStyle={styles.page}>
      <Stack.Screen options={{ title: `Заказ №${order.number}` }} />

      {/* ——— кто и в каком состоянии ——— */}
      <View style={styles.head}>
        {/* Лицо клиента: заказ — это работа для человека, а экран начинался
            с одного имени серым по белому */}
        {/* Имя открывает карточку клиента — теперь страницей, а не окном.
            Сведения о клиенте когда-то лежали полосой прямо здесь: три
            ячейки с крупными числами во всю ширину. Читают их один раз, а
            висели они над каждым открытием заказа. Окно это вылечило, но
            вместило только факты, а мастеру нужно ещё и то, что между ними
            уже было, — для этого у окна нет ни места, ни прокрутки. */}
        <Pressable
          style={({ pressed }) => [styles.headWho, pressed && styles.headWhoPressed]}
          onPress={() =>
            router.push({
              pathname: '/(app)/master/client/[id]',
              params: { id: order.client_id, name: clientName },
            })
          }
          accessibilityRole="button"
          accessibilityLabel={`О клиенте: ${clientName}`}
        >
        {order.client?.avatar_url ? (
          <View style={styles.headFace}>
            <Image
              source={{ uri: order.client.avatar_url }}
              style={styles.headAvatar}
              contentFit="cover"
            />
            {/* «Здесь сейчас» — точкой на портрете: строкой ниже она висела
                сама по себе и спорила с галочкой у имени */}
            <OnlineDot presence={clientFacts.presence} size={46} />
          </View>
        ) : null}
        <View style={styles.headText}>
          {/* Галочка стоит у имени, а не строкой под ним: она про имя и
              читается тем же движением глаза. Стрелка следом — что за
              именем есть продолжение */}
          <View style={styles.nameRow}>
            <Text style={styles.clientName} numberOfLines={1}>
              {clientName}
            </Text>
            <VerifiedMark verified={!!clientFacts.card?.verified} />
            <ChevronRight size={16} color={P.faint} strokeWidth={2} />
          </View>

          {/* Город и «был в сети» — одной строкой: две отдельные строки
              мелким серым под именем читаются как список, хотя это одна
              мысль «кто и где» */}
          <View style={styles.metaRow}>
            {order.client?.city ? (
              <Text style={styles.clientMeta} numberOfLines={1}>
                {order.client.city}
              </Text>
            ) : null}
            {order.client?.city && clientFacts.presence ? (
              <Text style={styles.metaDot}>·</Text>
            ) : null}
            <PresenceText presence={clientFacts.presence} />
          </View>
        </View>
        </Pressable>
        <MoreMenu
          items={[
            reportStatus
              ? { label: REPORT_STATUS_LABEL[reportStatus], disabled: true, onPress: () => {} }
              : {
                  label: `Пожаловаться на ${clientName}`,
                  destructive: true,
                  onPress: () =>
                    router.push({
                      pathname: '/(app)/master/report/[orderId]',
                      params: {
                        orderId: order.id,
                        orderNumber: String(order.number),
                        peerId: order.client_id,
                        peerName: clientName,
                      },
                    }),
                },
          ]}
        />
      </View>

      <OrderStatusTracker status={order.status} />

      <View style={styles.stepRow}>
        <step.icon size={15} color={step.accent ? P.brand : P.faint} strokeWidth={1.8} />
        <Text style={[styles.stepText, step.accent && styles.stepAccent]}>{step.text}</Text>
      </View>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {/* Сколько заявка ждёт ответа. У мастера это не справка, а напоминание:
          клиент обычно пишет нескольким, и первый ответ забирает заказ */}
      {order.status === 'pending' && !order.responded_at ? (
        <OrderWaiting
          icon={Timer}
          text={formatWaiting(order.created_at)}
          note="клиент мог уйти к другому мастеру"
          warn={isWaitingTooLong(order.created_at)}
        />
      ) : null}

      {/* Заявка ушла не только ему. Скрывать это нечестно: он всё равно
          узнает, когда клиент выберет другого, — а зная сразу, ответит
          быстрее и назовёт честную цену */}
      {order.request_id && order.status === 'pending' ? (
        <View style={styles.rowLeft}>
          <Users size={13} color={P.faint} strokeWidth={2} />
          <Text style={styles.competition}>Клиент отправил эту заявку нескольким мастерам</Text>
        </View>
      ) : null}

      {/* ——— что просят ———
          Пока мастер решает, браться ли, блок раскрыт: по описанию, фото и
          меркам он и принимает решение, и прятать их за нажатием — значит
          заставлять открывать заявку, чтобы её прочитать.

          Как только заказ в работе, всё меняется: заявку мастер прочёл один
          раз, а заходит теперь за сметой и этапами — и месяц прокручивает
          мимо неё. С этого момента она сворачивается в строку. Не убрана:
          нажатие возвращает её целиком, вместе с мерками. */}
      {requestFolded ? (
        <CollapsibleRow
          icon={FileText}
          label="Заявка"
          value={order.description}
          open={requestOpen}
          onToggle={() => setRequestOpen((v) => !v)}
        >
          {requestBody}
        </CollapsibleRow>
      ) : (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Заявка</Text>
          {requestBody}
        </View>
      )}

      {order.status === 'pending' ? (
        <OrderActions
          declineLabel="Отклонить"
          acceptLabel={busy ? 'Сохраняем…' : 'Принять'}
          onDecline={() => handleStatus('declined')}
          onAccept={() => handleStatus('accepted')}
          busy={busy}
        />
      ) : null}

      {/* ——— деньги ———
          Цена больше не одно число: клиент видит, из чего она сложилась.
          Редактор открыт, пока сметы нет: назвать цифру и уйти — ровно то
          поведение, из-за которого потом спорят «почему так дорого».
          Своего заголовка «Цена» нет намеренно: у сметы есть собственный */}
      {working ? (
        <View style={styles.block}>
          {/* Редактор открыт сам только когда цены нет вовсе. У заказа с
              ценой одним числом он тоже стоял раскрытым: пустая строка
              «например: шерсть», бордовая «Отправить смету» — и строкой ниже
              та же цена «24 000 ₽ · ждём ответа». Две цены и две главные
              кнопки на экране, и непонятно, что клиент уже получил. Теперь
              там одна строка цены, а смета — по ссылке «расписать» */}
          {editingEstimate || (estimate.length === 0 && order.price == null) ? (
            <EstimateEditor
              orderId={order.id}
              items={estimate}
              currentPrice={order.price}
              onSaved={(total) => {
                // Смета — второй путь к цене: итог переносит в заказ база,
                // и клиенту это тоже надо сказать
                notifyPrice(total);
                setEditingEstimate(false);
                load();
              }}
              onCancel={
                estimate.length > 0 || order.price != null ? () => setEditingEstimate(false) : undefined
              }
            />
          ) : estimate.length > 0 ? (
            <View style={styles.estimateBox}>
              <EstimateView items={estimate} />
              <View style={styles.compactRow}>
                <Text style={styles.compactText}>{priceState}</Text>
                <Pressable onPress={() => setEditingEstimate(true)}>
                  <Text style={styles.linkText}>изменить смету</Text>
                </Pressable>
              </View>

              {/* Свои же объяснения — тем же списком, что видит клиент:
                  разговор о деньгах должен выглядеть одинаково с обеих
                  сторон, иначе спорить будут ещё и о том, кто что видел */}
              <PriceHistory changes={priceChanges} />
            </View>
          ) : null}

          {/* Старая цена одним числом: остаётся у заказов, где смету ещё
              не составляли — переписывать их задним числом нельзя */}
          {estimate.length === 0 && order.price != null && !editingEstimate ? (
            editingPrice ? (
              <View style={styles.priceRow}>
                <TextInput
                  style={styles.priceInput}
                  placeholder="Цена, ₽"
                  placeholderTextColor={P.faint}
                  keyboardType="number-pad"
                  value={priceDraft}
                  onChangeText={setPriceDraft}
                  returnKeyType="done"
                  onSubmitEditing={handleSavePrice}
                />
                <Pressable
                  style={[styles.priceSaveBtn, busy && styles.disabled]}
                  onPress={handleSavePrice}
                  disabled={busy}
                >
                  <Text style={styles.priceSaveText}>Сохранить</Text>
                </Pressable>
              </View>
            ) : (
              <View style={styles.compactRow}>
                <Text style={styles.compactText}>
                  {order.price.toLocaleString('ru-RU')} ₽ · {priceState}
                </Text>
                <View style={styles.compactLinks}>
                  <Pressable
                    onPress={() => {
                      setPriceDraft(String(order.price));
                      setEditingPrice(true);
                    }}
                  >
                    <Text style={styles.linkText}>изменить</Text>
                  </Pressable>
                  <Pressable onPress={() => setEditingEstimate(true)}>
                    <Text style={styles.linkText}>расписать</Text>
                  </Pressable>
                </View>
              </View>
            )
          ) : null}
        </View>
      ) : estimate.length ? (
        <View style={styles.block}>
          <EstimateView items={estimate} />
        </View>
      ) : null}

      {/* ——— ткань ——— */}
      {working ? (
        <View style={styles.block}>
          <FabricBuyerRow
            orderId={order.id}
            buyer={order.fabric_buyer}
            viewer="master"
            onChange={(next) => setOrder({ ...order, fabric_buyer: next })}
          />
          {/* Расчёт подтверждаем, только когда ткань покупает клиент: если её
              берёт мастер, считать ему нечего */}
          {fabric && order.fabric_buyer === 'client' ? (
            <FabricConfirm estimate={fabric} onDone={setFabric} />
          ) : null}
        </View>
      ) : null}

      {/* ——— заказ принят, но ещё не в работе ——— */}
      {order.status === 'accepted' ? (
        <View style={styles.block}>
          {order.price_accepted === true ? (
            <Pressable
              style={[styles.workBtn, busy && styles.disabled]}
              onPress={() => handleStatus('in_progress')}
              disabled={busy}
            >
              <Text style={styles.workText}>{busy ? 'Сохраняем…' : 'Взять в работу'}</Text>
            </Pressable>
          ) : (
            <Text style={styles.hint}>Согласуйте цену с клиентом, чтобы взять заказ в работу</Text>
          )}
        </View>
      ) : null}

      {/* ——— работа ——— */}
      {order.status === 'in_progress' ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Работа</Text>

          {/* Срок */}
          {order.deadline && !editingDeadline ? (
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                {/* Прошедший срок — предупреждающим цветом и словами «срок
                    прошёл»: «Готово до 20 сентября» спустя неделю после этого
                    числа читалось как план, а главная мастера рядом уже
                    писала «срок прошёл» */}
                <Calendar size={16} color={deadlinePast ? P.warning : P.muted} />
                <Text style={[styles.infoText, deadlinePast && styles.infoWarn]}>
                  {deadlinePast
                    ? `Срок прошёл ${formatDeadline(order.deadline)}`
                    : `Готово ${deadlineWhen(order.deadline)}`}
                </Text>
              </View>
              <Pressable onPress={() => setEditingDeadline(true)}>
                <Text style={styles.linkText}>{deadlinePast ? 'перенести' : 'изменить'}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.deadlineEdit}>
              <Text style={styles.deadlineHint}>Когда будет готово?</Text>
              <DeadlinePicker
                value={deadlinePick ?? (order.deadline ? parseDay(order.deadline) : null)}
                onChange={setDeadlinePick}
              />
              <Pressable
                style={[styles.workBtn, busy && styles.disabled]}
                onPress={handleSaveDeadline}
                disabled={busy}
              >
                <Text style={styles.workText}>
                  {order.deadline ? 'Перенести срок' : 'Сохранить срок'}
                </Text>
              </Pressable>
            </View>
          )}

          {/* Примерка */}
          {fitting ? (
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <CalendarCheck size={16} color={P.muted} />
                <Text style={styles.infoText}>Примерка: {formatSlot(fitting.starts_at)}</Text>
              </View>
              <Pressable onPress={handleCancelFitting} disabled={busy}>
                <Text style={styles.cancelLink}>отменить</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.infoRow}>
              <View style={styles.infoLeft}>
                <CalendarCheck size={16} color={P.muted} />
                <Text style={styles.infoText}>Примерка</Text>
              </View>
              {order.fitting_invited ? (
                <Text style={styles.mutedNote}>Приглашение отправлено</Text>
              ) : (
                <Pressable onPress={handleInviteFitting} disabled={busy}>
                  <Text style={styles.linkText}>пригласить</Text>
                </Pressable>
              )}
            </View>
          )}

          {/* Этапы отмечаем, только пока заказ в работе: до начала отмечать
              нечего, после сдачи — поздно */}
          <StageMarker
            orderId={order.id}
            rows={stages}
            onChanged={(stage) => {
              load();
              // Уже позвали или клиент уже записан — спрашивать не о чем
              if (stage === 'fitting' && !order.fitting_invited && !fitting) setAskInvite(true);
            }}
          />

          <Pressable
            style={[styles.completeBtn, busy && styles.disabled]}
            onPress={() => setConfirmComplete(true)}
            disabled={busy}
          >
            <Text style={styles.completeText}>{busy ? 'Сохраняем…' : 'Заказ выполнен'}</Text>
          </Pressable>
        </View>
      ) : null}

      {/* ——— готовая вещь ———
          Бирка — только по сданному заказу: до сдачи описывать готовую вещь
          нечего */}
      {order.status === 'completed' && session ? (
        <View style={styles.block}>
          <Text style={styles.blockLabel}>Готовая вещь</Text>
          <ItemLabelMaster
            orderId={order.id}
            masterId={session.user.id}
            defaultTitle={firstLine(order.description)}
            passport={label}
            onSaved={setLabel}
          />
        </View>
      ) : null}

      {/* ——— выход из заказа ———
          Пока заказ жив: без этого мастер, у которого пропал клиент,
          оставался с вечно висящим заказом. Чат уехал в полосу внизу —
          за ним приходят чаще всего, и он не должен быть в конце
          прокрутки наравне с отказом */}
      <View style={styles.bottom}>
        {working ? (
          <Pressable
            style={[styles.giveUpBtn, styles.rowBtn]}
            onPress={() => setConfirmGiveUp(true)}
            disabled={busy}
          >
            <Text style={styles.giveUpText}>Отказаться от заказа</Text>
          </Pressable>
        ) : null}
      </View>

      {/* «Можно мерить» — это ещё не приглашение: пока мастер не откроет
          запись, клиент видит этап и не понимает, что делать дальше */}
      <ConfirmDialog
        visible={askInvite}
        title="Позвать клиента на примерку?"
        message="Вы отметили, что вещь можно мерить. Клиент увидит приглашение и выберет время из ваших свободных окон."
        confirmLabel="Позвать"
        cancelLabel="Пока нет"
        onConfirm={() => {
          setAskInvite(false);
          handleInviteFitting();
        }}
        onCancel={() => setAskInvite(false)}
      />

      <ConfirmDialog
        visible={confirmComplete}
        title={`Сдать заказ №${order.number}?`}
        message={
          order.price != null && order.price_accepted !== true
            ? 'Клиент ещё не подтвердил цену. Лучше договориться о ней до сдачи: после сдачи заказ закрывается, и вернуть его в работу нельзя.'
            : 'Клиент получит уведомление, что вещь готова, и сможет оставить отзыв. Вернуть заказ в работу будет нельзя.'
        }
        confirmLabel="Сдать заказ"
        cancelLabel="Пока нет"
        onConfirm={() => {
          setConfirmComplete(false);
          void handleStatus('completed');
        }}
        onCancel={() => setConfirmComplete(false)}
      />

      <ConfirmDialog
        visible={confirmGiveUp}
        title="Отказаться от заказа?"
        message={`Заказ №${order.number} будет отменён, клиент получит уведомление. Отменить это нельзя.`}
        confirmLabel="Отказаться"
        cancelLabel="Продолжить работу"
        destructive
        onConfirm={handleGiveUp}
        onCancel={() => setConfirmGiveUp(false)}
      />

      <PriceReasonDialog
        visible={priceNeedingReason != null}
        oldPrice={order.price}
        newPrice={priceNeedingReason ?? 0}
        busy={busy}
        onCancel={() => setPriceNeedingReason(null)}
        onSubmit={(reason, comment) => {
          if (priceNeedingReason != null) void savePrice(priceNeedingReason, reason, comment);
        }}
      />

    </ScrollView>

    {/* Чат всегда под пальцем: за ним на этот экран заходят чаще всего —
        спросить про мерки, про ткань, про срок. Та же полоса, что у
        клиента, чтобы обе стороны видели одно и то же устройство */}
    <View style={styles.dockBand}>
      <View style={[styles.dock, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}>
        <Pressable
          style={({ pressed }) => [styles.dockBtn, pressed && styles.dockPressed]}
          onPress={() =>
            router.push({
              pathname: '/(app)/master/chat/[orderId]',
              params: { orderId: order.id, peerName: clientName },
            })
          }
        >
          <MessageSquare size={16} color={P.ink} strokeWidth={2} />
          <Text style={styles.dockText}>
            Перейти в чат{unread > 0 ? ` · ${unread}` : ''}
          </Text>
        </Pressable>
      </View>
    </View>
    </View>
  );
}

const useOwn = makeStyles(({ P, T }) => ({
  root: { flex: 1, backgroundColor: P.bg },

  // ——— липкая полоса с чатом ———
  dockBand: { borderTopWidth: 1, borderTopColor: P.line, backgroundColor: P.bgSoft },
  dock: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingTop: Space.md,
  },
  dockBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    borderRadius: Radius.md,
    /**
     * Белая с рамкой, а не бордовая.
     *
     * У мастера на этом экране всегда есть своё главное действие — принять
     * заявку, отправить смету, отметить этап, назначить срок, — и бордовая
     * полоса чата внизу спорила с ним: на экране горели две бордовые кнопки,
     * а бордо у нас одно на экран. Переписка важна, но это не шаг заказа.
     */
    backgroundColor: P.bg,
    borderWidth: 1,
    borderColor: P.line,
  },
  dockPressed: { backgroundColor: P.bgSoft },
  dockText: { ...T.button, fontSize: 14.5, color: P.ink },
  page: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingBottom: Space.xxl,
    gap: Space.lg,
  },

  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  // Нажимаемая часть шапки: имя, лицо и подпись под ними. Меню (⋮) сюда не
  // входит — у него своё действие
  headWho: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: Space.md },
  headWhoPressed: { opacity: 0.6 },
  headFace: { position: 'relative' },
  headAvatar: { width: 46, height: 46, borderRadius: 23, backgroundColor: P.lineSoft },
  headText: { flex: 1, flexShrink: 1 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 2 },
  clientName: { ...T.h2, flexShrink: 1 },
  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 1, marginTop: 1 },
  clientMeta: { ...T.meta, fontSize: 13, flexShrink: 1 },
  metaDot: { ...T.meta, fontSize: 13, color: P.faint },

  stepRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  stepText: { ...T.meta, flex: 1, lineHeight: 19 },
  stepAccent: { color: P.ink, fontFamily: FontFamily.medium },

  /**
   * Разделы экрана — блоки, разделённые линией-волосинкой сверху. Рамка
   * вокруг каждого превратила бы экран в стопку коробок.
   */
  block: {
    gap: Space.md,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.lg,
  },
  blockLabel: T.label,
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  desc: T.body,
  // Мерки образца — отдельной плашкой: их легко спутать с мерками тела,
  // а разница в них принципиальная (в вещи уже заложена свобода облегания)
  garment: {
    gap: 2,
    padding: Space.md,
    borderRadius: Radius.lg,
    backgroundColor: P.bgSoft,
    borderWidth: 1,
    borderColor: P.line,
  },
  garmentTitle: { ...T.label, fontSize: 10.5 },
  garmentBody: { ...T.body, fontSize: 14, lineHeight: 20 },
  garmentNote: { ...T.meta, fontSize: 13, lineHeight: 19, marginTop: 2 },

  date: { ...T.meta, fontSize: 12, color: P.faint },
  competition: { ...T.meta, fontSize: 12.5, flex: 1 },
  linkText: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium, paddingVertical: Space.sm },
  hint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  mutedNote: { ...T.meta, fontSize: 12.5, color: P.faint },

  estimateBox: { gap: Space.xs },
  compactLinks: { flexDirection: 'row', gap: Space.md },
  compactRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
  },
  compactText: { ...T.meta, fontSize: 14, color: P.ink, flexShrink: 1 },

  priceRow: { flexDirection: 'row', gap: Space.sm },
  priceInput: {
    flex: 1,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    color: P.ink,
    fontFamily: FontFamily.regular,
  },
  priceSaveBtn: {
    paddingHorizontal: Space.lg,
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  priceSaveText: { ...T.meta, fontSize: 14, color: P.onBrand, fontFamily: FontFamily.semibold },

  infoRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.xs,
    gap: Space.sm,
  },
  infoLeft: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2, flexShrink: 1 },
  infoText: { ...T.meta, fontSize: 14, color: P.ink, flexShrink: 1 },
  infoWarn: { color: P.warning },
  cancelLink: {
    ...T.meta,
    fontFamily: FontFamily.semibold,
    color: P.danger,
    textDecorationLine: 'underline',
    paddingVertical: Space.sm,
  },
  deadlineEdit: { gap: Space.sm },
  deadlineHint: { ...T.meta, fontSize: 12.5 },

  workBtn: {
    paddingVertical: Space.md + 1,
    alignItems: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  workText: { ...T.button, color: P.onBrand },
  // «Готово» остаётся зелёной: это не бренд, а успех — и она одна такая
  completeBtn: {
    paddingVertical: Space.md + 1,
    alignItems: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.success,
  },
  completeText: { ...T.button, color: P.bg },
  ghostBtn: {
    paddingVertical: Space.md - 1,
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  ghostText: { ...T.meta, color: P.ink, fontFamily: FontFamily.semibold, fontSize: 14 },
  giveUpBtn: {
    paddingVertical: Space.md - 1,
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  giveUpText: { ...T.meta, color: P.danger, fontFamily: FontFamily.semibold, fontSize: 14 },
  bottom: {
    flexDirection: 'row',
    gap: Space.sm,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.lg,
  },
  rowBtn: { flex: 1 },
  disabled: { opacity: 0.5 },
}));

function useStyles() {
  return { ...useOrderCardStyles(), ...useOwn() };
}
