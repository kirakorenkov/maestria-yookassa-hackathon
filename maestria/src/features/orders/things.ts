import { type Review } from '@/features/reviews/reviews';

import { type OrderWithMaster } from './orders';
import { type OrderStageRow } from './stages';

/**
 * «Мои вещи» — что у меня сшито.
 *
 * Заказ и вещь — разные сущности. Заказ живёт, пока идёт работа, и после
 * сдачи уезжает в архив; вещь остаётся с человеком годами. Сейчас после
 * получения вещи всё, что о ней было — фотографии, мерки, имя мастера, —
 * лежит в архиве заказов, куда никто не заходит.
 *
 * Из этого списка и растёт повторный заказ: «сшить ещё раз» человек хочет
 * не «заказ №1042», а «те брюки».
 */

export interface Thing {
  orderId: string;
  number: number;
  /** Что это за вещь: первая строка описания заказа */
  title: string;
  masterId: string;
  masterName: string;
  /** Когда вещь получена */
  finishedAt: string;
  price: number | null;
  /** Обложка: лучшее фото из тех, что у нас есть */
  cover: string | null;
  /** Все фотографии вещи: от клиента, из отзыва и с этапов работы */
  photos: string[];
  /** Мерки, снятые к этому заказу — если они сохранились снимком */
  measurements: Record<string, number | string | null> | null;
}

/**
 * Название вещи из описания заявки.
 *
 * Заголовка у заказа нет — есть свободное описание. Берём первую строку и
 * обрезаем: «Хочу брюки из шерсти, свободные, как на фото» → «Хочу брюки из
 * шерсти». Это не идеально, но лучше, чем «Заказ №1042»: человек ищет вещь
 * глазами, а не по номеру.
 */
export function thingTitle(description: string): string {
  const firstLine = description.trim().split('\n')[0]?.trim() ?? '';
  if (!firstLine) return 'Без описания';

  const cut = firstLine.split(/[.,;]/)[0]?.trim() ?? firstLine;
  const short = cut.length > 0 && cut.length <= 60 ? cut : firstLine.slice(0, 60).trim();
  return short.length < firstLine.length ? `${short}…` : short;
}

export function buildThings(
  orders: OrderWithMaster[],
  reviews: Review[],
  stages: Record<string, OrderStageRow[]>,
): Thing[] {
  const reviewByOrder = new Map(reviews.map((r) => [r.order_id, r]));

  return orders
    .filter((o) => o.status === 'completed')
    .map((order) => {
      const review = reviewByOrder.get(order.id);
      const stageRows = stages[order.id] ?? [];

      // Порядок важен: сначала снимок готовой вещи из отзыва, потом кадр с
      // последнего этапа работы, и только потом референс из заявки — тот
      // показывает не вещь, а то, чего человек хотел
      const readyPhotos = stageRows.find((s) => s.stage === 'ready')?.photo_urls ?? [];
      const stagePhotos = stageRows.flatMap((s) => s.photo_urls);
      const photos = [...(review?.photo_urls ?? []), ...readyPhotos, ...stagePhotos, ...order.photo_urls];

      return {
        orderId: order.id,
        number: order.number,
        title: thingTitle(order.description),
        masterId: order.master_id,
        masterName: order.master?.full_name ?? 'Мастер',
        finishedAt: order.updated_at ?? order.created_at,
        price: order.price,
        cover: photos[0] ?? null,
        photos: [...new Set(photos)],
        measurements: order.measurements,
      };
    })
    .sort((a, b) => b.finishedAt.localeCompare(a.finishedAt));
}
