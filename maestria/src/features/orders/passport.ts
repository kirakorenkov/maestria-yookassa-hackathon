import { supabase } from '@/lib/supabase';

/**
 * Паспорт вещи — страница сшитой вещи, которой можно поделиться.
 *
 * Намеренно не показывает заказ. В заказе имя клиента, его мерки, цена и
 * переписка; здесь только то, что клиент сам решил рассказать о своей вещи.
 * Поэтому это отдельная запись, а не выборка из orders.
 */
export interface ItemPassport {
  id: string;
  order_id: string;
  master_id: string | null;
  title: string;
  fabric: string | null;
  care: string | null;
  note: string | null;
  photos: string[];
  /** Ссылка для показа. Пусто — паспорт видят только участники заказа */
  public_token: string | null;
  created_at: string;
  updated_at: string | null;
}

/** Паспорт с именем мастера — для публичной страницы, где заказ читать нельзя. */
export interface PublicPassport extends Pick<ItemPassport, 'title' | 'fabric' | 'care' | 'note' | 'photos' | 'master_id'> {
  master: { full_name: string; avatar_url: string | null } | null;
}

export async function getPassportByOrder(orderId: string): Promise<ItemPassport | null> {
  const { data, error } = await supabase
    .from('item_passports')
    .select('*')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error || !data) return null;
  return data as ItemPassport;
}

/**
 * Паспорт по ссылке — то, что видит человек, которому её переслали.
 *
 * Ищем по токену, а не по id: id перебирается, случайный токен — нет.
 * Функция отдаёт только сведения для показа на бирке и имя мастера.
 */
export async function getPassportByToken(token: string): Promise<PublicPassport | null> {
  const passport = await supabase.rpc('get_item_passport', { p_token: token });
  if (passport.error?.code !== 'PGRST202') {
    return passport.error ? null : (passport.data as PublicPassport | null);
  }

  // Пока новый SQL не применён, сохраняем чтение бирки старым способом.
  const { data, error } = await supabase
    .from('item_passports')
    .select('*, master:profiles!item_passports_master_id_fkey(full_name, avatar_url)')
    .eq('public_token', token)
    .maybeSingle();

  if (error || !data) return null;
  return data as unknown as PublicPassport;
}

/**
 * Паспорта сразу по списку заказов — одним запросом.
 *
 * «Мои вещи» показывают десяток карточек, и по каждой надо знать, заведён ли
 * паспорт и открыт ли он. Отдельный запрос на карточку превратил бы открытие
 * экрана в десять походов в сеть.
 */
export async function getPassportsForOrders(
  orderIds: string[],
): Promise<Record<string, ItemPassport>> {
  if (orderIds.length === 0) return {};

  const { data, error } = await supabase
    .from('item_passports')
    .select('*')
    .in('order_id', orderIds);

  if (error || !data) return {};

  const byOrder: Record<string, ItemPassport> = {};
  for (const row of data as ItemPassport[]) byOrder[row.order_id] = row;
  return byOrder;
}

export async function savePassport(input: {
  orderId: string;
  masterId: string;
  title: string;
  fabric: string | null;
  care: string | null;
  note: string | null;
  photos: string[];
}) {
  return supabase
    .from('item_passports')
    .upsert(
      {
        order_id: input.orderId,
        master_id: input.masterId,
        title: input.title,
        fabric: input.fabric,
        care: input.care,
        note: input.note,
        photos: input.photos,
        updated_at: new Date().toISOString(),
      },
      { onConflict: 'order_id' },
    )
    .select()
    .single();
}

/**
 * Опубликовать паспорт или снять публикацию.
 *
 * В новой базе токен ставит сама база. Прежняя база получала его от приложения.
 * При снятии публикации в обеих версиях обнуляется то же поле.
 */
export async function setPassportPublic(id: string, publish: boolean) {
  return supabase
    .from('item_passports')
    .update({ public_token: publish ? randomToken() : null })
    .eq('id', id)
    .select()
    .single();
}

function randomToken(): string {
  // crypto.randomUUID есть и в браузере, и в Hermes на телефоне
  if (typeof crypto !== 'undefined' && 'randomUUID' in crypto) return crypto.randomUUID();

  // Запасной путь — на случай старого окружения без crypto
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
  });
}

/**
 * Адрес бирки для показа.
 *
 * Порядок важен. Сначала EXPO_PUBLIC_SITE_URL — он задан в сборке сайта и
 * даёт настоящий адрес. Если его нет (а локально его нет), берём адрес
 * открытой страницы: на localhost получится localhost, и ссылку хотя бы
 * можно проверить. И только если не нашлось ничего — боевой адрес.
 *
 * Без этого получался путь «/v/<токен>» без имени сайта: скопировать такое
 * можно, а отправить нельзя — у получателя оно никуда не ведёт.
 */
const FALLBACK_SITE = 'https://sewing-market-place.vercel.app';

export function passportUrl(token: string): string {
  const configured = process.env.EXPO_PUBLIC_SITE_URL?.replace(/\/$/, '');
  const fromBrowser =
    typeof window !== 'undefined' && window.location?.origin ? window.location.origin : null;

  return `${configured || fromBrowser || FALLBACK_SITE}/v/${token}`;
}
