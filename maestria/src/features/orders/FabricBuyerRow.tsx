import { ChevronRight, Ruler } from 'lucide-react-native';
import { useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { setFabricBuyer } from './orders';
import { type FabricBuyer } from './types';
import { webHit } from '@/lib/press';

/**
 * Кто покупает ткань.
 *
 * В смете давно есть строки «Ткань» и «Логистика: закупка и доставка ткани» —
 * то есть путь «покупает мастер» в приложении был всегда. Не было самого
 * факта: кто именно покупает. Из-за этого клиент, у которого ткань берёт
 * мастер, видел расчёт «сколько купить» и мог купить её второй раз.
 *
 * Отвечать может любой из двоих. Это договорённость, а не право одного:
 * мастер знает свои привычки, а клиент часто приходит уже со своей тканью.
 * Запретить кому-то сказать это первым — значит заставить писать в чат то,
 * что должно быть кнопкой.
 */
export function FabricBuyerRow({
  orderId,
  buyer,
  viewer,
  onChange,
  onOpenCalc,
}: {
  orderId: string;
  buyer: FabricBuyer | null;
  /** Кто смотрит — от этого зависят слова, а не смысл */
  viewer: 'client' | 'master';
  onChange: (next: FabricBuyer) => void;
  /** Открыть расчёт. Только у клиента и только когда покупает он */
  onOpenCalc?: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function choose(next: FabricBuyer) {
    setSaving(true);
    setError(null);
    // Показываем сразу: кнопка, которая думает, ощущается сломанной
    onChange(next);

    const { error: dbError } = await setFabricBuyer(orderId, next);
    setSaving(false);
    if (dbError) setError('Не удалось сохранить. Попробуйте ещё раз.');
  }

  // ——— ещё не договорились ———
  if (!buyer) {
    return (
      <View style={styles.ask}>
        <View style={styles.head}>
          <Ruler size={16} color={P.brand} strokeWidth={1.8} />
          <Text style={styles.title}>Кто покупает ткань?</Text>
        </View>
        <Text style={styles.hint}>
          Ответить может любой из вас — второй увидит ответ и сможет поправить.
        </Text>
        {error ? <Text style={styles.error}>{error}</Text> : null}

        <View style={styles.buttons}>
          <Pressable
            style={({ pressed }) => [styles.btn, pressed && styles.btnPressed, saving && styles.disabled]}
            onPress={() => choose('client')}
            disabled={saving}
          >
            <Text style={styles.btnText}>{viewer === 'client' ? 'Я покупаю' : 'Клиент'}</Text>
          </Pressable>
          <Pressable
            style={({ pressed }) => [styles.btn, pressed && styles.btnPressed, saving && styles.disabled]}
            onPress={() => choose('master')}
            disabled={saving}
          >
            <Text style={styles.btnText}>{viewer === 'master' ? 'Я покупаю' : 'Мастер'}</Text>
          </Pressable>
        </View>
      </View>
    );
  }

  const iBuy = buyer === viewer;

  // ——— покупает мастер: расчёт не нужен, ткань попадёт в смету ———
  if (buyer === 'master') {
    return (
      <View style={styles.decided}>
        <Ruler size={15} color={P.faint} strokeWidth={1.8} />
        <View style={styles.decidedText}>
          <Text style={styles.decidedTitle}>
            {iBuy ? 'Ткань покупаете вы' : 'Ткань покупает мастер'}
          </Text>
          <Text style={styles.decidedHint}>Её стоимость появится в смете строкой «Ткань»</Text>
        </View>
        <Pressable onPress={() => choose('client')} hitSlop={8} style={webHit(8)} disabled={saving}>
          <Text style={styles.change}>Изменить</Text>
        </Pressable>
      </View>
    );
  }

  // ——— покупает клиент: ему нужен расчёт, мастеру — только факт ———
  return (
    <View>
      <View style={styles.decided}>
        <Ruler size={15} color={P.faint} strokeWidth={1.8} />
        <View style={styles.decidedText}>
          <Text style={styles.decidedTitle}>
            {iBuy ? 'Ткань покупаете вы' : 'Ткань покупает клиент'}
          </Text>
        </View>
        <Pressable onPress={() => choose('master')} hitSlop={8} style={webHit(8)} disabled={saving}>
          <Text style={styles.change}>Изменить</Text>
        </Pressable>
      </View>

      {onOpenCalc ? (
        <Pressable
          style={({ pressed }) => [styles.calcRow, pressed && styles.calcPressed]}
          onPress={onOpenCalc}
        >
          <View style={styles.decidedText}>
            <Text style={styles.calcTitle}>Сколько ткани купить</Text>
            <Text style={styles.decidedHint}>Посчитаем по меркам, мастер подтвердит</Text>
          </View>
          <ChevronRight size={16} color={P.faint} strokeWidth={2} />
        </Pressable>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  ask: {
    marginTop: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    gap: Space.sm,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  title: { ...T.meta, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.semibold },
  hint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  error: { ...T.meta, fontSize: 12.5, color: P.danger },

  buttons: { flexDirection: 'row', gap: Space.sm, marginTop: Space.xs },
  // Обе кнопки обводкой: это выбор из двух равных, а не главное действие
  btn: {
    flex: 1,
    height: ControlHeight - 6,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  btnPressed: { backgroundColor: P.bgSoft },
  btnText: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  disabled: { opacity: 0.5 },

  decided: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.md,
    paddingVertical: Space.sm,
  },
  decidedText: { flex: 1, gap: 2 },
  decidedTitle: { ...T.meta, fontSize: 14, color: P.ink },
  decidedHint: { ...T.meta, fontSize: 12.5 },
  change: { ...T.meta, fontSize: 13, color: P.ink, textDecorationLine: 'underline' },

  calcRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    paddingHorizontal: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  calcPressed: { backgroundColor: P.bgSoft },
  calcTitle: { ...T.meta, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.semibold },
}));
