/**
 * Подсказки районов при вводе.
 *
 * Районов в стране тысячи, и своим справочником их не покрыть — а без
 * подсказок мастер из Казани пишет «Вахитовский», «вахитовский р-н» и
 * «Вахитовка», и на карте это три разных места. Поэтому спрашиваем тот же
 * геокодер, который уже расставляет метки: он знает границы районов во
 * всех городах и отвечает их каноническими названиями.
 *
 * Если геокодер молчит — поле остаётся обычным текстовым, и мастер пишет
 * район сам. Подсказка помогает, но не запирает: в новых микрорайонах
 * справочники отстают от жизни на годы.
 */

const GEO_KEY = process.env.EXPO_PUBLIC_YANDEX_GEOCODER_KEY;

/** Сколько вариантов показываем: больше пяти — это уже список, а не подсказка. */
const LIMIT = 5;

/**
 * С какой буквы спрашиваем.
 *
 * На двух буквах геокодер отвечает чем попало: на «Ва» в Казани приходят
 * река Вахит-Буа и трасса М-12. С трёх ответы становятся осмысленными.
 */
const MIN_INPUT = 3;

interface GeoObject {
  name?: string;
  description?: string;
  metaDataProperty?: {
    GeocoderMetaData?: { kind?: string; text?: string };
  };
}

/**
 * Районы города по началу названия.
 *
 * `kind=district` просит у геокодера именно районы, а не улицы и дома:
 * иначе на «Центр» приходит «Центральная улица, 5» — адрес, который мы
 * показывать не хотим и не имеем права.
 */
export async function suggestDistricts(city: string, query: string): Promise<string[]> {
  const text = query.trim();
  if (!GEO_KEY || !city.trim() || text.length < MIN_INPUT) return [];

  try {
    const url =
      `https://geocode-maps.yandex.ru/1.x/?apikey=${GEO_KEY}&format=json` +
      `&kind=district&results=${LIMIT}` +
      `&geocode=${encodeURIComponent(`${city}, ${text}`)}`;

    const res = await fetch(url);
    if (!res.ok) return [];

    const data = (await res.json()) as {
      response?: { GeoObjectCollection?: { featureMember?: { GeoObject?: GeoObject }[] } };
    };

    const found = data.response?.GeoObjectCollection?.featureMember ?? [];

    const names = found
      /**
       * Просьба `kind=district` — не гарантия: вместе с районами приходят
       * улицы и проезды с похожим названием («Центральный проезд» на запрос
       * «Центральный»). Тип объекта геокодер сообщает честно, по нему и
       * отбираем.
       */
      .filter((f) => f.GeoObject?.metaDataProperty?.GeocoderMetaData?.kind === 'district')
      .map((f) => f.GeoObject?.name?.trim())
      .filter((name): name is string => !!name)
      // Геокодер иногда отвечает самим городом, когда района не нашёл, —
      // подсказка «Казань» в поле «район» бессмысленна
      .filter((name) => name.toLowerCase() !== city.trim().toLowerCase())
      // Жилые комплексы тоже помечены районом, но ориентир из них слабый:
      // про «ЖК Центральный» знают жильцы, а не город
      .filter((name) => !/^(ЖК|жилой комплекс)\s/i.test(name));

    return [...new Set(names)];
  } catch {
    return [];
  }
}
