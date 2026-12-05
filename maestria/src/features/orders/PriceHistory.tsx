import { ChevronDown } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { formatPastDay } from '@/lib/dates';

import { PRICE_REASON_LABEL, type PriceChange } from './price-changes';

/**
 * «Цена менялась дважды» — история, свёрнутая в одну строку.
 *
 * Ради этого всё и затевалось: спор «мы так не договаривались» решается не
 * памятью двух людей, а записью, одинаковой для обоих. Но читают её редко —
 * раз за заказ, если вообще, — поэтому развёрнутой она висеть не должна.
 *
 * Свёрнутая строка честнее спрятанной кнопки: видно, что история есть и
 * сколько в ней записей, ещё до того, как её открыли.
 *
 * Одну-единственную запись не прячем: строка «менялась один раз», которую
 * надо развернуть ради одной строчки, — это лишнее движение на пустом месте.
 */
export function PriceHistory({ changes }: { changes: PriceChange[] }) {
  const styles = useStyles();
  const { P } = useTheme();
  const [open, setOpen] = useState(changes.length === 1);

  if (changes.length === 0) return null;

  return (
    <View style={styles.box}>
      <Pressable
        style={({ pressed }) => [styles.head, pressed && styles.headPressed]}
        onPress={() => setOpen((v) => !v)}
        accessibilityRole="button"
      >
        <Text style={styles.headText}>{timesChanged(changes.length)}</Text>
        <ChevronDown
          size={14}
          color={P.faint}
          strokeWidth={2}
          style={open ? styles.chevronOpen : undefined}
        />
      </Pressable>

      {open ? (
        <View style={styles.list}>
          {changes.map((c) => (
            <View key={c.id} style={styles.row}>
              <View style={styles.money}>
                {c.old_price != null ? (
                  <>
                    <Text style={styles.old}>{c.old_price.toLocaleString('ru-RU')}</Text>
                    <Text style={styles.arrow}>→</Text>
                  </>
                ) : null}
                <Text style={styles.new}>{c.new_price.toLocaleString('ru-RU')} ₽</Text>
              </View>

              <Text style={styles.reason}>
                {PRICE_REASON_LABEL[c.reason]}
                <Text style={styles.when}> · {formatWhen(c.created_at)}</Text>
              </Text>

              {c.comment ? <Text style={styles.comment}>{c.comment}</Text> : null}
            </View>
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** «Цена менялась дважды» — счёт словами, как в разговоре. */
function timesChanged(n: number): string {
  if (n === 1) return 'Цена менялась один раз';
  if (n === 2) return 'Цена менялась дважды';
  if (n === 3) return 'Цена менялась трижды';
  return `Цена менялась ${n} раз`;
}

/** «вчера» у свежего, «12 августа» у давнего — без года, пока год этот. */
const formatWhen = formatPastDay;

const useStyles = makeStyles(({ P, T }) => ({
  box: { marginTop: Space.sm },
  head: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingVertical: Space.sm,
  },
  headPressed: { opacity: 0.6 },
  headText: { ...T.meta, fontSize: 12.5, color: P.muted },
  chevronOpen: { transform: [{ rotate: '180deg' }] },

  list: { gap: Space.md, paddingBottom: Space.sm },
  // Каждая запись — своя строка с подложкой: список изменений денег глаз
  // должен читать сверху вниз, не путая, где кончается одно и начинается
  // другое
  row: {
    backgroundColor: P.bgSoft,
    borderRadius: Radius.md,
    paddingVertical: Space.sm + 2,
    paddingHorizontal: Space.md,
    gap: 2,
  },
  money: { flexDirection: 'row', alignItems: 'baseline', gap: Space.xs + 2 },
  old: { ...T.number, fontSize: 13, color: P.faint, textDecorationLine: 'line-through' },
  arrow: { ...T.meta, fontSize: 12, color: P.faint },
  new: { ...T.number, fontSize: 15, color: P.ink },
  reason: { ...T.meta, fontSize: 12.5, color: P.ink2, lineHeight: 17 },
  when: { color: P.faint, fontFamily: FontFamily.regular },
  comment: { ...T.meta, fontSize: 12, color: P.muted, lineHeight: 17 },
}));
