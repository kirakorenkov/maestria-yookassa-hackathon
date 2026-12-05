import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, Ruler } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, Text, View } from 'react-native';

import { ChipGroup } from '@/components/chip-group';
import { useScreenFrame } from '@/components/screen-width';
import { ControlHeight, FontFamily, FormWidth, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getMeasurements } from '@/features/measurements/measurements';
import { MEASUREMENT_FIELDS, type Measurements } from '@/features/measurements/types';
import {
  calcFabric,
  FABRIC_WIDTHS,
  formatMeters,
  GARMENTS,
  missingFor,
  type Garment,
} from '@/features/orders/fabric';
import {
  getFabricEstimate,
  saveFabricEstimate,
  type FabricEstimate,
} from '@/features/orders/fabric-estimate';
import { CardsSkeleton } from '@/components/skeletons';
import { Toggle } from '@/components/toggle';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * «Сколько ткани купить» — экран клиента.
 *
 * Ткань покупает он, один, в магазине, где не у кого спросить. Спросить
 * мастера мешает не лень, а неловкость: вопрос кажется глупым. Поэтому
 * приложение считает само и показывает, из чего сложилось число, — а мастер
 * подтверждает его или называет своё.
 */
export default function FabricScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  useScreenFrame(styles.container);
  const router = useRouter();
  const { session } = useAuth();
  const { orderId } = useLocalSearchParams<{ orderId: string }>();

  const [measurements, setMeasurements] = useState<Measurements | null>(null);
  const [saved, setSaved] = useState<FabricEstimate | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [savedNow, setSavedNow] = useState(false);

  const [garmentKey, setGarmentKey] = useState<string[]>([GARMENTS[0].label]);
  const [width, setWidth] = useState(140);
  const [patterned, setPatterned] = useState(false);

  useFocusEffect(
    useCallback(() => {
      if (!session || !orderId) return;
      Promise.all([getMeasurements(session.user.id), getFabricEstimate(orderId)]).then(
        ([m, estimate]) => {
          setMeasurements(m);
          setSaved(estimate);
          if (estimate) {
            const g = GARMENTS.find((x) => x.key === estimate.garment);
            if (g) setGarmentKey([g.label]);
            setWidth(estimate.fabric_width);
          }
          setLoading(false);
        },
      );
    }, [session, orderId]),
  );

  const garment: Garment = GARMENTS.find((g) => g.label === garmentKey[0]) ?? GARMENTS[0];
  const missing = missingFor(garment, measurements);
  const result = calcFabric({ garment, width, measurements, patterned });

  async function handleSave() {
    if (!result || !orderId) return;
    setSaving(true);
    const { data } = await saveFabricEstimate({
      orderId,
      garment: garment.key,
      fabricWidth: width,
      meters: result.meters,
    });
    setSaving(false);
    if (data) {
      setSaved(data as FabricEstimate);
      setSavedNow(true);
    }
  }

  if (loading) {
    return (
      <>
        <Stack.Screen options={{ title: 'Сколько ткани купить' }} />
        <CardsSkeleton count={2} />
      </>
    );
  }

  return (
    <ScrollView contentContainerStyle={styles.container}>
      <Stack.Screen options={{ title: 'Сколько ткани купить' }} />

      <Text style={styles.lead}>
        Посчитаем по вашим меркам и ширине рулона. Это прикидка — последнее слово за мастером.
      </Text>

      <Text style={styles.label}>Что шьём</Text>
      <ChipGroup
        options={GARMENTS.map((g) => g.label)}
        selected={garmentKey}
        onChange={(next) => next.length > 0 && setGarmentKey(next)}
        single
      />

      <Text style={styles.label}>Ширина рулона</Text>
      <ChipGroup
        options={FABRIC_WIDTHS.map((w) => `${w} см`)}
        selected={[`${width} см`]}
        onChange={(next) => next.length > 0 && setWidth(parseInt(next[0], 10))}
        single
      />
      <Text style={styles.hint}>
        Ширина написана на рулоне рядом с ценой. Не знаете — берите 140: она самая частая.
      </Text>

      <Pressable style={styles.switchRow} onPress={() => setPatterned(!patterned)}>
        <View style={styles.switchText}>
          <Text style={styles.switchTitle}>Клетка или крупный рисунок</Text>
          <Text style={styles.switchHint}>Их совмещают по швам, ткани нужно больше</Text>
        </View>
        <Toggle
          value={patterned}
          onValueChange={setPatterned}
          label="Клетка или крупный рисунок"
        />
      </Pressable>

      {/* Не хватает мерок — говорим каких и ведём заполнять. Пустой экран
          с надписью «не можем посчитать» человек читает как поломку */}
      {missing.length > 0 ? (
        <View style={styles.missing}>
          <Ruler size={16} color={P.brand} strokeWidth={1.8} />
          <View style={styles.missingText}>
            <Text style={styles.missingTitle}>Не хватает мерок</Text>
            <Text style={styles.missingHint}>
              Чтобы посчитать, нужны: {missing.map(labelOf).join(', ').toLowerCase()}.
            </Text>
            <Pressable onPress={() => router.push('/(app)/client/measurements')}>
              <Text style={styles.missingLink}>Заполнить мерки</Text>
            </Pressable>
          </View>
        </View>
      ) : null}

      {result ? (
        <View style={styles.result}>
          <Text style={styles.resultLabel}>Купить ткани</Text>
          <Text style={styles.resultValue}>{formatMeters(result.meters)}</Text>
          <Text style={styles.resultReason}>{result.layoutReason}</Text>

          {/* Из чего сложилось. Число без разбора невозможно проверить, а
              проверять его будут в магазине, где ошибка стоит денег */}
          <View style={styles.breakdown}>
            {result.parts.map((p) => (
              <View key={p.label} style={styles.part}>
                <Text style={styles.partLabel}>{p.label}</Text>
                <Text style={styles.partValue}>{p.cm} см</Text>
              </View>
            ))}
          </View>

          {saved?.confirmed_at && saved.master_meters !== null ? (
            <View style={styles.confirmed}>
              <Check size={15} color={P.success} strokeWidth={2.4} />
              <View style={styles.confirmedText}>
                <Text style={styles.confirmedTitle}>
                  Мастер подтвердил: {formatMeters(Number(saved.master_meters))}
                </Text>
                {saved.note ? <Text style={styles.confirmedNote}>{saved.note}</Text> : null}
              </View>
            </View>
          ) : saved ? (
            <Text style={styles.awaiting}>
              Отправлено мастеру. Он подтвердит число или назовёт своё — тогда и покупайте.
            </Text>
          ) : null}

          <Pressable
            style={({ pressed }) => [
              styles.saveBtn,
              pressed && styles.savePressed,
              saving && styles.disabled,
            ]}
            onPress={handleSave}
            disabled={saving}
          >
            {saving ? (
              <ActivityIndicator color={P.onBrand} />
            ) : (
              <Text style={styles.saveText}>
                {saved ? 'Пересчитать и отправить снова' : 'Спросить мастера'}
              </Text>
            )}
          </Pressable>

          {savedNow ? (
            <Text style={styles.savedNote}>
              Мастер получил уведомление. Ответ придёт сюда же.
            </Text>
          ) : null}
        </View>
      ) : null}
    </ScrollView>
  );
}

