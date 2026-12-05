import { shrinkToJpegBase64 } from './crop-image';
import { THUMB_WIDTH } from './thumbs';

import type { CameraShot, PickedForCrop, PickedImage } from './image-picker';

// Общее для обоих способов: окно выбора файла и чтение картинки в data-URL.
function readChosenImage(): Promise<{ dataUrl: string; ext: string } | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';

    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);

      const reader = new FileReader();
      reader.onload = () => {
        const dataUrl = typeof reader.result === 'string' ? reader.result : '';
        if (!dataUrl) return resolve(null);
        resolve({ dataUrl, ext: (file.name.split('.').pop() || 'jpg').toLowerCase() });
      };
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };

    input.click();
  });
}

/**
 * Веб-версия выбора фото для обрезки.
 *
 * Размер узнаём, загрузив картинку в память: в браузере нет ничего похожего на
 * ImagePickerAsset с готовыми width/height, а без настоящего размера рамку
 * обрезки не построить — она считается в пикселях исходника.
 *
 * data-URL отдаём как есть: ImageManipulator принимает его наравне с путём к
 * файлу, поэтому дальше веб и телефон идут одной дорогой.
 */
export async function pickImageForCrop(): Promise<PickedForCrop | null> {
  const chosen = await readChosenImage();
  if (!chosen) return null;

  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      img.naturalWidth && img.naturalHeight
        ? resolve({ uri: chosen.dataUrl, width: img.naturalWidth, height: img.naturalHeight })
        : resolve(null);
    img.onerror = () => resolve(null);
    img.src = chosen.dataUrl;
  });
}

// Веб-версия выбора фото. На телефоне Expo использует image-picker.ts
// (через expo-image-picker), а в браузере — этот файл: открываем обычное
// окно выбора файла и читаем картинку в base64 через FileReader.
//
// Важно про этот файл: Metro подставляет его вместо image-picker.ts молча, и
// функция, добавленная только в соседний файл, на вебе просто не существует.
export async function pickImageBase64(): Promise<PickedImage | null> {
  const chosen = await readChosenImage();
  if (!chosen) return null;

  // dataUrl вида "data:image/jpeg;base64,XXXXX" — берём часть после запятой
  const base64 = chosen.dataUrl.split(',')[1] ?? '';
  if (!base64) return null;

  /**
   * Настоящую ширину узнаём, загрузив картинку в память.
   *
   * В браузере фотография уходит ровно такой, какой её выбрали: ни обрезки,
   * ни пережатия здесь нет вовсе. Снимок с телефона на пять мегабайт так и
   * ляжет в хранилище, поэтому копия на вебе нужна даже больше, чем в
   * приложении.
   */
  const width = await new Promise<number>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth || 0);
    img.onerror = () => resolve(0);
    img.src = chosen.dataUrl;
  });

  const thumb = await shrinkToJpegBase64(chosen.dataUrl, width, THUMB_WIDTH);
  return { base64, ext: chosen.ext, thumb };
}

/**
 * Веб-версия съёмки для проверки документов.
 *
 * Атрибут capture на телефоне открывает сразу камеру. На компьютере браузер
 * его не выполняет и предлагает выбрать файл — запретить это сайт не может.
 * Поэтому честно запоминаем, когда файл создан: снимок камеры датирован
 * «сейчас», а файл из папки — днём, когда его сохранили. Модератор видит
 * эту разницу («снято не сейчас»).
 */
export async function takePhotoBase64(front: boolean): Promise<CameraShot | null> {
  const chosen = await new Promise<{ dataUrl: string; lastModified: number } | null>((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.accept = 'image/*';
    input.setAttribute('capture', front ? 'user' : 'environment');
    input.onchange = () => {
      const file = input.files?.[0];
      if (!file) return resolve(null);
      const reader = new FileReader();
      reader.onload = () =>
        typeof reader.result === 'string'
          ? resolve({ dataUrl: reader.result, lastModified: file.lastModified })
          : resolve(null);
      reader.onerror = () => resolve(null);
      reader.readAsDataURL(file);
    };
    input.click();
  });
  if (!chosen) return null;

  const width = await new Promise<number>((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img.naturalWidth || 0);
    img.onerror = () => resolve(0);
    img.src = chosen.dataUrl;
  });
  const smaller = await shrinkToJpegBase64(chosen.dataUrl, width, 1600, 0.8);
  const base64 = smaller ?? chosen.dataUrl.split(',')[1] ?? '';
  if (!base64) return null;

  const takenAt = new Date(chosen.lastModified || Date.now());
  // Две минуты запаса: пока человек подтверждает снимок в камере, время идёт
  const fromCamera = Date.now() - takenAt.getTime() < 2 * 60 * 1000;
  return { base64, takenAt, fromCamera };
}
