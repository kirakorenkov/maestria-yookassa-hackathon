import * as ImagePicker from 'expo-image-picker';

import { shrinkToJpegBase64 } from './crop-image';
import { THUMB_WIDTH } from './thumbs';

export interface PickedImage {
  base64: string;
  ext: string;
  /**
   * Уменьшенная копия того же снимка — или null, если фото и так маленькое.
   *
   * Делается здесь, а не на экране: выбор фотографии — единственное место,
   * где под рукой есть путь к исходнику. Экранам остаётся положить копию
   * рядом с оригиналом (см. lib/thumbs).
   */
  thumb: string | null;
}

/** Выбранное фото до обрезки: путь и настоящий размер — по ним считается рамка. */
export interface PickedForCrop {
  uri: string;
  width: number;
  height: number;
}

/**
 * Выбирает фото для последующей обрезки своими руками.
 *
 * Отличается от `pickImageBase64` двумя вещами, и обе намеренные.
 *
 * `allowsEditing` выключен: системная обрезка есть только на iOS и Android, а
 * на вебе её нет вовсе — там фото уходило как есть и обрезалось потом само,
 * по центру. Поэтому кадрирование берём на себя и делаем одинаковым везде.
 *
 * base64 не запрашиваем: целое фото с камеры в base64 — это мегабайты строки
 * ради того, чтобы выбросить из неё всё, кроме квадрата. Кодируем уже
 * обрезанное.
 */
export async function pickImageForCrop(): Promise<PickedForCrop | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: false,
    quality: 1,
  });

  if (result.canceled) return null;
  const asset = result.assets[0];
  // width/height бывают нулями, если размер не определился: рамку по такому
  // фото не построить, и лучше честно отказаться, чем делить на ноль
  if (!asset?.uri || !asset.width || !asset.height) return null;

  return { uri: asset.uri, width: asset.width, height: asset.height };
}

/**
 * Открывает галерею, возвращает выбранное фото в base64 (или null, если отменили).
 *
 * Вместе с оригиналом готовим уменьшенную копию: в списках — переписки,
 * карточки заказов — фотография показывается размером с ноготь, а качается
 * целиком. Снимок с телефона это несколько мегабайт на каждую строку списка.
 */
export async function pickImageBase64(): Promise<PickedImage | null> {
  const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
  if (!perm.granted) return null;

  const result = await ImagePicker.launchImageLibraryAsync({
    mediaTypes: ['images'],
    allowsEditing: true,
    quality: 0.7,
    base64: true,
  });

  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset?.base64) return null;

  const ext = asset.uri.split('.').pop()?.toLowerCase() || 'jpg';
  // После системной обрезки ширина в asset уже про обрезанное — по ней и
  // решаем, нужна ли копия вообще
  const thumb = await shrinkToJpegBase64(asset.uri, asset.width ?? 0, THUMB_WIDTH);
  return { base64: asset.base64, ext, thumb };
}

/** Снимок с камеры для проверки документов. */
export interface CameraShot {
  base64: string;
  /** Когда снят. На телефоне — всегда сейчас: из галереи этот путь не берёт */
  takenAt: Date;
  /** Снят ли камерой прямо сейчас (а не выбран готовый файл) */
  fromCamera: boolean;
}

/** Большая сторона снимка документа: паспорт читается, а файл не весит мегабайты. */
const DOC_WIDTH = 1600;

/**
 * Только камера, без галереи — для паспорта и селфи.
 *
 * Готовое фото из галереи — это и чужой паспорт из интернета, и картинка из
 * нейросети. Камера плюс жест, который приложение выдало прямо сейчас,
 * отсекают и то и другое (см. features/verification).
 */
export async function takePhotoBase64(front: boolean): Promise<CameraShot | null> {
  const perm = await ImagePicker.requestCameraPermissionsAsync();
  if (!perm.granted) return null;

  const result = await ImagePicker.launchCameraAsync({
    mediaTypes: ['images'],
    cameraType: front ? ImagePicker.CameraType.front : ImagePicker.CameraType.back,
    quality: 0.8,
    base64: true,
  });

  if (result.canceled) return null;
  const asset = result.assets[0];
  if (!asset?.base64) return null;

  const smaller = await shrinkToJpegBase64(asset.uri, asset.width ?? 0, DOC_WIDTH, 0.8);
  return { base64: smaller ?? asset.base64, takenAt: new Date(), fromCamera: true };
}
