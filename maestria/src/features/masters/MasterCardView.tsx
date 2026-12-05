import { Image } from 'expo-image';
import { CalendarClock, ChevronLeft, ChevronRight, Clock, Heart, ImageOff, Inbox, PackageCheck, Ruler, Star, type LucideIcon } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { InitialsAvatar } from '@/components/initials-avatar';
import { EmptyState } from '@/components/empty-state';
import { Skeleton } from '@/components/motion';
import { measureOrigin, PhotoViewer, type PhotoOrigin } from '@/components/photo-viewer';
import { CollapsibleRow } from '@/components/collapsible-row';
import { Rating } from '@/components/rating';
import { DocumentsBadge } from '@/components/documents-badge';
import { useScreenFrame } from '@/components/screen-width';
import { VerificationBadge } from '@/components/verification-badge';
import {
  ContentWidth,
  ControlHeight,
  FontFamily,
  GridWidth,
  Radius,
  Space,
  } from '@/constants/design';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useAuth } from '@/features/auth/auth-context';
import { getFavoriteIds, toggleFavorite } from '@/features/masters/favorites';
import { FEATURED_LIMIT, getMaster, getPortfolio, getPortfolioCount } from '@/features/masters/masters';
import { queueLabel } from '@/features/masters/services';
import { daysLabel, getMasterServices, type MasterService } from '@/features/masters/repair';
import { useFeatured } from '@/features/masters/use-featured';
import { PortfolioGrid } from '@/features/masters/PortfolioGrid';
import { type MasterCard, type PortfolioItem } from '@/features/masters/types';
import { itemLabel } from '@/features/orders/item-label';
import { getSharedOrders } from '@/features/orders/orders';
import { formatResponseValue } from '@/features/orders/response-time';
import { type Order } from '@/features/orders/types';
import { ReviewItem } from '@/features/reviews/ReviewItem';
import { getMasterReviews, type ReviewWithAuthor } from '@/features/reviews/reviews';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { formatMonthOf } from '@/lib/dates';

// С этой ширины работа показывается в две колонки: фото слева, разбор справа
const TWO_COLUMN_FROM = 760;

/**
 * С какой ширины страница мастера раскладывается в две колонки и какой
 * ширины боковой столбец.
 *
 * 1100 оставляет главной колонке около 980 точек — работы и отзывы там
 * читаются, а факты («Опыт — 10 лет») уходят в узкий столбец, где подпись
 * и значение остаются рядом. В одну колонку факты на всю ширину монитора
 * расползались бы по краям экрана.
 */
const PAGE_TWO_COLUMN_FROM = 1100;
const SIDE_COLUMN = 340;
// Сколько работ уходит в обложку над именем
/**
 * Сколько работ в обложке.
 *
 * Ровно столько же, сколько мастер может положить в витрину: если обложка
 * показывает четыре, а витрина держит шесть, мастер отмечает шестую и не
 * понимает, куда она делась.
 */
const COVER_COUNT = FEATURED_LIMIT;

/**
 * Сколько работ в ленте карточки.
 *
 * Двенадцати хватает, чтобы составить впечатление о мастере, и страница
 * остаётся лёгкой. Остальные — за кнопкой «Все работы», сеткой.
 */
const RAIL_LIMIT = 12;

/**
 * К какому размеру стремится плитка обложки на широком окне.
 *
 * Ширину обложки считаем от числа работ, а не растягиваем на всю сетку:
 * плитки квадратные, и у мастера с одной работой «на всю ширину» означало бы
 * квадрат 1392×1392 — фотография во весь экран вместо обложки. На телефоне
 * цель заведомо больше экрана: там одна работа занимает всю ширину, две
 * делят её пополам.
 */
/** Предел стороны фотографии в ленте работ — чтобы она не занимала экран целиком */
const WORK_PHOTO_MAX = 560;

/**
 * Сколько прежних заказов называем вещами.
 *
 * Двух хватает, чтобы человек узнал мастера («а, это у него пальто и
 * юбка»). Дальше строка перестаёт быть напоминанием и становится списком,
 * а список заказов у клиента уже есть свой.
 */
const PAST_SHOWN = 2;

const COVER_TILE_WIDE = 350;
const COVER_TILE_NARROW = 400;

/**
 * Страница мастера глазами клиента: обложка, имя, рассказ о себе, лента работ,
 * условия и отзывы — одной прокруткой, без вкладок.
 *
 * Вкладок здесь нет намеренно: у мастера может не быть ни отзывов, ни части
 * разделов, и переключатель вёл бы на пустые экраны. Пустое просто не рисуется.
 *
 * Используется в трёх местах: публичная ссылка /m/<id>, карточка для вошедшего
 * клиента и предпросмотр «как меня видят» у самого мастера.
 */
