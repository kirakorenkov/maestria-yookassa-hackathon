import { Stack, useFocusEffect, useRouter } from 'expo-router';
import { CalendarCheck, ChevronRight, Scissors } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { useScreenFrame } from '@/components/screen-width';
import { CardsSkeleton } from '@/components/skeletons';
import { FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getMasterSlots } from '@/features/fittings/fittings';
import { getIncomingOrders, type OrderWithClient } from '@/features/orders/orders';
import { OverdueList, overdueOrders } from '@/features/orders/OverdueList';
import { deadlineWhen } from '@/features/orders/status';
import { SectionTitle } from '@/components/section-title';
import {
  buildWorkload,
  firstFreeWeek,
  formatWeek,
  weekTitle,
  type WeekLoad,
} from '@/features/orders/workload';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * «Сколько я на себя взял» — загрузка на ближайшие недели.
 *
 * Мастер держал это в голове и потому регулярно ошибался: три заказа со
 * сроком в одну неделю по отдельности выглядят безобидно. Срыв срока — самый
 * быстрый способ потерять репутацию, и почти всегда он случается не от
 * жадности, а от отсутствия картины.
 *
 * Экран был столбиком недель, где каждая выглядела одинаково важной. Теперь
 * сверху один ответ — «когда смогу взяться», под ним полоса шести недель,
 * где занятость видна высотой, и только потом подробности ближайших двух.
 */
export default function MasterWorkloadScreen() {
  return (
    <ProfileShell>
      <MasterWorkloadScreenBody />
    </ProfileShell>
  );
}

