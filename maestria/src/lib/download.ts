import * as WebBrowser from 'expo-web-browser';
import { Platform } from 'react-native';

/**
 * Скачать вложение.
 *
 * На вебе раньше открывалось новое окно браузера: пустая белая страница
 * с адресом хранилища, поверх которой падал файл. Выглядело как сбой, а имя
 * файла показывалось закодированным (%D0%A0%D0%B5%D0%B7…) — так браузер
 * читает русские буквы из адреса.
 *
 * Поэтому на вебе забираем файл сами и отдаём его ссылкой на скачивание:
 * окна не появляется, а имя ставим своё — то, под которым его приложили.
 *
 * На телефоне окно уместно: там это системный просмотрщик, а не пустая
 * вкладка, и скачивать файл в никуда незачем.
 */
export async function openAttachment(url: string, name: string): Promise<void> {
  if (Platform.OS !== 'web') {
    await WebBrowser.openBrowserAsync(url);
    return;
  }

  try {
    const response = await fetch(url);
    if (!response.ok) throw new Error(String(response.status));

    const blob = await response.blob();
    const objectUrl = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();

    // Отпускаем память, но не сразу: браузеру нужно время начать скачивание
    setTimeout(() => URL.revokeObjectURL(objectUrl), 10_000);
  } catch {
    // Не получилось забрать файл (сеть, истёкшая ссылка) — открываем как есть,
    // это хуже, но лучше, чем молча ничего не сделать
    window.open(url, '_blank');
  }
}
