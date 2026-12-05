import { decode } from 'base64-arraybuffer';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { Platform } from 'react-native';

export interface PickedFile {
  name: string; // исходное имя файла (для показа)
  data: ArrayBuffer; // содержимое (для загрузки в Storage)
  mime: string;
  size: number;
}

// Разрешаем только документы: PDF и Word
const ALLOWED_TYPES = [
  'application/pdf',
  'application/msword',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
];

export const MAX_FILE_SIZE = 10 * 1024 * 1024; // 10 МБ

// Открывает окно выбора документа. Возвращает файл, null (отмена) или 'too-big'.
export async function pickDocument(): Promise<PickedFile | null | 'too-big'> {
  const result = await DocumentPicker.getDocumentAsync({
    type: ALLOWED_TYPES,
    copyToCacheDirectory: true,
    multiple: false,
  });
  if (result.canceled) return null;

  const asset = result.assets[0];
  if (!asset) return null;
  if (asset.size != null && asset.size > MAX_FILE_SIZE) return 'too-big';

  let data: ArrayBuffer;
  if (Platform.OS === 'web') {
    // на вебе пикер отдаёт обычный File-объект
    data = asset.file
      ? await asset.file.arrayBuffer()
      : await (await fetch(asset.uri)).arrayBuffer();
  } else {
    // на телефоне читаем файл с диска в base64 и переводим в ArrayBuffer
    const base64 = await FileSystem.readAsStringAsync(asset.uri, {
      encoding: FileSystem.EncodingType.Base64,
    });
    data = decode(base64);
  }

  if (data.byteLength > MAX_FILE_SIZE) return 'too-big';

  return {
    name: asset.name,
    data,
    mime: asset.mimeType ?? 'application/octet-stream',
    size: asset.size ?? data.byteLength,
  };
}
