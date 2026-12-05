import { useFocusEffect, useRouter } from 'expo-router';
import { Heart } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { FlatList, Pressable, Text, useWindowDimensions, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { SectionTitle } from '@/components/section-title';
import { Rating } from '@/components/rating';
import { useScreenFrame } from '@/components/screen-width';
import { PeopleSkeleton } from '@/components/skeletons';
import { ThumbImage } from '@/components/thumb-image';
import { VerificationBadge } from '@/components/verification-badge';
import { GridWidth, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getOrCreateDirectChat } from '@/features/chat/direct';
import { getFavoriteMasters, toggleFavorite } from '@/features/masters/favorites';
import { getFavoriteWorks, toggleFavoriteWork } from '@/features/masters/favorite-works';
import { type RecentWork } from '@/features/masters/masters';
import { queueLabel, servicesLabel } from '@/features/masters/services';
import { type MasterCard } from '@/features/masters/types';
import { Avatar } from '@/features/profile/ProfileShell';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { isGridGap, padToGrid } from '@/lib/grid';
import { stopPress } from '@/lib/press';

/**
 * Избранные мастера.
 *
 * Раньше — список строк: портрет, имя, цена мелким. Отобранных мастеров
 * двое-трое, и человек приходит сюда выбрать между ними и написать. Строка
 * для этого плоха вдвойне: сравнивать в ней нечего (всё в одну линию), а
 * написать нельзя вовсе — сначала открой карточку, потом ищи кнопку.
 *
 * Теперь карточки: занятость видно точкой, а «Заказать» и «Написать» стоят
 * прямо здесь. Работ по-прежнему нет — в каталоге они отвечают на вопрос
 * «как он шьёт», а сюда приходят уже посмотревшими.
 */
export default function FavoritesScreen() {
  return (
    <ProfileShell>
      <FavoritesScreenBody />
    </ProfileShell>
  );
}

function FavoritesScreenBody() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const { session } = useAuth();
  const { width } = useWindowDimensions();
  useScreenFrame([styles.list, width >= WideScreen && styles.listWide]);

  const wide = width >= WideScreen;
  /**
   * Сколько карточек в ряду.
   *
   * Считаем от ширины окна за вычетом колонки разделов: три карточки в ряд
   * требуют места, и на 1200 точках они сжались бы до полосок, где имя
   * мастера не помещается в строку.
   */
  const columns = width >= 1440 ? 3 : wide ? 2 : 1;

  const [masters, setMasters] = useState<MasterCard[]>([]);
  const [works, setWorks] = useState<RecentWork[]>([]);
  const [tab, setTab] = useState<'masters' | 'works'>('masters');
  const [loading, setLoading] = useState(true);

  /**
   * Сколько плиток с вещами в ряду. Вещь узнают по фотографии, а не по
   * подписи, поэтому плитки крупнее карточек каталога и их меньше в ряду.
   */
  const workColumns = width >= 1440 ? 4 : wide ? 3 : 2;

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      // Оба списка сразу: переключение между вкладками должно быть
      // мгновенным, а не с ожиданием запроса при каждом нажатии
      Promise.all([getFavoriteMasters(session.user.id), getFavoriteWorks(session.user.id)]).then(
        ([m, w]) => {
          setMasters(m);
          setWorks(w);
          setLoading(false);
        },
      );
    }, [session]),
  );

  /** Убрать вещь — сразу, без подтверждения: вернуть её одно нажатие. */
  async function handleRemoveWork(workId: string) {
    if (!session) return;
    setWorks((prev) => prev.filter((w) => w.id !== workId));
    await toggleFavoriteWork(session.user.id, workId, false);
  }

  /**
   * Снятая отметка убирает карточку сразу и без подтверждения: вернуть её
   * — одно нажатие в каталоге, а диалог «точно убрать?» на такое действие
   * читается как насмешка.
   */
  async function handleRemove(masterId: string) {
    if (!session) return;
    const before = masters;
    setMasters((prev) => prev.filter((m) => m.id !== masterId));
    const { error } = await toggleFavorite(session.user.id, masterId, false);
    if (error) setMasters(before);
  }

  async function handleWrite(master: MasterCard) {
    if (!session) return;
    const { chat } = await getOrCreateDirectChat(session.user.id, master.id);
    if (!chat) return;
    router.push({
      pathname: '/(app)/client/chat/direct/[chatId]',
      params: { chatId: chat.id, peerName: master.profiles?.full_name ?? 'Мастер' },
    });
  }

  if (loading) {
    return (
      <>
        <SectionTitle title="Избранное" />
        <PeopleSkeleton />
      </>
    );
  }

  /**
   * Заголовок с переключателем — один на обе вкладки.
   *
   * Вкладки, а не два раздела в кабинете: это один вопрос («что я отложил»)
   * с двумя ответами, и человек ходит между ними туда-сюда. Счётчик в
   * названии отвечает раньше нажатия — пустую вкладку можно не открывать.
   */
  const header = (
    <>
      <SectionTitle
        title="Избранное"
        subtitle={
          tab === 'masters'
            ? 'Мастера, к которым хочется вернуться. Видно, кто свободен прямо сейчас.'
            : 'Вещи, которые вы отложили. С любой можно начать заявку «Хочу похожее».'
        }
        right={
          <Pressable
            style={({ pressed }) => [styles.ghostBtn, pressed && styles.ghostPressed]}
            onPress={() => router.push('/(app)/client/(tabs)/catalog')}
          >
            <Text style={styles.ghostText}>Открыть каталог</Text>
          </Pressable>
        }
      />
      <View style={styles.tabs}>
        <Pressable
          style={[styles.tab, tab === 'masters' && styles.tabOn]}
          onPress={() => setTab('masters')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'masters' }}
        >
          <Text style={[styles.tabText, tab === 'masters' && styles.tabTextOn]}>
            Мастера{masters.length > 0 ? ` · ${masters.length}` : ''}
          </Text>
        </Pressable>
        <Pressable
          style={[styles.tab, tab === 'works' && styles.tabOn]}
          onPress={() => setTab('works')}
          accessibilityRole="tab"
          accessibilityState={{ selected: tab === 'works' }}
        >
          <Text style={[styles.tabText, tab === 'works' && styles.tabTextOn]}>
            Вещи{works.length > 0 ? ` · ${works.length}` : ''}
          </Text>
        </Pressable>
      </View>
    </>
  );

  if (tab === 'works') {
    return (
      <View style={styles.root}>
        <FlatList
          data={padToGrid(works, workColumns)}
          keyExtractor={(item) => item.id}
          key={`works-${workColumns}`}
          numColumns={workColumns}
          columnWrapperStyle={workColumns > 1 ? styles.row : undefined}
          contentContainerStyle={[styles.list, wide && styles.listWide]}
          ListHeaderComponent={header}
          ListEmptyComponent={
            <EmptyState
              icon={Heart}
              title="Отложенных вещей пока нет"
              hint="Нажмите на сердце у работы мастера — она сохранится здесь, и с неё можно будет начать заявку."
              action={{
                label: 'Смотреть работы',
                onPress: () => router.push('/(app)/client/(tabs)/catalog'),
              }}
            />
          }
          renderItem={({ item }) => {
            if (isGridGap(item)) return <View style={[styles.workTile, styles.cardGap]} />;

            return (
              <Pressable
                style={({ pressed }) => [styles.workTile, pressed && styles.cardPressed]}
                onPress={() =>
                  router.push({
                    pathname: '/(app)/client/master/[id]',
                    params: { id: item.master_id },
                  })
                }
              >
                <ThumbImage url={item.photo_url} style={styles.workPhoto} />

                {/* Сердце поверх фотографии: нажатие убирает вещь, а не
                    открывает мастера — поэтому со своим stopPress */}
                <Pressable
                  style={styles.workHeart}
                  onPress={(e) => {
                    stopPress(e);
                    handleRemoveWork(item.id);
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Убрать из избранного"
                >
                  <Heart size={17} color={P.brand} fill={P.brand} strokeWidth={1.8} />
                </Pressable>

                {item.title ? (
                  <Text style={styles.workName} numberOfLines={1}>
                    {item.title}
                  </Text>
                ) : null}
                <Text style={styles.workMaster} numberOfLines={1}>
                  {item.profiles?.full_name ?? 'Мастер'}{item.profiles?.city ? ` · ${item.profiles.city}` : ''}
                </Text>
              </Pressable>
            );
          }}
        />
      </View>
    );
  }

  return (
    <View style={styles.root}>
      <FlatList
        // Пустышки в конце — иначе неполная последняя строка растянет
        // карточку на всю ширину (см. lib/grid)
        data={padToGrid(masters, columns)}
        keyExtractor={(item) => item.id}
        // numColumns нельзя менять на живом списке — число входит в key
        key={`cols-${columns}`}
        numColumns={columns}
        columnWrapperStyle={columns > 1 ? styles.row : undefined}
        contentContainerStyle={[styles.list, wide && styles.listWide]}
        ListHeaderComponent={header}
        ListEmptyComponent={
          <EmptyState
            icon={Heart}
            title="Пока никого нет в избранном"
            hint="Нажмите на сердце в карточке мастера, чтобы вернуться к нему позже."
            action={{
              label: 'Открыть каталог',
              onPress: () => router.push('/(app)/client/(tabs)/catalog'),
            }}
          />
        }
        renderItem={({ item }) => {
          if (isGridGap(item)) return <View style={[styles.card, styles.cardGap]} />;

          const queue = queueLabel(item);
          // Как в заявке: «Свободен сейчас · 1 заказ в работе» — свободен
          const free = queue ? queue.startsWith('Свободен') : true;

          return (
            <Pressable
              style={({ pressed }) => [
                styles.card,
                columns > 1 && styles.cardTile,
                pressed && styles.cardPressed,
              ]}
              onPress={() =>
                router.push({ pathname: '/(app)/client/master/[id]', params: { id: item.id } })
              }
            >
              {/* Сердце в углу: нажатие убирает из избранного, а не открывает
                  мастера — поэтому оно поверх карточки, а не в её строке */}
              <Pressable
                style={styles.heart}
                onPress={(e) => {
                  stopPress(e);
                  handleRemove(item.id);
                }}
                hitSlop={8}
                accessibilityRole="button"
                accessibilityLabel="Убрать из избранного"
              >
                <Heart size={19} color={P.brand} fill={P.brand} strokeWidth={1.8} />
              </Pressable>

              <View style={styles.cardHead}>
                <Avatar url={item.profiles?.avatar_url} name={item.profiles?.full_name} size={52} />
                <View style={styles.cardHeadText}>
                  <Text style={styles.name} numberOfLines={1}>
                    {item.profiles?.full_name ?? 'Мастер'}
                  </Text>
                  <VerificationBadge level={item.verification_level} />
                </View>
              </View>

              {servicesLabel(item) ? (
                <Text style={styles.spec} numberOfLines={2}>
                  {servicesLabel(item)}
                </Text>
              ) : null}

              <View style={styles.metaRow}>
                <Text style={styles.price}>
                  {item.price_from != null
                    ? `от ${item.price_from.toLocaleString('ru-RU')} ₽`
                    : 'Цена по запросу'}
                </Text>
                <Rating value={item.rating} count={item.reviews_count} size={13} />
              </View>

              {queue ? (
                <View style={styles.statusRow}>
                  {/* Точка отвечает раньше текста: зелёная — можно писать
                      сейчас, охряная — придётся ждать очереди */}
                  <View style={[styles.dot, free ? styles.dotFree : styles.dotBusy]} />
                  <Text style={[styles.status, free ? styles.statusFree : styles.statusBusy]} numberOfLines={1}>
                    {queue}
                  </Text>
                </View>
              ) : null}

              <View style={styles.actions}>
                <Pressable
                  style={({ pressed }) => [styles.orderBtn, pressed && styles.orderPressed]}
                  onPress={(e) => {
                    stopPress(e);
                    router.push({
                      pathname: '/(app)/client/order/[masterId]',
                      params: {
                        masterId: item.id,
                        masterName: item.profiles?.full_name ?? 'Мастер',
                      },
                    });
                  }}
                >
                  <Text style={styles.orderText}>Заказать</Text>
                </Pressable>
                <Pressable
                  style={({ pressed }) => [styles.writeBtn, pressed && styles.ghostPressed]}
                  onPress={(e) => {
                    stopPress(e);
                    handleWrite(item);
                  }}
                >
                  <Text style={styles.writeText}>Написать</Text>
                </Pressable>
              </View>
            </Pressable>
          );
        }}
      />
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * Переключатель вкладок — пилюлями, а не подчёркнутыми словами.
   *
   * Подчёркивание работает, когда вкладок много и они занимают всю ширину;
   * здесь их две, и они стоят под заголовком раздела, где подчёркнутая
   * строка спорит с самим заголовком.
   */
  tabs: { flexDirection: 'row', gap: Space.sm, marginBottom: Space.md },
  tab: {
    paddingVertical: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  tabOn: { backgroundColor: P.ink, borderColor: P.ink },
  tabText: { ...T.body, fontSize: 14, color: P.muted },
  tabTextOn: { color: P.bg },

  /* ——— плитка отложенной вещи ——— */
  workTile: { flex: 1, minWidth: 0, gap: 4 },
  // 3:4 — вертикальный кадр, как в портфолио: одежду снимают в рост
  workPhoto: {
    width: '100%',
    aspectRatio: 3 / 4,
    borderRadius: Radius.lg,
    backgroundColor: P.lineSoft,
  },
  workHeart: {
    position: 'absolute',
    top: Space.sm,
    right: Space.sm,
    width: 32,
    height: 32,
    borderRadius: 16,
    backgroundColor: P.bg,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  workName: { ...T.body, fontSize: 14, marginTop: 6 },
  workMaster: { ...T.meta, fontSize: 12.5 },

  root: { flex: 1, backgroundColor: P.bg },
  list: {
    width: '100%',
    maxWidth: GridWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingBottom: Space.xxl,
    gap: Space.lg,
  },
  // В кабинете колонка прижата влево, поля крупнее
  listWide: { alignSelf: 'flex-start', paddingTop: 36, paddingHorizontal: 40, gap: Space.lg },
  row: { gap: Space.lg, alignItems: 'stretch' },

  head: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    justifyContent: 'space-between',
    gap: Space.lg,
    marginBottom: Space.md,
  },
  headText: { flexShrink: 1, gap: Space.sm },
  title: { ...T.h1, fontSize: 28 },
  subtitle: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted },
  ghostBtn: {
    height: 40,
    paddingHorizontal: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostPressed: { backgroundColor: P.sand },
  ghostText: { ...T.button, fontSize: 14, color: P.ink },

  card: {
    gap: Space.md + 2,
    padding: Space.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  // В сетке карточки делят ряд поровну и тянутся до общей высоты
  cardTile: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  cardGap: { borderColor: 'transparent', backgroundColor: 'transparent' },
  cardPressed: { backgroundColor: P.bgSoft },

  // Область нажатия шире на 8 с каждой стороны, сердце на прежнем месте
  heart: { position: 'absolute', top: Space.sm, right: Space.sm, padding: Space.md, zIndex: 1 },
  cardHead: { flexDirection: 'row', alignItems: 'center', gap: Space.md, paddingRight: 28 },
  cardHeadText: { flex: 1, gap: 2 },
  name: T.title,
  spec: { ...T.meta, fontSize: 13, lineHeight: 19.5 },

  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingTop: Space.md,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
  },
  price: T.price,

  statusRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  dot: { width: 7, height: 7, borderRadius: Radius.pill },
  dotFree: { backgroundColor: P.success },
  dotBusy: { backgroundColor: P.warning },
  status: { ...T.meta, flex: 1, fontSize: 12.5 },
  statusFree: { color: P.success },
  statusBusy: { color: P.warning },

  actions: { flexDirection: 'row', gap: Space.sm, marginTop: 'auto' },
  orderBtn: {
    flex: 1,
    height: 40,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderPressed: { backgroundColor: P.brandPress },
  orderText: { ...T.button, fontSize: 14, color: P.onBrand },
  writeBtn: {
    height: 40,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  writeText: { ...T.button, fontSize: 14, color: P.ink },
}));
