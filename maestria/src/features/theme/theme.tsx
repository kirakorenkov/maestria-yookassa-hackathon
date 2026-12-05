import AsyncStorage from '@react-native-async-storage/async-storage';
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react';
import { Platform, StyleSheet, useColorScheme } from 'react-native';

import { DarkPalette, makeTypo, Palette, type ThemePalette, type ThemeTypo } from '@/constants/design';

export interface Theme {
  scheme: 'light' | 'dark';
  /** Палитра. Короткое имя: в стилях она встречается на каждой строке */
  P: ThemePalette;
  /** Типографика той же темы */
  T: ThemeTypo;
}

/**
 * Выбор человека, а не итоговая тема.
 *
 * `system` — не третий цвет, а отказ выбирать: тогда тема идёт за настройкой
 * телефона или браузера и меняется вместе с ней. Это и есть значение по
 * умолчанию: большинство уже выбрало тему один раз в системе, и спрашивать
 * второй раз — навязываться. Но у тех, кому нужно иначе (например, светлая
 * система и тёмное приложение вечером), выбор должен быть.
 */
export type ThemePreference = 'system' | 'light' | 'dark';

/**
 * Ключ в хранилище. На вебе AsyncStorage — это localStorage с тем же именем
 * ключа, поэтому то же значение читает скрипт в `+html.tsx` ещё до запуска
 * приложения, чтобы не было белой вспышки.
 */
export const THEME_KEY = 'maestria.theme';

const LIGHT: Theme = { scheme: 'light', P: Palette, T: makeTypo(Palette) };
const DARK: Theme = { scheme: 'dark', P: DarkPalette, T: makeTypo(DarkPalette) };

const ThemeCtx = createContext<Theme>(LIGHT);

interface PreferenceValue {
  preference: ThemePreference;
  setPreference: (next: ThemePreference) => void;
}

const PreferenceCtx = createContext<PreferenceValue>({
  preference: 'system',
  setPreference: () => {},
});

/**
 * Тема приложения: выбор человека, а если выбора нет — настройка системы.
 */
export function AppThemeProvider({ children }: { children: ReactNode }) {
  const [preference, setPreferenceState] = useState<ThemePreference>(readStoredSync);
  const system = useSystemScheme();

  // На телефоне синхронно прочитать хранилище нельзя, поэтому первый кадр
  // рисуется по системе, а сохранённый выбор приезжает следом.
  useEffect(() => {
    if (Platform.OS === 'web') return;
    let cancelled = false;

    AsyncStorage.getItem(THEME_KEY)
      .then((raw) => {
        if (!cancelled && isPreference(raw)) setPreferenceState(raw);
      })
      .catch(() => {
        // Не смогли прочитать — остаёмся на системной теме. Ради настройки
        // оформления не стоит показывать человеку ошибку.
      });

    return () => {
      cancelled = true;
    };
  }, []);

  const scheme = preference === 'system' ? system : preference;
  const theme = scheme === 'dark' ? DARK : LIGHT;

  // Браузеру тему сообщаем отдельно: он красит по ней полосы прокрутки,
  // выпадающие списки и подложку страницы — то, что рисуем не мы.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof document === 'undefined') return;
    document.documentElement.style.colorScheme = scheme;
    document.body.style.backgroundColor = theme.P.bg;

    /**
     * И метку темы на странице — для глобального CSS.
     *
     * Без неё правила в +html.tsx знали только про настройку СИСТЕМЫ
     * (`prefers-color-scheme`), а приложение красится по выбору человека.
     * Стоило этим двум разойтись — система тёмная, выбрана светлая, — и
     * страница получала тёмные правила поверх светлых экранов: наведение
     * осветляло всё на десять процентов, и белое выгорало добела. В одном
     * браузере это было видно, в другом нет — ровно потому, что настройка
     * системы у них разная.
     */
    document.documentElement.setAttribute('data-theme', scheme);
  }, [scheme, theme]);

  const setPreference = useCallback((next: ThemePreference) => {
    setPreferenceState(next);
    AsyncStorage.setItem(THEME_KEY, next).catch(() => {
      // Выбор не сохранился — в этом запуске тема всё равно применилась.
    });
  }, []);

  const preferenceValue = useMemo(
    () => ({ preference, setPreference }),
    [preference, setPreference],
  );

  return (
    <PreferenceCtx.Provider value={preferenceValue}>
      <ThemeCtx.Provider value={theme}>{children}</ThemeCtx.Provider>
    </PreferenceCtx.Provider>
  );
}

