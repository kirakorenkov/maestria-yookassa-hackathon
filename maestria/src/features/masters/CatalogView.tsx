import { Image } from 'expo-image';
import { useLocalSearchParams } from 'expo-router';
import { ChevronDown, Heart, Search, SlidersHorizontal, Timer, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
  type ViewStyle,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InitialsAvatar } from '@/components/initials-avatar';
import { CityPicker } from '@/components/city-picker';
import { EmptyState } from '@/components/empty-state';
import { appearProps, Skeleton } from '@/components/motion';
import { PullToRefresh } from '@/components/pull-to-refresh';
import { Rating } from '@/components/rating';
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
import { useAuth } from '@/features/auth/auth-context';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { formatResponseShort } from '@/features/orders/response-time';
import { useScrollRestore } from '@/hooks/use-scroll-restore';
import { SERVICES, SPECIALIZATIONS } from './constants';
import { matchesServiceText, queueLabel, servicesList } from './services';
import { getFavoriteIds, toggleFavorite } from './favorites';
import { getServiceTitles } from './repair';
import { MastersMap } from './MastersMap';
import { getMasters, getPortfolioPreviews, type PortfolioPreview } from './masters';
import { type MasterCard } from './types';
import { searchWithLayoutFallback } from '@/lib/keyboard-layout';
import { isGridGap, padToGrid } from '@/lib/grid';
import { stopPress, webHit } from '@/lib/press';
import { DocumentsBadge } from '@/components/documents-badge';
import { ThumbImage } from '@/components/thumb-image';

type SortKey = 'rating' | 'price' | 'experience';

const SORTS: { key: SortKey; label: string }[] = [
  { key: 'rating', label: 'Сначала с высоким рейтингом' },
  { key: 'price', label: 'Сначала дешёвые' },
  { key: 'experience', label: 'Сначала опытные' },
];

/** Сколько услуг показываем сразу — остальные за «Ещё N» */
const SERVICES_SHOWN = 8;

/** Сколько услуг помещается тегами в карточку, не превращая её в облако */
const SERVICE_TAGS = 3;

/**
 * Что показать в ряду работ на телефоне.
 *
 * Счётчик считается от ПОКАЗАННЫХ работ, а не от круглого числа: у мастера
 * с одной загруженной превьюшкой и пятью работами «+3» было бы неправдой —
 * их четыре. Ряд из трёх ячеек: либо три работы, либо две и счётчик.
 */
function denseShots(preview: { photos: string[]; total: number }): {
  shown: string[];
  rest: number;
} {
  if (preview.total <= 3) return { shown: preview.photos.slice(0, 3), rest: 0 };
  const shown = preview.photos.slice(0, 2);
  return { shown, rest: preview.total - shown.length };
}


/**
 * Бюджет, а не «цена от».
 *
 * Мастер называет НИЖНЮЮ границу — «от 3 000 ₽», дешевле он не берётся.
 * Человек же приходит с потолком: «тысяч на пятнадцать». Поэтому фильтр
 * спрашивает про потолок и оставляет тех, у кого начальная цена в него
 * укладывается: мастер «от 3 000» подходит и под 15 тысяч, и под 40.
 *
 * Прежние подписи это путали: заголовок «Цена от», а в нём «до 5 000 ₽» и
 * диапазоны «5–15 тыс». Диапазон обещал, что мастер берёт и за пять, и за
 * пятнадцать, хотя пятнадцать — это уже потолок клиента, а не его цена.
 *
 * Границы — по тому, сколько реально стоит пошив: платье в ателье начинается
 * от пяти, костюм — от пятнадцати, свадебное — от сорока.
 */
const BUDGETS: { key: string; label: string; max: number }[] = [
  { key: 'to5', label: 'до 5 000 ₽', max: 5000 },
  { key: 'to15', label: 'до 15 000 ₽', max: 15000 },
  { key: 'to40', label: 'до 40 000 ₽', max: 40000 },
  { key: 'any', label: 'Без ограничений', max: Infinity },
];

const webNoOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/**
 * Сортировка каталога на стороне клиента (список уже загружен).
 *
 * Мастера на паузе всегда в конце, какую бы сортировку ни выбрали: они не
 * возьмут заказ прямо сейчас, и держать их вперемешку с работающими значит
 * тратить время человека. Совсем прятать нельзя — из каталога пропал бы
 * мастер, ушедший в отпуск на две недели.
 */
function sortMasters(list: MasterCard[], key: SortKey): MasterCard[] {
  const arr = [...list];
  if (key === 'price') {
    // мастера без указанной цены — в конец
    arr.sort((a, b) => (a.price_from ?? Infinity) - (b.price_from ?? Infinity));
  } else if (key === 'experience') {
    arr.sort((a, b) => b.experience_years - a.experience_years);
  } else {
    // по рейтингу; при равенстве — у кого больше отзывов
    arr.sort((a, b) => b.rating - a.rating || b.reviews_count - a.reviews_count);
  }
  arr.sort((a, b) => Number(a.accepts_orders === false) - Number(b.accepts_orders === false));
  return arr;
}

/**
 * Каталог мастеров. Один и тот же список работает в двух местах: во вкладке
 * у вошедшего клиента и на публичной витрине для гостя — поэтому это компонент,
 * а не экран. Куда вести по тапу, решает тот, кто его показывает.
 */
