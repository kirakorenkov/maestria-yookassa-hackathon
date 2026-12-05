// Слот примерки (таблица fitting_slots)
export interface FittingSlot {
  id: string;
  master_id: string;
  starts_at: string;
  order_id: string | null; // null = свободен
  client_id: string | null;
  created_at: string;
}

// Слот с именем клиента (для экрана мастера)
export interface SlotWithClient extends FittingSlot {
  client: { full_name: string } | null;
}