export function MasterCardView({
  masterId,
  onOrder,
  onWrite,
  onSimilar,
  onOrderService,
  existingOrderId,
  onOpenExisting,
  preview,
  onOpenPastOrder,
  onLoaded,
}: {
  masterId: string;
  onOrder?: (master: MasterCard) => void;
  /** «Написать» — открыть переписку с мастером ещё до заявки */
  onWrite?: (master: MasterCard) => void;
  /** «Хочу похожее» — открыть заявку, взяв эту работу за основу */
  onSimilar?: (master: MasterCard, work: PortfolioItem) => void;
  /**
   * Заказать работу из прайса: заявка с уже написанным «Подшив брюк».
   * Отдельного потока для ремонта нет и не нужно — переписка, смета,
   * статусы и отзывы работают те же, разница только в первой строке.
   */
  onOrderService?: (master: MasterCard, service: MasterService) => void;
  // Если у клиента уже есть активная заявка с этим мастером — id последней,
  // тогда вместо «Оставить заявку» показываем «К заявке» + «Новая заявка».
  existingOrderId?: string | null;
  onOpenExisting?: () => void;
  /**
   * Мастер смотрит на СВОЮ карточку глазами клиента — показываем баннер.
   * Раньше это выводилось из «не передан onOrder», и мастер, открывший чужую
   * публичную ссылку, видел надпись «Так вашу карточку видят клиенты».
   */
  preview?: boolean;
  /**
   * Открыть прежний заказ у этого мастера — из строки «вы уже шили здесь».
   * Нет — строка остаётся, но нажимать её не на что: на публичной странице
   * заказов не бывает вовсе.
   */
  onOpenPastOrder?: (orderId: string) => void;
  /** Мастер загружен — чтобы страница могла подставить его имя в заголовок
   *  вкладки и в превью ссылки, не запрашивая те же данные второй раз. */
  onLoaded?: (master: MasterCard) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const { width } = useWindowDimensions();
  const insets = useSafeAreaInsets();
  const { session } = useAuth();
  const wide = width >= TWO_COLUMN_FROM;
  useScreenFrame([styles.body, wide && styles.bodyWide]);
  // Страница в две колонки: главная (работы, отзывы) и боковая (о себе, факты)
  const twoCol = width >= PAGE_TWO_COLUMN_FROM;
  const [master, setMaster] = useState<MasterCard | null>(null);
  // В ленте — первые RAIL_LIMIT; остальные догружаются по кнопке
  const [portfolio, setPortfolio] = useState<PortfolioItem[]>([]);
  const [isFavorite, setIsFavorite] = useState(false);
  /** Прайс на ремонт и подгонку — то, за чем к портному приходят чаще, чем за пошивом */
  const [services, setServices] = useState<MasterService[]>([]);
  const [total, setTotal] = useState(0);
  const [all, setAll] = useState<PortfolioItem[] | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [loadingAll, setLoadingAll] = useState(false);
  const [reviews, setReviews] = useState<ReviewWithAuthor[]>([]);
  const [loading, setLoading] = useState(true);
  /**
   * Какие справочные разделы карточки человек развернул на телефоне.
   * Объявлено здесь, вместе с остальным состоянием: ниже по файлу есть
   * ранние выходы (заготовка при загрузке, «мастер не найден»), и хук
   * после них вызывался бы не на каждой отрисовке.
   */
  const [openAbout, setOpenAbout] = useState<Record<string, boolean>>({});
  const [workIndex, setWorkIndex] = useState(0);
  // Фото, открытое на весь экран: обложка и работы должны разглядываться
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  // Из какой плитки открыли — просмотрщик вырастит фотографию оттуда
  const [photoFrom, setPhotoFrom] = useState<PhotoOrigin | null>(null);
  const coverTilesRef = useRef<Record<string, View | null>>({});

  const railRef = useRef<FlatList<PortfolioItem>>(null);

  // Держим колбэк в ref: если положить его в зависимости эффекта, любая
  // перерисовка родителя перезапускала бы все три запроса
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;

  useEffect(() => {
    if (!session || !masterId) return;
    getFavoriteIds(session.user.id).then((ids) => setIsFavorite(ids.has(masterId)));
  }, [session, masterId]);

  /**
   * Что человек уже шил у этого мастера.
   *
   * Карточка говорила с постоянным клиентом так же, как с посторонним:
   * ни слова о том, что они знакомы. А это первое, что человек хочет
   * узнать, открыв мастера из каталога через полгода, — «это тот самый, у
   * кого я шила пальто?». Строка отвечает раньше, чем он начнёт вспоминать.
   *
   * Только доведённое до конца: незавершённые заказы — это не «уже шил», а
   * «шью прямо сейчас», и о них карточка говорит своей кнопкой «К заявке».
   */
  const [pastOrders, setPastOrders] = useState<Order[]>([]);

  useEffect(() => {
    if (!session || !masterId || preview) return;
    let alive = true;

    getSharedOrders(session.user.id, masterId).then((list) => {
      if (alive) setPastOrders(list.filter((o) => o.status === 'completed'));
    });

    return () => {
      alive = false;
    };
  }, [session, masterId, preview]);

  /** Красим сразу и откатываем при ошибке: сердечко, которое думает, ощущается сломанным */
  async function handleFavorite() {
    if (!session || !masterId) return;
    const next = !isFavorite;
    setIsFavorite(next);
    const { error } = await toggleFavorite(session.user.id, masterId, next);
    if (error) setIsFavorite(!next);
  }

  useEffect(() => {
    if (!masterId) return;
    Promise.all([
      getMaster(masterId),
      getPortfolio(masterId, RAIL_LIMIT),
      getMasterReviews(masterId),
      getPortfolioCount(masterId),
      getMasterServices(masterId),
    ]).then(([m, p, r, count, srv]) => {
      setMaster(m);
      setPortfolio(p);
      setReviews(r);
      setTotal(count);
      setServices(srv);
      setLoading(false);
      if (m) onLoadedRef.current?.(m);
    });
  }, [masterId]);

  /**
   * Витрина прямо здесь — мастер видит карточку глазами клиента и тут же
   * решает, что показывать первым. Уходить за этим в портфолио и возвращаться
   * сверять — ровно тот путь, на котором и теряется настройка.
   */
  const featured = useFeatured(all ?? portfolio, (id, isFeatured) => {
    setPortfolio((prev) => prev.map((w) => (w.id === id ? { ...w, featured: isFeatured } : w)));
    setAll((prev) => prev?.map((w) => (w.id === id ? { ...w, featured: isFeatured } : w)) ?? prev);
  });

  if (loading) {
    return <MasterCardSkeleton wide={wide} />;
  }

  if (!master) {
    return (
      <View style={styles.center}>
        <Text style={styles.empty}>Мастер не найден</Text>
      </View>
    );
  }

  // «Заказы на паузе» у мастера
  const paused = !master.accepts_orders;

  // Короткая величина для полосы статистики: «до часа», «2–3 дня».
  // Пусто, пока ответов слишком мало, чтобы говорить о сроке
  const responseText = formatResponseValue(master.response_minutes, master.answered_orders);

  const priceText =
    master.price_from != null
      ? master.price_to != null
        ? `${master.price_from.toLocaleString('ru-RU')} – ${master.price_to.toLocaleString('ru-RU')} ₽`
        : `от ${master.price_from.toLocaleString('ru-RU')} ₽`
      : 'По договорённости';

  // Ширина карточки работы = ширина колонки, в которой лежит лента: листается
  // ровно по одной. В две колонки лента живёт в главной, а не во всей странице.
  const contentWidth = twoCol
    ? Math.min(width, GridWidth) - Space.xl * 2 - SIDE_COLUMN - Space.xxl
    : Math.min(width, ContentWidth) - Space.xl * 2;
  /**
   * Полоса статистики — одна на обе раскладки.
   *
   * Три числа, ради которых сюда смотрят: сколько лет шьёт, сколько работ
   * показал, как быстро отвечает. Раньше это были три серые строки со
   * значками среди пяти таких же, и глаз не отличал «12 лет опыта» от
   * «ткань покупает мастер».
   *
   * Стоит сразу под рассказом о себе, а не в «Условиях». Сначала полоса
   * попала туда — и заголовок начал врать: опыт, число работ и срок ответа
   * не условия работы, а то, кем мастер является. Условия — это срок,
   * приём заказов, ткань и цена, они остались под своим заголовком.
   *
   * Переменной, а не вёрсткой на месте: у карточки две раскладки — узкая и
   * двухколоночная, — и вставленный дважды блок разошёлся бы при первой же
   * правке. Так уже было с «Условиями»: их две копии, и в одной из них
   * полоса не появилась вовсе.
   */
  /**
   * Прайс на ремонт — отдельным разделом, а не строкой в «Условиях».
   *
   * Это другой повод прийти: за пошивом идут раз в сезон, а подшить брюки
   * несут в ближайшую субботу. Человек, который зашёл посмотреть портфолио,
   * должен наткнуться на «замена молнии — от 1 000 ₽» и понять, что сюда
   * можно и с мелочью.
   *
   * Каждая строка — кнопка: нажатие открывает обычную заявку с уже
   * написанным названием работы. Заставлять человека печатать «подшив брюк»
   * после того, как он ткнул в «Подшив брюк», — издевательство.
   */
  const priceList =
    services.length > 0 ? (
      <Section label="Ремонт и подгонка">
        {services.map((srv) => {
          const row = (
            <View style={styles.srvRow}>
              <View style={styles.srvText}>
                <Text style={styles.srvTitle}>{srv.title}</Text>
                {daysLabel(srv.days) ? <Text style={styles.srvDays}>{daysLabel(srv.days)}</Text> : null}
              </View>
              <Text style={styles.srvPrice}>от {srv.price_from.toLocaleString('ru-RU')} ₽</Text>
            </View>
          );

          // Гостю и самому мастеру нажимать не на что: у первого нет входа,
          // второй смотрит собственную карточку
          return onOrderService && master ? (
            <Pressable
              key={srv.id}
              style={({ pressed }) => [styles.srvPressable, pressed && styles.srvPressed]}
              onPress={() => onOrderService(master, srv)}
            >
              {row}
            </Pressable>
          ) : (
            <View key={srv.id}>{row}</View>
          );
        })}
        <Text style={styles.srvNote}>
          Цена «от»: точную мастер назовёт, когда увидит вещь.
        </Text>
      </Section>
    ) : null;

  /**
   * Справочная часть карточки: кому шьёт, что шьёт, на каких условиях.
   *
   * Раньше эти три раздела стояли в файле дважды — по копии на широкую
   * раскладку и на телефонную, потому что на телефоне между ними
   * вклиниваются работы и прайс. Комментарий выше про «две копии, и правка
   * в одной из них» — как раз про них; теперь копия одна.
   *
   * На телефоне разделы свёрнуты в строки: это справка, а не то, ради чего
   * страницу открывают. Ответ при этом виден не разворачивая — он стоит в
   * самой строке («Для кого · Женская, Детская»). На широком окне
   * сворачивать нечего: справка живёт в боковой колонке, места там вдоволь,
   * и свёрнутая строка оставила бы полколонки пустыми.
   */
  const foldable = (id: string, label: string, value: string, children: React.ReactNode) =>
    twoCol ? (
      <Section label={label}>{children}</Section>
    ) : (
      <CollapsibleRow
        label={label}
        value={value}
        open={openAbout[id] === true}
        onToggle={() => setOpenAbout((prev) => ({ ...prev, [id]: !prev[id] }))}
      >
        {children}
      </CollapsibleRow>
    );

  const audienceSection = master?.specializations?.length
    ? foldable(
        'audience',
        'Для кого',
        master.specializations.join(' · '),
        <View style={styles.chips}>
          {master.specializations.map((sp) => (
            <View key={sp} style={styles.chip}>
              <Text style={styles.chipText}>{sp}</Text>
            </View>
          ))}
        </View>,
      )
    : null;

  /** «Любые типы» — это ответ целиком, теги services при нём не показываем */
  const sewsSection = !master
    ? null
    : master.works_any_type
      ? foldable(
          'sews',
          'Что шью',
          'любые типы одежды',
          <>
            <Text style={styles.anyType}>Любые типы одежды</Text>
            {(master.exclusions ?? []).length > 0 ? (
              <View style={styles.chips}>
                <Text style={styles.exceptLabel}>Кроме:</Text>
                {master.exclusions!.map((sp) => (
                  <View key={sp} style={styles.chip}>
                    <Text style={styles.chipText}>{sp}</Text>
                  </View>
                ))}
              </View>
            ) : null}
          </>,
        )
      : master.services.length > 0
        ? foldable(
            'sews',
            'Что шью',
            master.services.slice(0, 2).join(', ') +
              (master.services.length > 2 ? ` +${master.services.length - 2}` : ''),
            <View style={styles.chips}>
              {master.services.map((sp) => (
                <View key={sp} style={styles.chip}>
                  <Text style={styles.chipText}>{sp}</Text>
                </View>
              ))}
            </View>,
          )
        : null;

  const termsSection = !master
    ? null
    : foldable(
        'terms',
        'Условия',
        [
          master.turnaround_days ? `~${master.turnaround_days} дней` : null,
          master.accepts_orders ? 'принимает заказы' : 'сейчас не принимает',
        ]
          .filter(Boolean)
          .join(' · '),
        <>
          <View style={styles.facts}>
            {master.turnaround_days ? (
              <Fact icon={Clock} label="Срок" value={`~${master.turnaround_days} дней`} />
            ) : null}
            <Fact
              icon={Inbox}
              label="Заказы"
              value={master.accepts_orders ? 'Принимает' : 'Сейчас не принимает'}
              muted={!master.accepts_orders}
            />
            {/* Очередь: сколько взял и когда ближайшее окно. Без этого
                «принимает» ничего не говорит о том, когда дойдут руки */}
            {queueLabel(master) ? (
              <Fact icon={CalendarClock} label="Очередь" value={queueLabel(master)!} />
            ) : null}
            {/* Как отдать вещь. Половине людей ехать не нужно вовсе, если
                мастер работает по почте, а половина не отдаст вещь курьеру
                ни за какие деньги — раньше это выяснялось в переписке */}
            {master.pickup?.length ? (
              <Fact icon={PackageCheck} label="Передача вещи" value={master.pickup.join(' · ')} />
            ) : null}
            {/* Только когда мастер ответил. Пустое поле не значит «покупает
                клиент» — значит, его не спрашивали, и врать за него нельзя */}
            {master.fabric_by_master !== null ? (
              <Fact
                icon={Ruler}
                label="Ткань"
                value={master.fabric_by_master ? 'Покупает мастер' : 'Покупает клиент'}
              />
            ) : null}
          </View>
          {/* Цена в шапке — ориентир, а не счёт. Без этой строки «от 1 000 ₽»
              читается как окончательная цифра, и человек либо боится
              отправлять заявку, либо ждёт ровно эту сумму */}
          <Text style={styles.priceHint}>
            Точную цену мастер назовёт после заявки — её можно принять или отклонить.
          </Text>
        </>,
      );

  const statsStrip = (
    <View style={styles.stats}>
      {master && master.experience_years > 0 ? (
        <View style={styles.stat}>
          <Text style={styles.statValue}>{master.experience_years}</Text>
          <Text style={styles.statLabel}>
            {plural(master.experience_years, 'год', 'года', 'лет')} опыта
          </Text>
        </View>
      ) : null}
      {total > 0 ? (
        <View style={[styles.stat, styles.statDivided]}>
          <Text style={styles.statValue}>{total}</Text>
          <Text style={styles.statLabel}>{plural(total, 'работа', 'работы', 'работ')}</Text>
        </View>
      ) : null}
      {responseText ? (
        <View style={[styles.stat, styles.statDivided]}>
          <Text style={[styles.statValue, styles.statValueWord]} numberOfLines={1}>
            {responseText}
          </Text>
          <Text style={styles.statLabel}>ответ</Text>
        </View>
      ) : null}
    </View>
  );

  const cover = portfolio.slice(0, COVER_COUNT);
  // Сколько плиток показываем и какой ширины получается вся обложка
  const coverTiles = Math.min(cover.length, wide ? COVER_COUNT : 2);
  const coverWidth = Math.min(
    GridWidth,
    coverTiles * (wide ? COVER_TILE_WIDE : COVER_TILE_NARROW) + 4 * (coverTiles - 1) + 8,
  );

  function scrollWorks(delta: number) {
    const next = Math.min(Math.max(workIndex + delta, 0), portfolio.length - 1);
    setWorkIndex(next);
    railRef.current?.scrollToIndex({ index: next, animated: true });
  }

  // Отвечать может только тот, о ком отзыв. Считаем по пользователю, а не по
  // флагу preview: мастер, открывший свою же публичную ссылку, — тоже хозяин.
  const isOwner = !!session && session.user.id === masterId;

  // Ответ вписываем в уже загруженный список: перезапрашивать отзывы ради
  // строки, которую мы только что сами и отправили, незачем
  function applyReply(reviewId: string, text: string) {
    setReviews((prev) =>
      prev.map((r) =>
        r.id === reviewId
          ? { ...r, master_reply: text, master_reply_at: new Date().toISOString() }
          : r,
      ),
    );
  }

  /* ——— отзывы: внизу, после работ ———
     Метка была «ОТЗЫВЫ · 4»: прописными, с точкой и числом — читается как
     техническая надпись, а не как оценка мастера. Число ушло в строку-итог
     под меткой, где рядом с ним есть смысл: звёзды и средний балл. Так раздел
     начинается с ответа «его хвалят?», а не с количества.

     Блок собран один раз на обе раскладки: в двух колонках он живёт в главной,
     в одной — под условиями, но содержимое у них одно и то же. */
  /**
   * Работы: лента из первых RAIL_LIMIT и кнопка «Все работы».
   *
   * Раньше этот блок был написан дважды — для одноколоночной и двухколоночной
   * раскладки, слово в слово. Две копии одной вёрстки расходятся молча, это мы
   * уже проходили на карточке заказа, поэтому здесь он один.
   */

  const shown = portfolio;

  /**
   * Догружаем остальные работы один раз и запоминаем: свернул и развернул
   * обратно — второй раз в сеть не ходим.
   */
  async function toggleAllWorks() {
    if (expanded) {
      setExpanded(false);
      return;
    }
    if (all) {
      setExpanded(true);
      return;
    }
    setLoadingAll(true);
    const items = await getPortfolio(masterId);
    setAll(items);
    setLoadingAll(false);
    setExpanded(true);
  }

  const worksSection = (
    <>
            {/* ——— работы: крупно и листаются ——— */}
            {shown.length > 0 ? (
              <View style={styles.section}>
                <View style={styles.sectionHead}>
                  <Text style={styles.sectionLabel}>Работы</Text>
                  {shown.length > 1 ? (
                    <View style={styles.nav}>
                      <Text style={styles.counter}>
                        {pad(workIndex + 1)} / {pad(shown.length)}
                      </Text>
                      <Pressable
                        style={[styles.arrow, workIndex === 0 && styles.arrowOff]}
                        onPress={() => scrollWorks(-1)}
                        disabled={workIndex === 0}
                        accessibilityLabel="Предыдущая работа"
                      >
                        <ChevronLeft size={16} color={P.ink} strokeWidth={2} />
                      </Pressable>
                      <Pressable
                        style={[styles.arrow, workIndex === shown.length - 1 && styles.arrowOff]}
                        onPress={() => scrollWorks(1)}
                        disabled={workIndex === shown.length - 1}
                        accessibilityLabel="Следующая работа"
                      >
                        <ChevronRight size={16} color={P.ink} strokeWidth={2} />
                      </Pressable>
                    </View>
                  ) : null}
                </View>

                <FlatList
                  ref={railRef}
                  data={shown}
                  keyExtractor={(w) => w.id}
                  horizontal
                  showsHorizontalScrollIndicator={false}
                  snapToInterval={contentWidth + Space.md}
                  decelerationRate="fast"
                  ItemSeparatorComponent={() => <View style={{ width: Space.md }} />}
                  getItemLayout={(_, i) => ({
                    length: contentWidth + Space.md,
                    offset: (contentWidth + Space.md) * i,
                    index: i,
                  })}
                  onMomentumScrollEnd={(e) =>
                    setWorkIndex(Math.round(e.nativeEvent.contentOffset.x / (contentWidth + Space.md)))
                  }
                  renderItem={({ item }) => (
                    <WorkCard
                      work={item}
                      width={contentWidth}
                      wide={wide}
                      onOpenPhoto={(at) => {
                        setPhotoFrom(at ?? null);
                        setOpenPhoto(item.photo_url);
                      }}
                      onSimilar={onSimilar ? () => onSimilar(master, item) : undefined}
                    />
                  )}
                />
              </View>
            ) : (
              <View style={styles.section}>
                <Text style={styles.sectionLabel}>Работы</Text>
                <EmptyState
                  icon={ImageOff}
                  title="Мастер ещё не добавил работы"
                  hint={
                    preview
                      ? 'Клиенты смотрят на работы в первую очередь — добавьте несколько в портфолио.'
                      : 'Спросите его о прошлых заказах в переписке.'
                  }
                />
              </View>
            )}



      {/* Остальные работы — сеткой, а не продолжением ленты. Пролистать
          полсотни штук по одной стрелкой никто не станет: человек посмотрит
          три-четыре и уйдёт. В сетке видно двенадцать разом, и глаз сам
          цепляется за нужное */}
      {total > shown.length ? (
        <View style={styles.allWorks}>
          <Pressable
            style={({ pressed }) => [styles.allWorksBtn, pressed && styles.allWorksPressed]}
            onPress={toggleAllWorks}
            disabled={loadingAll}
          >
            <Text style={styles.allWorksText}>
              {loadingAll
                ? 'Загружаем…'
                : expanded
                  ? 'Свернуть'
                  : `Все работы (${total})`}
            </Text>
          </Pressable>

          {expanded ? (
            <PortfolioGrid
              items={all}
              onOpen={(w, at) => {
                setPhotoFrom(at ?? null);
                setOpenPhoto(w.photo_url);
              }}
            />
          ) : null}
        </View>
      ) : null}
    </>
  );

  const reviewsSection = (
    <Section label="Отзывы">
      {reviews.length > 0 ? (
        <View style={styles.reviewsSummary}>
          <Rating value={master.rating} count={master.reviews_count} size={15} />
        </View>
      ) : null}
      {reviews.length > 0 ? (
        reviews.map((rev) => (
          <ReviewItem key={rev.id} review={rev} canReply={isOwner} onReplied={applyReply} />
        ))
      ) : (
        <Text style={styles.noReviews}>
          Пока нет отзывов — они появляются после выполненных заказов.
        </Text>
      )}
    </Section>
  );

  return (
    <View style={styles.root}>
      <ScrollView contentContainerStyle={styles.scroll}>
        {preview ? (
          <View style={styles.previewBanner}>
            <Text style={styles.previewText}>Так вашу карточку видят клиенты</Text>
          </View>
        ) : null}

        {/* ——— обложка: первые работы ровным рядом ———
            Была мозаика «одна большая + мелкие» высотой 190 точек. На мониторе
            это давало плитки пропорцией 4,9:1 — щели, в которых от квадратной
            фотографии видно пятую часть по высоте. Разобрать, что на снимке,
            было невозможно, и обложка теряла смысл: она показывала работы так,
            что работ не видно.
            Теперь плитки квадратные — ровно как сами файлы (редактор при
            загрузке даёт квадрат), поэтому не отрезается ничего. */}
        {cover.length > 0 && !wide ? (
          /* На телефоне обложка листается, а не делится пополам.
             Два квадрата в ряд на 375 точках дают работу шириной с
             спичечный коробок — по такой картинке решение «шить у него или
             нет» не принимают. Целая фотография во всю ширину и свайп —
             то движение, которого от галереи ждут рефлекторно. */
          <CoverGallery
            works={cover}
            width={Math.min(width, coverWidth) - 8}
            preview={preview}
            featured={featured}
            onOpenPhoto={(url, at) => {
              setPhotoFrom(at ?? null);
              setOpenPhoto(url);
            }}
          />
        ) : cover.length > 0 ? (
          <View style={[styles.cover, { maxWidth: coverWidth }]}>
            {cover.slice(0, coverTiles).map((w) => (
              <View key={w.id} style={styles.coverTile}>
                <Pressable
                  ref={(node) => {
                    coverTilesRef.current[w.id] = node;
                  }}
                  style={styles.coverFillWrap}
                  onPress={() =>
                    measureOrigin(coverTilesRef.current[w.id], (at) => {
                      setPhotoFrom(at);
                      setOpenPhoto(w.photo_url);
                    })
                  }
                >
                  <Image source={{ uri: w.photo_url }} style={styles.coverFill} contentFit="cover" />
                </Pressable>
                {/* Только в предпросмотре: клиенту звезда ни о чём не говорит,
                    а мастеру она здесь и нужна — он смотрит на витрину целиком */}
                {preview ? (
                  <Pressable
                    style={({ pressed }) => [styles.starBtn, pressed && styles.starPressed]}
                    onPress={() => featured.toggle(w)}
                    hitSlop={6}
                    accessibilityRole="switch"
                    accessibilityState={{ checked: w.featured }}
                    accessibilityLabel={w.featured ? 'Убрать из витрины' : 'Показывать в витрине'}
                  >
                    <Star
                      size={14}
                      color={P.onBrand}
                      fill={w.featured ? P.onBrand : 'transparent'}
                      strokeWidth={2}
                    />
                  </Pressable>
                ) : null}
              </View>
            ))}
          </View>
        ) : null}

        {preview && cover.length > 0 ? (
          <View style={styles.coverNote}>
            <Text style={styles.coverNoteText}>
              {featured.featuredCount > 0
                ? `В витрине ${featured.featuredCount} из ${featured.limit} — звездой добавляют и убирают`
                : `Витрина не выбрана: показываем последние работы. Отметьте звездой до ${featured.limit} лучших`}
            </Text>
            {featured.error ? <Text style={styles.coverNoteError}>{featured.error}</Text> : null}
          </View>
        ) : null}

        <View style={[styles.body, twoCol && styles.bodyWide]}>
          {/* ——— шапка ——— */}
          <View style={styles.header}>
            {master.profiles?.avatar_url ? (
              <Image source={{ uri: master.profiles.avatar_url }} style={styles.avatar} contentFit="cover" />
            ) : (
              /* Без фотографии — первая буква имени на цветном кружке, как в
                 переписках. Пустой серый круг читался как «фото не загрузилось» */
              <InitialsAvatar name={master.profiles?.full_name} size={76} />
            )}
            <View style={styles.headerText}>
              <Text style={styles.name}>{master.profiles?.full_name}</Text>
              {master.profiles?.city ? (
                <Text style={styles.city}>
                  {master.profiles.city}
                  {/* Станция рядом с городом, а не в «Условиях»: для ремонта
                      это первое, что человек ищет глазами */}
                  {master.metro ? ` · м. ${master.metro}` : master.district ? ` · ${master.district}` : ''}
                </Text>
              ) : null}
              {/* Оценка звёздами, а не числом: это первое, на что смотрят,
                  открыв страницу — и единственная строка, которую здесь
                  сравнивают с другими мастерами */}
              <View style={styles.headerRating}>
                <Rating value={master.rating} count={master.reviews_count} size={14} />
              </View>
              {master.verification_level !== 'beginner' ? (
                <View style={styles.badgeWrap}>
                  <VerificationBadge level={master.verification_level} />
                </View>
              ) : null}
              {master.documents_verified_at ? (
                <View style={styles.badgeWrap}>
                  <DocumentsBadge kind={master.documents_kind} verifiedAt={master.documents_verified_at} />
                </View>
              ) : null}
            </View>

            {/* Отметка «на будущее». В каталоге сердечко уже есть, а сюда
                человек приходит сравнивать — и решение «вернусь к этому»
                чаще созревает именно здесь. Гостю не показываем: нажать
                он не сможет, а кнопка без действия хуже её отсутствия */}
            {session && !preview ? (
              <Pressable
                onPress={handleFavorite}
                hitSlop={8}
                style={styles.favBtn}
                accessibilityRole="button"
                accessibilityLabel={isFavorite ? 'Убрать из избранного' : 'В избранное'}
              >
                <Heart
                  size={22}
                  color={isFavorite ? P.brand : P.faint}
                  fill={isFavorite ? P.brand : 'transparent'}
                  strokeWidth={1.8}
                />
              </Pressable>
            ) : null}
          </View>

          {/* ——— вы здесь уже шили ———
              Стоит сразу под именем, потому что меняет чтение всего, что
              ниже: цены, сроки и отзывы незнакомца и «своего» мастера
              человек читает по-разному. Показываем не число заказов, а
              вещи: «пальто в марте» узнаётся, «3 заказа» — нет. */}
          {pastOrders.length > 0 ? (
            <View style={styles.past}>
              <Text style={styles.pastLabel}>
                {pastOrders.length === 1 ? 'Вы здесь уже шили' : `Вы здесь уже шили · ${pastOrders.length}`}
              </Text>
              {pastOrders.slice(0, PAST_SHOWN).map((o) => (
                <Pressable
                  key={o.id}
                  style={({ pressed }) => [
                    styles.pastRow,
                    pressed && onOpenPastOrder && styles.pastRowPressed,
                  ]}
                  onPress={() => onOpenPastOrder?.(o.id)}
                  disabled={!onOpenPastOrder}
                  accessibilityRole={onOpenPastOrder ? 'link' : undefined}
                >
                  <PackageCheck size={15} color={P.success} strokeWidth={1.9} />
                  {/* На телефоне название режем короче: строка одна, и если
                      её съедает вещь, обрезается месяц — а он тут и есть
                      главное («в марте»), вещь только помогает вспомнить */}
                  <Text style={styles.pastText} numberOfLines={1}>
                    {itemLabel(o.description, wide ? 34 : 20)}
                    <Text style={styles.pastWhen}> · {formatMonthOf(o.created_at)}</Text>
                  </Text>
                  {onOpenPastOrder ? (
                    <ChevronRight size={15} color={P.faint} strokeWidth={2} />
                  ) : null}
                </Pressable>
              ))}
              {/* Остальные не перечисляем: строка отвечает «мы знакомы», а
                  полный список прежних заказов живёт в «Моих заказах» */}
              {pastOrders.length > PAST_SHOWN ? (
                <Text style={styles.pastMore}>
                  и ещё {pastOrders.length - PAST_SHOWN} — в ваших заказах
                </Text>
              ) : null}
            </View>
          ) : null}

          {/* ——— две колонки на широком окне ———
              Слева то, что листают и читают долго (работы, отзывы), справа
              короткое (о себе, для кого, что шью, условия). Так заполняются
              обе колонки: сложить наоборот — и справа под коротким списком
              фактов осталась бы пустая половина страницы.
              На телефоне порядок прежний: о себе, работы, условия, отзывы. */}
          {twoCol ? (
            <View style={styles.pageCols}>
              <View style={styles.pageMain}>
          {/* Порядок главной колонки: сначала работы, потом прайс на ремонт,
              потом отзывы.

              Прайс стоит между ними не случайно. Работы отвечают на вопрос
              «умеет ли он шить», и после них уместно предложить мелкую
              починку: человек уже видел руки мастера. Перед работами прайс
              встречал словами «подшив брюк — 800 ₽» того, кто пришёл за
              пошивом пальто. */}
          {worksSection}
          {priceList}
          {reviewsSection}
              </View>
              <View style={styles.pageSide}>
                {/* ——— рассказ о себе: сразу под именем ——— */}
                {master.bio ? <Text style={styles.bio}>{master.bio}</Text> : null}
                {statsStrip}
                {audienceSection}
                {sewsSection}
                {termsSection}
              </View>
            </View>
          ) : (
            <>
              {/* ——— рассказ о себе: сразу под именем, во всю ширину ——— */}
              {master.bio ? <Text style={styles.bio}>{master.bio}</Text> : null}
              {statsStrip}
              {audienceSection}
              {sewsSection}

              {worksSection}
              {/* Тот же порядок, что и на широком экране: работы, потом починка */}
              {priceList}
              {termsSection}

          {reviewsSection}
            </>
          )}
        </View>
      </ScrollView>

      {/* ——— цена и главное действие всегда под пальцем ———
          Полоса тянется во всю ширину, а её содержимое держится в той же
          колонке, что и страница: фон с линией — это край экрана, а не край
          текста. Раньше ширину задавала сама полоса, и на мониторе она висела
          островом посреди пустоты, не совпадая ни с одной колонкой. */}
      {onOrder ? (
        <View style={styles.bottomBand}>
        <View
          style={[
            styles.bottomBar,
            !wide && styles.bottomBarNarrow,
            twoCol && styles.bottomBarWide,
            // На айфонах без кнопки внизу живёт системная полоска, и кнопки
            // оказывались под ней — нажать «Оставить заявку» с первого раза
            // не выходило
            { paddingBottom: Math.max(insets.bottom, wide ? Space.lg : Space.md) },
          ]}
        >
          {/* Пауза — не «мастера нет», а «новых заказов не берёт». Поэтому
              заявку не даём, а написать разрешаем: спросить «когда откроетесь?»
              должно быть можно всегда. Раньше кнопка работала как обычно,
              и клиент отправлял заявку человеку в отпуске. */}
          {paused ? <Text style={styles.pausedNote}>Мастер сейчас не принимает заказы</Text> : null}

          <View style={styles.bottomBarRow}>
          {existingOrderId && onOpenExisting ? (
            <View style={styles.actionRowBar}>
              <Pressable
                style={({ pressed }) => [styles.actionPrimary, pressed && styles.orderBtnPressed]}
                onPress={onOpenExisting}
              >
                <Text style={styles.orderBtnText} numberOfLines={1}>К заявке</Text>
              </Pressable>
              <Pressable
                style={({ pressed }) => [
                  styles.actionSecondary,
                  pressed && styles.actionSecondaryPressed,
                  paused && styles.actionDisabled,
                ]}
                onPress={() => onOrder(master)}
                disabled={paused}
              >
                <Text style={styles.actionSecondaryText} numberOfLines={1}>Новая заявка</Text>
              </Pressable>
            </View>
          ) : (
            <>
              {/* На телефоне цена — одной строкой, а не подписью и числом
                  друг под другом: два ряда в полосе давали 128 точек из 844,
                  и вместе с шапкой рамка съедала четверть экрана */}
              <View style={[styles.bottomPrice, !wide && styles.bottomPriceNarrow]}>
                {wide ? <Text style={styles.sideLabel}>Пошив от</Text> : null}
                <Text style={[styles.priceSmall, !wide && styles.priceSmallNarrow]}>
                  {wide ? priceText : `Пошив ${priceText.startsWith('от') ? '' : 'от '}${priceText}`}
                </Text>
              </View>
              <View style={styles.barActions}>
                {onWrite ? (
                  <Pressable
                    style={({ pressed }) => [styles.writeBtn, pressed && styles.actionSecondaryPressed]}
                    onPress={() => onWrite(master)}
                  >
                    <Text style={styles.actionSecondaryText}>Написать</Text>
                  </Pressable>
                ) : null}
                <Pressable
                  style={({ pressed }) => [
                    styles.orderBtnBar,
                    pressed && styles.orderBtnPressed,
                    paused && styles.actionDisabled,
                  ]}
                  onPress={() => onOrder(master)}
                  disabled={paused}
                >
                  <Text style={styles.orderBtnText}>Оставить заявку</Text>
                </Pressable>
              </View>
            </>
          )}
          </View>
        </View>
        </View>
      ) : null}

      {/* Просмотр фото на весь экран — общий для обложки и работ */}
      <PhotoViewer url={openPhoto} from={photoFrom} onClose={() => setOpenPhoto(null)} />
    </View>
  );
}

// Работа крупно: фото, разбор, теги и переход в заявку «хочу похожее»
/**
 * Обложка-галерея: одна работа во всю ширину, листается пальцем.
 *
 * Точки под фотографией, а не стрелки: стрелки нужны там, где пальцем не
 * листают — на мониторе с мышью. Здесь же они заняли бы место поверх снимка
 * и сообщили бы ровно то, что человек и так знает про галерею на телефоне.
 */
function CoverGallery({
  works,
  width,
  preview,
  featured,
  onOpenPhoto,
}: {
  works: PortfolioItem[];
  width: number;
  preview?: boolean;
  featured: ReturnType<typeof useFeatured>;
  onOpenPhoto: (url: string, from?: PhotoOrigin | null) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [index, setIndex] = useState(0);
  // Плитка, из которой откроют фотографию: её место нужно в момент нажатия
  const tiles = useRef<Record<string, View | null>>({});

  return (
    <View style={styles.gallery}>
      <FlatList
        data={works}
        keyExtractor={(w) => w.id}
        horizontal
        pagingEnabled
        showsHorizontalScrollIndicator={false}
        snapToInterval={width}
        decelerationRate="fast"
        getItemLayout={(_, i) => ({ length: width, offset: width * i, index: i })}
        /* Считаем по самой прокрутке, а не по её завершению: в браузере
           событие «пролистнули и отпустили» приходит не всегда, и точка
           оставалась на первой работе, пока человек смотрел третью.
           Состояние меняем, только когда номер действительно другой */
        scrollEventThrottle={16}
        onScroll={(e) => {
          const next = Math.round(e.nativeEvent.contentOffset.x / width);
          setIndex((prev) => (prev === next ? prev : next));
        }}
        // Подстраховка для телефона: там прокрутка приходит порциями, и
        // последний кадр после отпускания пальца может не дойти
        onMomentumScrollEnd={(e) =>
          setIndex(Math.round(e.nativeEvent.contentOffset.x / width))
        }
        renderItem={({ item }) => (
          <View style={{ width }}>
            <Pressable
              ref={(node) => {
                tiles.current[item.id] = node;
              }}
              style={styles.galleryTile}
              onPress={() =>
                measureOrigin(tiles.current[item.id], (at) => onOpenPhoto(item.photo_url, at))
              }
            >
              <Image source={{ uri: item.photo_url }} style={styles.coverFill} contentFit="cover" />
            </Pressable>

            {preview ? (
              <Pressable
                style={({ pressed }) => [styles.starBtn, pressed && styles.starPressed]}
                onPress={() => featured.toggle(item)}
                hitSlop={6}
                accessibilityRole="switch"
                accessibilityState={{ checked: item.featured }}
                accessibilityLabel={item.featured ? 'Убрать из витрины' : 'Показывать в витрине'}
              >
                <Star
                  size={14}
                  color={P.onBrand}
                  fill={item.featured ? P.onBrand : 'transparent'}
                  strokeWidth={2}
                />
              </Pressable>
            ) : null}
          </View>
        )}
      />

      {works.length > 1 ? (
        <View style={styles.dots}>
          {works.map((w, i) => (
            <View key={w.id} style={[styles.dot, i === index && styles.dotActive]} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

function WorkCard({
  work,
  width,
  wide,
  onOpenPhoto,
  onSimilar,
}: {
  work: PortfolioItem;
  width: number;
  wide: boolean;
  /** Открыть работу целиком. Довод — место фотографии, из него она вырастет */
  onOpenPhoto: (from?: PhotoOrigin | null) => void;
  onSimilar?: () => void;
}) {
  const styles = useStyles();
  const photo = useRef<View | null>(null);
  const year = new Date(work.created_at).getFullYear();
  const kickerTag = work.tags?.[0];
  // Мастер мог загрузить фото без подписи — тогда делить карточку надвое незачем,
  // половина осталась бы пустой. Показываем работу одним крупным кадром.
  const hasStory = !!(work.title || work.description || work.tags?.length);
  const twoColumn = wide && hasStory;

  return (
    <View style={[styles.work, { width }, twoColumn && styles.workWide]}>
      {/* Работа открывается на весь экран: клиент выбирает мастера по швам,
          а на карточке в ленте деталей не разглядеть */}
      <Pressable
        ref={photo}
        style={twoColumn ? styles.workPhotoWide : styles.workPhotoNarrow}
        onPress={() => measureOrigin(photo.current, onOpenPhoto)}
      >
        <Image source={{ uri: work.photo_url }} style={styles.workPhotoFill} contentFit="cover" />
      </Pressable>
      <View style={[styles.workBody, !twoColumn && styles.workBodyFull]}>
        {/* Подпись над названием: материал и год.
            Раньше это была одна строка «ХЛОПОК · 2026». Точка-разделитель
            набрана вместе с прописными, у которых разгон букв 1,3 — она
            растягивалась вместе с ними, повисала в воздухе и читалась как
            опечатка. Разделитель должен быть нарисован, а не набран: тогда
            его размер и отступы не зависят от того, как набран текст. */}
        <View style={styles.workKickerRow}>
          {kickerTag ? <Text style={styles.workKicker}>{kickerTag}</Text> : null}
          {kickerTag ? <View style={styles.kickerDot} /> : null}
          <Text style={styles.workKicker}>{year}</Text>
        </View>
        {work.title ? <Text style={styles.workTitle}>{work.title}</Text> : null}
        {work.description ? <Text style={styles.workText}>{work.description}</Text> : null}
        {work.tags?.length > 0 ? (
          <View style={styles.chips}>
            {work.tags.map((t) => (
              <View key={t} style={styles.chip}>
                <Text style={styles.chipText}>{t}</Text>
              </View>
            ))}
          </View>
        ) : null}
        {onSimilar ? (
          <Pressable onPress={onSimilar} style={styles.similar}>
            <Text style={styles.similarText}>Хочу похожее →</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function Section({ label, children }: { label: string; children: React.ReactNode }) {
  const styles = useStyles();

  return (
    <View style={styles.section}>
      <Text style={styles.sectionLabel}>{label}</Text>
      {children}
    </View>
  );
}

/**
 * Строка «условия»: значок, подпись, значение.
 *
 * Опыт, срок и приём заказов были тремя одинаковыми серыми строчками —
 * нужную приходилось искать чтением. Значок слева даёт строке лицо, тот же
 * приём, что в карточке заказа: награда у опыта, часы у срока, ящик у заявок.
 */
function Fact({
  icon: Icon,
  label,
  value,
  muted,
}: {
  icon: LucideIcon;
  label: string;
  value: string;
  muted?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={styles.fact}>
      <View style={styles.factLeft}>
        <Icon size={14} color={P.faint} strokeWidth={1.8} />
        <Text style={styles.factLabel}>{label}</Text>
      </View>
      <Text style={[styles.factValue, muted && styles.factValueMuted]}>{value}</Text>
    </View>
  );
}

const pad = (n: number) => (n < 10 ? `0${n}` : String(n));

/**
 * Карточка мастера на время загрузки.
 *
 * Здесь ждут дольше всего на площадке: страница поднимает разом мастера,
 * его работы, отзывы, число работ и прайс. Крутилка всё это время
 * показывала пустой экран, и по ней нельзя было понять, есть у мастера
 * работы или нет, — а именно за ними человек и открывает карточку.
 *
 * Заготовка повторяет порядок настоящей страницы: портрет, имя, город,
 * лента работ. Когда данные приходят, ничего не перескакивает.
 */
function MasterCardSkeleton({ wide }: { wide: boolean }) {
  const styles = useStyles();

  return (
    <View style={styles.skeletonPage}>
      <View style={styles.skeletonHead}>
        <Skeleton height={96} width={96} radius={48} />
        <View style={styles.skeletonName}>
          <Skeleton height={22} width="55%" />
          <Skeleton height={13} width="35%" />
          <Skeleton height={13} width="45%" />
        </View>
      </View>

      <View style={styles.skeletonWorks}>
        {Array.from({ length: wide ? 3 : 2 }).map((_, i) => (
          <View key={i} style={styles.skeletonWork}>
            <Skeleton square width="100%" radius={Radius.lg} />
          </View>
        ))}
      </View>

      <Skeleton height={13} width="80%" />
      <Skeleton height={13} width="65%" />
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  // «Все работы» — обводкой во всю ширину: это не главное действие карточки,
  // главное здесь «Оставить заявку», и спорить с ним она не должна
  allWorks: { marginTop: Space.md },
  allWorksBtn: {
    height: ControlHeight,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  allWorksPressed: { backgroundColor: P.bgSoft },
  allWorksText: { ...T.button, color: P.ink },

  root: { flex: 1, backgroundColor: P.bg },
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: P.bg },

  // Заготовка страницы мастера: тот же порядок, что у настоящей
  skeletonPage: {
    flex: 1,
    backgroundColor: P.bg,
    padding: Space.lg,
    gap: Space.lg,
    maxWidth: ContentWidth,
    width: '100%',
    alignSelf: 'center',
  },
  skeletonHead: { flexDirection: 'row', gap: Space.lg, alignItems: 'center' },
  skeletonName: { flex: 1, gap: Space.sm },
  skeletonWorks: { flexDirection: 'row', gap: Space.md },
  skeletonWork: { flex: 1 },
  scroll: { paddingBottom: Space.xxl },

  previewBanner: {
    backgroundColor: P.brandTint,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.xl,
  },
  previewText: { ...T.meta, color: P.brandOnTint, textAlign: 'center' },

  // ——— обложка ———
  cover: {
    width: '100%',
    // maxWidth приходит из разметки: он зависит от числа работ
    alignSelf: 'center',
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 4,
    // Высоту НЕ задаём: её считают сами плитки от своей ширины (aspectRatio).
    // Раньше здесь стояло height: 190, и это была причина полос 4,9:1 —
    // чем шире окно, тем сильнее резались фотографии.
    alignItems: 'flex-start',
  },
  // Квадрат — форма самих файлов, поэтому кадр остаётся целым
  coverTile: { flex: 1, aspectRatio: 1 },

  // ——— обложка-галерея на телефоне ———
  gallery: { width: '100%', alignSelf: 'center', paddingHorizontal: 4 },
  galleryTile: { width: '100%', aspectRatio: 1 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 6, paddingTop: Space.sm },
  // Точка-состояние, а не действие: поэтому чёрная, а не бордовая
  dot: { width: 6, height: 6, borderRadius: 3, backgroundColor: P.line },
  dotActive: { backgroundColor: P.ink },
  coverFillWrap: { width: '100%', height: '100%' },
  // Звезда в бордовом кружке: белая линия на светлом фото теряется
  starBtn: {
    position: 'absolute',
    top: 6,
    right: 6,
    width: 26,
    height: 26,
    borderRadius: 13,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  starPressed: { backgroundColor: P.brandPress },
  coverNote: {
    width: '100%',
    maxWidth: GridWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.xl,
    paddingTop: Space.sm,
  },
  coverNoteText: { ...T.meta, fontSize: 12.5 },
  coverNoteError: { ...T.meta, fontSize: 12.5, color: P.danger, marginTop: 2 },
  coverFill: { width: '100%', height: '100%', backgroundColor: P.lineSoft },

  body: { width: '100%', maxWidth: ContentWidth, alignSelf: 'center', paddingHorizontal: Space.xl },
  bodyWide: { maxWidth: GridWidth },

  // ——— две колонки страницы ———
  pageCols: { flexDirection: 'row', gap: Space.xxl, alignItems: 'flex-start' },
  // minWidth: 0 обязателен: внутри лежит горизонтальная лента работ, без него
  // она распирает колонку по ширине своего содержимого
  pageMain: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  pageSide: { width: SIDE_COLUMN, flexShrink: 0 },

  /**
   * Знакомство — тихим блоком на подложке, без рамки и без бордо.
   *
   * Это не действие и не состояние заказа, а напоминание: громкости ему
   * нужно ровно столько, чтобы попасться на глаза по дороге от имени к
   * работам. Зелёная галочка здесь по общему правилу акцентов — «сделано».
   */
  past: {
    marginTop: Space.md,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    gap: 2,
  },
  pastLabel: { ...T.label, marginBottom: 2 },
  pastRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: 30,
    borderRadius: Radius.sm,
  },
  pastRowPressed: { backgroundColor: P.bg },
  pastText: { ...T.meta, fontSize: 13.5, color: P.ink, flex: 1, minWidth: 0 },
  pastWhen: { color: P.muted },
  pastMore: { ...T.meta, fontSize: 12, color: P.faint, marginTop: 2 },

  header: { flexDirection: 'row', gap: Space.lg, alignItems: 'center', paddingTop: Space.xl },
  headerText: { flex: 1, gap: 3 },
  avatar: { width: 76, height: 76, borderRadius: 38, backgroundColor: P.lineSoft },
  avatarEmpty: { borderWidth: 1, borderColor: P.line },
  name: { ...T.h1, fontSize: 26 },
  city: T.meta,
  headerRating: { marginTop: 1 },
  badgeWrap: { marginTop: Space.xs + 2 },

  bio: { ...T.body, marginTop: Space.lg, lineHeight: 24 },

  /**
   * Секции страницы мастера разделяет линия, а не рамка вокруг каждой.
   *
   * Это исключение из общего правила «блок — карточка» (см. design.ts), и
   * оно намеренное: страница мастера — не набор блоков, а один рассказ о
   * человеке, который читают сверху вниз. Рамки нарезали бы рассказ на
   * карточки и заставили выбирать, какую читать первой.
   */
  section: {
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.lg,
    marginTop: Space.xl,
    gap: Space.md,
  },
  sectionLabel: T.label,
  sectionHead: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: Space.md },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  chip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs + 2,
  },
  chipText: { ...T.meta, color: P.ink2 },
  anyType: { ...T.meta, fontSize: 15, color: P.ink, fontFamily: FontFamily.medium },
  exceptLabel: { ...T.meta, alignSelf: 'center', marginRight: Space.xs },

  // ——— лента работ ———
  nav: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  counter: { ...T.meta, fontSize: 12.5, marginRight: Space.xs },
  arrow: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.surface,
  },
  arrowOff: { opacity: 0.35 },

  work: { borderWidth: 1, borderColor: P.line, borderRadius: Radius.lg, padding: Space.lg, gap: Space.lg },
  workWide: { flexDirection: 'row' },
  // Та же беда была в ленте работ: 250 точек высоты при ширине 454 давали
  // 1,8:1 и срезали у квадратного снимка почти половину
  workPhotoWide: { flex: 1, maxWidth: WORK_PHOTO_MAX, aspectRatio: 1 },
  // Ширину ограничиваем, а не высоту: карточка работы равна ширине колонки,
  // и на мониторе это под тысячу точек — квадрат такого размера занимал
  // экран целиком, приходилось прокручивать одну фотографию. Резать по
  // высоте нельзя: у одежды срежется подол или голова
  workPhotoNarrow: { width: '100%', maxWidth: WORK_PHOTO_MAX, aspectRatio: 1, alignSelf: 'center' },
  workPhotoFill: {
    width: '100%',
    height: '100%',
    borderRadius: Radius.sm,
    backgroundColor: P.lineSoft,
  },
  workBody: { flex: 1.05, minWidth: 0, gap: Space.sm },
  workBodyFull: { flex: 0 }, // одноколоночная карточка: текст не растягивает высоту
  workKickerRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  workKicker: T.label,
  // Разделитель нарисован, а не набран: 3 точки в поперечнике и точно по
  // центру строки, без разгона прописных
  kickerDot: { width: 3, height: 3, borderRadius: 2, backgroundColor: P.line },
  workTitle: { ...T.h2, fontSize: 20 },
  workText: { ...T.body, fontSize: 14, lineHeight: 21 },
  /**
   * Поля вокруг надписи, а не голый текст.
   *
   * «Хочу похожее» — это переход к заявке, то есть одно из главных действий
   * на странице, а цель нажатия была высотой 17 точек: строчка текста.
   * Пальцем в неё попадают со второго раза, и это ровно тот случай, когда
   * человек решает, что «кнопка не работает».
   */
  similar: { marginTop: Space.xs, alignSelf: 'flex-start', paddingVertical: Space.sm, paddingRight: Space.sm },
  similarText: { ...T.meta, color: P.brandOnTint, fontFamily: FontFamily.semibold, fontSize: 14 },

  facts: { borderTopWidth: 1, borderTopColor: P.line },
  fact: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingVertical: Space.md - 1,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
    gap: Space.md,
  },
  factLeft: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  factLabel: T.meta,
  factValue: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium, textAlign: 'right', flexShrink: 1 },
  factValueMuted: { color: P.muted },

  // ——— отзывы ———
  // Итог над списком отзывов: звёзды, балл, сколько отзывов
  reviewsSummary: { paddingBottom: Space.sm },
  noReviews: T.meta,

  // ——— нижняя панель ———
  // Панель стала колонкой: над ценой и кнопками может стоять строка о паузе
  // Фон и линия — на раме во всю ширину, размеры колонки — на содержимом.
  // Тот же приём, что в шапке витрины: край полосы должен совпадать с краем
  // экрана, а кнопки — с колонкой страницы.
  bottomBand: {
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.bgSoft,
  },
  bottomBarNarrow: { paddingTop: Space.sm, paddingBottom: Space.md, gap: Space.sm - 2 },
  bottomBar: {
    gap: Space.sm,
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.xl,
    paddingTop: Space.md,
    paddingBottom: Space.lg,
  },
  // Страница на широком экране идёт в две колонки до GridWidth — полоса
  // обязана следовать за ней, иначе кнопки съезжают относительно текста
  bottomBarWide: { maxWidth: GridWidth },
  /**
   * Ряд, умеющий стать столбцом.
   *
   * На телефоне две кнопки занимают почти всю ширину, и цене оставалось
   * полтора сантиметра: «3 000 – 30 000 ₽» переносилось по одному символу в
   * колонку высотой в пол-экрана. Теперь цена не сжимается, а ряд переносится:
   * не помещаются вместе — цена встаёт своей строкой над кнопками.
   */
  bottomBarRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.lg,
    flexWrap: 'wrap',
  },
  pausedNote: { ...T.meta, fontSize: 12.5, color: P.warning },
  priceHint: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.faint, marginTop: Space.sm },
  /**
   * Мастер на паузе — кнопки заказа выключены насовсем, а не «пока грузится».
   * Поэтому заливка линии и тихий текст, а не прозрачность: рядом на карточке
   * и так написано, что мастер сейчас не берёт заказы.
   */
  actionDisabled: { backgroundColor: P.line, borderColor: P.line },
  sideLabel: T.label,
  // Не сжимается: лучше перенести строку, чем показать цену в столбик
  bottomPrice: { flexShrink: 0 },
  bottomPriceNarrow: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm - 2 },
  priceSmall: { ...T.price, fontSize: 17, marginTop: 2 },
  priceSmallNarrow: { fontSize: 14.5, marginTop: 0, color: P.ink2 },
  orderBtn: {
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  orderBtnPressed: { backgroundColor: P.brandPress },
  orderBtnText: { ...T.button, color: P.onBrand },
  orderBtnBar: {
    height: ControlHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },

  // flexGrow, чтобы при переносе кнопки заняли свою строку целиком, а не
  // жались к правому краю под цену
  barActions: { flexDirection: 'row', gap: Space.sm, flexShrink: 0, flexGrow: 1, justifyContent: 'flex-end' },
  writeBtn: {
    height: ControlHeight,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.surface,
  },

  // Две кнопки в ряд, когда заявка с мастером уже есть
  actionRowBar: { flex: 1, flexDirection: 'row', gap: Space.sm },
  // Поля шире, отступ отрицательный: сердце на том же месте, а пальцу есть
  // куда попасть (hitSlop в браузере не работает)
  favBtn: { padding: Space.md, margin: -Space.sm, alignSelf: 'flex-start' },

  // ——— прайс на ремонт ———
  srvPressable: { borderRadius: Radius.sm },
  srvPressed: { backgroundColor: P.bgSoft },
  srvRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: Space.md - 2,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  srvText: { flexShrink: 1, gap: 1 },
  srvTitle: { ...T.body, fontSize: 14.5, color: P.ink },
  srvDays: { ...T.meta, fontSize: 12 },
  srvPrice: { ...T.price, fontSize: 14 },
  srvNote: { ...T.meta, fontSize: 12, marginTop: Space.sm },

  // ——— полоса статистики ———
  // Песочная подложка: это не действие и не состояние, а сводка. Рамка тут
  // спорила бы с карточками отзывов ниже
  stats: {
    marginTop: Space.lg,
    flexDirection: 'row',
    backgroundColor: P.sand,
    borderRadius: Radius.lg,
    paddingVertical: Space.md,
    marginBottom: Space.md,
  },
  stat: { flex: 1, alignItems: 'center', gap: 1, paddingHorizontal: Space.sm },
  statDivided: { borderLeftWidth: 1, borderLeftColor: P.line },
  statValue: { ...T.number, fontSize: 17, color: P.ink },
  /**
   * Срок ответа — словами, а не цифрой, поэтому кегль на две точки меньше.
   *
   * «2–3 часа» в семнадцати точках шире своей трети полосы и переносится, а
   * соседние «12» и «34» — нет: колонка получалась выше остальных, и полоса
   * выглядела перекошенной. Пятнадцать помещаются в строку при самом длинном
   * из значений, а разницу в две точки рядом с цифрами глаз не ловит.
   */
  statValueWord: { fontSize: 15 },
  statLabel: { ...T.meta, fontSize: 11.5, textAlign: 'center' },
  actionPrimary: {
    flex: 1,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionSecondary: {
    flex: 1,
    height: ControlHeight,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  actionSecondaryPressed: { backgroundColor: P.bgSoft },
  actionSecondaryText: { ...T.button, color: P.ink },

  empty: T.meta,
}));

/** «1 год / 2 года / 12 лет» — без этого числа в полосе выглядят машинными */
function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
