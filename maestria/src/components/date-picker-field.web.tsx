import { Calendar as CalendarIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View } from 'react-native';

import { CalendarPicker } from './calendar-picker';
import { type DatePickerFieldProps, type DateMode } from './date-picker-field';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { formatWhenDay } from '@/lib/dates';

// Дата в строку ГГГГ-ММ-ДД по локальному времени (дубликат для веба, чтобы не тянуть нативный модуль)
export function toYMD(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function formatValue(d: Date, mode: DateMode): string {
  // Выбранное показываем так же, как потом покажем везде: «завтра, 14:00».
  // Иначе человек выбирает одну строку, а в списке видит другую и не узнаёт её.
  const base = formatWhenDay(d, { weekday: false });
  if (mode === 'datetime') {
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${base}, ${hh}:${min}`;
  }
  return base;
}

// Рабочий день получасовыми шагами — для примерки этого достаточно,
// а колесо с 60 минутами на вебе выглядит как системная форма из 2005-го.
const TIMES: string[] = [];
for (let h = 8; h <= 21; h++) {
  TIMES.push(`${String(h).padStart(2, '0')}:00`);
  if (h !== 21) TIMES.push(`${String(h).padStart(2, '0')}:30`);
}

/**
 * Веб-версия поля даты.
 *
 * Раньше здесь стоял родной <input type="datetime-local">: браузер рисовал
 * его сам — чужой шрифт, синяя подсветка, «ДД.ММ.ГГГГ --:--» и колёсики.
 * Причесать его нельзя, поэтому теперь тот же CalendarPicker, что и везде,
 * а время — сеткой, а не колесом.
 */
export function DatePickerField({
  value,
  onChange,
  mode = 'date',
  minimumDate,
  placeholder,
}: DatePickerFieldProps) {
  const styles = useStyles();
  const { P } = useTheme();
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Date | null>(value);

  const openPicker = () => {
    setDraft(value ?? null);
    setOpen(true);
  };

  // Дату и время храним в одном Date: календарь меняет день, сетка — часы
  const pickDay = (d: Date) => {
    const next = new Date(d);
    const base = draft ?? value;
    if (mode === 'datetime' && base) next.setHours(base.getHours(), base.getMinutes(), 0, 0);
    else if (mode === 'datetime') next.setHours(12, 0, 0, 0);
    setDraft(next);
  };

  const pickTime = (t: string) => {
    const [hh, mm] = t.split(':').map(Number);
    const next = new Date(draft ?? minimumDate ?? new Date());
    next.setHours(hh, mm, 0, 0);
    setDraft(next);
  };

  const confirm = () => {
    if (draft) onChange(draft);
    setOpen(false);
  };

  const timeOf = (d: Date | null) =>
    d ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` : null;

  // Прошедшее время сегодня выбрать нельзя
  const isPastTime = (t: string): boolean => {
    if (!minimumDate || !draft) return false;
    const [hh, mm] = t.split(':').map(Number);
    const candidate = new Date(draft);
    candidate.setHours(hh, mm, 0, 0);
    return candidate < minimumDate;
  };

  return (
    <View>
      <Pressable style={styles.field} onPress={openPicker}>
        <Text style={value ? styles.value : styles.placeholder} numberOfLines={1}>
          {value ? formatValue(value, mode) : (placeholder ?? 'Выбрать дату')}
        </Text>
        <CalendarIcon size={17} color={P.faint} strokeWidth={1.8} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          <Pressable style={styles.sheet} onPress={() => {}}>
            <CalendarPicker value={draft} onChange={pickDay} minimumDate={minimumDate} />

            {mode === 'datetime' ? (
              <View style={styles.timeBlock}>
                <Text style={styles.timeLabel}>Время</Text>
                <ScrollView style={styles.timeScroll} contentContainerStyle={styles.timeGrid}>
                  {TIMES.map((t) => {
                    const active = timeOf(draft) === t;
                    const disabled = isPastTime(t);
                    return (
                      <Pressable
                        key={t}
                        style={[styles.timeChip, active && styles.timeChipActive, disabled && styles.timeChipOff]}
                        onPress={() => pickTime(t)}
                        disabled={disabled}
                      >
                        <Text
                          style={[
                            styles.timeText,
                            active && styles.timeTextActive,
                            disabled && styles.timeTextOff,
                          ]}
                        >
                          {t}
                        </Text>
                      </Pressable>
                    );
                  })}
                </ScrollView>
              </View>
            ) : null}

            <View style={styles.actions}>
              <Pressable style={styles.cancelBtn} onPress={() => setOpen(false)}>
                <Text style={styles.cancelText}>Отмена</Text>
              </Pressable>
              <Pressable
                style={[styles.doneBtn, !draft && styles.disabled]}
                onPress={confirm}
                disabled={!draft}
              >
                <Text style={styles.doneText}>Готово</Text>
              </Pressable>
            </View>
          </Pressable>
        </Pressable>
      </Modal>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  field: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    gap: Space.sm,
    paddingHorizontal: Space.lg - 2,
    height: ControlHeight,
    backgroundColor: P.surface,
  },
  /**
   * Текст уступает место значку, а не выдавливает его.
   *
   * «1 сентября 2026 г., 12:00» длиннее поля на узкой панели, а строка без
   * `flex` отказывается становиться уже своего содержимого — и лезет на
   * календарик справа. Та же болезнь, что была у поля города.
   */
  value: { ...T.meta, flex: 1, minWidth: 0, fontSize: 15, color: P.ink },
  placeholder: { ...T.meta, flex: 1, minWidth: 0, fontSize: 15, color: P.faint },

  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Space.xl,
  },
  sheet: {
    width: '100%',
    maxWidth: 344,
    backgroundColor: P.surface,
    borderRadius: Radius.lg + 4,
    borderWidth: 1,
    borderColor: P.line,
    padding: Space.md,
    gap: Space.md,
  },

  timeBlock: { gap: Space.sm },
  timeLabel: T.label,
  timeScroll: { maxHeight: 132 },
  timeGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm - 2 },
  timeChip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.sm + 2,
    paddingVertical: Space.sm - 2,
  },
  timeChipActive: { backgroundColor: P.brand, borderColor: P.brand },
  timeChipOff: { opacity: 0.35 },
  timeText: { ...T.meta, fontSize: 13, color: P.ink },
  timeTextActive: { color: P.onBrand, fontFamily: FontFamily.semibold },
  timeTextOff: { color: P.faint },

  actions: { flexDirection: 'row', gap: Space.sm },
  cancelBtn: {
    flex: 1,
    height: ControlHeight - 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  cancelText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.ink },
  doneBtn: {
    flex: 1,
    height: ControlHeight - 4,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  doneText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.semibold, color: P.onBrand },
  disabled: { opacity: 0.4 },
}));
