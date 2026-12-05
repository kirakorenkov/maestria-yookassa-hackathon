import { supabase } from '@/lib/supabase';
import { copySet, shareInFlight } from '@/lib/in-flight';

// Отзыв (таблица reviews)
export interface Review {
  id: string;
  order_id: string;
  client_id: string;
  master_id: string;
  rating: number; // 1..5
  text: string;
  photo_urls: string[];
  created_at: string;
  /** Ответ мастера — виден всем наравне с отзывом. Пусто, пока не ответил. */
  master_reply: string | null;
  /** Когда написан ответ. Ставит база (см. supabase/REVIEW_REPLIES.sql). */
  master_reply_at: string | null;
}

// Отзыв с именем автора (для списка на странице мастера)
export interface ReviewWithAuthor extends Review {
  client: { full_name: string } | null;
}

/** Отзыв вместе с тем, о ком он, — для витрины, где мастер не задан заранее. */
export interface ReviewCard extends ReviewWithAuthor {
  master: { full_name: string; city: string | null } | null;
}

function withReviewAuthor<T extends ReviewWithAuthor>(review: T & { author_name?: string }): T {
  // Гостю открыта подпись отзыва, а сам профиль клиента остаётся закрытым.
  if (review.client || !review.author_name) return review;
  return { ...review, client: { full_name: review.author_name } };
}

export interface CreateReviewInput {
  orderId: string;
  clientId: string;
  masterId: string;
  rating: number;
  text: string;
  photoUrls: string[];
}

// Оставить отзыв. Рейтинг мастера пересчитает триггер в базе.
export async function createReview(input: CreateReviewInput): Promise<{ error: Error | null }> {
  const { error } = await supabase.from('reviews').insert({
    order_id: input.orderId,
    client_id: input.clientId,
    master_id: input.masterId,
    rating: input.rating,
    text: input.text,
    photo_urls: input.photoUrls,
  });
  return { error: error as Error | null };
}

/**
 * Ответить на отзыв о себе (или переписать ответ).
 *
 * Дату не передаём — её ставит триггер в базе. Право на update выдано ровно
 * на эту колонку, поэтому подсунуть сюда чужую оценку не получится.
 */
export async function replyToReview(
  reviewId: string,
  text: string,
): Promise<{ error: Error | null }> {
  const { error } = await supabase
    .from('reviews')
    .update({ master_reply: text.trim() })
    .eq('id', reviewId);
  return { error: error as Error | null };
}

// На какие заказы клиент уже оставил отзыв (чтобы спрятать кнопку)
async function getMyReviewedOrderIdsOnce(clientId: string): Promise<Set<string>> {
  const { data, error } = await supabase
    .from('reviews')
    .select('order_id')
    .eq('client_id', clientId);

  if (error || !data) return new Set();
  return new Set((data as { order_id: string }[]).map((r) => r.order_id));
}
// Одновременные одинаковые вызовы — одним запросом (см. lib/in-flight)
export const getMyReviewedOrderIds = shareInFlight(getMyReviewedOrderIdsOnce, copySet);

// Отзывы мастера, новые сверху (для карточки мастера)
/**
 * Мои отзывы по заказам — для «Моих вещей».
 *
 * Фотографии готового изделия живут именно в отзыве: клиент снимает вещь,
 * когда получил её. Это лучший кадр из всех, что у нас есть, поэтому в
 * истории вещей обложкой идёт он.
 */
export async function getMyReviews(clientId: string): Promise<Review[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select('*')
    .eq('client_id', clientId);

  if (error || !data) return [];
  return data as Review[];
}

/**
 * Свежие отзывы всей площадки — для витрины.
 *
 * Гость решает не «нравится ли сайт», а «отдавать ли незнакомому человеку
 * деньги и ткань». На этот вопрос не отвечают ни цифры, ни картинки —
 * отвечают люди, которые уже заказывали. Поэтому отзыв показывается
 * целиком: с именем автора, оценкой и тем, о ком он.
 *
 * Берём только с текстом: голая пятёрка без слов ничего не рассказывает,
 * а в ленте занимает место настоящего отзыва.
 */
export async function getRecentReviews(limit = 3): Promise<ReviewCard[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select(
      '*, client:profiles!reviews_client_id_fkey(full_name), master:profiles!reviews_master_id_fkey(full_name, city)',
    )
    .neq('text', '')
    .order('created_at', { ascending: false })
    .limit(limit);

  if (error || !data) return [];
  return (data as unknown as ReviewCard[]).map(withReviewAuthor);
}

export async function getMasterReviews(masterId: string): Promise<ReviewWithAuthor[]> {
  const { data, error } = await supabase
    .from('reviews')
    .select('*, client:profiles!reviews_client_id_fkey(full_name)')
    .eq('master_id', masterId)
    .order('created_at', { ascending: false });

  if (error || !data) return [];
  return (data as unknown as ReviewWithAuthor[]).map(withReviewAuthor);
}
