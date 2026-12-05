import { supabase } from '@/lib/supabase';

/**
 * Прайс мастера: ремонт, подшив, подгонка.
 *
 * Пошив с нуля — редкая покупка, раз в сезон. Между ними человек ходит к
 * портному чаще: подшить брюки, заменить молнию, ушить пиджак. Этих денег
 * площадка не видела вовсе, хотя мастер как раз ими и живёт между большими
 * заказами.
 *
 * И это же решает проблему первого заказа: отдать незнакомому человеку
 * сорок тысяч за пальто страшно, восемьсот рублей за подшив — нет. Кто
 * принёс брюки и остался доволен, вернётся с пальто.
 */

export interface MasterService {
  id: string;
  master_id: string;
  title: string;
  /** Цена «от»: точную мастер назовёт, увидев вещь */
  price_from: number;
  days: number | null;
  note: string | null;
  sort: number;
  created_at: string;
}

/**
 * Типовые работы для подсказки.
 *
 * Мастер выбирает из списка или пишет своё — справочник не ограничивает, а
 * избавляет от чистого листа. Порядок по частоте: подшив и молния составляют
 * большую часть обращений в любом ателье.
 */
export const REPAIR_PRESETS: { title: string; price: number; days: number }[] = [
  { title: 'Подшив брюк', price: 800, days: 2 },
  { title: 'Подшив джинсов с сохранением шва', price: 1200, days: 2 },
  { title: 'Замена молнии в брюках или юбке', price: 1000, days: 3 },
  { title: 'Замена молнии в куртке', price: 2000, days: 4 },
  { title: 'Ушить по фигуре (платье, рубашка)', price: 1500, days: 3 },
  { title: 'Ушить пиджак', price: 2500, days: 5 },
  { title: 'Замена подкладки', price: 3000, days: 7 },
  { title: 'Укоротить рукава', price: 1200, days: 3 },
  { title: 'Штопка и художественная реставрация', price: 1500, days: 5 },
  { title: 'Замена резинки, кнопок, пуговиц', price: 500, days: 2 },
  { title: 'Подгонка после похудения', price: 2500, days: 5 },
  { title: 'Ремонт кожи и замши', price: 2000, days: 5 },
];

export async function getMasterServices(masterId: string): Promise<MasterService[]> {
  const { data, error } = await supabase
    .from('master_services')
    .select('*')
    .eq('master_id', masterId)
    .order('sort', { ascending: true })
    .order('created_at', { ascending: true });

  if (error || !data) return [];
  return data as MasterService[];
}

/** Есть ли прайс у списка мастеров — чтобы каталог знал, кому ставить пометку. */
export async function getMastersWithServices(masterIds: string[]): Promise<Set<string>> {
  return new Set((await getServiceTitles(masterIds)).keys());
}

/**
 * Названия работ по каждому мастеру — чтобы поиск в каталоге находил и их.
 *
 * Раньше каталог знал только «у этого мастера прайс есть» и ставил метку.
 * Искать по нему было нельзя: человек набирал «подшив» и не находил никого,
 * хотя подшивают трое. Тем более что со страницы ремонта в каталог теперь
 * приходят ровно с таким запросом — «Замена молнии в куртке».
 */
export async function getServiceTitles(masterIds: string[]): Promise<Map<string, string[]>> {
  if (masterIds.length === 0) return new Map();

  const { data, error } = await supabase
    .from('master_services')
    .select('master_id, title')
    .in('master_id', masterIds);

  if (error || !data) return new Map();

  const byMaster = new Map<string, string[]>();
  for (const row of data as { master_id: string; title: string }[]) {
    const list = byMaster.get(row.master_id) ?? [];
    list.push(row.title);
    byMaster.set(row.master_id, list);
  }
  return byMaster;
}

export async function addMasterService(input: {
  masterId: string;
  title: string;
  priceFrom: number;
  days: number | null;
  note?: string;
}): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('master_services').insert({
    master_id: input.masterId,
    title: input.title,
    price_from: input.priceFrom,
    days: input.days,
    note: input.note?.trim() || null,
  });
  return { error: (error as Error) ?? null };
}

export async function removeMasterService(id: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('master_services').delete().eq('id', id);
  return { error: (error as Error) ?? null };
}

/** «за 2 дня» / «за 5 дней» — срок словами, а не числом в вакууме. */
export function daysLabel(days: number | null): string | null {
  if (!days) return null;
  const mod10 = days % 10;
  const mod100 = days % 100;
  const word =
    mod10 === 1 && mod100 !== 11 ? 'день' : mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14) ? 'дня' : 'дней';
  return `за ${days} ${word}`;
}

/** Что обычно стоит одна работа: вилка по живым прайсам мастеров. */
export interface RepairPrice {
  title: string;
  /** Минимальная и максимальная цена «от» среди мастеров */
  min: number;
  max: number;
  /** Типичный срок в днях — середина среди названных */
  days: number | null;
  /** Сколько мастеров делают эту работу */
  masters: number;
}

/**
 * Прайс площадки на ремонт — из прайсов самих мастеров, а не из справочника.
 *
 * Отдельную таблицу с «типичными ценами» пришлось бы заполнять руками и
 * поддерживать вечно: цены меняются, а справочник — нет, и он быстро начал
 * бы врать в лицо человеку, который по нему пришёл. Живые прайсы врать не
 * могут: это то, что мастера действительно берут сегодня.
 *
 * Работы, которые делает один мастер, тоже показываем: «один мастер за 800 ₽»
 * — честный ответ, а скрывать услугу до тех пор, пока её не заведут трое,
 * значит прятать половину прайса на молодой площадке.
 */
export async function getRepairPricing(): Promise<RepairPrice[]> {
  const { data, error } = await supabase
    .from('master_services')
    .select('title, price_from, days, master_id');

  if (error || !data) return [];

  const rows = data as { title: string; price_from: number; days: number | null; master_id: string }[];
  const byTitle = new Map<string, { prices: number[]; days: number[]; masters: Set<string> }>();

  for (const row of rows) {
    // Ключ по «подшив брюк» и «Подшив брюк» должен быть один: мастера пишут
    // название руками, и регистр с пробелами у всех свой
    const key = row.title.trim().toLowerCase();
    if (!key) continue;

    const bucket = byTitle.get(key) ?? { prices: [], days: [], masters: new Set<string>() };
    bucket.prices.push(row.price_from);
    if (row.days != null) bucket.days.push(row.days);
    bucket.masters.add(row.master_id);
    byTitle.set(key, bucket);
  }

  // Название берём в том виде, как его написал первый мастер: показывать
  // человеку строчными то, что мастер написал с большой буквы, незачем
  const titleCase = new Map<string, string>();
  for (const row of rows) {
    const key = row.title.trim().toLowerCase();
    if (key && !titleCase.has(key)) titleCase.set(key, row.title.trim());
  }

  return [...byTitle.entries()]
    .map(([key, b]) => ({
      title: titleCase.get(key) ?? key,
      min: Math.min(...b.prices),
      max: Math.max(...b.prices),
      days: median(b.days),
      masters: b.masters.size,
    }))
    // Сначала то, что делают чаще: список начинается с подшива и молний, а не
    // с редкой реставрации, которую завёл один мастер
    .sort((a, b) => b.masters - a.masters || a.min - b.min);
}

function median(values: number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)];
}
