import { Platform } from 'react-native';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import {
  BellOff,
  CalendarCheck,
  FileText,
  Gauge,
  LifeBuoy,
  MessageSquareReply,
  MessagesSquare,
  PackageCheck,
  ReceiptText,
  Scissors,
  Search,
  Timer,
  Undo2,
  type LucideIcon,
} from 'lucide-react-native';
import { useEffect, useState } from 'react';
import {
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';

import { Appear, appearProps, Skeleton } from '@/components/motion';
import { PageMeta } from '@/components/page-meta';
import { ThumbImage } from '@/components/thumb-image';
import { usePageScroll } from '@/hooks/use-page-scroll';
import { Rating, Stars } from '@/components/rating';
import { VerificationBadge } from '@/components/verification-badge';
import {
  ContentWidth,
  ControlHeight,
  FontFamily,
  GridWidth,
  Radius,
  Space,
  WideScreen,
} from '@/constants/design';
import {
  getMasters,
  getPortfolioTotal,
  getShuffledPortfolio,
  type RecentWork,
} from '@/features/masters/masters';
import { servicesLabel } from '@/features/masters/services';
import { type MasterCard } from '@/features/masters/types';
import { getRecentShowcase, type ShowcaseCard } from '@/features/orders/showcase';
import { getRecentReviews, type ReviewCard } from '@/features/reviews/reviews';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { isGridGap, padToGrid, type GridGap } from '@/lib/grid';

/** Виды работ на плитках под поиском — из того же справочника, что и фильтры. */
const QUICK_SERVICES = [
  'Платья',
  'Женские костюмы',
  'Блузки и рубашки',
  'Верхняя одежда (пальто/куртки)',
  'Брюки',
];

/** Сколько работ показываем в ленте на главной. */
const WORKS = 8;
/** Сколько мастеров показываем перед ссылкой в каталог. */
const MASTERS = 3;

/**
 * Пять причин выбрать площадку — и все пять про то, чего нет в переписке.
 *
 * Список короткий намеренно: шестой пункт («деньги ждут на площадке, пока
 * работа не принята») появится вместе с эскроу. Обещать его сейчас нельзя —
 * человек проверит на первом же заказе, и проверка закончится не в нашу
 * пользу.
 */
const WHY: { title: string; text: string }[] = [
  {
    title: 'Видно, что происходит',
    text: 'Этапы работы и фото процесса — не нужно спрашивать «как там моя вещь».',
  },
  { title: 'Срок написан', text: '«Готово до 20 сентября», а не «ну, недельки три».' },
  {
    title: 'Цена согласована',
    text: 'Смета строками до начала. Изменилась — нужно ваше согласие.',
  },
  { title: 'Мерки один раз', text: 'Сняли — и они с вами у любого мастера площадки.' },
  { title: 'Примерки не забываются', text: 'Приглашение, перенос и напоминание накануне.' },
];

/** Обещания площадки. Только то, что уже работает. */
const PROMISES = [
  'Цена и срок записаны до начала работы',
  'Видно каждый этап, пока вещь шьётся',
  'Спор разбираем лично, а не отпиской',
  'Мастер не платит за отклики',
];

/**
 * Чего мы не обещаем.
 *
 * Второй список важнее первого. Обещания есть у всех, отказ от обещаний —
 * почти ни у кого, и читается он как единственное доказательство, что
 * остальному можно верить.
 */
const NOT_PROMISES = [
  'Что будет дешевле магазина',
  'Что сошьём за один день',
  'Тысячи мастеров: их пока десятки',
];

const STEPS: { n: string; title: string; text: string; icon: LucideIcon }[] = [
  {
    n: 'Шаг 1',
    title: 'Заявка',
    text: 'Описание, фото и мерки — сразу нескольким мастерам.',
    icon: FileText,
  },
  {
    n: 'Шаг 2',
    title: 'Смета',
    text: 'Цена приходит строками. Принять или отклонить — ваше решение.',
    icon: ReceiptText,
  },
  {
    n: 'Шаг 3',
    title: 'Работа и примерки',
    text: 'Мастер отмечает этапы, вы записываетесь в свободное окно.',
    icon: Scissors,
  },
  {
    n: 'Шаг 4',
    title: 'Готово',
    text: 'Вещь у вас. Сшить ещё раз у того же мастера — в один шаг.',
    icon: PackageCheck,
  },
];

/**
 * Ответы на «а если не понравится».
 *
 * Каждый пункт — то, что площадка действительно делает, а не то, что
 * приятно прочитать. Проверено по коду: смета отдельным шагом, примерки
 * с записью, отмена до начала работы, переписка внутри заявки, отзыв с
 * ответом мастера, живая поддержка.
 */
const SAFETY: { title: string; text: string; icon: LucideIcon }[] = [
  {
    title: 'Цена известна до начала',
    text: 'Мастер присылает смету строками. Пока вы её не приняли, работа не начинается.',
    icon: ReceiptText,
  },
  {
    title: 'Примерки по ходу, а не в конце',
    text: 'Вещь правят, пока она шьётся. Это и есть главная разница с покупкой готового.',
    icon: CalendarCheck,
  },
  {
    title: 'Отказаться можно',
    text: 'Пока мастер не взялся — одной кнопкой. После — через отказ от заявки, и мастер это видит.',
    icon: Undo2,
  },
  {
    title: 'Всё в одном месте',
    text: 'Переписка, смета, сроки и этапы хранятся в заявке — видно, кто что обещал и когда.',
    icon: MessagesSquare,
  },
  {
    title: 'Отзыв увидят все',
    text: 'Оценка попадает в каталог, а мастер может ответить — приговором она не висит ни для кого.',
    icon: MessageSquareReply,
  },
  {
    title: 'Есть кому написать',
    text: 'Поддержка площадки читает обращения и видит историю заказа целиком.',
    icon: LifeBuoy,
  },
];

const PERKS: { title: string; text: string; icon: LucideIcon }[] = [
  {
    title: 'Цена строками, а не одним числом',
    text: 'Ткань, фурнитура, работа — каждая позиция отдельно. Спор «почему так дорого» не начинается.',
    icon: ReceiptText,
  },
  {
    title: 'Никто не дёргает «как там?»',
    text: 'Отмечаете этап одним нажатием — клиент узнаёт сам и не отрывает вас от машинки.',
    icon: BellOff,
  },
  {
    title: 'Примерки без согласований',
    text: 'Выставляете свободные окна, клиент записывается сам.',
    icon: CalendarCheck,
  },
  {
    title: 'Видно, сколько вы уже взяли',
    text: 'Загрузка считается по неделям, а не общим числом заказов.',
    icon: Gauge,
  },
  {
    title: 'Быстрый ответ работает на вас',
    text: 'Срок ответа считается по прошлым заявкам и виден в каталоге.',
    icon: Timer,
  },
  {
    title: 'На отзыв можно ответить',
    text: 'Ваш ответ видят все, кто читает отзывы, наравне с самим отзывом.',
    icon: MessageSquareReply,
  },
];

/**
 * Витрина до входа: что это за площадка, что здесь шьют и кто.
 *
 * Раньше гостя встречал сразу каталог — список людей без объяснения, куда он
 * попал. Работы мастеров, которые и продают площадку лучше всего, видели
 * только вошедшие клиенты: лента жила на их главной.
 *
 * Страница отвечает обеим сторонам рынка. Верх — клиенту, низ — мастеру: без
 * мастеров каталог пустой, а до сих пор им на сайте не было сказано ничего.
 */
export default function PublicHomeScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const { width } = useWindowDimensions();
  usePageScroll(width < WideScreen);

  const [works, setWorks] = useState<RecentWork[]>([]);
  const [masters, setMasters] = useState<MasterCard[]>([]);
  /**
   * Вещи, которые клиенты разрешили показать.
   *
   * Портфолио говорит «я так умею» — его собирает сам мастер, и туда попадает
   * лучшее за годы. Эта лента говорит другое: «вот это сшили на прошлой
   * неделе, вот кому». Для человека, который пришёл из поиска и никого здесь
   * не знает, второе убедительнее любых слов о качестве.
   */
  const [showcase, setShowcase] = useState<ShowcaseCard[]>([]);
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState('');
  /**
   * Цифры площадки: мастера, работы, города.
   *
   * Считаются по базе, а не вписаны руками. Вписанное число живёт ровно до
   * первого вопроса «а сколько на самом деле» — и обесценивает всё
   * остальное на странице, включая правду.
   */
  const [stats, setStats] = useState({ masters: 0, works: 0, cities: 0 });
  /**
   * Отзывы всей площадки.
   *
   * Цифры отвечают на «настоящее ли это место», отзывы — на другой вопрос,
   * который человек задаёт себе следующим: «а мне-то будет хорошо?».
   * Ответить на него может только тот, кто уже заказывал.
   */
  const [reviews, setReviews] = useState<ReviewCard[]>([]);

  useEffect(() => {
    Promise.all([
      getShuffledPortfolio(WORKS),
      getMasters(),
      getRecentShowcase(WORKS),
      getPortfolioTotal(),
      getRecentReviews(3),
    ]).then(([w, m, sc, worksTotal, rv]) => {
      setWorks(w);
      setMasters(m.slice(0, MASTERS));
      setShowcase(sc);
      setReviews(rv);
      setStats({
        masters: m.length,
        works: worksTotal,
        cities: new Set(m.map((x) => x.profiles?.city?.trim()).filter(Boolean)).size,
      });
      setLoading(false);
    });
  }, []);

  const wide = width >= 900;
  const veryWide = width >= 1180;

  // Колонок в ленте работ столько же, сколько в каталоге на этой ширине
  const workCols = veryWide ? 4 : wide ? 3 : 2;
  // В ленте «сшито недавно» плитки мельче: над ними уже стоит крупная вещь,
  // и повторять её размер незачем
  const showcaseCols = wide ? 4 : 2;
  const perkCols = veryWide ? 3 : wide ? 2 : 1;
  const stepCols = wide ? 4 : 1;
  /** Пять карточек в ряд помещаются только на мониторе; дальше по две и по одной. */
  const whyCols = veryWide ? 5 : wide ? 3 : 1;
  // На телефоне цифры встают по две: четыре в столбик — это уже список
  const statCols = wide ? 4 : 2;
  /**
   * Лента работ — один ряд вместо двух.
   *
   * Две сетки подряд (работы и «сшито недавно») занимали пол-страницы и
   * стояли до того, как человек понял, куда попал. Работы никуда не делись:
   * ссылка «Все мастера» рядом, а полная лента — в каталоге.
   */
  const shownWorks = works.slice(0, wide ? workCols : 4);

  const openCatalog = (params?: Record<string, string>) =>
    router.push({ pathname: '/(public)/catalog', params });

  return (
    <>
      <PageMeta
        title="Индивидуальный пошив одежды"
        description="Портные, швеи и дизайнеры, которые шьют по вашим меркам. Работы мастеров, цены строками и примерки — выберите мастера и отправьте заявку."
      />

      <ScrollView contentContainerStyle={styles.scroll}>
        {/* ——— первый экран ———
            Заголовок называет не отрасль, а причину прийти: человек ищет
            пошив потому, что готовая вещь на него не садится. */}
        <View style={[styles.band, styles.hero]}>
          <View style={[styles.wrap, wide && styles.atelierHeroWide]}>
            <View style={wide && styles.atelierHeroCopy}>
              <Text style={[styles.h1, wide && styles.h1Wide]}>
                Сшить по себе, а не по размерной сетке
              </Text>
              <Text style={styles.lead}>
                Портные, швеи и дизайнеры, которые работают по вашим меркам. Выберите мастера,
                обсудите цену и срок — и заберите вещь, которая сидит.
              </Text>

              <View style={[styles.search, !wide && styles.searchNarrow]}>
                <View style={styles.searchField}>
                  <Search size={17} color={P.faint} strokeWidth={1.8} />
                  <TextInput
                    style={styles.searchInput}
                    placeholder="Что нужно сшить?"
                    placeholderTextColor={P.faint}
                    value={query}
                    onChangeText={setQuery}
                    returnKeyType="search"
                    onSubmitEditing={() => openCatalog(query.trim() ? { q: query.trim() } : undefined)}
                  />
                </View>
                <Pressable
                  style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryPressed]}
                  onPress={() => openCatalog(query.trim() ? { q: query.trim() } : undefined)}
                >
                  <Text style={styles.primaryText}>Найти мастера</Text>
                </Pressable>
              </View>

              <View style={styles.chips}>
                {QUICK_SERVICES.map((s) => (
                  <Pressable
                    key={s}
                    style={({ pressed }) => [styles.chip, pressed && styles.chipPressed]}
                    onPress={() => openCatalog({ service: s })}
                  >
                    <Text style={styles.chipText}>{s}</Text>
                  </Pressable>
                ))}
              </View>

              {/* ——— ремонт ———
                  Пошив покупают раз в сезон, ремонт — постоянно, и это же
                  самый частый первый заказ: отдать незнакомому мастеру сорок
                  тысяч за пальто страшно, восемьсот рублей за подшив — нет.
                  Поэтому строка стоит прямо под первым экраном: человек с
                  «подшить брюки» не должен продираться через рассказ о пошиве
                  на заказ, чтобы понять, что здесь есть и это. */}
              <Pressable
                style={({ pressed }) => [styles.repairRow, pressed && styles.repairPressed]}
                onPress={() => router.push('/(public)/repair')}
              >
                <Scissors size={16} color={P.brand} strokeWidth={2} />
                <Text style={styles.repairText}>
                  <Text style={styles.repairStrong}>Нужен не пошив, а ремонт? </Text>
                  Подшить, ушить, заменить молнию — с ценой до заявки
                </Text>
                <Text style={styles.repairMore}>→</Text>
              </Pressable>
            </View>
            <Image
              source={require('../../../assets/images/atelier-blazer.webp')}
              accessibilityLabel="Жакет из проекта ателье Maestria"
              contentFit="cover"
              style={[styles.atelierHeroPhoto, wide && styles.atelierHeroPhotoWide]}
            />
          </View>
        </View>


        {/* ——— чем мы отличаемся ———
            Раньше страница открывалась поиском и сразу работами — то есть
            товаром, до объяснения, куда человек попал. Пришедший из ролика
            не понимал, чем это место отличается от Профи или инстаграма, и
            уходил. Теперь сначала обещание, а работы ниже — как
            доказательство, а не как главное блюдо.

            Пять причин — не украшение: это ровно то, чего нет, когда заказ
            живёт в переписке, и ровно то, что у нас уже работает. Обещать
            здесь можно только сделанное: человек проверит на первом же
            заказе. */}
        <View style={[styles.band, styles.seam]}>
          <View style={styles.wrap}>
            <View style={styles.headLeft}>
              <Text style={styles.label}>Чем мы отличаемся</Text>
              <Text style={styles.h2}>Найти мастера умеют все. Довести заказ до конца — никто</Text>
              <Text style={styles.lead}>
                Пять вещей, которых нет, когда заказ живёт в переписке.
              </Text>
            </View>
            <View style={styles.whyGrid}>
              {WHY.map((w, i) => (
                <View key={w.title} style={[styles.whyCell, { width: `${100 / whyCols}%` }]}>
                  <View style={styles.whyCard}>
                    <View style={styles.whyNum}>
                      <Text style={styles.whyNumText}>{i + 1}</Text>
                    </View>
                    <Text style={styles.whyTitle}>{w.title}</Text>
                    <Text style={styles.whyText}>{w.text}</Text>
                  </View>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* ——— как проходит заказ ———
            Шаги пронумерованы не для украшения: это настоящая
            последовательность, и порядок несёт смысл. */}
        <View style={[styles.band, styles.bandSoft, styles.seam]}>
          <View style={styles.wrap}>
            <View style={styles.headLeft}>
              <Text style={styles.label}>Как это устроено</Text>
              <Text style={styles.h2}>Четыре шага от заявки до вещи</Text>
            </View>
            <View style={styles.steps}>
              {STEPS.map((s, i) => (
                <View
                  key={s.n}
                  style={[
                    styles.step,
                    { width: `${100 / stepCols}%` },
                    wide && i < STEPS.length - 1 && styles.stepDivided,
                  ]}
                >
                  {/* Кружок со значком и линия к следующему шагу: четыре
                      абзаца подряд читаются как текст, а цепочка — как
                      путь, у которого есть начало и конец. Линию рисуем
                      только между шагами, после последнего её нет —
                      иначе путь обещал бы продолжение. */}
                  <View style={styles.stepTop}>
                    <View style={styles.stepBubble}>
                      <s.icon size={20} color={P.brand} strokeWidth={1.8} />
                    </View>
                    {wide && i < STEPS.length - 1 ? <View style={styles.stepLine} /> : null}
                  </View>
                  <Text style={styles.stepN}>{s.n}</Text>
                  <Text style={styles.stepTitle}>{s.title}</Text>
                  <Text style={styles.stepText}>{s.text}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* ——— цифры ———
            Человек, впервые открывший сайт, за первые секунды решает не
            «нравится ли», а «настоящее ли это место». Слова на такой
            вопрос не отвечают — отвечают числа, которые можно проверить
            прямо здесь: работы лежат ниже, мастера открываются по нажатию.

            Поэтому все числа считаются по базе. Вписанное руками живёт до
            первого «а на самом деле?» и обесценивает всё остальное на
            странице, включая правду. Пока площадка маленькая, числа будут
            скромными — это честнее, чем круглые цифры из воздуха. */}
        <View style={[styles.band, styles.statsBand]}>
          <View style={styles.wrap}>
            <View style={styles.stats}>
              {loading ? (
                Array.from({ length: 4 }).map((_, i) => (
                  <View key={i} style={[styles.stat, { width: `${100 / statCols}%` }]}>
                    <Skeleton height={30} width={72} />
                    <Skeleton height={12} width={110} style={styles.statSkeletonLine} />
                  </View>
                ))
              ) : (
                <>
                  <Stat
                    value={String(stats.works)}
                    label={plural(stats.works, 'работа мастеров', 'работы мастеров', 'работ мастеров')}
                    width={statCols}
                  />
                  <Stat
                    value={String(stats.masters)}
                    label={plural(stats.masters, 'мастер в каталоге', 'мастера в каталоге', 'мастеров в каталоге')}
                    width={statCols}
                  />
                  <Stat
                    value={String(stats.cities)}
                    label={plural(stats.cities, 'город', 'города', 'городов')}
                    width={statCols}
                  />
                  {/* Не измеряемая величина, а условие площадки: за карточку,
                      портфолио и заявки мастер не платит. Стоит рядом с
                      измеренным, потому что отвечает на тот же вопрос — «в чём
                      подвох». */}
                  <Stat value="0 ₽" label="за карточку и заявки" width={statCols} />
                </>
              )}
            </View>
          </View>
        </View>

        {/* ——— работы ———
            Главное доказательство площадки: не слова о качестве, а сами вещи. */}
        <View style={[styles.band, styles.seam]}>
          <View style={styles.wrap}>
            <View style={styles.headRow}>
              <View style={styles.headLeft}>
                <Text style={styles.label}>Портфолио</Text>
                <Text style={styles.h2}>Работы мастеров</Text>
              </View>
              <Pressable style={styles.moreBtn} onPress={() => openCatalog()}>
                <Text style={styles.more}>Все мастера →</Text>
              </Pressable>
            </View>

            {loading ? (
              <WorkGridSkeleton cols={workCols} />
            ) : works.length === 0 ? (
              <Text style={styles.muted}>Работы появятся, как только мастера их добавят.</Text>
            ) : (
              <View style={styles.grid}>
                {padToGrid(shownWorks, workCols).map((item: RecentWork | GridGap, i) =>
                  isGridGap(item) ? (
                    <View key={`gap-${i}`} style={[styles.gridCell, { width: `${100 / workCols}%` }]} />
                  ) : (
                    <Appear
                      key={item.id}
                      index={i}
                      style={{ width: `${100 / workCols}%` } as ViewStyle}
                    >
                    <Pressable
                      style={styles.gridCell}
                      onPress={() => router.push({ pathname: '/m/[id]', params: { id: item.master_id } })}
                    >
                      <ThumbImage
                        url={item.photo_url}
                        style={styles.workPhoto}
                        alt={item.title || 'Работа мастера'}
                      />
                      {item.title ? (
                        <Text style={styles.workTitle} numberOfLines={1}>
                          {item.title}
                        </Text>
                      ) : null}
                      <Text style={styles.workMaster} numberOfLines={1}>
                        {item.profiles?.full_name ?? 'Мастер'}
                      </Text>
                    </Pressable>
                    </Appear>
                  ),
                )}
              </View>
            )}
          </View>
        </View>

        {/* ——— мастера ——— */}
        <View style={[styles.band, styles.seam]}>
          <View style={styles.wrap}>
            <View style={styles.headRow}>
              <View style={styles.headLeft}>
                <Text style={styles.label}>Каталог</Text>
                <Text style={styles.h2}>Кто шьёт</Text>
              </View>
              <Pressable style={styles.moreBtn} onPress={() => openCatalog()}>
                <Text style={styles.more}>Все мастера →</Text>
              </Pressable>
            </View>

            {loading ? (
              <MasterListSkeleton cols={wide ? MASTERS : 1} />
            ) : (
              <View style={styles.grid}>
                {masters.map((m, i) => (
                  <Appear
                    key={m.id}
                    index={i}
                    style={{ width: wide ? `${100 / MASTERS}%` : '100%' } as ViewStyle}
                  >
                  <Pressable
                    style={styles.masterCell}
                    onPress={() => router.push({ pathname: '/m/[id]', params: { id: m.id } })}
                  >
                    <View style={styles.masterRow}>
                      {m.profiles?.avatar_url ? (
                        <ThumbImage
                          url={m.profiles.avatar_url}
                          style={styles.ava}
                          alt={m.profiles.full_name ?? 'Мастер'}
                        />
                      ) : (
                        <View style={[styles.ava, styles.avaEmpty]} />
                      )}
                      <View style={styles.masterBody}>
                        <View style={styles.masterName}>
                          <Text style={styles.masterTitle} numberOfLines={1}>
                            {m.profiles?.full_name ?? 'Мастер'}
                          </Text>
                          <VerificationBadge level={m.verification_level} />
                        </View>
                        <Text style={styles.masterSub} numberOfLines={1}>
                          {servicesLabel(m)}
                        </Text>
                        <View style={styles.masterFacts}>
                          <Text style={styles.price}>
                            {m.price_from != null
                              ? `от ${m.price_from.toLocaleString('ru-RU')} ₽`
                              : 'Цена по запросу'}
                          </Text>
                          {m.profiles?.city ? (
                            <Text style={styles.muted}>{m.profiles.city}</Text>
                          ) : null}
                          <Rating value={m.rating} count={m.reviews_count} size={13} />
                        </View>
                      </View>
                    </View>
                  </Pressable>
                  </Appear>
                ))}
              </View>
            )}
          </View>
        </View>

        {/* ——— сшито недавно ———
            Не портфолио, а свидетельства: эти вещи показывают не мастера,
            а их клиенты — каждый разрешил показать свою. Поэтому и заголовок
            другой, и подпись под фотографией — имя мастера со ссылкой.

            Раздела нет, пока разрешений мало: лента из двух фотографий
            выглядит заброшенной и работает против площадки. */}
        {showcase.length >= 3 ? (
          <View style={[styles.band, styles.seam]}>
            <View style={styles.wrap}>
              <View style={styles.headRow}>
                <View style={styles.headLeft}>
                  <Text style={styles.label}>Свежие заказы</Text>
                  <Text style={styles.h2}>Сшито недавно</Text>
                  <Text style={styles.showcaseLead}>
                    Вещи, которые клиенты разрешили показать. Не витрина мастера, а его прошлая
                    неделя.
                  </Text>
                </View>
                <Pressable style={styles.moreBtn} onPress={() => openCatalog()}>
                  <Text style={styles.more}>Все мастера →</Text>
                </Pressable>
              </View>

              {/* Иерархия вместо ровной сетки: первая вещь крупно, две рядом,
                  остальные лентой. Ровная сетка одинаковых плиток говорит
                  «вот двенадцать штук», а эта раскладка — «посмотрите вот на
                  эту»; для человека с улицы второе и есть приглашение */}
              <View style={[styles.showcaseTop, wide && styles.showcaseTopWide]}>
                <ShowcaseHero
                  item={showcase[0]}
                  wide={wide}
                  onPress={() =>
                    router.push({ pathname: '/m/[id]', params: { id: showcase[0].master_id } })
                  }
                />

                <View style={[styles.showcaseSide, wide && styles.showcaseSideWide]}>
                  {showcase.slice(1, 3).map((item, index) => (
                    <ShowcaseRow
                      key={item.id}
                      item={item}
                      index={index + 1}
                      wide={wide}
                      onPress={() =>
                        router.push({ pathname: '/m/[id]', params: { id: item.master_id } })
                      }
                    />
                  ))}
                </View>
              </View>

              {/* Остальные вещи — рядом плиток. Неполный ряд добиваем
                  пустышками: без этого единственная плитка растянулась бы
                  на всю ширину и оказалась крупнее героя над собой */}
              {showcase.length > 3 ? (
                <View style={styles.grid}>
                  {padToGrid(showcase.slice(3, 3 + showcaseCols), showcaseCols).map((item, index) =>
                    isGridGap(item) ? (
                      <View
                        key={item.id}
                        style={[styles.gridCell, { width: `${100 / showcaseCols}%` }]}
                      />
                    ) : (
                      <Pressable
                        key={item.id}
                        style={[styles.gridCell, { width: `${100 / showcaseCols}%` }]}
                        onPress={() =>
                          router.push({ pathname: '/m/[id]', params: { id: item.master_id } })
                        }
                        {...appearProps(index + 3)}
                      >
                        <ThumbImage
                          url={item.photos[0]}
                          style={styles.workPhoto}
                          alt={item.title || 'Готовая вещь'}
                        />
                        {item.title ? (
                          <Text style={styles.workTitle} numberOfLines={1}>
                            {item.title}
                          </Text>
                        ) : null}
                        <Text style={styles.workMaster} numberOfLines={1}>
                          {masterLine(item)}
                        </Text>
                      </Pressable>
                    ),
                  )}
                </View>
              ) : null}
            </View>
          </View>
        ) : null}


        {/* ——— о нас ———
            Человек, впервые попавший на площадку, решает не «нравится ли»,
            а «можно ли этим людям доверить вещь и деньги». Отвечает на это
            не список возможностей, а прямая речь — и особенно второй
            столбец: чего мы НЕ обещаем. Обещания есть у всех, отказ от
            обещаний — почти ни у кого, и именно он читается как правда.

            Ни одной цифры про себя здесь нет намеренно: всё, что мы могли
            бы написать про размер, завтра изменится, а страница останется. */}
        <View style={[styles.band, styles.aboutBand]}>
          <View style={styles.wrap}>
            <View style={[styles.aboutGrid, wide && styles.aboutGridWide]}>
              <View style={[styles.aboutCol, wide && styles.aboutColText]}>
                <Text style={styles.label}>О нас</Text>
                <Text style={[styles.h2, styles.aboutTitle]}>Зачем мы это затеяли</Text>
                <Text style={styles.aboutText}>
                  Maestria началась с простой вещи: найти портного в интернете можно за пять
                  минут, а вот понять, что происходит с вашим заказом, — нельзя никак. Мерки в
                  чужих заметках, срок на честном слове, цена «ну тысяч двадцать, там посмотрим».
                </Text>
                <Text style={styles.aboutText}>
                  Мы собрали место, где заказ виден целиком — обеим сторонам. Мастеру, чтобы не
                  тонуть в переписках. Вам, чтобы не спрашивать каждый день, как там ваша юбка.
                </Text>
                <Text style={styles.aboutText}>
                  Мы маленькие и не делаем вид, что это не так: мастеров пока десятки, а не
                  тысячи, и каждого мы знаем по имени. Зато просьбу мастера слышим лично и правим
                  на этой же неделе.
                </Text>
              </View>

              <View style={[styles.aboutCol, wide && styles.aboutColSide]}>
                <View style={styles.promise}>
                  <Text style={styles.promiseHead}>Что мы обещаем</Text>
                  {PROMISES.map((t) => (
                    <Text key={t} style={styles.promiseItem}>
                      {t}
                    </Text>
                  ))}
                  <Text style={[styles.promiseHead, styles.promiseHeadSecond]}>
                    Чего не обещаем
                  </Text>
                  {NOT_PROMISES.map((t) => (
                    <Text key={t} style={styles.promiseItem}>
                      {t}
                    </Text>
                  ))}
                </View>
              </View>
            </View>
          </View>
        </View>

        {/* ——— отзывы ———
            Цифры отвечают на вопрос «настоящее ли это место», отзывы — на
            следующий: «а мне-то будет хорошо?». Ответить на него может
            только тот, кто уже заказывал, поэтому здесь ничего не написано
            от лица площадки.

            Пустой блок не рисуем: заголовок «Что говорят» над пустотой
            сообщает ровно то, чего мы боимся, — что говорить пока некому. */}
        {reviews.length > 0 ? (
          <View style={[styles.band, styles.bandSoft, styles.seam]}>
            <View style={styles.wrap}>
              <View style={styles.headLeft}>
                <Text style={styles.label}>Отзывы</Text>
                <Text style={styles.h2}>Что говорят те, кто уже шил</Text>
              </View>

              <View style={[styles.grid, styles.reviewGrid]}>
                {reviews.map((r, i) => (
                  <Appear
                    key={r.id}
                    index={i}
                    style={{ width: wide ? `${100 / Math.min(reviews.length, 3)}%` : '100%' } as ViewStyle}
                  >
                    <View style={styles.review}>
                      {/* Звёзды без строки счётчика: счётчик здесь означал бы
                          «сколько отзывов у этого отзыва» и писал «Нет отзывов» */}
                      <Stars value={r.rating} size={14} />
                      <Text style={styles.reviewText} numberOfLines={6}>
                        {r.text}
                      </Text>
                      <Text style={styles.reviewWho}>
                        {r.client?.full_name ?? 'Клиент'} — о мастере{' '}
                        {r.master?.full_name ?? 'мастере'}
                        {r.master?.city ? `, ${r.master.city}` : ''}
                      </Text>
                    </View>
                  </Appear>
                ))}
              </View>
            </View>
          </View>
        ) : null}

        {/* ——— если что-то пойдёт не так ———
            Вопрос «а если не понравится» возникает у каждого, кто впервые
            отдаёт незнакомому человеку деньги и ткань. До сих пор страница
            на него не отвечала вовсе — и человек отвечал себе сам, обычно
            не в нашу пользу.

            Здесь нет ни одного обещания, которого площадка не выполняет.
            Про деньги сказано прямо: расчёт с мастером напрямую. Написать
            «гарантия возврата» было бы проще и продавало бы лучше ровно до
            первого случая, когда за эти слова придётся отвечать. */}
        <View style={[styles.band, styles.seam]}>
          <View style={styles.wrap}>
            <View style={styles.headLeft}>
              <Text style={styles.label}>Спокойствие</Text>
              <Text style={styles.h2}>А если не понравится?</Text>
            </View>

            <View style={styles.grid}>
              {SAFETY.map((item, i) => (
                <View key={item.title} style={[styles.safety, { width: `${100 / perkCols}%` }]}>
                  <View style={styles.perkHead}>
                    <View style={styles.perkIcon}>
                      <item.icon size={17} color={P.brand} strokeWidth={1.8} />
                    </View>
                    <Text style={styles.perkTitle}>{item.title}</Text>
                  </View>
                  <Text style={styles.perkText}>{item.text}</Text>
                </View>
              ))}
            </View>

            <Text style={styles.safetyNote}>
              Деньги за работу вы передаёте мастеру напрямую — площадка их не держит и комиссию
              не берёт. Поэтому и цену, и сроки видно до начала работы, а не после.
            </Text>
          </View>
        </View>

        {/* ——— мастерам ———
            Площадка двусторонняя, и без мастеров она пустая. До сих пор на
            сайте им не было сказано ничего. */}
        <View style={[styles.band, styles.bandSoft, styles.seam]}>
          <View style={styles.wrap}>
            <View style={styles.headRow}>
              <View style={styles.headLeft}>
                <Text style={styles.label}>Мастерам</Text>
                <Text style={styles.h2}>Шить — работа. Всё остальное берём на себя</Text>
                <Text style={styles.joinLead}>
                  Заказы приходят не в личные сообщения, а туда, где у них есть цена, срок и
                  история. Карточка, портфолио и заявки — бесплатно.
                </Text>
              </View>
              <Pressable
                style={({ pressed }) => [styles.primaryBtn, pressed && styles.primaryPressed]}
                onPress={() => router.push('/(auth)/register')}
              >
                <Text style={styles.primaryText}>Разместить карточку</Text>
              </Pressable>
            </View>

            <View style={styles.grid}>
              {PERKS.map((p) => (
                <View key={p.title} style={[styles.perk, { width: `${100 / perkCols}%` }]}>
                  <View style={styles.perkHead}>
                    <View style={styles.perkIcon}>
                      <p.icon size={17} color={P.brand} strokeWidth={1.8} />
                    </View>
                    <Text style={styles.perkTitle}>{p.title}</Text>
                  </View>
                  <Text style={styles.perkText}>{p.text}</Text>
                </View>
              ))}
            </View>
          </View>
        </View>

        {/* ——— подвал ———
            Отличается от шапки, а не повторяет её. С теми же логотипом и
            «Мастерами» низ страницы читался как второй экземпляр шапки:
            человек долистывает и думает, что вёрстка задвоилась.
            Поэтому здесь есть то, чего наверху нет, — «Стать мастером»
            и подпись с годом.

            Логотип ведёт на главную, как и наверху: неработающая надпись
            там, где рядом работают ссылки, читается как поломка. */}
        <View style={styles.foot}>
          <View style={[styles.wrap, styles.footRow]}>
            <Pressable onPress={() => router.push('/(public)/home')}>
              <Text style={styles.footLogo}>maestria</Text>
            </Pressable>
            <Pressable onPress={() => openCatalog()}>
              <Text style={styles.footLink}>Мастера</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/(auth)/register')}>
              <Text style={styles.footLink}>Стать мастером</Text>
            </Pressable>
            <Pressable onPress={() => router.push('/(public)/privacy')}>
              <Text style={styles.footLink}>Конфиденциальность</Text>
            </Pressable>
            <Text style={styles.footNote}>© {new Date().getFullYear()} Maestria</Text>
          </View>
        </View>
      </ScrollView>
    </>
  );
}

/**
 * Одна цифра площадки: число крупно, подпись под ним.
 *
 * Число набрано тем же шрифтом, что логотип: это единственное место на
 * странице, где цифра — не данные внутри карточки, а самостоятельное
 * высказывание, и она должна читаться с расстояния вытянутой руки.
 */
/**
 * Первая вещь ленты — во всю карточку.
 *
 * Фотография здесь не иллюстрация к строке, а сама строка: человек с улицы
 * не читает подписи, он смотрит. Поэтому имя мастера лежит поверх снимка, а
 * не под ним, — иначе фотография и подпись читаются как две разные вещи.
 */
function ShowcaseHero({
  item,
  wide,
  onPress,
}: {
  item: ShowcaseCard;
  wide: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const name = item.master?.full_name ?? 'Мастер';

  return (
    <Pressable
      style={[styles.hero3b, wide && styles.hero3bWide]}
      onPress={onPress}
      {...appearProps(0)}
    >
      <Image source={{ uri: item.photos[0] }} style={styles.heroPhoto} contentFit="cover" />

      {/* Затемнение к низу — стопкой полупрозрачных полос.
          Настоящий градиент потребовал бы отдельного нативного пакета, а
          партнёру это значит переустановку и пересборку сборки для телефона.
          Шесть полос на полутора сотнях точек глаз как ступени не читает */}
      <View style={styles.heroFoot}>
        <View style={styles.heroScrim} pointerEvents="none">
          {SCRIM_STEPS.map((opacity, i) => (
            <View
              key={i}
              style={[styles.heroScrimBand, { backgroundColor: `rgba(20,18,16,${opacity})` }]}
            />
          ))}
        </View>

        <Text style={styles.heroWhen}>{whenLabel(item.created_at)}</Text>
        <Text style={[styles.heroTitle, !wide && styles.heroTitleNarrow]} numberOfLines={2}>
          {item.title?.trim() || 'Сшито на заказ'}
        </Text>

        <View style={styles.heroWho}>
          <View style={styles.heroAvatar}>
            <Text style={styles.heroInitial}>{name.trim().charAt(0).toUpperCase()}</Text>
          </View>
          <Text style={styles.heroMaster} numberOfLines={1}>
            {masterLine(item)}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

/** Вещь рядом с героем: фото слева, подписи справа. */
function ShowcaseRow({
  item,
  index,
  wide,
  onPress,
}: {
  item: ShowcaseCard;
  index: number;
  wide: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();

  return (
    <Pressable style={styles.showcaseCard} onPress={onPress} {...appearProps(index)}>
      <ThumbImage
        url={item.photos[0]}
        alt={item.title || 'Готовая вещь'}
        // На телефоне фото уже: иначе подписи достаётся полторы ладони, и
        // «Ателье «Стежок» · Москва» обрывается многоточием на середине
        style={[styles.showcaseCardPhoto, !wide && styles.showcaseCardPhotoNarrow]}
      />
      <View style={styles.showcaseCardBody}>
        <Text style={styles.showcaseCardTitle} numberOfLines={2}>
          {item.title?.trim() || 'Сшито на заказ'}
        </Text>
        <Text style={styles.showcaseCardMaster} numberOfLines={1}>
          {masterLine(item)}
        </Text>
        <Text style={styles.showcaseCardNote}>
          {formatDay(item.created_at)} · клиент разрешил показать
        </Text>
      </View>
    </Pressable>
  );
}

/** «Ирина Кольцова · Москва» — одной строкой, город только если он известен. */
function masterLine(item: ShowcaseCard): string {
  const name = item.master?.full_name ?? 'Мастер';
  return item.master?.city ? `${name} · ${item.master.city}` : name;
}

/**
 * Когда это сшили — словами.
 *
 * Дата на витрине работает против нас: «14 августа» человек сверяет с
 * календарём и половину времени решает, что это давно. «На прошлой неделе»
 * отвечает ровно на тот вопрос, который у него есть: тут ещё живо?
 */
function whenLabel(iso: string): string {
  const days = Math.round((Date.now() - new Date(iso).getTime()) / (24 * 60 * 60 * 1000));
  if (days <= 7) return 'на этой неделе';
  if (days <= 14) return 'на прошлой неделе';
  if (days <= 31) return 'в этом месяце';

  return `в ${MONTHS[new Date(iso).getMonth()]}`;
}

const MONTHS = [
  'январе',
  'феврале',
  'марте',
  'апреле',
  'мае',
  'июне',
  'июле',
  'августе',
  'сентябре',
  'октябре',
  'ноябре',
  'декабре',
];

function formatDay(iso: string): string {
  return new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
}

/** Ступени затемнения под текстом героя: сверху почти прозрачно, снизу плотно. */
const SCRIM_STEPS = [0.04, 0.14, 0.28, 0.44, 0.6, 0.72];

function Stat({ value, label, width }: { value: string; label: string; width: number }) {
  const styles = useStyles();

  return (
    <View style={[styles.stat, { width: `${100 / width}%` }]}>
      <Text style={styles.statValue}>{value}</Text>
      <Text style={styles.statLabel}>{label}</Text>
    </View>
  );
}

/** Склонение существительного при числе: 1 работа, 2 работы, 5 работ. */
function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/**
 * Заготовка сетки работ на время загрузки.
 *
 * Ровно та же сетка и те же пропорции, что у настоящих работ: когда
 * фотографии приезжают, страница не прыгает — место под них уже занято.
 * Числа под квадратом — будущие название вещи и имя мастера, поэтому их
 * два и они разной длины.
 */
function WorkGridSkeleton({ cols }: { cols: number }) {
  const styles = useStyles();

  return (
    <View style={styles.grid}>
      {Array.from({ length: cols * 2 }).map((_, i) => (
        <View key={i} style={[styles.gridCell, { width: `${100 / cols}%` }]}>
          <Skeleton square width="100%" radius={Radius.lg} />
          <Skeleton height={12} width="70%" style={styles.skeletonLine} />
          <Skeleton height={11} width="45%" style={styles.skeletonLine} />
        </View>
      ))}
    </View>
  );
}

/** Заготовка списка мастеров: кружок портрета и три строки рядом. */
function MasterListSkeleton({ cols }: { cols: number }) {
  const styles = useStyles();

  return (
    <View style={styles.grid}>
      {Array.from({ length: cols }).map((_, i) => (
        <View key={i} style={[styles.masterCell, { width: `${100 / cols}%` }]}>
          <View style={styles.masterRow}>
            <Skeleton height={56} width={56} radius={Radius.pill} />
            <View style={styles.masterBody}>
              <Skeleton height={14} width="55%" />
              <Skeleton height={11} width="85%" style={styles.skeletonLine} />
              <Skeleton height={11} width="40%" style={styles.skeletonLine} />
            </View>
          </View>
        </View>
      ))}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  scroll: { paddingBottom: Space.xxl },
  wrap: { width: '100%', maxWidth: GridWidth, alignSelf: 'center', paddingHorizontal: Space.lg },
  band: { paddingVertical: Space.xxl + Space.lg },
  bandSoft: { backgroundColor: P.bgSoft },
  // Шов: разделитель-строчка вместо сплошной линии. Единственная вольность в
  // макете, и она про предмет — раскладка держится линиями, а не рамками
  seam: { borderTopWidth: 1, borderTopColor: P.line, borderStyle: 'dashed' },

  label: { ...T.label },
  h2: { ...T.h1, fontSize: 28, marginTop: Space.sm },
  headRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    flexWrap: 'wrap',
    gap: Space.lg,
    marginBottom: Space.xl,
  },
  headLeft: { flexShrink: 1, minWidth: 260 },
  more: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.medium },
  /**
   * Поля вокруг ссылки-перехода.
   *
   * Сама надпись 17 точек высотой — на телефоне это половина подушечки
   * пальца. Ширину не трогаем: ссылка стоит в ряду с заголовком и не должна
   * от него отъезжать.
   */
  moreBtn: { paddingVertical: Space.sm, paddingLeft: Space.sm },
  muted: T.meta,

  // ——— первый экран ———
  hero: { paddingTop: Space.xxl + Space.xl, backgroundColor: P.atelierPaper },
  atelierHeroWide: { flexDirection: 'row', alignItems: 'center', gap: Space.xl },
  atelierHeroCopy: { flex: 3, minWidth: 0 },
  atelierHeroPhoto: { width: '100%', aspectRatio: 1.4, marginTop: Space.xl, borderRadius: Radius.lg },
  atelierHeroPhotoWide: { width: '38%', aspectRatio: 0.9, marginTop: 0 },
  h1: {
    ...T.h1,
    fontSize: 34,
    lineHeight: 38,
    ...(Platform.OS === 'web' && { fontFamily: 'Cormorant Garamond, Georgia, serif', fontWeight: '600' }),
  },
  h1Wide: { fontSize: 52, lineHeight: 56, letterSpacing: -1.6, maxWidth: 15 * 34 },
  lead: {
    ...T.body,
    fontSize: 16.5,
    lineHeight: 26,
    marginTop: Space.md,
    marginBottom: Space.xl,
    maxWidth: ContentWidth - Space.xxl,
  },
  search: { flexDirection: 'row', gap: Space.sm, maxWidth: 600 },
  searchNarrow: { flexDirection: 'column' },
  searchField: {
    flex: 1,
    minHeight: ControlHeight + 6,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.lg - 2,
  },
  searchInput: {
    flex: 1,
    // Поле растягиваем на всю высоту рамки. Без этого сам ввод был высотой
    // в строку текста (21 точка), а рамка вокруг — 46–52: нажатие по рамке
    // выше или ниже строки в браузере не ставило курсор, и казалось, что
    // поле не реагирует
    alignSelf: 'stretch',
    fontFamily: FontFamily.regular,
    // 16, а не 15: Safari на iPhone насильно увеличивает страницу, когда
    // кегль поля меньше шестнадцати. Человек тапает в поиск — экран прыгает
    // и остаётся увеличенным, выходить обратно приходится пальцами
    fontSize: 16,
    color: P.ink,
    ...(({ outlineStyle: 'none' }) as object),
  },
  primaryBtn: {
    minHeight: ControlHeight + 6,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.lg,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPressed: { backgroundColor: P.brandPress },
  // Именно onBrand, а не bg: в тёмной теме bg — почти чёрный, и подпись на
  // бордовой кнопке исчезла бы. Белый на бордо одинаков в обеих темах
  primaryText: { ...T.button, color: P.onBrand },

  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.lg },

  // ——— строка про ремонт ———
  // Строка, а не блок с заголовком: это боковой вход, а не второй главный
  // экран. Рамка вместо заливки — заливка спорила бы с бордовой кнопкой выше
  repairRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.xl,
    maxWidth: 640,
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
  },
  repairPressed: { backgroundColor: P.bgSoft },
  repairText: { ...T.meta, fontSize: 14, lineHeight: 20, flex: 1 },
  repairStrong: { color: P.ink, fontFamily: FontFamily.semibold },
  repairMore: { ...T.meta, fontSize: 15, color: P.ink },
  chip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingVertical: Space.sm - 1,
    paddingHorizontal: Space.lg - 2,
  },
  chipPressed: { borderColor: P.ink },
  chipText: { ...T.meta, fontSize: 13.5, color: P.ink2 },

  // ——— сетки ———
  // Заготовка повторяет пропорции настоящей работы — квадрат и две подписи
  skeletonLine: { marginTop: Space.sm },

  // ——— сшито недавно ———
  showcaseLead: { ...T.body, marginTop: Space.md, maxWidth: 560 },

  showcaseTop: { gap: Space.lg + 4, marginBottom: Space.lg },
  // 1.35 к 1 — герой заметно крупнее, но соседние карточки не превращаются
  // в узкую колонку, где имя мастера переносится по слову
  showcaseTopWide: { flexDirection: 'row', alignItems: 'stretch' },
  showcaseSide: { gap: Space.lg + 4 },
  showcaseSideWide: { flex: 1 },

  hero3b: {
    borderRadius: 16,
    overflow: 'hidden',
    backgroundColor: P.sand,
    minHeight: 320,
    justifyContent: 'flex-end',
  },
  hero3bWide: { flex: 1.35, minHeight: 460 },
  heroPhoto: { ...(({ position: 'absolute', inset: 0 }) as object) },
  heroFoot: { padding: Space.xl - 2, paddingTop: 72 },
  heroScrim: { ...(({ position: 'absolute', inset: 0 }) as object), flexDirection: 'column' },
  heroScrimBand: { flex: 1 },
  // Белый с прозрачностью, а не цвет темы: текст лежит на фотографии, и
  // тёмная тема не делает снимок светлее
  heroWhen: { ...T.label, color: 'rgba(255,255,255,0.7)' },
  heroTitle: {
    ...T.h1,
    fontSize: 26,
    lineHeight: 31,
    letterSpacing: -0.6,
    color: '#FFFFFF',
    marginTop: Space.sm,
  },
  heroTitleNarrow: { fontSize: 21, lineHeight: 26 },
  heroWho: { flexDirection: 'row', alignItems: 'center', gap: 10, marginTop: Space.md },
  heroAvatar: {
    width: 34,
    height: 34,
    borderRadius: Radius.pill,
    backgroundColor: 'rgba(255,255,255,0.18)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  heroInitial: { fontFamily: FontFamily.semibold, fontSize: 14, color: '#FFFFFF' },
  heroMaster: { ...T.meta, fontSize: 13.5, color: 'rgba(255,255,255,0.86)', flexShrink: 1 },

  showcaseCard: {
    flex: 1,
    flexDirection: 'row',
    gap: Space.lg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: 16,
    padding: Space.lg,
  },
  showcaseCardPhoto: {
    width: 140,
    borderRadius: Radius.lg,
    backgroundColor: P.sand,
    alignSelf: 'stretch',
    minHeight: 140,
  },
  showcaseCardPhotoNarrow: { width: 112, minHeight: 112 },
  showcaseCardBody: { flex: 1, justifyContent: 'center' },
  showcaseCardTitle: { ...T.h2, fontSize: 18, letterSpacing: -0.3, lineHeight: 23 },
  showcaseCardMaster: { ...T.meta, fontSize: 13.5, marginTop: 6 },
  showcaseCardNote: { ...T.body, fontSize: 13, lineHeight: 20, marginTop: 10 },

  /* ——— чем мы отличаемся ——— */
  whyGrid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Space.sm },
  whyCell: { paddingHorizontal: Space.sm, marginBottom: Space.md },
  /**
   * Карточка держится линией и воздухом, без тени — как все карточки в
   * приложении. `flex: 1` обязателен: пять карточек в ряду обязаны быть
   * одной высоты, иначе ряд рассыпается ступеньками при разной длине текста.
   */
  whyCard: {
    flex: 1,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    padding: Space.md + 2,
  },
  whyNum: {
    width: 30,
    height: 30,
    borderRadius: 15,
    backgroundColor: P.brandTint,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: Space.sm + 3,
  },
  whyNumText: { ...T.meta, fontFamily: FontFamily.semibold, color: P.brandOnTint },
  whyTitle: {
    ...T.body,
    fontSize: 15,
    fontFamily: FontFamily.semibold,
    color: P.ink,
    marginBottom: 5,
  },
  whyText: { ...T.body, fontSize: 13.5, lineHeight: 19, color: P.muted },

  /* ——— о нас ——— */
  aboutBand: { backgroundColor: P.sand },
  aboutGrid: { gap: Space.lg },
  aboutGridWide: { flexDirection: 'row', gap: Space.xxl },
  aboutCol: { minWidth: 0 },
  aboutColText: { flex: 1.25 },
  aboutColSide: { flex: 1 },
  aboutTitle: { maxWidth: 520 },
  aboutText: { ...T.body, lineHeight: 24, marginTop: Space.md, maxWidth: 620 },
  promise: {
    backgroundColor: P.bg,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    padding: Space.lg,
  },
  promiseHead: { ...T.label, color: P.ink, marginBottom: Space.sm + 2 },
  promiseHeadSecond: { marginTop: Space.lg },
  promiseItem: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted, marginBottom: 6 },

  grid: { flexDirection: 'row', flexWrap: 'wrap', marginHorizontal: -Space.sm },
  gridCell: { paddingHorizontal: Space.sm, marginBottom: Space.lg },
  workPhoto: {
    width: '100%',
    aspectRatio: 1,
    borderRadius: Radius.lg,
    backgroundColor: P.lineSoft,
  },
  workTitle: {
    ...T.meta,
    fontSize: 14.5,
    color: P.ink,
    fontFamily: FontFamily.medium,
    marginTop: Space.md,
  },
  workMaster: { ...T.meta, fontSize: 13, marginTop: 2 },

  // ——— шаги ———
  steps: { flexDirection: 'row', flexWrap: 'wrap', borderTopWidth: 1, borderTopColor: P.line },
  // Текст по центру колонки и равные поля с обеих сторон: иначе строки
  // упираются в разделитель соседней колонки
  step: { paddingVertical: Space.xl, paddingHorizontal: Space.lg, alignItems: 'center' },
  stepDivided: { borderRightWidth: 1, borderRightColor: P.line },
  /**
   * Значок шага в круге и линия к следующему.
   *
   * Круг светлый, значок бордовый: бордо на площадке означает действие, и
   * заливать им четыре круга подряд значило бы поставить в шапке страницы
   * четыре кнопки, на которые нельзя нажать.
   */
  stepTop: { flexDirection: 'row', alignItems: 'center', alignSelf: 'stretch' },
  stepBubble: {
    width: 44,
    height: 44,
    borderRadius: Radius.pill,
    backgroundColor: P.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
    marginHorizontal: 'auto',
  },
  // Линия дотягивается до соседнего круга — путь, а не четыре острова
  stepLine: { position: 'absolute', right: -Space.xl, left: '50%', height: 1, backgroundColor: P.line },
  stepN: { ...T.meta, fontSize: 12, color: P.brand, fontFamily: FontFamily.semibold, marginTop: Space.md },
  stepTitle: { ...T.title, fontSize: 17, marginTop: Space.sm, textAlign: 'center' },
  stepText: { ...T.meta, fontSize: 14, lineHeight: 21, marginTop: Space.sm, textAlign: 'center' },

  // ——— цифры площадки ———
  statsBand: { borderTopWidth: 1, borderTopColor: P.line, paddingVertical: Space.xl },
  stats: { flexDirection: 'row', flexWrap: 'wrap' },
  stat: { paddingVertical: Space.md, paddingHorizontal: Space.sm },
  statValue: {
    fontFamily: FontFamily.logo,
    fontSize: 34,
    lineHeight: 40,
    letterSpacing: -1,
    color: P.ink,
  },
  statLabel: { ...T.meta, fontSize: 13, marginTop: Space.xs },
  statSkeletonLine: { marginTop: Space.sm },

  // ——— мастера ———
  masterCell: { paddingHorizontal: Space.sm },
  masterRow: {
    flexDirection: 'row',
    gap: Space.md,
    paddingVertical: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  ava: { width: 52, height: 52, borderRadius: Radius.pill, backgroundColor: P.lineSoft },
  avaEmpty: { borderWidth: 1, borderColor: P.line },
  masterBody: { flex: 1, minWidth: 0 },
  masterName: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, flexWrap: 'wrap' },
  masterTitle: { ...T.title, fontSize: 16.5, flexShrink: 1 },
  masterSub: { ...T.meta, fontSize: 13.5, marginTop: Space.xs },
  masterFacts: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: Space.sm + 2,
    marginTop: Space.sm,
  },
  price: { ...T.price, fontSize: 14 },

  // ——— отзывы ———
  reviewGrid: { marginTop: Space.lg },
  // Карточка отзыва — с рамкой: это чужие слова, и они должны быть
  // отделены от речи площадки, а не сливаться с ней
  review: {
    marginHorizontal: Space.sm,
    // Пока отзыв один, он занимал бы всю ширину монитора и читался как
    // объявление от площадки, а не как чужие слова. Ширина письма, а не
    // баннера: строка в 460 точек — это ещё удобная для чтения длина
    maxWidth: 460,
    padding: Space.lg,
    gap: Space.sm,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
    height: '100%',
  },
  reviewText: { ...T.body, fontSize: 14.5, lineHeight: 22 },
  reviewWho: { ...T.meta, fontSize: 12.5 },

  // ——— если что-то пойдёт не так ———
  safety: { paddingHorizontal: Space.sm, paddingVertical: Space.lg },
  safetyNote: {
    ...T.meta,
    fontSize: 13.5,
    lineHeight: 21,
    marginTop: Space.lg,
    paddingHorizontal: Space.sm,
    maxWidth: 720,
  },

  // ——— мастерам ———
  joinLead: { ...T.body, fontSize: 15.5, lineHeight: 25, marginTop: Space.md, maxWidth: 640 },
  perk: {
    paddingHorizontal: Space.sm,
    paddingVertical: Space.xl - 2,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  // Значок и заголовок в одну строку: значок отвечает на «про что это»
  // быстрее, чем прочитывается сам заголовок
  perkHead: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  perkIcon: {
    width: 32,
    height: 32,
    borderRadius: Radius.pill,
    backgroundColor: P.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  perkTitle: { ...T.title, fontSize: 16.5, flex: 1 },
  perkText: { ...T.meta, fontSize: 14.5, lineHeight: 22, marginTop: Space.sm },

  // ——— подвал ———
  foot: { borderTopWidth: 1, borderTopColor: P.line, paddingVertical: Space.xl },
  footRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: Space.lg },
  footLogo: { fontFamily: FontFamily.logo, fontSize: 19, letterSpacing: -0.6, color: P.brand },
  footLink: { ...T.meta, fontSize: 13.5, color: P.muted, paddingVertical: Space.sm },
  // Подпись отодвинута вправо: в общем ряду со ссылками она читалась как
  // ещё одна ссылка, по которой почему-то не нажимается
  footNote: { ...T.meta, fontSize: 13.5, color: P.faint, marginLeft: 'auto' },
}));
