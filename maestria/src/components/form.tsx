import { type LucideIcon } from 'lucide-react-native';
import { forwardRef, useState } from 'react';
import { Platform, Text, TextInput, View, type TextInputProps } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

// Браузер рисует свою синюю рамку фокуса, а у нас фокус показывает линия
const webNoOutline = Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null;

/**
 * Раздел формы: значок, метка, необязательное пояснение.
 *
 * Значок здесь не украшение. Экраны выглядели пустыми потому, что метки
 * разделов — мелкие серые прописные — не держали взгляд, и страница читалась
 * как ровное поле текста. Значок даёт глазу точку, за которую можно
 * зацепиться, и делает это тише, чем крупный заголовок.
 *
 * Значки берём из того же набора, что и везде (lucide): они рисуются линией
 * той же толщины, что и наши рамки, и наследуют цвет. Эмодзи так не умеют —
 * они тянут системный шрифт, у каждого свой, и всегда выпадают из строя.
 */
export function FormSection({
  icon: Icon,
  label,
  hint,
  children,
}: {
  icon?: LucideIcon;
  label: string;
  hint?: string;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={styles.section}>
      <View style={styles.sectionHead}>
        {Icon ? <Icon size={14} color={P.faint} strokeWidth={2} /> : null}
        <Text style={styles.sectionLabel}>{label}</Text>
      </View>
      {hint ? <Text style={styles.sectionHint}>{hint}</Text> : null}
      {children}
    </View>
  );
}

/**
 * Поле ввода в рамке.
 *
 * Раньше поле было на линии — и в форме из пяти полей подряд это работало:
 * рамки читались анкетой. Но экраны переехали на карточки, и внутри карточки
 * линия перестала быть видна: она сливается с её же рамкой в паре десятков
 * точек, и человек не понимает, куда нажимать.
 *
 * Рамка вокруг поля внутри карточки, наоборот, читается как поле — потому
 * что карточка вокруг больше и тише. В фокусе рамка становится бордовой:
 * «вы сейчас здесь» — это действие, а не состояние, и бордо здесь на месте.
 *
 * Кегль шестнадцать обязателен: Safari на iPhone насильно увеличивает
 * страницу, когда в поле меньше, и человек остаётся с увеличенным экраном.
 */
export const FormInput = forwardRef<TextInput, TextInputProps>(function FormInput(props, ref) {
  const styles = useStyles();
  const { P } = useTheme();
  const [focused, setFocused] = useState(false);

  return (
    <TextInput
      ref={ref}
      placeholderTextColor={P.faint}
      {...props}
      style={[styles.input, focused && styles.inputFocused, webNoOutline, props.style]}
      onFocus={(e) => {
        setFocused(true);
        props.onFocus?.(e);
      }}
      onBlur={(e) => {
        setFocused(false);
        props.onBlur?.(e);
      }}
    />
  );
});

const useStyles = makeStyles(({ P, T }) => ({
  section: { marginTop: Space.xl, gap: Space.sm },
  sectionHead: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  sectionLabel: T.label,
  sectionHint: { ...T.meta, fontSize: 12.5, lineHeight: 18, marginTop: -Space.xs },

  input: {
    minHeight: ControlHeight,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.sm + 2,
    fontFamily: FontFamily.regular,
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
  },
  // Бордо в фокусе — единственное место, где оно появляется в форме:
  // «вы сейчас здесь» это как раз действие, а не состояние
  inputFocused: { borderColor: P.brand },
}));
