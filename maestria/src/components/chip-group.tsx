import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';

interface ChipGroupProps {
  options: readonly string[];
  /** выбранные значения */
  selected: string[];
  onChange: (next: string[]) => void;
  /** одиночный выбор (для фильтров) вместо мультивыбора */
  single?: boolean;
  /**
   * Сколько вариантов показать сразу, остальные — по кнопке «Ещё N».
   *
   * Справочник видов одежды — под сорок пунктов. Выложенные разом, они
   * занимали на телефоне полтора экрана, и два остальных вопроса формы
   * («город» и «к какому числу») уезжали так далеко вниз, что их не было
   * видно вовсе: форма из трёх вопросов выглядела формой из одного огромного.
   * Первые пункты справочника — самые частые заказы, их и показываем.
   */
  limit?: number;
}

export function ChipGroup({ options, selected, onChange, single, limit }: ChipGroupProps) {
  const styles = useStyles();
  const [expanded, setExpanded] = useState(false);

  function toggle(value: string) {
    if (single) {
      onChange(selected.includes(value) ? [] : [value]);
      return;
    }
    onChange(
      selected.includes(value)
        ? selected.filter((v) => v !== value)
        : [...selected, value],
    );
  }

  const collapsed = limit != null && !expanded && options.length > limit;
  /**
   * Выбранное видно всегда, даже если оно дальше предела: иначе после
   * «Свернуть» (или при заходе с уже выбранным видом) человек не видел бы,
   * что у него отмечено, и выбирал бы второй раз.
   */
  const shown = collapsed
    ? [
        ...options.slice(0, limit),
        ...options.slice(limit).filter((o) => selected.includes(o)),
      ]
    : options;
  const hidden = options.length - shown.length;

  return (
    <View style={styles.wrap}>
      {shown.map((option) => {
        const active = selected.includes(option);
        return (
          <Pressable
            key={option}
            style={[styles.chip, active && styles.chipActive]}
            onPress={() => toggle(option)}
            accessibilityRole={single ? 'radio' : 'checkbox'}
            accessibilityState={{ checked: active }}
          >
            <Text style={[styles.chipText, active && styles.chipTextActive]}>{option}</Text>
          </Pressable>
        );
      })}

      {collapsed && hidden > 0 ? (
        <Pressable
          style={[styles.chip, styles.more]}
          onPress={() => setExpanded(true)}
          accessibilityRole="button"
        >
          <Text style={styles.moreText}>Ещё {hidden}</Text>
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
  chip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.sm,
  },
  // Выбранный чип — чёрный: это состояние, а не действие
  chipActive: { backgroundColor: P.fill, borderColor: P.fill },
  chipText: { ...T.meta, fontSize: 13.5, color: P.muted },
  chipTextActive: { color: P.onFill, fontFamily: FontFamily.medium },
  // «Ещё N» — пунктирной рамкой: это не вариант ответа, а доступ к остальным
  more: { borderStyle: 'dashed' },
  moreText: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.medium },
}));
