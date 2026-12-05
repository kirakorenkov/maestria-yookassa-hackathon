import { Image } from 'expo-image';
import {
  ChevronRight,
  MessageCircle,
  Scissors,
  Search,
  SlidersHorizontal,
  Sparkles,
} from 'lucide-react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InitialsAvatar } from '@/components/initials-avatar';
import { EmptyState } from '@/components/empty-state';
import { NotificationsBell } from '@/components/notifications-bell';
import { OrderStatusTracker } from '@/components/order-status-tracker';
import { PullToRefresh } from '@/components/pull-to-refresh';
import {
  ContentWidth,
  ControlHeight,
  FontFamily,
  GridWidth,
  Radius,
  Space,
  WideScreen,
} from '@/constants/design';
import { ADMIN_ROUTE } from '@/features/admin/admin';
import { useAuth } from '@/features/auth/auth-context';
import { useAwaitingReview } from '@/features/reviews/use-awaiting-review';
import { SPECIALIZATIONS } from '@/features/masters/constants';
import {
  getRecentPortfolio,
  searchPortfolio,
  shuffle,
  type RecentWork,
} from '@/features/masters/masters';
import { getMyBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { clientNextStep, topNextStep } from '@/features/orders/next-step';
import { getActiveOrders, type ActiveOrder } from '@/features/orders/orders';
import { useScrollRestore } from '@/hooks/use-scroll-restore';
import { isGridGap, padToGrid } from '@/lib/grid';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { webHit } from '@/lib/press';

const PAGE_SIZE = 20;

export default function ClientHomeScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const scroll = useScrollRestore<FlatList>();
  const { width } = useWindowDimensions();
  const { profile, session } = useAuth();
  /**
   * По каким заказам от человека ждут отзыва — чтобы прямо в уведомлении
   * стояли звёзды. Без этого до оценки было три экрана, и отзывов почти
   * не оставляли.
   */
  const awaiting = useAwaitingReview(session?.user.id);


  /**
   * Лента работ: на телефоне две колонки, на широком окне — сетка пошире.
   *
   * Раньше на телефоне работа шла в одну колонку во всю ширину, как в
   * соцсети. Но соцсеть листают, а витрину — просматривают: в одну колонку
   * на экран помещается полторы работы, и чтобы понять, что вообще умеют
   * мастера, нужно прокрутить полминуты. В две колонки видно шесть.
   */
  const cols = width >= WideScreen ? Math.min(4, Math.floor(Math.min(width, GridWidth) / 320)) : 2;
  // Квадрат по ширине СТОЛБЦА, а не экрана
  const imgSize =
    (Math.min(width, cols > 2 ? GridWidth : ContentWidth) - Space.lg * 2 - Space.md * (cols - 1)) / cols;

  const [activeOrders, setActiveOrders] = useState<ActiveOrder[]>([]);
  // Записанные примерки: без них строка «что дальше» звала бы записаться на
  // примерку, на которую человек уже записался
  const [bookings, setBookings] = useState<Record<string, FittingSlot>>({});
  const [works, setWorks] = useState<RecentWork[]>([]);
  const [hasMore, setHasMore] = useState(true);

  /**
   * Поиск идёт по работам и остаётся на этом экране.
   *
   * Раньше строка поиска была не полем, а кнопкой: любое касание уносило в
   * каталог мастеров. Человек приходит с мыслью «хочу такое платье» — и
   * получал список незнакомых имён, по которым выбрать нельзя. Выбирают
   * глазами, по вещам; к мастеру переходят уже с карточки понравившейся.
   */
  const [query, setQuery] = useState('');
  /** null — не ищем и показываем обычную ленту; массив — результат поиска */
  const [found, setFound] = useState<RecentWork[] | null>(null);
  const [searching, setSearching] = useState(false);

  const pageRef = useRef(0); // номер загруженной страницы
  const loadingRef = useRef(false); // защита от одновременных загрузок

  /**
   * Страницу тасуем, а порядок между страницами оставляем по дате.
   *
   * Мастер заливает портфолио за один присест, поэтому лента строго по
   * времени показывала подряд работы одного человека — экран читался как
   * «здесь один мастер и десять его платьев».
   *
   * Тасуем именно пришедшую страницу, а не всю ленту: какие работы попали в
   * страницу, решает `range` по дате, и он должен остаться предсказуемым.
   * Случайный порядок в самом запросе развалил бы подгрузку — между запросами
   * страниц он разъехался бы, и работы начали бы повторяться и пропадать.
   */
  const loadFirstPage = useCallback(async () => {
    loadingRef.current = true;
    pageRef.current = 0;
    const items = await getRecentPortfolio(PAGE_SIZE, 0);
    setWorks(shuffle(items));
    setHasMore(items.length === PAGE_SIZE);
    loadingRef.current = false;
  }, []);

  /**
   * Ждём паузы в наборе, а не шлём запрос на каждую букву: «платье» — это
   * шесть запросов, из которых нужен последний, и ответы приходят вразнобой.
   * Заодно отменяем устаревший ответ через `alive`: медленный запрос по «пла»
   * иначе перезаписал бы результат по «платье».
   */
  useEffect(() => {
    const q = query.trim();
    if (!q) {
      setFound(null);
      setSearching(false);
      return;
    }
    setSearching(true);
    let alive = true;
    const timer = setTimeout(async () => {
      const items = await searchPortfolio(q);
      if (!alive) return;
      setFound(items);
      setSearching(false);
    }, 300);
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [query]);

  /**
   * Всё, что показывает главная. Отдельной функцией, потому что зовут её
   * из двух мест: при открытии вкладки и жестом «потянуть, чтобы обновить».
   */
  const reload = useCallback(async () => {
    await Promise.all([
      session
        ? Promise.all([
            getActiveOrders(session.user.id).then(setActiveOrders),
            getMyBookings(session.user.id).then((slots) => {
              const map: Record<string, FittingSlot> = {};
              for (const s of slots) if (s.order_id) map[s.order_id] = s;
              setBookings(map);
            }),
          ])
        : null,
      loadFirstPage(),
    ]);
  }, [session, loadFirstPage]);

  useFocusEffect(
    useCallback(() => {
      void reload();
    }, [reload]),
  );

  async function loadMore() {
    if (loadingRef.current || !hasMore) return;
    loadingRef.current = true;
    const nextPage = pageRef.current + 1;
    const next = await getRecentPortfolio(PAGE_SIZE, nextPage * PAGE_SIZE);
    pageRef.current = nextPage;
    // дедуп по id на случай, если между страницами добавились новые работы
    setWorks((prev) => {
      const seen = new Set(prev.map((p) => p.id));
      return [...prev, ...shuffle(next.filter((n) => !seen.has(n.id)))];
    });
    setHasMore(next.length === PAGE_SIZE);
    loadingRef.current = false;
  }

  const firstName = profile?.full_name?.trim().split(' ')[0] ?? '';

  /**
   * Заказ, который на главной показываем крупно.
   *
   * Раньше здесь была горизонтальная лента всех активных заказов: соседняя
   * карточка выглядывала за краем, и человек листал их, как товары. Но заказ
   * — не товар: у него в каждый момент есть ровно один вопрос «что дальше»,
   * и заказов у клиента обычно один-два. Показываем самый срочный целиком,
   * а про остальные — строкой со счётчиком.
   */
  const top = topNextStep(activeOrders, (o) => ({ fitting: bookings[o.id] }));
  const featured = activeOrders.find((o) => o.id === top.orderId) ?? activeOrders[0];
  const featuredStep = featured
    ? clientNextStep(featured, { fitting: bookings[featured.id] })
    : null;

  const openOrder = (id: string) =>
    router.push({ pathname: '/(app)/client/order-details/[orderId]', params: { orderId: id } });

  return (
    /* В браузере системного жеста нет — обновление тянем сами
       (см. components/pull-to-refresh) */
    <PullToRefresh onRefresh={reload}>
    <FlatList
      {...scroll}
      // Пустышки в конце — иначе неполная последняя строка растянет работы
      // на всю ширину (см. lib/grid)
      data={padToGrid(found ?? works, cols)}
      keyExtractor={(item) => item.id}
      // numColumns нельзя менять на живом списке — FlatList требует пересоздать
      // его, поэтому число столбцов входит в key
      key={`cols-${cols}`}
      numColumns={cols}
      columnWrapperStyle={styles.worksRow}
      contentContainerStyle={[
        styles.container,
        cols > 2 && styles.containerGrid,
        { paddingTop: insets.top + Space.lg },
      ]}
      // Подгружаем только обычную ленту: результат поиска конечен, и
      // дозагрузка «следующей страницы» подмешала бы туда чужие работы
      onEndReached={found ? undefined : loadMore}
      onEndReachedThreshold={0.5}
      ListEmptyComponent={
        // Пусто по двум разным причинам, и путать их нельзя: «ничего не нашли
        // по запросу» — это про запрос, «работ пока нет» — про площадку
        !found ? (
          <Text style={styles.empty}>Пока нет работ</Text>
        ) : !searching ? (
          /* Работ по запросу нет — но это не тупик: мастер мог просто не
             выложить такую вещь, хотя шьёт её. Отправляем в каталог с этим
             же запросом, там отбор идёт по тому, что мастер о себе указал. */
          <View style={styles.notFound}>
            <EmptyState
              icon={Search}
              title={`По запросу «${query.trim()}» работ пока нет`}
              hint="Мастер мог не выложить такую вещь, хотя шьёт её. Посмотрите тех, кто указал это у себя в карточке."
            />
            <Pressable
              style={({ pressed }) => [styles.notFoundBtn, pressed && styles.pressedSoft]}
              onPress={() =>
                router.push({
                  pathname: '/(app)/client/(tabs)/catalog',
                  params: { q: query.trim() },
                })
              }
            >
              <Text style={styles.notFoundBtnText}>Показать мастеров</Text>
            </Pressable>
          </View>
        ) : null
      }
      ListHeaderComponent={
        <View style={styles.header}>
          {/* ——— шапка ———
              Приветствие и два круга справа. Колокольчик стоял на экране
              заказов, а на главной его не было вовсе: человек заходил
              «посмотреть» и не узнавал, что мастер ответил */}
          <View style={styles.topRow}>
            <Text style={styles.hello}>
              {firstName ? `Здравствуйте, ${firstName}` : 'Здравствуйте'}
            </Text>
            {session ? (
              <NotificationsBell
                userId={session.user.id}
                awaitingReview={awaiting.ids}
                onRate={(n, rating) => {
                  const info = n.order_id ? awaiting.orders.get(n.order_id) : undefined;
                  if (!n.order_id || !info) return;
                  router.push({
                    pathname: '/(app)/client/review/[orderId]',
                    params: {
                      orderId: n.order_id,
                      masterId: info.masterId,
                      masterName: info.masterName,
                      rating: String(rating),
                    },
                  });
                }}
                onOpen={(n) => {
                  if (n.type === 'support') return router.push('/(app)/client/support');
                  if (n.type === 'moderation') return router.push(ADMIN_ROUTE);
                  if (n.order_id) return openOrder(n.order_id);
                  router.push('/(app)/client/(tabs)/chats');
                }}
              />
            ) : null}
          </View>

          {/* ——— поиск ———
              Поле, а не кнопка «Мастера»: человек приходит с задачей
              («вечернее платье»), и первое, что он хочет сделать, — назвать
              её. Поле ведёт в каталог с поднятой клавиатурой, значок
              фильтров — сразу к шторке фильтров */}
          <View style={styles.searchRow}>
            <View style={styles.searchField}>
              <Search size={17} color={P.faint} strokeWidth={1.8} />
              <TextInput
                style={styles.searchInput}
                placeholder="Что нужно сшить?"
                placeholderTextColor={P.faint}
                value={query}
                onChangeText={setQuery}
                returnKeyType="search"
                autoCorrect={false}
              />
              {searching ? <ActivityIndicator size="small" color={P.faint} /> : null}
            </View>
            <View style={styles.searchDivider} />
            <Pressable
              style={({ pressed }) => [styles.searchFilters, pressed && styles.pressedSoft]}
              onPress={() =>
                router.push({
                  pathname: '/(app)/client/(tabs)/catalog',
                  params: { filters: '1', n: String(Date.now()) },
                })
              }
              accessibilityRole="button"
              accessibilityLabel="Фильтры"
            >
              <SlidersHorizontal size={17} color={P.ink} strokeWidth={1.8} />
            </Pressable>
          </View>

          {/* ——— подбор ———
              Сразу под поиском, но строкой, а не блоком в рамке: два
              одинаковых по весу входа рядом заставляли выбирать не мастера,
              а способ выбирать. Здесь же порядок читается сам собой —
              «знаю, что хочу» сверху, «не знаю» строкой ниже.

              Внизу, под витриной, этой строки быть не должно: туда
              долистывает один из десяти, а нужна она как раз тем, кто
              растерялся на первом экране. */}
          <Pressable
            style={({ pressed }) => [styles.findRow, pressed && styles.pressedSoft]}
            onPress={() => router.push('/(app)/client/find')}
          >
            <Sparkles size={15} color={P.brand} strokeWidth={1.8} />
            <Text style={styles.findRowText}>
              Не знаете, кого выбрать? <Text style={styles.findRowLink}>Подберём за три ответа</Text>
            </Text>
            <ChevronRight size={15} color={P.faint} strokeWidth={2} />
          </Pressable>

          {/* ——— ремонт ———
              Той же строкой и сразу за подбором: за подшивом приходят чаще,
              чем за пошивом, но до сих пор внутри приложения слова «ремонт»
              не было вовсе — только метка у мастеров в каталоге, которую
              надо было сначала заметить. */}
          <Pressable
            style={({ pressed }) => [styles.findRow, pressed && styles.pressedSoft]}
            onPress={() => router.push('/(app)/client/repair')}
          >
            <Scissors size={15} color={P.brand} strokeWidth={1.8} />
            <Text style={styles.findRowText}>
              Нужен не пошив, а ремонт?{' '}
              <Text style={styles.findRowLink}>Подшить, ушить — с ценой сразу</Text>
            </Text>
            <ChevronRight size={15} color={P.faint} strokeWidth={2} />
          </Pressable>

          {/* Специализации — быстрый вход в каталог с готовым фильтром */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.specRow}
            style={styles.specScroll}
          >
            {SPECIALIZATIONS.map((s) => (
              <Pressable
                key={s}
                style={({ pressed }) => [styles.specChip, pressed && styles.pressedSoft]}
                onPress={() =>
                  router.push({
                    pathname: '/(app)/client/(tabs)/catalog',
                    params: { specialization: s },
                  })
                }
              >
                <Text style={styles.specChipText}>{s}</Text>
              </Pressable>
            ))}
          </ScrollView>

          {/* ——— активный заказ ———
              Песочная секция во всю ширину: она делит длинную главную на
              «мои дела» и «витрину». Линией тут не обойтись — ниже идёт
              лента фотографий, и любая линия рядом с ней теряется */}
          {featured && featuredStep ? (
            <View style={styles.orderSection}>
              <View style={styles.orderSectionHead}>
                <Text style={styles.label}>Активный заказ</Text>
                <Text style={styles.orderNumber}>№{featured.number}</Text>
              </View>

              <Pressable
                style={({ pressed }) => [styles.orderCard, pressed && styles.pressedSoft]}
                onPress={() => openOrder(featured.id)}
              >
                <View style={styles.orderRow}>
                  {featured.master?.avatar_url ? (
                    <Image
                      source={{ uri: featured.master.avatar_url }}
                      style={styles.orderAvatar}
                      contentFit="cover"
                    />
                  ) : (
                    <InitialsAvatar name={featured.master?.full_name} size={44} />
                  )}
                  <View style={styles.orderInfo}>
                    <Text style={styles.orderMaster} numberOfLines={1}>
                      {featured.master?.full_name ?? 'Мастер'}
                    </Text>
                    <Text style={styles.orderDesc} numberOfLines={1}>
                      {featured.description}
                    </Text>
                  </View>
                  {featured.price != null ? (
                    <Text style={styles.orderPrice}>
                      {featured.price.toLocaleString('ru-RU')} ₽
                    </Text>
                  ) : null}
                </View>

                <OrderStatusTracker status={featured.status} view="labels" />

                <View style={styles.orderActions}>
                  {/* Главное действие бордовое и одно на экран. Если шаг не
                      требует решения («мастер шьёт»), кнопка называет не
                      действие, а вход в заказ — обещать нажатием нечего */}
                  <Pressable
                    style={({ pressed }) => [styles.orderBtn, pressed && styles.orderBtnPressed]}
                    onPress={() => openOrder(featured.id)}
                  >
                    <Text style={styles.orderBtnText}>
                      {featuredStep.action ?? 'Открыть заказ'}
                    </Text>
                  </Pressable>
                  <Pressable
                    style={({ pressed }) => [styles.orderChat, pressed && styles.pressedSoft]}
                    onPress={() =>
                      router.push({
                        pathname: '/(app)/client/chat/[orderId]',
                        params: { orderId: featured.id },
                      })
                    }
                    accessibilityRole="button"
                    accessibilityLabel="Написать мастеру"
                  >
                    <MessageCircle size={17} color={P.ink} strokeWidth={1.8} />
                  </Pressable>
                </View>
              </Pressable>

              {activeOrders.length > 1 ? (
                <Pressable
                  style={({ pressed }) => [styles.moreOrders, pressed && styles.pressedSoft]}
                  onPress={() => router.push('/(app)/client/(tabs)/orders')}
                >
                  <Text style={styles.moreOrdersText}>
                    Ещё {activeOrders.length - 1}{' '}
                    {plural(activeOrders.length - 1, 'заказ', 'заказа', 'заказов')}
                  </Text>
                  <ChevronRight size={15} color={P.faint} strokeWidth={2} />
                </Pressable>
              ) : null}
            </View>
          ) : null}

          {/* Плитки «Мои мерки», «Избранное», «Мои вещи» отсюда убраны.
              Две из трёх были вторым входом в то, что уже стоит строкой в
              профиле, — человек находил раздел в двух местах и не понимал,
              одно это или разное. Избранное переехало в профиль к остальным
              личным разделам. Главная теперь про заказ и про работы
              мастеров: полтора экрана освободилось до ленты. */}

          {/* Пока ищут — заголовок называет, что показано. «Все» превращается
              в сброс: уводить отсюда в каталог мастеров больше некуда, лента
              под заголовком и так вся, а во время поиска нужен выход обратно.
              Раньше «Все» вело к списку мастеров — на кнопку у работ это
              читалось как «показать все работы», а выбрасывало к людям. */}
          <View style={styles.worksHead}>
            <Text style={styles.sectionTitle}>
              {!found
                ? 'Работы мастеров'
                : found.length
                  ? 'Нашлось по вашему запросу'
                  : 'Ничего не нашлось'}
            </Text>
            {found ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8} style={webHit(8)}>
                <Text style={styles.worksAll}>Сбросить</Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      }
      renderItem={({ item }) => {
        if (isGridGap(item)) return <View style={styles.post} />;
        return (
          <Pressable
            style={({ pressed }) => [styles.post, pressed && styles.pressedSoft]}
            onPress={() =>
              router.push({ pathname: '/(app)/client/master/[id]', params: { id: item.master_id } })
            }
          >
            <Image
              source={{ uri: item.photo_url }}
              style={[styles.postImage, { width: imgSize, height: imgSize }]}
              contentFit="cover"
            />
            {item.title ? (
              <Text style={styles.postTitle} numberOfLines={1}>
                {item.title}
              </Text>
            ) : null}
            {/* Имя и город вместо аватарки над фото: в две колонки аватарка
                съедала строку, а имя мастера — то, ради чего работу открывают */}
            <Text style={styles.postMaster} numberOfLines={1}>
              {item.profiles?.full_name ?? 'Мастер'}
              {item.profiles?.city ? ` · ${item.profiles.city}` : ''}
            </Text>
          </Pressable>
        );
      }}
    />
    </PullToRefresh>
  );
}

/** «1 заказ / 2 заказа / 5 заказов» */
function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  container: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg,
    paddingBottom: Space.xxl,
  },
  containerGrid: { maxWidth: GridWidth },
  worksRow: { gap: Space.md },
  header: { marginBottom: Space.lg },
  pressedSoft: { backgroundColor: P.bgSoft },

  topRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
  },
  hello: { ...T.h1, flex: 1 },

  // ——— поиск ———
  // Поле и фильтры в одной раме, разделённые волосяной линией: это один
  // инструмент, а не поле и кнопка рядом
  searchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    height: ControlHeight,
    marginTop: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    overflow: 'hidden',
    maxWidth: 560,
  },
  searchField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    height: '100%',
    paddingHorizontal: Space.lg - 2,
  },
  // outlineStyle убирает синюю рамку фокуса в браузере: рамка уже есть у всей
  // строки, и вторая внутри неё выглядит поломкой
  searchInput: {
    ...T.meta,
    flex: 1,
    // Поле растягиваем на всю высоту рамки. Без этого сам ввод был высотой
    // в строку текста (21 точка), а рамка вокруг — 46–52: нажатие по рамке
    // выше или ниже строки в браузере не ставило курсор, и казалось, что
    // поле не реагирует
    alignSelf: 'stretch',
    // 16, а не 15: Safari на iPhone насильно увеличивает страницу, когда
    // кегль поля меньше шестнадцати. Человек тапает в поиск — экран прыгает
    // и остаётся увеличенным, выходить обратно приходится пальцами
    fontSize: 16,
    color: P.ink,
    height: '100%',
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  searchDivider: { width: 1, height: 20, backgroundColor: P.line },
  searchFilters: { height: '100%', justifyContent: 'center', paddingHorizontal: Space.lg - 2 },

  // ——— чипы ———
  // flexShrink: 0 обязателен: во flex-колонке строка чипов иначе сжимается
  // до нуля высоты и пропадает
  specScroll: { flexGrow: 0, flexShrink: 0 },
  specRow: { gap: Space.sm, paddingVertical: Space.md },
  specChip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm,
  },
  specChipText: { ...T.meta, fontSize: 13.5, color: P.ink },

  // ——— активный заказ ———
  orderSection: {
    backgroundColor: P.sand,
    borderRadius: Radius.xl,
    padding: Space.lg,
    gap: Space.md,
    marginTop: Space.sm,
  },
  orderSectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  label: T.label,
  orderNumber: { ...T.meta, fontSize: 12 },
  orderCard: {
    backgroundColor: P.surface,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    padding: Space.lg,
    gap: Space.md,
  },
  orderRow: { flexDirection: 'row', gap: Space.md, alignItems: 'center' },
  orderAvatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: P.lineSoft },
  avatarEmpty: { borderWidth: 1, borderColor: P.line },
  orderInfo: { flex: 1, gap: 2 },
  orderMaster: T.title,
  orderDesc: T.meta,
  orderPrice: T.price,
  orderActions: {
    flexDirection: 'row',
    gap: Space.sm,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.md,
  },
  orderBtn: {
    flex: 1,
    height: 38,
    borderRadius: Radius.sm + 1,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderBtnPressed: { backgroundColor: P.brandPress },
  orderBtnText: { ...T.button, fontSize: 14, color: P.onBrand },
  orderChat: {
    width: 38,
    height: 38,
    borderRadius: Radius.sm + 1,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  moreOrders: { flexDirection: 'row', alignItems: 'center', gap: Space.xs, alignSelf: 'flex-start' },
  moreOrdersText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },

  // ——— витрина работ ———
  worksHead: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    marginTop: Space.xl,
    marginBottom: Space.md,
  },
  sectionTitle: T.h2,
  worksAll: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium },
  notFound: { alignItems: 'center', gap: Space.md },
  notFoundBtn: {
    minHeight: ControlHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.xxl,
  },
  notFoundBtnText: { ...T.button, color: P.ink },

  post: { flex: 1, marginBottom: Space.lg, gap: Space.xs + 2 },
  postImage: { borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  postTitle: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.medium },
  postMaster: { ...T.meta, fontSize: 12 },

  // ——— подбор ———
  // Строка, а не блок в рамке: рамка сделала бы из неё вторую кнопку-поиск
  findRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.sm,
  },
  findRowText: { ...T.meta, flex: 1, fontSize: 13 },
  findRowLink: { color: P.ink, fontFamily: FontFamily.medium },

  empty: { ...T.meta, textAlign: 'center', marginTop: Space.xl },
}));
