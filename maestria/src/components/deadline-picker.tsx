import { useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

import { FontFamily } from '@/constants/design';
import { formatWhenDay } from '@/lib/dates';

import { CalendarPicker } from './calendar-picker';
import { makeStyles } from '@/features/theme/theme';

// Пресеты срока: чаще всего мастеру нужно «через неделю/две/месяц»,
// а не мучиться с точной датой. Точная дата — по кнопке «Другая дата»
// (открывается календарём во всплывающем окне, не раздвигая карточку).
const PRESETS = [
  { label: 'Через неделю', days: 7 },
  { label: '2 недели', days: 14 },
  { label: 'Месяц', days: 30 },
];

function addDays(n: number): Date {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  d.setDate(d.getDate() + n);
  return d;
}

function sameDay(a: Date | null, b: Date): boolean {
  return (
    !!a &&
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

/**
 * «15 сентября» вместо «15.09.2026».
 *
 * Срок ставит мастер и тут же читает его глазами клиента: точки заставляют
 * пересчитывать, месяц — нет. День недели здесь не годится: строка ниже
 * начинается с предлога «к», а «готово к в пятницу» — не по-русски.
 */
function formatDate(d: Date): string {
  return formatWhenDay(d, { weekday: false });
}

/** Дни со своим именем: «Готово завтра», но «Готово к 15 сентября». */
const NEAR_WORDS = new Set(['сегодня', 'завтра', 'послезавтра']);

export function DeadlinePicker({
  value,
  onChange,
}: {
  value: Date | null;
  onChange: (d: Date) => void;
}) {
  const styles = useStyles();
  const [showCal, setShowCal] = useState(false);
  const activePreset = PRESETS.find((p) => sameDay(value, addDays(p.days)));
  const isCustomDate = !!value && !activePreset;

  return (
    <View style={styles.wrap}>
      <View style={styles.chips}>
        {PRESETS.map((p) => {
          const active = activePreset?.days === p.days;
          return (
            <Pressable
              key={p.days}
              style={[styles.chip, active && styles.chipActive]}
              onPress={() => onChange(addDays(p.days))}
            >
              <Text style={[styles.chipText, active && styles.chipTextActive]}>{p.label}</Text>
            </Pressable>
          );
        })}
        <Pressable
          style={[styles.chip, isCustomDate && styles.chipActive]}
          onPress={() => setShowCal(true)}
        >
          <Text style={[styles.chipText, isCustomDate && styles.chipTextActive]}>
            {isCustomDate ? formatDate(value!) : 'Другая дата'}
          </Text>
        </Pressable>
      </View>

      {value ? (
        <Text style={styles.chosen}>
          {NEAR_WORDS.has(formatDate(value))
            ? `Готово ${formatDate(value)}`
            : `Готово к ${formatDate(value)}`}
        </Text>
      ) : null}

      <Modal visible={showCal} transparent animationType="fade" onRequestClose={() => setShowCal(false)}>
        <Pressable style={styles.backdrop} onPress={() => setShowCal(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <CalendarPicker
              value={value}
              onChange={(d) => {
                onChange(d);
                setShowCal(false);
              }}
              minimumDate={new Date()}
            />
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: 8 },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
  chip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: 18,
    paddingHorizontal: 14,
    paddingVertical: 7,
    backgroundColor: P.bgSoft,
  },
  chipActive: { backgroundColor: P.fill, borderColor: P.fill },
  chipText: { fontSize: 13, fontFamily: FontFamily.semibold, color: P.ink2 },
  chipTextActive: { color: P.onFill },
  chosen: { fontSize: 13, color: P.success, fontFamily: FontFamily.semibold },
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: 24,
  },
  sheet: {
    width: '100%',
    maxWidth: 344,
    backgroundColor: P.surface,
    borderRadius: 16,
    borderWidth: 1,
    borderColor: P.line,
    padding: 12,
  },
}));
