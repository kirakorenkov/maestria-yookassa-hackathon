import { Image, type ImageContentFit, type ImageStyle } from 'expo-image';

import { useThumb } from '@/hooks/use-thumb';

/**
 * Фотография в списке — уменьшенной копией, если она есть.
 *
 * Отдельный компонент, а не хук по месту, ровно по одной причине: хук нельзя
 * вызвать внутри `renderItem`, а именно там и рисуются плитки. Компонент же
 * ставится куда угодно, и правило «сначала копия, при неудаче оригинал»
 * остаётся в одном месте.
 *
 * Для крупного показа (фото на весь экран, обложка работы) он не нужен: там
 * копия в 480 точек была бы мылом, и нужен оригинал.
 */
export function ThumbImage({
  url,
  style,
  contentFit = 'cover',
  alt,
}: {
  url: string | null | undefined;
  /**
   * Что на фото — для чтения с экрана и для поисковиков (в браузере это
   * alt). Без подписи программа чтения произносит «изображение» двадцать
   * раз подряд, а поиск по картинкам не знает, что на них платье.
   */
  alt?: string;
  style?: ImageStyle | (ImageStyle | false | undefined)[];
  contentFit?: ImageContentFit;
}) {
  const uri = useThumb(url);

  /**
   * Картинка кладётся в память и на диск устройства.
   *
   * Без явного указания приложение на телефоне перекачивало одно и то же
   * фото при каждом показе: список заказов — переписка — снова список.
   * `memory-disk` означает «сначала посмотри у себя»: повторный показ
   * мгновенный и без трафика, а на вебе за то же отвечает браузер.
   */
  return (
    <Image
      source={uri ? { uri } : undefined}
      style={style}
      contentFit={contentFit}
      cachePolicy="memory-disk"
      alt={alt}
      accessibilityLabel={alt}
    />
  );
}
