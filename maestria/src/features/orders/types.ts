// Статусы заказа (жизненный цикл)
export type OrderStatus =
  | 'pending' // отправлена, ждёт мастера
  | 'accepted' // мастер принял
  | 'in_progress' // в работе
  | 'completed' // выполнен
  | 'declined' // мастер отклонил
  | 'cancelled'; // клиент отменил

// Снимок мерок клиента, приложенных к заявке
export type OrderMeasurements = Record<string, number | string | null>;

// Вложение к заявке (файл: PDF, DOC и т.п.)
export interface OrderAttachment {
  name: string; // имя файла для показа
  url: string; // ссылка на файл в Storage
}

// Заявка на заказ (таблица orders)
/** Кто покупает ткань по заказу. */
export type FabricBuyer = 'client' | 'master';

export interface Order {
  id: string;
  /** Человеческий номер заказа: «Заказ №1042». Проставляется базой. */
  number: number;
  client_id: string;
  master_id: string;
  description: string;
  photo_urls: string[];
  attachments: OrderAttachment[];
  price: number | null;
  price_accepted: boolean | null; // null = не решено, true = принял, false = отклонил
  measurements: OrderMeasurements | null;
  deadline: string | null; // срок «будет готово до» (YYYY-MM-DD)
  fitting_invited: boolean; // мастер пригласил на примерку
  status: OrderStatus;
  /** Когда мастер впервые ответил на заявку; пусто — ещё молчит */
  responded_at: string | null;
  /**
   * Кто покупает ткань. Пусто — ещё не договорились, и приложение спрашивает
   * прямо: этот вопрос иначе всплывает, когда уже поздно.
   */
  fabric_buyer: FabricBuyer | null;
  /**
   * Запрос, из которого вырос заказ: одно описание, отправленное нескольким
   * мастерам. Пусто — обычная заявка одному.
   */
  request_id: string | null;
  created_at: string;
  updated_at: string | null;
  /**
   * Когда заказ стал выполненным. Может не прийти: столбца в базе пока нет.
   *
   * Нужен деньгам за месяц на главной мастера — «заработано за август» без
   * даты сдачи посчитать нечем. Пока столбца нет, за неё сходит `updated_at`:
   * у закрытого заказа последняя правка почти всегда и есть его закрытие.
   * Почти — потому что заказ можно тронуть и позже, и тогда сумма съедет в
   * следующий месяц. Поле объявлено необязательным, чтобы код работал и до,
   * и после появления столбца (см. `completedAt`).
   */
  completed_at?: string | null;
}
