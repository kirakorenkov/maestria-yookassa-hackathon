import { useEffect, useState } from 'react';

import { createSignedUrls, orderPhotoPath, readSignedUrls } from '@/lib/storage';

/**
 * Ссылки на фото заказа → ссылки, по которым фото реально показывается.
 *
 * Бакет order-photos закрытый: сохранённая ссылка сама по себе не работает,
 * её должен подписать сервер. В списках это уже делал PhotoGallery, а вот
 * формы (заявка, отзыв) показывали то, что вернула загрузка, — и человек
 * не видел только что приложенное фото. Хук закрывает этот пробел одинаково
 * для всех мест.
 *
 * Подписываем ПАЧКОЙ, а не по одной. Раньше здесь стоял запрос на каждую
 * фотографию: пять снимков в заявке — пять обращений к серверу, и каждое
 * со своей задержкой. Теперь это один запрос на весь набор, а уже известные
 * ссылки берутся из памяти (см. lib/storage) и не спрашиваются вовсе.
 *
 * Ответ той же длины и в том же порядке, что и запрос; на месте ещё не
 * подписанных — null, чтобы форма нарисовала заглушку, а не съехала.
 */
/** Подписи, уже лежащие в памяти. Открытые ссылки возвращаются как есть. */
function known(key: string): (string | null)[] {
  const list = key ? key.split('|') : [];
  const paths = list.map(orderPhotoPath);
  const signed = readSignedUrls('order-photos', paths.map((p) => p ?? ''));
  return list.map((url, i) => (paths[i] ? signed[i] : url));
}

export function useResolvedPhotos(urls: string[]): (string | null)[] {
  // Ключ строкой: массив каждый раз новый, и сравнение по ссылке
  // перезапускало бы подписывание на каждый рендер
  const key = urls.join('|');

  /**
   * Начинаем с того, что уже известно, а не с пустоты.
   *
   * Раньше здесь всегда стоял пустой массив, и первый кадр экрана рисовался
   * без фотографий — даже когда все подписи лежали в памяти: за ними шёл
   * асинхронный запрос, и ответ приходил кадром позже. В браузере, где
   * память о подписях переживает перезагрузку (см. lib/storage), это и был
   * тот самый пустой прямоугольник на месте фотографии.
   */
  const [resolved, setResolved] = useState<(string | null)[]>(() => known(key));

  useEffect(() => {
    const list = key ? key.split('|') : [];
    if (list.length === 0) {
      setResolved([]);
      return;
    }

    let alive = true;

    // Открытые ссылки (портфолио, отзывы) подписывать нечем и незачем —
    // они уходят в ответ как есть
    const paths = list.map(orderPhotoPath);
    const needSigning = paths.filter((p): p is string => !!p);

    createSignedUrls('order-photos', needSigning).then((signed) => {
      if (!alive) return;

      const byPath = new Map<string, string | null>();
      needSigning.forEach((path, i) => byPath.set(path, signed[i]));

      setResolved(list.map((url, i) => {
        const path = paths[i];
        return path ? (byPath.get(path) ?? null) : url;
      }));
    });

    return () => {
      alive = false;
    };
  }, [key]);

  // Пока ответ на ЭТОТ набор не пришёл, показываем известное о нём: длина
  // не совпадает ровно тогда, когда в состоянии лежит ответ на прошлый
  // набор, а рисовать чужие фотографии нельзя
  return resolved.length === urls.length ? resolved : known(key);
}
