import { useState } from 'react';

import { FEATURED_LIMIT, setPortfolioFeatured } from './masters';
import { type PortfolioItem } from './types';

/**
 * Витрина: какие работы мастер показывает первыми.
 *
 * Правила живут здесь, а не на экране, потому что отмечать работы можно из
 * двух мест — из своего портфолио и прямо с карточки в предпросмотре. Две
 * копии одних правил разъезжаются молча, это мы уже проходили.
 */
export function useFeatured(
  items: PortfolioItem[],
  patch: (id: string, featured: boolean) => void,
) {
  const [error, setError] = useState<string | null>(null);
  const featuredCount = items.filter((i) => i.featured).length;

  /**
   * Предел в шесть — не техническое ограничение, а смысл витрины: если в неё
   * можно положить всё, она снова становится портфолио. Поэтому седьмую не
   * игнорируем молча, а объясняем, почему нельзя и что сделать.
   */
  async function toggle(item: PortfolioItem) {
    const next = !item.featured;

    if (next && featuredCount >= FEATURED_LIMIT) {
      setError(
        `В витрине уже ${FEATURED_LIMIT} работ — больше не поместится. ` +
          'Снимите отметку с одной из них, чтобы добавить эту.',
      );
      return;
    }

    setError(null);
    // Показываем сразу, не дожидаясь базы: переключатель, который думает
    // полсекунды, ощущается сломанным
    patch(item.id, next);

    const { error: dbError } = await setPortfolioFeatured(item.id, next);
    if (dbError) {
      // Не получилось — возвращаем как было, иначе экран врёт
      patch(item.id, !next);
      setError('Не удалось сохранить. Попробуйте ещё раз.');
    }
  }

  return { featuredCount, error, toggle, limit: FEATURED_LIMIT };
}
