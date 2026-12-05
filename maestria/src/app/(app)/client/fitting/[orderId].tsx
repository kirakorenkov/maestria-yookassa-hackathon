import { Stack, useLocalSearchParams, useRouter } from 'expo-router';
import { CalendarClock, Check, MessageSquare } from 'lucide-react-native';
import { useEffect, useMemo, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { EmptyState } from '@/components/empty-state';
import { InitialsAvatar } from '@/components/initials-avatar';
import { useScreenFrame } from '@/components/screen-width';
import { CardsSkeleton } from '@/components/skeletons';
import {
  ContentWidth,
  ControlHeight,
  FontFamily,
  Radius,
  Space,
  WideScreen,
} from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getMyOrderById } from '@/features/orders/orders';
import { getOrCreateDirectChat } from '@/features/chat/direct';
import {
  bookSlot,
  getFreeSlots,
  getMyBookings,
  rescheduleBooking,
} from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { createNotification } from '@/features/notifications/notifications';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { capitalize, formatTime, formatWhen, formatWhenDay } from '@/lib/dates';
import { humanError } from '@/lib/errors';
import { webHit } from '@/lib/press';

/**
 * Запись на примерку и её перенос.
 *
 * Экран отвечает на два вопроса сразу: «когда мастер свободен» и — при
 * переносе — «что именно я отменяю». Второго раньше не было вовсе: список
 * свободных окон выглядел одинаково и при первой записи, и при переносе, а
 * прежнее время нигде не показывалось. Человек переносил вслепую.
 *
 * Второе изменение — про необратимость. Раньше нажатие по строке сразу
 * бронировало: один промах пальцем менял время примерки, и узнавал он об
 * этом уже из уведомления. Теперь нажатие только выбирает, а переносит
 * отдельная кнопка в полосе внизу, где написано, что именно произойдёт.
 *
 * Окна сгруппированы по дням, потому что человек выбирает сначала день, а
 * уже потом время: плоский список из пятнадцати строк заставлял читать
 * дату в каждой.
 */
