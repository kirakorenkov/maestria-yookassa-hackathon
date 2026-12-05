import { type LucideIcon } from 'lucide-react-native';
import { Pressable, Text, View, type ViewStyle } from 'react-native';

import { OrderPhoto } from '@/components/order-photo';

import {
  ContentWidth,
  FontFamily,
  GridWidth,
  Radius,
  Space,
  } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Общая часть карточки заказа — одна на клиента и мастера.
 *
 * Экраны заказов у обеих ролей показывают одно и то же событие с разных
 * сторон, и раньше это была буквально две копии вёрстки. Копии разъезжались
 * молча: у клиента кнопки «Принять/Отклонить» были со скруглением 8 и
 * отступом 10, у мастера — 10 и 12. Никто этого не задумывал — просто правки
 * шли по одному экрану за раз.
 *
 * Поэтому сюда вынесено ровно то, что действительно одинаково: рама карточки,
 * её шапка, строка «подпись — значение», счётчик ожидания и пара
 * «принять / отклонить». Всё, что у ролей по существу разное — смета
 * против её редактора, лента этапов против отметки этапа, — намеренно
 * осталось на своих экранах: сводить разное в один компонент с флагами
 * значит менять две понятные копии на одну непонятную.
 */

export const useOrderCardStyles = makeStyles(({ P, T }) => ({
  // ——— экран целиком ———
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: P.bg },
  container: { flex: 1, paddingHorizontal: Space.lg, backgroundColor: P.bg },
  headerRow: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: Space.md,
  },
  heading: T.h1,
  list: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingBottom: Space.xl,
    gap: Space.md,
  },
  // Два столбца карточек: шире, но каждая карточка остаётся читаемой
  listWide: { maxWidth: GridWidth },
  /**
   * Карточки в ряду одной высоты.
   *
   * Было flex-start — каждая держала свою высоту, и ряд получался рваным:
   * соседние заказы обрывались на разных уровнях, будто вёрстка поехала.
   * stretch тянет обе до высоты большей; пустое место внизу короткой читается
   * как воздух, а разнобой читался как ошибка.
   */
  gridRow: { gap: Space.md, alignItems: 'stretch' },
  empty: { ...T.meta, textAlign: 'center', marginTop: 60 },
  error: { ...T.meta, color: P.danger, marginBottom: Space.sm, width: '100%', maxWidth: ContentWidth, alignSelf: 'center' },

  // ——— карточка ———
  // Белая в рамке-волосинке, а не серая коробка
  card: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    padding: Space.lg,
    gap: Space.md,
    backgroundColor: P.surface,
  },
  cardHighlight: { borderColor: P.brand, backgroundColor: P.brandTint },
  // Нажатие на карточку целиком: меняем только фон — рамка на миг спорила бы
  // с подсветкой из уведомления
  cardPressed: { backgroundColor: P.bgSoft },
  cardTile: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0 },
  /**
   * Пустое место в последней строке — та же карточка, только невидимая.
   * Простой <View style={{flex:1}}> не годится: при flexBasis 0 отступы и
   * рамка прибавляются сверх доли свободного места, и карточка выходит шире
   * пустого места рядом.
   *
   * Фон гасим тоже, а не только рамку. Раньше гасилась одна рамка, и
   * заглушка оставалась БЕЛОЙ: пока фон страницы был белым, её не было
   * видно, и ошибка не всплывала. Стоило фону стать чуть темнее — рядом с
   * единственной заявкой появилась вторая карточка, пустая. Заглушка не
   * должна зависеть от того, какого цвета страница: она пустое место, а не
   * предмет на ней.
   */
  gridGap: { borderColor: 'transparent', backgroundColor: 'transparent' },

  cardTop: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', gap: Space.sm },
  // Текст забирает остаток строки: иначе он жмётся к фотографии, а справа
  // между ним и значками остаётся дыра
  cardTopText: { flex: 1, flexShrink: 1 },
  /**
   * Фото вещи — квадратом, как в портфолио и в ленте работ.
   * 52 точки: меньше уже не картинка, а цветное пятно, больше — карточка
   * начинает листаться дольше, чем читаться.
   */
  /**
   * Фотография вещи — крупная, а не значок рядом с текстом.
   *
   * Была 52 на 52: на такой можно узнать, что фотография есть, но не саму
   * вещь. А речь в заказе всегда о вещи, и список заказов, где вместо неё
   * марка в углу, читается таблицей — как раз то, от чего мы уходим по
   * всему приложению.
   */
  cardPhoto: { width: 84, height: 84, borderRadius: Radius.lg, backgroundColor: P.lineSoft },
  orderNo: T.label,
  peerName: T.title,
  peerMeta: T.meta,
  desc: { ...T.body, fontSize: 14, lineHeight: 21 },
  date: { ...T.meta, fontSize: 12, color: P.faint },
  label: T.label,
  linkText: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium },

  // ——— строка «подпись — значение» ———
  row: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'baseline',
    gap: Space.md,
    borderTopWidth: 1,
    borderTopColor: P.lineSoft,
    paddingTop: Space.md,
  },
  rowLeft: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  rowLabel: T.meta,
  rowValue: { ...T.meta, color: P.ink, fontFamily: FontFamily.medium, textAlign: 'right' },
  rowValueStrong: T.price,

  // ——— ожидание ответа ———
  waitRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  waiting: { ...T.meta, fontSize: 12.5, flex: 1, lineHeight: 18 },
  waitingLong: { color: P.warning },

  // ——— принять / отклонить ———
  actions: { flexDirection: 'row', gap: Space.sm, marginTop: Space.xs },
  acceptBtn: {
    flex: 1,
    paddingVertical: Space.md,
    alignItems: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  acceptPressed: { backgroundColor: P.brandPress },
  acceptText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.onBrand },
  declineBtn: {
    flex: 1,
    paddingVertical: Space.md,
    alignItems: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  declineText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.danger },
  disabled: { opacity: 0.5 },
}));

