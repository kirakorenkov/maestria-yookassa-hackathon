import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FontFamily } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';

const MONTHS = [
  'Январь', 'Февраль', 'Март', 'Апрель', 'Май', 'Июнь',
  'Июль', 'Август', 'Сентябрь', 'Октябрь', 'Ноябрь', 'Декабрь',
];
const WEEKDAYS = ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'];

function startOfDay(d: Date): Date {
  const x = new Date(d);
  x.setHours(0, 0, 0, 0);
  return x;
}

// Простой календарь: тап по дню выбирает дату. Без ввода с клавиатуры —
// поэтому одинаково работает на вебе и на телефоне, без браузерных болячек.
export function CalendarPicker({
  value,
  onChange,
  minimumDate,
}: {
  value: Date | null;
  onChange: (d: Date) => void;
  minimumDate?: Date;
}) {
  const styles = useStyles();
  const initial = value ?? minimumDate ?? new Date();
  const [view, setView] = useState({ year: initial.getFullYear(), month: initial.getMonth() });

  const firstOfMonth = new Date(view.year, view.month, 1);
  const offset = (firstOfMonth.getDay() + 6) % 7; // неделя с понедельника
  const daysInMonth = new Date(view.year, view.month + 1, 0).getDate();
  const min = minimumDate ? startOfDay(minimumDate) : null;

  const cells: (number | null)[] = [];
  for (let i = 0; i < offset; i++) cells.push(null);
  for (let d = 1; d <= daysInMonth; d++) cells.push(d);

  const prevMonth = () =>
    setView((v) => (v.month === 0 ? { year: v.year - 1, month: 11 } : { year: v.year, month: v.month - 1 }));
  const nextMonth = () =>
    setView((v) => (v.month === 11 ? { year: v.year + 1, month: 0 } : { year: v.year, month: v.month + 1 }));

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Pressable onPress={prevMonth} hitSlop={8} style={styles.nav}>
          <Text style={styles.navText}>‹</Text>
        </Pressable>
        <Text style={styles.title}>
          {MONTHS[view.month]} {view.year}
        </Text>
        <Pressable onPress={nextMonth} hitSlop={8} style={styles.nav}>
          <Text style={styles.navText}>›</Text>
        </Pressable>
      </View>

      <View style={styles.weekRow}>
        {WEEKDAYS.map((w) => (
          <Text key={w} style={styles.weekday}>
            {w}
          </Text>
        ))}
      </View>

      <View style={styles.grid}>
        {cells.map((day, i) => {
          if (day === null) return <View key={`e${i}`} style={styles.cell} />;
          const date = new Date(view.year, view.month, day, 12, 0, 0, 0);
          const disabled = min ? startOfDay(date) < min : false;
          const selected =
            !!value &&
            value.getFullYear() === view.year &&
            value.getMonth() === view.month &&
            value.getDate() === day;
          return (
            <Pressable
              key={day}
              style={styles.cell}
              disabled={disabled}
              onPress={() => onChange(date)}
            >
              <View style={[styles.dayInner, selected && styles.daySelected]}>
                <Text style={[styles.dayText, disabled && styles.dayDisabled, selected && styles.daySelectedText]}>
                  {day}
                </Text>
              </View>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const CELL = `${100 / 7}%`;

const useStyles = makeStyles(({ P, T }) => ({
  // Плоский: рамку и тень даёт тот, кто календарь показывает,
  // иначе внутри всплывающего окна получается коробка в коробке.
  wrap: {
    width: '100%',
    maxWidth: 320,
    alignSelf: 'center',
    backgroundColor: P.bg,
  },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 6, marginBottom: 6 },
  nav: { width: 32, height: 32, alignItems: 'center', justifyContent: 'center' },
  navText: { fontSize: 22, color: P.ink, lineHeight: 26 },
  title: { fontSize: 15, fontFamily: FontFamily.semibold, color: P.ink },
  weekRow: { flexDirection: 'row' },
  weekday: { width: CELL, textAlign: 'center', fontSize: 11, color: P.faint, fontFamily: FontFamily.semibold, paddingVertical: 4 },
  grid: { flexDirection: 'row', flexWrap: 'wrap' },
  cell: { width: CELL, aspectRatio: 1, alignItems: 'center', justifyContent: 'center' },
  dayInner: { width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center' },
  daySelected: { backgroundColor: P.brand },
  dayText: { fontSize: 14, color: P.ink },
  dayDisabled: { color: P.faint },
  daySelectedText: { color: P.onBrand, fontFamily: FontFamily.semibold },
}));