export default function FittingBookingScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame(styles.page);

  // fromSlotId передаётся при ПЕРЕНОСЕ примерки — тогда старая бронь
  // освобождается, а мастеру уходит уведомление о новом времени.
  const {
    orderId,
    masterId: masterIdParam,
    masterName: masterNameParam,
    fromSlotId,
  } = useLocalSearchParams<{
    orderId: string;
    masterId?: string;
    masterName?: string;
    fromSlotId?: string;
  }>();

  /**
   * Мастер заказа, если ссылка пришла без него.
   *
   * Экран ждал мастера в адресе и без него не делал ничего: запрос за
   * свободными окнами не уходил, и скелетон висел вечно. А адрес бывает и
   * без мастера — ссылка из уведомления, из закладки, набранная руками.
   * Заказ у нас есть всегда, мастер из него узнаётся одним запросом.
   */
  const [fallback, setFallback] = useState<{ id: string; name?: string } | null>(null);
  const masterId = masterIdParam ?? fallback?.id;
  const masterName = masterNameParam ?? fallback?.name;
  const isReschedule = !!fromSlotId;
  const { session } = useAuth();
  const router = useRouter();

  const [slots, setSlots] = useState<FittingSlot[]>([]);
  const [current, setCurrent] = useState<FittingSlot | null>(null);
  const [picked, setPicked] = useState<FittingSlot | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (masterIdParam || !orderId) return;
    let alive = true;
    getMyOrderById(orderId).then((order) => {
      if (!alive) return;
      if (order) setFallback({ id: order.master_id, name: order.master?.full_name ?? undefined });
      // Заказа нет (удалён или чужой) — показываем пустое состояние, а не
      // вечную заглушку
      else setLoading(false);
    });
    return () => {
      alive = false;
    };
  }, [masterIdParam, orderId]);

  useEffect(() => {
    if (!masterId || !session) return;
    let alive = true;

    Promise.all([getFreeSlots(masterId), getMyBookings(session.user.id)]).then(
      ([free, mine]) => {
        if (!alive) return;
        setSlots(free);
        // Что переносим: бронь по этому заказу. Ищем по заказу, а не по
        // fromSlotId, — так строка остаётся верной, даже если ссылка
        // открыта из уведомления недельной давности
        setCurrent(mine.find((s) => s.order_id === orderId) ?? null);
        setLoading(false);
      },
    );

    return () => {
      alive = false;
    };
  }, [masterId, session, orderId]);

  /**
   * Окна по дням.
   *
   * День собираем из чисел местного времени, а не из строки: «2026-09-03»
   * браузер читает как всемирное время, и восточнее Гринвича окно уезжает
   * в предыдущий день (та же ловушка описана в orders/status.ts).
   */
  const byDay = useMemo(() => {
    const groups = new Map<string, { at: Date; items: FittingSlot[] }>();

    for (const slot of slots) {
      const at = new Date(slot.starts_at);
      const key = `${at.getFullYear()}-${at.getMonth()}-${at.getDate()}`;
      const group = groups.get(key);
      if (group) group.items.push(slot);
      else groups.set(key, { at, items: [slot] });
    }

    return [...groups.values()].sort((a, b) => a.at.getTime() - b.at.getTime());
  }, [slots]);

  async function handleConfirm() {
    if (!session || !orderId || !picked || busy) return;
    setErrorMsg(null);
    setBusy(true);

    const { error } = isReschedule
      ? await rescheduleBooking(fromSlotId!, picked.id, orderId, session.user.id)
      : await bookSlot(picked.id, orderId, session.user.id);

    if (!error && masterId) {
      await createNotification({
        userId: masterId,
        orderId,
        title: isReschedule ? 'Примерка перенесена' : 'Запись на примерку',
        body: `Клиент выбрал время: ${formatWhen(picked.starts_at)}`,
      });
    }

    setBusy(false);
    if (error) {
      // Выбор не сбрасываем: человек не виноват в ошибке сети, и
      // выбирать время заново ему незачем
      setErrorMsg(`Не удалось ${isReschedule ? 'перенести' : 'записаться'}. ${humanError(error)}`);
      return;
    }
    router.back();
  }

  async function handleWrite() {
    if (!session || !masterId) return;
    const { chat } = await getOrCreateDirectChat(session.user.id, masterId);
    if (!chat) return;
    router.push({
      pathname: '/(app)/client/chat/direct/[chatId]',
      params: { chatId: chat.id, peerName: masterName ?? 'Мастер' },
    });
  }

  if (loading) {
    return (
      <ScrollView contentContainerStyle={styles.page}>
        <Stack.Screen options={{ title: isReschedule ? 'Перенос примерки' : 'Запись на примерку' }} />
        <CardsSkeleton count={2} />
      </ScrollView>
    );
  }

  return (
    <View style={styles.root}>
      <ScrollView
        contentContainerStyle={[
          styles.page,
          // Место под полосу подтверждения: без него последнее окно
          // оказывается под ней и его не выбрать
          picked ? { paddingBottom: (wide ? 96 : 148) + insets.bottom } : null,
        ]}
      >
        <Stack.Screen options={{ title: isReschedule ? 'Перенос примерки' : 'Запись на примерку' }} />

        {/* ——— что переносим ———
            Перечёркнутое время отвечает на вопрос «а что будет со старой
            записью» до того, как он задан. При первой записи карточки нет:
            отменять нечего */}
        {isReschedule && current ? (
          <View style={styles.currentCard}>
            <InitialsAvatar name={masterName ?? 'Мастер'} size={44} />
            <View style={styles.currentText}>
              <Text style={styles.label}>Сейчас записано</Text>
              <View style={styles.currentTimeRow}>
                <Text style={styles.currentTime}>{capitalize(formatWhen(current.starts_at))}</Text>
                <Text style={styles.currentNote}>освободится после переноса</Text>
              </View>
              {masterName ? <Text style={styles.currentMaster}>{masterName}</Text> : null}
            </View>
          </View>
        ) : null}

        {/* ——— список окон ——— */}
        <View style={styles.listHead}>
          {/* Имя в заголовок не подставляем: оно приходит в именительном
              падеже, и выходило «Свободное время Тест Мастер». Строкой имя
              не склонить, поэтому заголовок общий, а имя — строкой ниже */}
          <View style={styles.listTitle}>
            <Text style={styles.h2}>Свободное время мастера</Text>
            {masterName?.trim() ? (
              <Text style={styles.listCount}>{masterName.trim()}</Text>
            ) : null}
          </View>
          {slots.length > 0 ? (
            <Text style={styles.listCount}>
              {slots.length} {plural(slots.length, 'окно', 'окна', 'окон')}
            </Text>
          ) : null}
        </View>

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

        {byDay.length === 0 ? (
          <EmptyState
            icon={CalendarClock}
            title="Свободного времени пока нет"
            hint="Мастер ещё не выложил окна для примерки — напишите ему, и он предложит время."
            action={{ label: 'Написать мастеру', onPress: handleWrite }}
          />
        ) : (
          byDay.map((day) => (
            <View key={day.at.toISOString()} style={styles.day}>
              <View style={styles.dayHead}>
                <Text style={styles.dayTitle}>
                  {capitalize(formatWhenDay(day.at, { weekday: false }))} ·{' '}
                  {day.at.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })},{' '}
                  {day.at.toLocaleDateString('ru-RU', { weekday: 'short' })}
                </Text>
                <View style={styles.dayLine} />
              </View>

              <View style={styles.slots}>
                {day.items.map((slot) => {
                  const on = picked?.id === slot.id;
                  return (
                    <Pressable
                      key={slot.id}
                      style={({ pressed }) => [
                        styles.slot,
                        !wide && styles.slotNarrow,
                        on && styles.slotOn,
                        pressed && !on && styles.pressed,
                      ]}
                      // Повторное нажатие снимает выбор: передумать должно
                      // быть так же просто, как выбрать
                      onPress={() => setPicked(on ? null : slot)}
                    >
                      <View style={styles.slotTimeRow}>
                        <Text style={[styles.slotTime, on && styles.slotTimeOn]}>
                          {formatTime(slot.starts_at)}
                        </Text>
                        {on ? <Check size={15} color={P.brand} strokeWidth={2.4} /> : null}
                      </View>
                      <Text style={[styles.slotHint, on && styles.slotHintOn]}>
                        {on ? 'выбрано' : relativeHint(new Date(slot.starts_at), current)}
                      </Text>
                    </Pressable>
                  );
                })}
              </View>
            </View>
          ))
        )}

        {/* Ничего не подошло — тупик без выхода превращаем в разговор */}
        {byDay.length > 0 ? (
          <View style={styles.askRow}>
            <MessageSquare size={17} color={P.faint} strokeWidth={1.8} />
            <Text style={styles.askText}>
              Ничего не подходит? Напишите {masterName ? masterName : 'мастеру'} — он предложит
              другое время.
            </Text>
            <Pressable onPress={handleWrite} hitSlop={8} style={webHit(8)}>
              <Text style={styles.askLink}>Написать</Text>
            </Pressable>
          </View>
        ) : null}
      </ScrollView>

      {/* ——— подтверждение ———
          Появляется только когда окно выбрано: пустая полоса внизу занимала
          бы место и обещала действие, которого нет */}
      {picked ? (
        <View style={[styles.bar, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
          <View style={[styles.barInner, wide && styles.barInnerWide]}>
            <View style={styles.barText}>
              <Text style={styles.barTitle}>
                Новое время: {formatWhen(picked.starts_at)}
              </Text>
              <Text style={styles.barNote} numberOfLines={2}>
                {isReschedule && current
                  ? `Запись на ${formatWhen(current.starts_at)} освободится · мастер получит уведомление`
                  : 'Мастер получит уведомление о записи'}
              </Text>
            </View>

            <View style={styles.barActions}>
              {wide ? (
                <Pressable
                  style={({ pressed }) => [styles.cancelBtn, pressed && styles.pressed]}
                  onPress={() => setPicked(null)}
                >
                  <Text style={styles.cancelText}>Отмена</Text>
                </Pressable>
              ) : null}
              <Pressable
                style={({ pressed }) => [
                  styles.confirmBtn,
                  !wide && styles.grow,
                  pressed && styles.confirmPressed,
                  busy && styles.busy,
                ]}
                onPress={handleConfirm}
                disabled={busy}
              >
                <Text style={styles.confirmText}>
                  {busy
                    ? isReschedule
                      ? 'Переносим…'
                      : 'Записываем…'
                    : isReschedule
                      ? 'Перенести примерку'
                      : 'Записаться'}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      ) : null}
    </View>
  );
}