/**
 * Рама карточки: подсветка при переходе из уведомления и режим плитки.
 *
 * Когда карточка ведёт на экран заказа, нажимаемой становится сама рама, а
 * не обёртка вокруг неё. Обёртка выглядит безобиднее, но ломает сетку: доля
 * ширины достаётся ей, а `flexBasis: 0` внутри неё считается уже по высоте —
 * карточка складывается в ноль, и соседние наезжают друг на друга. Одна
 * рама — один элемент сетки.
 */
export function OrderCard({
  highlighted,
  tile,
  invisible,
  onPress,
  style,
  children,
}: {
  highlighted?: boolean;
  /** В сетке из двух столбцов карточки равной ширины */
  tile?: boolean;
  /** Пустое место в последней строке сетки */
  invisible?: boolean;
  /** Вся карточка — кнопка: ведёт на экран заказа */
  onPress?: () => void;
  style?: ViewStyle;
  children?: React.ReactNode;
}) {
  const orderCardStyles = useOrderCardStyles();
  const base = [
    orderCardStyles.card,
    tile && orderCardStyles.cardTile,
    highlighted && orderCardStyles.cardHighlight,
    invisible && orderCardStyles.gridGap,
    style,
  ];

  if (onPress) {
    return (
      <Pressable style={({ pressed }) => [...base, pressed && orderCardStyles.cardPressed]} onPress={onPress}>
        {children}
      </Pressable>
    );
  }

  return <View style={base}>{children}</View>;
}

/**
 * Шапка карточки: фото вещи и собеседник слева, действия справа.
 *
 * Фото — то самое, что клиент приложил к заявке. Без него список заказов
 * читается таблицей: у всех строк одинаковая форма, и различает их только
 * текст, который приходится читать. С фотографией заказ узнаётся не читая —
 * а речь всегда о вещи, и вещь у человека перед глазами.
 *
 * Места под пустую рамку не держим: у заявки без фотографий шапка остаётся
 * прежней. Серый квадрат-заглушка добавил бы пустоты ровно там, где мы её
 * убираем.
 *
 * Показываем через OrderPhoto, а не обычной картинкой: бакет с фотографиями
 * заказов закрытый, и сохранённая ссылка сама по себе даёт белый квадрат.
 */
