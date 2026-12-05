import { useFocusEffect, useRouter } from 'expo-router';
import {
  Briefcase,
  Calendar,
  ChevronRight,
  Clock,
  CreditCard,
  Eye,
  FileText,
  LifeBuoy,
  MapPin,
  Pencil,
  Scissors,
  ShieldCheck,
  User,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { DocumentsBadge } from '@/components/documents-badge';
import { formatRating } from '@/components/rating';
import { Tag, TagRow } from '@/components/tag';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { ADMIN_ROUTE } from '@/features/admin/admin';
import { useModerationAlerts } from '@/features/admin/use-moderation-alerts';
import { useAuth } from '@/features/auth/auth-context';
import { formatSlot, getFreeSlots, getMasterBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { masterLevelByOrders } from '@/features/masters/constants';
import { getMyMasterProfile } from '@/features/masters/masters';
import { hasServiceInfo } from '@/features/masters/services';
import { type MasterProfile } from '@/features/masters/types';
import { getIncomingOrders, type OrderWithClient } from '@/features/orders/orders';
import { formatResponseShort } from '@/features/orders/response-time';
import { Avatar } from '@/features/profile/ProfileShell';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { useAvatarUpload } from '@/features/profile/use-avatar-upload';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { useScrollTop } from '@/hooks/use-scroll-top';

/**
 * Обзор кабинета мастера.
 *
 * Экран был анкетой: аватар, имя, город, два факта и столбик строк-настроек.
 * Мастер приходит сюда за другим — посмотреть, как идут дела и всё ли в
 * порядке с карточкой, по которой его находят.
 *
 * Поэтому сверху числа (выполнено, в работе, рейтинг, срок ответа), под
 * ними уровень с прогрессом, а дальше две карточки: что показывает
 * карточка клиентам и что с ближайшими примерками.
 */
export default function MasterProfileScreen() {
  return (
    <ProfileShell>
      <MasterProfileScreenBody />
    </ProfileShell>
  );
}

function MasterProfileScreenBody() {
  const scrollTop = useScrollTop();
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { profile, session, isAdmin, signOut } = useAuth();
  const alerts = useModerationAlerts();
  const { pick: handlePickAvatar, cropper, busy: uploading } = useAvatarUpload();

  const wide = width >= WideScreen;

  const [master, setMaster] = useState<MasterProfile | null>(null);
  const [orders, setOrders] = useState<OrderWithClient[]>([]);
  const [bookings, setBookings] = useState<Record<string, FittingSlot>>({});
  const [freeSlots, setFreeSlots] = useState<FittingSlot[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const userId = session.user.id;
      let alive = true;

      getMyMasterProfile(userId).then((data) => alive && setMaster(data));
      getIncomingOrders(userId).then((list) => alive && setOrders(list));
      getMasterBookings(userId).then((map) => alive && setBookings(map));
      getFreeSlots(userId).then((slots) => alive && setFreeSlots(slots));

      return () => {
        alive = false;
      };
    }, [session]),
  );

  // «Любые типы одежды» — тоже заполненный ответ, тегов при нём нет
  const filled = !!master && hasServiceInfo(master);

  const completed = orders.filter((order) => order.status === 'completed').length;
  const active = orders.filter((order) =>
    ['accepted', 'in_progress'].includes(order.status),
  ).length;

  // Уровень и прогресс — по числу выполненных заказов
  const { current: levelInfo, next } = masterLevelByOrders(completed);
  const progress = next ? Math.min(1, completed / next.min) : 1;

  /**
   * Ближайшие примерки: занятые окна и свободные — вперемешку по дате.
   *
   * Мастеру важно не «сколько окон», а что будет на этой неделе: где придёт
   * человек, а где окно стоит пустым. Раздельными списками это сравнить
   * нельзя, поэтому один список по времени.
   */
  const upcoming = [
    ...Object.entries(bookings).map(([orderId, slot]) => ({
      id: slot.id,
      at: slot.starts_at,
      who: orders.find((order) => order.id === orderId)?.client?.full_name ?? 'Клиент',
      what: orders.find((order) => order.id === orderId)?.description ?? '',
      free: false,
    })),
    ...freeSlots.map((slot) => ({ id: slot.id, at: slot.starts_at, who: 'Свободное окно', what: '', free: true })),
  ]
    .filter((row) => new Date(row.at).getTime() > Date.now())
    .sort((a, b) => a.at.localeCompare(b.at))
    .slice(0, 4);

  /** Кого позвали на примерку, а он ещё не выбрал время */
  const waitingFitting = orders.filter(
    (order) => order.status === 'in_progress' && order.fitting_invited && !bookings[order.id],
  ).length;

  /**
   * Срок ответа — той же меркой, что видит клиент в каталоге.
   *
   * Пусто, пока ответов слишком мало: по одной заявке средний срок
   * означает не «мастер быстрый», а «данных нет».
   */
  const response = master
    ? formatResponseShort(master.response_minutes, master.answered_orders)?.replace('ответ ', '')
    : null;
  const statCount = 2 + (master && master.reviews_count > 0 ? 1 : 0) + (response ? 1 : 0);

  return (
    <ScrollView
      ref={scrollTop}
      contentContainerStyle={[
        styles.page,
        wide ? styles.pageWide : { paddingTop: insets.top + Space.xl },
      ]}
    >
      {/* ——— кто вы ——— */}
      <View style={[styles.head, !wide && styles.headNarrow]}>
        <Pressable onPress={handlePickAvatar} disabled={uploading} style={styles.avatarWrap}>
          <Avatar url={profile?.avatar_url} name={profile?.full_name} size={wide ? 84 : 64} />
          {uploading ? (
            <View style={styles.avatarLoading}>
              <ActivityIndicator color={P.onBrand} />
            </View>
          ) : null}
          <View style={[styles.avatarBadge, !wide && styles.avatarBadgeNarrow]}>
            <Pencil size={wide ? 12 : 11} color={P.onBrand} strokeWidth={2.4} />
          </View>
        </Pressable>

        <View style={styles.headText}>
          <View style={styles.nameRow}>
            <Text style={[styles.name, !wide && styles.nameNarrow]} numberOfLines={1}>
              {profile?.full_name?.trim() || 'Без имени'}
            </Text>
            {/* Уровень рядом с именем: он и есть то, что видит клиент */}
            <View style={styles.levelChip}>
              <ShieldCheck size={13} color={P[levelInfo.color]} strokeWidth={2} />
              <Text style={[styles.levelChipText, { color: P[levelInfo.color] }]}>
                {levelInfo.label}
              </Text>
            </View>
          </View>

          <View style={styles.meta}>
            {profile?.city ? (
              <View style={styles.metaItem}>
                <MapPin size={14} color={P.muted} strokeWidth={1.8} />
                <Text style={styles.metaText}>{profile.city}</Text>
              </View>
            ) : null}
            {master?.documents_verified_at ? (
              <DocumentsBadge kind={master.documents_kind} verifiedAt={master.documents_verified_at} />
            ) : null}
            {wide && profile?.created_at ? (
              <Text style={styles.metaFaint}>В Maestria с {formatMonthYear(profile.created_at)}</Text>
            ) : null}
            {master ? (
              <View style={styles.metaItem}>
                <View
                  style={[styles.dot, master.accepts_orders ? styles.dotFree : styles.dotPaused]}
                />
                <Text
                  style={[
                    styles.metaText,
                    master.accepts_orders ? styles.textFree : styles.textPaused,
                  ]}
                >
                  {master.accepts_orders ? 'Принимаю заказы' : 'Заказы на паузе'}
                </Text>
              </View>
            ) : null}
          </View>
        </View>

        {wide ? (
          <View style={styles.headActions}>
            {filled ? (
              <Pressable
                style={({ pressed }) => [styles.ghostBtn, pressed && styles.ghostPressed]}
                onPress={() => router.push('/(app)/master/preview')}
              >
                <Eye size={15} color={P.ink} strokeWidth={1.8} />
                <Text style={styles.ghostText}>Как видят клиенты</Text>
              </Pressable>
            ) : null}
            <Pressable
              style={({ pressed }) => [styles.brandBtn, pressed && styles.brandPressed]}
              onPress={() => router.push('/(app)/master/edit-profile')}
            >
              <Text style={styles.brandText}>
                {filled ? 'Редактировать карточку' : 'Заполнить карточку'}
              </Text>
            </Pressable>
          </View>
        ) : null}
      </View>

      {/* ——— числа ———
          Показываем, только когда есть о чём говорить: у новичка это были бы
          четыре нуля и прочерк вместо рейтинга */}
      {orders.length > 0 ? (
        <View style={[styles.stats, !wide && styles.statsNarrow]}>
          {/* На телефоне ячейки встают по две в ряд. При нечётном числе
              последняя растягивается на весь ряд — иначе рядом с ней зияла
              пустая клетка, будто одно число не загрузилось */}
          <Stat label="Выполнено" value={String(completed)} wide={wide} />
          <View style={[styles.statLine, !wide && styles.statLineNarrow]} />
          <Stat label="В работе" value={String(active)} wide={wide} />
          {master && master.reviews_count > 0 ? (
            <>
              <View style={[styles.statLine, !wide && styles.statLineNarrow]} />
              <Stat
                label="Рейтинг"
                value={formatRating(master.rating)}
                wide={wide}
                full={!wide && !response && statCount % 2 === 1}
              />
            </>
          ) : null}
          {response ? (
            <>
              <View style={[styles.statLine, !wide && styles.statLineNarrow]} />
              <Stat label="Ответ" value={response} wide={wide} full={!wide && statCount % 2 === 1} />
            </>
          ) : null}
        </View>
      ) : null}

      {/* ——— уровень ———
          Не «достижение», а объяснение: клиент видит этот значок в каталоге,
          и мастеру полезно знать, сколько до следующего */}
      {next ? (
        <View style={styles.levelCard}>
          <View style={styles.levelTop}>
            {/* Свой уровень уже написан значком у имени — здесь только путь
                до следующего. Раньше «Начинающий» стоял дважды, одно под другим */}
            <Text style={styles.levelName}>До уровня «{next.label}»</Text>
            <Text style={styles.levelCaption}>
              {completed} из {next.min} заказов
            </Text>
          </View>
          <View style={styles.progressTrack}>
            <View
              style={[
                styles.progressFill,
                { width: `${progress * 100}%`, backgroundColor: P[levelInfo.color] },
              ]}
            />
          </View>
        </View>
      ) : null}

      {/* ——— две карточки ——— */}
      <View style={[styles.grid, !wide && styles.gridNarrow]}>
        <Pressable
          style={({ pressed }) => [
            styles.card,
            !wide && styles.cardNarrow,
            pressed && styles.cardPressed,
          ]}
          onPress={() => router.push('/(app)/master/edit-profile')}
          accessibilityRole="link"
        >
          <View style={styles.cardHead}>
            <FileText size={18} color={P.ink} strokeWidth={1.8} />
            <Text style={styles.cardTitle}>Карточка мастера</Text>
            <ChevronRight size={17} color={P.faint} strokeWidth={2} />
          </View>

          {filled ? (
            <>
              {(master!.specializations ?? []).length > 0 ? (
                <View style={styles.detailBlock}>
                  <Text style={styles.detailLabel}>Для кого шью</Text>
                  <TagRow>
                    {master!.specializations.map((s) => (
                      <Tag key={s} label={s} />
                    ))}
                  </TagRow>
                </View>
              ) : null}

              <View style={styles.detailBlock}>
                <Text style={styles.detailLabel}>Что шью</Text>
                {master!.works_any_type ? (
                  <Text style={styles.anyType}>Любые типы одежды</Text>
                ) : (
                  <TagRow>
                    {master!.services.map((s) => (
                      <Tag key={s} label={s} />
                    ))}
                  </TagRow>
                )}
              </View>

              <TagRow>
                {master!.experience_years > 0 ? (
                  <Tag
                    icon={<Briefcase size={14} color={P.muted} />}
                    label={`${master!.experience_years} ${plural(master!.experience_years, 'год', 'года', 'лет')}`}
                  />
                ) : null}
                {master!.price_from != null ? (
                  <Tag
                    icon={<CreditCard size={14} color={P.muted} />}
                    label={`от ${master!.price_from.toLocaleString('ru-RU')} ₽`}
                  />
                ) : null}
                {master!.turnaround_days != null ? (
                  <Tag
                    icon={<Clock size={14} color={P.muted} />}
                    label={`~${master!.turnaround_days} дн`}
                  />
                ) : null}
              </TagRow>
            </>
          ) : (
            <Text style={styles.cardText}>
              Карточка не заполнена — в каталоге вас не найдут. Это первое, что стоит сделать.
            </Text>
          )}
        </Pressable>

        <Pressable
          style={({ pressed }) => [
            styles.card,
            !wide && styles.cardNarrow,
            pressed && styles.cardPressed,
          ]}
          onPress={() => router.push('/(app)/master/slots')}
          accessibilityRole="link"
        >
          <View style={styles.cardHead}>
            <Calendar size={18} color={P.ink} strokeWidth={1.8} />
            <Text style={styles.cardTitle}>Ближайшие примерки</Text>
            <ChevronRight size={17} color={P.faint} strokeWidth={2} />
          </View>

          {upcoming.length === 0 ? (
            <Text style={styles.cardText}>
              {freeSlots.length === 0
                ? 'Свободных окон нет — клиенты не могут записаться на примерку'
                : 'Записей пока нет. Свободные окна открыты'}
            </Text>
          ) : (
            upcoming.map((row) => (
              <View key={row.id} style={styles.slotRow}>
                <Text style={styles.slotWhen}>{formatSlot(row.at)}</Text>
                <Text style={styles.slotWho} numberOfLines={1}>
                  {row.free ? row.who : `${row.who}${row.what ? ` · ${shortItem(row.what)}` : ''}`}
                </Text>
                <Text style={[styles.slotStatus, row.free && styles.slotStatusFree]}>
                  {row.free ? 'открыто' : 'записан'}
                </Text>
              </View>
            ))
          )}

          {waitingFitting > 0 ? (
            <Text style={styles.slotWaiting}>
              {waitingFitting}{' '}
              {plural(waitingFitting, 'клиент ещё не выбрал', 'клиента ещё не выбрали', 'клиентов ещё не выбрали')}{' '}
              время
            </Text>
          ) : null}
        </Pressable>
      </View>

      {/* ——— разделы и выход: только на телефоне ———
          На широком окне всё это стоит в колонке слева, и второй такой же
          список под карточками был бы её копией */}
      {!wide ? (
        <>
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [styles.brandBtn, pressed && styles.brandPressed]}
              onPress={() => router.push('/(app)/master/edit-profile')}
            >
              <Text style={styles.brandText}>
                {filled ? 'Редактировать карточку' : 'Заполнить карточку'}
              </Text>
            </Pressable>
            {filled ? (
              <Pressable
                style={({ pressed }) => [styles.ghostBtn, pressed && styles.ghostPressed]}
                onPress={() => router.push('/(app)/master/preview')}
              >
                <Eye size={15} color={P.ink} strokeWidth={1.8} />
                <Text style={styles.ghostText}>Как видят клиенты</Text>
              </Pressable>
            ) : null}
          </View>

          <View style={styles.rows}>
            <Row icon={User} label="Личные данные" onPress={() => router.push('/(app)/master/personal')} />
            <Row
              icon={ShieldCheck}
              label="Проверка документов"
              onPress={() => router.push('/(app)/master/documents')}
            />
            <Row icon={Calendar} label="Слоты для примерки" onPress={() => router.push('/(app)/master/slots')} />
            <Row icon={Scissors} label="Ремонт и подгонка" onPress={() => router.push('/(app)/master/services')} />
            <Row icon={ShieldCheck} label="Аккаунт" onPress={() => router.push('/(app)/master/account')} />
            <Row icon={LifeBuoy} label="Поддержка" onPress={() => router.push('/(app)/master/support')} />
            {isAdmin ? (
              <Row
                icon={ShieldCheck}
                label="Модерация"
                badge={alerts.total}
                onPress={() => router.push(ADMIN_ROUTE)}
              />
            ) : null}
          </View>

          <Pressable
            style={({ pressed }) => [styles.logout, pressed && styles.ghostPressed]}
            onPress={signOut}
          >
            <Text style={styles.logoutText}>Выйти</Text>
          </Pressable>
        </>
      ) : null}

      {cropper}
    </ScrollView>
  );
}

