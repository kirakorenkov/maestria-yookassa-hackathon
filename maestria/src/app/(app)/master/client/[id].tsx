import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import {
  BadgeCheck,
  Clock,
  MessageSquare,
  Ruler,
  ShieldQuestion,
  Shirt,
  Star,
  StickyNote,
} from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { MoreMenu } from '@/components/more-menu';
import { OrderPhoto } from '@/components/order-photo';
import { useScreenFrame } from '@/components/screen-width';
import { CardsSkeleton } from '@/components/skeletons';
import { StatusBadge } from '@/components/status-badge';
import {
  ControlHeight,
  FontFamily,
  Radius,
  Space,
  WideScreen,
} from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getOrCreateDirectChat } from '@/features/chat/direct';
import { getMasterBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { getMeasurementsFor } from '@/features/measurements/measurements';
import { MEASUREMENT_FIELDS, type Measurements } from '@/features/measurements/types';
import { itemLabel } from '@/features/orders/item-label';
import { getSharedOrders } from '@/features/orders/orders';
import { getStagesFor, ORDER_STAGES, type OrderStageRow } from '@/features/orders/stages';
import { deadlineWhen } from '@/features/orders/status';
import { type Order } from '@/features/orders/types';
import { formatMemberSince, trustNote } from '@/features/profile/client-card';
import { getClientNote, notesAvailable, saveClientNote } from '@/features/profile/client-notes';
import { useClientFacts } from '@/features/profile/ClientFacts';
import { isOnline } from '@/features/profile/presence';
import { getProfile } from '@/features/profile/profile';
import { type Profile } from '@/features/profile/types';
import { InitialsAvatar } from '@/components/initials-avatar';
import { getMasterReviews, type ReviewWithAuthor } from '@/features/reviews/reviews';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { formatPastDay, formatWhen } from '@/lib/dates';
import { webHit } from '@/lib/press';

/** Мерки, которые мастер смотрит первыми: по ним он прикидывает раскрой. */
const KEY_MEASURES = ['height', 'chest', 'waist', 'hips'] as const;

/** Короткие подписи для карточки: «Обхват груди» в ячейку 2×2 не влезает. */
const SHORT_LABEL: Record<string, string> = {
  height: 'Рост',
  chest: 'Грудь',
  waist: 'Талия',
  hips: 'Бёдра',
  shoulder_width: 'Плечи',
  arm_length: 'Рука',
  leg_length: 'Нога',
  neck: 'Шея',
};

/**
 * Карточка клиента — экран, на котором мастер решает «браться ли».
 *
 * Решение стоит наверху и целиком: имя человека крупно, рядом — подтверждён
 * он или нет, справа — единственное действие («Написать»), под ними четыре
 * числа, которые и составляют ответ. Раньше экран начинался с трёх серых
 * строк «подпись — значение», набранных тем же кеглем, что подписи полей:
 * карточка человека начиналась не с человека.
 *
 * Ниже — то, что превращает незнакомца в знакомого: заказы с этапами, мерки,
 * личная заметка мастера и ближайшая примерка.
 *
 * Своих данных о клиенте экран не открывает ни на грамм больше прежнего:
 * общие заказы — это заказы САМОГО мастера, мерки отдаёт база только тому,
 * с кем у клиента есть живой заказ (MEASUREMENTS_FOR_MASTER.sql), отзывы
 * публичны. У кого ещё человек шился — по-прежнему не наше дело.
 *
 * Про пустоту. Каждый блок этого экрана может не иметь данных, и ни один из
 * них не оставляет после себя дыру: нет мерок — карточка говорит об этом и
 * предлагает спросить; нет примерки — карточки нет; нет ни мерок, ни
 * заметки, ни примерки — правая колонка не рисуется вовсе, а заказы
 * занимают всю ширину. Половины пустого экрана не бывает ни при каком
 * наборе данных.
 */
export default function MasterClientScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  const { id, name } = useLocalSearchParams<{ id: string; name?: string }>();
  useScreenFrame(styles.page);

  const [profile, setProfile] = useState<Profile | null>(null);
  const [orders, setOrders] = useState<Order[]>([]);
  const [reviews, setReviews] = useState<ReviewWithAuthor[]>([]);
  const [stages, setStages] = useState<Record<string, OrderStageRow[]>>({});
  const [measures, setMeasures] = useState<Measurements | null>(null);
  const [fitting, setFitting] = useState<{ at: Date; orderId: string } | null>(null);
  const [loading, setLoading] = useState(true);
  const [writing, setWriting] = useState(false);

  /** Все мерки развёрнуты — вместо перехода на отдельный экран. */
  const [allMeasures, setAllMeasures] = useState(false);

  const { card, presence } = useClientFacts(id);

  // ——— личная заметка ———
  const [noteReady, setNoteReady] = useState(false);
  const [note, setNote] = useState('');
  const [editingNote, setEditingNote] = useState(false);
  const [noteSaving, setNoteSaving] = useState(false);
  const savedNote = useRef('');

  useEffect(() => {
    if (!session || !id) return;
    let alive = true;
    const masterId = session.user.id;

    Promise.all([
      getProfile(id),
      getSharedOrders(id, masterId),
      getMasterReviews(masterId),
      getMasterBookings(masterId),
      getMeasurementsFor([id]),
    ])
      .then(async ([p, ord, revs, bookings, measured]) => {
        if (!alive) return;
        setProfile(p);
        setOrders(ord);
        // Из всех отзывов о мастере оставляем написанные этим клиентом:
        // отдельного запроса ради этого не делаем — отзывы о себе мастер
        // и так грузит на своих экранах, а список их короткий
        setReviews(revs.filter((r) => r.client_id === id));
        setMeasures(measured[id] ?? null);

        // Ближайшая примерка — только по общим заказам и только будущая:
        // прошедшая ничего не подсказывает, а место занимает
        const mine = new Set(ord.map((o) => o.id));
        const next = Object.entries(bookings)
          .filter(([orderId]) => mine.has(orderId))
          .map(([orderId, slot]) => ({ orderId, at: new Date((slot as FittingSlot).starts_at) }))
          .filter((f) => f.at.getTime() > Date.now())
          .sort((a, b) => a.at.getTime() - b.at.getTime())[0];
        setFitting(next ?? null);

        if (ord.length > 0) {
          const rows = await getStagesFor(ord.map((o) => o.id));
          if (alive) setStages(rows);
        }
        if (alive) setLoading(false);
      })
      .catch(() => {
        if (alive) setLoading(false);
      });

    return () => {
      alive = false;
    };
  }, [session, id]);

  useEffect(() => {
    if (!session || !id) return;
    let alive = true;

    // Пока SQL заметок не применён, карточки заметки не будет вовсе —
    // это честнее пустого поля, которое молча не сохраняет
    notesAvailable().then(async (ok) => {
      if (!alive || !ok) return;
      const text = (await getClientNote(session.user.id, id)) ?? '';
      if (!alive) return;
      savedNote.current = text;
      setNote(text);
      setNoteReady(true);
    });

    return () => {
      alive = false;
    };
  }, [session, id]);

  const fullName = profile?.full_name ?? (typeof name === 'string' ? name : 'Клиент');
  const done = orders.filter((o) => o.status === 'completed').length;
  const working = orders.filter((o) => o.status === 'accepted' || o.status === 'in_progress').length;
  const trust = card ? trustNote(card) : null;

  async function handleWrite() {
    if (!session || !id || writing) return;
    setWriting(true);
    const { chat } = await getOrCreateDirectChat(id, session.user.id);
    setWriting(false);
    if (!chat) return;
    router.push({
      pathname: '/(app)/master/chat/direct/[chatId]',
      params: { chatId: chat.id, peerName: fullName },
    });
  }

  async function handleNoteBlur() {
    setEditingNote(false);
    if (!session || !id || note === savedNote.current) return;
    setNoteSaving(true);
    const { error } = await saveClientNote(session.user.id, id, note);
    setNoteSaving(false);
    if (!error) savedNote.current = note;
  }

  if (loading) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Stack.Screen options={{ title: 'Клиент' }} />
        <CardsSkeleton count={2} />
      </ScrollView>
    );
  }

  /* ——— числа: только те, под которыми есть данные ——— */
  const numbers: { label: string; value: string; tail?: string; quiet?: boolean; word?: boolean }[] = [];
  if (card) {
    // «На площадке» и «из них доведено»: это заказы у всех мастеров, а не
    // у вас. С прежними «Всего заказов / Довёл до конца» рядом с «Доведено
    // до конца: 1 из 5» в списке ниже казалось, что одно число написано
    // дважды и по-разному
    numbers.push({ label: 'Заказов на площадке', value: String(card.totalOrders) });
    numbers.push(
      card.completedOrders > 0
        ? { label: 'Из них доведено', value: String(card.completedOrders) }
        : { label: 'Из них доведено', value: 'ни одного', quiet: true },
    );
  }
  numbers.push({
    label: 'С вами',
    value: String(orders.length),
    // Хвост говорит не то же, что число: сколько из этих заказов идёт
    // прямо сейчас. Когда не идёт ни один — просто склоняем слово
    tail: working > 0 ? `${working} в работе` : plural(orders.length),
  });
  if (card) {
    // Подпись держит предлог, значение — только время: «НА ПЛОЩАДКЕ С /
    // сентября 2026». Без предлога значение читается как обрывок
    numbers.push({
      label: 'На площадке с',
      value: formatMemberSince(card.memberSince).replace(/^с /, ''),
      // Не число: цифровой кегль 26 разрывал «сентября 2026» на телефоне
      word: true,
    });
  }

  const measureCard = measures ? (
    <MeasuresCard
      key="measures"
      measures={measures}
      all={allMeasures}
      onToggle={() => setAllMeasures((v) => !v)}
    />
  ) : (
    <View key="measures" style={styles.card}>
      <View style={styles.cardHead}>
        <Ruler size={14} color={P.faint} strokeWidth={1.8} />
        <Text style={styles.label}>Мерки клиента</Text>
      </View>
      {/* Пусто — не пустая сетка, а объяснение и выход из положения:
          мерки может прислать только сам человек, и попросить их проще
          прямо из переписки */}
      <Text style={styles.empty}>
        Мерки не заполнены. Без них цену придётся называть на глаз.
      </Text>
      <Pressable
        style={({ pressed }) => [styles.ghostBtn, pressed && styles.pressed]}
        onPress={handleWrite}
      >
        <Text style={styles.ghostText}>Попросить в чате</Text>
      </Pressable>
    </View>
  );

  const noteCard = noteReady ? (
    <View key="note" style={styles.card}>
      <View style={styles.cardHead}>
        <StickyNote size={14} color={P.faint} strokeWidth={1.8} />
        <Text style={styles.label}>Заметка · видите только вы</Text>
      </View>

      {editingNote ? (
        <TextInput
          style={styles.noteInput}
          value={note}
          onChangeText={setNote}
          onBlur={handleNoteBlur}
          multiline
          autoFocus
          placeholder="Например: не звонить до 11:00, пишет в чат"
          placeholderTextColor={P.faint}
        />
      ) : (
        <Pressable
          style={({ pressed }) => [styles.noteBox, pressed && styles.pressed]}
          onPress={() => setEditingNote(true)}
        >
          <Text style={note ? styles.noteText : styles.noteEmpty}>
            {note || 'Пока пусто. Сюда удобно записать то, что не помещается в заказ.'}
          </Text>
        </Pressable>
      )}

      <Text style={styles.noteHint}>
        {noteSaving ? 'Сохраняем…' : editingNote ? 'Сохранится, когда закончите' : 'Нажмите, чтобы дописать'}
      </Text>
    </View>
  ) : null;

  const fittingCard = fitting ? (
    <View key="fitting" style={[styles.card, styles.sandCard]}>
      <Text style={styles.label}>Ближайшая примерка</Text>
      <View style={styles.fittingRow}>
        <Clock size={18} color={P.ink} strokeWidth={1.8} />
        <Text style={styles.fittingWhen}>{capitalize(formatWhen(fitting.at))}</Text>
      </View>
      <View style={styles.fittingActions}>
        <Pressable
          style={({ pressed }) => [styles.ghostBtn, styles.grow, pressed && styles.pressed]}
          onPress={() =>
            router.push({
              pathname: '/(app)/master/order-details/[orderId]',
              params: { orderId: fitting.orderId },
            })
          }
        >
          <Text style={styles.ghostText}>Открыть заказ</Text>
        </Pressable>
        <Pressable
          style={({ pressed }) => [styles.ghostBtn, styles.grow, pressed && styles.pressed]}
          onPress={() => router.push('/(app)/master/slots')}
        >
          <Text style={styles.ghostText}>Мои окна</Text>
        </Pressable>
      </View>
    </View>
  ) : null;

  const sideCards = [measureCard, noteCard, fittingCard].filter(Boolean);

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.page,
          !wide && { paddingBottom: ControlHeight + Space.xl + insets.bottom },
        ]}
      >
        <Stack.Screen options={{ title: 'Клиент' }} />

        {/* ——— шапка: кто это, чем отвечает, что с ним делать ——— */}
        <View style={styles.head}>
          <View style={[styles.who, !wide && styles.whoNarrow]}>
            <View style={styles.face}>
              <InitialsAvatar url={profile?.avatar_url} name={fullName} size={wide ? 64 : 52} />
              {isOnline(presence) ? <View style={styles.onlineDot} /> : null}
            </View>

            <View style={styles.whoText}>
              <View style={styles.nameRow}>
                <Text style={[styles.name, !wide && styles.nameNarrow]} numberOfLines={1}>
                  {fullName}
                </Text>
                {trust ? <TrustPill verified={trust.verified} /> : null}
              </View>
              <Text style={styles.meta} numberOfLines={2}>
                {[
                  profile?.city,
                  isOnline(presence) ? 'в сети' : null,
                  // «На площадке с …» — в числах ниже; здесь оно стояло
                  // второй раз, строкой выше той же ячейки
                ]
                  .filter(Boolean)
                  .join(' · ')}
              </Text>
            </View>

            {/* Единственное бордовое пятно экрана — и оно же единственное
                действие: всё остальное здесь читают, а не нажимают */}
            {wide ? (
              <View style={styles.headActions}>
                <Pressable
                  style={({ pressed }) => [
                    styles.writeBtn,
                    pressed && styles.writePressed,
                    writing && styles.busy,
                  ]}
                  onPress={handleWrite}
                  disabled={writing}
                >
                  <MessageSquare size={16} color={P.onBrand} strokeWidth={1.9} />
                  <Text style={styles.writeText}>Написать</Text>
                </Pressable>
                {orders.length > 0 ? <ClientMenu clientId={id} name={fullName} orders={orders} /> : null}
              </View>
            ) : null}
          </View>

          {numbers.length > 1 ? (
            <View style={[styles.numbers, !wide && styles.numbersNarrow]}>
              {numbers.map((n, i) => (
                <View
                  key={n.label}
                  style={[
                    styles.numberCell,
                    wide && styles.numberCellWide,
                    // Нечётная последняя ячейка занимает строку целиком:
                    // половина строки, оставленная пустой, читается как сбой
                    !wide && numbers.length % 2 === 1 && i === numbers.length - 1 && styles.numberFull,
                    i > 0 && styles.numberDivider,
                  ]}
                >
                  <Text style={styles.numberLabel}>{n.label.toUpperCase()}</Text>
                  <View style={styles.numberValueRow}>
                    <Text
                      style={[
                        styles.numberValue,
                        !wide && styles.numberValueNarrow,
                        n.word && styles.numberWord,
                        n.quiet && styles.numberQuiet,
                      ]}
                      numberOfLines={1}
                    >
                      {n.value}
                    </Text>
                    {n.tail ? <Text style={styles.numberTail}>{n.tail}</Text> : null}
                  </View>
                </View>
              ))}
            </View>
          ) : null}

          {/* Зона доверия — только когда подтверждения нет. Когда есть,
              об этом уже сказала плашка у имени, и повторять нечего */}
          {trust && !trust.verified ? (
            <View style={styles.trustZone}>
              <ShieldQuestion size={17} color={P.faint} strokeWidth={1.8} />
              <View style={styles.trustText}>
                <Text style={styles.trustTitle}>{trust.title}</Text>
                <Text style={styles.trustNote}>{trust.note}</Text>
              </View>
              {wide ? (
                <Text style={styles.trustAside}>Это не отказ — просто новый человек</Text>
              ) : null}
            </View>
          ) : null}
        </View>

        {/* ——— две колонки; когда справа нечего показать, заказы занимают
            всю ширину: пустая половина экрана хуже узкой колонки ——— */}
        <View style={[styles.cols, wide && sideCards.length > 0 && styles.colsWide]}>
          <View style={styles.mainCol}>
            <View style={styles.card}>
              <View style={styles.ordersHead}>
                <Text style={styles.label}>
                  {orders.length > 0 ? `Ваши заказы · ${orders.length}` : 'Ваши заказы'}
                </Text>
                {done > 0 ? (
                  <Text style={styles.ordersSum}>
                    {done === orders.length
                      ? done === 1
                        ? 'Заказ доведён до конца'
                        : 'Все доведены до конца'
                      : `Доведено до конца: ${done} из ${orders.length}`}
                  </Text>
                ) : null}
              </View>

              {orders.length === 0 ? (
                <Text style={styles.empty}>
                  Вы ещё не работали вместе — это первая заявка от него.
                </Text>
              ) : (
                orders.map((o) => (
                  <OrderRow
                    key={o.id}
                    order={o}
                    stages={stages[o.id] ?? []}
                    review={reviews.find((r) => r.order_id === o.id) ?? null}
                    fittingAt={fitting?.orderId === o.id ? fitting.at : null}
                    onPress={() =>
                      router.push({
                        pathname: '/(app)/master/order-details/[orderId]',
                        params: { orderId: o.id },
                      })
                    }
                  />
                ))
              )}
            </View>
          </View>

          {sideCards.length > 0 ? (
            <View style={[styles.sideCol, wide && styles.sideColWide]}>{sideCards}</View>
          ) : null}
        </View>
      </ScrollView>

      {/* На телефоне действие живёт полосой внизу: до шапки, где оно стоит
          на мониторе, там надо возвращаться прокруткой */}
      {!wide ? (
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
          <Pressable
            style={({ pressed }) => [
              styles.writeBtn,
              styles.grow,
              pressed && styles.writePressed,
              writing && styles.busy,
            ]}
            onPress={handleWrite}
            disabled={writing}
          >
            <MessageSquare size={16} color={P.onBrand} strokeWidth={1.9} />
            <Text style={styles.writeText}>Написать</Text>
          </Pressable>
          {orders.length > 0 ? <ClientMenu clientId={id} name={fullName} orders={orders} /> : null}
        </View>
      ) : null}
    </View>
  );
}

