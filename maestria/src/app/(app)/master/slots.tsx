import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { CalendarClock, ChevronLeft, ChevronRight, List, Plus, Trash2 } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DatePickerField } from '@/components/date-picker-field';
import { EmptyState } from '@/components/empty-state';
import { useScreenFrame } from '@/components/screen-width';
import { CardsSkeleton } from '@/components/skeletons';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { createSlot, deleteSlot, formatSlot, getMasterSlots } from '@/features/fittings/fittings';
import { capitalize, formatWhenDay } from '@/lib/dates';
import { SectionTitle } from '@/components/section-title';
import { type SlotWithClient } from '@/features/fittings/types';
import { Avatar } from '@/features/profile/ProfileShell';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';

/**
 * Свободные окна для примерки.
 *
 * Было плоским списком дат: «27 августа, 12:00», «27 августа, 15:00», «3
 * сентября, 11:00» — и по нему нельзя ответить на главный вопрос мастера
 * «где у меня дырки». Список показывает, что есть, и молчит о том, чего
 * нет: пустая следующая неделя в нём выглядит ровно так же, как занятая.
 *
 * Календарь отвечает на это формой: пустая неделя видна пустотой. Поэтому
 * три недели вперёд сеткой, а список остаётся вторым режимом — он удобен,
 * когда окон много и нужно быстро найти одно.
 */
export default function MasterSlotsScreen() {
  return (
    <ProfileShell>
      <MasterSlotsScreenBody />
    </ProfileShell>
  );
}

/** Быстрые часы: столько, сколько влезает в строку, и все рабочие */
const QUICK_HOURS = [10, 12, 14, 16, 18];

