import { Image } from 'expo-image';
import { X } from 'lucide-react-native';
import { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { Stars } from '@/components/rating';
import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { type PortfolioPreview } from './masters';
import { type MasterCard } from './types';

/**
 * Карта мастеров на сайте.
 *
 * Метка стоит не у двери, а у станции метро или в районе — там же, где
 * мастер указал себя сам. Точных адресов мы не храним и не спрашиваем:
 * половина мастеров работает из дома, и «покажите на карте, где вы живёте»
 * — не та просьба, которую можно задавать в открытом каталоге. Карта
 * отвечает на вопрос «кто рядом со мной», а не «где именно он живёт».
 *
 * Координаты не храним тоже: их отдаёт геокодер по строке «Москва, метро
 * Динамо». Своя таблица координат станций устаревала бы молча — станции
 * открываются каждый год. Ответы кладём в localStorage: список мастеров
 * меняется редко, а каждый повторный заход иначе тратил бы лимит запросов
 * заново.
 */

const KEY = process.env.EXPO_PUBLIC_YANDEX_MAPS_KEY;
/**
 * Ключ геокодера — отдельный от ключа карт.
 *
 * Услуга «Геокодер» подключается к своему ключу; карта и поиск координат
 * не должны зависеть друг от друга, иначе отказ одного гасит другое.
 * Пусто — координаты возьмём в OpenStreetMap: карта важнее поставщика
 * координат.
 */
const GEO_KEY = process.env.EXPO_PUBLIC_YANDEX_GEOCODER_KEY;
const CACHE_KEY = 'maestria-geo-v1';

/**
 * Строка, по которой ищем точку: станция, район, а в крайнем случае город.
 *
 * До города дошли не сразу. Сначала мастера без станции и района на карту
 * не попадали вовсе — метка в центре города казалась обманом точности. На
 * деле обман вышел обратный: карта показывала троих из пяти и выглядела
 * так, будто остальных на площадке нет.
 *
 * Метка по городу честна, если человек понимает, что видит. Поэтому у
 * таких мастеров в карточке под именем сказано, что точнее места они не
 * указали, — а стоят они в центре города, где никто не живёт.
 */
function placeQuery(m: MasterCard): string | null {
  const city = m.profiles?.city?.trim();
  if (!city) return null;
  if (m.metro) return `${city}, метро ${m.metro}`;
  if (m.district) return `${city}, ${m.district}`;
  return city;
}

/** Указал ли мастер место точнее города — от этого зависит подпись в карточке. */
function hasExactPlace(m: MasterCard): boolean {
  return !!(m.metro || m.district);
}

type Coords = Record<string, [number, number]>;

function readCache(): Coords {
  try {
    return JSON.parse(localStorage.getItem(CACHE_KEY) ?? '{}') as Coords;
  } catch {
    return {};
  }
}

function writeCache(cache: Coords): void {
  try {
    localStorage.setItem(CACHE_KEY, JSON.stringify(cache));
  } catch {
    // Приватный режим или переполнение — не беда: просто спросим снова
  }
}

/**
 * Координаты по названию места: [широта, долгота].
 *
 * Сначала Яндекс — он лучше знает русские адреса и станции. Если его ключ
 * не выдан или не принят, идём в OpenStreetMap: карта важнее поставщика
 * координат, а без запасного пути она пустая ровно до тех пор, пока
 * кто-то не разберётся с кабинетом.
 */
async function geocode(query: string): Promise<[number, number] | null> {
  const fromYandex = await geocodeYandex(query);
  if (fromYandex) return fromYandex;
  return geocodeOsm(query);
}

async function geocodeYandex(query: string): Promise<[number, number] | null> {
  if (!GEO_KEY) return null;

  try {
    const url =
      `https://geocode-maps.yandex.ru/1.x/?apikey=${GEO_KEY}` +
      `&format=json&results=1&geocode=${encodeURIComponent(query)}`;

    const res = await fetch(url);
    if (!res.ok) return null;

    const data = (await res.json()) as {
      response?: {
        GeoObjectCollection?: { featureMember?: { GeoObject?: { Point?: { pos?: string } } }[] };
      };
    };

    const pos = data.response?.GeoObjectCollection?.featureMember?.[0]?.GeoObject?.Point?.pos;
    if (!pos) return null;

    const [lon, lat] = pos.split(' ').map(Number);
    return [lat, lon];
  } catch {
    return null;
  }
}

/**
 * Запасной геокодер — OpenStreetMap. Бесплатный и без ключа, но просит не
 * частить: у нас один запрос на станцию, дальше кэш.
 */
async function geocodeOsm(query: string): Promise<[number, number] | null> {
  try {
    const url =
      'https://nominatim.openstreetmap.org/search?format=json&limit=1&q=' +
      encodeURIComponent(query);

    const res = await fetch(url, { headers: { Accept: 'application/json' } });
    if (!res.ok) return null;

    const data = (await res.json()) as { lat: string; lon: string }[];
    if (!data.length) return null;

    return [Number(data[0].lat), Number(data[0].lon)];
  } catch {
    return null;
  }
}

/**
 * Карты грузим один раз на всю страницу — третьей версией.
 *
 * Вторая рисовала карту картинками-плитками. На мониторе с масштабом
 * системы 125–150% браузер растягивал их под свою сетку точек, и карта
 * выглядела мыльной — при том что сам сайт оставался чётким. Третья
 * рисует карту векторно и остаётся резкой при любом масштабе.
 *
 * Второе, ради чего перешли: метку здесь можно нарисовать свою, обычной
 * разметкой. Раньше это была стандартная капля с белым облачком, в
 * которое помещалось только имя.
 */
let loader: Promise<void> | null = null;

function loadMaps(): Promise<void> {
  if (loader) return loader;

  loader = new Promise<void>((resolve, reject) => {
    const w = window as unknown as { ymaps3?: { ready: Promise<void> } };
    if (w.ymaps3) return w.ymaps3.ready.then(resolve, reject);

    const script = document.createElement('script');
    script.src = `https://api-maps.yandex.ru/v3/?apikey=${KEY}&lang=ru_RU`;
    script.async = true;
    const fail = () => {
      window.clearTimeout(timeout);
      script.remove();
      reject(new Error('Не удалось загрузить Яндекс.Карты'));
    };
    const timeout = window.setTimeout(fail, 12000);
    script.onload = () => {
      if (!w.ymaps3?.ready) return fail();
      w.ymaps3.ready.then(() => {
        window.clearTimeout(timeout);
        resolve();
      }, fail);
    };
    script.onerror = fail;
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    // Следующее открытие или повторное нажатие должны создать новый запрос.
    loader = null;
    throw error;
  });

  return loader;
}

/**
 * Разводим мастеров, стоящих в одной точке.
 *
 * У станции метро может работать несколько человек, и тогда метки лежат
 * друг на друге: видно одну, остальных как будто нет. Раздвигаем по кругу
 * на полкилометра — соседей видно всех, а обещание точности не нарушено:
 * метка и так означает «где-то здесь», а не адрес.
 */
function spread(point: [number, number], index: number, total: number): [number, number] {
  if (total < 2) return point;

  const angle = (2 * Math.PI * index) / total;
  const shift = 0.0045;
  return [point[0] + Math.sin(angle) * shift, point[1] + Math.cos(angle) * shift];
}

/** Разметка метки: портрет, имя и цена — то, по чему выбирают в списке. */
function markerElement(master: MasterCard, dark: boolean): HTMLElement {
  const name = master.profiles?.full_name ?? 'Мастер';
  const price = master.price_from ? `от ${master.price_from.toLocaleString('ru-RU')} ₽` : null;
  const avatar = master.profiles?.avatar_url;

  const box = document.createElement('div');
  box.style.cssText = [
    'display:flex',
    'align-items:center',
    'gap:8px',
    'padding:5px 12px 5px 5px',
    `background:${dark ? '#211D1B' : '#FFFFFF'}`,
    `border:1px solid ${dark ? '#2A2523' : '#E7E2DD'}`,
    'border-radius:999px',
    'box-shadow:0 6px 18px rgba(0,0,0,0.16)',
    'cursor:pointer',
    'transform:translate(-50%,-100%)',
    'transition:transform 160ms ease, box-shadow 160ms ease',
    'white-space:nowrap',
    'font-family:Onest, system-ui, sans-serif',
  ].join(';');

  const face = document.createElement('div');
  face.style.cssText = [
    'width:34px',
    'height:34px',
    'border-radius:999px',
    'flex:none',
    'background-position:center',
    'background-size:cover',
    `background-color:${dark ? '#2A2523' : '#F1EEEB'}`,
    'display:flex',
    'align-items:center',
    'justify-content:center',
    `color:${dark ? '#F3F0ED' : '#141210'}`,
    'font-size:14px',
    'font-weight:600',
  ].join(';');

  if (avatar) face.style.backgroundImage = `url("${avatar}")`;
  else face.textContent = name.trim()[0]?.toUpperCase() ?? '?';

  const text = document.createElement('div');
  text.style.cssText = 'display:flex;flex-direction:column;line-height:1.25';

  const title = document.createElement('span');
  title.textContent = name;
  title.style.cssText = `font-size:13.5px;font-weight:600;color:${dark ? '#F3F0ED' : '#141210'}`;
  text.appendChild(title);

  if (price) {
    const sub = document.createElement('span');
    sub.textContent = price;
    sub.style.cssText = `font-size:12px;color:${dark ? '#C9414C' : '#9F232D'}`;
    text.appendChild(sub);
  }

  box.appendChild(face);
  box.appendChild(text);

  // Хвостик к точке: без него метка висит над картой, не показывая, к чему
  // относится. Треугольник поворотом квадрата — чтобы не тащить картинку
  const tail = document.createElement('div');
  tail.style.cssText = [
    'position:absolute',
    'left:50%',
    'bottom:-4px',
    'width:8px',
    'height:8px',
    'margin-left:-4px',
    `background:${dark ? '#211D1B' : '#FFFFFF'}`,
    `border-right:1px solid ${dark ? '#2A2523' : '#E7E2DD'}`,
    `border-bottom:1px solid ${dark ? '#2A2523' : '#E7E2DD'}`,
    'transform:rotate(45deg)',
  ].join(';');
  box.appendChild(tail);

  box.onmouseenter = () => {
    box.style.transform = 'translate(-50%,-100%) translateY(-3px)';
    box.style.boxShadow = '0 10px 24px rgba(0,0,0,0.22)';
  };
  box.onmouseleave = () => {
    box.style.transform = 'translate(-50%,-100%)';
    box.style.boxShadow = '0 6px 18px rgba(0,0,0,0.16)';
  };

  return box;
}

export function MastersMap({
  masters,
  previews,
  onOpenMaster,
}: {
  masters: MasterCard[];
  /** Работы мастеров — те же, что показывает список; лишних запросов нет */
  previews?: Record<string, PortfolioPreview>;
  onOpenMaster: (id: string) => void;
}) {
  const styles = useStyles();
  const { P, scheme } = useTheme();
  const box = useRef<View>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [attempt, setAttempt] = useState(0);
  /**
   * Мастер, которого выбрали на карте.
   *
   * Раньше нажатие на метку сразу уводило со страницы, и сравнить двоих
   * можно было только через кнопку «назад» — карта переставала быть картой
   * и работала как список с лишним шагом. Теперь по нажатию раскрывается
   * карточка, и человек остаётся там же, где смотрел район.
   */
  const [selected, setSelected] = useState<MasterCard | null>(null);

  useEffect(() => {
    if (!KEY) {
      setError('Карта не настроена');
      setLoading(false);
      return;
    }

    let alive = true;
    let map: { destroy?: () => void } | null = null;

    loadMaps()
      .then(async () => {
        if (!alive) return;

        const ymaps3 = (window as unknown as { ymaps3: any }).ymaps3;
        const { YMap, YMapDefaultSchemeLayer, YMapDefaultFeaturesLayer, YMapMarker } = ymaps3;
        const node = box.current as unknown as HTMLElement | null;
        if (!node) return;

        map = new YMap(node, {
          // Москва по умолчанию: карта всё равно подстроится под метки ниже
          location: { center: [37.617, 55.7558], zoom: 10 },
        });
        (map as any).addChild(new YMapDefaultSchemeLayer({ theme: scheme }));
        (map as any).addChild(new YMapDefaultFeaturesLayer({}));
        // Нажатие по пустому месту закрывает карточку — так же, как
        // закрывается всё, что раскрылось поверх содержимого
        (map as any).addChild(
          new ymaps3.YMapListener({ layer: 'any', onClick: () => setSelected(null) }),
        );

        const cache = readCache();
        // Сколько мастеров пришлось на каждую точку — чтобы развести их
        const byPlace = new Map<string, MasterCard[]>();

        for (const master of masters) {
          const query = placeQuery(master);
          if (!query) continue;
          byPlace.set(query, [...(byPlace.get(query) ?? []), master]);
        }

        const points: [number, number][] = [];
        let failed = 0; // сколько мастеров не удалось разместить

        for (const [query, group] of byPlace) {
          let point = cache[query];

          if (!point) {
            /**
             * Не нашли точку — теряем одну метку, а не всю карту: остальные
             * мастера могут лежать в кэше с прошлого раза.
             */
            try {
              const found = await geocode(query);
              if (!alive) return;
              if (!found) {
                failed += group.length;
                continue;
              }
              point = found;
              cache[query] = point;
            } catch {
              if (!alive) return;
              failed += group.length;
              continue;
            }
          }

          group.forEach((master, i) => {
            const [lat, lon] = spread(point, i, group.length);
            const el = markerElement(master, scheme === 'dark');
            el.onclick = (e) => {
              // Гасим событие: иначе тем же нажатием карта поймёт «щёлкнули
              // по пустому месту» и закроет карточку сразу после открытия
              e.stopPropagation();
              setSelected(master);
            };

            // В третьей версии координаты идут долготой вперёд
            (map as any).addChild(new YMapMarker({ coordinates: [lon, lat] }, el));
            points.push([lon, lat]);
          });
        }

        writeCache(cache);

        // Показываем все метки разом: без этого карта остаётся на Москве,
        // даже когда все мастера в Казани
        if (points.length > 1) {
          const lons = points.map((p) => p[0]);
          const lats = points.map((p) => p[1]);
          const pad = 0.02;

          (map as any).setLocation({
            bounds: [
              [Math.min(...lons) - pad, Math.max(...lats) + pad],
              [Math.max(...lons) + pad, Math.min(...lats) - pad],
            ],
            duration: 300,
          });
        } else if (points.length === 1) {
          // Одна метка: показываем район вокруг неё, а не всю страну
          (map as any).setLocation({ center: points[0], zoom: 12, duration: 300 });
        }

        if (alive) {
          setLoading(false);
          // Карта открылась, но пустая — честно говорим почему. Молчаливая
          // карта без единой метки выглядит так, будто мастеров нет вовсе
          setNotice(points.length === 0 && failed > 0
            ? 'Не удалось разместить мастеров на карте — они есть в списке ниже.'
            : null);
        }
      })
      .catch(() => {
        if (!alive) return;
        setError('Карта не загрузилась');
        setLoading(false);
      });

    return () => {
      alive = false;
      // Карту убираем за собой: иначе при смене фильтров на прежнем месте
      // остаётся вторая, невидимая, и метки копятся слоями
      map?.destroy?.();
    };
  }, [attempt, masters, scheme]);

  if (error) {
    return (
      <View style={styles.fallback}>
        <Text accessibilityRole="alert" style={styles.fallbackText}>{error}. Список мастеров ниже.</Text>
        {KEY ? (
          <Pressable accessibilityRole="button" onPress={() => {
            setError(null);
            setLoading(true);
            setAttempt((previous) => previous + 1);
          }}>
            <Text style={styles.retry}>Попробовать снова</Text>
          </Pressable>
        ) : null}
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <View ref={box} style={styles.map} />
      {notice ? <Text style={styles.mapNotice}>{notice}</Text> : null}

      {selected ? (
        <SelectedCard
          master={selected}
          preview={previews?.[selected.id]}
          onOpen={() => onOpenMaster(selected.id)}
          onClose={() => setSelected(null)}
        />
      ) : null}

      {loading ? (
        <View style={styles.loader}>
          <ActivityIndicator color={P.brand} />
        </View>
      ) : null}
    </View>
  );
}

/**
 * Карточка выбранного мастера — поверх карты, в нижнем углу.
 *
 * Показывает ровно то, по чему выбирают: работы, оценку, где он и от
 * какой суммы берётся. Дальше — либо открыть карточку целиком, либо
 * закрыть и посмотреть соседа, не уходя с карты.
 *
 * Внизу, а не рядом с меткой: у метки карточка закрывала бы как раз тот
 * кусок города, ради которого её и открыли, и прыгала бы по экрану при
 * каждом выборе. Снизу она всегда в одном месте.
 */
function SelectedCard({
  master,
  preview,
  onOpen,
  onClose,
}: {
  master: MasterCard;
  preview?: PortfolioPreview;
  onOpen: () => void;
  onClose: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const name = master.profiles?.full_name ?? 'Мастер';
  const where = hasExactPlace(master)
    ? [master.profiles?.city, master.metro ? `м. ${master.metro}` : master.district]
        .filter(Boolean)
        .join(' · ')
    : `${master.profiles?.city ?? ''} · место не уточнил`;
  const photos = preview?.photos?.slice(0, 3) ?? [];

  return (
    <View style={styles.card}>
      <Pressable style={styles.cardClose} onPress={onClose} accessibilityLabel="Закрыть">
        <X size={16} color={P.faint} strokeWidth={2} />
      </Pressable>

      <View style={styles.cardHead}>
        {master.profiles?.avatar_url ? (
          <Image source={{ uri: master.profiles.avatar_url }} style={styles.cardAva} contentFit="cover" />
        ) : (
          <View style={[styles.cardAva, styles.cardAvaEmpty]}>
            <Text style={styles.cardInitial}>{name.trim()[0]?.toUpperCase() ?? '?'}</Text>
          </View>
        )}

        <View style={styles.cardHeadText}>
          <Text style={styles.cardName} numberOfLines={1}>
            {name}
          </Text>
          {master.reviews_count > 0 ? (
            <View style={styles.cardRating}>
              <Stars value={master.rating} size={12} />
              <Text style={styles.cardMeta}>{master.rating.toFixed(1).replace('.', ',')}</Text>
            </View>
          ) : (
            <Text style={styles.cardMeta}>Пока без отзывов</Text>
          )}
          {where ? (
            <Text style={styles.cardMeta} numberOfLines={1}>
              {where}
            </Text>
          ) : null}
        </View>
      </View>

      {photos.length > 0 ? (
        <View style={styles.cardWorks}>
          {photos.map((url) => (
            <Image key={url} source={{ uri: url }} style={styles.cardWork} contentFit="cover" />
          ))}
        </View>
      ) : null}

      <View style={styles.cardFoot}>
        <Text style={styles.cardPrice}>
          {master.price_from != null
            ? `от ${master.price_from.toLocaleString('ru-RU')} ₽`
            : 'Цена по запросу'}
        </Text>
        <Pressable style={styles.cardBtn} onPress={onOpen}>
          <Text style={styles.cardBtnText}>Открыть</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: {
    height: 460,
    borderRadius: Radius.xl,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: P.line,
    marginBottom: Space.lg,
  },
  map: { flex: 1 },
  loader: {
    position: 'absolute',
    top: 0,
    left: 0,
    right: 0,
    bottom: 0,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.bg,
  },
  // ——— карточка выбранного мастера ———
  card: {
    position: 'absolute',
    left: Space.md,
    bottom: Space.md,
    width: 320,
    maxWidth: '92%',
    padding: Space.md,
    gap: Space.md,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.surface,
    // Тень заметнее, чем у карточек списка: этой нужно оторваться от
    // пёстрой карты под ней, а не просто обозначить край
    boxShadow: '0 12px 32px rgba(0,0,0,0.20)',
  },
  cardClose: {
    position: 'absolute',
    top: Space.sm,
    right: Space.sm,
    width: 28,
    height: 28,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.pill,
    zIndex: 1,
  },
  cardHead: { flexDirection: 'row', gap: Space.md, alignItems: 'center', paddingRight: Space.xl },
  cardAva: { width: 48, height: 48, borderRadius: Radius.pill, backgroundColor: P.lineSoft },
  cardAvaEmpty: { alignItems: 'center', justifyContent: 'center' },
  cardInitial: { ...T.title, fontSize: 18 },
  cardHeadText: { flex: 1, gap: 2 },
  cardName: { ...T.title, fontSize: 16 },
  cardRating: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  cardMeta: { ...T.meta, fontSize: 12.5 },
  cardWorks: { flexDirection: 'row', gap: Space.sm },
  cardWork: { flex: 1, aspectRatio: 1, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  cardFoot: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  cardPrice: { ...T.title, fontSize: 15 },
  cardBtn: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm + 1,
    borderRadius: Radius.pill,
    backgroundColor: P.brand,
  },
  cardBtnText: { ...T.body, fontSize: 14, color: P.onBrand, fontFamily: FontFamily.semibold },

  // Карта не критична: не загрузилась — говорим об этом и не мешаем списку
  fallback: {
    padding: Space.lg,
    borderRadius: Radius.xl,
    borderWidth: 1,
    borderColor: P.line,
    marginBottom: Space.lg,
  },
  fallbackText: { ...T.meta, fontSize: 13 },
  retry: { ...T.meta, color: P.ink, textDecorationLine: 'underline', paddingVertical: Space.sm },
  mapNotice: {
    ...T.meta,
    position: 'absolute',
    top: Space.md,
    left: Space.md,
    right: Space.md,
    padding: Space.sm,
    borderRadius: Radius.md,
    backgroundColor: P.surface,
  },
}));
