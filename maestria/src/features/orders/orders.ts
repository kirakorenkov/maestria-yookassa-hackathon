import { supabase } from '@/lib/supabase';
import { copyArray, shareInFlight } from '@/lib/in-flight';

import { type Order, type OrderAttachment, type OrderMeasurements, type OrderStatus } from './types';

// Заявка вместе с именем мастера (для экрана «Мои заказы»)
export interface OrderWithMaster extends Order {
  /** Город приходит только там, где он нужен, — на экране одного заказа */
  master: { full_name: string; city?: string | null; avatar_url?: string | null } | null;
}

// Заявка вместе с данными клиента (для экрана «Заявки» у мастера)
export interface OrderWithClient extends Order {
  client: { full_name: string; city: string; avatar_url?: string | null } | null;
}

// Активный заказ для главной клиента (с аватаром мастера)
export interface ActiveOrder extends Order {
  master: { full_name: string; avatar_url: string | null } | null;
}

// Самый свежий активный заказ клиента (статус ещё не завершён и не отклонён).
// Для карточки на главной; если активных нет — вернёт null.
export async function getActiveOrder(clientId: string): Promise<ActiveOrder | null> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, master:profiles!orders_master_id_fkey(full_name, avatar_url)')
    .eq('client_id', clientId)
    .not('status', 'in', '(completed,declined)')
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return data as unknown as ActiveOrder;
}

// Все активные заказы клиента (в работе/принят/ожидает), новые сверху —
// для горизонтальной ленты на главной.
export async function getActiveOrders(clientId: string): Promise<ActiveOrder[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, master:profiles!orders_master_id_fkey(full_name, avatar_url)')
    .eq('client_id', clientId)
    .in('status', ['pending', 'accepted', 'in_progress'])
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as unknown as ActiveOrder[];
}

// Последняя активная заявка клиента с конкретным мастером (или null) —
// чтобы на карточке мастера показать «К заявке» вместо «Оставить заявку».
export async function getLatestActiveOrderWithMaster(
  clientId: string,
  masterId: string,
): Promise<string | null> {
  const { data, error } = await supabase
    .from('orders')
    .select('id')
    .eq('client_id', clientId)
    .eq('master_id', masterId)
    .in('status', ['pending', 'accepted', 'in_progress'])
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return (data as { id: string }).id;
}

export interface CreateOrderInput {
  clientId: string;
  masterId: string;
  description: string;
  photoUrls: string[];
  attachments: OrderAttachment[];
  measurements?: OrderMeasurements | null; // снимок мерок, если клиент приложил
  /** Работа мастера, от которой отталкивается клиент («Хочу похожее») */
  referenceWorkId?: string | null;
}

// Создать заявку на заказ. Возвращаем id: по нему в заказ переезжает
// переписка, если клиент до заявки уже писал этому мастеру.
// Статус 'pending' проставляется в базе по умолчанию (см. SQL таблицы orders).
export async function createOrder(
  input: CreateOrderInput,
): Promise<{ orderId: string | null; error: Error | null }> {
  const { data, error } = await supabase.from('orders').insert({
    client_id: input.clientId,
    master_id: input.masterId,
    description: input.description,
    photo_urls: input.photoUrls,
    attachments: input.attachments,
    measurements: input.measurements ?? null,
    // Колонку упоминаем только когда работа действительно выбрана: обычные
    // заявки тогда уходят и на базе, где миграции ещё не накатили.
    ...(input.referenceWorkId ? { reference_work_id: input.referenceWorkId } : {}),
  })
    .select('id')
    .single();
  return { orderId: (data as { id: string } | null)?.id ?? null, error: error as Error | null };
}

/**
 * Один заказ по id — для повторного заказа: описание, фото и файлы прошлой
 * заявки переносятся в новую, чтобы не набирать всё заново.
 */
export async function getOrderById(orderId: string): Promise<Order | null> {
  const { data, error } = await supabase.from('orders').select('*').eq('id', orderId).maybeSingle();
  if (error || !data) return null;
  return data as Order;
}

/**
 * Один заказ клиента вместе с мастером — для экрана заказа.
 *
 * Отдельный запрос, а не поиск в уже загруженном списке: на экран заказа
 * приходят и по ссылке из уведомления, когда списка ещё не было. Город
 * мастера здесь нужен для шапки — по нему человек вспоминает, к кому шёл.
 */
export async function getMyOrderById(orderId: string): Promise<OrderWithMaster | null> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, master:profiles!orders_master_id_fkey(full_name, city, avatar_url)')
    .eq('id', orderId)
    .maybeSingle();

  if (error || !data) return null;
  return data as unknown as OrderWithMaster;
}

// Список заявок, отправленных клиентом (новые сверху)
async function getMyOrdersOnce(clientId: string): Promise<OrderWithMaster[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, master:profiles!orders_master_id_fkey(full_name)')
    .eq('client_id', clientId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as unknown as OrderWithMaster[];
}
// Одновременные одинаковые вызовы — одним запросом (см. lib/in-flight)
export const getMyOrders = shareInFlight(getMyOrdersOnce, copyArray);

/**
 * Одна заявка глазами мастера — для экрана заказа.
 *
 * Отдельный запрос, а не поиск в списке: на экран приходят и по ссылке из
 * уведомления, когда списка ещё не было.
 */
export async function getMasterOrderById(orderId: string): Promise<OrderWithClient | null> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, client:profiles!orders_client_id_fkey(full_name, city, avatar_url)')
    .eq('id', orderId)
    .maybeSingle();

  if (error || !data) return null;
  return data as unknown as OrderWithClient;
}

