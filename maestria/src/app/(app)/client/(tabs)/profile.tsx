import { useFocusEffect, useRouter } from 'expo-router';
import {
  ChevronRight,
  Heart,
  LifeBuoy,
  MapPin,
  Pencil,
  Ruler,
  ShieldCheck,
  Shirt,
  User,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { OrderPhoto } from '@/components/order-photo';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { ADMIN_ROUTE } from '@/features/admin/admin';
import { useModerationAlerts } from '@/features/admin/use-moderation-alerts';
import { useAuth } from '@/features/auth/auth-context';
import { getFavoriteMasters } from '@/features/masters/favorites';
import { type MasterCard } from '@/features/masters/types';
import { queueLabel } from '@/features/masters/services';
import { getMeasurements } from '@/features/measurements/measurements';
import { MEASUREMENT_FIELDS, type Measurements } from '@/features/measurements/types';
import { getMyOrders, type OrderWithMaster } from '@/features/orders/orders';
import { getPassportsForOrders } from '@/features/orders/passport';
import { getStagesFor } from '@/features/orders/stages';
import { buildThings, type Thing } from '@/features/orders/things';
import { Avatar } from '@/features/profile/ProfileShell';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { useAvatarUpload } from '@/features/profile/use-avatar-upload';
import { getMyReviews } from '@/features/reviews/reviews';
import { makeStyles, useTheme, useThemePreference } from '@/features/theme/theme';
import { useScrollTop } from '@/hooks/use-scroll-top';

/**
 * Обзор личного кабинета клиента.
 *
 * Раньше это был столбик строк «заголовок — подпись — стрелка»: настройки
 * телефона, а не кабинет. Про себя человек не узнавал ничего — сколько у
 * него заказов, заполнены ли мерки, что лежит в гардеробе, — за каждым
 * ответом надо было заходить в свой раздел.
 *
 * Теперь экран отвечает сразу: полоса чисел сверху и четыре карточки, в
 * каждой видно состояние раздела. Нажатие ведёт туда же, куда вели строки.
 */
export default function ClientProfileScreen() {
  return (
    <ProfileShell>
      <ClientProfileScreenBody />
    </ProfileShell>
  );
}

function ClientProfileScreenBody() {
  const scrollTop = useScrollTop();
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const { session, profile, isAdmin, signOut } = useAuth();
  const alerts = useModerationAlerts();
  const preference = useThemePreference();
  const { pick: handlePickAvatar, cropper, busy: uploading } = useAvatarUpload();

  const wide = width >= WideScreen;

  const [orders, setOrders] = useState<OrderWithMaster[] | null>(null);
  const [measurements, setMeasurements] = useState<Measurements | null>(null);
  const [favorites, setFavorites] = useState<MasterCard[]>([]);
  const [things, setThings] = useState<Thing[]>([]);
  const [labelled, setLabelled] = useState(0);

  /**
   * Всё, что показывает экран, — одним заходом.
   *
   * Запросов шесть, но идут они разом и только на этом экране: он и есть
   * то место, где человек смотрит на себя целиком. Вещи собираются той же
   * функцией, что и на экране «Мои вещи», — иначе числа на двух экранах
   * разошлись бы.
   */
  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const userId = session.user.id;
      let alive = true;

      getMeasurements(userId).then((data) => alive && setMeasurements(data));
      getFavoriteMasters(userId).then((list) => alive && setFavorites(list));

      Promise.all([getMyOrders(userId), getMyReviews(userId)]).then(async ([list, reviews]) => {
        if (!alive) return;
        setOrders(list);

        const done = list.filter((order) => order.status === 'completed');
        const stages = await getStagesFor(done.map((order) => order.id));
        if (!alive) return;
        setThings(buildThings(list, reviews, stages));

        const passports = await getPassportsForOrders(done.map((order) => order.id));
        if (alive) setLabelled(Object.keys(passports).length);
      });

      return () => {
        alive = false;
      };
    }, [session]),
  );

  const name = profile?.full_name?.trim() ?? '';
  const city = profile?.city?.trim() ?? '';

  const filled = measurements
    ? MEASUREMENT_FIELDS.filter(({ key }) => measurements[key] != null)
    : [];
  const missing = MEASUREMENT_FIELDS.filter(({ key }) => !measurements || measurements[key] == null);

  const inWork = orders?.filter((order) =>
    ['pending', 'accepted', 'in_progress'].includes(order.status),
  ).length;

  const openPersonal = () => router.push('/(app)/client/personal');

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
          <Avatar url={profile?.avatar_url} name={name} size={wide ? 84 : 64} />
          {uploading ? (
            <View style={styles.avatarLoading}>
              <ActivityIndicator color={P.onBrand} />
            </View>
          ) : null}
          {/* Карандаш на аватаре — единственное бордовое пятно шапки */}
          <View style={[styles.avatarBadge, !wide && styles.avatarBadgeNarrow]}>
            <Pencil size={wide ? 12 : 11} color={P.onBrand} strokeWidth={2.4} />
          </View>
        </Pressable>

        <View style={styles.headText}>
          <Text style={[styles.name, !wide && styles.nameNarrow]} numberOfLines={1}>
            {name || 'Без имени'}
          </Text>

          {wide ? (
            <View style={styles.meta}>
              <Text style={styles.metaRole}>Клиент</Text>
              {city ? (
                <View style={styles.metaItem}>
                  <MapPin size={14} color={P.muted} strokeWidth={1.8} />
                  <Text style={styles.metaText}>{city}</Text>
                </View>
              ) : null}
              {profile?.created_at ? (
                <Text style={styles.metaFaint}>В Maestria с {formatMonthYear(profile.created_at)}</Text>
              ) : null}
            </View>
          ) : (
            <Text style={styles.metaText}>{['Клиент', city].filter(Boolean).join(' · ')}</Text>
          )}
        </View>

        {wide ? (
          <Pressable
            style={({ pressed }) => [styles.ghostBtn, pressed && styles.ghostPressed]}
            onPress={openPersonal}
          >
            <Text style={styles.ghostText}>Редактировать</Text>
          </Pressable>
        ) : null}
      </View>

      {/* ——— полоса чисел ———
          Три ответа, за которыми раньше надо было идти в разделы. Пока
          заказов нет вовсе, полосы нет: три нуля — плохая встреча */}
      {orders && orders.length > 0 ? (
        <View style={[styles.stats, !wide && styles.statsNarrow]}>
          <Stat label="Всего заказов" value={orders.length} wide={wide} />
          <View style={styles.statLine} />
          <Stat label={wide ? 'Сейчас в работе' : 'В работе'} value={inWork ?? 0} wide={wide} />
          <View style={styles.statLine} />
          <Stat
            label={wide ? 'Вещей в гардеробе' : 'Вещей'}
            value={things.length}
            wide={wide}
          />
        </View>
      ) : null}

      {/* ——— разделы ———
          На широком окне четыре карточки с содержимым: видно состояние, не
          открывая. На телефоне — плитки, там места на содержимое нет, и
          карточка с четырьмя чипами превратилась бы в простыню */}
      <Text style={styles.groupTitle}>Быстрый доступ</Text>

      {wide ? (
        <View style={styles.grid}>
          <Card
            icon={Ruler}
            title="Мои мерки"
            note={
              measurements?.updated_at ? `обновлены ${relativeUpdated(measurements.updated_at)}` : null
            }
            onPress={() => router.push('/(app)/client/measurements')}
          >
            <View style={styles.progressTrack}>
              <View
                style={[
                  styles.progressFill,
                  { width: `${(filled.length / MEASUREMENT_FIELDS.length) * 100}%` },
                ]}
              />
            </View>
            <Text style={styles.cardText}>
              {filled.length === MEASUREMENT_FIELDS.length
                ? 'Заполнены все восемь — мастеру хватит на любой заказ'
                : `Заполнено ${filled.length} из ${MEASUREMENT_FIELDS.length}${
                    missing.length <= 3
                      ? ` — не хватает ${missing.map((f) => f.label.toLowerCase()).join(', ')}`
                      : ''
                  }`}
            </Text>
            {filled.length > 0 ? (
              <View style={styles.chips}>
                {filled.slice(0, 4).map((field) => (
                  <View key={field.key} style={styles.chip}>
                    <Text style={styles.chipText}>
                      {field.label} <Text style={styles.chipValue}>{measurements?.[field.key]}</Text>
                    </Text>
                  </View>
                ))}
              </View>
            ) : null}
          </Card>

          <Card
            icon={Shirt}
            title="Мои вещи"
            note={things.length ? `${things.length} ${plural(things.length, 'вещь', 'вещи', 'вещей')}` : null}
            onPress={() => router.push('/(app)/client/things')}
          >
            {things.length > 0 ? (
              <View style={styles.previews}>
                {things.slice(0, 4).map((thing) => (
                  <View key={thing.orderId} style={styles.preview}>
                    <OrderPhoto url={thing.cover} style={styles.previewPhoto} />
                  </View>
                ))}
              </View>
            ) : null}
            <Text style={styles.cardText}>
              {things.length === 0
                ? 'Здесь появятся вещи, которые вам сшили'
                : labelled > 0
                  ? `У ${labelled} ${plural(labelled, 'вещи есть бирка', 'вещей есть бирки', 'вещей есть бирки')}: состав, уход и мастер`
                  : 'Бирку с составом и уходом заполняет мастер'}
            </Text>
          </Card>

          <Card
            icon={Heart}
            title="Избранные мастера"
            note={favorites.length ? String(favorites.length) : null}
            onPress={() => router.push('/(app)/client/favorites')}
          >
            {favorites.length === 0 ? (
              <Text style={styles.cardText}>
                Отмечайте мастеров сердечком — здесь останутся те, к кому хочется вернуться
              </Text>
            ) : (
              favorites.slice(0, 3).map((master) => (
                <View key={master.id} style={styles.favRow}>
                  <Avatar url={master.profiles?.avatar_url} name={master.profiles?.full_name} size={32} />
                  <Text style={styles.favName} numberOfLines={1}>
                    {master.profiles?.full_name ?? 'Мастер'}
                  </Text>
                  {queueLabel(master) ? (
                    <Text style={styles.favStatus} numberOfLines={1}>
                      {queueLabel(master)}
                    </Text>
                  ) : null}
                </View>
              ))
            )}
          </Card>

          <Card icon={ShieldCheck} title="Аккаунт" onPress={() => router.push('/(app)/client/account')}>
            <KeyValue label="Почта" value={session?.user.email ?? '—'} />
            <KeyValue label="Телефон" value={profile?.phone || 'не указан'} />
            <KeyValue label="Оформление" value={themeLabel(preference.preference)} last />
          </Card>
        </View>
      ) : (
        <>
          <View style={styles.tiles}>
            <Tile
              icon={Ruler}
              title="Мои мерки"
              note={`${filled.length} из ${MEASUREMENT_FIELDS.length}${
                measurements?.updated_at ? ` · ${relativeUpdated(measurements.updated_at)}` : ''
              }`}
              onPress={() => router.push('/(app)/client/measurements')}
            />
            <Tile
              icon={Shirt}
              title="Мои вещи"
              note={
                things.length
                  ? `${things.length} ${plural(things.length, 'вещь', 'вещи', 'вещей')}${
                      labelled ? ` · ${labelled} с биркой` : ''
                    }`
                  : 'пока пусто'
              }
              onPress={() => router.push('/(app)/client/things')}
            />
            <Tile
              icon={Heart}
              title="Избранные"
              note={
                favorites.length
                  ? `${favorites.length} ${plural(favorites.length, 'мастер', 'мастера', 'мастеров')}`
                  : 'пока пусто'
              }
              onPress={() => router.push('/(app)/client/favorites')}
            />
            <Tile
              icon={User}
              title="Личные данные"
              note={[name, city].filter(Boolean).join(' · ') || 'не заполнены'}
              onPress={openPersonal}
            />
          </View>

          <View style={styles.rows}>
            <Row
              icon={ShieldCheck}
              label="Аккаунт"
              onPress={() => router.push('/(app)/client/account')}
            />
            <Row
              icon={LifeBuoy}
              label="Поддержка"
              onPress={() => router.push('/(app)/client/support')}
            />
            {/* Раздел владельца площадки. У обычного пользователя его нет —
                и адрес /admin ему тоже не откроется, это проверяет охранник
                маршрутов */}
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
      )}

      {cropper}
    </ScrollView>
  );
}

