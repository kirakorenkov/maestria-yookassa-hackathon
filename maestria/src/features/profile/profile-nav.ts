import {
  Calendar,
  CalendarDays,
  FileText,
  Heart,
  LayoutDashboard,
  LifeBuoy,
  MessageSquareText,
  Ruler,
  Scissors,
  ShieldCheck,
  Shirt,
  User,
  type LucideIcon,
} from 'lucide-react-native';

import { ADMIN_ROUTE } from '@/features/admin/admin';

/**
 * Состав личного кабинета — один список на боковую колонку, меню под
 * аватаркой и плитки на телефоне.
 *
 * Держим в одном месте, потому что списков этих три и расходятся они молча:
 * добавили раздел в колонку, забыли в меню — и человек находит его только
 * с одного экрана. Порядок здесь и есть порядок на экране.
 */

export interface ProfileNavItem {
  key: string;
  label: string;
  icon: LucideIcon;
  route: string;
  /** Какой счётчик показать справа. Нет счётчика — нет и числа */
  count?: 'things' | 'measurements' | 'favorites' | 'slots';
}

export interface ProfileNavGroup {
  title: string;
  items: ProfileNavItem[];
}

/**
 * Разделы клиента.
 *
 * «Мои мерки» со значком линейки, а не бирки: бирка в приложении уже
 * означает другое — состав ткани и уход у сшитой вещи, — и один значок на
 * два смысла путал бы сильнее, чем помогал.
 */
export function clientNav(isAdmin: boolean): ProfileNavGroup[] {
  const groups: ProfileNavGroup[] = [
    {
      title: 'Личное',
      items: [
        { key: 'overview', label: 'Обзор', icon: LayoutDashboard, route: '/(app)/client/(tabs)/profile' },
        { key: 'personal', label: 'Личные данные', icon: User, route: '/(app)/client/personal' },
        { key: 'account', label: 'Аккаунт', icon: ShieldCheck, route: '/(app)/client/account' },
      ],
    },
    {
      title: 'Гардероб',
      items: [
        { key: 'things', label: 'Мои вещи', icon: Shirt, route: '/(app)/client/things', count: 'things' },
        {
          key: 'measurements',
          label: 'Мои мерки',
          icon: Ruler,
          route: '/(app)/client/measurements',
          count: 'measurements',
        },
        {
          key: 'favorites',
          label: 'Избранные мастера',
          icon: Heart,
          route: '/(app)/client/favorites',
          count: 'favorites',
        },
      ],
    },
    {
      title: 'Помощь',
      items: [{ key: 'support', label: 'Поддержка', icon: LifeBuoy, route: '/(app)/client/support' }],
    },
  ];

  /**
   * Раздел владельца площадки. В макете его не было вовсе — а это
   * единственный вход в разбор жалоб, и без него они остались бы
   * непрочитанными.
   */
  if (isAdmin) {
    groups[groups.length - 1].items.push({
      key: 'admin',
      label: 'Модерация',
      icon: ShieldCheck,
      route: ADMIN_ROUTE as string,
    });
  }

  return groups;
}

/** Разделы мастера. */
export function masterNav(isAdmin: boolean): ProfileNavGroup[] {
  const groups: ProfileNavGroup[] = [
    {
      title: 'Мастерская',
      items: [
        { key: 'overview', label: 'Обзор', icon: LayoutDashboard, route: '/(app)/master/(tabs)/profile' },
        { key: 'card', label: 'Моя карточка', icon: FileText, route: '/(app)/master/edit-profile' },
        /**
         * Сразу под карточкой: новый мастер без проверки в каталоге не
         * виден, и это второе, что ему надо сделать после карточки.
         */
        { key: 'documents', label: 'Проверка документов', icon: ShieldCheck, route: '/(app)/master/documents' },
        {
          key: 'slots',
          label: 'Слоты для примерки',
          icon: Calendar,
          route: '/(app)/master/slots',
          count: 'slots',
        },
        { key: 'services', label: 'Ремонт и подгонка', icon: Scissors, route: '/(app)/master/services' },
        /**
         * «Моя загрузка» в макете тоже отсутствовала. Экран живой: по нему
         * мастер решает, браться ли за срочный заказ. Единственным входом
         * оставалась плитка на главной.
         */
        { key: 'workload', label: 'Моя загрузка', icon: LayoutDashboard, route: '/(app)/master/workload' },
        /**
         * «Календарь работ» рядом с загрузкой, но это разные вопросы:
         * загрузка отвечает «когда я смогу взяться» и считает неделями,
         * календарь — «что у меня в этот день».
         */
        { key: 'calendar', label: 'Календарь работ', icon: CalendarDays, route: '/(app)/master/calendar' },
        /**
         * Заготовки ответов правят отдельно, не в разговоре с клиентом:
         * в переписке остаётся только ряд для подстановки.
         */
        { key: 'replies', label: 'Заготовки ответов', icon: MessageSquareText, route: '/(app)/master/replies' },
      ],
    },
    {
      title: 'Личное',
      items: [
        { key: 'personal', label: 'Личные данные', icon: User, route: '/(app)/master/personal' },
        { key: 'account', label: 'Аккаунт', icon: ShieldCheck, route: '/(app)/master/account' },
        { key: 'support', label: 'Поддержка', icon: LifeBuoy, route: '/(app)/master/support' },
      ],
    },
  ];

  if (isAdmin) {
    groups[groups.length - 1].items.push({
      key: 'admin',
      label: 'Модерация',
      icon: ShieldCheck,
      route: ADMIN_ROUTE as string,
    });
  }

  return groups;
}

/**
 * Совпадает ли пункт с текущим адресом.
 *
 * Сравниваем по хвосту, а не целиком: expo-router отдаёт путь без групп в
 * скобках — «/client/personal», тогда как в маршруте они есть.
 */
export function isActiveRoute(pathname: string, route: string): boolean {
  const clean = route.replace(/\([^)]*\)\//g, '').replace(/\/+/g, '/');
  return pathname === clean || pathname === clean.replace(/\/profile$/, '/profile');
}
