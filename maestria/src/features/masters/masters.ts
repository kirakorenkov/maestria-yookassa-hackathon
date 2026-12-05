import { copySet, shareInFlight } from '@/lib/in-flight';
import { layoutVariants } from '@/lib/keyboard-layout';
import { supabase } from '@/lib/supabase';

import { coversAudience, coversService } from './services';
import { type MasterCard, type MasterProfile, type PortfolioItem } from './types';

/**
 * Виден ли мастер клиентам: новый мастер — только после проверки
 * документов (supabase/MASTER_DOCUMENTS.sql).
 *
 * Правило живёт здесь, а не в запросе: пока SQL не применён, колонок нет,
 * и фильтр в запросе ронял бы весь каталог. Нет колонок — поля пустые, и
 * все мастера видны, как раньше. Мастера, заведённые до проверки,
 * отмечены в базе как не требующие её.
 */
export function hiddenFromCatalog(m: {
  needs_documents?: boolean | null;
  documents_verified_at?: string | null;
}): boolean {
  return m.needs_documents === true && !m.documents_verified_at;
}

/**
 * Кого не показывать — для лент работ: там строки из портфолио, и карточки
 * мастера рядом нет. Одним запросом на все ленты экрана.
 */
async function hiddenMasterIdsOnce(): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('master_profiles')
    .select('id')
    .eq('needs_documents', true)
    .is('documents_verified_at', null);
  if (error || !data) return new Set();
  return new Set((data as { id: string }[]).map((r) => r.id));
}
const hiddenMasterIds = shareInFlight(hiddenMasterIdsOnce, copySet);

async function withoutHidden<T extends { master_id: string }>(items: T[]): Promise<T[]> {
  if (items.length === 0) return items;
  const hidden = await hiddenMasterIds();
  return hidden.size ? items.filter((i) => !hidden.has(i.master_id)) : items;
}

export interface CatalogFilters {
  city?: string;
  specialization?: string;
  service?: string;
}

/**
 * Каталог: список мастеров с базовыми полями профиля.
 *
 * Отбор идёт по роли в профиле, а не по наличию карточки. Карточка остаётся
 * у того, кто ушёл в клиенты, — специально, чтобы при возвращении портфолио
 * и отзывы были на месте. Но в витрине такого человека быть не должно:
 * заявку он не примет.
 */
export async function getMasters(filters: CatalogFilters = {}): Promise<MasterCard[]> {
  let query = supabase
    .from('master_profiles')
    .select('*, profiles!inner(full_name, city, avatar_url, role)')
    .eq('profiles.role', 'master')
    .order('rating', { ascending: false })
    .order('created_at', { ascending: false });

  if (filters.city?.trim()) {
    query = query.ilike('profiles.city', `%${filters.city.trim()}%`);
  }

  const { data, error } = await query;
  if (error || !data) return [];
  const masters = (data as unknown as MasterCard[]).filter((m) => !hiddenFromCatalog(m));

  // Фильтры «Что шьют» и «Для кого» считаем здесь, а не в запросе: мастер с
  // «любыми типами» не хранит тегов, а «Унисекс» должен проходить любой фильтр
  // по аудитории — contains(...) отсекал бы и того, и другого. Правила — в services.ts.
  const service = filters.service?.trim();
  const audience = filters.specialization?.trim();
  let out = masters;
  if (service) out = out.filter((m) => coversService(m, service));
  if (audience) out = out.filter((m) => coversAudience(m, audience));
  return out;
}

/**
 * Карточки мастеров по списку id — для избранного.
 *
 * Порядок задаёт вызывающий: в избранном он свой (по дате отметки), и
 * сортировка по рейтингу здесь была бы не к месту. Мастера, переставшие
 * шить, из выдачи выпадают сами — `profiles.role` проверяется тем же
 * условием, что и в каталоге.
 */
export async function getMastersByIds(ids: string[]): Promise<MasterCard[]> {
  if (ids.length === 0) return [];

  const { data, error } = await supabase
    .from('master_profiles')
    .select('*, profiles!inner(full_name, city, avatar_url, role)')
    .eq('profiles.role', 'master')
    .in('id', ids);

  if (error || !data) return [];
  return data as unknown as MasterCard[];
}