export function CatalogView({
  onOpenMaster,
  intro,
  initialCity,
  initialService,
}: {
  onOpenMaster: (id: string) => void;
  /**
   * Фильтры, заданные самой страницей, а не адресом.
   *
   * Нужны страницам вроде «пошив платьев в Москве»: город и вид работы
   * там определяет сам адрес страницы, и человек не должен ставить те же
   * два фильтра руками, придя по запросу, где он уже всё сказал.
   */
  initialCity?: string;
  initialService?: string;
  /**
   * Блок над списком — для витрины без входа. Гость приходит из поиска
   * по запросу вроде «пошив платья на заказ» и попадает сразу в список,
   * не понимая, чем площадка отличается от доски объявлений. Вошедшему
   * клиенту объяснять это уже поздно и незачем — поэтому проп, а не
   * условие внутри.
   */
  intro?: React.ReactNode;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const insets = useSafeAreaInsets();
  const { width } = useWindowDimensions();
  const scroll = useScrollRestore<FlatList>();
  /**
   * `focus` и `filters` приходят с главной клиента: там поле поиска не
   * настоящее, а кнопка в виде поля. Нажатие на неё должно приводить в каталог
   * с уже поднятой клавиатурой, а нажатие на значок фильтров — сразу к шторке.
   * Иначе человек делает то же действие дважды: тыкает в поле дома и тыкает
   * в поле здесь.
   *
   * `q` и `service` приходят с публичной главной, где поле настоящее: гость
   * уже написал запрос или выбрал вид работы, и переспрашивать его незачем.
   */
  const params = useLocalSearchParams<{
    city?: string;
    specialization?: string;
    focus?: string;
    filters?: string;
    /** Одноразовый ключ перехода — чтобы фокус срабатывал и на повторный заход */
    n?: string;
    q?: string;
    service?: string;
  }>();

  const [masters, setMasters] = useState<MasterCard[]>([]);
  const [loading, setLoading] = useState(true);

  // Поиск — по тому, ЧТО нужно сшить: человек приходит с задачей («вечернее
  // платье»), а не с городом. Город и остальное — за кнопкой «Фильтры».
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const [spec, setSpec] = useState('');
  const [service, setService] = useState(''); // «что шью» — реальное поле мастера, по нему и ищут
  const [sort, setSort] = useState<SortKey>('rating');
  const [price, setPrice] = useState(''); // ключ диапазона цены; пусто — любая
  /**
   * Только те, кто чинит и подгоняет.
   *
   * Фильтра не было вовсе, хотя метка «Ремонт и подгонка» в карточке уже
   * стояла: человек видел признак, но отобрать по нему не мог.
   */
  const [onlyRepair, setOnlyRepair] = useState(false);
  const [filtersOpen, setFiltersOpen] = useState(false);
  /**
   * Карта вместо списка. Только на вебе и только по кнопке: с телефона
   * мастера выбирают списком, а карта нужна тому, кто прикидывает «кто
   * рядом с домом» за компьютером.
   *
   * По умолчанию список: карта отвечает на один вопрос («далеко ли»), а
   * список — на все остальные, и открывать каталог сразу картой значит
   * прятать имена, цены и работы за метками.
   */
  const [onMap, setOnMap] = useState(false);
  const { profile, session } = useAuth();
  const cityInited = useRef(false); // «мой город» подставляем только при первом открытии

  // Предзаполнение фильтров, если пришли с главной с параметрами
  useEffect(() => {
    if (initialCity !== undefined) {
      setCity(initialCity);
      cityInited.current = true;
    }
    if (initialService !== undefined) setService(initialService);

    if (params.city !== undefined) {
      setCity(params.city);
      cityInited.current = true;
    }
    if (params.specialization !== undefined) setSpec(params.specialization);
    if (params.q !== undefined) setQuery(params.q);
    if (params.service !== undefined) setService(params.service);
  }, [params.city, params.specialization, params.q, params.service, initialCity, initialService]);

  /**
   * Фокус и шторка — по «одноразовому» параметру.
   *
   * Ключ `n` в адресе меняется при каждом переходе, поэтому повторное
   * нажатие на главной срабатывает снова; без него второй заход по тому же
   * адресу не вызвал бы эффект, и поле осталось бы холодным.
   */
  const searchRef = useRef<TextInput>(null);
  useEffect(() => {
    if (params.focus) searchRef.current?.focus();
    if (params.filters) setFiltersOpen(true);
  }, [params.focus, params.filters, params.n]);

  // Первое открытие без параметров — подставляем «мой город» из профиля.
  // Это только начальное состояние фильтра: дальше человек меняет город здесь
  // сколько угодно, и в profiles.city это НЕ попадает (профиль правится лишь
  // на экране «Личные данные»). Поэтому ставим один раз, флагом.
  useEffect(() => {
    if (cityInited.current) return;
    if (profile?.city) {
      setCity(profile.city);
      cityInited.current = true;
    }
  }, [profile?.city]);

  /**
   * Три работы на карточку — главный ответ каталога на вопрос «как он шьёт».
   * Грузим отдельным запросом после списка: список должен появиться сразу,
   * а фотографии могут доехать и на полсекунды позже.
   */
  const [previews, setPreviews] = useState<Record<string, PortfolioPreview>>({});

  /**
   * Кто берётся за ремонт и подгонку.
   *
   * Пометка в карточке, а не отдельный фильтр: человек с оторванной молнией
   * не идёт в каталог портных, он идёт в поиск. А тот, кто уже здесь, должен
   * увидеть, что к этому мастеру можно и с мелочью — иначе он уйдёт искать
   * ателье отдельно.
   */
  /** Названия работ из прайса по каждому мастеру: и метка, и поиск */
  const [repairs, setRepairs] = useState<Map<string, string[]>>(new Map());

  /**
   * Избранное. Гостю сердечки не показываем вовсе: нажать он не сможет,
   * а кнопка, которая ничего не делает, хуже её отсутствия.
   */
  const [favorites, setFavorites] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (session) getFavoriteIds(session.user.id).then(setFavorites);
  }, [session]);

  async function handleFavorite(masterId: string) {
    if (!session) return;
    const next = !favorites.has(masterId);
    // Красим сразу: сердечко, которое думает, ощущается сломанным
    setFavorites((prev) => {
      const copy = new Set(prev);
      if (next) copy.add(masterId);
      else copy.delete(masterId);
      return copy;
    });
    const { error } = await toggleFavorite(session.user.id, masterId, next);
    if (error) {
      // Не получилось — возвращаем как было, молча: это не то действие,
      // ради которого стоит показывать человеку ошибку
      setFavorites((prev) => {
        const copy = new Set(prev);
        if (next) copy.delete(masterId);
        else copy.add(masterId);
        return copy;
      });
    }
  }

  // Обещание нужно жесту «потянуть, чтобы обновить»: пока оно не
  // выполнено, кружок крутится
  const search = useCallback(async (c: string, s: string, srv: string) => {
    setLoading(true);
    const data = await getMasters({
      city: c.trim() || undefined,
      specialization: s.trim() || undefined,
      service: srv.trim() || undefined,
    });
    setMasters(data);
    setLoading(false);
    const ids = data.map((m) => m.id);
    await Promise.all([
      getPortfolioPreviews(ids).then(setPreviews),
      getServiceTitles(ids).then(setRepairs),
    ]);
  }, []);

  // Живой поиск с задержкой: обновляем список через 300мс после изменения фильтров
  useEffect(() => {
    const t = setTimeout(() => search(city, spec, service), 300);
    return () => clearTimeout(t);
  }, [city, spec, service, search]);

  // Текстовый поиск — по имени и услугам, уже по загруженному списку.
  // Ничего не нашлось — пробуем прочитать запрос в другой раскладке
  // («vjcrdf» → «москва»), но введённый текст в поле не подменяем.
  const { visible, corrected } = useMemo(() => {
    const match = (text: string) => {
      const q = text.trim().toLowerCase();
      if (!q) return masters;
      return masters.filter(
        (m) =>
          m.profiles?.full_name?.toLowerCase().includes(q) ||
          matchesServiceText(m, q, SERVICES) ||
          m.specializations?.some((s) => s.toLowerCase().includes(q)) ||
          matchesRepairText(repairs.get(m.id), q) ||
          // По станции метро тоже: с ремонтом люди ищут «кто рядом
          // с Динамо», а не «кто лучше шьёт»
          m.metro?.toLowerCase().includes(q) ||
          m.district?.toLowerCase().includes(q),
      );
    };
    const { results, corrected: fixed } = searchWithLayoutFallback(query, match);

    /**
     * Фильтруем здесь, а не в запросе. Мастер без указанной цены остаётся
     * в выдаче при любом бюджете: «по запросу» не значит «дорого», и решать
     * за него нельзя — он назовёт сумму в смете, и тогда человек откажется
     * сам, если не подойдёт.
     */
    const budget = BUDGETS.find((b) => b.key === price);
    const byPrice = budget
      ? results.filter((m) => m.price_from == null || m.price_from <= budget.max)
      : results;

    const byRepair = onlyRepair ? byPrice.filter((m) => (repairs.get(m.id)?.length ?? 0) > 0) : byPrice;

    return { visible: sortMasters(byRepair, sort), corrected: fixed };
  }, [masters, query, sort, price, repairs, onlyRepair]);

  const activeFilters =
    [city.trim(), spec.trim(), service.trim(), price].filter(Boolean).length +
    (onlyRepair ? 1 : 0) +
    (sort !== 'rating' ? 1 : 0);

  /**
   * Сколько карточек в строке.
   *
   * В одну колонку каталог на мониторе выглядел телефоном по центру экрана:
   * одна карточка на всю ширину, вокруг пустота. Сетка заполняет страницу и
   * заодно даёт то, зачем в каталог приходят — сравнить мастеров рядом,
   * а не листать по одному.
   *
   * Порог по ширине, а не по устройству: важна ширина окна, а не то,
   * телефон это или ноутбук с узким окном.
   */
  const cols = width >= 1240 ? 3 : width >= WideScreen ? 2 : 1;
  /**
   * Телефонная карточка — плотнее.
   *
   * На 393 точках карточка выходила под 490 точек в высоту: в прокрутку
   * помещалось полторы штуки. Мастера выбирают сравнением, а сравнивать
   * полторы карточки не с чем — приходится листать и держать в памяти.
   * На мониторе места хватает, и там карточка остаётся прежней.
   */
  const dense = cols === 1;

  /**
   * На широком окне фильтры стоят слева и видны всегда.
   *
   * Шторка — приём телефона: там ей просто негде быть, кроме как поверх
   * списка. На мониторе она заставляет открывать окно, чтобы вспомнить,
   * какой город выбран, и закрывать его, чтобы посмотреть результат. Колонка
   * отвечает на оба вопроса разом: что выбрано и что из этого вышло.
   */
  const sideFilters = width >= WideScreen;

  const filterFields = (
    <FilterFields
      city={city}
      setCity={setCity}
      spec={spec}
      setSpec={setSpec}
      service={service}
      setService={setService}
      price={price}
      setPrice={setPrice}
      onlyRepair={onlyRepair}
      setOnlyRepair={setOnlyRepair}
      sort={sort}
      setSort={setSort}
      collapseExtras
    />
  );

  const reset = () => {
    setCity('');
    setSpec('');
    setService('');
    setPrice('');
    setOnlyRepair(false);
    setSort('rating');
  };

  return (
    <View style={[styles.container, styles.page, sideFilters && styles.pageWide, { paddingTop: insets.top + Space.md }]}>
      {sideFilters ? (
        <ScrollView style={styles.side} contentContainerStyle={styles.sideBody}>
          {filterFields}
          {activeFilters > 0 ? (
            <Pressable onPress={reset} style={[styles.sideReset, webHit(6)]} hitSlop={6}>
              <Text style={styles.sideResetText}>Сбросить всё</Text>
            </Pressable>
          ) : null}

          {/**
           * Подсказка на месте свернувшихся фильтров.
           *
           * Колонка стала вдвое короче — и низ её опустел, а пустая колонка
           * рядом с карточками читается как «здесь что-то не догрузилось».
           * Ставить туда ещё фильтров значило бы вернуть то, что убрали.
           *
           * Поэтому здесь то, чего человеку на самом деле не хватает в эту
           * минуту: он впервые видит список незнакомых людей и не знает, по
           * чему их сравнивать. Три строки отвечают на это раньше, чем он
           * успеет уйти. Тихо: подложкой без рамки, серым по серому — это
           * пояснение, а не ещё один элемент управления.
           */}
          <View style={styles.sideTip}>
            <Text style={styles.sideTipTitle}>Как выбрать</Text>
            <Text style={styles.sideTipItem}>
              <Text style={styles.sideTipLead}>Работы. </Text>
              Фотографии в карточке — то, что мастер шил сам.
            </Text>
            <Text style={styles.sideTipItem}>
              <Text style={styles.sideTipLead}>Срок ответа. </Text>
              Считается по прошлым заявкам, а не обещан.
            </Text>
            <Text style={styles.sideTipItem}>
              <Text style={styles.sideTipLead}>Цена. </Text>
              «От» — начальная; точную назовут после заявки, и её можно
              отклонить.
            </Text>
          </View>
        </ScrollView>
      ) : null}
      {/* В браузере системного жеста нет — обновление тянем сами
          (см. components/pull-to-refresh) */}
      <PullToRefresh onRefresh={() => search(city, spec, service)}>
      <FlatList
        {...scroll}
        // В строке с колонкой фильтров список забирает остаток ширины
        style={styles.listFlex}
        // Пустышки в конце — чтобы неполная последняя строка не растягивала
        // карточки на всю ширину (см. lib/grid)
        data={padToGrid(visible, cols)}
        keyExtractor={(item) => item.id}
        // numColumns нельзя менять на живом списке — FlatList требует
        // пересоздать его, поэтому число столбцов входит в key
        key={`cols-${cols}`}
        numColumns={cols}
        columnWrapperStyle={cols > 1 ? styles.row : undefined}
        contentContainerStyle={[styles.list, cols > 1 && styles.listGrid]}
        refreshing={loading}
        onRefresh={() => search(city, spec, service)}
        ListHeaderComponent={
          <View style={styles.header}>
            {intro}
            <Text style={styles.heading}>Мастера</Text>
            <Text style={styles.count}>
              {loading
                ? 'Ищем мастеров'
                : `${visible.length} ${plural(visible.length, 'мастер', 'мастера', 'мастеров')}`}
            </Text>

            {corrected ? (
              <Text style={styles.corrected}>Показаны результаты для «{corrected}»</Text>
            ) : null}

            {/* Карта — там, где есть кого показать. Достаточно города:
                мастер без станции и района встаёт в центре города, и в
                карточке честно сказано, что точнее он места не указал.
                Прежнее условие требовало станцию или район — и карта
                показывала троих из пяти, будто остальных не существует */}
            {Platform.OS === 'web' && visible.some((m) => m.profiles?.city) ? (
              <View style={styles.viewSwitch}>
                <Pressable
                  style={[styles.viewBtn, !onMap && styles.viewBtnActive]}
                  onPress={() => setOnMap(false)}
                >
                  <Text style={[styles.viewBtnText, !onMap && styles.viewBtnTextActive]}>
                    Списком
                  </Text>
                </Pressable>
                <Pressable
                  style={[styles.viewBtn, onMap && styles.viewBtnActive]}
                  onPress={() => setOnMap(true)}
                >
                  <Text style={[styles.viewBtnText, onMap && styles.viewBtnTextActive]}>
                    На карте
                  </Text>
                </Pressable>
              </View>
            ) : null}

            {onMap ? (
              <MastersMap masters={visible} previews={previews} onOpenMaster={onOpenMaster} />
            ) : null}

            {/* Строка поиска: задача слева, фильтры справа. Когда фильтры
                стоят колонкой слева, кнопка к ним не нужна — она открывала бы
                второй экземпляр того же самого */}
            <View style={styles.searchRow}>
              <View style={styles.searchField}>
                <Search size={17} color={P.faint} strokeWidth={1.8} />
                <TextInput
                  ref={searchRef}
                  style={[styles.searchInput, webNoOutline]}
                  placeholder="Что нужно сшить?"
                  placeholderTextColor={P.faint}
                  value={query}
                  onChangeText={setQuery}
                  returnKeyType="search"
                />
                {query ? (
                  <Pressable onPress={() => setQuery('')} hitSlop={8} style={webHit(8)}>
                    <X size={15} color={P.faint} strokeWidth={2} />
                  </Pressable>
                ) : null}
              </View>
              {sideFilters ? null : (
              <Pressable
                style={[styles.filterBtn, activeFilters > 0 && styles.filterBtnActive]}
                onPress={() => setFiltersOpen(true)}
              >
                <SlidersHorizontal
                  size={16}
                  color={activeFilters > 0 ? P.bg : P.ink}
                  strokeWidth={1.8}
                />
                <Text style={[styles.filterBtnText, activeFilters > 0 && styles.filterBtnTextActive]}>
                  Фильтры{activeFilters > 0 ? ` · ${activeFilters}` : ''}
                </Text>
              </Pressable>
              )}
            </View>

            {/* Выбранное показываем чипами — видно, что именно сужает выдачу.
                Рядом с колонкой фильтров они не нужны: выбранное и так на виду */}
            {activeFilters > 0 && !sideFilters ? (
              <View style={styles.chosenRow}>
                {city.trim() ? <Chosen label={city.trim()} onClear={() => setCity('')} /> : null}
                {spec.trim() ? <Chosen label={spec.trim()} onClear={() => setSpec('')} /> : null}
                {service.trim() ? <Chosen label={service.trim()} onClear={() => setService('')} /> : null}
                {price ? (
                  <Chosen
                    label={BUDGETS.find((b) => b.key === price)!.label}
                    onClear={() => setPrice('')}
                  />
                ) : null}
                {sort !== 'rating' ? (
                  <Chosen
                    label={SORTS.find((s) => s.key === sort)!.label}
                    onClear={() => setSort('rating')}
                  />
                ) : null}
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? (
            <CatalogSkeleton cols={cols} />
          ) : (
            <EmptyState
              icon={Search}
              title={query.trim() ? `Ничего не нашлось по «${query.trim()}»` : 'Мастера скоро появятся'}
              hint={
                activeFilters > 0 || query.trim()
                  ? 'Попробуйте другой запрос или сбросьте фильтры — покажем всех.'
                  : 'Загляните позже — каталог пополняется.'
              }
            />
          )
        }
        renderItem={({ item, index }) => {
          if (isGridGap(item)) return <View style={[styles.card, styles.cardTile, styles.gridGap]} />;
          return (
          // Карточки проявляются одна за другой: список, возникший разом,
          // читается как готовая картинка, а не как найденный только что
          // ответ. Задержку берут первые шесть — дальше человек уже скроллит.
          //
          // Метка вешается на саму карточку: обёртка вокруг неё ломает сетку —
          // плитка растягивается по колонке, а лишний слой этого не передаёт.
          <Pressable
            {...appearProps(index)}
            style={[styles.card, dense && styles.cardDense, cols > 1 && styles.cardTile]}
            onPress={() => onOpenMaster(item.id)}>
            {/* ——— работы, крупно и первыми ———
                Раньше они лежали лентой в 82 точки под именем и ценой, то
                есть подписью к тексту. Но пошив выбирают глазами: сначала
                видят вещь, потом читают, кто её сшил. Поэтому работы стоят
                наверху и большой плиткой — первая во всю высоту, две другие
                столбиком рядом. Мелкие полоски одинакового размера
                сравнивать было нечем, а по крупной работе видно руку.

                Без работ карточка остаётся текстовой — врать пустой рамкой
                хуже, чем честно показать имя и цену. */}
            {previews[item.id]?.photos.length ? (
              dense ? (
                /* НА ТЕЛЕФОНЕ — ряд одинаковых квадратов.
                   Крупная первая работа на 214 точек в высоту занимала треть
                   экрана, и в прокрутку помещалось полторы карточки. А
                   мастера всегда выбирают сравнением: полторы карточки
                   сравнить не с чем, приходится листать и держать в памяти.
                   Три равных квадрата отвечают на тот же вопрос — «как он
                   шьёт» — вдвое меньшей высотой. */
                <View style={styles.shotsDense}>
                  {/* Ряд всегда из трёх ячеек: когда работ больше, третья
                      становится счётчиком «ещё сколько-то». Четвёртая ячейка
                      сделала бы квадраты уже и мельче, а разглядывают
                      именно их */}
                  {denseShots(previews[item.id]).shown.map((url) => (
                    <ThumbImage
                      key={url}
                      url={url}
                      style={styles.shotDense}
                      alt={`Работа: ${item.profiles?.full_name ?? 'мастер'}`}
                    />
                  ))}
                  {denseShots(previews[item.id]).rest > 0 ? (
                    <View style={styles.shotMoreDense}>
                      <Text style={styles.shotMoreText}>+{denseShots(previews[item.id]).rest}</Text>
                    </View>
                  ) : null}
                </View>
              ) : (
                <View style={styles.shots}>
                  <ThumbImage
                    url={previews[item.id].photos[0]}
                    style={styles.shotBig}
                    alt={`Работа: ${item.profiles?.full_name ?? 'мастер'}`}
                  />
                  {previews[item.id].photos.length > 1 ? (
                    <View style={styles.shotCol}>
                      {previews[item.id].photos.slice(1, 3).map((url) => (
                        <ThumbImage
                          key={url}
                          url={url}
                          style={styles.shotSmall}
                          alt={`Работа: ${item.profiles?.full_name ?? 'мастер'}`}
                        />
                      ))}
                      {previews[item.id].total > previews[item.id].photos.length ? (
                        <View style={styles.shotMore}>
                          <Text style={styles.shotMoreText}>
                            +{previews[item.id].total - previews[item.id].photos.length}
                          </Text>
                        </View>
                      ) : null}
                    </View>
                  ) : null}
                </View>
              )
            ) : null}

            <View style={styles.cardHeader}>
              {item.profiles?.avatar_url ? (
                <ThumbImage
                  url={item.profiles.avatar_url}
                  alt={item.profiles.full_name ?? 'Мастер'}
                  style={[styles.avatar, dense && styles.avatarDense]}
                />
              ) : (
                <InitialsAvatar name={item.profiles?.full_name} size={dense ? 36 : 44} />
              )}
              <View style={styles.cardHeaderText}>
                <View style={styles.nameRow}>
                  <Text style={[styles.name, dense && styles.nameDense]}>
                    {item.profiles?.full_name ?? 'Мастер'}
                  </Text>
                  {/* Пауза видна сразу в списке: раньше об этом можно было
                      узнать, только открыв карточку и дочитав до «Условий» */}
                  {item.accepts_orders === false ? (
                    <Text style={styles.pausedTag}>на паузе</Text>
                  ) : null}
                </View>
                <DocumentsBadge kind={item.documents_kind} verifiedAt={item.documents_verified_at} />
                {/* Услуги тегами, а не строкой: в колонке сетки строка
                    обрезалась на первом же теге и переставала отвечать на
                    вопрос, что мастер шьёт */}
                {servicesList(item).length > 0 ? (
                  <View style={styles.tagRow}>
                    {servicesList(item)
                      .slice(0, dense ? SERVICE_TAGS - 1 : SERVICE_TAGS)
                      .map((s) => (
                        <View key={s} style={styles.tag}>
                          <Text style={styles.tagText} numberOfLines={1}>
                            {s}
                          </Text>
                        </View>
                      ))}
                    {/* На телефоне тегов на один меньше: третий почти всегда
                        переносился на свою строку и стоил высоты больше, чем
                        сообщал. Сколько их всего, счётчик говорит по-прежнему */}
                    {servicesList(item).length > (dense ? SERVICE_TAGS - 1 : SERVICE_TAGS) ? (
                      <Text style={styles.tagMore}>
                        +{servicesList(item).length - (dense ? SERVICE_TAGS - 1 : SERVICE_TAGS)}
                      </Text>
                    ) : null}
                  </View>
                ) : null}
                <VerificationBadge level={item.verification_level} />
              </View>

              {/* Отметка «на будущее». Пошив выбирают неделями, и вернуться
                  к найденному было некуда: приходилось вспоминать имя или
                  заново перебирать каталог теми же фильтрами */}
              {session ? (
                <Pressable
                  style={styles.favBtn}
                  onPress={(e) => {
                    stopPress(e);
                    handleFavorite(item.id);
                  }}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel={
                    favorites.has(item.id) ? 'Убрать из избранного' : 'В избранное'
                  }
                >
                  <Heart
                    size={19}
                    color={favorites.has(item.id) ? P.brand : P.faint}
                    fill={favorites.has(item.id) ? P.brand : 'transparent'}
                    strokeWidth={1.8}
                  />
                </Pressable>
              ) : null}
            </View>

            {/* Низ карточки: цена слева, город и рейтинг справа */}
            <View style={styles.cardFooter}>
              <View style={[styles.priceCol, dense && styles.priceColDense]}>
                <Text style={styles.price} numberOfLines={1}>
                  {item.price_from != null ? `от ${item.price_from.toLocaleString('ru-RU')} ₽` : 'Цена по запросу'}
                </Text>
                {/* Когда мастер сможет взяться — считает база по его загрузке.
                    Для человека со сроком это решающее число, а раньше его
                    было видно только в подборе */}
                {/* «Свободен сейчас» и «Ремонт и подгонка» были двумя
                    одинаковыми серыми строчками под ценой — три разных
                    сообщения одним голосом. Теперь у каждого свой тихий цвет:
                    зелёный отвечает «можно начинать», сливовый — «здесь ещё
                    и чинят» */}
                {!dense && queueLabel(item) ? (
                  <View style={styles.factFree}>
                    <Text style={styles.factFreeText}>{queueLabel(item)}</Text>
                  </View>
                ) : null}
                {!dense && repairs.has(item.id) ? (
                  <View style={styles.factRepair}>
                    <Text style={styles.factRepairText}>Ремонт и подгонка</Text>
                  </View>
                ) : null}
              </View>
              {/* Город текстом, оценка звёздами: в длинном списке рейтинг ищут
                  взглядом, а не чтением — пять одинаковых чисел «4,0 / 3,7 /
                  5,0» приходилось сравнивать в уме. Число отзывов в списке
                  прячем, оно есть на странице мастера: строка не влезает. */}
              <View style={styles.metaRow}>
                {item.profiles?.city ? (
                  <Text style={styles.meta}>
                    {item.profiles.city}
                    {item.metro ? ` · м. ${item.metro}` : item.district ? ` · ${item.district}` : ''}
                  </Text>
                ) : null}
                {/* Срок ответа рядом с оценкой: выбирая мастера, человек
                    сравнивает не только «хорошо шьёт», но и «ответит ли
                    вообще». Считается по фактам, мастер на это число не
                    влияет. */}
                {formatResponseShort(item.response_minutes, item.answered_orders) ? (
                  <View style={styles.responseTag}>
                    <Timer size={11} color={P.muted} strokeWidth={2} />
                    <Text style={styles.responseText}>
                      {formatResponseShort(item.response_minutes, item.answered_orders)}
                    </Text>
                  </View>
                ) : null}
                <Rating value={item.rating} count={item.reviews_count} size={12} showCount={false} />
              </View>
            </View>

            {/* НА ТЕЛЕФОНЕ факты о мастере — своей строкой во всю ширину.
                В столбце под ценой им доставалась половина карточки, и каждый
                переносился на две строки: «Свободен сейчас · 1 заказ» плюс
                «Ремонт и подгонка» съедали высоты больше, чем весь ряд работ.
                Во всю ширину они встают в одну строку, и ни одного факта при
                этом не убрано. */}
            {dense && (queueLabel(item) || repairs.has(item.id)) ? (
              <View style={styles.factRow}>
                {queueLabel(item) ? (
                  <View style={styles.factFree}>
                    <Text style={styles.factFreeText} numberOfLines={1}>{queueLabel(item)}</Text>
                  </View>
                ) : null}
                {repairs.has(item.id) ? (
                  <View style={styles.factRepair}>
                    <Text style={styles.factRepairText} numberOfLines={1}>Ремонт и подгонка</Text>
                  </View>
                ) : null}
              </View>
            ) : null}
          </Pressable>
          );
        }}
      />
      </PullToRefresh>

      <FiltersSheet
        open={filtersOpen}
        onClose={() => setFiltersOpen(false)}
        city={city}
        setCity={setCity}
        spec={spec}
        setSpec={setSpec}
        service={service}
        setService={setService}
        price={price}
        setPrice={setPrice}
        onlyRepair={onlyRepair}
        setOnlyRepair={setOnlyRepair}
        sort={sort}
        setSort={setSort}
        onReset={reset}
      />
    </View>
  );
}

/**
 * Совпал ли запрос с ремонтом этого мастера.
 *
 * Две проверки, и вторая не очевидна. Первая — по названиям работ из его
 * прайса: «подшив», «молния», «ушить». Вторая — по подписи «Ремонт и
 * подгонка», которая стоит в карточке: человек набирает то, что видит
 * глазами, а такой строки нет ни в одном прайсе, и поиск по ней не находил
 * никого. Короткие обрывки («и», «по») отсекаем — иначе под подпись
 * подходит половина запросов.
 */
const REPAIR_LABEL = 'ремонт и подгонка';

function matchesRepairText(titles: string[] | undefined, q: string): boolean {
  if (!titles?.length) return false;
  if (q.length >= 3 && REPAIR_LABEL.includes(q)) return true;
  return titles.some((t) => t.toLowerCase().includes(q));
}

// Чип выбранного фильтра со сбросом
function Chosen({ label, onClear }: { label: string; onClear: () => void }) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable style={styles.chosen} onPress={onClear}>
      <Text style={styles.chosenText}>{label}</Text>
      <X size={12} color={P.onFill} strokeWidth={2.5} />
    </Pressable>
  );
}

