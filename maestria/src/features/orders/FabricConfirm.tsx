import { Check, Ruler } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { GARMENTS, formatMeters } from './fabric';
import { confirmFabricEstimate, type FabricEstimate } from './fabric-estimate';

/**
 * Мастер подтверждает расход ткани — или называет своё число.
 *
 * Своё число важнее кнопки «согласен»: мастер видит модель целиком и знает
 * про раппорт, усадку и припуски у этой конкретной вещи. Без возможности
 * поправить он либо подтвердит неверное, либо не подтвердит ничего — и клиент
 * пойдёт в магазин с числом, за которое никто не отвечает.
 */
export function FabricConfirm({
  estimate,
  onDone,
}: {
  estimate: FabricEstimate;
  onDone: (next: FabricEstimate) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const [editing, setEditing] = useState(false);
  const [meters, setMeters] = useState(String(estimate.meters).replace('.', ','));
  const [note, setNote] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const garment = GARMENTS.find((g) => g.key === estimate.garment)?.label ?? estimate.garment;

  async function confirm(value: number, comment: string | null) {
    setSaving(true);
    setError(null);
    const { error: dbError } = await confirmFabricEstimate(estimate.id, value, comment);
    setSaving(false);

    if (dbError) {
      setError('Не удалось сохранить. Попробуйте ещё раз.');
      return;
    }
    onDone({
      ...estimate,
      master_meters: value,
      note: comment,
      confirmed_at: new Date().toISOString(),
    });
  }

  if (estimate.confirmed_at && estimate.master_meters !== null) {
    return (
      <View style={styles.done}>
        <Check size={15} color={P.success} strokeWidth={2.4} />
        <Text style={styles.doneText}>
          Вы подтвердили: {formatMeters(Number(estimate.master_meters))}
          {estimate.note ? ` · ${estimate.note}` : ''}
        </Text>
      </View>
    );
  }

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Ruler size={16} color={P.brand} strokeWidth={1.8} />
        <Text style={styles.title}>Клиент спрашивает про ткань</Text>
      </View>

      <Text style={styles.summary}>
        {garment}, рулон {estimate.fabric_width} см — приложение посчитало{' '}
        {formatMeters(Number(estimate.meters))}
      </Text>

      {editing ? (
        <>
          <Text style={styles.label}>Сколько на самом деле, метров</Text>
          <TextInput
            style={styles.input}
            value={meters}
            onChangeText={setMeters}
            keyboardType="numeric"
            placeholder="2,4"
            placeholderTextColor={P.faint}
          />
          <Text style={styles.label}>Пояснение, если нужно</Text>
          <TextInput
            style={[styles.input, styles.noteInput]}
            value={note}
            onChangeText={setNote}
            placeholder="Возьмите на 30 см больше — ткань в клетку"
            placeholderTextColor={P.faint}
            multiline
          />
        </>
      ) : null}

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.actions}>
        {editing ? (
          <Pressable
            style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed, saving && styles.disabled]}
            onPress={() => {
              const value = parseMeters(meters);
              if (value === null) {
                setError('Введите число, например 2,4');
                return;
              }
              confirm(value, note.trim() || null);
            }}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color={P.onBrand} />
            ) : (
              <Text style={styles.primaryText}>Отправить клиенту</Text>
            )}
          </Pressable>
        ) : (
          <>
            <Pressable
              style={({ pressed }) => [styles.primary, pressed && styles.primaryPressed, saving && styles.disabled]}
              onPress={() => confirm(Number(estimate.meters), null)}
              disabled={saving}
            >
              {saving ? (
                <ActivityIndicator color={P.onBrand} />
              ) : (
                <Text style={styles.primaryText}>Всё верно</Text>
              )}
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.ghost, pressed && styles.ghostPressed]}
              onPress={() => setEditing(true)}
            >
              <Text style={styles.ghostText}>Поправить</Text>
            </Pressable>
          </>
        )}
      </View>
    </View>
  );
}

/** «2,4» и «2.4» — одно и то же число. Запятую в русской раскладке набирают чаще */
function parseMeters(raw: string): number | null {
  const n = Number(raw.replace(',', '.').trim());
  return Number.isFinite(n) && n > 0 && n < 100 ? n : null;
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: {
    marginTop: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    gap: Space.sm,
  },
  head: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  title: { ...T.meta, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.semibold },
  summary: { ...T.meta, fontSize: 13, lineHeight: 19 },

  label: { ...T.label, marginTop: Space.sm },
  input: {
    height: ControlHeight - 6,
    paddingHorizontal: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
  },
  noteInput: { height: 64, paddingTop: Space.sm, textAlignVertical: 'top' },
  error: { ...T.meta, fontSize: 12.5, color: P.danger },

  actions: { flexDirection: 'row', gap: Space.sm, marginTop: Space.sm },
  primary: {
    flex: 1,
    height: ControlHeight - 6,
    borderRadius: Radius.sm,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  primaryPressed: { backgroundColor: P.brandPress },
  primaryText: { ...T.meta, fontSize: 14, color: P.onBrand, fontFamily: FontFamily.semibold },
  ghost: {
    flex: 1,
    height: ControlHeight - 6,
    borderRadius: Radius.sm,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  ghostPressed: { backgroundColor: P.bgSoft },
  ghostText: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  disabled: { opacity: 0.5 },

  done: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, marginTop: Space.md },
  doneText: { ...T.meta, fontSize: 13, flex: 1 },
}));
