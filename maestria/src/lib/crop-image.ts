import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';

import { type CropRect } from '@/components/image-cropper';

/**
 * Режет фото по рамке и отдаёт готовый к загрузке JPEG в base64.
 *
 * Одна функция на аватар и портфолио: обе стороны отличаются только размером
 * и пропорциями, а порядок действий один — обрезать, при нужде уменьшить,
 * пережать. Держать это в двух местах значило бы однажды поправить качество
 * в одном и забыть про второе.
 *
 * `maxWidth` — предел стороны результата. Уменьшаем только когда вырезанный
 * кусок крупнее: растягивать маленькое до предела значит раздувать вес, не
 * добавив ни одной детали.
 */
export async function cropToJpegBase64(
  uri: string,
  crop: CropRect,
  maxWidth: number,
  compress = 0.85,
): Promise<string | null> {
  const ctx = ImageManipulator.manipulate(uri);
  ctx.crop(crop);
  if (crop.width > maxWidth) {
    ctx.resize({ width: maxWidth, height: Math.round((crop.height / crop.width) * maxWidth) });
  }

  const rendered = await ctx.renderAsync();
  const out = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
  return out.base64 ?? null;
}

/**
 * Уменьшенная копия целой фотографии — без обрезки.
 *
 * Нужна там, где кадр не выбирают: фото заказа, вложение в переписке. Порядок
 * тот же, что и у обрезки, только без первого шага.
 *
 * `sourceWidth` — настоящая ширина исходника. Если она уже не больше предела,
 * возвращаем null: копия вышла бы того же размера, и смысла в ней нет —
 * показ и так упадёт обратно на оригинал.
 */
export async function shrinkToJpegBase64(
  uri: string,
  sourceWidth: number,
  maxWidth: number,
  compress = 0.7,
): Promise<string | null> {
  if (!sourceWidth || sourceWidth <= maxWidth) return null;

  try {
    const ctx = ImageManipulator.manipulate(uri);
    // Высоту не задаём: при одной стороне вторая считается сама и пропорции
    // сохраняются (см. документацию expo-image-manipulator)
    ctx.resize({ width: maxWidth });

    const rendered = await ctx.renderAsync();
    const out = await rendered.saveAsync({ format: SaveFormat.JPEG, compress, base64: true });
    return out.base64 ?? null;
  } catch {
    // Копия — необязательное удобство: не вышла, значит покажется оригинал
    return null;
  }
}
