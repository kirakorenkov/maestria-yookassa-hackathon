import { Stack, useRouter } from 'expo-router';
import { ChevronRight, ShieldCheck } from 'lucide-react-native';
import { useCallback, useEffect, useState } from 'react';
import { FlatList, Pressable, Text, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { CardsSkeleton } from '@/components/skeletons';
import { PhotoGallery } from '@/components/photo-gallery';
import { useScreenFrame } from '@/components/screen-width';
import { ContentWidth, FontFamily, Radius, Space, type ThemePalette } from '@/constants/design';
import { notifyReportClosed, notifySupportReply } from '@/features/admin/moderation';
import { getAllReports, setReportStatus, type AdminReport } from '@/features/admin/reports-admin';
import { ThreadDialog, type ThreadTarget } from '@/features/admin/ThreadDialog';
import { useAuth } from '@/features/auth/auth-context';
import { ORDER_STATUS_INFO } from '@/features/orders/status';
import { REPORT_REASONS, type ReportStatus } from '@/features/reports/types';
import { getSupportCounts } from '@/features/support/support';
import { countPendingVerifications } from '@/features/verification/verification';
import { formatPast } from '@/lib/dates';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { humanError } from '@/lib/errors';

// Подписи стадий разбора. Цвет несёт только точка — как у статусов заказа.
// Хранится имя цвета, а не код: код застыл бы от светлой темы.
const STATUS_INFO: Record<ReportStatus, { label: string; dot: keyof ThemePalette }> = {
  open: { label: 'Новая', dot: 'warning' },
  in_review: { label: 'В работе', dot: 'brand' },
  resolved: { label: 'Решена', dot: 'success' },
  rejected: { label: 'Отклонена', dot: 'faint' },
};

const FILTERS: { key: ReportStatus | 'all'; label: string }[] = [
  { key: 'open', label: 'Новые' },
  { key: 'in_review', label: 'В работе' },
  { key: 'all', label: 'Все' },
];

// Куда можно перевести жалобу. «Новая» не предлагается: возвращать разбор
// в начало незачем, а лишняя кнопка сбивает.
const NEXT_STATUSES: { key: ReportStatus; label: string }[] = [
  { key: 'in_review', label: 'В работу' },
  { key: 'resolved', label: 'Решена' },
  { key: 'rejected', label: 'Отклонена' },
];

function reasonLabel(value: string): string {
  return REPORT_REASONS.find((r) => r.value === value)?.label ?? value;
}

// «вчера, 14:03» — жалобы разбирают по свежести
const formatWhen = formatPast;

export default function AdminReportsScreen() {
  const styles = useStyles();
  useScreenFrame({ maxWidth: ContentWidth + Space.lg * 2, alignSelf: 'center', paddingHorizontal: Space.lg });
  const { P } = useTheme();
  const { session } = useAuth();
  const [reports, setReports] = useState<AdminReport[]>([]);
  // Сколько сообщений в канале каждого участника — ключ это id человека,
  // а не жалобы: канал общий, а жалоб на человека может быть несколько
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [threadFor, setThreadFor] = useState<ThreadTarget | null>(null);
  const [filter, setFilter] = useState<ReportStatus | 'all'>('open');
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [pendingDocs, setPendingDocs] = useState(0);
  const router = useRouter();

  const load = useCallback(() => {
    countPendingVerifications().then(setPendingDocs);
    getAllReports().then(async (data) => {
      setReports(data);
      setLoading(false);
      const people = data.flatMap((r) => [r.reporter_id, r.reported_id]);
      setCounts(await getSupportCounts([...new Set(people)]));
    });
  }, []);

  useEffect(() => load(), [load]);

  async function handleStatus(report: AdminReport, status: ReportStatus) {
    if (report.status === status) return;
    setErrorMsg(null);
    setBusyId(report.id);
    const { error } = await setReportStatus(report.id, status);
    setBusyId(null);

    if (error) {
      setErrorMsg(`Не удалось сохранить. ${humanError(error)}`);
      return;
    }
    setReports((prev) => prev.map((r) => (r.id === report.id ? { ...r, status } : r)));

    // Закрыли разбор — человек должен об этом узнать. Раньше он видел
    // «Жалоба уже отправлена» до скончания века и считал, что его не слышат.
    if (status === 'resolved' || status === 'rejected') {
      notifyReportClosed(report.reporter_id, status === 'resolved');
    }
  }

  // Сообщение уже сохранено компонентом переписки — здесь только даём знать
  // человеку, что ответ есть, и обновляем счётчик на кнопке
  function handleThreadSent(userId: string, body: string) {
    notifySupportReply(userId, body);
    setCounts((prev) => ({ ...prev, [userId]: (prev[userId] ?? 0) + 1 }));
  }

  const visible = filter === 'all' ? reports : reports.filter((r) => r.status === filter);
  const openCount = reports.filter((r) => r.status === 'open').length;

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Модерация' }} />
        <CardsSkeleton />
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Модерация' }} />
      <View style={styles.container}>
        <View style={styles.head}>
          <Text style={styles.heading}>Жалобы</Text>
          <Text style={styles.meta}>
            {openCount > 0 ? `${openCount} новых · всего ${reports.length}` : `Всего ${reports.length}`}
          </Text>
        </View>

        {/* Проверка документов мастеров — отдельным экраном: там фото
            паспорта и решение, а не переписка, как у жалоб */}
        <Pressable
          style={({ pressed }) => [styles.docsLink, pressed && styles.docsLinkPressed]}
          onPress={() => router.push('/(app)/admin/documents')}
          accessibilityRole="link"
        >
          <ShieldCheck size={17} color={P.ink} strokeWidth={1.8} />
          <Text style={styles.docsLinkText}>Документы мастеров</Text>
          {pendingDocs > 0 ? <Text style={styles.docsCount}>{pendingDocs}</Text> : null}
          <ChevronRight size={16} color={P.faint} strokeWidth={2} />
        </Pressable>

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

        <View style={styles.filters}>
          {FILTERS.map((f) => {
            const active = filter === f.key;
            return (
              <Pressable
                key={f.key}
                style={[styles.chip, active && styles.chipActive]}
                onPress={() => setFilter(f.key)}
              >
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{f.label}</Text>
              </Pressable>
            );
          })}
        </View>

        <FlatList
          data={visible}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <EmptyState
              icon={ShieldCheck}
              title={filter === 'open' ? 'Новых жалоб нет' : 'Здесь пусто'}
              hint="Жалобы приходят с карточки заказа — у клиента и у мастера."
            />
          }
          renderItem={({ item }) => {
            const status = STATUS_INFO[item.status];
            const orderStatus = item.order ? ORDER_STATUS_INFO[item.order.status] : null;
            return (
              <View style={styles.card}>
                <View style={styles.cardTop}>
                  <View style={styles.statusWrap}>
                    <View style={[styles.dot, { backgroundColor: P[status.dot] }]} />
                    <Text style={styles.statusText}>{status.label}</Text>
                  </View>
                  <Text style={styles.when}>{formatWhen(item.created_at)}</Text>
                </View>

                <Text style={styles.reason}>{reasonLabel(item.reason)}</Text>

                {/* Кто на кого — главное, ради чего собирается эта карточка */}
                <View style={styles.sides}>
                  <Side label="Пожаловался" person={item.reporter} />
                  <Side label="На кого" person={item.reported} />
                </View>

                {item.description ? <Text style={styles.desc}>{item.description}</Text> : null}

                <PhotoGallery urls={item.photos} />

                <View style={styles.orderBox}>
                  <Text style={styles.label}>
                    Заказ №{item.order?.number ?? '—'}
                    {orderStatus ? ` · ${orderStatus.label}` : ''}
                  </Text>
                  {item.order?.description ? (
                    <Text style={styles.orderDesc} numberOfLines={3}>
                      {item.order.description}
                    </Text>
                  ) : null}
                </View>

                {/* ——— разбор ——— */}
                <View style={styles.actions}>
                  <View style={styles.statusRow}>
                    {NEXT_STATUSES.map((s) => {
                      const active = item.status === s.key;
                      return (
                        <Pressable
                          key={s.key}
                          style={({ pressed }) => [
                            styles.statusBtn,
                            active && styles.statusBtnActive,
                            pressed && !active && styles.statusBtnPressed,
                          ]}
                          onPress={() => handleStatus(item, s.key)}
                          disabled={active || busyId === item.id}
                        >
                          <Text style={[styles.statusBtnText, active && styles.statusBtnTextActive]}>
                            {s.label}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>

                  {/* У каждого свой канал с поддержкой — открываем нужный */}
                  <View style={styles.statusRow}>
                    <Pressable
                      style={({ pressed }) => [styles.writeBtn, pressed && styles.statusBtnPressed]}
                      onPress={() =>
                        setThreadFor({
                          userId: item.reporter_id,
                          name: item.reporter?.full_name ?? 'Автор жалобы',
                          role: 'пожаловался',
                          orderNumber: item.order?.number,
                        })
                      }
                    >
                      <Text style={styles.writeText}>
                        Автор{counts[item.reporter_id] ? ` · ${counts[item.reporter_id]}` : ''}
                      </Text>
                    </Pressable>
                    <Pressable
                      style={({ pressed }) => [styles.writeBtn, pressed && styles.statusBtnPressed]}
                      onPress={() =>
                        setThreadFor({
                          userId: item.reported_id,
                          name: item.reported?.full_name ?? 'Вторая сторона',
                          role: 'на него жалуются',
                          orderNumber: item.order?.number,
                        })
                      }
                    >
                      <Text style={styles.writeText}>
                        Вторая сторона{counts[item.reported_id] ? ` · ${counts[item.reported_id]}` : ''}
                      </Text>
                    </Pressable>
                  </View>
                </View>
              </View>
            );
          }}
        />

        <ThreadDialog
          target={threadFor}
          senderId={session?.user.id ?? ''}
          onSent={handleThreadSent}
          onClose={() => setThreadFor(null)}
        />
      </View>
    </>
  );
}

// Одна сторона конфликта: имя и телефон для связи
function Side({
  label,
  person,
}: {
  label: string;
  person: { full_name: string; phone: string | null } | null;
}) {
  const styles = useStyles();

  return (
    <View style={styles.side}>
      <Text style={styles.label}>{label}</Text>
      <Text style={styles.sideName}>{person?.full_name ?? 'Профиль удалён'}</Text>
      {person?.phone ? <Text style={styles.sidePhone}>{person.phone}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  container: { flex: 1, paddingHorizontal: Space.lg, backgroundColor: P.bg },

  head: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingTop: Space.lg,
    gap: 2,
  },
  heading: T.h1,
  meta: T.meta,

  docsLink: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    marginTop: Space.md,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
  },
  docsLinkPressed: { backgroundColor: P.bgSoft },
  docsLinkText: { ...T.body, fontSize: 15, fontFamily: FontFamily.medium, color: P.ink, flex: 1 },
  docsCount: {
    ...T.meta,
    fontSize: 12,
    color: P.onBrand,
    backgroundColor: P.brand,
    borderRadius: Radius.pill,
    paddingHorizontal: 7,
    overflow: 'hidden',
    fontFamily: FontFamily.semibold,
  },

  filters: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    gap: Space.sm,
    marginVertical: Space.lg,
  },
  chip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm,
  },
  // Выбранный фильтр — чёрный: это состояние, а не действие
  chipActive: { backgroundColor: P.fill, borderColor: P.fill },
  chipText: { ...T.meta, fontSize: 13.5, color: P.muted },
  chipTextActive: { color: P.onFill, fontFamily: FontFamily.medium },

  list: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingBottom: Space.xl,
    gap: Space.md,
  },

  card: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    padding: Space.lg,
    gap: Space.md,
    backgroundColor: P.surface,
  },
  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Space.sm },
  statusWrap: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  dot: { width: 6, height: 6, borderRadius: 3 },
  statusText: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium },
  when: { ...T.meta, fontSize: 12, color: P.faint },

  reason: { ...T.title, fontSize: 16 },

  sides: {
    flexDirection: 'row',
    gap: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.md,
  },
  side: { flex: 1, gap: 2 },
  label: T.label,
  sideName: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium },
  sidePhone: { ...T.meta, fontSize: 12.5 },

  desc: { ...T.body, fontSize: 14, lineHeight: 21 },

  orderBox: {
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.md,
    gap: Space.xs,
  },
  orderDesc: { ...T.meta, fontSize: 12.5, lineHeight: 18 },

  error: {
    ...T.meta,
    color: P.danger,
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    marginTop: Space.sm,
  },

  // ——— действия по жалобе ———
  actions: { borderTopWidth: 1, borderTopColor: P.lineSoft, paddingTop: Space.md, gap: Space.sm },
  statusRow: { flexDirection: 'row', gap: Space.sm },
  statusBtn: {
    flex: 1,
    paddingVertical: Space.sm + 2,
    alignItems: 'center',
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: P.line,
  },
  // Текущая стадия — чёрная и не нажимается: это состояние, а не действие
  statusBtnActive: { backgroundColor: P.fill, borderColor: P.fill },
  statusBtnPressed: { backgroundColor: P.bgSoft },
  statusBtnText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
  statusBtnTextActive: { color: P.onFill },

  writeBtn: {
    flex: 1,
    paddingVertical: Space.md - 1,
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  writeText: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
}));