function isPreference(value: string | null): value is ThemePreference {
  return value === 'system' || value === 'light' || value === 'dark';
}

/**
 * Сохранённый выбор на вебе — до первой отрисовки.
 *
 * Здесь важна именно синхронность: если прочитать выбор в useEffect, первый
 * кадр нарисуется системной темой и человек увидит вспышку чужого цвета.
 */
function readStoredSync(): ThemePreference {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return 'system';

  try {
    const raw = window.localStorage.getItem(THEME_KEY);
    return isPreference(raw) ? raw : 'system';
  } catch {
    // localStorage может быть закрыт настройками браузера
    return 'system';
  }
}

const DARK_QUERY = '(prefers-color-scheme: dark)';

/**
 * Тема системы.
 *
 * На телефоне достаточно useColorScheme. В браузере он сообщает тему при
 * загрузке, но смену «на лету» до нас не доводил: человек переключал тему
 * в системе, фон страницы менялся (это делает CSS), а текст оставался от
 * прежней темы — то есть белым по белому. Поэтому на вебе слушаем медиазапрос
 * сами и им же перекрываем ответ.
 */
function useSystemScheme(): 'light' | 'dark' {
  const native = useColorScheme();
  const isWeb = Platform.OS === 'web' && typeof window !== 'undefined' && !!window.matchMedia;

  const [web, setWeb] = useState<'light' | 'dark' | null>(() =>
    isWeb ? (window.matchMedia(DARK_QUERY).matches ? 'dark' : 'light') : null,
  );

  useEffect(() => {
    if (!isWeb) return;
    const query = window.matchMedia(DARK_QUERY);
    const onChange = (e: MediaQueryListEvent) => setWeb(e.matches ? 'dark' : 'light');
    query.addEventListener('change', onChange);
    return () => query.removeEventListener('change', onChange);
  }, [isWeb]);

  return (web ?? native) === 'dark' ? 'dark' : 'light';
}

export function useTheme(): Theme {
  return useContext(ThemeCtx);
}

/** Выбор темы и способ его поменять — нужен только экрану с переключателем. */
export function useThemePreference(): PreferenceValue {
  return useContext(PreferenceCtx);
}

/**
 * Стили, знающие про тему.
 *
 * Обычный StyleSheet.create считается один раз при загрузке файла, поэтому
 * цвета в нём застывают навсегда — из-за этого приложение и не умело тёмную
 * тему. Здесь стили описываются функцией от темы, а готовый набор считается
 * по одному разу на тему и запоминается: переключение не пересобирает ничего.
 *
 * Применяется так:
 *
 *   const useStyles = makeStyles(({ P, T }) => ({
 *     card: { backgroundColor: P.bg, borderColor: P.line },
 *     name: T.title,
 *   }));
 *
 *   function Card() {
 *     const styles = useStyles();
 *   }
 */
export function makeStyles<T extends StyleSheet.NamedStyles<T>>(factory: (theme: Theme) => T) {
  const cache = new Map<Theme['scheme'], T>();

  return function useStyles(): T {
    const theme = useTheme();

    return useMemo(() => {
      const ready = cache.get(theme.scheme);
      if (ready) return ready;

      const created = StyleSheet.create(factory(theme));
      cache.set(theme.scheme, created);
      return created;
    }, [theme]);
  };
}
