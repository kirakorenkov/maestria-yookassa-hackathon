import DateTimePicker from '@react-native-community/datetimepicker';
import { Calendar as CalendarIcon } from 'lucide-react-native';
import { useState } from 'react';
import { Platform, Pressable, Text, View } from 'react-native';

import { FontFamily } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

export type DateMode = 'date' | 'datetime';

export interface DatePickerFieldProps {
  value: Date | null;
  onChange: (d: Date) => void;
  mode?: DateMode;
  minimumDate?: Date;
  placeholder?: string;
}

// Дата в строку ГГГГ-ММ-ДД по локальному времени (без сдвига часового пояса)
export function toYMD(d: Date): string {
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${d.getFullYear()}-${mm}-${dd}`;
}

function formatValue(d: Date, mode: DateMode): string {
  const dd = String(d.getDate()).padStart(2, '0');
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const base = `${dd}.${mm}.${d.getFullYear()}`;
  if (mode === 'datetime') {
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${base}, ${hh}:${min}`;
  }
  return base;
}

// Поле выбора даты/времени. Тап открывает нативный пикер (календарь / колёсико).
// Прошедшее время выбрать нельзя (minimumDate).
export function DatePickerField({
  value,
  onChange,
  mode = 'date',
  minimumDate,
  placeholder,
}: DatePickerFieldProps) {
  const styles = useStyles();
  const { P } = useTheme();
  const [show, setShow] = useState(false);

  return (
    <View>
      <Pressable style={styles.field} onPress={() => setShow((s) => !s)}>
        <Text style={value ? styles.value : styles.placeholder} numberOfLines={1}>
          {value ? formatValue(value, mode) : (placeholder ?? 'Выбрать дату')}
        </Text>
        <CalendarIcon size={17} color={P.faint} strokeWidth={1.8} />
      </Pressable>

      {show && (
        <View style={styles.pickerBox}>
          <DateTimePicker
            value={value ?? minimumDate ?? new Date()}
            mode={mode}
            display={mode === 'date' ? 'inline' : 'spinner'}
            minimumDate={minimumDate}
            locale="ru-RU"
            onChange={(e, selected) => {
              if (Platform.OS === 'android') setShow(false);
              if (e.type === 'set' && selected) onChange(selected);
            }}
          />
          {Platform.OS === 'ios' && (
            <Pressable style={styles.doneBtn} onPress={() => setShow(false)}>
              <Text style={styles.doneText}>Готово</Text>
            </Pressable>
          )}
        </View>
      )}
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
    borderRadius: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
    backgroundColor: P.surface,
  },
  // Текст уступает место значку, а не выдавливает его (см. веб-версию)
  value: { flex: 1, minWidth: 0, fontSize: 15, color: P.ink },
  placeholder: { flex: 1, minWidth: 0, fontSize: 15, color: P.faint },
  pickerBox: {
    marginTop: 8,
    backgroundColor: P.surface,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: P.line,
    padding: 8,
  },
  doneBtn: { alignSelf: 'flex-end', paddingHorizontal: 16, paddingVertical: 8 },
  doneText: { color: P.ink, fontFamily: FontFamily.semibold, fontSize: 15 },
}));