function MasterSlotsScreenBody() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame([styles.page, wide && styles.pageWide]);

  const { session } = useAuth();
  const [slots, setSlots] = useState<SlotWithClient[]>([]);
  const [loading, setLoading] = useState(true);
  const [when, setWhen] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [view, setView] = useState<'calendar' | 'list'>('calendar');
  const [selected, setSelected] = useState<Date>(() => startOfDay(new Date()));
  /** На сколько недель сдвинут показанный кусок календаря */
  const [weekOffset, setWeekOffset] = useState(0);
  /** Форма добавления на телефоне: раскрывается кнопкой из нижней полосы */
  const [addOpen, setAddOpen] = useState(false);

  /**
   * Настоящая ширина сетки календаря, а не ширина окна.
   *
   * Показывать в ячейке время или одну точку — решает место в самой ячейке.
   * Раньше решала ширина окна, и на широком окне, но узкой колонке (боковое
   * меню кабинета плюс панель добавления справа съедают до семисот точек)
   * ячейка получалась в полсотни точек, а плашке «12:00» нужно шестьдесят:
   * время вылезало за её край на рамку ячейки, а после — обрезалось в «1…».
   */
  const [gridWidth, setGridWidth] = useState(0);

  const load = useCallback(() => {
    if (!session) return;
    getMasterSlots(session.user.id).then((data) => {
      setSlots(data);
      setLoading(false);
    });
  }, [session]);

  useFocusEffect(useCallback(() => load(), [load]));

  /** Слоты по дням: ключ — «2026-08-27» */
  const byDay = useMemo(() => {
    const map: Record<string, SlotWithClient[]> = {};
    for (const slot of slots) {
      const key = ymd(new Date(slot.starts_at));
      (map[key] ??= []).push(slot);
    }
    for (const key of Object.keys(map)) {
      map[key].sort((a, b) => a.starts_at.localeCompare(b.starts_at));
    }
    return map;
  }, [slots]);

  const weeksToShow = wide ? 3 : 2;
  const firstDay = addDays(startOfWeek(new Date()), weekOffset * 7);
  const days = Array.from({ length: weeksToShow * 7 }, (_, i) => addDays(firstDay, i));

  const free = slots.filter((slot) => !slot.order_id && new Date(slot.starts_at) > new Date()).length;
  const taken = slots.filter((slot) => slot.order_id).length;

  const selectedKey = ymd(selected);

  /**
   * Хватает ли ячейке места на плашку со временем.
   *
   * 76 — не на глаз, а сложением: «12:00» занимает 34 точки, к ним поля
   * плашки (12), точка занятости (7), зазор (4) и поля ячейки (18). Меньше —
   * время в плашку целиком не входит, и тогда показываем точки, как на
   * телефоне: три точки честнее обрезанного «1…».
   */
  /**
   * Ширина колонки — числом, а не долей.
   *
   * Долей и разъезжалось: 13% на семь колонок это 91%, а на промежутки
   * между ними остаётся 9% — на узкой колонке кабинета это двадцать шесть
   * точек против нужных сорока восьми. Седьмой день не помещался в строку и
   * переносился на следующую, из-за чего числа месяца вставали не под теми
   * днями недели. Доля не знает про промежутки, а измеренная ширина знает.
   */
  /**
   * Округляем вниз, а не делим начисто.
   *
   * Дробная ширина колонки складывается обратно с ошибкой: семь по 46,67
   * плюс промежутки давали на треть точки больше, чем есть у сетки, и
   * седьмой день всё равно уезжал на следующую строку. Целые точки такой
   * ошибки не дают, а несколько неиспользованных точек справа не видно.
   */
  const columnWidth =
    gridWidth > 0 ? Math.floor((gridWidth - Space.sm * 6) / 7) : null;
  const showTimes = wide && columnWidth != null && columnWidth >= 76;
  const columnStyle = columnWidth != null ? { width: columnWidth, flexGrow: 0 } : null;
  const selectedSlots = byDay[selectedKey] ?? [];

  /**
   * Кончились ли окна.
   *
   * Смотрим дальше ближайшей недели: если свободного времени там нет, клиент
   * упрётся в пустой выбор — и об этом надо сказать мастеру, а не клиенту.
   */
  const weekAhead = addDays(startOfDay(new Date()), 7);
  const nothingAhead =
    free > 0 &&
    !slots.some(
      (slot) => !slot.order_id && new Date(slot.starts_at) > weekAhead,
    );

  async function handleAdd() {
    if (!session) return;
    setErrorMsg(null);
    if (!when) return setErrorMsg('Выберите дату и время');
    if (when.getTime() < Date.now()) return setErrorMsg('Это время уже прошло — выберите будущее');

    setSaving(true);
    const { error } = await createSlot(session.user.id, when.toISOString());
    setSaving(false);
    if (error) return setErrorMsg(humanError(error));
    setWhen(null);
    setAddOpen(false);
    load();
  }

  function handleDelete(slot: SlotWithClient) {
    // Занятое окно удалить нельзя: за ним стоит договорённость с человеком
    if (slot.order_id) return;
    deleteSlot(slot.id).then(load);
  }

  /** Нажали день: он становится выбранным и подставляется в форму */
  function pickDay(day: Date) {
    setSelected(day);
    const next = new Date(day);
    const base = when ?? new Date();
    next.setHours(base.getHours() || 12, base.getMinutes() || 0, 0, 0);
    setWhen(next);
  }

  /** Быстрый час: ставит время на выбранный день */
  function pickHour(hour: number) {
    const next = new Date(when ?? selected);
    next.setHours(hour, 0, 0, 0);
    setWhen(next);
    setErrorMsg(null);
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Слоты для примерки', headerShown: !wide }} />
        <CardsSkeleton count={2} />
      </>
    );
  }

  const addCard = (
    <View style={styles.card}>
      <Text style={styles.cardLabel}>Добавить свободное время</Text>
      <DatePickerField
        value={when}
        onChange={setWhen}
        mode="datetime"
        minimumDate={new Date()}
        placeholder="Выбрать дату и время"
      />
      {/* Быстрые часы: девять окон из десяти мастер ставит на круглый час,
          и ради этого незачем каждый раз крутить колесо выбора времени */}
      <View style={styles.hours}>
        {QUICK_HOURS.map((hour) => {
          const active = when?.getHours() === hour && when.getMinutes() === 0;
          return (
            <Pressable
              key={hour}
              style={({ pressed }) => [
                styles.hour,
                active && styles.hourActive,
                pressed && !active && styles.pressedSoft,
              ]}
              onPress={() => pickHour(hour)}
            >
              <Text style={[styles.hourText, active && styles.hourTextActive]}>{hour}:00</Text>
            </Pressable>
          );
        })}
      </View>
      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}
      <Pressable
        style={({ pressed }) => [styles.brandBtn, saving && styles.disabled, pressed && styles.brandPressed]}
        onPress={handleAdd}
        disabled={saving}
      >
        <Text style={styles.brandText}>{saving ? 'Добавляем…' : 'Добавить слот'}</Text>
      </Pressable>
    </View>
  );

  const dayCard = (
    <View style={styles.card}>
      <View style={styles.cardHead}>
        <Text style={styles.cardTitle}>{formatDayTitle(selected)}</Text>
        <Text style={styles.cardNote}>
          {selectedSlots.length === 0
            ? 'окон нет'
            : `${selectedSlots.length} ${plural(selectedSlots.length, 'окно', 'окна', 'окон')}`}
        </Text>
      </View>

      {selectedSlots.length === 0 ? (
        <Text style={styles.cardText}>В этот день окон нет. Добавьте время — клиент запишется сам.</Text>
      ) : (
        selectedSlots.map((slot) => (
          <Pressable
            key={slot.id}
            style={({ pressed }) => [styles.slot, pressed && slot.order_id && styles.pressedSoft]}
            disabled={!slot.order_id}
            onPress={() =>
              slot.order_id &&
              router.push({
                pathname: '/(app)/master/order-details/[orderId]',
                params: { orderId: slot.order_id },
              })
            }
          >
            <View style={styles.slotTop}>
              <View style={[styles.dot, slot.order_id ? styles.dotTaken : styles.dotFree]} />
              <Text style={styles.slotTime}>{formatTime(slot.starts_at)}</Text>
              <Text style={[styles.slotStatus, slot.order_id ? styles.textTaken : styles.textFree]}>
                {slot.order_id ? 'записан клиент' : 'свободно'}
              </Text>
            </View>

            {slot.order_id ? (
              <View style={styles.slotWho}>
                <Avatar name={slot.client?.full_name} size={26} />
                <Text style={styles.slotWhoText} numberOfLines={1}>
                  {slot.client?.full_name ?? 'Клиент'}
                </Text>
              </View>
            ) : (
              <Pressable onPress={() => handleDelete(slot)} hitSlop={6} style={styles.deleteRow}>
                <Trash2 size={14} color={P.danger} strokeWidth={1.8} />
                <Text style={styles.deleteText}>Удалить</Text>
              </Pressable>
            )}
          </Pressable>
        ))
      )}

      {selectedSlots.some((slot) => slot.order_id) ? (
        <Text style={styles.cardFoot}>
          Занятое окно удалить нельзя — сначала перенесите примерку в переписке.
        </Text>
      ) : null}
    </View>
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
        <SectionTitle
          title="Слоты для примерки"
          subtitle={
            slots.length === 0
              ? 'Клиент выбирает время сам — из тех окон, что вы открыли.'
              : `${free} ${plural(free, 'свободное окно', 'свободных окна', 'свободных окон')} и ${taken} ${plural(taken, 'запись', 'записи', 'записей')}. Клиент выбирает время сам — из тех окон, что вы открыли.`
          }
          right={
            <Pressable
              style={({ pressed }) => [styles.ghostBtn, pressed && styles.pressedSoft]}
              onPress={() => setView((v) => (v === 'calendar' ? 'list' : 'calendar'))}
            >
              <List size={15} color={P.ink} strokeWidth={1.8} />
              <Text style={styles.ghostText}>{view === 'calendar' ? 'Списком' : 'Календарём'}</Text>
            </Pressable>
          }
        />

        <View style={[styles.columns, !wide && styles.columnsNarrow]}>
          <View style={styles.main}>
            {view === 'calendar' ? (
              <View style={styles.card}>
                <View style={styles.calHead}>
                  <Text style={styles.cardTitle}>{monthsTitle(days[0], days[days.length - 1])}</Text>
                  <View style={styles.calNav}>
                    <Pressable
                      style={({ pressed }) => [styles.navBtn, pressed && styles.pressedSoft]}
                      onPress={() => setWeekOffset((w) => w - 1)}
                      accessibilityLabel="Неделя назад"
                    >
                      <ChevronLeft size={16} color={P.ink} strokeWidth={2} />
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [styles.navBtn, pressed && styles.pressedSoft]}
                      onPress={() => setWeekOffset((w) => w + 1)}
                      accessibilityLabel="Неделя вперёд"
                    >
                      <ChevronRight size={16} color={P.ink} strokeWidth={2} />
                    </Pressable>
                  </View>
                </View>

                <View
                  style={styles.grid}
                  onLayout={(e) => setGridWidth(e.nativeEvent.layout.width)}
                >
                  {['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((name) => (
                    <Text key={name} style={[styles.weekday, columnStyle]}>
                      {name}
                    </Text>
                  ))}

                  {days.map((day) => {
                    const key = ymd(day);
                    const daySlots = byDay[key] ?? [];
                    const isToday = key === ymd(new Date());
                    const isSelected = key === selectedKey;
                    const weekend = day.getDay() === 0 || day.getDay() === 6;

                    return (
                      <Pressable
                        key={key}
                        style={({ pressed }) => [
                          styles.cell,
                          columnStyle,
                          !wide && styles.cellNarrow,
                          isToday && styles.cellToday,
                          isSelected && styles.cellSelected,
                          pressed && !isSelected && styles.pressedSoft,
                        ]}
                        onPress={() => pickDay(day)}
                        accessibilityRole="button"
                        accessibilityLabel={`${day.getDate()} ${MONTHS[day.getMonth()]}`}
                      >
                        <Text
                          style={[
                            styles.dayNum,
                            weekend && styles.dayNumWeekend,
                            isToday && styles.dayNumToday,
                          ]}
                        >
                          {day.getDate()}
                        </Text>

                        {showTimes ? (
                          <>
                            {daySlots.slice(0, 2).map((slot) => (
                              <View
                                key={slot.id}
                                style={[styles.chip, slot.order_id ? styles.chipTaken : styles.chipFree]}
                              >
                                <View
                                  style={[styles.dot, slot.order_id ? styles.dotTaken : styles.dotFree]}
                                />
                                <Text style={styles.chipText} numberOfLines={1}>
                                  {formatTime(slot.starts_at)}
                                </Text>
                              </View>
                            ))}
                            {daySlots.length > 2 ? (
                              <Text style={styles.more}>+{daySlots.length - 2}</Text>
                            ) : null}
                          </>
                        ) : (
                          <View style={styles.dots}>
                            {daySlots.slice(0, 3).map((slot) => (
                              <View
                                key={slot.id}
                                style={[
                                  styles.dotSmall,
                                  slot.order_id ? styles.dotTaken : styles.dotFree,
                                ]}
                              />
                            ))}
                          </View>
                        )}
                      </Pressable>
                    );
                  })}
                </View>

                <View style={styles.legend}>
                  <View style={styles.legendItem}>
                    <View style={[styles.dot, styles.dotFree]} />
                    <Text style={styles.legendText}>свободное окно</Text>
                  </View>
                  <View style={styles.legendItem}>
                    <View style={[styles.dot, styles.dotTaken]} />
                    <Text style={styles.legendText}>записан клиент</Text>
                  </View>
                  {nothingAhead ? (
                    <Text style={styles.warn}>
                      Дальше недели окон нет — записаться будет некуда
                    </Text>
                  ) : null}
                </View>
              </View>
            ) : (
              <View style={styles.card}>
                <Text style={styles.cardLabel}>Все окна</Text>
                {slots.length === 0 ? (
                  <EmptyState
                    icon={CalendarClock}
                    title="Слотов пока нет"
                    hint="Добавьте свободное время — клиенты смогут записаться на примерку сами."
                  />
                ) : (
                  slots.map((slot) => (
                    <View key={slot.id} style={styles.slot}>
                      <View style={styles.slotTop}>
                        <View style={[styles.dot, slot.order_id ? styles.dotTaken : styles.dotFree]} />
                        <Text style={styles.slotTime}>{formatSlot(slot.starts_at)}</Text>
                        <Text
                          style={[styles.slotStatus, slot.order_id ? styles.textTaken : styles.textFree]}
                        >
                          {slot.order_id ? (slot.client?.full_name ?? 'записан') : 'свободно'}
                        </Text>
                      </View>
                      {!slot.order_id ? (
                        <Pressable onPress={() => handleDelete(slot)} hitSlop={6} style={styles.deleteRow}>
                          <Trash2 size={14} color={P.danger} strokeWidth={1.8} />
                          <Text style={styles.deleteText}>Удалить</Text>
                        </Pressable>
                      ) : null}
                    </View>
                  ))
                )}
              </View>
            )}

            {!wide ? dayCard : null}
            {!wide && addOpen ? addCard : null}
          </View>

          {wide ? (
            <View style={styles.side}>
              {addCard}
              {dayCard}
            </View>
          ) : null}
        </View>
      </ScrollView>

      {/* На телефоне главное действие живёт в полосе у нижнего края, а не в
          конце прокрутки: до конца ещё надо доехать */}
      {!wide ? (
        <View style={styles.bottomBand}>
          <View style={[styles.bottomBar, { paddingBottom: Math.max(insets.bottom, Space.lg) }]}>
            <Pressable
              style={({ pressed }) => [styles.brandBtn, pressed && styles.brandPressed]}
              onPress={() => setAddOpen((v) => !v)}
            >
              <Plus size={16} color={P.onBrand} strokeWidth={2} />
              <Text style={styles.brandText}>{addOpen ? 'Свернуть' : 'Добавить окно'}</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

// ——— даты ———

const MONTHS = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

const MONTHS_NOM = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];

function startOfDay(d: Date): Date {
  const next = new Date(d);
  next.setHours(0, 0, 0, 0);
  return next;
}

/** Понедельник той недели, в которую попадает дата */
function startOfWeek(d: Date): Date {
  const next = startOfDay(d);
  const shift = (next.getDay() + 6) % 7;
  next.setDate(next.getDate() - shift);
  return next;
}

function addDays(d: Date, days: number): Date {
  const next = new Date(d);
  next.setDate(next.getDate() + days);
  return next;
}

/** Ключ дня без часового пояса: собираем из локальных чисел, а не из ISO */
function ymd(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function formatTime(iso: string): string {
  return new Date(iso).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
}

/**
 * Заголовок выбранного дня: «Сегодня, 3 сентября».
 *
 * Слово впереди отвечает на вопрос, который мастер задаёт первым, — этот
 * день уже наступил или ещё нет. Число остаётся рядом: без него в календаре
 * на месяц непонятно, какую клетку он открыл.
 */
function formatDayTitle(d: Date): string {
  const near = formatWhenDay(d, { weekday: false });
  const date = `${d.getDate()} ${MONTHS[d.getMonth()]}`;
  const weekday = d.toLocaleDateString('ru-RU', { weekday: 'long' });
  // Слово вместо дня недели есть только у трёх ближайших дней; у остальных
  // formatWhenDay отдаёт то же число, что и date, и заголовок остаётся прежним
  return NEAR_WORDS.has(near) ? `${capitalize(near)}, ${date}` : `${date}, ${weekday}`;
}

/** Дни, у которых есть собственное имя. */
const NEAR_WORDS = new Set(['вчера', 'сегодня', 'завтра', 'послезавтра']);

function monthsTitle(from: Date, to: Date): string {
  if (from.getMonth() === to.getMonth()) return MONTHS_NOM[from.getMonth()];
  return `${MONTHS_NOM[from.getMonth()]} — ${MONTHS_NOM[to.getMonth()].toLowerCase()}`;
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
  page: { paddingHorizontal: Space.lg, paddingBottom: Space.xl, gap: Space.md + 2 },
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 1000, gap: Space.lg },

  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.lg,
  },
  headText: { flexShrink: 1, gap: Space.sm },
  title: { ...T.h1, fontSize: 28 },
  subtitle: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted, maxWidth: 620 },

  columns: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.xl },
  columnsNarrow: { flexDirection: 'column', gap: Space.md + 2, alignItems: 'stretch' },
  main: { flex: 1, gap: Space.md + 2 },
  side: { width: 316, gap: Space.md + 2 },

  // ——— карточка ———
  card: {
    gap: Space.md + 2,
    padding: Space.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  cardHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: Space.sm },
  cardLabel: { ...T.label, color: P.faint },
  cardTitle: T.title,
  cardNote: { ...T.meta, fontSize: 12.5 },
  cardText: { ...T.meta, fontSize: 13, lineHeight: 19.5, color: P.muted },
  cardFoot: { ...T.meta, fontSize: 12.5 },

  // ——— календарь ———
  calHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  calNav: { flexDirection: 'row', gap: Space.sm },
  navBtn: {
    width: 32,
    height: 32,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    alignItems: 'center',
    justifyContent: 'center',
  },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  // Семь колонок: доля ширины минус промежутки между ними
  weekday: {
    ...T.label,
    width: '13%',
    flexGrow: 1,
    color: P.faint,
    textAlign: 'center',
    letterSpacing: 1.1,
  },
  cell: {
    width: '13%',
    flexGrow: 1,
    minHeight: 104,
    gap: Space.xs + 2,
    padding: 9,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  cellNarrow: { minHeight: 48, alignItems: 'center', gap: Space.xs, padding: Space.xs + 2 },
  cellToday: { backgroundColor: P.bgSoft },
  cellSelected: { borderWidth: 1.5, borderColor: P.brand, backgroundColor: P.brandTint, padding: 8 },

  dayNum: { ...T.meta, fontSize: 13, color: P.ink2, fontFamily: FontFamily.medium },
  dayNumWeekend: { color: P.faint },
  dayNumToday: { color: P.ink, fontFamily: FontFamily.semibold },

  /**
   * Плашка времени во всю ширину ячейки, а не по содержимому.
   *
   * По содержимому она и ломалась: ячейка календаря — это 13% ширины, и на
   * окне поуже в ней остаётся полсотни точек. Плашке нужно было шестьдесят
   * (поля, точка, зазор и «12:00»), лишнее она не отдавала, и время
   * вылезало за её правый край — прямо на рамку ячейки.
   *
   * Растянутая плашка отдаёт всё лишнее тексту, а текст обрезается, а не
   * выезжает наружу. Заодно плашки в столбце стали одной ширины.
   */
  chip: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    height: 26,
    paddingHorizontal: Space.xs + 2,
    borderRadius: 7,
  },
  chipFree: { backgroundColor: P.surface, borderWidth: 1, borderColor: P.line },
  chipTaken: { backgroundColor: P.sand },
  chipText: {
    ...T.meta,
    flex: 1,
    minWidth: 0,
    fontSize: 12,
    color: P.ink,
    fontFamily: FontFamily.medium,
  },
  more: { ...T.meta, fontSize: 12 },

  dots: { flexDirection: 'row', gap: 3 },
  dot: { width: 7, height: 7, borderRadius: Radius.pill, flexGrow: 0, flexShrink: 0 },
  dotSmall: { width: 5, height: 5, borderRadius: Radius.pill },
  dotFree: { backgroundColor: P.success },
  dotTaken: { backgroundColor: P.warning },
  textFree: { color: P.success },
  textTaken: { color: P.warning },

  legend: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space.lg },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  legendText: { ...T.meta, fontSize: 12.5 },
  warn: { ...T.meta, flex: 1, fontSize: 12.5, textAlign: 'right' },

  // ——— слот ———
  slot: { gap: Space.sm - 2, padding: Space.md + 2, borderRadius: Radius.md, backgroundColor: P.bgSoft },
  slotTop: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  slotTime: { ...T.body, flex: 1, fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  slotStatus: { ...T.meta, fontSize: 12.5 },
  slotWho: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  slotWhoText: { ...T.meta, flex: 1, fontSize: 13.5, color: P.ink2 },
  deleteRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 2, alignSelf: 'flex-start' },
  deleteText: { ...T.meta, fontSize: 13.5, color: P.danger, fontFamily: FontFamily.semibold },

  // ——— быстрые часы ———
  hours: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  hour: {
    height: 34,
    paddingHorizontal: Space.md + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hourActive: { backgroundColor: P.fill, borderColor: P.fill },
  hourText: { ...T.meta, fontSize: 13, color: P.ink },
  hourTextActive: { color: P.onFill },

  // ——— кнопки ———
  ghostBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    height: 38,
    paddingHorizontal: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    justifyContent: 'center',
  },
  ghostText: { ...T.button, fontSize: 14, color: P.ink },
  brandBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  brandPressed: { backgroundColor: P.brandPress },
  brandText: { ...T.button, fontSize: 15, color: P.onBrand },
  disabled: { opacity: 0.5 },
  pressedSoft: { backgroundColor: P.bgSoft },
  error: { ...T.meta, fontSize: 13, color: P.danger },

  bottomBand: { borderTopWidth: 1, borderTopColor: P.line, backgroundColor: P.surface },
  bottomBar: { paddingHorizontal: Space.lg, paddingTop: Space.md },
}));
