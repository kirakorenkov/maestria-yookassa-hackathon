/**
 * Пререндер публичных страниц для поисковиков.
 *
 * Зачем. Экспорт Expo отдаёт пустой каркас: заголовок, описание и всё
 * содержимое появляются, только когда в браузере отработает JS. Google так
 * страницу увидит не всегда и не сразу, Яндекс — заметно хуже, а Telegram и
 * VK при развороте ссылки JS не выполняют вовсе. Для витрины, которая живёт
 * поиском, это значит «нас нет».
 *
 * Что делает. После сборки берёт данные из той же Supabase и дописывает в
 * готовые HTML-файлы то, что робот читает без JS:
 *   — настоящие <title>, description, canonical и Open Graph;
 *   — разметку Schema.org (JSON-LD) — по ней строятся звёзды в выдаче;
 *   — текстовую версию страницы в <noscript>;
 *   — sitemap.xml и robots.txt.
 *
 * Почему <noscript>, а не внутрь страницы: приложение «оживляет» содержимое
 * внутри <div id="root">, и любой наш текст там был бы стёрт при запуске, а
 * заодно вызвал бы расхождение разметки. Прятать текст через display:none
 * нельзя — поисковики считают это обманом. <noscript> честен: это версия
 * для тех, кто не выполняет скрипты.
 *
 * Почему не Next.js: серверный рендеринг решил бы это полностью, но означал
 * бы второй каталог рядом с существующим. Здесь тот же результат для
 * роботов ценой одного шага сборки, и результат — обычные файлы, которые
 * переедут на любой хостинг.
 */

import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { join } from 'node:path';

const DIST = 'dist';
const SITE = (process.env.EXPO_PUBLIC_SITE_URL || 'https://sewing-market-place.vercel.app').replace(/\/$/, '');
const SUPABASE_URL = process.env.EXPO_PUBLIC_SUPABASE_URL;
const SUPABASE_KEY = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;

const SITE_NAME = 'Maestria';

/**
 * Направления для страниц «пошив платьев в Москве».
 *
 * Держатся отдельной копией от `src/features/seo/landings.ts`: этот скрипт
 * запускается голым Node после сборки и модули приложения не читает. Копия
 * маленькая и меняется вместе с той — если разойдутся, разойдутся и адреса,
 * поэтому список ровно один и тот же.
 */
const LANDING_SERVICES = [
  { slug: 'platya', what: 'платьев' },
  { slug: 'zhenskie-kostyumy', what: 'женских костюмов' },
  { slug: 'muzhskie-kostyumy', what: 'мужских костюмов' },
  { slug: 'rubashki', what: 'блузок и рубашек' },
  { slug: 'bryuki', what: 'брюк' },
  { slug: 'yubki', what: 'юбок' },
  { slug: 'verhnyaya-odezhda', what: 'пальто и курток' },
  { slug: 'svadebnye-platya', what: 'свадебных платьев' },
];

const TRANSLIT = {
  а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i',
  й: 'y', к: 'k', л: 'l', м: 'm', н: 'n', о: 'o', п: 'p', р: 'r', с: 's', т: 't',
  у: 'u', ф: 'f', х: 'h', ц: 'c', ч: 'ch', ш: 'sh', щ: 'sch', ъ: '', ы: 'y', ь: '',
  э: 'e', ю: 'yu', я: 'ya',
};

function citySlug(city) {
  return city
    .toLowerCase()
    .split('')
    .map((ch) => (ch in TRANSLIT ? TRANSLIT[ch] : /[a-z0-9]/.test(ch) ? ch : '-'))
    .join('')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
}

/**
 * Ключей нет — разметку мастеров не сделать, но robots.txt и карту сайта со
 * статическими адресами пишем всё равно.
 *
 * Так их наличие на сайте само по себе доказывает, что шаг отработал. Раньше
 * при любой заминке шаг молча пропускался целиком, и отличить «не запускался»
 * от «запустился и не смог» было невозможно — именно это и случилось после
 * первого деплоя.
 */