// Одна карточка мастера по id. Тоже только для тех, кто сейчас мастер:
// иначе страница по старой ссылке предлагала бы заказать у человека,
// который больше не шьёт.
export async function getMaster(id: string): Promise<MasterCard | null> {
  const { data, error } = await supabase
    .from('master_profiles')
    .select('*, profiles!inner(full_name, city, avatar_url, role)')
    .eq('profiles.role', 'master')
    .eq('id', id)
    .single();

  if (error || !data) return null;
  return data as unknown as MasterCard;
}

// Профиль мастера для редактирования (свой)
export async function getMyMasterProfile(userId: string): Promise<MasterProfile | null> {
  const { data, error } = await supabase
    .from('master_profiles')
    .select('*')
    .eq('id', userId)
    .maybeSingle();

  if (error || !data) return null;
  return data as MasterProfile;
}

export interface MasterProfileInput {
  /** Станция метро и способы передачи вещи — важнее всего для ремонта */
  metro: string | null;
  district: string | null;
  pickup: string[];
  specializations: string[];
  services: string[];
  work_styles: string[];
  works_any_type: boolean;
  exclusions: string[];
  bio: string;
  experience_years: number;
  price_from: number | null;
  price_to: number | null;
  turnaround_days: number | null;
  accepts_orders: boolean;
  /** Обычно ткань покупает мастер — видно в каталоге, подставляется в заказ */
  fabric_by_master: boolean;
}

// Создать/обновить свою карточку мастера
export async function upsertMasterProfile(
  userId: string,
  input: MasterProfileInput,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('master_profiles')
    .upsert({ id: userId, ...input, updated_at: new Date().toISOString() });
  return { error: error as Error | null };
}

/**
 * Пауза приёма заявок — точечно, одним полем.
 *
 * Через `upsertMasterProfile` этого делать нельзя: он ждёт карточку целиком и
 * при частичном наборе затрёт остальное (так уже терялся телефон). Здесь
 * меняется ровно одно поле, всё прочее база не трогает.
 */
export async function setAcceptsOrders(
  userId: string,
  accepts: boolean,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('master_profiles')
    .update({ accepts_orders: accepts, updated_at: new Date().toISOString() })
    .eq('id', userId);
  return { error: error as Error | null };
}

// --- Портфолио ---

/** Сколько работ мастер может держать в витрине. */
export const FEATURED_LIMIT = 6;

/**
 * Работы мастера: сначала витрина, потом свежие.
 *
 * limit нужен карточке: она грузила портфолио целиком, и у мастера с
 * полусотней работ страница тянула десятки мегабайт фотографий — на телефоне
 * в дороге она просто не открывалась. Без limit (портфолио самого мастера)
 * поведение прежнее.
 */
export async function getPortfolio(masterId: string, limit?: number): Promise<PortfolioItem[]> {
  let query = supabase
    .from('portfolio')
    .select('*')
    .eq('master_id', masterId)
    // Витрина вперёд, внутри неё и после неё — по дате. Мастер, который
    // ничего не отметил, получает прежний порядок: false у всех, значит
    // сортировка целиком ложится на дату
    .order('featured', { ascending: false })
    .order('created_at', { ascending: false });

  if (limit !== undefined) query = query.limit(limit);

  const { data, error } = await query;
  if (error || !data) return [];
  return data as PortfolioItem[];
}

/**
 * Сколько всего работ у мастера.
 *
 * Отдельный запрос вместо длины списка: список теперь обрезан, и по нему
 * нельзя написать «Все работы (52)» — а именно это число решает, показывать
 * кнопку вообще или нет.
 */
/**
 * Отметить работу как витринную или снять отметку.
 *
 * Предел проверяет вызывающий экран: там он может объяснить человеку, почему
 * седьмую отметить нельзя. Здесь молча обрезать нечестно — мастер нажал бы
 * и не понял, почему ничего не произошло.
 */
export async function setPortfolioFeatured(id: string, featured: boolean) {
  return supabase.from('portfolio').update({ featured }).eq('id', id);
}

export async function getPortfolioCount(masterId: string): Promise<number> {
  const { count, error } = await supabase
    .from('portfolio')
    .select('id', { count: 'exact', head: true })
    .eq('master_id', masterId);

  return error ? 0 : (count ?? 0);
}

/** Первые работы мастера и сколько их всего — для карточки в каталоге. */
export interface PortfolioPreview {
  photos: string[];
  total: number;
}

