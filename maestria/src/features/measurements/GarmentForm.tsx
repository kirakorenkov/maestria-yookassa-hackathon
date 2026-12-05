import { useEffect, useState } from 'react';
import { Pressable, Text, TextInput, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import {
  GARMENT_FIELDS,
  getGarment,
  upsertGarment,
  type GarmentField,
  type GarmentKind,
} from './garment';
import { GarmentFigure } from './GarmentFigure';

/**
 * Мерки по любимой вещи.
 *
 * Снять мерки с себя в одиночку трудно, и половина людей до конца этого
 * не доводит. Зато почти у каждого есть рубашка или брюки, которые сидят
 * хорошо: разложил на столе, померил линейкой — и мастеру этого хватает,
 * чтобы сшить «как эта, но рукав длиннее».
 *
 * Здесь всё то же, что на мерках тела: схема слева, поля справа, лента
 * загорается на выбранной мерке. Разница в предмете — вместо тела
 * разложенная вещь, и почти все размеры меряются в один слой.
 */
export function GarmentForm({ userId, wide }: { userId: string; wide: boolean }) {
  const styles = useStyles();
  const { P } = useTheme();

  const [kind, setKind] = useState<GarmentKind>('top');
  const [title, setTitle] = useState('');
  const [values, setValues] = useState<Partial<Record<GarmentField, string>>>({});
  const [notes, setNotes] = useState('');
  const [selected, setSelected] = useState<GarmentField>('chest');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fields = GARMENT_FIELDS[kind];

  /**
   * Образец у каждого типа свой, и переключение типа — это переход к
   * другой вещи, а не к другой вкладке той же формы. Поэтому при смене
   * читаем сохранённое заново, а не оставляем на экране чужие числа.
   */
  useEffect(() => {
    let alive = true;

    getGarment(userId, kind).then((g) => {
      if (!alive) return;

      setTitle(g?.title ?? '');
      setNotes(g?.notes ?? '');
      setValues(
        Object.fromEntries(
          GARMENT_FIELDS[kind].map(({ key }) => [key, g?.[key] != null ? String(g[key]) : '']),
        ) as Partial<Record<GarmentField, string>>,
      );
      setSelected(GARMENT_FIELDS[kind][0].key);
      setSaved(false);
    });

    return () => {
      alive = false;
    };
  }, [userId, kind]);

  function setField(key: GarmentField, text: string) {
    // Запятая — то же самое, что точка: на телефоне под рукой обычно она
    const clean = text.replace(',', '.').replace(/[^\d.]/g, '');
    setValues((prev) => ({ ...prev, [key]: clean }));
    setSaved(false);
  }

  async function handleSave() {
    setSaving(true);
    setError(null);

    const numbers = Object.fromEntries(
      fields.map(({ key }) => [key, values[key]?.trim() ? Number(values[key]) : null]),
    ) as Partial<Record<GarmentField, number | null>>;

    const { error: err } = await upsertGarment(userId, kind, {
      ...numbers,
      title: title.trim(),
      notes: notes.trim() || null,
    });

    setSaving(false);
    if (err) return setError('Не удалось сохранить. Попробуйте ещё раз.');
    setSaved(true);
  }

  return (
    <View style={styles.wrap}>
      <Text style={styles.lead}>
        Разложите вещь на ровной поверхности, не растягивая. Почти всё меряется в один слой —
        схема покажет, где именно.
      </Text>

      <View style={styles.pillGroup}>
        {([
          ['top', 'Верх'],
          ['bottom', 'Низ'],
        ] as [GarmentKind, string][]).map(([value, label]) => (
          <Pressable
            key={value}
            style={[styles.pill, kind === value && styles.pillOn]}
            onPress={() => setKind(value)}
          >
            <Text style={[styles.pillText, kind === value && styles.pillTextOn]}>{label}</Text>
          </Pressable>
        ))}
      </View>

      <View style={[styles.split, wide && styles.splitWide]}>
        <View style={wide ? styles.figurePane : undefined}>
          <GarmentFigure kind={kind} selected={selected} values={values} onSelect={setSelected} />
          <Text style={styles.viewHint}>
            {kind === 'top'
              ? 'Рубашка, платье или пальто — то, что сидит на вас лучше всего.'
              : 'Брюки или юбка. Мерьте по застёгнутой вещи, разложенной ровно.'}
          </Text>
        </View>

        <View style={styles.fields}>
          <View style={styles.cell}>
            <Text style={styles.label}>Что за вещь</Text>
            <TextInput
              style={styles.input}
              placeholder="Например: серая рубашка"
              placeholderTextColor={P.faint}
              value={title}
              onChangeText={(t) => {
                setTitle(t);
                setSaved(false);
              }}
            />
          </View>

          <View style={styles.grid}>
            {fields.map(({ key, label, hint }) => {
              const on = selected === key;

              return (
                <Pressable
                  key={key}
                  style={[styles.cell, wide && styles.cellWide, on && styles.cellOn]}
                  onPress={() => setSelected(key)}
                >
                  <Text style={[styles.label, on && styles.labelOn]}>{label}</Text>
                  <View style={styles.inputWrap}>
                    <TextInput
                      style={[styles.input, on && styles.inputOn]}
                      placeholder="—"
                      placeholderTextColor={P.faint}
                      keyboardType="decimal-pad"
                      value={values[key] ?? ''}
                      onChangeText={(t) => setField(key, t)}
                      onFocus={() => setSelected(key)}
                    />
                    <Text style={styles.unit}>см</Text>
                  </View>
                  {on ? <Text style={styles.hint}>{hint}</Text> : null}
                </Pressable>
              );
            })}
          </View>

          <View style={styles.cell}>
            <Text style={styles.label}>Заметки</Text>
            <TextInput
              style={[styles.input, styles.area]}
              placeholder="Например: рукав хотелось бы на 3 см длиннее"
              placeholderTextColor={P.faint}
              multiline
              value={notes}
              onChangeText={(t) => {
                setNotes(t);
                setSaved(false);
              }}
            />
          </View>

          {error ? <Text style={styles.error}>{error}</Text> : null}
          {saved ? <Text style={styles.saved}>Сохранено</Text> : null}

          <Pressable
            style={[styles.button, saving && styles.buttonOff]}
            onPress={handleSave}
            disabled={saving}
          >
            <Text style={styles.buttonText}>{saving ? 'Сохранение…' : 'Сохранить'}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: Space.lg, marginTop: Space.lg },
  lead: { ...T.meta, fontSize: 14, lineHeight: 20 },

  pillGroup: {
    flexDirection: 'row',
    gap: 2,
    padding: 3,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    alignSelf: 'flex-start',
  },
  pill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: Radius.pill },
  pillOn: { backgroundColor: P.ink },
  pillText: { ...T.body, fontSize: 13, color: P.muted },
  pillTextOn: { color: P.bg, fontFamily: FontFamily.medium },

  split: { gap: Space.xl },
  splitWide: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.xxl },
  figurePane: { width: 300, flexGrow: 0, flexShrink: 0 },
  viewHint: { ...T.meta, fontSize: 12.5, lineHeight: 18, marginTop: Space.sm },
  fields: { flex: 1, minWidth: 260, gap: Space.md },

  grid: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between' },
  cell: {
    width: '100%',
    marginBottom: 10,
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    marginHorizontal: -10,
    borderRadius: Radius.md,
  },
  cellWide: { width: '47%' },
  cellOn: { backgroundColor: P.brandTint },

  label: { ...T.label, fontSize: 10.5 },
  labelOn: { color: P.brandOnTint },
  inputWrap: { flexDirection: 'row', alignItems: 'center' },
  // Поле в рамке, как во всех формах приложения (см. components/form)
  input: {
    flex: 1,
    minHeight: ControlHeight,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingVertical: Space.sm,
    paddingLeft: Space.md + 2,
    paddingRight: 44,
    fontFamily: FontFamily.regular,
    fontSize: 17,
    color: P.ink,
    backgroundColor: P.surface,
  },
  inputOn: { borderColor: P.brand },
  /**
   * «см» стоит с отступом от края, а не впритык к рамке.
   *
   * Было right: 0 — то есть ровно на границе поля: буквы касались рамки и
   * читались как её часть. Отступ тот же, что слева у самого числа, — тогда
   * поле выглядит симметричным, а не сдвинутым.
   */
  unit: { position: 'absolute', right: Space.md + 2, color: P.faint, fontSize: 13 },
  hint: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.muted, marginTop: 2 },
  area: { minHeight: 64, paddingRight: 0, fontSize: 15, textAlignVertical: 'top' },

  error: { ...T.body, fontSize: 14, color: P.danger },
  saved: { ...T.body, fontSize: 14, color: P.success },
  button: {
    backgroundColor: P.ink,
    borderRadius: Radius.lg,
    paddingVertical: Space.lg,
    alignItems: 'center',
  },
  buttonOff: { opacity: 0.6 },
  buttonText: { ...T.body, fontSize: 16, color: P.bg, fontFamily: FontFamily.semibold },
}));