// Входящие заявки мастера (новые сверху)
export async function getIncomingOrders(masterId: string): Promise<OrderWithClient[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('*, client:profiles!orders_client_id_fkey(full_name, city, avatar_url)')
    .eq('master_id', masterId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as unknown as OrderWithClient[];
}

/**
 * Заказы, которые связывают этих двоих, — свежие сверху.
 *
 * Нужны обеим сторонам и в обе стороны. Мастеру: человек прислал заявку, и
 * первое, что решает ответ, — шил ли он у меня раньше. Клиенту: он открыл
 * карточку мастера и не помнит, тот ли это, у кого он шил пальто весной.
 *
 * Правила доступа не обходятся: запрос спрашивает только те заказы, где
 * спрашивающий — одна из сторон, а это ровно то, что база и так ему
 * показывает. Чужих заказов клиента у других мастеров здесь нет и быть не
 * может — это его дело, а не наше.
 */
export async function getSharedOrders(
  clientId: string,
  masterId: string,
): Promise<Order[]> {
  const { data, error } = await supabase
    .from('orders')
    .select('*')
    .eq('client_id', clientId)
    .eq('master_id', masterId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return data as Order[];
}

/**
 * Сколько незакрытых заказов у человека в текущей роли.
 *
 * Нужно перед сменой роли: мастер с заказом «в работе», ушедший в клиенты,
 * пропал бы для своего заказчика — заявки мастера видны только в разделе
 * мастера. Пока дела не закрыты, роль не меняем.
 *
 * От countPendingOrders отличается двумя вещами: смотрит на обе роли
 * и считает все незакрытые стадии, а не только «ждёт ответа».
 */
export async function countActiveOrders(userId: string, role: 'client' | 'master'): Promise<number> {
  const { count, error } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq(role === 'master' ? 'master_id' : 'client_id', userId)
    .in('status', ['pending', 'accepted', 'in_progress']);

  if (error) return 0;
  return count ?? 0;
}

/**
 * Сколько заявок ждёт ответа мастера.
 *
 * Нужно в момент, когда мастер ставит заказы на паузу: пауза касается только
 * новых заявок, а уже отправленные остаются висеть, и человек на том конце
 * продолжает ждать ответа, не зная, что мастер закрылся.
 */
export async function countPendingOrders(masterId: string): Promise<number> {
  const { count, error } = await supabase
    .from('orders')
    .select('id', { count: 'exact', head: true })
    .eq('master_id', masterId)
    .eq('status', 'pending');

  if (error) return 0;
  return count ?? 0;
}

/** Принимает ли мастер заказы: id мастера → accepts_orders */
export async function getMastersAcceptance(masterIds: string[]): Promise<Record<string, boolean>> {
  if (masterIds.length === 0) return {};

  const { data, error } = await supabase
    .from('master_profiles')
    .select('id, accepts_orders')
    .in('id', masterIds);

  if (error || !data) return {};

  const map: Record<string, boolean> = {};
  for (const row of data as { id: string; accepts_orders: boolean }[]) {
    map[row.id] = row.accepts_orders;
  }
  return map;
}

// Принять или отклонить заявку (разрешено только мастеру этой заявки — см. RLS)
export async function updateOrderStatus(
  orderId: string,
  status: OrderStatus,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('orders')
    .update({ status, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  return { error: error as Error | null };
}

// Мастер задаёт стоимость заказа (согласование сбрасывается — клиенту решать заново)
export async function updateOrderPrice(
  orderId: string,
  price: number,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('orders')
    .update({ price, price_accepted: null, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  return { error: error as Error | null };
}

// Клиент принимает (true) или отклоняет (false) предложенную цену
export async function setPriceAccepted(
  orderId: string,
  accepted: boolean,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('orders')
    .update({ price_accepted: accepted, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  return { error: error as Error | null };
}

// Мастер задаёт/переносит срок «будет готово до» (deadline — YYYY-MM-DD)
export async function setOrderDeadline(
  orderId: string,
  deadline: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('orders')
    .update({ deadline, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  return { error: error as Error | null };
}

// Мастер приглашает клиента на примерку
export async function inviteToFitting(orderId: string): Promise<{ error: Error | null }> {
  return setFittingInvited(orderId, true);
}

// Сброс/установка приглашения на примерку. false — когда примерка состоялась:
// плашка примерки у клиента исчезает, а мастер снова видит «пригласить».
export async function setFittingInvited(
  orderId: string,
  invited: boolean,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('orders')
    .update({ fitting_invited: invited, updated_at: new Date().toISOString() })
    .eq('id', orderId);
  return { error: error as Error | null };
}

/**
 * Кто покупает ткань по заказу.
 *
 * Меняют оба участника: мастер знает свои привычки, клиент часто приходит уже
 * со своей тканью. Кто ответил первым — то и записано, второй видит и может
 * поправить.
 */
export async function setFabricBuyer(orderId: string, buyer: 'client' | 'master') {
  return supabase.from('orders').update({ fabric_buyer: buyer }).eq('id', orderId);
}
