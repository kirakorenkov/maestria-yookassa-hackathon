import { supabase } from '@/lib/supabase';

/**
 * Расчёт расхода ткани по заказу: прикидка клиента и подтверждение мастера.
 *
 * Хранится раздельно намеренно. Число, которое посчитало приложение, — совет;
 * число, под которым подписался мастер, — обещание. Клиент идёт с ними в
 * магазин по-разному, и путать их нельзя.
 */
export interface FabricEstimate {
  id: string;
  order_id: string;
  garment: string;
  fabric_width: number;
  meters: number;
  /** Что сказал мастер. Пусто — он ещё не смотрел */
  master_meters: number | null;
  confirmed_at: string | null;
  note: string | null;
  created_at: string;
}

export async function getFabricEstimate(orderId: string): Promise<FabricEstimate | null> {
  const { data, error } = await supabase
    .from('fabric_estimates')
    .select('*')
    .eq('order_id', orderId)
    .maybeSingle();

  if (error || !data) return null;
  return data as FabricEstimate;
}

/**
 * Расчёты сразу по списку заказов — одним запросом.
 *
 * Экран заказов мастера показывает десяток карточек; отдельный запрос на
 * каждую превратил бы открытие списка в десять походов в сеть. Так же уже
 * загружаются сметы и этапы.
 */
export async function getFabricEstimates(
  orderIds: string[],
): Promise<Record<string, FabricEstimate>> {
  if (orderIds.length === 0) return {};

  const { data, error } = await supabase
    .from('fabric_estimates')
    .select('*')
    .in('order_id', orderIds);

  if (error || !data) return {};

  const byOrder: Record<string, FabricEstimate> = {};
  for (const row of data as FabricEstimate[]) byOrder[row.order_id] = row;
  return byOrder;
}

/**
 * Сохранить расчёт клиента.
 *
 * Пересчёт переписывает прежнюю строку, а не добавляет вторую: два числа по
 * одному заказу — это спор, а не польза. И сбрасывает подтверждение: мастер
 * подписывался под другой шириной рулона, и оставлять его подпись на новом
 * числе было бы подлогом.
 */
export async function saveFabricEstimate(input: {
  orderId: string;
  garment: string;
  fabricWidth: number;
  meters: number;
}) {
  return supabase
    .from('fabric_estimates')
    .upsert(
      {
        order_id: input.orderId,
        garment: input.garment,
        fabric_width: input.fabricWidth,
        meters: input.meters,
        master_meters: null,
        confirmed_at: null,
        note: null,
      },
      { onConflict: 'order_id' },
    )
    .select()
    .single();
}

/**
 * Мастер подтверждает расчёт — или называет своё число.
 *
 * Своё число здесь важнее кнопки «согласен»: мастер видит ткань и вещь целиком
 * и знает про раппорт, усадку и припуски у конкретной модели. Без возможности
 * поправить он либо подтвердит неверное, либо не подтвердит ничего.
 */
export async function confirmFabricEstimate(id: string, meters: number, note: string | null) {
  return supabase
    .from('fabric_estimates')
    .update({ master_meters: meters, note, confirmed_at: new Date().toISOString() })
    .eq('id', id);
}
