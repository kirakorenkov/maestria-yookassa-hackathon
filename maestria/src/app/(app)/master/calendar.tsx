import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { CalendarDays, CalendarRange, ChevronLeft, ChevronRight } from 'lucide-react-native';
import { useCallback, useMemo, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { useScreenFrame } from '@/components/screen-width';
import { SectionTitle } from '@/components/section-title';
import { CardsSkeleton } from '@/components/skeletons';
import { FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getMasterSlots } from '@/features/fittings/fittings';
import { type SlotWithClient } from '@/features/fittings/types';
import {
  addDays,
  buildCalendar,
  dayKey,
  weekStart,
  type CalendarItem,
} from '@/features/orders/calendar';
import { getIncomingOrders, type OrderWithClient } from '@/features/orders/orders';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { OverdueList, overdueOrders } from '@/features/orders/OverdueList';
import { capitalize } from '@/lib/dates';

const WEEKDAYS = ['пн', 'вт', 'ср', 'чт', 'пт', 'сб', 'вс'];
const MONTHS = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];
const MONTHS_NOM = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];
const DAY_NAMES = [
  'воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота',
];

/**
 * Календарь работ: что у мастера по дням.
 *
 * Примерки и сроки сдачи существуют порознь — примерки в «Слотах», сроки
 * внутри заказов, — и ровно поэтому мастер их сталкивает: примерка живёт во
 * времени, срок в дате, вместе они не показаны нигде.
 *
 * «Моя загрузка» отвечает на другой вопрос — «когда я смогу взяться» — и
 * считает неделями. Этот экран не заменяет её, а дополняет: здесь день, а
 * не ёмкость.
 *
 * Главный вид — неделя строкой и дела подряд: он читается без единого
 * нажатия, а именно за этим сюда и заходят утром. Месяц открывается
 * кнопкой, когда вопрос другой — «а что вообще в сентябре».
 */
export default function MasterCalendarScreen() {
  return (
    <ProfileShell>
      <MasterCalendarBody />
    </ProfileShell>
  );
}