const HAS_SUPABASE = Boolean(SUPABASE_URL && SUPABASE_KEY);
if (!HAS_SUPABASE) {
  console.warn('[seo] нет EXPO_PUBLIC_SUPABASE_URL или ключа — страницы мастеров без разметки');
}

const esc = (s) =>
  String(s ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Описание для выдачи: примерно 160 знаков, обрезаем по слову. */
function clamp(text, limit = 160) {
  const clean = String(text ?? '').replace(/\s+/g, ' ').trim();
  if (clean.length <= limit) return clean;
  return clean.slice(0, clean.lastIndexOf(' ', limit) || limit).trim() + '…';
}

async function fetchMasters() {
  const url =
    `${SUPABASE_URL}/rest/v1/master_profiles` +
    `?select=id,rating,reviews_count,price_from,specializations,services,works_any_type,bio,updated_at,` +
    `profiles!inner(full_name,city,avatar_url,role)&profiles.role=eq.master`;

  const headers = { apikey: SUPABASE_KEY };

  /**
   * Новые мастера — только после проверки документов, как в каталоге
   * приложения (supabase/MASTER_DOCUMENTS.sql). Пока SQL не применён,
   * колонок нет и база отвечает на такой фильтр ошибкой — тогда берём
   * всех, как раньше.
   */
  const gated = await fetch(
    `${url}&or=(needs_documents.eq.false,documents_verified_at.not.is.null)`,
    { headers },
  );
  if (gated.ok) return gated.json();

  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error(`Supabase ответил ${res.status}`);
  return res.json();
}

/** «Вечерние платья · Женские костюмы» — то же правило, что в приложении. */
function whatSews(master) {
  if (master.works_any_type) return 'Любые типы одежды';
  const list = [...(master.services ?? []), ...(master.specializations ?? [])];
  return [...new Set(list)].slice(0, 6).join(' · ');
}

function masterTitle(master) {
  const name = master.profiles?.full_name ?? 'Мастер';
  const city = master.profiles?.city;
  return `${name} — швейный мастер${city ? `, ${city}` : ''} — ${SITE_NAME}`;
}

function masterDescription(master) {
  const city = master.profiles?.city;
  return clamp(
    [whatSews(master), city ? `Город: ${city}` : '', master.bio, 'Портфолио, цены и отзывы.']
      .filter(Boolean)
      .join('. '),
  );
}

/**
 * Разметка Schema.org. Оценку отдаём только когда отзывы есть: пустой
 * рейтинг в выдаче выглядит как ноль звёзд и работает против мастера.
 */
function masterJsonLd(master) {
  const name = master.profiles?.full_name ?? 'Мастер';
  const data = {
    '@context': 'https://schema.org',
    '@type': 'ProfessionalService',
    '@id': `${SITE}/m/${master.id}`,
    name,
    url: `${SITE}/m/${master.id}`,
    description: masterDescription(master),
    serviceType: 'Индивидуальный пошив одежды',
    ...(master.profiles?.avatar_url ? { image: master.profiles.avatar_url } : {}),
    ...(master.profiles?.city
      ? { address: { '@type': 'PostalAddress', addressLocality: master.profiles.city, addressCountry: 'RU' } }
      : {}),
    ...(master.price_from ? { priceRange: `от ${master.price_from} RUB` } : {}),
    ...(master.reviews_count > 0
      ? {
          aggregateRating: {
            '@type': 'AggregateRating',
            ratingValue: Number(master.rating).toFixed(1),
            reviewCount: master.reviews_count,
            bestRating: 5,
            worstRating: 1,
          },
        }
      : {}),
  };
  return JSON.stringify(data);
}

/** Текстовая версия страницы мастера — то, что прочитает робот без JS. */
function masterNoscript(master) {
  const name = esc(master.profiles?.full_name ?? 'Мастер');
  const city = master.profiles?.city ? `<p>Город: ${esc(master.profiles.city)}</p>` : '';
  const what = whatSews(master) ? `<p>Шью: ${esc(whatSews(master))}</p>` : '';
  const bio = master.bio ? `<p>${esc(master.bio)}</p>` : '';
  const price = master.price_from ? `<p>Цена: от ${esc(master.price_from)} ₽</p>` : '';
  const rating =
    master.reviews_count > 0
      ? `<p>Оценка: ${esc(Number(master.rating).toFixed(1))} из 5 по ${esc(master.reviews_count)} отзывам</p>`
      : '';

  return (
    `<noscript><article>` +
    `<h1>${name} — швейный мастер${master.profiles?.city ? `, ${esc(master.profiles.city)}` : ''}</h1>` +
    `${city}${what}${price}${rating}${bio}` +
    `<p><a href="${SITE}/catalog">Все мастера в каталоге Maestria</a></p>` +
    `</article></noscript>`
  );
}

/** Общая часть <head> для любой страницы. */
function headTags({ title, description, canonical, image, jsonLd }) {
  return (
    `<title>${esc(title)}</title>` +
    `<meta name="description" content="${esc(description)}"/>` +
    `<link rel="canonical" href="${canonical}"/>` +
    `<meta property="og:type" content="website"/>` +
    `<meta property="og:site_name" content="${SITE_NAME}"/>` +
    `<meta property="og:title" content="${esc(title)}"/>` +
    `<meta property="og:description" content="${esc(description)}"/>` +
    `<meta property="og:url" content="${canonical}"/>` +
    (image ? `<meta property="og:image" content="${esc(image)}"/>` : '') +
    `<meta name="twitter:card" content="${image ? 'summary_large_image' : 'summary'}"/>` +
    (jsonLd ? `<script type="application/ld+json">${jsonLd}</script>` : '')
  );
}

/**
 * Вставка в готовый файл.
 *
 * Пустой <title> из сборки убираем — иначе в документе окажется два, и какой
 * из них покажет поисковик, решать будет он, а не мы.
 */
function inject(html, { head, noscript }) {
  let out = html.replace(/<title[^>]*>.*?<\/title>/i, '');
  out = out.replace('</head>', `${head}</head>`);
  if (noscript) out = out.replace('<div id="root">', `${noscript}<div id="root">`);
  return out;
}

async function main() {
  if (!existsSync(DIST)) {
    console.warn('[seo] папки dist нет — сначала сборка');
    process.exit(0);
  }

  let masters = [];
  if (HAS_SUPABASE) {
    try {
      masters = await fetchMasters();
      console.log(`[seo] мастеров получено: ${masters.length}`);
    } catch (error) {
      // База недоступна — сайт всё равно должен собраться и получить robots
      console.warn('[seo] не удалось получить мастеров:', error.message);
    }
  }

  // ——— страницы мастеров ———
  const templatePath = join(DIST, 'm', '[id].html');
  const template = existsSync(templatePath) ? await readFile(templatePath, 'utf8') : null;
  if (template) await mkdir(join(DIST, 'm'), { recursive: true });

  /**
   * Пишем папку с index.html, а не файл `<id>.html`.
   *
   * Так адрес /m/<id> открывается на ЛЮБОМ хостинге без единой строчки
   * настройки: каталог с index.html понимают и Vercel, и Nginx, и Apache, и
   * GitHub Pages. Раньше это держалось на правилах переадресации в
   * vercel.json — а они у каждого хостинга свои, и при переезде именно они
   * ломались первыми.
   */
  if (!template) console.warn('[seo] нет dist/m/[id].html — страницы мастеров пропущены');

  let written = 0;
  for (const master of template ? masters : []) {
    const canonical = `${SITE}/m/${master.id}`;
    const html = inject(template, {
      head: headTags({
        title: masterTitle(master),
        description: masterDescription(master),
        canonical,
        image: master.profiles?.avatar_url,
        jsonLd: masterJsonLd(master),
      }),
      noscript: masterNoscript(master),
    });
    await mkdir(join(DIST, 'm', master.id), { recursive: true });
    await writeFile(join(DIST, 'm', master.id, 'index.html'), html, 'utf8');
    written += 1;
  }
  // Считаем записанные файлы, а не полученные записи: раньше лог рапортовал
  // об успехе даже когда не написал ни одной страницы
  console.log(`[seo] страниц мастеров записано: ${written}`);

  // ——— каталог ———
  // Ссылки на мастеров здесь — способ, которым робот их находит, даже если
  // не дошёл до sitemap
  const catalogPath = join(DIST, 'catalog.html');
  if (existsSync(catalogPath) && masters.length > 0) {
    const links = masters
      .map(
        (m) =>
          `<li><a href="${SITE}/m/${m.id}">${esc(m.profiles?.full_name ?? 'Мастер')}` +
          `${m.profiles?.city ? ` — ${esc(m.profiles.city)}` : ''}</a></li>`,
      )
      .join('');

    const itemList = JSON.stringify({
      '@context': 'https://schema.org',
      '@type': 'ItemList',
      itemListElement: masters.map((m, i) => ({
        '@type': 'ListItem',
        position: i + 1,
        url: `${SITE}/m/${m.id}`,
        name: m.profiles?.full_name ?? 'Мастер',
      })),
    });

    const html = inject(await readFile(catalogPath, 'utf8'), {
      head: headTags({
        title: `Швейные мастера и ателье — ${SITE_NAME}`,
        description:
          'Портные и ателье с портфолио, ценами и отзывами. Индивидуальный пошив, ремонт и переделка одежды — выберите мастера и отправьте заявку.',
        canonical: `${SITE}/catalog`,
        jsonLd: itemList,
      }),
      noscript:
        `<noscript><h1>Швейные мастера и ателье</h1>` +
        `<p>Индивидуальный пошив, ремонт и переделка одежды.</p><ul>${links}</ul></noscript>`,
    });
    await writeFile(catalogPath, html, 'utf8');
    console.log('[seo] каталог размечен');
  }

  // ——— постоянные страницы ———
  /**
   * Главная, «Ремонт» и «Политика» уходили роботу с пустым <title>.
   *
   * Заголовок им ставит PageMeta, но уже в браузере, после запуска JS, а
   * размечали мы здесь только мастеров и каталог. Главная — первая страница
   * в выдаче, и в Telegram ссылка на неё разворачивалась пустой карточкой.
   * Тексты — те же, что в PageMeta на самих экранах: разойдутся — робот и
   * человек увидят разное.
   */
  const staticPages = [
    {
      files: ['home.html', 'index.html'],
      path: '/home',
      title: 'Индивидуальный пошив одежды',
      description:
        'Портные, швеи и дизайнеры, которые шьют по вашим меркам. Работы мастеров, цены строками и примерки — выберите мастера и отправьте заявку.',
    },
    {
      files: ['repair.html'],
      path: '/repair',
      title: 'Ремонт и переделка одежды',
      description:
        'Подшить брюки, заменить молнию, ушить по фигуре. Цены мастеров, сроки и запись без звонков — Maestria.',
    },
    {
      files: ['privacy.html'],
      path: '/privacy',
      title: 'Политика обработки персональных данных',
      description: 'Какие данные собирает Maestria, зачем они нужны, кто их видит и как их удалить.',
    },
  ];
  for (const page of staticPages) {
    for (const file of page.files) {
      const path = join(DIST, file);
      if (!existsSync(path)) continue;
      const html = inject(await readFile(path, 'utf8'), {
        head: headTags({
          title: `${page.title} — ${SITE_NAME}`,
          description: page.description,
          canonical: `${SITE}${page.path}`,
        }),
      });
      await writeFile(path, html, 'utf8');
    }
  }
  console.log('[seo] главная, ремонт и политика размечены');

  // ——— «пошив платьев в Москве» ———
  // Как у мастеров: папка с index.html на каждую пару «вещь × город», чтобы
  // у каждой был свой заголовок, а не общий пустой шаблон
  const landingTemplatePath = join(DIST, 'poshiv', '[slug].html');
  const landingTemplate = existsSync(landingTemplatePath)
    ? await readFile(landingTemplatePath, 'utf8')
    : null;
  let landingsWritten = 0;
  if (landingTemplate) {
    const landingCities = [
      ...new Set(masters.map((m) => m.profiles?.city?.trim()).filter(Boolean)),
    ];
    for (const city of landingCities) {
      for (const service of LANDING_SERVICES) {
        const slug = `${service.slug}-${citySlug(city)}`;
        const html = inject(landingTemplate, {
          head: headTags({
            title: `Пошив ${service.what} на заказ в городе ${city} — ${SITE_NAME}`,
            description:
              `Портные и ателье, которые шьют ${service.what} по вашим меркам в городе ${city}. ` +
              'Портфолио, цены и отзывы — выберите мастера и отправьте заявку.',
            canonical: `${SITE}/poshiv/${slug}`,
          }),
        });
        await mkdir(join(DIST, 'poshiv', slug), { recursive: true });
        await writeFile(join(DIST, 'poshiv', slug, 'index.html'), html, 'utf8');
        landingsWritten += 1;
      }
    }
  }
  console.log(`[seo] страниц «пошив … в городе» записано: ${landingsWritten}`);

  // ——— sitemap ———
  /**
   * Страницы «пошив платьев в Москве» — по одной на пару «вещь × город».
   *
   * Города берём из мастеров, а не из справочника: страница без единого
   * мастера обещает то, чего нет, и поисковики наказывают за это быстрее,
   * чем люди успевают на неё зайти.
   */
  const cities = [...new Set(masters.map((m) => m.profiles?.city?.trim()).filter(Boolean))];
  const landings = cities.flatMap((city) =>
    LANDING_SERVICES.map((s) => ({
      loc: `${SITE}/poshiv/${s.slug}-${citySlug(city)}`,
      priority: '0.7',
    })),
  );

  const urls = [
    // Главная витрины — она объясняет, что это за площадка, и с неё начинают
    { loc: `${SITE}/home`, priority: '1.0' },
    { loc: `${SITE}/catalog`, priority: '0.9' },
    { loc: `${SITE}/repair`, priority: '0.8' },
    { loc: `${SITE}/privacy`, priority: '0.3' },
    ...landings,
    ...masters.map((m) => ({
      loc: `${SITE}/m/${m.id}`,
      priority: '0.8',
      lastmod: m.updated_at ? String(m.updated_at).slice(0, 10) : undefined,
    })),
  ];

  const sitemap =
    `<?xml version="1.0" encoding="UTF-8"?>` +
    `<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">` +
    urls
      .map(
        (u) =>
          `<url><loc>${u.loc}</loc>` +
          (u.lastmod ? `<lastmod>${u.lastmod}</lastmod>` : '') +
          `<priority>${u.priority}</priority></url>`,
      )
      .join('') +
    `</urlset>`;
  await writeFile(join(DIST, 'sitemap.xml'), sitemap, 'utf8');

  // ——— robots ———
  // Экраны за входом закрываем: показывать их в выдаче нечего, а роботу
  // незачем тратить на них обход
  const robots =
    `User-agent: *\n` +
    `Allow: /\n` +
    `Disallow: /client/\n` +
    `Disallow: /master/\n` +
    `Disallow: /admin\n` +
    `Disallow: /login\n` +
    `Disallow: /register\n` +
    `Disallow: /forgot-password\n` +
    `Disallow: /complete-profile\n` +
    `Disallow: /continue\n\n` +
    `Sitemap: ${SITE}/sitemap.xml\n`;
  await writeFile(join(DIST, 'robots.txt'), robots, 'utf8');

  console.log(
    `[seo] sitemap.xml (${urls.length} адресов, из них ${landings.length} по городам) и robots.txt готовы`,
  );
}

main().catch((error) => {
  // Разметка важна, но не важнее самого сайта: если Supabase недоступен,
  // деплой должен пройти
  console.warn('[seo] пропускаю пререндер:', error.message);
  process.exit(0);
});
