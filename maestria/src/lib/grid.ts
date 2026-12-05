/**
 * Добивка списка до целых строк сетки.
 *
 * У FlatList с numColumns столбцы тянутся `flex: 1`, поэтому неполная
 * последняя строка растягивает свои карточки на всю ширину: в каталоге из
 * пяти мастеров первые три получались по 456 точек, а последние две — по 692.
 * Выглядит как поломка вёрстки.
 *
 * Лечится не стилями, а данными: дописываем в конец пустышки до кратности
 * числу столбцов и рисуем на их месте прозрачную заглушку. Пустышка живёт
 * только внутри списка — наверх, в загрузку и фильтры, она не попадает.
 */

/** Пустое место в последней строке сетки. */
export type GridGap = { id: string; gridGap: true };

export function isGridGap(item: unknown): item is GridGap {
  return typeof item === 'object' && item !== null && 'gridGap' in item;
}

export function padToGrid<T extends { id: string }>(items: T[], cols: number): (T | GridGap)[] {
  if (cols <= 1) return items;
  const rest = items.length % cols;
  if (rest === 0) return items;
  const gaps: GridGap[] = Array.from({ length: cols - rest }, (_, i) => ({
    id: `grid-gap-${i}`,
    gridGap: true,
  }));
  return [...items, ...gaps];
}
