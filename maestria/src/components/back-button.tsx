import { type Href, useNavigation, usePathname, useRouter } from 'expo-router';
import { Pressable, useWindowDimensions } from 'react-native';

import { Radius, Space, WideScreen } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { GentlefaceBack } from './gentleface-icons';

/**
 * Есть ли куда возвращаться внутри приложения.
 *
 * Спрашиваем навигацию, а не историю браузера: браузерная история помнит и
 * то, что было до нашего сайта, и «назад» из неё уводит с приложения вовсе.
 * На вебе после открытия ссылки на глубокий экран стопки нет — и стрелки
 * тоже не будет: мёртвая стрелка хуже её отсутствия.
 */
export function useCanGoBack(): boolean {
  return useBackTarget() !== null;
}

/** Вкладки: у них своё нижнее меню, «назад» им не нужен. */
const TAB_ROOTS = /^\/(client|master)(\/(catalog|orders|chats|profile|portfolio))?\/?$/;

/**
 * Куда вести «назад», если истории внутри приложения нет.
 *
 * По ссылке из уведомления или письма человек попадает сразу на глубокий
 * экран — примерку, ткань, бирку. Стопки экранов под ним нет, стрелки не
 * было, а нижнее меню на этих экранах не показывается: уйти было нечем,
 * кроме адресной строки. Теперь стрелка ведёт к «родителю» — к экрану
 * заказа, к его списку, к каталогу. Мёртвой она не бывает: либо история,
 * либо известный родитель, либо стрелки нет.
 */
export function parentPath(pathname: string, wide: boolean): string | null {
  if (TAB_ROOTS.test(pathname)) return null;
  const order = /^\/(client|master)\/(fitting|fabric|passport|report|review|chat)\/([^/]+)\/?$/.exec(pathname);
  if (order) return `/${order[1]}/order-details/${order[3]}`;
  const details = /^\/(client|master)\/order-details\/[^/]+\/?$/.exec(pathname);
  if (details) return `/${details[1]}/orders`;
  const direct = /^\/(client|master)\/chat\/direct\/[^/]+\/?$/.exec(pathname);
  if (direct) return `/${direct[1]}/chats`;
  const request = /^\/client\/order\/([^/]+)\/?$/.exec(pathname);
  if (request) return `/client/master/${request[1]}`;
  if (/^\/client\/master\/[^/]+\/?$/.test(pathname)) return '/client/catalog';
  if (/^\/master\/client\/[^/]+\/?$/.test(pathname)) return '/master/orders';
  // Разделы кабинета на телефоне — к профилю, откуда в них заходят. На
  // мониторе рядом стоит колонка разделов, и стрелка там была бы лишней
  const section = /^\/(client|master)\/[^/]+\/?$/.exec(pathname);
  if (section && !wide) return `/${section[1]}/profile`;
  return null;
}

/** «back» — есть история; адрес — идём к родителю; null — стрелки нет. */
function useBackTarget(): 'back' | string | null {
  const navigation = useNavigation();
  const pathname = usePathname();
  const { width } = useWindowDimensions();
  if (TAB_ROOTS.test(pathname)) return null;
  // Вложенный навигатор (примерка) сам вернуться не может — у него один
  // экран, — а внешний может: это та же история, router.back() её знает
  if (navigation.canGoBack() || navigation.getParent()?.canGoBack()) return 'back';
  return parentPath(pathname, width >= WideScreen);
}

/**
 * Кнопка «назад».
 *
 * Она вернулась после того, как её убрали совсем. Убирали по разумной
 * причине: платформа умеет возвращать сама — свайп от края на iPhone,
 * системная кнопка на Android, стрелка браузера. На телефоне в браузере
 * это оказалось неверно: браузерная стрелка не знает про стопку экранов
 * внутри приложения и выбрасывает на главную, а свайпа от края в браузере
 * нет вовсе. Уйти с экрана становилось нечем.
 *
 * Но вернулась она в другом виде. Раньше это была служебная СТРОКА над
 * названием — «‹ Назад» у левого края колонки, на широком окне посреди
 * пустого поля, ни к чему не привязанная: она отнимала строку по высоте и
 * читалась как отдельный раздел страницы. Теперь это круглая кнопка ровно
 * того же роста, что строка названия, и стоит она В ОДНОЙ СТРОКЕ с ним,
 * слева. Так видно, к чему она относится, и лишней строки на экране нет.
 *
 * Без подписи: слово «Назад» ничего не добавляло к стрелке, а на телефоне
 * съедало место у названия экрана.
 */
export const BackButtonSize = 38;

export function BackButton({ size = 'md', onBack, label = 'Назад' }: {
  size?: 'md' | 'sm';
  onBack?: () => void;
  label?: string;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const target = useBackTarget();

  if (!target && !onBack) return null;

  return (
    <Pressable
      onPress={onBack ?? (() => (target === 'back' ? router.back() : router.replace(target as Href)))}
      style={({ pressed }) => [styles.btn, size === 'sm' && styles.btnSm, pressed && styles.pressed]}
      hitSlop={Space.sm}
      accessibilityRole="button"
      accessibilityLabel={label}
    >
      <GentlefaceBack color={P.ink} />
    </Pressable>
  );
}

const useStyles = makeStyles(({ P }) => ({
  btn: {
    width: BackButtonSize,
    height: BackButtonSize,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
    // Белая на тёплом фоне страницы — то же правило, что у карточек:
    // предмет виден цветом, а не тенью
    backgroundColor: P.surface,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnSm: { width: 32, height: 32 },
  pressed: { backgroundColor: P.bgSoft },
}));
