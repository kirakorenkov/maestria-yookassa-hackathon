import { type UserRole } from '@/features/profile/types';

// Куда должна увести корневая навигация — отдельно от React, чтобы поведение
// можно было проверить по шагам. Здесь уже был баг: пока для новой сессии
// грузился профиль, состояние «профиля ещё не знаем» читалось как «профиля
// нет», и на долю секунды мигал экран выбора роли.

export interface GuardState {
  /** первая загрузка сессии и профиля */
  initializing: boolean;
  /** профиль для известной сессии ещё в пути */
  profileLoading: boolean;
  hasSession: boolean;
  /** null — профиля нет (нужен онбординг); роль — профиль загружен */
  role: UserRole | null;
  /** владелец площадки: ему открыт раздел модерации */
  isAdmin?: boolean;
  /** сегменты текущего маршрута (useSegments) */
  segments: string[];
  /**
   * Куда человек шёл до того, как его попросили войти. Заполняется, когда гость
   * жмёт «Оставить заявку» на публичной странице: после входа он должен
   * вернуться к мастеру, а не оказаться на главной.
   */
  pendingRoute?: string | null;
}

const COMPLETE = '/(auth)/complete-profile';
const CLIENT_HOME = '/(app)/client/(tabs)';
const MASTER_HOME = '/(app)/master/(tabs)';
/**
 * Куда попадает гость. Это главная витрины, а не каталог: список людей без
 * объяснения, куда ты попал, — плохая первая страница, и работы мастеров,
 * которые продают площадку лучше всего, оттуда не видны.
 */
const PUBLIC_HOME = '/(public)/home';

/** Витрина: каталог и карточки мастеров. Открыта всем — и гостю, и вошедшему. */
export const PUBLIC_GROUP = '(public)';

/** Маршрут для replace(), либо null — оставить пользователя где он есть. */
export function decideRoute(s: GuardState): string | null {
  // Ничего не знаем — не двигаем: любое решение сейчас будет угадыванием
  if (s.initializing || s.profileLoading) return null;

  const inAuth = s.segments[0] === '(auth)';
  const inPublic = s.segments[0] === PUBLIC_GROUP;

  // Публичные страницы никого не выгоняют: гость смотрит витрину, а вошедший
  // может открыть ссылку на мастера, которую ему прислали.
  if (inPublic) return null;

  // Гостя не гоним на форму входа — показываем витрину. Вход попросим на
  // действии («оставить заявку», «написать»), а не на входе в магазин.
  if (!s.hasSession) return inAuth ? null : PUBLIC_HOME;

  // Сессия есть, а профиля нет — это точно незавершённый онбординг
  if (!s.role) {
    const onComplete = inAuth && s.segments[1] === 'complete-profile';
    return onComplete ? null : COMPLETE;
  }

  // Вошёл после того, как его прервали на публичной странице — возвращаем туда
  if (inAuth && s.pendingRoute) return s.pendingRoute;

  // Профиль есть — держим в разделе своей роли, даже если пришли по чужому адресу
  const roleGroup = s.role === 'client' ? 'client' : 'master';
  const homeForRole = s.role === 'client' ? CLIENT_HOME : MASTER_HOME;

  // Модерация — общий раздел поверх ролей: у владельца площадки тоже есть
  // обычный аккаунт клиента или мастера, и выгонять его отсюда «в свою роль»
  // нельзя. Постороннего, наоборот, уводим домой: адрес /admin можно набрать
  // руками, и одного лишь скрытого пункта меню тут мало.
  const inAdmin = s.segments[0] === '(app)' && s.segments[1] === 'admin';
  if (inAdmin) return s.isAdmin ? null : homeForRole;

  const inCorrectGroup = s.segments[0] === '(app)' && s.segments[1] === roleGroup;
  if (inCorrectGroup) return null;
  return homeForRole;
}

/**
 * Куда вернуть человека после входа.
 *
 * Живёт вне React намеренно: значение ставится в момент нажатия «Войдите,
 * чтобы продолжить» и переживает переход на экран входа и обратно.
 * decideRoute остаётся чистой функцией — она только читает это через GuardState.
 */
let pendingRoute: string | null = null;

export function setPendingRoute(route: string | null): void {
  pendingRoute = route;
}

export function peekPendingRoute(): string | null {
  return pendingRoute;
}

export function clearPendingRoute(): void {
  pendingRoute = null;
}