// Все фильтры в одном окне: на экране остаётся поиск и одна кнопка,
// а не четыре разнородных поля, вываленных поверх списка.
function FiltersSheet({
  open,
  onClose,
  city,
  setCity,
  spec,
  setSpec,
  service,
  setService,
  price,
  setPrice,
  onlyRepair,
  setOnlyRepair,
  sort,
  setSort,
  onReset,
}: {
  open: boolean;
  onClose: () => void;
  city: string;
  setCity: (v: string) => void;
  spec: string;
  setSpec: (v: string) => void;
  service: string;
  setService: (v: string) => void;
  price: string;
  setPrice: (v: string) => void;
  onlyRepair: boolean;
  setOnlyRepair: (v: boolean) => void;
  sort: SortKey;
  setSort: (v: SortKey) => void;
  onReset: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Modal visible={open} transparent animationType="fade" onRequestClose={onClose}>
      {/*
        Затемнение — ОТДЕЛЬНЫЙ слой под шторкой, а не её родитель.

        Раньше шторка лежала внутри нажимаемого затемнения, чтобы тап по ней
        не закрывал окно. На телефоне это ломало прокрутку: палец, опущенный
        на список фильтров, доставался системе жестов, а не прокрутке.
        Попытка отобрать жест через `onStartShouldSetResponder` сделала хуже —
        такой блок в браузере получает `touch-action: none`, и прокрутка
        пальцем внутри него отключается совсем.

        Теперь вложенности нет: закрывает окно нижний слой, шторка лежит
        поверх него и до него не достаёт. Прокруткой внутри занимается сам
        браузер, как на обычной странице, — и это единственный способ,
        который на телефоне работает всегда.
      */}
      {/* `box-none`: сам слой нажатий не принимает, а его дети — принимают.
          Окно снаружи помечено «сквозным для нажатий», и обычный блок внутри
          унаследовал бы это на всю шторку — кнопки перестали бы работать. */}
      <View style={styles.overlay} pointerEvents="box-none">
        <Pressable style={styles.backdrop} onPress={onClose} />
        <View style={styles.sheet}>
          <View style={styles.sheetHead}>
            <Text style={styles.sheetTitle}>Фильтры</Text>
            <Pressable onPress={onClose} hitSlop={8} style={webHit(8)}>
              <X size={18} color={P.ink} strokeWidth={2} />
            </Pressable>
          </View>

          <ScrollView style={styles.sheetScroll} contentContainerStyle={styles.sheetBody}>
            <FilterFields
              city={city}
              setCity={setCity}
              spec={spec}
              setSpec={setSpec}
              service={service}
              setService={setService}
              price={price}
              setPrice={setPrice}
              onlyRepair={onlyRepair}
              setOnlyRepair={setOnlyRepair}
              sort={sort}
              setSort={setSort}
            />
          </ScrollView>

          <View style={styles.sheetActions}>
            <Pressable style={styles.resetBtn} onPress={onReset}>
              <Text style={styles.resetText}>Сбросить</Text>
            </Pressable>
            <Pressable style={styles.applyBtn} onPress={onClose}>
              <Text style={styles.applyText}>Показать</Text>
            </Pressable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

/**
 * Поля фильтров — одни и те же в шторке на телефоне и в боковой колонке
 * на вебе. Копия развела бы их за неделю: добавили бы фильтр в одном месте
 * и забыли в другом, как это уже было с карточкой заказа у двух ролей.
 */
function FilterFields({
  city,
  setCity,
  spec,
  setSpec,
  service,
  setService,
  price,
  setPrice,
  onlyRepair,
  setOnlyRepair,
  sort,
  setSort,
  collapseExtras,
}: {
  city: string;
  setCity: (v: string) => void;
  spec: string;
  setSpec: (v: string) => void;
  service: string;
  setService: (v: string) => void;
  price: string;
  setPrice: (v: string) => void;
  onlyRepair: boolean;
  setOnlyRepair: (v: boolean) => void;
  sort: SortKey;
  setSort: (v: SortKey) => void;
  /**
   * Прятать ли всё, кроме города и «что шьют».
   *
   * В боковой колонке — да. Фильтров пятнадцать, а выбор человек делает по
   * двум: где и что. Остальные — «для кого», «ремонт», «бюджет»,
   * «сортировка» — нужны единицам, но занимают три четверти колонки и
   * заставляют каждого проглядывать их глазами, прежде чем дойти до
   * карточек. В шторке на телефоне прячем наоборот: туда человек заходит
   * специально ради фильтров, там всё сразу.
   */
  collapseExtras?: boolean;
}) {
  const styles = useStyles();
  const { P: P2 } = useTheme();
  const [extrasOpen, setExtrasOpen] = useState(false);

  // Сколько выбрано среди спрятанного — чтобы человек не потерял свой же
  // фильтр за строкой «Ещё фильтры»
  const hiddenActive =
    (spec ? 1 : 0) + (onlyRepair ? 1 : 0) + (price ? 1 : 0) + (sort !== 'rating' ? 1 : 0);
  /**
   * Услуг больше сорока. Полным списком они занимают три экрана прокрутки —
   * в шторке это терпимо, в колонке шириной 230 превращается в ленту без
   * конца, и остальные фильтры уезжают за край. Показываем первые, а
   * выбранная услуга всегда среди них, даже если она сорок вторая.
   */
  const [allServices, setAllServices] = useState(false);
  const shownServices = allServices
    ? SERVICES
    : [...new Set([...(service ? [service] : []), ...SERVICES.slice(0, SERVICES_SHOWN)])];

  return (
    <>
      <Text style={styles.label}>Город</Text>
      <CityPicker value={city} onChange={setCity} placeholder="Любой город" />

      <Text style={[styles.label, styles.labelSpaced]}>Что шьют</Text>
      <View style={styles.optionsWrap}>
        {shownServices.map((s) => (
          <Option
            key={s}
            label={s}
            active={service === s}
            onPress={() => setService(service === s ? '' : s)}
          />
        ))}
      </View>
      {SERVICES.length > SERVICES_SHOWN ? (
        <Pressable onPress={() => setAllServices((v) => !v)} hitSlop={6} style={[styles.moreLink, webHit(6)]}>
          <Text style={styles.moreLinkText}>
            {allServices ? 'Свернуть' : `Ещё ${SERVICES.length - SERVICES_SHOWN}`}
          </Text>
        </Pressable>
      ) : null}

      {/* Дальше — то, что решает не каждый. В колонке прячем за строкой
          «Ещё фильтры»: с числом выбранного, чтобы спрятанное не потерялось */}
      {collapseExtras ? (
        <Pressable
          style={({ pressed }) => [styles.extrasBtn, pressed && styles.extrasBtnPressed]}
          onPress={() => setExtrasOpen((v) => !v)}
        >
          <SlidersHorizontal size={15} color={P2.muted} strokeWidth={1.8} />
          <Text style={styles.extrasBtnText}>
            {extrasOpen ? 'Свернуть фильтры' : 'Ещё фильтры'}
          </Text>
          {!extrasOpen && hiddenActive > 0 ? (
            <View style={styles.extrasCount}>
              <Text style={styles.extrasCountText}>{hiddenActive}</Text>
            </View>
          ) : null}
          <ChevronDown
            size={15}
            color={P2.faint}
            strokeWidth={2}
            style={extrasOpen ? styles.extrasChevronOpen : undefined}
          />
        </Pressable>
      ) : null}

      {collapseExtras && !extrasOpen ? null : (
        <>
      <Text style={[styles.label, styles.labelSpaced]}>Для кого шьют</Text>
      <View style={styles.optionsWrap}>
        {SPECIALIZATIONS.map((sp) => (
          <Option key={sp} label={sp} active={spec === sp} onPress={() => setSpec(spec === sp ? '' : sp)} />
        ))}
      </View>

      <Text style={[styles.label, styles.labelSpaced]}>Ремонт и подгонка</Text>
      <View style={styles.optionsWrap}>
        <Option
          label="Чинят и подгоняют"
          active={onlyRepair}
          onPress={() => setOnlyRepair(!onlyRepair)}
        />
      </View>
      <Text style={styles.filterHint}>
        У этих мастеров есть прайс: подшив, молнии, ушивка по фигуре.
      </Text>

      <Text style={[styles.label, styles.labelSpaced]}>Бюджет</Text>
      <View style={styles.optionsWrap}>
        {BUDGETS.map((b) => (
          <Option
            key={b.key}
            label={b.label}
            active={price === b.key}
            onPress={() => setPrice(price === b.key ? '' : b.key)}
          />
        ))}
      </View>
      <Text style={styles.filterHint}>
        Показываем мастеров, у которых пошив начинается не дороже выбранной суммы.
      </Text>

      <Text style={[styles.label, styles.labelSpaced]}>Сортировка</Text>
      <View style={styles.optionsWrap}>
        {SORTS.map((s) => (
          <Option key={s.key} label={s.label} active={sort === s.key} onPress={() => setSort(s.key)} />
        ))}
      </View>
        </>
      )}
    </>
  );
}

function Option({ label, active, onPress }: { label: string; active: boolean; onPress: () => void }) {
  const styles = useStyles();

  return (
    <Pressable style={[styles.option, active && styles.optionActive]} onPress={onPress}>
      <Text style={[styles.optionText, active && styles.optionTextActive]}>{label}</Text>
    </Pressable>
  );
}

// «1 мастер / 2 мастера / 5 мастеров» — без этого счётчик выглядит машинным
/**
 * Каталог на время загрузки.
 *
 * Шесть заготовок вместо крутилки: видно, что список сейчас будет, какой
 * он формы и сколько в нём примерно карточек. Крутилка на пустом экране
 * этого не сообщает — человек несколько секунд смотрит в пустоту и не
 * знает, ищет система или уже ничего не нашла.
 */
function CatalogSkeleton({ cols }: { cols: number }) {
  const styles = useStyles();

  return (
    <View style={cols > 1 ? styles.skeletonGrid : undefined}>
      {Array.from({ length: 6 }).map((_, i) => (
        <View
          key={i}
          style={[styles.card, cols > 1 && styles.cardTile, cols > 1 && { width: `${100 / cols}%` }]}
        >
          <View style={styles.cardHeader}>
            <Skeleton height={56} width={56} radius={28} />
            <View style={styles.cardHeaderText}>
              <Skeleton height={15} width="60%" />
              <Skeleton height={12} width="85%" style={styles.skeletonGap} />
            </View>
          </View>
          <Skeleton height={12} width="45%" />
        </View>
      ))}
    </View>
  );
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * Фон страницы обычный.
   *
   * Была попытка сделать его песочным, чтобы белые карточки отделялись от
   * страницы. На деле песок под целым экраном каталога читается не как
   * «другая зона», а как чужой фон: он работает на небольшом блоке (витрина,
   * деньги на главной), но во весь экран становится грязноватой заливкой и
   * ещё и спорит с фотографиями одежды, ради которых сюда и приходят.
   * Карточки отделяет то, чем и должно, — рамка и воздух между ними.
   */
  container: { flex: 1, paddingHorizontal: Space.lg, backgroundColor: P.bg },
  page: { flexDirection: 'column' },
  // Колонка фильтров и список рядом — только на широком окне
  pageWide: { flexDirection: 'row', gap: Space.xl, justifyContent: 'center' },
  side: { width: 248, flexGrow: 0, flexShrink: 0 },
  listFlex: { flex: 1 },
  /**
   * Справа — место для полосы прокрутки.
   *
   * Колонка фильтров прокручивается, и в браузере полоса рисуется по её
   * правому краю. Содержимое доходило до этого края вплотную (мерил: между
   * правой рамкой поля города и полосой оставалось 0,3 точки), и крестик
   * «очистить город» упирался прямо в неё — выглядел обрезанным и почти не
   * читался. Полосе нужно своё место, а не место поля.
   */
  sideBody: {
    paddingTop: Space.xxl + Space.lg,
    paddingBottom: Space.xl,
    paddingRight: Space.md,
    gap: Space.sm,
  },
  filterHint: { ...T.meta, fontSize: 11.5, lineHeight: 16, marginTop: Space.sm - 2 },

  // ——— «Ещё фильтры» ———
  // Строка, а не кнопка с заливкой: это не действие над мастерами, а способ
  // развернуть то, что и так лежит рядом
  extrasBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    marginTop: Space.md,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  extrasBtnPressed: { backgroundColor: P.bgSoft },
  extrasBtnText: { ...T.meta, fontSize: 13, color: P.ink, flex: 1 },
  extrasCount: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    paddingHorizontal: 5,
    backgroundColor: P.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  extrasCountText: { ...T.meta, fontSize: 11, color: P.onFill, fontFamily: FontFamily.medium },
  extrasChevronOpen: { transform: [{ rotate: '180deg' }] },

  // ——— подсказка под фильтрами ———
  sideTip: {
    marginTop: Space.xxl,
    padding: Space.md + 2,
    borderRadius: Radius.md,
    backgroundColor: P.atelierPaper,
    gap: Space.sm - 2,
  },
  sideTipTitle: { ...T.label, marginBottom: 2 },
  sideTipItem: { ...T.meta, fontSize: 12, lineHeight: 17, color: P.muted },
  sideTipLead: { color: P.ink, fontFamily: FontFamily.medium },

  // ——— список или карта ———
  // Два чипа, как сегменты в заказах: это состояние, поэтому заливка чёрная,
  // а не бордовая — бордо на экране принадлежит действиям
  viewSwitch: { flexDirection: 'row', gap: Space.sm, marginTop: Space.md },
  viewBtn: {
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  viewBtnActive: { backgroundColor: P.fill, borderColor: P.fill },
  viewBtnText: { ...T.meta, fontSize: 13.5, color: P.muted },
  viewBtnTextActive: { color: P.onFill, fontFamily: FontFamily.medium },
  moreLink: { marginTop: Space.sm - 2, alignSelf: 'flex-start' },
  moreLinkText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
  sideReset: { marginTop: Space.lg },
  sideResetText: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium, textDecorationLine: 'underline' },
  list: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingBottom: Space.xl,
    // Карточки-плитки разделяет воздух, а не линия: с работами внутри
    // карточка стала блоком, и линия между двумя блоками читается как
    // граница внутри одного
    gap: Space.md,
  },
  // Сетка шире текстовой колонки: карточка — не абзац, читаемость её не держит
  listGrid: { maxWidth: GridWidth },
  row: { gap: Space.lg },
  /**
   * Пустое место в последней строке сетки — та же плитка, только невидимая.
   *
   * Заглушку нельзя рисовать простым <View style={{flex:1}}>: при flexBasis 0
   * внутренние отступы и рамка прибавляются СВЕРХУ доли свободного места,
   * поэтому карточка с отступами выходила на 11 точек шире пустого места
   * рядом. Совпадение размеров тут держится не подбором чисел, а тем, что
   * коробка буквально одна и та же.
   */
  // Добивка ряда сетки: место занято, а карточки нет. С тех пор как у
  // карточки появилась заливка, прозрачной должна быть и она — иначе в
  // конце списка стоят две пустые белые плитки
  gridGap: { borderColor: 'transparent', backgroundColor: 'transparent' },

  header: { marginBottom: Space.sm },
  heading: {
    ...T.h1,
    ...(Platform.OS === 'web' && {
      fontFamily: FontFamily.atelierDisplay,
      fontWeight: '600',
      fontSize: 38,
      lineHeight: 42,
    }),
  },
  corrected: { ...T.meta, fontSize: 13, color: P.muted, marginTop: Space.xs },
  count: { ...T.meta, marginTop: Space.xs },

  // Поиск с фильтрами не тянем во всю страницу: строка ввода длиной в монитор
  // выглядит как ошибка вёрстки, а печатают в неё два слова
  searchRow: { flexDirection: 'row', gap: Space.sm, marginTop: Space.lg, maxWidth: 720 },
  searchField: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    height: ControlHeight,
    paddingHorizontal: Space.lg - 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    backgroundColor: P.surface,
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
    paddingVertical: 0,
  },
  filterBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm - 2,
    height: ControlHeight,
    paddingHorizontal: Space.lg - 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  // Есть выбранные фильтры — кнопка чёрная: это состояние, а не действие
  filterBtnActive: { backgroundColor: P.fill, borderColor: P.fill },
  filterBtnText: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.medium },
  filterBtnTextActive: { color: P.onFill },

  chosenRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm - 2, marginTop: Space.md },
  chosen: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm - 2,
    backgroundColor: P.fill,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.md,
    paddingVertical: Space.xs + 2,
  },
  chosenText: { ...T.meta, fontSize: 12.5, color: P.onFill, fontFamily: FontFamily.medium },

  /**
   * Карточка мастера — плитка в рамке и в один столбец тоже.
   *
   * Раньше на телефоне карточки разделяла волосяная линия, и это было верно,
   * пока карточка была строкой текста. С тремя работами внутри она стала
   * блоком: линия между двумя блоками читается как граница внутри одного,
   * а не между ними.
   */
  /**
   * Карточка на песочной странице — белая, с полями пошире.
   *
   * Прежде она была белой на белом, и держала её одна волосяная линия:
   * список читался как таблица без границ. Песок под карточками — тот же
   * приём, что на витрине и в блоке денег: это не новый цвет, а разделение
   * зон светлотой, которое в системе уже есть.
   */
  card: {
    padding: Space.lg - 2,
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
  },
  /**
   * Телефонная карточка теснее монитора — но только на отступах и кегле,
   * не на содержимом: из карточки не убрано ни одного факта.
   *
   * Каждая сэкономленная здесь точка — это доля ещё одной карточки в
   * прокрутке, а мастера выбирают сравнением.
   */
  cardDense: { padding: Space.md, gap: Space.sm + 2 },
  nameDense: { fontSize: 17 },
  avatarDense: { width: 36, height: 36, borderRadius: 18 },
  /**
   * Доля ширины в сетке. `flex: 1` — чтобы столбцы были равной ширины,
   * `justifyContent` — чтобы низ карточек в строке стоял на одной линии.
   */
  cardTile: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    // Без minWidth столбцы расходятся: внутри карточки есть строка в одну
    // строчку (numberOfLines={1}), её ширина по содержимому не даёт слоту
    // сжаться до своей доли — и карточки с длинным перечнем услуг
    // отбирают место у соседей
    minWidth: 0,
    justifyContent: 'space-between',
  },
  // Портрет держится верха, а не середины: рядом с ним имя крупное, и
  // выровненный по центру он съезжал к тегам, отрываясь от имени
  cardHeader: { flexDirection: 'row', gap: Space.md, alignItems: 'flex-start' },
  cardHeaderText: { flex: 1, gap: 3 },
  // Заготовки каталога: та же сетка и те же отступы, что у карточек
  skeletonGrid: { flexDirection: 'row', flexWrap: 'wrap' },
  skeletonGap: { marginTop: Space.sm },

  // Портрет меньше прежнего: теперь мастера представляют его работы, а
  // не он сам, и лицо в 56 точек спорило с ними за внимание
  avatar: { width: 44, height: 44, borderRadius: 22, backgroundColor: P.lineSoft },
  avatarEmpty: { borderWidth: 1, borderColor: P.line },
  /**
   * Имя крупнее, чем было.
   *
   * На карточке всё было набрано в один вес: имя 17, услуги 13, цена 15,
   * город 13 — и глазу не за что зацепиться, список читался серой лентой.
   * Имя — то, что человек запоминает и ищет глазами, поэтому оно
   * отрывается от остального: 20 против 13 у подписей.
   */
  name: { ...T.h2, fontSize: 20 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, flexWrap: 'wrap' },
  // Пометка тихая: это состояние мастера, а не предупреждение об опасности
  pausedTag: {
    ...T.meta,
    fontSize: 11,
    color: P.muted,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.sm,
    paddingVertical: 1,
  },
  spec: { ...T.meta, color: P.ink2 },
  cardFooter: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Space.md },
  // Город и звёзды справа: переносятся на вторую строку, если экран узкий
  metaRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'flex-end',
    flexWrap: 'wrap',
    gap: Space.sm,
    flexShrink: 1,
  },
  // Пометка тихая: это факт о мастере, а не его достоинство
  responseTag: { flexDirection: 'row', alignItems: 'center', gap: Space.xs },
  responseText: { ...T.meta, fontSize: 13, color: P.muted },
  price: T.price,
  priceCol: { gap: 1, flexShrink: 1 },
  // Факты в одну строку: переносить их некуда и незачем, они короткие
  factRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, alignItems: 'center' },
  // Цена не переносится: столбец без фактов сжимался до ширины слова, и
  // «от 3 000 ₽» разваливалось на три строки
  priceColDense: { flexShrink: 0 },
  // Сердечко ловило нажатие своими 27×21 точками, а hitSlop в браузере не
  // работает. Поля 10 с отрицательными отступами: сердце стоит там же, где
  // было (слева 8, сверху 2), а область нажатия — около 45 точек
  favBtn: { padding: 10, marginTop: -8, marginLeft: -2, marginRight: -10, marginBottom: -10 },

  // ——— услуги тегами ———
  tagRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.xs + 2, marginTop: 3 },
  tag: {
    maxWidth: '100%',
    flexShrink: 1,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: 3,
  },
  tagText: { ...T.meta, fontSize: 13, color: P.ink2, flexShrink: 1 },
  tagMore: { ...T.meta, fontSize: 13, alignSelf: 'center' },
  freeFrom: { ...T.meta, fontSize: 13 },
  factFree: {
    alignSelf: 'flex-start',
    borderRadius: Radius.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: 3,
    backgroundColor: P.accentGreenBg,
  },
  factFreeText: { ...T.meta, fontSize: 12.5, color: P.accentGreen, fontFamily: FontFamily.medium },
  factRepair: {
    alignSelf: 'flex-start',
    borderRadius: Radius.sm,
    paddingHorizontal: Space.sm,
    paddingVertical: 3,
    backgroundColor: P.accentPlumBg,
  },
  factRepairText: { ...T.meta, fontSize: 12.5, color: P.accentPlum, fontFamily: FontFamily.medium },
  // Не чип и не бейдж: это дополнение к цене, а не отдельное свойство
  repairTag: { ...T.meta, fontSize: 13, color: P.ink2 },

  // ——— три работы ———
  // Одинаковые квадраты в ряд: разная высота превратила бы ряд в коллаж,
  // а это перечень, а не композиция
  /**
   * Работы наверху карточки: одна большая и две поменьше столбиком.
   *
   * Высота 214 — не круглое число ради круглого: при ширине карточки от
   * 330 до 420 большая плитка выходит близкой к 3:4, то есть к тому, как
   * фотографируют одежду. Ряд одинаковых полосок такого не давал: вещь в
   * 82 точки высотой узнаётся, а рассмотреть её нельзя.
   */
  shots: { flexDirection: 'row', gap: 6, height: 214 },
  // Три квадрата в ряд: высота считается от ширины колонки, aspectRatio 1
  shotsDense: { flexDirection: 'row', gap: 6 },
  shotDense: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
    aspectRatio: 1,
    borderRadius: Radius.md,
    backgroundColor: P.lineSoft,
  },
  shotMoreDense: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    minWidth: 0,
    aspectRatio: 1,
    borderRadius: Radius.md,
    backgroundColor: P.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shotBig: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  shotCol: { width: 96, flexGrow: 0, flexShrink: 0, gap: 6 },
  shotSmall: { flexGrow: 1, flexShrink: 1, flexBasis: 0, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  shotMore: {
    flexGrow: 1,
    flexShrink: 1,
    flexBasis: 0,
    borderRadius: Radius.lg,
    backgroundColor: P.lineSoft,
    alignItems: 'center',
    justifyContent: 'center',
  },
  shotMoreText: { ...T.meta, fontSize: 13, color: P.muted, fontFamily: FontFamily.medium },
  meta: { ...T.meta, textAlign: 'right', flexShrink: 1 },
  loader: { marginTop: Space.xxl + Space.sm },

  // ——— окно фильтров ———
  overlay: {
    flex: 1,
    alignItems: 'center',
    justifyContent: 'center',
    padding: Space.xl,
  },
  // Затемнение занимает весь экран и лежит ПОД шторкой — см. пояснение у разметки
  backdrop: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.35)',
  },
  sheet: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '85%',
    backgroundColor: P.surface,
    borderRadius: Radius.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    overflow: 'hidden',
  },
  sheetHead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Space.xl,
    paddingVertical: Space.lg,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
  },
  sheetTitle: { ...T.h2, fontSize: 18 },
  /**
   * Прокрутка внутри шторки должна уметь сжиматься.
   *
   * У шторки задан потолок высоты (85% экрана), а список фильтров длиннее.
   * Без `flexShrink` прокрутка берёт высоту по содержимому и распирает
   * шторку изнутри: нижние фильтры и полоса кнопок оказываются за краем
   * экрана, а прокрутка не доезжает до конца.
   */
  sheetScroll: {
    flexShrink: 1,
    /**
     * Прокрутка не уходит на страницу под шторкой.
     *
     * Позади шторки лежит длинный список мастеров, и он остаётся
     * прокручиваемым. На телефоне палец, доехавший до конца фильтров,
     * продолжал двигать эту страницу — под затемнением, где её не видно.
     * Со стороны это выглядит так, будто фильтры не прокручиваются вовсе:
     * список стоит, а экран под ним едет.
     *
     * `contain` — правило самого браузера: прокрутка кончается там же, где
     * кончается шторка. В сборке под телефон свойство просто игнорируется.
     */
    overscrollBehavior: 'contain',
  } as ViewStyle,
  sheetBody: { padding: Space.xl },
  label: T.label,
  labelSpaced: { marginTop: Space.xl },
  optionsWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.sm },
  /**
   * Чип фильтра. `flexShrink` и `maxWidth` обязательны: без них чип с длинным
   * названием («Верхняя одежда (пальто/куртки)») держит ширину по тексту и
   * вылезает за колонку фильтров — в шторке этого не было видно, потому что
   * там строка почти во весь экран.
   *
   * Скругление у чипа в две строки берём не pill: капсула высотой в две
   * строки читается как овальное пятно, а не как кнопка.
   */
  option: {
    flexShrink: 1,
    maxWidth: '100%',
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  optionActive: { backgroundColor: P.fill, borderColor: P.fill },
  optionText: { ...T.meta, fontSize: 13.5, color: P.muted, flexShrink: 1 },
  optionTextActive: { color: P.onFill, fontFamily: FontFamily.medium },
  sheetActions: {
    flexDirection: 'row',
    gap: Space.sm,
    padding: Space.lg,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  resetBtn: {
    flex: 1,
    height: ControlHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  resetText: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  applyBtn: {
    flex: 2,
    height: ControlHeight,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  applyText: { ...T.meta, fontSize: 14, color: P.onBrand, fontFamily: FontFamily.semibold },
}));
