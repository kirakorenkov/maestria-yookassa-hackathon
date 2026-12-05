import { decode } from 'base64-arraybuffer';

import { supabase } from './supabase';
import { thumbPath } from './thumbs';

const EXT_TO_MIME: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
};

// Загружает base64-картинку в бакет, возвращает публичный URL
export async function uploadImage(
  bucket: string,
  path: string,
  base64: string,
  ext: string,
  upsert = true, // по умолчанию как раньше; для уникальных имён можно передать false
): Promise<{ url: string | null; error: Error | null }> {
  const contentType = EXT_TO_MIME[ext] ?? 'image/jpeg';

  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, decode(base64), { contentType, upsert });

  if (error) return { url: null, error: error as Error };

  const { data } = supabase.storage.from(bucket).getPublicUrl(path);
  // ?t=... сбивает кэш CDN, чтобы новое фото показалось сразу
  return { url: `${data.publicUrl}?t=${Date.now()}`, error: null };
}

/**
 * Кладёт уменьшенную копию рядом с оригиналом.
 *
 * Отдельной колонки в базе у копии нет — её адрес выводится из адреса
 * оригинала (см. lib/thumbs), поэтому загрузить её достаточно по
 * договорённому пути и ничего не запоминать.
 *
 * Ошибку проглатываем намеренно: копия — удобство, а не содержание. Если она
 * не легла, показ возьмёт оригинал, и человек этого даже не заметит. Ронять
 * из-за неё отправку фотографии было бы куда хуже.
 *
 * Копию сохраняем как JPEG независимо от расширения оригинала: делает её
 * ImageManipulator, и на выходе у него JPEG. Имя остаётся прежним (thumb_
 * плюс имя оригинала) — иначе адрес не вывести обратно.
 */
export async function uploadThumb(bucket: string, path: string, thumb: string | null) {
  if (!thumb) return;
  try {
    await supabase.storage
      .from(bucket)
      .upload(thumbPath(path), decode(thumb), { contentType: 'image/jpeg', upsert: true });
  } catch {
    // см. пояснение выше
  }
}

/**
 * Загружает картинку в ЗАКРЫТЫЙ бакет и возвращает путь, а не ссылку.
 *
 * У закрытого бакета публичная ссылка не работает, поэтому хранить её незачем:
 * храним путь, а ссылку выдают по требованию (или смотрят в Dashboard).
 * upsert выключен — совпадение имён должно быть ошибкой, а не тихой заменой
 * чужого файла.
 */
export async function uploadPrivateImage(
  bucket: string,
  path: string,
  base64: string,
  ext: string,
): Promise<{ path: string | null; error: Error | null }> {
  const contentType = EXT_TO_MIME[ext] ?? 'image/jpeg';

  const { error } = await supabase.storage
    .from(bucket)
    .upload(path, decode(base64), { contentType, upsert: false });

  if (error) return { path: null, error: error as Error };
  return { path, error: null };
}

// Загружает произвольный файл (PDF, DOC и т.п.) в бакет, возвращает публичный URL
export async function uploadFile(
  bucket: string,
  path: string,
  data: ArrayBuffer,
  contentType: string,
): Promise<{ url: string | null; error: Error | null }> {
  const { error } = await supabase.storage.from(bucket).upload(path, data, { contentType });
  if (error) return { url: null, error: error as Error };

  const { data: pub } = supabase.storage.from(bucket).getPublicUrl(path);
  return { url: pub.publicUrl, error: null };
}

/**
 * Временные ссылки на файлы закрытого бакета (действуют час).
 *
 * Для случая, когда в базе лежит путь, а показать надо картинку: сама по себе
 * ссылка на закрытый бакет не работает, её должен подписать сервер.
 *
 * Ответ той же длины и в том же порядке, что и запрос: на месте файла, который
 * подписать не удалось (удалён, переименован), стоит null. Выбрасывать такие
 * молча нельзя — остальные ссылки сдвинулись бы и встали не к тем записям.
 */

