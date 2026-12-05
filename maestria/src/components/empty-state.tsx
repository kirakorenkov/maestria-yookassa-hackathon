import { type LucideIcon } from 'lucide-react-native';
import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Path } from 'react-native-svg';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

// Пустой экран: значок + заголовок + подсказка что делать + кнопка.
//
// Кнопка появилась не для красоты. Подсказка «найдите мастера в разделе
// «Мастера» и отправьте заявку» объясняет дорогу словами, а человек в этот
// момент стоит на пустом экране и хочет нажать. Дорога описана — идти
// приходится самому: найти нижнюю вкладку, вспомнить, как называется
// раздел. Кнопка делает ровно то, что уже написано в подсказке.
//
// Именно иконка, а не эмодзи: эмодзи рисуется системным шрифтом, выглядит
// по-разному на Windows, iPhone и Android и выпадает из набора — на белом
// минималистичном экране цветная картинка кричит громче заголовка.
//
// За значком — нить с узелком-иглой, тонкой линией. Это единственное место
// во всём приложении, где рисунок уместен: на рабочих экранах он мешал бы
// работать, а здесь работы нет — есть пустое место, и его надо чем-то
// объяснить. Рисунок один на все пустые экраны, а разделу отвечает значок в
// середине: четыре разных картинки читались бы четырьмя разными
// приложениями.
export function EmptyState({
  icon: Icon,
  title,
  hint,
  action,
}: {
  icon: LucideIcon;
  title: string;
  hint?: string;
  /** Куда звать с пустого экрана. Без действия — просто ждать нечего */
  action?: { label: string; onPress: () => void };
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={styles.wrap}>
      <View style={styles.art}>
        {/* Нить проходит за значком: линия входит слева, ныряет под круг и
            выходит справа с иглой на конце. Ширина 168 при круге в 48 —
            нити нужно место, чтобы читаться нитью, а не царапиной */}
        <Svg width={168} height={64} viewBox="0 0 168 64" style={styles.thread}>
          <Path
            d="M2 40 C 26 40, 34 18, 58 18 C 74 18, 78 46, 96 46 C 116 46, 122 20, 142 20"
            stroke={P.line}
            strokeWidth={1.5}
            strokeLinecap="round"
            fill="none"
          />
          {/* Игла: короткий отрезок с ушком на конце нити */}
          <Path
            d="M142 20 L 160 12"
            stroke={P.brand}
            strokeWidth={1.5}
            strokeLinecap="round"
            fill="none"
          />
          <Circle cx={163} cy={10.5} r={2.6} stroke={P.brand} strokeWidth={1.5} fill="none" />
        </Svg>

        <View style={styles.iconWrap}>
          <Icon size={22} color={P.accentPlum} strokeWidth={1.6} />
        </View>
      </View>
      <Text style={styles.title}>{title}</Text>
      {hint ? <Text style={styles.hint}>{hint}</Text> : null}

      {/* Обводка, а не заливка: пустой экран — не то место, где на человека
          давят единственной бордовой кнопкой. Здесь ничего не срочно */}
      {action ? (
        <Pressable
          style={({ pressed }) => [styles.button, pressed && styles.pressed]}
          onPress={action.onPress}
          accessibilityRole="button"
        >
          <Text style={styles.buttonText}>{action.label}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { alignItems: 'center', paddingHorizontal: Space.xxl, paddingVertical: 48, gap: Space.sm },
  // Рама под рисунок: нить лежит слоем ниже, круг со значком — поверх неё
  art: { width: 168, height: 64, alignItems: 'center', justifyContent: 'center' },
  thread: { position: 'absolute', left: 0, top: 0 },
  /**
   * Круг со значком — тонированный, а не серая обводка.
   *
   * Пустой экран и так самое тихое место в приложении: ни списка, ни цифр,
   * ни кнопки действия. Серый значок в серой обводке на белом добавлял к
   * этому ощущение, что экран не догрузился. Тёплая заливка и цветной значок
   * говорят «здесь пока пусто», а не «здесь сломалось».
   *
   * Заливка обязательна ещё и технически: нить проходит ровно там, где
   * стоит круг, и без неё она перечёркивала бы значок.
   */
  iconWrap: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: P.accentPlumBg,
  },
  title: { fontSize: 16, fontFamily: FontFamily.semibold, color: P.ink, textAlign: 'center' },
  hint: { ...T.meta, textAlign: 'center', lineHeight: 20, maxWidth: 320 },
  button: {
    minHeight: ControlHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: Space.md,
  },
  pressed: { backgroundColor: P.bgSoft },
  buttonText: { ...T.button, fontSize: 15, color: P.ink },
}));
