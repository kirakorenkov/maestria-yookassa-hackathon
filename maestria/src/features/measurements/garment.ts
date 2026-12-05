import { supabase } from '@/lib/supabase';

/**
 * Мерки по любимой вещи.
 *
 * Снять мерки с себя в одиночку трудно: лента на спине, руки заняты — и
 * половина людей до конца этого не доводит. Зато почти у каждого есть
 * рубашка или брюки, которые сидят хорошо, и вот их измерить легко:
 * разложил на столе и померил линейкой.
 *
 * Мастеру это ценнее, чем кажется: «сшейте как эта, но рукав длиннее» —
 * понятная ему просьба. В мерках вещи уже заложены прибавки на свободу,
 * которые по меркам тела он считал бы сам, гадая о желаемой посадке.
 *
 * С мерками тела их нельзя смешивать: обхват груди тела 92 и обхват груди
 * рубашки 104 — не противоречие, а норма. Поэтому и таблица отдельная.
 */

export type GarmentKind = 'top' | 'bottom';

export interface GarmentMeasurements {
  id: string;
  user_id: string;
  kind: GarmentKind;
  title: string;
  chest: number | null;
  waist: number | null;
  hips: number | null;
  back_length: number | null;
  shoulder: number | null;
  sleeve: number | null;
  sleeve_width: number | null;
  thigh: number | null;
  length: number | null;
  inseam: number | null;
  leg_opening: number | null;
  notes: string | null;
  updated_at: string;
}

/**
 * Поля по типу вещи.
 *
 * Порядок — тот, в котором вещь меряют на столе: сверху вниз. Человек
 * идёт по разложенной рубашке от плеч к низу, и форма не должна гонять
 * его линейкой туда-обратно.
 */
export const GARMENT_FIELDS: Record<
  GarmentKind,
  { key: GarmentField; label: string; hint: string }[]
> = {
  top: [
    {
      key: 'shoulder',
      label: 'Ширина плеч',
      hint: 'от одного плечевого шва до другого, по спинке.',
    },
    {
      key: 'chest',
      label: 'Обхват груди',
      hint: 'измерьте ширину под проймами и умножьте на два — это обхват изделия.',
    },
    {
      key: 'waist',
      label: 'Обхват талии',
      hint: 'в самом узком месте изделия, тоже ширина, умноженная на два.',
    },
    {
      key: 'hips',
      label: 'Обхват по низу',
      hint: 'ширина по нижнему краю, умноженная на два.',
    },
    {
      key: 'back_length',
      label: 'Длина по спинке',
      hint: 'от шва воротника посередине спины до нижнего края.',
    },
    {
      key: 'sleeve',
      label: 'Длина рукава',
      hint: 'от плечевого шва до края манжеты по внешней стороне.',
    },
    {
      key: 'sleeve_width',
      label: 'Ширина рукава',
      hint: 'в самом широком месте у проймы — ширина рукава в один слой.',
    },
  ],
  bottom: [
    {
      key: 'waist',
      label: 'Обхват пояса',
      hint: 'ширина пояса в застёгнутом виде, умноженная на два.',
    },
    {
      key: 'hips',
      label: 'Обхват бёдер',
      hint: 'ширина на 18–20 см ниже пояса, умноженная на два.',
    },
    {
      key: 'thigh',
      label: 'Ширина бедра',
      hint: 'ширина штанины сразу под шаговым швом, в один слой.',
    },
    {
      key: 'length',
      label: 'Длина изделия',
      hint: 'от верха пояса сбоку до низа штанины.',
    },
    {
      key: 'inseam',
      label: 'Длина по шаговому шву',
      hint: 'от шагового шва до низа штанины по внутренней стороне.',
    },
    {
      key: 'leg_opening',
      label: 'Ширина по низу',
      hint: 'ширина штанины по нижнему краю, в один слой.',
    },
  ],
};

export type GarmentField =
  | 'chest'
  | 'waist'
  | 'hips'
  | 'back_length'
  | 'shoulder'
  | 'sleeve'
  | 'sleeve_width'
  | 'thigh'
  | 'length'
  | 'inseam'
  | 'leg_opening';

export async function getGarment(
  userId: string,
  kind: GarmentKind,
): Promise<GarmentMeasurements | null> {
  const { data, error } = await supabase
    .from('garment_measurements')
    .select('*')
    .eq('user_id', userId)
    .eq('kind', kind)
    .maybeSingle();

  if (error || !data) return null;
  return data as GarmentMeasurements;
}

/** Все мерки вещей клиента — для мастера на экране заказа. */
export async function getGarmentsFor(userId: string): Promise<GarmentMeasurements[]> {
  const { data, error } = await supabase
    .from('garment_measurements')
    .select('*')
    .eq('user_id', userId);

  if (error || !data) return [];
  return data as GarmentMeasurements[];
}

export async function upsertGarment(
  userId: string,
  kind: GarmentKind,
  input: Partial<Record<GarmentField, number | null>> & { title: string; notes: string | null },
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('garment_measurements')
    .upsert(
      { user_id: userId, kind, ...input, updated_at: new Date().toISOString() },
      // Пара «человек + тип вещи» уникальна: правка образца не должна
      // плодить второй комплект мерок того же верха
      { onConflict: 'user_id,kind' },
    );

  return { error: (error as Error) ?? null };
}