/**
 * Память о подписанных ссылках.
 *
 * Файлы в закрытых корзинах показываются по временной ссылке, которую
 * выдаёт сервер. Раньше её просили заново при каждом показе — на каждое
 * открытие вкладки, на каждый возврат к списку заказов. Отсюда и «фотографии
 * подгружаются долго»: сначала запрос за подписью, и только потом сама
 * картинка.
 *
 * Причём хуже: подпись каждый раз новая, а значит новым получается и адрес
 * картинки. Для браузера это другой файл — он выбрасывает уже скачанное и
 * качает то же самое заново. Ровно поэтому фотографии «грузились» даже там,
 * где их только что показывали.
 *
 * Помним ссылку 50 минут при часе жизни: десять минут в запасе на случай,
 * если человек откроет фото ровно на границе.
 *
 * В БРАУЗЕРЕ память переживает перезагрузку страницы. Без этого она пустела
 * при каждом открытии сайта, и первые секунды на месте каждой фотографии
 * было пустое окно: сначала запрос за подписью, и только потом сама
 * картинка. В приложении писать на диск незачем — оно не перезапускается
 * при переходе между экранами, а память в нём и так живёт весь сеанс.
 *
 * Хранить подписи на устройстве человека не опаснее, чем держать их в
 * памяти той же вкладки: они уже выданы ему и только ему, живут час, и
 * просроченные выбрасываются при чтении.
 */
const SIGNED_TTL_MS = 50 * 60 * 1000;
const SIGN_SECONDS = 3600;

type SignedEntry = { url: string; until: number };

const STORE_KEY = 'maestria.signed';
/** Только в браузере: см. пояснение выше */
const PERSIST = typeof window !== 'undefined' && typeof window.localStorage !== 'undefined';

function loadPersisted(): Map<string, SignedEntry> {
  if (!PERSIST) return new Map();
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return new Map();
    const now = Date.now();
    const parsed = JSON.parse(raw) as Record<string, SignedEntry>;
    // Просроченное не поднимаем вовсе: иначе хранилище растёт мусором
    return new Map(Object.entries(parsed).filter(([, v]) => v && v.until > now));
  } catch {
    // Хранилище может быть закрыто настройками браузера или занято чужим
    // значением — тогда просто работаем без него, как раньше
    return new Map();
  }
}

const signedCache = loadPersisted();

/**
 * Запись на диск отложена до конца текущей задачи.
 *
 * Подписи приходят пачкой, и без отсрочки мы бы сериализовали весь список
 * столько раз, сколько в нём ссылок, — ровно в тот момент, когда экран
 * рисует фотографии.
 */
let saveQueued = false;
function persist(): void {
  if (!PERSIST || saveQueued) return;
  saveQueued = true;
  Promise.resolve().then(() => {
    saveQueued = false;
    try {
      const now = Date.now();
      const alive: Record<string, SignedEntry> = {};
      for (const [k, v] of signedCache) if (v.until > now) alive[k] = v;
      window.localStorage.setItem(STORE_KEY, JSON.stringify(alive));
    } catch {
      // Место кончилось или запись запрещена — память во вкладке всё равно
      // работает, просто не переживёт перезагрузку
    }
  });
}

function cacheKey(bucket: string, path: string, downloadName?: string): string {
  return `${bucket}|${path}|${downloadName ?? ''}`;
}

function readSigned(bucket: string, path: string, downloadName?: string): string | null {
  const hit = signedCache.get(cacheKey(bucket, path, downloadName));
  if (!hit) return null;
  if (hit.until <= Date.now()) {
    signedCache.delete(cacheKey(bucket, path, downloadName));
    persist();
    return null;
  }
  return hit.url;
}

function writeSigned(bucket: string, path: string, url: string, downloadName?: string): void {
  signedCache.set(cacheKey(bucket, path, downloadName), {
    url,
    until: Date.now() + SIGNED_TTL_MS,
  });
  persist();
}

/**
 * Что уже известно — без запроса и без ожидания.
 *
 * Нужно экранам, чтобы нарисовать фотографии в первом же кадре: сам запрос
 * за подписью асинхронный, и даже когда отвечать нечего, ответ приходит
 * кадром позже — на этот кадр на месте фотографии видно пустое окно.
 */
export function readSignedUrls(bucket: string, paths: string[]): (string | null)[] {
  return paths.map((p) => (p ? readSigned(bucket, p) : null));
}

