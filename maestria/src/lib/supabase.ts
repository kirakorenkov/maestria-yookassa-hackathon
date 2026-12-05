import 'react-native-url-polyfill/auto';

import { createClient } from '@supabase/supabase-js';
import * as SecureStore from 'expo-secure-store';
import { AppState, Platform } from 'react-native';

import { configureConnectionProbe, trackedFetch } from './connection';
import { clearScreenCache } from './screen-cache';

const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL ?? '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY ?? '';

const fetchWithLoginTimeout: typeof fetch = async (input, init) => {
  if (input !== `${supabaseUrl}/auth/v1/token?grant_type=password` || init?.signal) {
    return trackedFetch(input, init);
  }

  // На нестабильной сети браузер может долго ждать ответа. Прерываем сам
  // запрос входа, чтобы кнопка снова стала доступна и вход не завершился позже сам.
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 12_000);
  try {
    return await trackedFetch(input, { ...init, signal: controller.signal });
  } catch (error) {
    if (controller.signal.aborted) throw new Error('Sign-in network timeout');
    throw error;
  } finally {
    clearTimeout(timeout);
  }
};

// expo-secure-store не работает на вебе — используем localStorage там
const storage =
  Platform.OS === 'web'
    ? {
        // localStorage есть только в браузере; при серверной отрисовке (output: static) его нет
        getItem: (key: string) =>
          Promise.resolve(typeof localStorage !== 'undefined' ? localStorage.getItem(key) : null),
        setItem: (key: string, value: string) => {
          if (typeof localStorage !== 'undefined') localStorage.setItem(key, value);
          return Promise.resolve();
        },
        removeItem: (key: string) => {
          if (typeof localStorage !== 'undefined') localStorage.removeItem(key);
          return Promise.resolve();
        },
      }
    : {
        getItem: async (key: string) => (await SecureStore.getItemAsync(key)) ?? null,
        setItem: (key: string, value: string) => SecureStore.setItemAsync(key, value),
        removeItem: (key: string) => SecureStore.deleteItemAsync(key),
      };

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage,
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: false,
  },
  // Каждый запрос отмечает, есть ли связь, — по этому живёт плашка
  // «Нет соединения» (lib/connection)
  global: { fetch: fetchWithLoginTimeout },
});

// Пока связи нет, проверяем её лёгким запросом к самой базе
configureConnectionProbe(`${supabaseUrl}/auth/v1/health`, { apikey: supabaseAnonKey });

/**
 * На телефоне обновление токена идёт только пока приложение открыто.
 *
 * Пропуск в 3600 секунд живёт у ключа доступа, и библиотека продлевает его
 * по таймеру. Свёрнутое приложение таймеров не крутит: человек убрал его на
 * час, вернулся — ключ просрочен, и обратно он попадает на экран входа.
 *
 * Поэтому таймер останавливаем при уходе в фон и заводим заново при
 * возвращении: первым делом продлевается ключ, и человек оказывается там,
 * где ушёл. Так это и предписано делать в React Native — на вебе за тем же
 * следит сама библиотека, там подписка не нужна.
 */
if (Platform.OS !== 'web') {
  AppState.addEventListener('change', (state) => {
    if (state === 'active') supabase.auth.startAutoRefresh();
    else supabase.auth.stopAutoRefresh();
  });
}

/**
 * Намеренный выход — в отличие от «сессия пропала сама».
 *
 * Разница нужна ровно в одном месте (features/auth/auth-context), где
 * пропавшую сессию пробуют вернуть, прежде чем показать экран входа. Своё
 * нажатие «Выйти» и удаление аккаунта возвращать, разумеется, нельзя.
 *
 * Признак живёт здесь, а не в контексте, потому что выйти можно тремя
 * путями — из профиля, из формы входа и после удаления аккаунта, — и все
 * три идут через этот файл.
 */
let deliberate = false;

/** Отметить, что следующий выход — по воле человека. */
export function markDeliberateSignOut() {
  deliberate = true;
}

/** Был ли выход намеренным. Ответ одноразовый: спросили — признак снят. */
export function takeDeliberateSignOut(): boolean {
  const was = deliberate;
  deliberate = false;
  return was;
}

export async function signOut() {
  markDeliberateSignOut();
  await supabase.auth.signOut();

  // Списки, которые экраны показывали «сразу», стираются здесь же: между
  // выходом и следующим входом компьютером может воспользоваться другой
  // человек, и чужие заказы не должны лежать у него под рукой
  await clearScreenCache();
}