function Stat({
  label,
  value,
  wide,
  full,
}: {
  label: string;
  value: string;
  wide: boolean;
  /** Во весь ряд — последняя ячейка при нечётном числе на телефоне */
  full?: boolean;
}) {
  const styles = useStyles();

  return (
    <View style={[styles.stat, !wide && styles.statNarrow, full && styles.statFull]}>
      <Text style={[styles.statLabel, !wide && styles.statLabelNarrow]}>{label}</Text>
      <Text style={[styles.statValue, !wide && styles.statValueNarrow]} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function Row({
  icon: Icon,
  label,
  badge,
  onPress,
}: {
  icon: LucideIcon;
  label: string;
  badge?: number;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable
      style={({ pressed }) => [styles.row, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityRole="link"
    >
      <Icon size={17} color={P.faint} strokeWidth={1.8} />
      <Text style={styles.rowLabel}>{label}</Text>
      {badge ? (
        <View style={styles.rowBadge}>
          <Text style={styles.rowBadgeText}>{badge}</Text>
        </View>
      ) : null}
      <ChevronRight size={17} color={P.faint} strokeWidth={2} />
    </Pressable>
  );
}

/** Первая мысль из описания заказа — чтобы строка примерки не разбухала */
function shortItem(description: string): string {
  const line = description.trim().replace(/\s+/g, ' ');
  return line.length > 28 ? `${line.slice(0, 28).trimEnd()}…` : line;
}

function formatMonthYear(iso: string): string {
  return new Date(iso).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  page: { paddingHorizontal: Space.lg, paddingBottom: 48, gap: Space.lg + 2 },
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 1000, gap: 28 },

  // ——— шапка ———
  head: { flexDirection: 'row', alignItems: 'center', gap: Space.xl },
  headNarrow: { gap: Space.lg },
  headText: { flex: 1, gap: Space.xs + 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space.sm + 2 },
  name: { ...T.h1, fontSize: 28, flexShrink: 1 },
  nameNarrow: { fontSize: 22 },
  levelChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    paddingVertical: 5,
    paddingHorizontal: 10,
    borderRadius: Radius.pill,
    backgroundColor: P.sand,
  },
  levelChipText: { ...T.meta, fontSize: 12, fontFamily: FontFamily.medium },

  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space.md + 2 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 2 },
  metaText: { ...T.meta, fontSize: 13, color: P.muted },
  metaFaint: { ...T.meta, fontSize: 13 },
  dot: { width: 7, height: 7, borderRadius: Radius.pill },
  dotFree: { backgroundColor: P.success },
  dotPaused: { backgroundColor: P.warning },
  textFree: { color: P.success },
  textPaused: { color: P.warning },

  avatarWrap: { position: 'relative' },
  avatarLoading: {
    position: 'absolute',
    left: 0,
    right: 0,
    top: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(20, 18, 16, 0.35)',
  },
  avatarBadge: {
    position: 'absolute',
    right: 0,
    bottom: 0,
    width: 26,
    height: 26,
    borderRadius: Radius.pill,
    backgroundColor: P.brand,
    borderWidth: 2,
    borderColor: P.bg,
    alignItems: 'center',
    justifyContent: 'center',
  },
  avatarBadgeNarrow: { width: 24, height: 24 },

  headActions: { flexDirection: 'row', alignItems: 'center', gap: Space.sm + 2 },
  actions: { flexDirection: 'row', gap: Space.sm + 2 },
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
  ghostPressed: { backgroundColor: P.sand },
  ghostText: { ...T.button, fontSize: 14, color: P.ink },
  brandBtn: {
    flex: 1,
    height: 38,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  brandPressed: { backgroundColor: P.brandPress },
  brandText: { ...T.button, fontSize: 14, color: P.onBrand },

  // ——— числа ———
  stats: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    overflow: 'hidden',
  },
  statsNarrow: { flexWrap: 'wrap', borderRadius: Radius.lg },
  statLine: { width: 1, backgroundColor: P.line },
  statLineNarrow: { display: 'none' },
  stat: { flex: 1, gap: Space.xs + 2, paddingVertical: 18, paddingHorizontal: 20 },
  // На телефоне четыре ячейки встают по две в ряд: в одну строку значение
  // «за 2–3 часа» сжимается до многоточия
  statNarrow: { flexBasis: '50%', flexGrow: 0, padding: Space.md, gap: Space.xs },
  statFull: { flexBasis: '100%' },
  statLabel: { ...T.label, color: P.faint },
  statLabelNarrow: { fontSize: 10, letterSpacing: 1.1 },
  statValue: { ...T.h2, fontSize: 24, fontFamily: FontFamily.medium },
  statValueNarrow: { fontSize: 17 },

  // ——— уровень ———
  levelCard: {
    gap: Space.md,
    padding: Space.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
  },
  levelTop: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    flexWrap: 'wrap',
    gap: Space.sm,
  },
  levelName: { ...T.body, fontSize: 15, fontFamily: FontFamily.semibold },
  levelCaption: { ...T.meta, fontSize: 13, color: P.muted },
  progressTrack: { height: 4, borderRadius: 2, backgroundColor: P.lineSoft, overflow: 'hidden' },
  progressFill: { height: '100%' },

  // ——— карточки ———
  grid: { flexDirection: 'row', gap: Space.lg, alignItems: 'stretch' },
  gridNarrow: { flexDirection: 'column' },
  /**
   * В столбик карточка растёт по содержимому.
   *
   * `flex: 1` нужен карточкам в ряду — чтобы обе были одной высоты. В
   * столбике же он делает основу нулевой и разрешает карточке сжаться ниже
   * своего содержимого: на телефоне плашка «от 4 000 ₽» вываливалась за
   * нижнюю рамку и налезала на карточку примерок.
   */
  cardNarrow: { flexGrow: 0, flexShrink: 0, flexBasis: 'auto' },
  card: {
    flex: 1,
    gap: Space.md + 2,
    padding: Space.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  cardPressed: { backgroundColor: P.bgSoft },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Space.sm + 2 },
  cardTitle: { ...T.title, flex: 1 },
  cardText: { ...T.meta, fontSize: 13, lineHeight: 19.5, color: P.muted },

  detailBlock: { gap: Space.sm },
  detailLabel: { ...T.meta, fontSize: 12.5 },
  anyType: { ...T.body, fontSize: 14, color: P.ink },

  slotRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  // Дата фиксированной ширины: столбик дат читается сверху вниз, а рваный
  // край превращает список в кашу
  slotWhen: { ...T.meta, width: 118, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.medium },
  slotWho: { ...T.body, flex: 1, fontSize: 13.5, color: P.ink2 },
  slotStatus: { ...T.meta, fontSize: 12.5, color: P.success },
  slotStatusFree: { color: P.faint },
  slotWaiting: { ...T.meta, fontSize: 12.5, color: P.warning },

  // ——— строки на телефоне ———
  rows: { borderTopWidth: 1, borderTopColor: P.line },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: 48,
    paddingVertical: 15,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  rowLabel: { ...T.body, flex: 1, fontSize: 15 },
  rowBadge: {
    minWidth: 20,
    paddingHorizontal: 6,
    height: 20,
    borderRadius: Radius.pill,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  rowBadgeText: { ...T.meta, fontSize: 11.5, color: P.onBrand, fontFamily: FontFamily.semibold },

  logout: {
    height: ControlHeight,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  logoutText: { ...T.button, fontSize: 14, color: P.ink },
}));
