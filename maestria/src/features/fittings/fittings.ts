import { formatWhen } from '@/lib/dates';
import { supabase } from '@/lib/supabase';

import { type FittingSlot, type SlotWithClient } from './types';

/**
 * Время примерки: «завтра, 15:00».
 *
 * Было «12.07.2026, 15:00». Примерка — то, к чему человек готовится и на
 * что отпрашивается с работы, и первое, что он хочет знать, — скоро или не
 * скоро. Из точек это не читается: в списке из шести свободных слотов
 * приходилось вычитать сегодняшнее число шесть раз подряд.
 */
export function formatSlot(iso: string): string {
  return formatWhen(iso);
}

// Все слоты мастера (для управления) — с именем клиента у занятых
export async function getMasterSlots(masterId: string): Promise<SlotWithClient[]> {
  const { data, error } = await supabase
    .from('fitting_slots')
    .select('*, client:profiles!fitting_slots_client_id_fkey(full_name)')
    .eq('master_id', masterId)
    .order('starts_at');
  if (error || !data) return [];
  return data as unknown as SlotWithClient[];
}

// Свободные будущие слоты мастера (для записи клиентом)
export async function getFreeSlots(masterId: string): Promise<FittingSlot[]> {
  const { data, error } = await supabase
    .from('fitting_slots')
    .select('*')
    .eq('master_id', masterId)
    .is('order_id', null)
    .gte('starts_at', new Date().toISOString())
    .order('starts_at');
  if (error || !data) return [];
  return data as FittingSlot[];
}

// Мои брони (клиент): слот по order_id
export async function getMyBookings(clientId: string): Promise<FittingSlot[]> {
  const { data, error } = await supabase
    .from('fitting_slots')
    .select('*')
    .eq('client_id', clientId);
  if (error || !data) return [];
  return data as FittingSlot[];
}

// Брони мастера: orderId → слот (чтобы показать мастеру время назначенной примерки)
export async function getMasterBookings(masterId: string): Promise<Record<string, FittingSlot>> {
  const { data, error } = await supabase
    .from('fitting_slots')
    .select('*')
    .eq('master_id', masterId)
    .not('order_id', 'is', null);
  if (error || !data) return {};
  const map: Record<string, FittingSlot> = {};
  for (const s of data as FittingSlot[]) if (s.order_id) map[s.order_id] = s;
  return map;
}

export async function createSlot(masterId: string, startsAtIso: string): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('fitting_slots')
    .insert({ master_id: masterId, starts_at: startsAtIso });
  return { error: error as Error | null };
}

export async function deleteSlot(id: string): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('fitting_slots').delete().eq('id', id);
  return { error: error as Error | null };
}

// Клиент бронирует свободный слот своим заказом
export async function bookSlot(
  slotId: string,
  orderId: string,
  clientId: string,
): Promise<{ error: Error | null }> {
  const booked = await supabase.rpc('schedule_fitting', { p_order_id: orderId, p_slot_id: slotId });
  if (booked.error?.code !== 'PGRST202') return { error: booked.error as Error | null };

  const { error } = await supabase
    .from('fitting_slots')
    .update({ order_id: orderId, client_id: clientId })
    .eq('id', slotId);
  return { error: error as Error | null };
}

// Клиент отменяет свою бронь (зануляем оба поля — так требует «сторож»)
export async function cancelBooking(slotId: string): Promise<{ error: Error | null }> {
  const cancelled = await supabase.rpc('cancel_fitting_booking', { p_slot_id: slotId });
  if (cancelled.error?.code !== 'PGRST202') return { error: cancelled.error as Error | null };

  const { error } = await supabase
    .from('fitting_slots')
    .update({ order_id: null, client_id: null })
    .eq('id', slotId);
  return { error: error as Error | null };
}

// База меняет время одной операцией. Если новое окно занято, старая бронь остаётся.
export async function rescheduleBooking(
  oldSlotId: string,
  newSlotId: string,
  orderId: string,
  clientId: string,
): Promise<{ error: Error | null }> {
  const rescheduled = await supabase.rpc('schedule_fitting', {
    p_order_id: orderId,
    p_slot_id: newSlotId,
    p_previous_slot_id: oldSlotId,
  });
  if (rescheduled.error?.code !== 'PGRST202') return { error: rescheduled.error as Error | null };

  // Пока новый SQL не применён, сохраняем прежний способ: освобождаем
  // старое окно только после удачного бронирования нового.
  const booked = await supabase
    .from('fitting_slots')
    .update({ order_id: orderId, client_id: clientId })
    .eq('id', newSlotId);
  if (booked.error) return { error: booked.error as Error };
  return cancelBooking(oldSlotId);
}