function MasterWorkloadScreenBody() {
  const styles = useStyles();
  const { P } = useTheme();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;
  useScreenFrame([styles.page, wide && styles.pageWide]);

  const router = useRouter();
  const { session } = useAuth();
  const [weeks, setWeeks] = useState<WeekLoad[]>([]);
  const [overdue, setOverdue] = useState<OrderWithClient[]>([]);
  const [loading, setLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const uid = session.user.id;
      Promise.all([getIncomingOrders(uid), getMasterSlots(uid)]).then(([orders, slots]) => {
        setWeeks(buildWorkload(orders as OrderWithClient[], slots));
        setOverdue(overdueOrders(orders as OrderWithClient[]));
        setLoading(false);
      });
    }, [session]),
  );

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Моя загрузка', headerShown: !wide }} />
        <CardsSkeleton count={3} />
      </>
    );
  }

  const free = firstFreeWeek(weeks);
  const total = weeks.reduce((sum, w) => sum + w.deadlines.length, 0);
  const fittings = weeks.reduce((sum, w) => sum + w.fittings, 0);
  // Показываем подробно две ближайшие недели: дальше подробности не нужны,
  // там достаточно высоты полосы
  const detailed = wide ? weeks.slice(0, 2) : weeks.slice(0, 2);
  const shown = wide ? weeks : weeks.slice(0, 4);

  return (
    <ScrollView contentContainerStyle={[styles.page, wide && styles.pageWide]}>
      <SectionTitle
        title="Моя загрузка"
        subtitle="Сколько сдач и примерок впереди — чтобы не обещать срок вслепую"
      />

      <OverdueList orders={overdue} />

      {total === 0 && fittings === 0 && overdue.length > 0 ? (
        // Впереди пусто, но просроченное есть — «ничего не назначено» было
        // бы неправдой: заказ в работе, и он самый срочный
        <Text style={styles.onlyOverdue}>
          Других сдач и примерок впереди нет. Когда сдадите просроченное, можно брать новые заказы.
        </Text>
      ) : total === 0 && fittings === 0 ? (
        <EmptyState
          icon={Scissors}
          title="Пока ничего не назначено"
          hint="Здесь появятся недели со сроками сдачи и примерками — будет видно, когда вы свободны."
        />
      ) : (
        <>
          {/* ——— один ответ ———
              Именно это число мастер называет клиенту, и до сих пор называл
              по памяти */}
          <View style={styles.answer}>
            <View style={styles.answerText}>
              <Text style={styles.answerLabel}>Когда смогу взяться</Text>
              <Text style={[styles.answerValue, !wide && styles.answerValueNarrow]}>
                {free ? freeAnswer(free.start, weeks.indexOf(free)) : 'ближайшие недели заняты'}
              </Text>
              {free ? (
                <Text style={styles.answerHint}>
                  Неделя {formatWeek(free.start)} свободна: ни сдач, ни примерок.
                </Text>
              ) : (
                <Text style={styles.answerHint}>
                  На шесть недель вперёд свободных недель нет — беритесь за срочное осторожно.
                </Text>
              )}
            </View>

            <View style={styles.answerNumbers}>
              <View style={styles.answerNumber}>
                <Text style={styles.answerNumberLabel}>Сдач всего</Text>
                <Text style={styles.answerNumberValue}>{total}</Text>
              </View>
              <View style={styles.answerNumber}>
                <Text style={styles.answerNumberLabel}>Примерок</Text>
                <Text style={styles.answerNumberValue}>{fittings}</Text>
              </View>
            </View>
          </View>

          {/* ——— полоса недель ———
              Высота отвечает раньше цифр: три недели подряд с высокими
              полосами видно, не читая подписей */}
          <View style={styles.card}>
            <View style={styles.cardHead}>
              <Text style={styles.cardLabel}>
                {shown.length} {plural(shown.length, 'неделя', 'недели', 'недель')} вперёд
              </Text>
              <Text style={styles.cardNote}>
                Считаются принятые заказы и заказы в работе, у которых назначен срок
              </Text>
            </View>

            <View style={styles.bars}>
              {shown.map((week, index) => {
                const count = week.deadlines.length;
                const height = wide ? (count === 0 ? 10 : count <= 2 ? 44 : 88) : count === 0 ? 8 : count <= 2 ? 32 : 64;
                return (
                  <View key={week.start.toISOString()} style={styles.barColumn}>
                    <View style={[styles.barArea, !wide && styles.barAreaNarrow]}>
                      <View
                        style={[
                          styles.bar,
                          { height },
                          count === 0
                            ? styles.barEmpty
                            : count <= 2
                              ? styles.barSome
                              : styles.barBusy,
                        ]}
                      />
                    </View>
                    <Text style={styles.barTitle} numberOfLines={1}>
                      {weekTitle(week.start, index)}
                    </Text>
                    <Text
                      style={[
                        styles.barCount,
                        count === 0 && styles.barCountFree,
                        count > 2 && styles.barCountBusy,
                      ]}
                      numberOfLines={1}
                    >
                      {count === 0
                        ? 'свободно'
                        : `${count} ${plural(count, 'сдача', 'сдачи', 'сдач')}`}
                      {week.fittings > 0 ? ` · ${week.fittings} прим.` : ''}
                    </Text>
                  </View>
                );
              })}
            </View>
          </View>

          {/* ——— ближайшие недели подробно ——— */}
          <View style={[styles.pair, !wide && styles.pairNarrow]}>
            {detailed.map((week, index) => (
              <View key={week.start.toISOString()} style={styles.card}>
                <View style={styles.cardHead}>
                  <Text style={styles.cardTitle}>{weekTitle(week.start, index)}</Text>
                  <Text style={[styles.cardNote, week.busy && styles.textBusy]}>
                    {week.deadlines.length === 0
                      ? 'свободно'
                      : `${week.deadlines.length} ${plural(week.deadlines.length, 'сдача', 'сдачи', 'сдач')}`}
                    {week.fittings > 0
                      ? ` · ${week.fittings} ${plural(week.fittings, 'примерка', 'примерки', 'примерок')}`
                      : ''}
                  </Text>
                </View>

                {week.deadlines.length === 0 ? (
                  <Text style={styles.cardText}>
                    Место есть: можно взять срочный заказ.
                  </Text>
                ) : (
                  week.deadlines.map((d) => (
                    <Pressable
                      key={d.orderId}
                      style={({ pressed }) => [styles.order, pressed && styles.pressedSoft]}
                      onPress={() =>
                        router.push({
                          pathname: '/(app)/master/order-details/[orderId]',
                          params: { orderId: d.orderId },
                        })
                      }
                    >
                      <CalendarCheck size={15} color={P.faint} strokeWidth={1.8} />
                      <Text style={styles.orderText} numberOfLines={1}>
                        №{d.number} · {d.clientName} · {deadlineWhen(d.deadline)}
                      </Text>
                      <ChevronRight size={15} color={P.faint} strokeWidth={2} />
                    </Pressable>
                  ))
                )}
              </View>
            ))}
          </View>
        </>
      )}
    </ScrollView>
  );
}

