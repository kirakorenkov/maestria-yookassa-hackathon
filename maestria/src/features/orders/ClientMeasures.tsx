import { ChevronDown, ChevronUp } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Radius, Space } from '@/constants/design';
import { MEASUREMENT_FIELDS, type Measurements } from '@/features/measurements/types';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { formatPastDay } from '@/lib/dates';

/**
 * Мерки клиента на экране заказа.
 *
 * Пустое состояние показываем, а не прячем блок. Раньше при отсутствии мерок
 * не было ничего, и мастер не мог отличить «клиент не заполнил» от «мерки
 * есть, но до меня не дошли» — а второе как раз и случалось постоянно, пока
 * они ехали снимком через выключенный по умолчанию переключатель.
 *
 * Дата рядом с меркой — не украшение: по ней видно, снимал человек мерки на
 * прошлой неделе или полтора года назад.
 */
export function ClientMeasures({ measurements }: { measurements: Measurements | null }) {
  const styles = useStyles();
  const { P } = useTheme();
  const [open, setOpen] = useState(false);

  const filled = measurements ? MEASUREMENT_FIELDS.filter((f) => measurements[f.key] != null) : [];

  if (!measurements || (filled.length === 0 && !measurements.notes)) {
    return (
      <View style={styles.measures}>
        <Text style={styles.measuresLabel}>Мерки клиента</Text>
        <Text style={styles.measuresEmpty}>Клиент пока не заполнил мерки</Text>
      </View>
    );
  }

  const taken = formatPastDay(measurements.updated_at);

  return (
    <View style={styles.measures}>
      {/* Свёрнуты по умолчанию. Восемь строк «обхват такой-то» занимали
          пол-карточки, а нужны они не всё время, а в день раскроя */}
      <Pressable style={styles.measuresHead} onPress={() => setOpen((v) => !v)} hitSlop={6}>
        <View style={styles.measuresHeadText}>
          <Text style={styles.measuresLabel}>Мерки клиента</Text>
          <Text style={styles.measuresDate}>
            {filled.length} {pluralMeasures(filled.length)} · сняты {taken}
          </Text>
        </View>
        {open ? (
          <ChevronUp size={16} color={P.faint} strokeWidth={2} />
        ) : (
          <ChevronDown size={16} color={P.faint} strokeWidth={2} />
        )}
      </Pressable>

      {open ? (
        <View style={styles.measuresList}>
          {/* Подпись слева, число справа — как в смете и в карточках заказа.
              Строкой «Обхват груди: 80 см» числа не выстраиваются в столбец,
              и сравнить их взглядом нельзя */}
          {filled.map((f) => (
            <View key={f.key} style={styles.measureRow}>
              <Text style={styles.measureLabel}>{f.label}</Text>
              <Text style={styles.measureValue}>{measurements[f.key]} см</Text>
            </View>
          ))}
          {measurements.notes ? <Text style={styles.measureNotes}>{measurements.notes}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** «1 мерка / 2 мерки / 8 мерок» — без этого счётчик выглядит машинным */
function pluralMeasures(n: number): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'мерка';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return 'мерки';
  return 'мерок';
}

const useStyles = makeStyles(({ P, T }) => ({
  measures: {
    borderRadius: Radius.sm,
    padding: Space.sm + 2,
    gap: 2,
    borderWidth: 1,
    borderColor: P.line,
  },
  measuresHead: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.sm,
    marginBottom: Space.xs - 2,
  },
  measuresHeadText: { flex: 1, gap: 2 },
  measuresLabel: T.label,
  measuresDate: { ...T.meta, fontSize: 11.5, color: P.faint },
  measuresEmpty: { ...T.meta, fontSize: 12.5, color: P.faint },
  measuresList: { marginTop: Space.sm },
  // Строка «подпись — число» на волосяной линии: так свёрстана вся смета и
  // карточки заказов, и числа выстраиваются в столбец
  measureRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    gap: Space.md,
    paddingVertical: Space.xs + 1,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  measureLabel: { ...T.meta, fontSize: 12.5 },
  measureValue: { ...T.number, fontSize: 12.5 },
  measureNotes: { ...T.meta, fontSize: 12.5, marginTop: Space.sm, lineHeight: 18 },
}));