/** Забыть подписи корзины — после удаления или замены файла. */
export function forgetSignedUrls(bucket?: string): void {
  if (!bucket) {
    signedCache.clear();
    persist();
    return;
  }
  for (const key of [...signedCache.keys()]) {
    if (key.startsWith(`${bucket}|`)) signedCache.delete(key);
  }
  persist();
}

export async function createSignedUrls(
  bucket: string,
  paths: string[],
  seconds = SIGN_SECONDS,
): Promise<(string | null)[]> {
  if (paths.length === 0) return [];

  // Спрашиваем только то, чего нет в памяти. Обычный случай возврата на
  // экран — все ссылки уже известны, и запроса не будет вовсе
  const missing = [...new Set(paths.filter((p) => !readSigned(bucket, p)))];

  if (missing.length > 0) {
    const { data, error } = await supabase.storage.from(bucket).createSignedUrls(missing, seconds);
    if (!error && data) {
      data.forEach((item, i) => {
        const url = item.signedUrl;
        if (url) writeSigned(bucket, missing[i], url);
      });
    }
  }

  return paths.map((p) => readSigned(bucket, p));
}

/**
 * Свежая ссылка на файл из переписки с поддержкой (бакет закрытый).
 *
 * downloadName — исходное имя файла: в хранилище путь состоит из безопасных
 * символов, и без подсказки файл скачался бы под техническим именем.
 */
export async function resolveSupportFileUrl(path: string, downloadName?: string): Promise<string> {
  if (!path) return path;
  const known = readSigned('support-attachments', path, downloadName);
  if (known) return known;

  const { data } = await supabase.storage
    .from('support-attachments')
    .createSignedUrl(path, SIGN_SECONDS, downloadName ? { download: downloadName } : undefined);

  if (data?.signedUrl) {
    writeSigned('support-attachments', path, data.signedUrl, downloadName);
    return data.signedUrl;
  }
  return path;
}

// Превращает сохранённую ссылку (или путь) на фото заказа в свежую подписанную ссылку
// (действует ~1 час). Публичные бакеты (портфолио/аватары) возвращаются как есть.
//
// downloadName — исходное имя файла. В хранилище путь обязан быть из безопасных
// символов, поэтому «ТЗ дашборд PowerBI.docx» лежит там как «___________PowerBI.docx»,
// и без этой подсказки человек скачивал файл именно с таким именем.
/**
 * Путь внутри закрытой корзины заказов — или null, если ссылка открытая.
 *
 * Вынесено наружу, чтобы подписывать пачками: список из десяти фотографий
 * это один запрос за десятью подписями, а не десять запросов.
 */
export function orderPhotoPath(stored: string): string | null {
  if (!stored) return null;
  const marker = '/order-photos/';
  const isOrderPhoto = stored.includes(marker) || !stored.startsWith('http');
  if (!isOrderPhoto) return null;

  let path = stored;
  const i = stored.indexOf(marker);
  if (i >= 0) path = stored.slice(i + marker.length);
  return path.split('?')[0]; // отрезаем ?t=...
}

export async function resolveOrderPhotoUrl(stored: string, downloadName?: string): Promise<string> {
  if (!stored) return stored;
  const marker = '/order-photos/';
  // Ссылки из открытых корзин (например, review-photos) отдаём как есть:
  // подписывать открытый файл нечем и незачем, а попытка это сделать
  // возвращала гостю 400 и прятала фотографию
  const isOrderPhoto = stored.includes(marker) || !stored.startsWith('http');
  if (!isOrderPhoto) return stored;

  let path = stored;
  const i = stored.indexOf(marker);
  if (i >= 0) path = stored.slice(i + marker.length);
  path = path.split('?')[0]; // отрезаем ?t=...

  const known = readSigned('order-photos', path, downloadName);
  if (known) return known;

  const { data } = await supabase.storage
    .from('order-photos')
    .createSignedUrl(path, SIGN_SECONDS, downloadName ? { download: downloadName } : undefined);

  if (data?.signedUrl) {
    writeSigned('order-photos', path, data.signedUrl, downloadName);
    return data.signedUrl;
  }
  return stored;
}