function labelOf(key: string): string {
  return MEASUREMENT_FIELDS.find((f) => f.key === key)?.label ?? key;
}

const useStyles = makeStyles(({ P, T }) => ({
  center: { flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: P.bg },
  container: {
    width: '100%',
    maxWidth: FormWidth + Space.xl * 2,
    alignSelf: 'center',
    padding: Space.xl,
    paddingBottom: 48,
    backgroundColor: P.bg,
    minHeight: '100%',
  },
  lead: { ...T.body, marginBottom: Space.sm },
  label: { ...T.label, marginTop: Space.xl, marginBottom: Space.sm },
  hint: { ...T.meta, fontSize: 12.5, marginTop: Space.sm },

  switchRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.xl,
    paddingVertical: Space.md,
    borderTopWidth: 1,
    borderBottomWidth: 1,
    borderColor: P.line,
  },
  switchText: { flex: 1, gap: 2 },
  switchTitle: { ...T.meta, fontSize: 15, color: P.ink, fontFamily: FontFamily.semibold },
  switchHint: { ...T.meta, fontSize: 12.5 },

  missing: {
    flexDirection: 'row',
    gap: Space.md,
    marginTop: Space.xl,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
  },
  missingText: { flex: 1, gap: 3 },
  missingTitle: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  missingHint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  missingLink: {
    ...T.meta,
    fontSize: 13,
    color: P.ink,
    fontFamily: FontFamily.semibold,
    textDecorationLine: 'underline',
    marginTop: 2,
  },

  result: { marginTop: Space.xxl, gap: Space.sm },
  resultLabel: T.label,
  // Число крупно: за ним человек сюда и пришёл
  resultValue: { ...T.h1, fontSize: 34 },
  resultReason: { ...T.meta, fontSize: 12.5, lineHeight: 18 },

  breakdown: { marginTop: Space.md, borderTopWidth: 1, borderTopColor: P.line },
  part: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: Space.sm + 2,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  partLabel: { ...T.meta, fontSize: 13.5 },
  partValue: { ...T.number, fontSize: 13.5 },

  confirmed: {
    flexDirection: 'row',
    gap: Space.sm,
    marginTop: Space.lg,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  confirmedText: { flex: 1, gap: 2 },
  confirmedTitle: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  confirmedNote: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  awaiting: { ...T.meta, fontSize: 12.5, lineHeight: 18, marginTop: Space.lg },

  saveBtn: {
    marginTop: Space.lg,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePressed: { backgroundColor: P.brandPress },
  saveText: { ...T.button, color: P.onBrand },
  disabled: { opacity: 0.5 },
  savedNote: { ...T.meta, fontSize: 12.5, color: P.success, marginTop: Space.sm },
}));
