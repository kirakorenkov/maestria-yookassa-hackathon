import { type LucideIcon } from 'lucide-react-native';
import { Pressable, Text, View, type LayoutChangeEvent } from 'react-native';

import { DisclosureChevron } from '@/components/disclosure-chevron';
import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Строка, которая разворачивается по нажатию.
 *
 * Экран заказа собрал в себе всё: заявку, смету, этапы, примерку, ткань,
 * отзыв, бирку, сроки. Каждый блок сам по себе нужен, а вместе они читаются
 * досье: десять разделов подряд, и человек прокручивает мимо них, разыскивая
 * то единственное, зачем зашёл.
 *
 * При этом заходят с коротким вопросом: сколько стоит, когда примерка, где
 * оно вообще. Ответ — одно слово, и оно помещается в строку: «Смета ·
 * 24 000 ₽», «Примерка · 3 марта». Строка отвечает сразу, а подробности
 * ждут за нажатием — там, где были.
 *
 * Свёрнутое состояние не прячет: заголовок и значение видно всегда, и
 * список строк читается как оглавление. Развернуть можно сколько угодно
 * строк разом — закрывать чужие за человека мы не беремся: он открыл их
 * потому, что сравнивает.
 */
export function CollapsibleRow({
  icon: Icon,
  label,
  value,
  /** Значение просит внимания — выделяем цветом бренда */
  accent,
  open,
  onToggle,
  onLayout,
  children,
}: {
  icon?: LucideIcon;
  label: string;
  value?: string | null;
  accent?: boolean;
  open: boolean;
  onToggle: () => void;
  onLayout?: (e: LayoutChangeEvent) => void;
  children: React.ReactNode;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={[styles.wrap, open && styles.wrapOpen]} onLayout={onLayout}>
      <Pressable
        style={({ pressed }) => [styles.head, pressed && styles.pressed]}
        onPress={onToggle}
        accessibilityRole="button"
        aria-expanded={open}
        accessibilityLabel={value ? `${label}: ${value}` : label}
      >
        {Icon ? <Icon size={16} color={accent ? P.brandOnTint : P.faint} strokeWidth={1.8} /> : null}
        <Text style={styles.label} numberOfLines={1}>
          {label}
        </Text>
        {value ? (
          <Text style={[styles.value, accent && styles.valueAccent]} numberOfLines={1}>
            {value}
          </Text>
        ) : null}
        {/* Галочка вниз, а не стрелка вбок: вбок обещает переход на другой
            экран, а мы разворачиваем здесь же. Перевёрнутая — «свернуть» */}
        <DisclosureChevron open={open} color={P.faint} />
      </Pressable>

      {open ? <View style={styles.body}>{children}</View> : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    // Фон нужен раскрытому: без него развёрнутая строка сливается с
    // соседними и непонятно, к какой из них относится содержимое
    backgroundColor: P.surface,
    overflow: 'hidden',
  },
  wrapOpen: { borderColor: P.lineSoft, backgroundColor: P.sand },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    minHeight: 52,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md,
  },
  pressed: { backgroundColor: P.bgSoft },
  // Заголовок не растягивается: место отдаём значению, оно длиннее и важнее
  label: { ...T.body, fontSize: 15, fontFamily: FontFamily.medium, color: P.ink },
  value: { ...T.meta, flex: 1, textAlign: 'right' },
  valueAccent: { color: P.brandOnTint, fontFamily: FontFamily.medium },
  body: {
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingBottom: Space.lg,
    paddingTop: Space.xs,
  },
}));