/** «3 заказа» — хвост у числа общих заказов, когда в работе ничего нет. */
function plural(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (n === 0) return 'пока ни одного';
  if (mod10 === 1 && mod100 !== 11) return 'заказ';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'заказа';
  return 'заказов';
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/**
 * Плашка доверия у имени.
 *
 * Тем же цветом, каким в проекте говорят «сделано» и «ждёт»: зелёный —
 * подтверждён, янтарный — пока нет. Красного здесь быть не может: человек
 * без подтверждения ничего не нарушил, он просто новый.
 */
function TrustPill({ verified }: { verified: boolean }) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={[styles.pill, verified ? styles.pillOk : styles.pillWait]}>
      {verified ? (
        <BadgeCheck size={12} color={P.accentGreen} strokeWidth={2.2} />
      ) : (
        <ShieldQuestion size={12} color={P.accentAmber} strokeWidth={2.2} />
      )}
      <Text style={[styles.pillText, verified ? styles.pillTextOk : styles.pillTextWait]}>
        {verified ? 'профиль подтверждён' : 'без подтверждения'}
      </Text>
    </View>
  );
}

/** Меню карточки: то немногое, что можно сделать помимо «написать». */
function ClientMenu({
  clientId,
  name,
  orders,
}: {
  clientId: string;
  name: string;
  orders: Order[];
}) {
  const router = useRouter();
  // Жалоба всегда о конкретном заказе — берём самый свежий общий
  const latest = orders[0];

  return (
    <MoreMenu
      items={[
        {
          label: `Пожаловаться на ${name}`,
          destructive: true,
          onPress: () =>
            router.push({
              pathname: '/(app)/master/report/[orderId]',
              params: {
                orderId: latest.id,
                orderNumber: String(latest.number),
                peerId: clientId,
                peerName: name,
              },
            }),
        },
      ]}
    />
  );
}