/**
 * Превью портфолио сразу по списку мастеров.
 *
 * Карточка в каталоге без работ — это строка текста: имя, услуги, цена.
 * По ней нельзя выбрать портного, можно только сравнить цифры, а шьют
 * все по-разному. Три фотографии отвечают на главный вопрос каталога
 * («как он шьёт») до открытия карточки.
 *
 * Один запрос на весь список, а не по запросу на карточку: двадцать
 * карточек — двадцать запросов, и список моргает, пока они долетают.
 * Ограничение «три на мастера» ставим здесь, а не в базе: у Postgres для
 * этого нужен либо оконный запрос через RPC, либо `limit` в подзапросе,
 * которого в PostgREST нет. Забираем три поля и режем на месте.
 */
export async function getPortfolioPreviews(
  masterIds: string[],
  perMaster = 3,
): Promise<Record<string, PortfolioPreview>> {
  if (masterIds.length === 0) return {};

  const { data, error } = await supabase
    .from('portfolio')
    .select('master_id, photo_url, featured, created_at')
    .in('master_id', masterIds)
    // Тот же порядок, что на странице мастера: витрина вперёд. Иначе в
    // каталоге он показан одними работами, а внутри — другими
    .order('featured', { ascending: false })
    .order('created_at', { ascending: false })
    .limit(1000);

  if (error || !data) return {};

  const map: Record<string, PortfolioPreview> = {};
  for (const row of data as { master_id: string; photo_url: string }[]) {
    const entry = (map[row.master_id] ??= { photos: [], total: 0 });
    entry.total += 1;
    if (entry.photos.length < perMaster) entry.photos.push(row.photo_url);
  }
  return map;
}

// Работа мастера вместе с его именем и аватаром — для ленты на главной
export interface RecentWork extends PortfolioItem {
  /** Город — подпись под работой на главной: «Имя · Москва» */
  profiles: { full_name: string; avatar_url: string | null; city: string | null } | null;
}

/**
 * Сколько всего работ выложено на площадке.
 *
 * Для строки с цифрами на витрине. Считаем в базе, а не длиной списка на
 * главной: там всего восемь штук, и «8 работ» было бы не показателем
 * площадки, а размером ленты.
 *
 * Запрос без строк — только счёт: фотографии для этого числа не нужны.
 */
export async function getPortfolioTotal(): Promise<number> {
  const { count, error } = await supabase
    .from('portfolio')
    .select('*', { count: 'exact', head: true });

  if (error) return 0;
  return count ?? 0;
}

// Свежие работы всех мастеров — для ленты на главной клиента. Пагинация по offset.
/**
 * Работы под посадочную страницу: этот вид вещи в этом городе.
 *
 * Страница «пошив платьев в Москве» показывала только список мастеров —
 * имена, рейтинги и цены, ни одной вещи. А человек пришёл по запросу
 * «сшить платье» и решает глазами: платья ему и надо показать. Берём из
 * настоящего портфолио, а не из стока — в этом весь смысл.
 *
 * Совпадение ищем и по тегам, и по названию: теги ставят не все, а
 * подписывают работы почти всегда.
 */
export async function getPortfolioByServiceAndCity(
  service: string,
  city: string,
  limit = 8,
): Promise<RecentWork[]> {
  const value = service.trim();
  if (!value) return [];

  const { data, error } = await supabase
    .from('portfolio')
    .select('*, profiles!inner(full_name, avatar_url, city)')
    .eq('profiles.city', city)
    // contains для массива тегов, ilike — для подписи
    .or(`tags.cs.{"${value.replace(/"/g, '')}"},title.ilike."%${value.replace(/"/g, '')}%"`)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return withoutHidden(data as unknown as RecentWork[]);
}

export async function getRecentPortfolio(limit: number, offset: number): Promise<RecentWork[]> {
  const { data, error } = await supabase
    .from('portfolio')
    .select('*, profiles(full_name, avatar_url, city)')
    .order('created_at', { ascending: false })
    .range(offset, offset + limit - 1);

  if (error || !data) return [];
  return withoutHidden(data as unknown as RecentWork[]);
}

/**
 * Тасование Фишера—Йетса, на месте.
 *
 * Идём с конца и меняем текущий элемент со случайным из необработанных. В
 * отличие от `sort(() => Math.random() - 0.5)`, который выглядит короче, здесь
 * все перестановки действительно равновероятны.
 */
export function shuffle<T>(items: T[]): T[] {
  for (let i = items.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [items[i], items[j]] = [items[j], items[i]];
  }
  return items;
}

