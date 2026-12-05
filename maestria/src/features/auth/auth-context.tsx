import { type Session } from '@supabase/supabase-js';
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';

import { checkIsAdmin } from '@/features/admin/admin';
import { leavePresence } from '@/features/profile/presence';
import { getProfile } from '@/features/profile/profile';
import { type Profile } from '@/features/profile/types';
import { forgetSignedUrls } from '@/lib/storage';
import { signOut as libSignOut, supabase, takeDeliberateSignOut } from '@/lib/supabase';

interface AuthContextValue {
  session: Session | null;
  profile: Profile | null;
  /**
   * Владелец площадки: видит раздел модерации. Ответ приходит от базы, а не
   * из профиля — подделать на стороне приложения нечего, права всё равно
   * проверяются в базе на каждом запросе.
   */
  isAdmin: boolean;
  /** true пока идёт первая загрузка сессии и профиля */
  initializing: boolean;
  /**
   * true пока для уже известной сессии подгружается профиль. Нужен корневой
   * навигации: без него момент «сессия есть, профиль ещё не пришёл» читался
   * как «профиль не создан», и на долю секунды мигал экран онбординга.
   */
  profileLoading: boolean;
  /** перечитать профиль из БД (вызывать после создания/обновления профиля) */
  refreshProfile: () => Promise<void>;
  signOut: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [isAdmin, setIsAdmin] = useState(false);
  const [initializing, setInitializing] = useState(true);
  const [profileLoading, setProfileLoading] = useState(false);
  /**
   * Последний известный ключ обновления.
   *
   * Нужен ниже, чтобы вернуть внезапно пропавшую сессию. Спросить его в тот
   * момент уже не у кого: к событию «вышли» библиотека успевает вычистить
   * сохранённое, и продлевать становится нечем. Поэтому держим копию в
   * памяти — она живёт ровно пока открыто приложение и никуда не пишется.
   */
  const lastRefreshToken = useRef<string | null>(null);

  const loadProfile = useCallback(async (current: Session | null) => {
    if (!current) {
      setProfile(null);
      setIsAdmin(false);
      setProfileLoading(false);
      return;
    }
    setProfileLoading(true);
    try {
      // Оба запроса разом: раздел модерации решается вместе с ролью,
      // и ждать их по очереди значит лишний раз моргнуть навигацией
      const [p, admin] = await Promise.all([getProfile(current.user.id), checkIsAdmin()]);
      setProfile(p);
      setIsAdmin(admin);
    } finally {
      setProfileLoading(false);
    }
  }, []);

  useEffect(() => {
    let mounted = true;

    supabase.auth.getSession().then(async ({ data: { session } }) => {
      if (!mounted) return;
      lastRefreshToken.current = session?.refresh_token ?? null;
      setSession(session);
      await loadProfile(session);
      setInitializing(false);
    });

    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      if (!mounted) return;

      /**
       * Пропала сессия, о которой не просили, — пробуем вернуть её, прежде
       * чем показывать экран входа.
       *
       * Ключ доступа живёт час и продлевается по таймеру. Браузер таймеры в
       * фоновой вкладке замедляет, а спящий компьютер останавливает вовсе:
       * человек оставил вкладку открытой, вернулся через несколько часов —
       * и обнаружил себя вышедшим, хотя ничего не нажимал. Продление ключа
       * в этот момент чаще всего проходит: ключ обновления, в отличие от
       * ключа доступа, столько не протухает.
       *
       * Одна попытка, не цикл: если и она не прошла, значит вход правда
       * недействителен — тогда экран входа честен. Своё нажатие «Выйти»
       * сюда не попадает.
       */
      if (event === 'SIGNED_OUT' && !takeDeliberateSignOut() && lastRefreshToken.current) {
        const { data } = await supabase.auth.refreshSession({
          refresh_token: lastRefreshToken.current,
        });
        if (!mounted) return;
        // Получилось — уходим: библиотека сама пришлёт сюда новую сессию
        // отдельным событием, и профиль подгрузится на нём
        if (data.session) return;
        // Не получилось — вход правда недействителен, второй раз не пробуем
        lastRefreshToken.current = null;
      }

      lastRefreshToken.current = session?.refresh_token ?? lastRefreshToken.current;

      /**
       * Первое событие и продление ключа профиль не меняют — не грузим его
       * заново.
       *
       * INITIAL_SESSION приходит сразу при подписке, одновременно с
       * getSession выше, и профиль с проверкой «админ ли» уходили в базу
       * дважды при каждом открытии приложения. TOKEN_REFRESHED приходит раз
       * в час, и на время перезагрузки профиля навигация замирала. Человек
       * тот же — нужна только свежая сессия.
       */
      if (event === 'INITIAL_SESSION' || event === 'TOKEN_REFRESHED') {
        setSession(session);
        return;
      }

      // Флаг ставим раньше сессии: иначе между setSession и ответом getProfile
      // успевает пройти рендер, где профиля ещё нет, и навигация мигает онбордингом.
      if (session) setProfileLoading(true);
      setSession(session);
      await loadProfile(session);
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [loadProfile]);

  const refreshProfile = useCallback(async () => {
    const { data: { session } } = await supabase.auth.getSession();
    setSession(session);
    await loadProfile(session);
  }, [loadProfile]);

  const signOut = useCallback(async () => {
    /**
     * Сначала гасим «в сети», потом выходим.
     *
     * Именно в таком порядке: после выхода прав на эту отметку уже нет, и
     * собеседник ещё пять минут видел бы зелёную точку у человека, который
     * закрыл приложение у него на глазах. Не получилось — не беда: время
     * последнего движения всё равно состарится само.
     */
    await leavePresence().catch(() => {});

    // Через общий signOut, а не supabase.auth напрямую: он помечает выход
    // намеренным, иначе обработчик выше примет его за сбой и попробует
    // вернуть сессию, из которой человек только что вышел
    await libSignOut();
    // Ссылки на закрытые фотографии — тоже память о прошлом входе.
    // Чистится здесь, а не в lib/supabase: тот файл не должен зависеть от
    // хранилища, которое зависит от него самого (круг в зависимостях)
    forgetSignedUrls();
  }, []);

  return (
    <AuthContext.Provider
      value={{ session, profile, isAdmin, initializing, profileLoading, refreshProfile, signOut }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth должен использоваться внутри <AuthProvider>');
  return ctx;
}
