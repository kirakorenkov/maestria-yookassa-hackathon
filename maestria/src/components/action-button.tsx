import { ActivityIndicator, Pressable, Text, View, type StyleProp, type ViewStyle } from 'react-native';

import { ControlHeight, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Кнопка действия — одна на всё приложение.
 *
 * Появилась ради выключенного состояния. По всему проекту оно набиралось
 * прозрачностью: `opacity: 0.4` поверх бордовой заливки. Выглядит это не как
 * «пока нельзя», а как «сломалось и не дорисовалось» — цвет тускнеет, текст
 * сереет вместе с фоном, и человек честно пробует нажать ещё раз.
 *
 * Правильно иначе: выключенная кнопка — это отдельный вид, а не полупрозрачный
 * включённый. Фон линии, текст самым тихим серым — она видна, читается и
 * молчит.
 *
 * И второе, без чего первое бессмысленно: рядом должно быть сказано, чего не
 * хватает. Кнопка, которую нельзя нажать и никто не объясняет почему, — это
 * тупик; человек не знает, что чинить. Поэтому `disabledNote` стоит рядом с
 * `disabled` и просится заполненным.
 */
export function ActionButton({
  label,
  onPress,
  disabled,
  busy,
  busyLabel,
  disabledNote,
  variant = 'primary',
  icon,
  style,
}: {
  label: string;
  onPress: () => void;
  disabled?: boolean;
  /** Действие уже идёт: подпись меняется, нажать нельзя */
  busy?: boolean;
  busyLabel?: string;
  /** Чего не хватает, чтобы нажать. Показывается под кнопкой, когда выключена */
  disabledNote?: string;
  /**
   * primary — бордовая заливка, одна на экран;
   * secondary — обводка, для действий рядом с главным;
   * danger — обводка красным: необратимое отличаем формой, а не оттенком
   */
  variant?: 'primary' | 'secondary' | 'danger';
  icon?: React.ReactNode;
  style?: StyleProp<ViewStyle>;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const off = !!disabled || !!busy;

  return (
    <View style={style}>
      <Pressable
        style={({ pressed }) => [
          styles.base,
          variant === 'primary' && styles.primary,
          variant === 'secondary' && styles.secondary,
          variant === 'danger' && styles.danger,
          pressed && !off && variant === 'primary' && styles.primaryPressed,
          pressed && !off && variant !== 'primary' && styles.softPressed,
          off && styles.off,
        ]}
        onPress={onPress}
        disabled={off}
        accessibilityRole="button"
        accessibilityState={{ disabled: off }}
      >
        {busy ? (
          <ActivityIndicator color={variant === 'primary' ? P.onBrand : P.muted} />
        ) : (
          <>
            {icon}
            <Text
              style={[
                styles.label,
                variant === 'primary' && styles.labelPrimary,
                variant === 'danger' && styles.labelDanger,
                disabled && styles.labelOff,
              ]}
              numberOfLines={1}
            >
              {busyLabel && busy ? busyLabel : label}
            </Text>
          </>
        )}
      </Pressable>

      {/* Объяснение — только когда нажать нельзя. У включённой кнопки
          подсказка «что будет» лишняя: человек и так собирается нажать */}
      {disabled && disabledNote ? <Text style={styles.note}>{disabledNote}</Text> : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  base: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.sm,
    height: ControlHeight,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
  },
  primary: { backgroundColor: P.brand },
  primaryPressed: { backgroundColor: P.brandPress },
  secondary: { borderWidth: 1, borderColor: P.line, backgroundColor: P.surface },
  danger: { borderWidth: 1, borderColor: P.danger, backgroundColor: P.surface },
  softPressed: { backgroundColor: P.bgSoft },

  /**
   * Выключенное — свой вид, а не прозрачность.
   *
   * Заливка линии и текст самым тихим серым: кнопка на месте, форма её
   * узнаваема, но она явно не зовёт. Прозрачность вместо этого делала из
   * бордовой кнопки блёклую бордовую — то есть ту же самую, только хуже
   * видную, и человек нажимал снова.
   */
  off: { backgroundColor: P.line, borderColor: P.line },

  label: { ...T.button, color: P.ink },
  labelPrimary: { color: P.onBrand },
  labelDanger: { color: P.danger },
  labelOff: { color: P.faint },

  note: {
    ...T.meta,
    fontSize: 12,
    lineHeight: 17,
    color: P.faint,
    textAlign: 'center',
    marginTop: Space.sm,
  },
}));