/**
 * Строка заказа: вещь, цена, состояние и то, на каком он этапе.
 *
 * Этапы здесь не украшение: «в работе» ничего не говорит о том, сколько
 * осталось, а «Этап 3 из 5 — раскрой» говорит. У сданного заказа этапов
 * нет — там на их месте отзыв, потому что это и есть итог работы.
 */
function OrderRow({
  order,
  stages,
  review,
  fittingAt,
  onPress,
}: {
  order: Order;
  stages: OrderStageRow[];
  review: ReviewWithAuthor | null;
  fittingAt: Date | null;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const cover = order.photo_urls?.[0];
  const done = order.status === 'completed';

  // Пройденные этапы считаем по списку, а не по числу отметок: мастер мог
  // отметить один этап дважды или пропустить — полоса должна показывать
  // «докуда дошли», а не «сколько раз нажали»
  const marked = new Set(stages.map((s) => s.stage));
  const passed = ORDER_STAGES.filter((s) => marked.has(s.key)).length;
  const last = [...ORDER_STAGES].reverse().find((s) => marked.has(s.key));

  return (
    <Pressable style={({ pressed }) => [styles.order, pressed && styles.pressed]} onPress={onPress}>
      <View style={styles.orderPhoto}>
        {cover ? (
          <OrderPhoto url={cover} style={styles.orderImage} />
        ) : (
          <Shirt size={26} color={P.faint} strokeWidth={1.6} />
        )}
      </View>

      <View style={styles.orderBody}>
        <View style={styles.orderTop}>
          <Text style={styles.orderTitle} numberOfLines={1}>
            {itemLabel(order.description, 40)}
          </Text>
          {order.price != null ? (
            <Text style={styles.orderPrice}>{order.price.toLocaleString('ru-RU')} ₽</Text>
          ) : null}
        </View>

        <View style={styles.orderMeta}>
          <StatusBadge status={order.status} />
          <Text style={styles.orderMetaText} numberOfLines={1}>
            {[
              `заявка ${formatPastDay(order.created_at)}`,
              order.deadline && !done ? `сдать ${deadlineWhen(order.deadline)}` : null,
            ]
              .filter(Boolean)
              .join(' · ')}
          </Text>
        </View>

        {/* У сданного заказа — отзыв: это его итог. У идущего — этапы.
            Нет ни того ни другого (заказ только принят) — строки нет, и
            место не занимает пустая полоса */}
        {done ? (
          review ? (
            <View style={styles.orderMeta}>
              <Star size={13} color={P.accentAmber} fill={P.accentAmber} strokeWidth={2} />
              <Text style={styles.orderMetaText} numberOfLines={1}>
                Оставил отзыв {review.rating.toFixed(1).replace('.', ',')}
                {review.text ? ` — «${review.text}»` : ''}
              </Text>
            </View>
          ) : (
            <Text style={styles.orderMetaText}>Отзыв не оставлен</Text>
          )
        ) : passed > 0 ? (
          <View style={styles.stageWrap}>
            <View style={styles.stageBar}>
              {ORDER_STAGES.map((s, i) => (
                <View
                  key={s.key}
                  style={[styles.stageSeg, i < passed && styles.stageSegOn]}
                />
              ))}
            </View>
            <Text style={styles.orderMetaText} numberOfLines={1}>
              Этап {passed} из {ORDER_STAGES.length}
              {last ? ` — ${last.label.toLowerCase()}` : ''}
              {fittingAt ? `. Примерка: ${formatWhen(fittingAt)}` : ''}
            </Text>
          </View>
        ) : null}
      </View>
    </Pressable>
  );
}

/**
 * Мерки клиента: четыре главные крупно, остальные — по требованию.
 *
 * Четыре, а не восемь, потому что раскрой прикидывают по ним; остальные
 * нужны в день работы, и держать их на глазах всё время незачем. Отдельного
 * экрана под них нет намеренно: он был бы страницей с восемью числами.
 */
function MeasuresCard({
  measures,
  all,
  onToggle,
}: {
  measures: Measurements;
  all: boolean;
  onToggle: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const fields = MEASUREMENT_FIELDS.filter((f) =>
    all ? measures[f.key] != null : (KEY_MEASURES as readonly string[]).includes(f.key),
  );
  const filled = MEASUREMENT_FIELDS.filter((f) => measures[f.key] != null).length;

  return (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Ruler size={14} color={P.faint} strokeWidth={1.8} />
        <Text style={styles.label}>Мерки клиента</Text>
      </View>

      <View style={styles.measureGrid}>
        {fields.map((f) => (
          <View key={f.key} style={styles.measureCell}>
            <Text style={styles.measureLabel}>{SHORT_LABEL[f.key] ?? f.label}</Text>
            <View style={styles.measureValueRow}>
              <Text style={styles.measureValue}>
                {measures[f.key] != null ? String(measures[f.key]) : '—'}
              </Text>
              {measures[f.key] != null ? <Text style={styles.measureUnit}>см</Text> : null}
            </View>
          </View>
        ))}
      </View>

      {measures.notes ? <Text style={styles.measureNote}>{measures.notes}</Text> : null}

      <View style={styles.measureFoot}>
        <Text style={styles.measureFootText}>
          Обновлены {formatPastDay(measures.updated_at)} · {filled} из {MEASUREMENT_FIELDS.length}
        </Text>
        {/* Кнопка появляется, только когда есть что раскрывать: у клиента,
            заполнившего ровно четыре главные мерки, «Все мерки» открыло бы
            то же самое */}
        {filled > fields.length || all ? (
          <Pressable onPress={onToggle} hitSlop={8} style={webHit(8)}>
            <Text style={styles.measureLink}>{all ? 'Свернуть' : 'Все мерки ›'}</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  root: { flex: 1, backgroundColor: P.bg },
  page: { padding: Space.lg, paddingBottom: Space.xxl, gap: Space.lg },

  /* ——— шапка ——— */
  head: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    backgroundColor: P.surface,
  },
  who: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.lg, padding: 22 },
  whoNarrow: { padding: Space.lg, gap: Space.md },
  face: { position: 'relative' },
  // Точка «здесь сейчас» на портрете: в списке глаз идёт по левому краю
  onlineDot: {
    position: 'absolute',
    right: 1,
    bottom: 1,
    width: 13,
    height: 13,
    borderRadius: 7,
    backgroundColor: P.success,
    borderWidth: 2,
    borderColor: P.surface,
  },
  whoText: { flex: 1, minWidth: 0, gap: 4 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, flexWrap: 'wrap' },
  // Имя — самое крупное на экране: карточка человека начинается с человека
  name: { ...T.h1, fontSize: 28 },
  nameNarrow: { fontSize: 22 },
  meta: { ...T.meta, fontSize: 13.5 },

  headActions: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  writeBtn: {
    height: ControlHeight,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.lg,
    backgroundColor: P.brand,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
  },
  writePressed: { backgroundColor: P.brandPress },
  writeText: { ...T.button, color: P.onBrand },
  busy: { opacity: 0.5 },
  grow: { flex: 1 },

  /* ——— числа ——— */
  numbers: { flexDirection: 'row', borderTopWidth: 1, borderTopColor: P.lineSoft },
  numbersNarrow: { flexWrap: 'wrap' },
  numberCell: { flexGrow: 1, flexBasis: '50%', minWidth: 0, backgroundColor: P.bgSoft, padding: 16, gap: 4 },
  numberCellWide: { flexBasis: 0 },
  numberFull: { flexBasis: '100%' },
  numberDivider: { borderLeftWidth: 1, borderLeftColor: P.lineSoft },
  numberLabel: { ...T.label },
  numberValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm, flexWrap: 'wrap' },
  numberValue: {
    ...T.number,
    fontSize: 26,
    letterSpacing: -0.6,
    color: P.ink,
    fontFamily: FontFamily.semibold,
  },
  numberValueNarrow: { fontSize: 22 },
  /**
   * Значение словом, а не числом.
   *
   * Крупный цифровой кегль хорош ровно для цифр: «сентября 2026» на
   * телефоне он разрывал многоточием. Слово живёт своим размером.
   */
  numberWord: { fontSize: 17, letterSpacing: -0.2 },
  // «Ни одного» — тем же кеглем, но тише: ноль крупной цифрой читается
  // как упрёк человеку, а он ни в чём не виноват
  numberQuiet: { color: P.faint, fontFamily: FontFamily.regular, fontSize: 20 },
  numberTail: { ...T.meta, fontSize: 14, color: P.muted, flexShrink: 1 },

  /* ——— доверие ——— */
  trustZone: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    paddingVertical: 14,
    paddingHorizontal: 22,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
  },
  trustText: { flex: 1, minWidth: 0, gap: 2 },
  trustTitle: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.medium },
  trustNote: { ...T.meta, fontSize: 12.5, lineHeight: 17, color: P.faint },
  trustAside: { ...T.meta, fontSize: 12.5, color: P.faint },

  pill: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 5,
    paddingVertical: 4,
    paddingHorizontal: 9,
    borderRadius: Radius.sm,
  },
  pillOk: { backgroundColor: P.accentGreenBg },
  pillWait: { backgroundColor: P.accentAmberBg },
  pillText: { ...T.meta, fontSize: 12, fontFamily: FontFamily.medium },
  pillTextOk: { color: P.accentGreen },
  pillTextWait: { color: P.accentAmber },

  /* ——— колонки ——— */
  cols: { gap: Space.lg },
  colsWide: { flexDirection: 'row', alignItems: 'flex-start' },
  mainCol: { flex: 1, minWidth: 0, gap: Space.lg },
  sideCol: { gap: Space.lg },
  sideColWide: { width: 340, flexGrow: 0, flexShrink: 0 },

  card: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
    padding: Space.lg + 2,
    gap: Space.md,
  },
  sandCard: { backgroundColor: P.sand, borderColor: P.figureLine },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 2 },
  label: { ...T.label },
  empty: { ...T.meta, fontSize: 13, lineHeight: 19 },
  pressed: { backgroundColor: P.bgSoft },

  ordersHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  ordersSum: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },

  /* ——— строка заказа ——— */
  order: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 14,
    borderWidth: 1,
    borderColor: P.lineSoft,
    borderRadius: Radius.md,
    backgroundColor: P.surface,
    padding: 12,
  },
  orderPhoto: {
    width: 96,
    height: 96,
    borderRadius: Radius.sm,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.lineSoft,
  },
  orderImage: { width: '100%', height: '100%' },
  orderBody: { flex: 1, minWidth: 0, gap: Space.sm },
  orderTop: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm },
  orderTitle: { ...T.title, fontSize: 16, flex: 1, minWidth: 0 },
  orderPrice: { ...T.price },
  orderMeta: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, flexWrap: 'wrap' },
  orderMetaText: { ...T.meta, fontSize: 12.5, color: P.faint, flexShrink: 1, minWidth: 0 },

  stageWrap: { gap: 5 },
  stageBar: { flexDirection: 'row', gap: 4 },
  stageSeg: { flex: 1, height: 4, borderRadius: Radius.pill, backgroundColor: P.lineSoft },
  stageSegOn: { backgroundColor: P.ink },

  /* ——— мерки ——— */
  measureGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  measureCell: {
    flexGrow: 1,
    flexBasis: '46%',
    minWidth: 0,
    backgroundColor: P.bgSoft,
    borderRadius: Radius.md,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    gap: 2,
  },
  measureLabel: { ...T.meta, fontSize: 12, color: P.muted },
  measureValueRow: { flexDirection: 'row', alignItems: 'baseline', gap: 4 },
  measureValue: { ...T.number, fontSize: 20, color: P.ink, fontFamily: FontFamily.semibold },
  measureUnit: { ...T.meta, fontSize: 12, color: P.faint },
  measureNote: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.ink2 },
  measureFoot: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
  },
  measureFootText: { ...T.meta, fontSize: 12.5, color: P.faint, flexShrink: 1 },
  measureLink: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.semibold },

  /* ——— заметка ——— */
  noteBox: { backgroundColor: P.bgSoft, borderRadius: Radius.md, paddingVertical: 12, paddingHorizontal: 14 },
  noteText: { ...T.body, fontSize: 13.5, lineHeight: 20, color: P.ink2 },
  noteEmpty: { ...T.meta, fontSize: 13, lineHeight: 19, color: P.faint },
  noteInput: {
    minHeight: 84,
    backgroundColor: P.bgSoft,
    borderRadius: Radius.md,
    paddingVertical: 12,
    paddingHorizontal: 14,
    ...T.body,
    fontSize: 13.5,
    color: P.ink2,
    textAlignVertical: 'top',
  },
  noteHint: { ...T.meta, fontSize: 12, color: P.faint },

  /* ——— примерка ——— */
  fittingRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  fittingWhen: { ...T.title, fontSize: 17 },
  fittingActions: { flexDirection: 'row', gap: Space.sm },

  ghostBtn: {
    height: 40,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostText: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.semibold },

  /* ——— полоса действия на телефоне ——— */
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingTop: Space.md,
    paddingHorizontal: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.bg,
  },
}));