/** Ячейка полосы чисел. */
function Stat({ label, value, wide }: { label: string; value: number; wide: boolean }) {
  const styles = useStyles();

  return (
    <View style={[styles.stat, !wide && styles.statNarrow]}>
      <Text style={[styles.statLabel, !wide && styles.statLabelNarrow]}>{label}</Text>
      <Text style={[styles.statValue, !wide && styles.statValueNarrow]}>{value}</Text>
    </View>
  );
}

/** Карточка раздела на широком окне: шапка со значком и содержимое. */
function Card({
  icon: Icon,
  title,
  note,
  onPress,
  children,
}: {
  icon: LucideIcon;
  title: string;
  note?: string | null;
  onPress: () => void;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable
      style={({ pressed }) => [styles.card, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityRole="link"
    >
      <View style={styles.cardHead}>
        <Icon
          size={18}
          color={title === 'Избранные мастера' ? P.brand : P.ink}
          fill={title === 'Избранные мастера' ? P.brand : 'transparent'}
          strokeWidth={1.8}
        />
        <Text style={styles.cardTitle}>{title}</Text>
        {note ? <Text style={styles.cardNote}>{note}</Text> : null}
      </View>
      {children}
    </Pressable>
  );
}

/** Плитка на телефоне: значок сверху, подпись снизу. */
function Tile({
  icon: Icon,
  title,
  note,
  onPress,
}: {
  icon: LucideIcon;
  title: string;
  note: string;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable
      style={({ pressed }) => [styles.tile, pressed && styles.cardPressed]}
      onPress={onPress}
      accessibilityRole="link"
    >
      <Icon size={18} color={P.ink} strokeWidth={1.8} />
      <Text style={styles.tileTitle}>{title}</Text>
      <Text style={styles.tileNote} numberOfLines={2}>
        {note}
      </Text>
    </Pressable>
  );
}

/** Строка списка на телефоне. */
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

/** Строка «ключ — значение» внутри карточки. */
function KeyValue({ label, value, last }: { label: string; value: string; last?: boolean }) {
  const styles = useStyles();

  return (
    <View style={[styles.kv, !last && styles.kvDivided]}>
      <Text style={styles.kvLabel}>{label}</Text>
      <Text style={styles.kvValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function themeLabel(value: 'system' | 'light' | 'dark'): string {
  if (value === 'light') return 'Светлая тема';
  if (value === 'dark') return 'Тёмная тема';
  return 'Как в системе';
}

// «июнь 2025»
function formatMonthYear(iso: string): string {
  return new Date(iso).toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' });
}

// «сегодня» / «вчера» / «5 дней назад»
function relativeUpdated(iso: string): string {
  const days = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  if (days <= 0) return 'сегодня';
  if (days === 1) return 'вчера';
  return `${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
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
  // На широком окне поля крупнее, а колонка прижата влево: именно
  // центрирование делало из кабинета «полоску посреди пустого экрана»
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 1000, gap: 28 },

  // ——— шапка ———
  head: { flexDirection: 'row', alignItems: 'center', gap: Space.xl },
  headNarrow: { gap: Space.lg },
  headText: { flex: 1, gap: Space.xs },
  name: { ...T.h1, fontSize: 28 },
  nameNarrow: { fontSize: 22 },
  meta: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space.md + 2 },
  metaItem: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 2 },
  metaRole: { ...T.label, color: P.faint },
  metaText: { ...T.meta, fontSize: 13, color: P.muted },
  metaFaint: { ...T.meta, fontSize: 13 },

  avatarWrap: { position: 'relative' },
  avatarLoading: {
    ...{ position: 'absolute', left: 0, right: 0, top: 0, bottom: 0 },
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

  ghostBtn: {
    height: 38,
    paddingHorizontal: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostPressed: { backgroundColor: P.sand },
  ghostText: { ...T.button, fontSize: 14, color: P.ink },

  // ——— полоса чисел ———
  stats: {
    flexDirection: 'row',
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    overflow: 'hidden',
  },
  statsNarrow: { borderRadius: Radius.lg },
  statLine: { width: 1, backgroundColor: P.line },
  /**
   * Число прижато к низу ячейки. На телефоне «Всего заказов» переносится на
   * две строки, а «В работе» — нет, и цифры в соседних ячейках стояли на
   * разной высоте: ряд выглядел кривым. Ячейки в ряду одной высоты, поэтому
   * «подпись сверху, число снизу» выравнивает числа по одной линии.
   */
  stat: {
    flex: 1,
    gap: Space.xs + 2,
    paddingVertical: 18,
    paddingHorizontal: 20,
    justifyContent: 'space-between',
  },
  statNarrow: { padding: Space.md, gap: Space.xs },
  statLabel: { ...T.label, color: P.faint },
  statLabelNarrow: { fontSize: 10, letterSpacing: 1.1 },
  statValue: { ...T.h2, fontSize: 24, fontFamily: FontFamily.medium },
  statValueNarrow: { fontSize: 19 },

  groupTitle: { ...T.label, color: P.faint },

  // ——— карточки на широком окне ———
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.lg },
  card: {
    // Две в ряд: половина ширины минус половина промежутка
    flexBasis: '48%',
    flexGrow: 1,
    minWidth: 300,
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
  cardNote: { ...T.meta, fontSize: 12.5 },
  cardText: { ...T.meta, fontSize: 13, lineHeight: 19.5, color: P.muted },

  progressTrack: { height: 4, borderRadius: 2, backgroundColor: P.lineSoft, overflow: 'hidden' },
  progressFill: { height: '100%', backgroundColor: P.ink },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  chip: {
    paddingVertical: 6,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
  },
  chipText: { ...T.meta, fontSize: 12.5, color: P.ink2 },
  chipValue: { color: P.ink, fontFamily: FontFamily.medium },

  previews: { flexDirection: 'row', gap: Space.sm + 2 },
  preview: { flex: 1, aspectRatio: 3 / 4 },
  previewPhoto: { width: '100%', height: '100%', borderRadius: Radius.md, backgroundColor: P.sand },

  favRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm + 2 },
  favName: { ...T.body, flex: 1, fontSize: 14 },
  favStatus: { ...T.meta, fontSize: 12.5, color: P.muted },

  kv: { flexDirection: 'row', justifyContent: 'space-between', gap: Space.md, paddingVertical: 11 },
  kvDivided: { borderBottomWidth: 1, borderBottomColor: P.lineSoft },
  kvLabel: { ...T.meta, fontSize: 13.5, color: P.muted },
  kvValue: { ...T.meta, flexShrink: 1, fontSize: 13.5, color: P.ink },

  // ——— плитки и строки на телефоне ———
  tiles: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.md },
  tile: {
    flexBasis: '47%',
    flexGrow: 1,
    minHeight: 112,
    gap: Space.sm + 2,
    padding: Space.md + 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
  },
  // Заголовок прижат к низу: значок сверху, подпись под заголовком —
  // плитка читается снизу вверх, как карточка товара
  tileTitle: { ...T.body, marginTop: 'auto', fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  tileNote: { ...T.meta, fontSize: 12, lineHeight: 15.6 },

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
