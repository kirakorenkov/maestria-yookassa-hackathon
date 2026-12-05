export type NotificationType =
  | 'new_order'
  | 'order_status'
  | 'new_message'
  | 'new_review'
  /** Ответ поддержки. Свой тип нужен, чтобы нажатие вело в переписку с площадкой,
   *  а не в чат по заказу: заказа у такого уведомления нет. */
  | 'support'
  /**
   * Для владельца площадки: новая жалоба или сообщение в поддержку.
   *
   * Такие уведомления создаёт база триггером, а не приложение. Обычному
   * пользователю запрещено писать уведомления другим — иначе это открытая
   * дверь для спама, — поэтому сказать админу «вам написали» из приложения
   * было нечем.
   */
  | 'moderation';

// Уведомление (таблица notifications)
export interface AppNotification {
  id: string;
  user_id: string;
  type: NotificationType;
  order_id: string | null;
  title: string;
  body: string;
  read_at: string | null;
  created_at: string;
}
