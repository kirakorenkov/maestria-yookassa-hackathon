import { type VerificationLevel } from './constants';

// Расширенный профиль мастера (таблица master_profiles)
export interface MasterProfile {
  id: string;
  specializations: string[];
  services: string[];
  work_styles: string[];
  fabrics: string[];
  works_any_type: boolean;
  exclusions: string[] | null;
  bio: string | null;
  experience_years: number;
  price_from: number | null;
  price_to: number | null;
  turnaround_days: number | null;
  accepts_orders: boolean;
  verification_level: VerificationLevel;
  rating: number;
  reviews_count: number;
  /**
   * Типичный срок первого ответа в минутах — медиана по фактам, а не обещание
   * мастера. Пусто, пока мастер ни на что не отвечал.
   */
  response_minutes: number | null;
  /** По скольким заявкам посчитан срок: по одной показывать нельзя */
  answered_orders: number;
  /**
   * Проверка документов (supabase/MASTER_DOCUMENTS.sql). Необязательные:
   * до применения SQL этих колонок нет. needs_documents — новый мастер,
   * который виден в каталоге только после проверки.
   */
  needs_documents?: boolean | null;
  documents_kind?: 'self_employed' | 'ip' | 'ooo' | 'private' | null;
  documents_verified_at?: string | null;
  /**
   * С какого понедельника мастер сможет взяться — считает база по его
   * загрузке (supabase/MASTER_AVAILABILITY.sql). Пусто — занят все
   * ближайшие 8 недель. Дата в прошлом читается как «свободен сейчас».
   */
  free_from: string | null;
  /**
   * Ближайшая станция метро — ориентир «далеко ли ехать». Для ремонта это
   * важнее рейтинга: подшить брюки везут туда, где ближе, а «Москва» на
   * этот вопрос не отвечает.
   */
  metro: string | null;
  /**
   * Район города — тот же ориентир там, где метро нет. Свободный текст:
   * районов в стране тысячи, справочник для них не составить.
   */
  district: string | null;
  /** Как передать вещь: привезти, выезд, курьер, почта */
  pickup: string[];
  /**
   * Сколько заказов у мастера сейчас в работе. Считает база тем же триггером,
   * что и `free_from`: вместе они читаются как очередь.
   */
  active_orders: number;
  /**
   * Обычно ткань покупает мастер. Пусто — не указал, и в каталоге про это
   * ничего не пишем: молчание не значит «покупает клиент».
   */
  fabric_by_master: boolean | null;
  created_at: string;
  updated_at: string | null;
}

// Карточка мастера для каталога — master_profiles + базовые поля из profiles
export interface MasterCard extends MasterProfile {
  profiles: {
    full_name: string;
    city: string;
    avatar_url: string | null;
  } | null;
}

// Элемент портфолио
export interface PortfolioItem {
  id: string;
  master_id: string;
  photo_url: string;
  title: string | null;
  tags: string[];
  description: string | null;
  /**
   * Работа в витрине — показывается в карточке первой.
   * Ничего не отмечено — показываем последние по дате, как раньше.
   */
  featured: boolean;
  created_at: string;
}