/**
 * Подсказка под временем: чем это окно отличается от остальных.
 *
 * Голое «18:00» в списке из десяти одинаковых чисел ничего не подсказывает.
 * «То же время» рядом с прежней записью или «через 2 часа» — подсказывают:
 * человек переносит примерку не абстрактно, а относительно своего дня.
 */
function relativeHint(at: Date, current: FittingSlot | null): string {
  if (current) {
    const was = new Date(current.starts_at);
    if (was.getHours() === at.getHours() && was.getMinutes() === at.getMinutes()) {
      return 'то же время';
    }
  }

  const hours = Math.round((at.getTime() - Date.now()) / 3600000);
  if (hours >= 0 && hours <= 6) return hours <= 1 ? 'меньше часа' : `через ${hours} ${plural(hours, 'час', 'часа', 'часов')}`;

  const h = at.getHours();
  if (h < 12) return 'утро';
  if (h < 17) return 'день';
  return 'вечер';
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  root: { flex: 1, backgroundColor: P.bg },
  page: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    padding: Space.lg,
    paddingBottom: Space.xxl,
    gap: 18,
  },

  /* ——— что переносим ——— */
  currentCard: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    backgroundColor: P.sand,
    borderRadius: Radius.xl,
    paddingVertical: Space.lg,
    paddingHorizontal: 18,
  },
  currentText: { flex: 1, minWidth: 0, gap: 2 },
  label: { ...T.label },
  currentTimeRow: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm, flexWrap: 'wrap' },
  /**
   * Перечёркнутое время.
   *
   * Зачёркивание здесь не украшение: оно говорит «этого больше не будет»
   * раньше, чем человек прочтёт подпись рядом.
   */
  currentTime: {
    ...T.title,
    fontSize: 20,
    letterSpacing: -0.4,
    color: P.muted,
    textDecorationLine: 'line-through',
  },
  currentNote: { ...T.meta, fontSize: 13, color: P.faint },
  currentMaster: { ...T.meta, fontSize: 13, color: P.muted },

  /* ——— список ——— */
  listTitle: { flexShrink: 1, gap: 2 },
  listHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  h2: { ...T.h2, flexShrink: 1 },
  listCount: { ...T.meta, fontSize: 13, color: P.faint },
  error: { ...T.meta, fontSize: 13, color: P.danger },

  day: { gap: Space.sm + 2 },
  dayHead: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  // Заголовок дня — чернилами, а не серым: это структура списка, а не
  // служебная метка
  dayTitle: { ...T.label, color: P.ink },
  dayLine: { flex: 1, height: 1, backgroundColor: P.lineSoft },

  slots: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  slot: {
    minWidth: 150,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    backgroundColor: P.surface,
    paddingVertical: 12,
    paddingHorizontal: 16,
    gap: 2,
  },
  // На телефоне две плитки в ряд и высота под палец
  slotNarrow: { minWidth: 0, flexBasis: '48%', flexGrow: 1, minHeight: 64, justifyContent: 'center' },
  slotOn: { borderWidth: 1.5, borderColor: P.brand, backgroundColor: P.brandTint },
  pressed: { backgroundColor: P.bgSoft },
  slotTimeRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  slotTime: { ...T.number, fontSize: 17, color: P.ink, fontFamily: FontFamily.semibold },
  slotTimeOn: { color: P.brandOnTint },
  slotHint: { ...T.meta, fontSize: 12, color: P.faint },
  slotHintOn: { color: P.brandOnTint },

  askRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    paddingVertical: 14,
    paddingHorizontal: 16,
  },
  askText: { ...T.meta, fontSize: 13, lineHeight: 19, flex: 1, minWidth: 0 },
  askLink: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.semibold },

  /* ——— полоса подтверждения ——— */
  bar: {
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.bg,
    paddingTop: 14,
    paddingHorizontal: Space.lg,
  },
  barInner: { width: '100%', maxWidth: ContentWidth, alignSelf: 'center', gap: Space.md },
  barInnerWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  barText: { flex: 1, minWidth: 0, gap: 2 },
  barTitle: { ...T.title, fontSize: 15 },
  barNote: { ...T.meta, fontSize: 12.5, color: P.faint },
  barActions: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  grow: { flex: 1 },

  cancelBtn: {
    height: ControlHeight,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { ...T.button, fontSize: 14, color: P.ink },
  confirmBtn: {
    height: ControlHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.lg,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  confirmPressed: { backgroundColor: P.brandPress },
  confirmText: { ...T.button, color: P.onBrand },
  busy: { opacity: 0.5 },
}));