export function OrderCardHead({
  number,
  name,
  meta,
  photo,
  right,
}: {
  number: number;
  /** Имя второй стороны: клиенту — мастер, мастеру — клиент */
  name: string;
  /** Город, специализация — что уместно роли */
  meta?: string | null;
  /** Фотография вещи или референса из заявки */
  photo?: string | null;
  right?: React.ReactNode;
}) {
  const orderCardStyles = useOrderCardStyles();
  return (
    <View style={orderCardStyles.cardTop}>
      {photo ? <OrderPhoto url={photo} style={orderCardStyles.cardPhoto} /> : null}
      <View style={orderCardStyles.cardTopText}>
        <Text style={orderCardStyles.orderNo}>Заказ №{number}</Text>
        <Text style={orderCardStyles.peerName}>{name}</Text>
        {meta ? <Text style={orderCardStyles.peerMeta}>{meta}</Text> : null}
      </View>
      {right}
    </View>
  );
}

/**
 * Строка «подпись — значение», из таких собран низ карточки.
 *
 * Значок слева даёт строке лицо: цена, срок и примерка перестают быть тремя
 * одинаковыми серыми строчками, и нужную видно, не читая подписи.
 */
export function OrderRow({
  icon: Icon,
  label,
  value,
  strong,
}: {
  icon?: LucideIcon;
  label: string;
  value: string;
  strong?: boolean;
}) {
  const orderCardStyles = useOrderCardStyles();
  const { P } = useTheme();

  return (
    <View style={orderCardStyles.row}>
      <View style={orderCardStyles.rowLeft}>
        {Icon ? <Icon size={14} color={P.faint} strokeWidth={2} /> : null}
        <Text style={orderCardStyles.rowLabel}>{label}</Text>
      </View>
      <Text style={[orderCardStyles.rowValue, strong && orderCardStyles.rowValueStrong]}>
        {value}
      </Text>
    </View>
  );
}

/**
 * Сколько заявка ждёт ответа.
 *
 * Показывается обеим сторонам намеренно: клиент видит, что заявка жива и
 * замечена, мастер — что счётчик идёт. Текст после суток у ролей разный —
 * клиенту про то, что делать дальше, мастеру про то, что клиент мог уйти,
 * — поэтому он приходит снаружи.
 */
export function OrderWaiting({
  icon: Icon,
  text,
  note,
  warn,
}: {
  icon: LucideIcon;
  text: string;
  note?: string;
  warn?: boolean;
}) {
  const orderCardStyles = useOrderCardStyles();
  const { P } = useTheme();

  return (
    <View style={orderCardStyles.waitRow}>
      <Icon size={13} color={warn ? P.warning : P.faint} strokeWidth={2} />
      <Text style={[orderCardStyles.waiting, warn && orderCardStyles.waitingLong]}>
        {text}
        {warn && note ? ` — ${note}` : ''}
      </Text>
    </View>
  );
}

/** Пара «принять / отклонить»: главное действие бордовое, отказ обводкой. */
export function OrderActions({
  acceptLabel,
  declineLabel,
  onAccept,
  onDecline,
  busy,
}: {
  acceptLabel: string;
  declineLabel: string;
  onAccept: () => void;
  onDecline: () => void;
  busy?: boolean;
}) {
  const orderCardStyles = useOrderCardStyles();
  return (
    <View style={orderCardStyles.actions}>
      <Pressable
        style={[orderCardStyles.declineBtn, busy && orderCardStyles.disabled]}
        onPress={onDecline}
        disabled={busy}
      >
        <Text style={orderCardStyles.declineText}>{declineLabel}</Text>
      </Pressable>
      <Pressable
        style={({ pressed }) => [
          orderCardStyles.acceptBtn,
          pressed && orderCardStyles.acceptPressed,
          busy && orderCardStyles.disabled,
        ]}
        onPress={onAccept}
        disabled={busy}
      >
        <Text style={orderCardStyles.acceptText}>{acceptLabel}</Text>
      </Pressable>
    </View>
  );
}
