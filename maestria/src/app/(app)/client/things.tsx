import { Image } from 'expo-image';
import { useFocusEffect, useRouter } from 'expo-router';
import { RotateCcw, Share2, Shirt } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  Share,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { SectionTitle } from '@/components/section-title';
import { appearProps } from '@/components/motion';
import { PhotoViewer } from '@/components/photo-viewer';
import { useScreenFrame } from '@/components/screen-width';
import { TilesSkeleton } from '@/components/skeletons';
import { ContentWidth, ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { MEASUREMENT_FIELDS } from '@/features/measurements/types';
import { getMyOrders } from '@/features/orders/orders';
import { getStagesFor } from '@/features/orders/stages';
import { getPassportsForOrders, passportUrl, type ItemPassport } from '@/features/orders/passport';
import { PassportQr } from '@/features/orders/PassportQr';
import { buildThings, type Thing } from '@/features/orders/things';
import { getMyReviews } from '@/features/reviews/reviews';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { useResolvedPhotos } from '@/hooks/use-resolved-photos';
import { ProfileShell } from '@/features/profile/ProfileShell';

/**
 * «Мои вещи» — гардероб, а не архив заказов.
 *
 * Заказ живёт, пока идёт работа, и после сдачи уезжает в архив. Вещь
 * остаётся с человеком годами, и смотрят на неё иначе: не читают строки, а
 * узнают глазами. Поэтому стопка карточек с текстом заменена сеткой обложек
 * — экран должен выглядеть как шкаф, где вещь находят по виду.
 *
 * Подробности — состав, уход, код на бирку — раскрываются под сеткой у той
 * вещи, которую выбрали. Так на экране одновременно и весь гардероб, и одна
 * вещь целиком: уходить со страницы, чтобы прочитать состав ткани, не нужно.
 */
/**
 * Экран личного кабинета: на широком окне рядом стоит колонка
 * разделов, на телефоне — только сам экран (см. ProfileShell).
 */
export default function ClientThingsScreen() {
  return (
    <ProfileShell>
      <ClientThingsScreenBody />
    </ProfileShell>
  );
}

function ClientThingsScreenBody() {
  const styles = useStyles();

  const { session } = useAuth();
  const { width } = useWindowDimensions();

  const [things, setThings] = useState<Thing[]>([]);
  const [loading, setLoading] = useState(true);
  const [openPhoto, setOpenPhoto] = useState<string | null>(null);
  const [passports, setPassports] = useState<Record<string, ItemPassport>>({});
  const [year, setYear] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  /** Измеренная ширина сетки: от неё считаются колонки */
  const [measured, setMeasured] = useState(0);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const uid = session.user.id;

      getMyOrders(uid).then(async (orders) => {
        const done = orders.filter((o) => o.status === 'completed');
        // Этапы и отзывы тянем только по завершённым: остальные в эту
        // историю всё равно не попадут
        const [reviews, stages, passes] = await Promise.all([
          getMyReviews(uid),
          getStagesFor(done.map((o) => o.id)),
          getPassportsForOrders(done.map((o) => o.id)),
        ]);
        setThings(buildThings(orders, reviews, stages));
        setPassports(passes);
        setLoading(false);
      });
    }, [session]),
  );

  /**
   * Ширина плитки считается числом, а не долей.
   *
   * Проценты вместе с промежутком между колонками дают переполнение: три
   * плитки по 33% плюс два зазора шире строки, и последняя уезжает вниз.
   *
   * Числом её даёт сама сетка через onLayout, а не ширина окна. Окно шире
   * колонки (у экрана есть поля и потолок ширины), и считать от него значило
   * бы повторять раскладку страницы второй раз — а при изменении размера
   * окна ещё и полагаться на то, что пересчёт дойдёт до нас вовремя. До
   * первого измерения берём прикидку по окну: это ровно один кадр, и без
   * неё плитки на нём схлопнулись бы в нули.
   */
  const guess = Math.min(width, ContentWidth + Space.lg * 2) - Space.lg * 2;
  const gridWidth = measured || guess;
  const wide = gridWidth >= 560;
  const shellWide = width >= WideScreen;
  useScreenFrame([styles.page, shellWide && styles.pageWide]);

  /**
   * Столбцов столько, сколько вещей.
   *
   * Сетка была жёсткой: два столбца на телефоне, три на мониторе. У человека
   * с одной сшитой вещью — а таких большинство, вещи копятся годами — она
   * занимала половину строки, и рядом зияла пустота. Это тот же случай, что
   * с заказами на главной мастера: подача должна зависеть от того, сколько
   * есть, а не от того, сколько поместится. Одна вещь — одна во всю ширину,
   * и её видно как вещь, а не как марку в альбоме.
   */
  const columns = Math.min(wide ? 3 : 2, Math.max(1, things.length));
  const gap = wide ? Space.lg : 14;
  const tileWidth = Math.floor((gridWidth - gap * (columns - 1)) / columns);

  const years = [...new Set(things.map((t) => new Date(t.finishedAt).getFullYear()))].sort(
    (a, b) => b - a,
  );
  const visible = year == null ? things : things.filter((t) => new Date(t.finishedAt).getFullYear() === year);

  // Выбранной по умолчанию считаем первую вещь: пустое место под сеткой не
  // объясняет, что там бывает, а раскрытая бирка объясняет сама
  const selected = visible.find((t) => t.orderId === selectedId) ?? visible[0] ?? null;

  // Обложки лежат в закрытом бакете — ссылки надо подписать. Подписываем
  // все разом одним хуком: по хуку на плитку React не разрешает
  const covers = useResolvedPhotos(visible.map((t) => t.cover ?? ''));

  if (loading) {
    return (
      <>
        <SectionTitle title="Мои вещи" />
        {/* Заготовка повторяет сетку вещей — те же колонки и та же
            пропорция плитки, чтобы страница не прыгнула, когда данные
            приедут */}
        <ScrollView contentContainerStyle={[styles.page, shellWide && styles.pageWide]}>
          <TilesSkeleton cols={columns} ratio={3 / 4} />
        </ScrollView>
      </>
    );
  }

  return (
    <>
      <ScrollView contentContainerStyle={[styles.page, shellWide && styles.pageWide]}>
        {/* Заголовок раздела внутри прокрутки, а не над ней: колонка
            страницы уже с полями, и заголовок обязан стоять на той же
            вертикали, что и вещи под ним */}
        <SectionTitle title="Мои вещи" />

        {things.length === 0 ? (
          <EmptyState
            icon={Shirt}
            title="Здесь появятся ваши вещи"
            hint="Когда мастер сдаст заказ, вещь останется здесь — с фотографиями, мерками и мастером, который её сшил."
          />
        ) : (
          <>
            {/* Своего заголовка здесь больше нет: его показывает шапка
                раздела (SectionTitle выше) — на мониторе страницей, на
                телефоне шапкой экрана. Две «Мои вещи» подряд на одном
                экране читались как сбой, а не как заголовок */}
            <View style={styles.lead}>
              <View style={styles.leadText}>
                <Text style={styles.leadSub}>
                  {things.length} {plural(things.length, 'вещь', 'вещи', 'вещей')} по вашим меркам ·
                  у каждой бирка с составом и уходом
                </Text>
              </View>

              {/* Годы показываем, только когда их больше одного: фильтр из
                  единственной кнопки ничего не фильтрует, а место занимает */}
              {years.length > 1 ? (
                <View style={styles.chips}>
                  <YearChip label="Все" active={year == null} onPress={() => setYear(null)} />
                  {years.map((y) => (
                    <YearChip
                      key={y}
                      label={String(y)}
                      active={year === y}
                      onPress={() => setYear(y)}
                    />
                  ))}
                </View>
              ) : null}
            </View>

            <View
              style={[styles.grid, { gap }]}
              // Сравнение с прежним значением обязательно: без него каждая
              // перерисовка задавала бы состояние заново и звала следующую
              onLayout={(e) => {
                const next = Math.round(e.nativeEvent.layout.width);
                setMeasured((prev) => (prev === next ? prev : next));
              }}
            >
              {visible.map((thing, index) => (
                <ThingTile
                  key={thing.orderId}
                  thing={thing}
                  cover={covers[index] ?? null}
                  passport={passports[thing.orderId] ?? null}
                  width={tileWidth}
                  index={index}
                  selected={selected?.orderId === thing.orderId}
                  onPress={() => setSelectedId(thing.orderId)}
                />
              ))}
            </View>

            {selected ? (
              <PassportPanel
                key={selected.orderId}
                thing={selected}
                passport={passports[selected.orderId] ?? null}
                wide={wide}
                onOpenPhoto={setOpenPhoto}
              />
            ) : null}
          </>
        )}
      </ScrollView>

      <PhotoViewer url={openPhoto} onClose={() => setOpenPhoto(null)} />
    </>
  );
}