/**
 * Работы для витрины — вперемешку, а не по дате загрузки.
 *
 * Портфолио мастер заливает за один присест, поэтому лента по времени
 * показывает подряд работы одного человека: со стороны витрина читается как
 * «здесь один мастер и десять его платьев». Берём пул свежих работ и тасуем.
 *
 * Для конечных лент. Бесконечная лента у клиента тасует каждую пришедшую
 * страницу отдельно (`shuffle` прямо на месте): менять порядок глобально там
 * нельзя — между запросами страниц он разъехался бы, и работы начали бы
 * повторяться и пропадать.
 */
export async function getShuffledPortfolio(count: number, pool = 40): Promise<RecentWork[]> {
  const items = await getRecentPortfolio(pool, 0);
  return shuffle(items).slice(0, count);
}

/**
 * Поиск по работам: человек ищет вещь, а не человека.
 *
 * «Хочу такое платье» — нормальная отправная точка, и отвечать на неё списком
 * незнакомых имён рано: по именам выбрать нельзя, по фотографиям можно.
 * Поэтому ищем по названиям и описаниям работ, а к мастеру человек переходит
 * уже с карточки понравившейся вещи.
 *
 * Раскладку исправляем молча: «gkfnmt» вместо «платье» набирают чаще, чем
 * кажется, и показать на это пустой экран — потерять человека на ровном месте.
 */
export async function searchPortfolio(query: string, limit = 40): Promise<RecentWork[]> {
  const q = query.trim();
  if (!q) return [];

  /**
   * Значение берём в кавычки, а не вычищаем из него запятые.
   *
   * В синтаксисе фильтров PostgREST запятая разделяет условия, и запрос
   * «юбка, длинная» возвращал не пустой список, а ошибку разбора. Соблазн
   * вырезать запятые ломает исправление раскладки: «рубашка», набранная
   * латиницей, — это `he,firf`, и без запятой от неё ничего не остаётся.
   * В кавычках запятая безопасна, а `%` по-прежнему подстановка.
   */
  const quoted = (s: string) => `"${s.replace(/["\\]/g, ' ')}"`;

  const variants = [q, ...layoutVariants(q)].filter(Boolean);
  const or = variants
    .flatMap((v) => [`title.ilike.${quoted(`%${v}%`)}`, `description.ilike.${quoted(`%${v}%`)}`])
    .join(',');

  const { data, error } = await supabase
    .from('portfolio')
    .select('*, profiles(full_name, avatar_url, city)')
    .or(or)
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return withoutHidden(data as unknown as RecentWork[]);
}

/**
 * Все теги, которые мастера уже использовали в работах.
 *
 * Нужны как подсказки при вводе своего варианта: если кто-то завёл «Корсеты»,
 * второму незачем изобретать «корсет» — иначе фильтр по тегам разъедется на
 * синонимы и перестанет что-либо находить.
 *
 * Различать значения приходится здесь: тег лежит в массиве, а группировки по
 * элементам массива у PostgREST нет. Объёмы такие, что это дешевле отдельной
 * функции в базе, но при десятках тысяч работ запрос придётся переносить туда.
 */
export async function getUsedPortfolioTags(limit = 500): Promise<string[]> {
  const { data, error } = await supabase
    .from('portfolio')
    .select('tags')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];

  // Схлопываем по нижнему регистру, наружу отдаём первое написание: список
  // из «Платья» и «платья» подсказкой быть не может
  const seen = new Map<string, string>();
  for (const row of data as { tags: string[] | null }[]) {
    for (const tag of row.tags ?? []) {
      const key = tag.trim().toLowerCase();
      if (key && !seen.has(key)) seen.set(key, tag.trim());
    }
  }
  return [...seen.values()];
}

export async function addPortfolioItem(
  masterId: string,
  photoUrl: string,
  title: string,
  tags: string[],
  description: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('portfolio').insert({
    master_id: masterId,
    photo_url: photoUrl,
    title: title || null,
    tags,
    description: description || null,
  });
  return { error: error as Error | null };
}

// Редактирование существующей работы (фото не меняем)
export async function updatePortfolioItem(
  id: string,
  fields: { title: string; description: string; tags: string[] },
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('portfolio')
    .update({
      title: fields.title || null,
      description: fields.description || null,
      tags: fields.tags,
    })
    .eq('id', id);
  return { error: error as Error | null };
}

export async function deletePortfolioItem(id: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('portfolio').delete().eq('id', id);
  return { error: error as Error | null };
}
