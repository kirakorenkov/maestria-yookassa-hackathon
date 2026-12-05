import { Image, type ImageStyle } from 'expo-image';
import { useEffect, useState } from 'react';

import { resolveOrderPhotoUrl } from '@/lib/storage';
import { thumbUrl } from '@/lib/thumbs';

/**
 * Фотография заказа или переписки — с подписанной ссылкой.
 *
 * Бакет `order-photos` закрытый: сохранённая ссылка сама по себе не
 * открывается, её подписывает сервер. Крупные показы это давно делают —
 * галерея заказа, просмотр во весь экран, — а списки нет, и когда я
 * поставил в них фотографию напрямую, вышли белые квадраты: место занято,
 * картинки нет.
 *
 * Сначала просим уменьшенную копию. Этим компонентом рисуют только мелкое —
 * обложку заказа, квадратик в списке переписок, — а в хранилище лежит снимок
 * с телефона целиком: несколько мегабайт на строку списка.
 *
 * Копия есть не у всех: её начали класть рядом только сейчас, у всего
 * загруженного раньше её нет. Проверяем так же, как подписываем, — просим
 * подпись на адрес копии. Нет файла (или правило доступа до него не
 * дотягивается) — подписи не будет, и мы спокойно берём оригинал. Отдельный
 * запрос «а есть ли» не нужен: ответ и так приходит.
 */

/** Подпись живёт час; обновляем заранее, чтобы картинка не отвалилась на глазах. */
const TTL = 45 * 60 * 1000;

/**
 * Общая память на всё приложение: одна и та же фотография встречается в
 * списке заказов, в списке чатов и в самой переписке. Подписывать её трижды
 * — три сетевых запроса на одну картинку.
 */
const signed = new Map<string, { url: string; at: number }>();
const asking = new Map<string, Promise<string>>();

/**
 * Фотографии, у которых копии не нашлось.
 *
 * Без этого списка каждое новое появление старой фотографии на экране
 * начиналось бы с заведомо напрасного запроса за подписью на копию.
 */
const noThumb = new Set<string>();

/**
 * Подпись на копию — или null, если копии нет.
 *
 * `resolveOrderPhotoUrl` возвращает то, что ему дали, когда подписать не
 * вышло: по этому и узнаём отказ.
 */
async function signThumb(stored: string): Promise<string | null> {
  if (noThumb.has(stored)) return null;

  const small = thumbUrl(stored);
  if (!small) return null;

  const url = await resolveOrderPhotoUrl(small);
  if (url === small) {
    noThumb.add(stored);
    return null;
  }
  return url;
}

async function sign(stored: string): Promise<string> {
  const cached = signed.get(stored);
  if (cached && Date.now() - cached.at < TTL) return cached.url;

  const running = asking.get(stored);
  if (running) return running;

  const ask = signThumb(stored)
    .then((small) => small ?? resolveOrderPhotoUrl(stored))
    .then((url) => {
      signed.set(stored, { url, at: Date.now() });
      return url;
    })
    /**
     * Неудачу тоже надо доиграть до конца.
     *
     * Пока чистка стояла только в `.then`, сорвавшийся запрос (моргнула сеть)
     * оставлял свой промис в `asking` навсегда — и эта фотография больше не
     * пробовала подписаться до перезагрузки страницы: следующий заход видел
     * «уже спрашиваем» и вставал ждать промис, который никогда не ответит.
     *
     * Возвращаем исходную строку: показать нечего, но следующая попытка
     * начнётся заново.
     */
    .catch(() => stored)
    .finally(() => {
      asking.delete(stored);
    });

  asking.set(stored, ask);
  return ask;
}

export function OrderPhoto({
  url,
  style,
}: {
  url: string | null | undefined;
  style?: ImageStyle | (ImageStyle | false | undefined)[];
}) {
  // Готовую подпись ставим сразу, без пустого кадра между отрисовками
  const ready = url ? signed.get(url) : undefined;
  const [uri, setUri] = useState<string | undefined>(
    ready && Date.now() - ready.at < TTL ? ready.url : undefined,
  );

  useEffect(() => {
    let alive = true;
    if (!url) {
      setUri(undefined);
      return;
    }

    sign(url).then((next) => {
      if (alive) setUri(next);
    });

    return () => {
      alive = false;
    };
  }, [url]);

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
      contentFit="cover"
      cachePolicy="memory-disk"
    />
  );
}