function YearChip({
  label,
  active,
  onPress,
}: {
  label: string;
  active: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  return (
    <Pressable style={[styles.chip, active && styles.chipActive]} onPress={onPress}>
      <Text style={[styles.chipText, active && styles.chipTextActive]}>{label}</Text>
    </Pressable>
  );
}

/**
 * Плитка вещи: обложка, название, мастер и месяц.
 *
 * Обложка вытянутая (3:4), как вешалка в шкафу: одежда на квадрате обрезается
 * ровно по тому месту, по которому её узнают.
 */
function ThingTile({
  thing,
  cover,
  passport,
  width,
  index,
  selected,
  onPress,
}: {
  thing: Thing;
  cover: string | null;
  passport: ItemPassport | null;
  width: number;
  index: number;
  selected: boolean;
  onPress: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <Pressable style={{ width }} onPress={onPress} {...appearProps(index)}>
      {cover ? (
        <Image
          source={{ uri: cover }}
          style={[styles.cover, { width, height: Math.round((width * 4) / 3) }, selected && styles.coverSelected]}
          contentFit="cover"
        />
      ) : (
        <View
          style={[
            styles.coverEmpty,
            { width, height: Math.round((width * 4) / 3) },
            selected && styles.coverSelected,
          ]}
        >
          <Shirt size={20} color={P.faint} strokeWidth={1.6} />
          <Text style={styles.coverEmptyText}>фото нет</Text>
        </View>
      )}

      <Text style={styles.tileTitle} numberOfLines={2}>
        {passport?.title?.trim() || thing.title}
      </Text>
      <Text style={styles.tileMeta} numberOfLines={1}>
        {thing.masterName} · {monthYear(thing.finishedAt)}
      </Text>

      {passport?.public_token ? <Text style={styles.tileBadge}>Бирка открыта</Text> : null}
    </Pressable>
  );
}

/**
 * Бирка выбранной вещи, раскрытая под сеткой.
 *
 * Состав и уход пишет мастер — он покупал ткань. Здесь они только
 * показываются: правка и открытие ссылки живут на отдельной странице бирки,
 * потому что это действия, а гардероб — место, куда приходят смотреть.
 */
function PassportPanel({
  thing,
  passport,
  wide,
  onOpenPhoto,
}: {
  thing: Thing;
  passport: ItemPassport | null;
  wide: boolean;
  onOpenPhoto: (url: string) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const [openMeasures, setOpenMeasures] = useState(false);
  const [copied, setCopied] = useState(false);

  const shown = useResolvedPhotos(thing.photos);
  const filledMeasures = MEASUREMENT_FIELDS.filter((f) => thing.measurements?.[f.key] != null);
  const token = passport?.public_token ?? null;
  const title = passport?.title?.trim() || thing.title;

  function openPassport() {
    router.push({
      pathname: '/(app)/client/passport/[orderId]',
      params: { orderId: thing.orderId },
    });
  }

  /**
   * Поделиться биркой.
   *
   * В браузере делиться нечем, кроме адреса, — кладём его в буфер и говорим
   * об этом. На телефоне то же делает системное окно «поделиться», и оно
   * привычнее любой нашей кнопки.
   */
  async function handleShare() {
    if (!token) return;
    const url = passportUrl(token);

    if (Platform.OS !== 'web') {
      await Share.share({ message: url });
      return;
    }

    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  }

  return (
    <View style={styles.panel}>
      <Text style={styles.panelLabel}>Бирка вещи</Text>
      <Text style={styles.panelTitle}>{title}</Text>

      {/* Остальные фотографии вещи: обложка уже стоит в сетке, но снимков
          обычно несколько, и смотреть их хотят именно здесь */}
      {shown.some(Boolean) ? (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={styles.photos}
        >
          {shown.map((uri, index) =>
            uri ? (
              <Pressable key={thing.photos[index]} onPress={() => onOpenPhoto(uri)}>
                <Image source={{ uri }} style={styles.photo} contentFit="cover" />
              </Pressable>
            ) : null,
          )}
        </ScrollView>
      ) : null}

      <View style={[styles.panelBody, wide && styles.panelBodyWide]}>
        <View style={styles.panelMain}>
          <View style={styles.table}>
            <PassportRow label="Состав" value={passport?.fabric} />
            <PassportRow label="Уход" value={passport?.care} />
            <PassportRow
              label="Сшито"
              value={`${monthYear(thing.finishedAt)} · ${thing.masterName}`}
            />
            {thing.price != null ? (
              <PassportRow label="Стоимость" value={`${thing.price.toLocaleString('ru-RU')} ₽`} />
            ) : null}
          </View>

          <Text style={styles.panelHint}>
            {token
              ? 'Ссылка открыта — бирку можно показать кому угодно. Закроете доступ, и код перестанет работать вместе с ней.'
              : passport
                ? 'Бирку видите только вы и мастер. Открыть её по ссылке можно на странице бирки.'
                : 'Бирки ещё нет. Состав ткани и уход — то, что на фабричной одежде пришито к шву, а у сшитой на заказ не записано нигде.'}
          </Text>

          {/**
           * Главное действие — «Сшить ещё раз», и бордовое пятно на экране
           * принадлежит ему.
           *
           * Раньше бордовой была кнопка «Поделиться биркой», а повтор заказа
           * стоял обводкой рядом. Это перевёрнуто: делятся биркой изредка и
           * по случаю, а сюда человек заходит, когда вещь понравилась и
           * хочется такую же. Ради этого экран и нужен площадке.
           */}
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [
                styles.primary,
                !wide && styles.actionGrow,
                pressed && styles.primaryPressed,
              ]}
              onPress={() =>
                router.push({
                  pathname: '/(app)/client/order/[masterId]',
                  params: {
                    masterId: thing.masterId,
                    masterName: thing.masterName,
                    repeat: thing.orderId,
                  },
                })
              }
            >
              <RotateCcw size={15} color={P.onBrand} strokeWidth={2} />
              <Text style={styles.primaryText}>Сшить ещё раз</Text>
            </Pressable>

            {token ? (
              <Pressable
                style={({ pressed }) => [
                  styles.secondary,
                  !wide && styles.actionGrow,
                  pressed && styles.secondaryPressed,
                ]}
                onPress={handleShare}
              >
                <Share2 size={15} color={P.ink} strokeWidth={2} />
                <Text style={styles.secondaryText}>
                  {copied ? 'Ссылка скопирована' : 'Поделиться'}
                </Text>
              </Pressable>
            ) : (
              <Pressable
                style={({ pressed }) => [
                  styles.secondary,
                  !wide && styles.actionGrow,
                  pressed && styles.secondaryPressed,
                ]}
                onPress={openPassport}
              >
                <Text style={styles.secondaryText}>
                  {passport ? 'Открыть бирку' : 'Завести бирку'}
                </Text>
              </Pressable>
            )}
          </View>

          <View style={styles.links}>
            {/* Имя мастера — ссылка: вещь понравилась, значит первое желание
                посмотреть, что он ещё шьёт */}
            <Pressable
              style={styles.link}
              onPress={() =>
                router.push({
                  pathname: '/(app)/client/master/[id]',
                  params: { id: thing.masterId },
                })
              }
            >
              <Text style={styles.linkText}>Другие работы мастера</Text>
            </Pressable>

            {token ? (
              <Pressable style={styles.link} onPress={openPassport}>
                <Text style={styles.linkText}>Страница бирки</Text>
              </Pressable>
            ) : null}

            {/* Мерки на момент пошива: по ним видно, что именно село хорошо,
                и можно сравнить с сегодняшними. Открывают их редко, а места
                занимают много — поэтому под строкой */}
            {filledMeasures.length > 0 ? (
              <Pressable style={styles.link} onPress={() => setOpenMeasures((v) => !v)}>
                <Text style={styles.linkText}>
                  {openMeasures ? 'Скрыть мерки' : `Мерки на момент пошива · ${filledMeasures.length}`}
                </Text>
              </Pressable>
            ) : null}
          </View>

          {openMeasures ? (
            <View style={styles.measures}>
              {filledMeasures.map((f) => (
                <View key={f.key} style={styles.measureRow}>
                  <Text style={styles.measureLabel}>{f.label}</Text>
                  <Text style={styles.measureValue}>{String(thing.measurements?.[f.key])} см</Text>
                </View>
              ))}
            </View>
          ) : null}
        </View>

        {/* Код на бирку — рядом с таблицей, а не под ней: это вещь, которую
            печатают и вшивают в шов, и стоять она должна как ярлык сбоку */}
        {token ? (
          <View style={wide ? styles.qrColumn : undefined}>
            <PassportQr url={passportUrl(token)} title={title} compact={wide} />
          </View>
        ) : null}
      </View>
    </View>
  );
}

function PassportRow({ label, value }: { label: string; value?: string | null }) {
  const styles = useStyles();
  return (
    <View style={styles.row}>
      <Text style={styles.rowLabel}>{label}</Text>
      <Text style={[styles.rowValue, !value && styles.rowValueEmpty]}>
        {value?.trim() || 'мастер ещё не заполнил'}
      </Text>
    </View>
  );
}

/** «март 2026»: в гардеробе важен сезон, а не день сдачи заказа. */
function monthYear(iso: string): string {
  return new Date(iso)
    .toLocaleDateString('ru-RU', { month: 'long', year: 'numeric' })
    .replace(' г.', '');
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
   * На мониторе — как остальные разделы кабинета: поля 40, колонка прижата
   * к левому краю, рядом с колонкой разделов. Здесь было по-своему (поля 32
   * у мерок, колонка посередине у вещей), и при переходе между разделами
   * содержимое прыгало по горизонтали.
   */
  pageWide: { alignSelf: 'flex-start', paddingHorizontal: 40, paddingTop: 36 },
  page: {
    width: '100%',
    maxWidth: ContentWidth + Space.lg * 2,
    alignSelf: 'center',
    padding: Space.lg,
    paddingBottom: 48,
    gap: Space.lg + 2,
    backgroundColor: P.bg,
  },

  // Чипы года — на одной линии с заголовком: это фильтр списка, а не
  // отдельный ярус над ним
  lead: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.md,
    flexWrap: 'wrap',
  },
  leadText: { maxWidth: 520, flexShrink: 1, gap: 4 },
  h1: { ...T.h1 },
  leadSub: { ...T.meta, fontSize: 13, lineHeight: 18 },

  chips: { flexDirection: 'row', gap: Space.sm - 2 },
  chip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: 13,
    paddingVertical: 7,
  },
  // Выбранный чип — чёрный: это состояние, а не действие
  chipActive: { backgroundColor: P.fill, borderColor: P.fill },
  chipText: { ...T.meta, fontSize: 13, color: P.ink2 },
  chipTextActive: { color: P.onFill, fontFamily: FontFamily.medium },

  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cover: { borderRadius: Radius.xl, backgroundColor: P.sand },
  /**
   * Выбранная плитка — чернильный контур, а не бордовый.
   *
   * Бордо в системе значит «сюда нажимать», и обведённая им плитка звала
   * нажать ещё раз, хотя она уже выбрана. Выбор — состояние, а состояние у
   * нас чёрное.
   */
  coverSelected: { borderWidth: 2, borderColor: P.ink },
  coverEmpty: {
    borderRadius: Radius.xl,
    backgroundColor: P.sand,
    borderWidth: 1,
    borderColor: P.figureLine,
    borderStyle: 'dashed',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs,
  },
  coverEmptyText: { ...T.meta, fontSize: 11.5, color: P.faint },

  tileTitle: {
    ...T.title,
    fontSize: 14.5,
    lineHeight: 19,
    letterSpacing: 0,
    marginTop: 10,
  },
  tileMeta: { ...T.meta, fontSize: 12.5, marginTop: 3 },
  /**
   * «Открыта бирка» — заливкой, а не бледной рамкой под плиткой.
   *
   * Рамка цветом `line` на светлом фоне не читалась вовсе: признак был, а
   * увидеть его было нельзя. Это состояние вещи — значит чёрная заливка,
   * как у выбранного чипа рядом.
   */
  tileBadge: {
    ...T.label,
    alignSelf: 'flex-start',
    marginTop: Space.sm,
    fontSize: 9.5,
    letterSpacing: 1,
    color: P.onFill,
    backgroundColor: P.fill,
    borderRadius: Radius.pill,
    paddingHorizontal: 10,
    paddingVertical: 4,
    overflow: 'hidden',
  },

  /**
   * Панель бирки — карточка, а не ярус под чертой.
   *
   * Черта сверху делила экран на «сетку» и «что-то ещё», но не говорила,
   * чья это бирка: чтобы понять, надо было вернуться взглядом к плиткам.
   * Карточка с рамкой читается как отдельный предмет — тот, что выбран
   * контуром выше.
   */
  panel: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    padding: 20,
    gap: Space.sm,
  },
  panelLabel: T.label,
  panelTitle: { ...T.h2, marginTop: 2 },
  photos: { gap: Space.sm, paddingTop: Space.sm },
  photo: { width: 92, height: 92, borderRadius: Radius.md, backgroundColor: P.lineSoft },

  panelBody: { gap: Space.lg, marginTop: Space.sm },
  panelBodyWide: { flexDirection: 'row', alignItems: 'flex-start' },
  panelMain: { flex: 1, gap: Space.md },
  qrColumn: { width: 176 },

  // Рамки нет: таблица лежит внутри карточки панели, и вторая рамка
  // внутри первой читается как ещё один блок
  table: { borderTopWidth: 1, borderTopColor: P.lineSoft },
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: 11,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  rowLabel: { ...T.meta, fontSize: 13.5 },
  rowValue: { ...T.meta, fontSize: 13.5, color: P.ink, flexShrink: 1, textAlign: 'right' },
  rowValueEmpty: { color: P.faint },

  panelHint: { ...T.meta, fontSize: 13, lineHeight: 20 },

  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  /**
   * На узком экране кнопки тянутся во всю ширину.
   *
   * Двум кнопкам по своей ширине на телефоне не хватает буквально пары
   * точек, они переносятся — и первая висит обрезком строки, а справа от
   * неё дыра. Растянутые кнопки читаются как две строки списка действий.
   */
  actionGrow: { flexGrow: 1 },
  primary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    paddingHorizontal: Space.xl - 2,
    borderRadius: Radius.lg,
    backgroundColor: P.brand,
  },
  primaryPressed: { backgroundColor: P.brandPress },
  primaryText: { ...T.button, color: P.onBrand },
  secondary: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    paddingHorizontal: Space.lg + 2,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
  },
  secondaryPressed: { backgroundColor: P.bgSoft },
  secondaryText: { ...T.button, color: P.ink },

  // Ряд текстовых ссылок вместо трёх полноширинных строк с шевронами:
  // ниже уже есть таблица «подпись — значение», и второй такой же приём
  // подряд превращал низ панели в список из списков
  links: { flexDirection: 'row', flexWrap: 'wrap', gap: 18, marginTop: Space.md },
  link: { paddingVertical: 4 },
  linkText: {
    ...T.meta,
    fontSize: 13,
    color: P.ink,
    fontFamily: FontFamily.medium,
    textDecorationLine: 'underline',
    textDecorationColor: P.shareFabric,
  },

  measures: { gap: 2, borderTopWidth: 1, borderTopColor: P.lineSoft, paddingTop: Space.sm },
  measureRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 2 },
  measureLabel: T.meta,
  measureValue: T.number,
}));
