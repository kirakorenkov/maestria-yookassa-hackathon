import { useEffect, useState } from 'react';

import { thumbUrl } from '@/lib/thumbs';

/**
 * Показать уменьшенную копию, если она существует, иначе оригинал.
 *
 * Сначала было проще: подставить адрес копии и откатиться на оригинал по
 * ошибке загрузки. Не работает — `onError` у expo-image на вебе не
 * приходит, и все фотографии, загруженные до появления копий, просто
 * оставались пустыми. Ошибка ровно того рода, которую видно только на
 * живых данных: на новых загрузках всё было бы прекрасно.
 *
 * Поэтому спрашиваем прямо: один запрос HEAD на адрес копии. Он не тянет
 * саму картинку — только заголовки, это сотни байт. Ответ помним в общей
 * памяти на всё приложение: одна и та же работа встречается в каталоге, на
 * главной и в портфолио, и переспрашивать про неё незачем.
 */

/** Ответ по каждому адресу: есть копия или нет. Живёт до перезагрузки. */
const known = new Map<string, boolean>();
/** Незавершённые запросы, чтобы три плитки одной работы не спросили трижды */
const asking = new Map<string, Promise<boolean>>();

async function hasThumb(url: string): Promise<boolean> {
  const cached = known.get(url);
  if (cached !== undefined) return cached;

  const running = asking.get(url);
  if (running) return running;

  const ask = fetch(url, { method: 'HEAD' })
    .then((r) => r.ok)
    // Сеть отвалилась — считаем, что копии нет: оригинал покажется точно
    .catch(() => false)
    .then((ok) => {
      known.set(url, ok);
      asking.delete(url);
      return ok;
    });

  asking.set(url, ask);
  return ask;
}

export function useThumb(url: string | null | undefined): string | undefined {
  const small = thumbUrl(url);
  // Пока не знаем — показываем оригинал: пустое место вместо фотографии
  // хуже лишних килобайт
  const [uri, setUri] = useState<string | undefined>(url ?? undefined);

  useEffect(() => {
    let alive = true;
    setUri(url ?? undefined);
    if (!url || !small) return;

    // Уже спрашивали — ставим ответ сразу, без мигания
    const cached = known.get(small);
    if (cached !== undefined) {
      if (cached) setUri(small);
      return;
    }

    hasThumb(small).then((ok) => {
      if (alive && ok) setUri(small);
    });

    return () => {
      alive = false;
    };
  }, [url, small]);

  return uri;
}