function MasterCalendarBody() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame([styles.page, wide && styles.pageWide]);

  const [orders, setOrders] = useState<OrderWithClient[]>([]);
  const [slots, setSlots] = useState<SlotWithClient[]>([]);
  const [loading, setLoading] = useState(true);

  /** Какой день выбран. Начинаем с сегодняшнего — с ним экран читается сразу */
  const [picked, setPicked] = useState(() => dayKey(new Date()));
  /** Сдвиг недели или месяца от текущих, в шагах */
  const [shift, setShift] = useState(0);
  const [month, setMonth] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const uid = session.user.id;
      Promise.all([getIncomingOrders(uid), getMasterSlots(uid)]).then(([o, s]) => {
        setOrders(o as OrderWithClient[]);
        setSlots(s);
        setLoading(false);
      });
    }, [session]),
  );

  const byDay = useMemo(() => buildCalendar(orders, slots), [orders, slots]);

  const today = dayKey(new Date());

  /**
   * Дни на экране: семь у недели, вся сетка у месяца.
   *
   * Сетка месяца всегда начинается с понедельника той недели, в которую
   * попало первое число, и тянется полными неделями: иначе последняя строка
   * рвётся посередине и месяц читается как обрубок.
   */
  const cells = useMemo(() => {
    const now = new Date();
    if (!month) {
      const start = addDays(weekStart(now), shift * 7);
      return Array.from({ length: 7 }, (_, i) => addDays(start, i));
    }
    const first = new Date(now.getFullYear(), now.getMonth() + shift, 1);
    const start = weekStart(first);
    const last = new Date(first.getFullYear(), first.getMonth() + 1, 0);
    const total = Math.ceil((last.getDate() + ((first.getDay() + 6) % 7)) / 7) * 7;
    return Array.from({ length: total }, (_, i) => addDays(start, i));
  }, [month, shift]);

  const periodLabel = useMemo(() => {
    if (month) {
      const d = cells[10] ?? cells[0];
      return `${MONTHS_NOM[d.getMonth()]} ${d.getFullYear()}`;
    }
    const from = cells[0];
    const to = cells[6];
    const same = from.getMonth() === to.getMonth();
    return same
      ? `${from.getDate()} — ${to.getDate()} ${MONTHS[to.getMonth()]}`
      : `${from.getDate()} ${MONTHS[from.getMonth()]} — ${to.getDate()} ${MONTHS[to.getMonth()]}`;
  }, [cells, month]);

  /**
   * Что показывать списком.
   *
   * В неделе — дела ОТ выбранного дня и до конца недели: экран должен
   * читаться без нажатий, а «что у меня дальше» и есть тот вопрос, с которым
   * мастер открывает календарь утром. В месяце — только выбранный день:
   * тридцать дней подряд списком уже не читаются.
   */
  /** Выбранный день виден в том, что сейчас показано на экране */
  const pickedShown = cells.some((d) => dayKey(d) === picked);

  /**
   * С какого дня считать «дальше».
   *
   * От выбранного — но только пока он в показанной неделе. Иначе список
   * пустел при листании: выбранным оставалось сегодня, а неделя листалась
   * назад, и «от сегодня и дальше» не попадало в неё ни одним днём. Ушедшая
   * из виду неделя показывается целиком — это ровно то, чего от неё ждут.
   */
  const from = pickedShown ? picked : dayKey(cells[0]);

  /**
   * Заказы с прошедшим сроком — поверх недели.
   *
   * Календарь показывает дела по дням текущей недели, а просроченный заказ
   * стоит на дне, который уже прошёл, — и пропадал из виду совсем. У мастера
   * с заказом, сорванным на три дня, экран писал «До конца недели дел нет,
   * можно взять срочную работу». Это самое срочное, что у него есть, поэтому
   * оно наверху, а не на прошлой неделе.
   */
  const overdue = useMemo(() => overdueOrders(orders), [orders]);

  const groups = useMemo(() => {
    if (month) {
      // В месяце список — про один день, и пока день не выбран, показывать
      // нечего: тридцать дней подряд списком уже не читаются
      if (!pickedShown) return [];
      return [{ key: picked, items: byDay[picked] ?? [] }].filter((g) => g.items.length > 0);
    }
    return cells
      .map(dayKey)
      .filter((k) => k >= from)
      .map((key) => ({ key, items: byDay[key] ?? [] }))
      .filter((g) => g.items.length > 0);
  }, [byDay, cells, from, month, picked, pickedShown]);

  const openOrder = (item: CalendarItem) => {
    if (!item.orderId) return;
    router.push({
      pathname: '/(app)/master/order-details/[orderId]',
      params: { orderId: item.orderId },
    });
  };

  const dayTitle = (key: string) => {
    const [y, m, d] = key.split('-').map(Number);
    const date = new Date(y, m - 1, d);
    if (key === today) return `Сегодня · ${d} ${MONTHS[m - 1]}`;
    return capitalize(`${DAY_NAMES[date.getDay()]}, ${d} ${MONTHS[m - 1]}`);
  };

  if (loading) {
    return (
      <View style={[styles.page, wide && styles.pageWide]}>
        <SectionTitle title="Календарь работ" subtitle="Примерки и сроки сдачи — по дням" />
        <CardsSkeleton count={3} />
      </View>
    );
  }

  /**
   * Страница в своей колонке, с полями.
   *
   * Календарь рисовался прямо в область рядом с колонкой разделов: на
   * мониторе семь дней недели растягивались на 1700 точек и упирались в
   * правый край окна, кнопка «Месяц» прилипала к нему же, а на телефоне
   * крайние дни касались краёв экрана. Остальные разделы кабинета стоят в
   * колонке с полями — теперь и этот.
   */
  return (
    <View style={[styles.page, wide && styles.pageWide]}>
      <Stack.Screen options={{ title: 'Календарь работ', headerShown: !wide }} />
      <SectionTitle title="Календарь работ" subtitle="Примерки и сроки сдачи — по дням" />

      {/* Полоса периода: что показано и чем листать */}
      <View style={styles.periodRow}>
        <Pressable
          style={({ pressed }) => [styles.roundBtn, pressed && styles.pressed]}
          onPress={() => setShift((v) => v - 1)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={month ? 'Прошлый месяц' : 'Прошлая неделя'}
        >
          <ChevronLeft size={18} color={P.ink} strokeWidth={2} />
        </Pressable>

        <Text style={styles.period}>{periodLabel}</Text>

        <Pressable
          style={({ pressed }) => [styles.roundBtn, pressed && styles.pressed]}
          onPress={() => setShift((v) => v + 1)}
          hitSlop={6}
          accessibilityRole="button"
          accessibilityLabel={month ? 'Следующий месяц' : 'Следующая неделя'}
        >
          <ChevronRight size={18} color={P.ink} strokeWidth={2} />
        </Pressable>

        <View style={styles.spacer} />

        {/* Месяц — второй вопрос, а не главный: он под кнопкой, а не рядом
            с неделей вкладками. Вкладки заставляли бы выбирать вид каждый
            раз, хотя в девяти случаях из десяти нужна неделя */}
        <Pressable
          style={({ pressed }) => [styles.viewBtn, month && styles.viewBtnOn, pressed && styles.pressed]}
          onPress={() => {
            setMonth((v) => !v);
            setShift(0);
          }}
          accessibilityRole="button"
          accessibilityState={{ expanded: month }}
        >
          {month ? (
            <CalendarRange size={15} color={P.onFill} strokeWidth={1.9} />
          ) : (
            <CalendarDays size={15} color={P.ink} strokeWidth={1.9} />
          )}
          <Text style={[styles.viewBtnText, month && styles.viewBtnTextOn]}>
            {month ? 'Неделя' : 'Месяц'}
          </Text>
        </Pressable>
      </View>

      {/* Дни: строкой у недели, сеткой у месяца */}
      <View style={month ? styles.grid : styles.strip}>
        {month
          ? WEEKDAYS.map((w) => (
              <View key={`h-${w}`} style={styles.gridHeadCell}>
                <Text style={styles.gridHead}>{w}</Text>
              </View>
            ))
          : null}

        {cells.map((date) => {
          const key = dayKey(date);
          const items = byDay[key] ?? [];
          const on = key === picked;
          const isToday = key === today;
          const outside = month && date.getMonth() !== (cells[10] ?? cells[0]).getMonth();

          return (
            <Pressable
              key={key}
              style={[
                month ? styles.gridCell : styles.stripCell,
                on && (month ? styles.gridCellOn : styles.stripCellOn),
              ]}
              onPress={() => setPicked(key)}
              accessibilityRole="button"
              accessibilityLabel={dayTitle(key)}
            >
              {!month ? (
                <Text style={[styles.stripWd, on && styles.onInk]}>{WEEKDAYS[(date.getDay() + 6) % 7]}</Text>
              ) : null}
              <Text
                style={[
                  month ? styles.gridNum : styles.stripNum,
                  isToday && styles.numToday,
                  outside && styles.numOutside,
                  on && styles.onInk,
                ]}
              >
                {date.getDate()}
              </Text>
              {/* Метки: примерка кружком, срок квадратиком. Форма, а не
                  только цвет: два цветных кружка рядом различаются хуже, и
                  на чёрно-белом экране не различаются вовсе */}
              <View style={styles.marks}>
                {items.some((i) => i.kind === 'fitting') ? (
                  <View style={[styles.markFitting, on && styles.markOn]} />
                ) : null}
                {items.some((i) => i.kind === 'deadline') ? (
                  <View style={[styles.markDeadline, on && styles.markOn]} />
                ) : null}
              </View>
            </Pressable>
          );
        })}
      </View>

      {/* Что значат метки — один раз на экран, а не подписью у каждой */}
      <View style={styles.legend}>
        <View style={styles.legendItem}>
          <View style={styles.markFitting} />
          <Text style={styles.legendText}>примерка</Text>
        </View>
        <View style={styles.legendItem}>
          <View style={styles.markDeadline} />
          <Text style={styles.legendText}>сдать работу</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={styles.list}>
        <OverdueList orders={overdue} />

        {groups.length === 0 ? (
          <EmptyState
            icon={CalendarDays}
            title={
              month
                ? pickedShown
                  ? 'В этот день ничего нет'
                  : 'Выберите день'
                : from === dayKey(cells[0])
                  ? 'На этой неделе дел нет'
                  : 'До конца недели дел нет'
            }
            hint={
              month && !pickedShown
                ? 'Нажмите на день в сетке — покажем, что на него назначено.'
                : overdue.length > 0
                  ? // Советовать «взять срочную работу» при сорванном сроке —
                    // худший совет, который может дать экран
                    'Новых примерок и сроков нет. Сначала — заказы с прошедшим сроком выше.'
                  : 'Ни примерок, ни сроков. Можно взять срочную работу или открыть окно для записи.'
            }
            action={{
              label: 'Окна для записи',
              onPress: () => router.push('/(app)/master/slots'),
            }}
          />
        ) : (
          groups.map((group) => (
            <View key={group.key} style={styles.group}>
              <Text style={styles.groupTitle}>{dayTitle(group.key)}</Text>
              {group.items.map((item) => (
                <Pressable
                  key={item.id}
                  style={({ pressed }) => [styles.item, pressed && styles.pressed]}
                  onPress={() => openOrder(item)}
                  accessibilityRole="button"
                  accessibilityLabel={`${item.what}: ${item.who}`}
                >
                  <View style={styles.itemWhen}>
                    <Text style={[styles.itemTime, item.kind === 'fitting' && styles.itemTimeBrand]}>
                      {item.time ?? 'сдать'}
                    </Text>
                    <Text style={styles.itemKind}>
                      {item.kind === 'fitting' ? 'примерка' : 'срок'}
                    </Text>
                  </View>
                  <View style={styles.itemDivider} />
                  <View style={styles.itemText}>
                    <Text style={styles.itemTitle} numberOfLines={1}>
                      {item.kind === 'fitting' ? item.who : item.what}
                    </Text>
                    <Text style={styles.itemSub} numberOfLines={1}>
                      {item.kind === 'fitting' ? item.what : item.who}
                    </Text>
                  </View>
                  <ChevronRight size={16} color={P.faint} strokeWidth={2} />
                </Pressable>
              ))}
            </View>
          ))
        )}
      </ScrollView>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  page: { flex: 1, paddingHorizontal: Space.lg, paddingTop: Space.sm },
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 1000, width: '100%' },
  periodRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginBottom: Space.md,
  },
  spacer: { flex: 1 },
  period: { ...T.body, color: P.ink, minWidth: 150, textAlign: 'center' },
  roundBtn: {
    width: 34,
    height: 34,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  viewBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    height: 34,
    paddingHorizontal: Space.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  viewBtnOn: { backgroundColor: P.fill, borderColor: P.fill },
  viewBtnText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
  viewBtnTextOn: { color: P.onFill },
  pressed: { backgroundColor: P.bgSoft },

  // ——— неделя строкой ———
  strip: { flexDirection: 'row', gap: Space.xs, marginBottom: Space.md },
  stripCell: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
    paddingVertical: Space.sm,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: P.lineSoft,
    alignItems: 'center',
    gap: 3,
  },
  stripCellOn: { backgroundColor: P.fill, borderColor: P.fill },
  stripWd: { ...T.label, fontSize: 10.5, letterSpacing: 1.1, color: P.faint },
  stripNum: { ...T.number, fontSize: 17, color: P.ink },

  // ——— месяц сеткой ———
  grid: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: Space.md },
  gridHeadCell: { width: `${100 / 7}%`, alignItems: 'center', paddingBottom: Space.xs },
  gridHead: { ...T.label, fontSize: 10.5, letterSpacing: 1.1, color: P.faint },
  gridCell: {
    width: `${100 / 7}%`,
    paddingVertical: Space.sm,
    borderRadius: Radius.lg,
    alignItems: 'center',
    gap: 3,
  },
  gridCellOn: { backgroundColor: P.fill },
  gridNum: { ...T.number, fontSize: 15, color: P.ink },
  numToday: { color: P.brandOnTint, fontFamily: FontFamily.semibold },
  numOutside: { color: P.faint },
  onInk: { color: P.onFill },

  // ——— метки ———
  marks: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 3, height: 6 },
  markFitting: { width: 6, height: 6, borderRadius: Radius.pill, backgroundColor: P.brand },
  markDeadline: { width: 6, height: 6, borderRadius: 1, backgroundColor: P.ink },
  markOn: { backgroundColor: P.onFill },
  legend: { flexDirection: 'row', alignItems: 'center', gap: Space.lg, marginBottom: Space.md },
  legendItem: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 2 },
  legendText: { ...T.meta, fontSize: 12.5 },

  // ——— дела ———
  list: { gap: Space.lg, paddingBottom: Space.xxl },

  group: { gap: Space.sm },
  groupTitle: { ...T.label, color: P.muted },
  item: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    padding: Space.md + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  itemWhen: { width: 56, flexShrink: 0, gap: 1 },
  itemTime: { ...T.price, fontSize: 15, color: P.ink },
  itemTimeBrand: { color: P.brandOnTint },
  itemKind: { ...T.meta, fontSize: 11, color: P.faint },
  itemDivider: { width: 1, alignSelf: 'stretch', backgroundColor: P.lineSoft },
  itemText: { flex: 1, minWidth: 0, gap: 2 },
  itemTitle: { ...T.title, fontSize: 15 },
  itemSub: { ...T.meta, fontSize: 13 },
}));
