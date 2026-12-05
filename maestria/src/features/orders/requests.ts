import { supabase } from '@/lib/supabase';
import { copyArray, shareInFlight } from '@/lib/in-flight';

import { updateOrderStatus } from './orders';
import { type OrderAttachment } from './types';

/**
 * Запрос нескольким мастерам.
 *
 * Запрос не заменяет заказ, а порождает его: одно описание превращается в
 * обычные заказы — по одному каждому выбранному мастеру. Дальше работает
 * всё, что уже написано: чат, смета, статусы, сроки ответа. Новая сущность
 * нужна только чтобы связать их между собой и знать, что выбор ещё не сделан.
 *
 * Иначе пришлось бы строить второй мир рядом с заказами — со своей
 * перепиской и своими ценами, — то есть удвоить приложение ради одной кнопки.
 */

/** Больше пяти смет человек не сравнивает, а закрывает вкладку. */
export const MAX_MASTERS_IN_REQUEST = 5;

export interface OrderRequest {
  id: string;
  client_id: string;
  description: string;
  photo_urls: string[];
  attachments: OrderAttachment[];
  chosen_order_id: string | null;
  created_at: string;
  closed_at: string | null;
}

export async function createRequest(input: {
  clientId: string;
  masterIds: string[];
  description: string;
  photoUrls: string[];
  attachments: OrderAttachment[];
}): Promise<{ requestId: string | null; error: Error | null }> {
  const masters = [...new Set(input.masterIds)].slice(0, MAX_MASTERS_IN_REQUEST);
  if (masters.length === 0) return { requestId: null, error: new Error('не выбран ни один мастер') };

  // База записывает сам запрос и все заявки вместе, чтобы никого не
  // потерять, если один из мастеров поставил приём заказов на паузу.
  const createdTogether = await supabase.rpc('create_order_request', {
    p_master_ids: masters,
    p_description: input.description,
    p_photo_urls: input.photoUrls,
    p_attachments: input.attachments,
  });
  if (createdTogether.error?.code !== 'PGRST202') {
    return {
      requestId: createdTogether.data as string | null,
      error: createdTogether.error as Error | null,
    };
  }

  const created = await supabase
    .from('order_requests')
    .insert({
      client_id: input.clientId,
      description: input.description,
      photo_urls: input.photoUrls,
      attachments: input.attachments,
    })
    .select('id')
    .single();

  if (created.error || !created.data) {
    return { requestId: null, error: (created.error as Error) ?? new Error('не удалось создать запрос') };
  }

  const requestId = (created.data as { id: string }).id;

  // Заказы вставляем по одному, а не пачкой: ограничение «не больше пяти»
  // живёт в триггере и считает уже вставленные строки — при пачке он увидел
  // бы нули и пропустил лишнее
  for (const masterId of masters) {
    const { error } = await supabase.from('orders').insert({
      client_id: input.clientId,
      master_id: masterId,
      description: input.description,
      photo_urls: input.photoUrls,
      attachments: input.attachments,
      request_id: requestId,
    });
    if (error) return { requestId, error: error as Error };
  }

  return { requestId, error: null };
}

async function getMyRequestsOnce(clientId: string): Promise<OrderRequest[]> {
  const { data, error } = await supabase
    .from('order_requests')
    .select('*')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as OrderRequest[];
}
// Одновременные одинаковые вызовы — одним запросом (см. lib/in-flight)
export const getMyRequests = shareInFlight(getMyRequestsOnce, copyArray);

/**
 * Запрос и заказы, которые из него выросли, — для экрана одного заказа.
 *
 * Экрану нужно ответить на два вопроса: «выбор ещё не сделан?» и «сколько
 * всего мастеров ответило». Тянуть ради этого весь список заказов клиента
 * незачем — из соседних заказов нужен только счёт.
 */
export async function getRequestById(requestId: string): Promise<OrderRequest | null> {
  const { data, error } = await supabase
    .from('order_requests')
    .select('*')
    .eq('id', requestId)
    .maybeSingle();

  if (error || !data) return null;
  return data as OrderRequest;
}

export async function getRequestOrderIds(
  requestId: string,
): Promise<{ id: string; status: string }[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('id, status')
    .eq('request_id', requestId);

  if (error || !data) return [];
  return data as { id: string; status: string }[];
}

/**
 * Клиент выбрал мастера.
 *
 * Остальные заказы отменяем сразу и явно, а не оставляем висеть: мастер,
 * которого не выбрали, должен узнать об этом, а не ждать неделю. Отмена идёт
 * тем же путём, что и обычная, — со всеми уведомлениями.
 *
 * Отмену делаем ДО отметки о выборе: если что-то сорвётся посередине, лучше
 * оставить запрос открытым, чем закрытым с висящими заказами.
 */
export async function chooseMaster(input: {
  requestId: string;
  chosenOrderId: string;
  otherOrderIds: string[];
}): Promise<{ error: Error | null }> {
  const chosen = await supabase.rpc('choose_order_master', {
    p_request_id: input.requestId,
    p_order_id: input.chosenOrderId,
  });
  if (chosen.error?.code !== 'PGRST202') return { error: chosen.error as Error | null };

  // Пока новый SQL не применён, сохраняем прежний порядок операций.
  for (const id of input.otherOrderIds) {
    const { error } = await updateOrderStatus(id, 'cancelled');
    if (error) return { error };
  }

  const { error } = await supabase
    .from('order_requests')
    .update({ chosen_order_id: input.chosenOrderId, closed_at: new Date().toISOString() })
    .eq('id', input.requestId);

  return { error: (error as Error) ?? null };
}
