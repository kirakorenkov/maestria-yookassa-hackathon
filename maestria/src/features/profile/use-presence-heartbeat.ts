import { useEffect } from 'react';
import { AppState, Platform } from 'react-native';

import { resetPresenceThrottle, touchPresence } from './presence';

/** Как часто отмечаемся, пока человек у экрана. */
const EVERY_MS = 3 * 60 * 1000;

/**
 * Отмечает, что человек у экрана, — источник строки «был в сети».
 *
 * Живёт в корне приложения, а не на экранах переписки: заходил человек в
 * приложение или нет — вопрос не про чат. Мастер, который весь вечер
 * разбирал заявки и ни разу не открыл переписку, был в сети ровно так же.
 *
 * Отмечаемся раз в три минуты, а не на каждое движение: точность до минуты
 * никому не нужна, а запрос на каждый переход между экранами — это трафик
 * там, где его считают.
 *
 * Возвращение к приложению отмечаем сразу и без оглядки на счётчик: это
 * ровно тот момент, когда «в сети» становится правдой, и ждать до трёх
 * минут, чтобы это признать, глупо.
 */
export function usePresenceHeartbeat(signedIn: boolean) {
  useEffect(() => {
    if (!signedIn) {
      // Вышли — следующий вошедший должен отметиться сразу, а не донашивать
      // чужой счётчик
      resetPresenceThrottle();
      return;
    }

    touchPresence(true);
    const timer = setInterval(() => touchPresence(), EVERY_MS);

    // Возвращение из фона: на телефоне это состояние приложения, в браузере —
    // видимость вкладки. Событие разное, повод один
    let stop: (() => void) | undefined;
    if (Platform.OS === 'web') {
      const onVisible = () => {
        if (typeof document !== 'undefined' && !document.hidden) touchPresence(true);
      };
      document?.addEventListener('visibilitychange', onVisible);
      stop = () => document?.removeEventListener('visibilitychange', onVisible);
    } else {
      const sub = AppState.addEventListener('change', (state) => {
        if (state === 'active') touchPresence(true);
      });
      stop = () => sub.remove();
    }

    return () => {
      clearInterval(timer);
      stop?.();
    };
  }, [signedIn]);
}