/**
 * Главный ответ строкой: «с 31 августа».
 *
 * Раньше здесь стояло название недели («следующая»), и крупным кеглем оно
 * читалось обрывком фразы, а не ответом. Мастер называет клиенту дату —
 * её и показываем; название недели остаётся ниже, в пояснении.
 */
function freeAnswer(start: Date, index: number): string {
  if (index === 0) return 'на этой неделе';
  const day = start.getDate();
  const month = start.toLocaleDateString('ru-RU', { month: 'long' });
  return `с ${day} ${month}`;
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  page: { paddingHorizontal: Space.lg, paddingBottom: 48, gap: Space.md + 2, backgroundColor: P.bg },
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 1000, gap: Space.lg },
  onlyOverdue: { ...T.body, color: P.muted },
  title: { ...T.h1, fontSize: 28 },

  // ——— ответ ———
  answer: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Space.lg,
    padding: 26,
    borderRadius: Radius.xl,
    backgroundColor: P.sand,
  },
  answerText: { flexShrink: 1, gap: Space.sm - 2, minWidth: 220 },
  answerLabel: { ...T.label, color: P.faint },
  answerValue: { ...T.h1, fontSize: 32, letterSpacing: -1, fontFamily: FontFamily.semibold },
  answerValueNarrow: { fontSize: 26 },
  answerHint: { ...T.body, fontSize: 14, lineHeight: 21, color: P.ink2 },
  answerNumbers: { flexDirection: 'row', gap: Space.xl },
  answerNumber: { gap: Space.xs },
  answerNumberLabel: { ...T.label, color: P.faint },
  answerNumberValue: { ...T.h2, fontSize: 24, fontFamily: FontFamily.medium },

  // ——— карточки ———
  card: {
    flex: 1,
    gap: Space.md + 2,
    padding: Space.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  cardHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  cardLabel: { ...T.label, color: P.faint },
  cardTitle: T.title,
  cardNote: { ...T.meta, flexShrink: 1, fontSize: 12.5, textAlign: 'right' },
  cardText: { ...T.meta, fontSize: 13, lineHeight: 19.5, color: P.muted },
  textBusy: { color: P.warning },

  // ——— полоса недель ———
  bars: { flexDirection: 'row', alignItems: 'flex-end', gap: Space.md + 2 },
  barColumn: { flex: 1, gap: Space.sm - 2 },
  barArea: { height: 132, justifyContent: 'flex-end' },
  barAreaNarrow: { height: 88 },
  bar: { width: '100%', borderRadius: Radius.sm },
  barEmpty: { backgroundColor: P.lineSoft },
  // Тёплый серый из шкалы сметы: занятость — не тревога, а просто «занято»
  barSome: { backgroundColor: P.shareFabric },
  barBusy: { backgroundColor: P.warning },
  barTitle: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
  barCount: { ...T.meta, fontSize: 12.5 },
  barCountFree: { color: P.success },
  barCountBusy: { color: P.warning },

  pair: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.lg },
  pairNarrow: { flexDirection: 'column', alignItems: 'stretch' },

  order: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    padding: 13,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
  },
  orderText: { ...T.body, flex: 1, fontSize: 13.5 },
  pressedSoft: { backgroundColor: P.sand },
}));
