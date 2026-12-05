/**
 * Страницы «пошив платьев в Москве».
 *
 * Человек ищет не площадку, а вещь: «сшить платье на заказ москва»,
 * «ателье пошив брюк спб». Одна витрина на все такие запросы отвечает
 * одинаково — и проигрывает страницам, где в заголовке стоит ровно то,
 * что человек спросил.
 *
 * Отдельная страница на каждую пару «что шьём × город» отвечает точно и
 * приводит человека сразу к нужным мастерам, а не в общий каталог, где
 * ему ещё предстоит поставить два фильтра.
 *
 * Пары не выдумываем: город попадает в список, только если в нём есть
 * мастера. Страница «пошив пальто в Норильске» без единого мастера —
 * обещание, которого никто не выполнит, и поисковики такие страницы
 * наказывают быстрее, чем люди успевают на них зайти.
 */

/** Что шьём: берём частые запросы, а не весь справочник услуг. */
export const LANDING_SERVICES: { service: string; slug: string; what: string; genitive: string }[] =
  [
    { service: 'Платья', slug: 'platya', what: 'платьев', genitive: 'платье' },
    { service: 'Женские костюмы', slug: 'zhenskie-kostyumy', what: 'женских костюмов', genitive: 'костюм' },
    { service: 'Мужские костюмы', slug: 'muzhskie-kostyumy', what: 'мужских костюмов', genitive: 'костюм' },
    { service: 'Блузки и рубашки', slug: 'rubashki', what: 'блузок и рубашек', genitive: 'рубашку' },
    { service: 'Брюки', slug: 'bryuki', what: 'брюк', genitive: 'брюки' },
    { service: 'Юбки', slug: 'yubki', what: 'юбок', genitive: 'юбку' },
    {
      service: 'Верхняя одежда (пальто/куртки)',
      slug: 'verhnyaya-odezhda',
      what: 'пальто и курток',
      genitive: 'пальто',
    },
    { service: 'Свадебные платья', slug: 'svadebnye-platya', what: 'свадебных платьев', genitive: 'свадебное платье' },
  ];

/**
 * Города в адресе строки — латиницей.
 *
 * Кириллица в адресе работает, но в ссылке превращается в нечитаемую
 * череду процентов: такую ссылку неудобно отправить в переписке и стыдно
 * показать в выдаче.
 */
const TRANSLIT: Record<string, string> = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

export function citySlug(city: string): string {
  return city
    .toLowerCase()
    .split('')
    .map((ch) => (ch in TRANSLIT ? TRANSLIT[ch] : /[a-z0-9]/.test(ch) ? ch : '-'))
    .join('')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/** Адрес страницы: `/poshiv/platya-moskva`. */
export function landingSlug(serviceSlug: string, city: string): string {
  return `${serviceSlug}-${citySlug(city)}`;
}

export interface Landing {
  serviceSlug: string;
  service: string;
  what: string;
  genitive: string;
  city: string;
  slug: string;
}

/**
 * Разбор адреса обратно в услугу и город.
 *
 * Город ищем среди тех, что пришли из базы: сравнивать приходится по
 * переведённому написанию, потому что обратно из латиницы кириллицу не
 * восстановить — «-moskva» это и «Москва», и «Моськва», если гадать.
 */
export function parseLanding(slug: string, cities: string[]): Landing | null {
  const service = LANDING_SERVICES.find((s) => slug.startsWith(`${s.slug}-`));
  if (!service) return null;

  const citySlugPart = slug.slice(service.slug.length + 1);
  const city = cities.find((c) => citySlug(c) === citySlugPart);
  if (!city) return null;

  return {
    serviceSlug: service.slug,
    service: service.service,
    what: service.what,
    genitive: service.genitive,
    city,
    slug,
  };
}

/** Заголовок страницы: то же, что человек набрал в поиске. */
export function landingTitle(landing: Landing): string {
  return `Пошив ${landing.what} на заказ в городе ${landing.city}`;
}

export function landingDescription(landing: Landing): string {
  return (
    `Портные и ателье, которые шьют ${landing.what} по вашим меркам в городе ${landing.city}. ` +
    `Портфолио, цены и отзывы — выберите мастера и отправьте заявку.`
  );
}
