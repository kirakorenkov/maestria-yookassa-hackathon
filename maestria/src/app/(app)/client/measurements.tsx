import { AlertCircle, Check, ChevronDown, StickyNote } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useScreenFrame } from '@/components/screen-width';
import { useWindowDimensions } from 'react-native';

import { ControlHeight, FontFamily, GridWidth, Radius, Space, WideScreen } from '@/constants/design';

import { useAuth } from '@/features/auth/auth-context';
import {
  FIGURE_GEOMETRY,
  VIEW_HINT,
  type FigureSex,
  type FigureView,
} from '@/features/measurements/figure-spec';
import { MEASUREMENT_GUIDE } from '@/features/measurements/guide';
import { GarmentForm } from '@/features/measurements/GarmentForm';
import { MeasurementFigure } from '@/features/measurements/MeasurementFigure';
import { checkMeasurement, checkTogether } from '@/features/measurements/validate';
import { getMeasurements, upsertMeasurements } from '@/features/measurements/measurements';
import { MEASUREMENT_FIELDS, type MeasurementKey } from '@/features/measurements/types';
import { FormSkeleton } from '@/components/skeletons';
import { SectionTitle } from '@/components/section-title';
import { formatPastDay } from '@/lib/dates';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { humanError } from '@/lib/errors';

type FormValues = Record<MeasurementKey, string>;

/** Ширина страницы: фигура слева, две колонки полей справа. */
const PAGE_WIDTH = 1100;

// Эти четыре мерки просим заполнить в первую очередь — по ним мастер точнее
// всего оценивает пошив (совпадает с окном-подсказкой при оформлении заявки).
const KEY_MEASURES: MeasurementKey[] = ['height', 'chest', 'waist', 'hips'];

/** Всё остальное: нужно в день работы, а не при оценке заказа. */
const REST_MEASURES: MeasurementKey[] = MEASUREMENT_FIELDS.map(({ key }) => key).filter(
  (key) => !KEY_MEASURES.includes(key),
);

const EMPTY: FormValues = {
  height: '',
  chest: '',
  waist: '',
  hips: '',
  shoulder_width: '',
  arm_length: '',
  leg_length: '',
  neck: '',
};

/**
 * Экран личного кабинета: на широком окне рядом стоит колонка
 * разделов, на телефоне — только сам экран (см. ProfileShell).
 */
export default function MeasurementsScreen() {
  return (
    <ProfileShell>
      <MeasurementsScreenBody />
    </ProfileShell>
  );
}

function MeasurementsScreenBody() {
  const styles = useStyles();
  const { P } = useTheme();

  const { width: screenWidth, height: screenHeight } = useWindowDimensions();
  const wide = screenWidth >= WideScreen;
  useScreenFrame([styles.container, wide && styles.containerWide]);
  const { session } = useAuth();
  const insets = useSafeAreaInsets();

  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [values, setValues] = useState<FormValues>(EMPTY);
  const [notes, setNotes] = useState('');
  const [updatedAt, setUpdatedAt] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saved, setSaved] = useState(false);
  /**
   * Есть ли несохранённое.
   *
   * Отдельно от `saved`, потому что это разные вопросы: `saved` — «только
   * что сохранили» (гаснет), `dirty` — «в полях есть то, чего в базе нет».
   * Полоса внизу показывает именно второе: человек должен видеть, что
   * уходить рано, а не гадать.
   */
  const [dirty, setDirty] = useState(false);
  /** Раскрыта ли группа «Остальные» на телефоне. */
  const [showRest, setShowRest] = useState(false);
  /**
   * Фигура и её состояние.
   *
   * `selected` — мерка, которую человек снимает прямо сейчас: она горит на
   * фигуре и раскрыта в поле. По умолчанию грудь — с неё начинают.
   */
  const [sex, setSex] = useState<FigureSex>('female');
  const [view, setView] = useState<FigureView>('front');
  const [selected, setSelected] = useState<MeasurementKey>('chest');
  /**
   * По себе или по вещи.
   *
   * Второй способ — не замена первому, а обход препятствия: снять мерки
   * с себя в одиночку трудно, а измерить рубашку, которая хорошо сидит,
   * легко. Мастеру годится и то, и другое, поэтому выбор за человеком.
   */
  const [mode, setMode] = useState<'body' | 'garment'>('body');

  /**
   * Выбрать мерку — и показать её.
   *
   * Если в текущей проекции этой ленты нет (обхват груди со спины не
   * снимешь), переключаем проекцию на ту, где она есть: человек не должен
   * выбрать мерку и не увидеть её линию.
   */
  function selectMeasure(key: MeasurementKey) {
    setSelected(key);
    if (FIGURE_GEOMETRY[sex][view][key]) return;
    const order: FigureView[] = ['front', 'back', 'side'];
    const found = order.find((v) => FIGURE_GEOMETRY[sex][v][key]);
    if (found) setView(found);
  }

  useEffect(() => {
    if (!session) return;
    getMeasurements(session.user.id).then((m) => {
      if (m) {
        setValues({
          height: m.height != null ? String(m.height) : '',
          chest: m.chest != null ? String(m.chest) : '',
          waist: m.waist != null ? String(m.waist) : '',
          hips: m.hips != null ? String(m.hips) : '',
          shoulder_width: m.shoulder_width != null ? String(m.shoulder_width) : '',
          arm_length: m.arm_length != null ? String(m.arm_length) : '',
          leg_length: m.leg_length != null ? String(m.leg_length) : '',
          neck: m.neck != null ? String(m.neck) : '',
        });
        setNotes(m.notes ?? '');
        setUpdatedAt(m.updated_at);
      }
      setLoading(false);
    });
  }, [session]);

  function setField(key: MeasurementKey, text: string) {
    // разрешаем только числа и одну запятую/точку
    const cleaned = text.replace(',', '.').replace(/[^0-9.]/g, '');
    setValues((prev) => ({ ...prev, [key]: cleaned }));
    setSaved(false);
    setDirty(true);
  }

  /**
   * Мерки не запрещаем — переспрашиваем.
   *
   * Границы покрывают подавляющее большинство людей, но люди бывают
   * любые, и запретить человеку его собственный обхват груди мы не
   * вправе. Наше дело — заметить вслух, решает он.
   */
  const together = checkTogether(
    Object.fromEntries(
      MEASUREMENT_FIELDS.map(({ key }) => [key, values[key] ? Number(values[key]) : null]),
    ) as Record<MeasurementKey, number | null>,
  );

  async function handleSave() {
    if (!session) return;
    setErrorMsg(null);
    setSaved(false);
    setSaving(true);

    const numeric = Object.fromEntries(
      MEASUREMENT_FIELDS.map(({ key }) => [key, values[key] ? Number(values[key]) : null]),
    ) as Record<MeasurementKey, number | null>;

    const { error } = await upsertMeasurements(session.user.id, {
      ...numeric,
      notes: notes.trim() || null,
    });
    setSaving(false);

    if (error) return setErrorMsg(humanError(error));
    setUpdatedAt(new Date().toISOString());
    setSaved(true);
    setDirty(false);
  }

  if (loading) {
    return (
      <FormSkeleton />
    );
  }

  const updatedLabel = updatedAt ? `Обновлено ${formatPastDay(updatedAt)}` : null;

  // Заполненность считаем прямо здесь: это производная от полей, а не
  // отдельное состояние, которое пришлось бы держать в согласии с ними
  const filled = MEASUREMENT_FIELDS.filter(({ key }) => values[key].trim()).length;
  const keyMissing = KEY_MEASURES.filter((key) => !values[key].trim());
  const keyLabels = keyMissing
    .map((key) => MEASUREMENT_FIELDS.find((f) => f.key === key)?.label.toLowerCase())
    .filter(Boolean)
    .join(', ');

  return (
    <View style={styles.root}>
    <ScrollView contentContainerStyle={[styles.container, wide && styles.containerWide]}>
      <View style={styles.formColumn}>
        {/* Название раздела и способ снятия — одной строкой: «по себе или
            по вещи» это про то же самое, что и заголовок, а не отдельная
            настройка ниже */}
        <View style={[styles.titleRow, wide && styles.titleRowWide]}>
          <View style={styles.titleText}>
            <SectionTitle
              title="Мои мерки"
              subtitle="По ним мастер шьёт вещь на вас, а не на средний размер"
            />
          </View>
          <View style={styles.pillGroup}>
            {([
              ['body', 'По себе'],
              ['garment', 'По вещи'],
            ] as ['body' | 'garment', string][]).map(([value, label]) => (
              <Pressable
                key={value}
                style={[styles.pill, mode === value && styles.pillOn]}
                onPress={() => setMode(value)}
              >
                <Text style={[styles.pillText, mode === value && styles.pillTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>
        </View>

        {/* ——— сколько заполнено ———
            Раньше здесь стояли три серые строки подряд: «все мерки в
            сантиметрах», «звёздочкой отмечены главные» и «обновлено вчера».
            Человек читал их перед каждым заходом и ни на один свой вопрос
            не получал ответа. Вопрос у него один: хватит ли мастеру того,
            что уже есть. Полоса отвечает на него числом и словами. */}
        <View style={[styles.progress, !wide && styles.progressNarrow, mode === 'garment' && styles.hidden]}>
          <View style={styles.progressLeft}>
            <Text style={styles.label}>Заполнено</Text>
            <View style={styles.progressCountRow}>
              <Text style={styles.progressCount}>{filled}</Text>
              <Text style={styles.progressOf}>из {MEASUREMENT_FIELDS.length}</Text>
            </View>
          </View>

          <View style={styles.progressMain}>
            <View style={styles.segments}>
              {MEASUREMENT_FIELDS.map(({ key }) => (
                <View
                  key={key}
                  style={[styles.segment, values[key].trim() && styles.segmentOn]}
                />
              ))}
            </View>
            {/* На телефоне фраза короче — не ради краткости, а ради места:
                три строки объяснения отодвигали фигуру за нижний край
                экрана. Главное («хватит ли мастеру») она говорит и так, а
                оговорки про «дописать когда угодно» человек и не читает */}
            <Text style={styles.progressNote}>
              {keyMissing.length === 0
                ? wide
                  ? 'Главные четыре мерки на месте — мастер уже может оценить заказ. Остальное можно дописать когда угодно.'
                  : 'Главные четыре мерки на месте — мастер уже может оценить заказ.'
                : wide
                  ? `Не хватает главного: ${keyLabels} — без них мастер оценит только примерно.`
                  : `Не хватает главного: ${keyLabels}.`}
            </Text>
          </View>

          {/* Когда обновляли — только на широком экране. На телефоне ровно
              та же строка стоит в полосе сохранения внизу, и наверху она
              была вторым её экземпляром: место занимает, нового не говорит */}
          {updatedLabel && wide ? (
            <Text style={styles.progressUpdated}>{updatedLabel}</Text>
          ) : null}
        </View>

        {mode === 'garment' && session ? (
          <GarmentForm userId={session.user.id} wide={wide} />
        ) : null}

        <View style={[styles.split, wide && styles.splitWide, mode === 'garment' && styles.hidden]}>
          <View style={wide ? styles.figurePaneWide : undefined}>
            <View style={styles.figureCard}>
              <MeasurementFigure
                sex={sex}
                view={view}
                selected={selected}
                values={values}
                onSelect={selectMeasure}
                /**
                 * На телефоне высоту картинки задаём мы, а не ширина экрана.
                 *
                 * По ширине телефона фигура выходила под шестьсот точек —
                 * выше всего экрана, и ноги были видны только после
                 * прокрутки. Половина высоты окна оставляет над ней
                 * заголовок и полосу заполнения, а под ней — пилюли, то
                 * есть вся картинка целиком в одном взгляде. Потолок в 420
                 * нужен для очень длинных экранов: расти дальше картинке
                 * незачем, подписи на ней от этого не становятся крупнее.
                 */
                maxHeight={wide ? undefined : Math.min(420, screenHeight * 0.46)}
              />
            </View>

            {/* Пол и проекция — ПОД фигурой, а не над ней: они про картинку,
                и стоя сверху читались как настройки всего экрана */}
            <View style={[styles.switchesUnder, mode === 'garment' && styles.hidden]}>
              <View style={styles.pillGroup}>
                {([
                  ['female', 'Женская'],
                  ['male', 'Мужская'],
                ] as [FigureSex, string][]).map(([value, label]) => (
                  <Pressable
                    key={value}
                    style={[styles.pill, sex === value && styles.pillOn]}
                    onPress={() => setSex(value)}
                  >
                    <Text style={[styles.pillText, sex === value && styles.pillTextOn]}>{label}</Text>
                  </Pressable>
                ))}
              </View>

              <View style={styles.pillGroup}>
                {([
                  ['front', 'Спереди'],
                  ['side', 'Сбоку'],
                  ['back', 'Сзади'],
                ] as [FigureView, string][]).map(([value, label]) => (
                  <Pressable
                    key={value}
                    style={[styles.pill, view === value && styles.pillOn]}
                    onPress={() => setView(value)}
                  >
                    <Text style={[styles.pillText, view === value && styles.pillTextOn]}>{label}</Text>
                  </Pressable>
                ))}
              </View>
            </View>


            <Text style={styles.viewHint}>
              {VIEW_HINT[view]} Нажмите ленту на фигуре — откроется её поле.
            </Text>
          </View>

          <View style={styles.fieldsPane}>
            {/* ——— две группы вместо восьми полей подряд ———
                Раньше поля шли одним списком, а главные отмечались
                звёздочкой у подписи. Звёздочка требует легенды, легенда —
                ещё одной серой строки наверху, и так собирался тот самый
                частокол. Группа объясняет то же самое своим названием и
                ничего не требует. */}
            <FieldGroup
              title="Основные · нужны мастеру"
              keys={KEY_MEASURES}
              values={values}
              selected={selected}
              wide={wide}
              onSelect={selectMeasure}
              onChange={setField}
            />

            {/* На телефоне «остальные» свёрнуты: четыре поля, которые нужны
                не всем, не должны стоять между главными и «Сохранить».
                Прячем показом, а не размонтированием — набранное в них
                при сворачивании не теряется */}
            {!wide ? (
              <Pressable
                style={({ pressed }) => [styles.restToggle, pressed && styles.cellOn]}
                onPress={() => setShowRest((v) => !v)}
              >
                <Text style={styles.restToggleText}>
                  Остальные · {REST_MEASURES.filter((k) => values[k].trim()).length} из{' '}
                  {REST_MEASURES.length}
                </Text>
                <ChevronDown size={16} color={P.faint} strokeWidth={2} />
              </Pressable>
            ) : null}

            <View style={!wide && !showRest ? styles.hidden : undefined}>
              <FieldGroup
                title="Остальные"
                keys={REST_MEASURES}
                values={values}
                selected={selected}
                wide={wide}
                onSelect={selectMeasure}
                onChange={setField}
                hideHead={!wide}
              />
            </View>
          </View>
        </View>

        <View style={[styles.section, mode === 'garment' && styles.hidden]}>
          <View style={styles.notesHead}>
            <StickyNote size={14} color={P.faint} strokeWidth={2} />
            <Text style={styles.label}>Заметки</Text>
          </View>
          <TextInput
            style={[styles.input, styles.textArea]}
            placeholderTextColor={P.faint}
            multiline
            placeholder="Например: нестандартная полнота бёдер"
            value={notes}
            onChangeText={(t) => {
              setNotes(t);
              setSaved(false);
              setDirty(true);
            }}
          />
        </View>

        {/* Что не сходится в мерках вместе. По отдельности значения бывают
            правдоподобными, а вместе складываются в человека, которого не
            бывает: талия шире бёдер на треть — это перепутанные поля. */}
        {together.length > 0 ? (
          <View style={styles.warnBlock}>
            {together.map((text) => (
              <Text key={text} style={styles.warn}>
                {text}
              </Text>
            ))}
          </View>
        ) : null}

        {errorMsg ? <Text style={styles.errorMsg}>{errorMsg}</Text> : null}
    </View>
    </ScrollView>

      {/* ——— полоса сохранения ———
          Состояние слева, действие справа. Раньше «Сохранено» появлялось
          строкой посреди экрана и исчезало, а понять «сохранил я или нет»
          можно было только по памяти. Полоса отвечает на это всегда. */}
      {mode === 'garment' ? null : (
        <View style={[styles.saveBar, { paddingBottom: Math.max(insets.bottom, Space.md) }]}>
          <View style={[styles.saveInner, wide && styles.saveInnerWide]}>
            <View style={styles.saveState}>
              {dirty ? (
                <>
                  <AlertCircle size={15} color={P.warning} strokeWidth={2} />
                  <Text style={styles.saveWarn}>Есть несохранённые изменения</Text>
                </>
              ) : (
                <>
                  <Check size={15} color={P.accentGreen} strokeWidth={2.4} />
                  <Text style={styles.saveOk}>
                    {saved ? 'Сохранено только что' : updatedLabel ?? 'Пока ничего не сохранено'}
                  </Text>
                </>
              )}
            </View>

            <Pressable
              style={({ pressed }) => [
                styles.saveBtn,
                !wide && styles.grow,
                pressed && styles.savePressed,
                (saving || !dirty) && styles.buttonDisabled,
              ]}
              onPress={handleSave}
              disabled={saving || !dirty}
            >
              <Text style={styles.saveBtnText}>{saving ? 'Сохраняем…' : 'Сохранить'}</Text>
            </Pressable>
          </View>
        </View>
      )}
    </View>
  );
}


/**
 * Группа полей: заголовок, счётчик и сами мерки.
 *
 * Счётчик зеленеет, когда группа заполнена целиком, — это единственное
 * место, где человек видит, что от него больше ничего не ждут. Красного
 * тут быть не может: незаполненная мерка не ошибка.
 *
 * Выбранная ячейка на широком окне занимает всю строку, а пояснение «как
 * мерить» встаёт справа от поля. Иначе сетка прыгала: пояснение под полем
 * толкало соседнюю колонку вниз при каждом переключении мерки.
 */
function FieldGroup({
  title,
  keys,
  values,
  selected,
  wide,
  onSelect,
  onChange,
  hideHead,
}: {
  title: string;
  keys: MeasurementKey[];
  values: FormValues;
  selected: MeasurementKey;
  wide: boolean;
  onSelect: (key: MeasurementKey) => void;
  onChange: (key: MeasurementKey, text: string) => void;
  /** Заголовок уже сказан кнопкой-раскрывашкой — не повторяем */
  hideHead?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const filled = keys.filter((key) => values[key].trim()).length;
  const full = filled === keys.length;

  return (
    <View style={styles.group}>
      {hideHead ? null : (
        <View style={styles.groupHead}>
          <Text style={styles.groupTitle}>{title.toUpperCase()}</Text>
          <View style={styles.groupLine} />
          <Text style={[styles.groupCount, full && styles.groupCountFull]}>
            {filled} из {keys.length}
          </Text>
        </View>
      )}

      <View style={styles.grid}>
        {keys.map((key) => {
          const field = MEASUREMENT_FIELDS.find((f) => f.key === key);
          const on = selected === key;
          const warning = checkMeasurement(key, values[key] ? Number(values[key]) : null);
          const guide = MEASUREMENT_GUIDE.find((g) => g.key === key);

          return (
            /* Ячейка нажимается целиком: попасть в неё проще, чем в саму
               строку ввода, а между полем и фигурой человек ходит
               туда-обратно и делает это часто */
            <Pressable
              key={key}
              style={[
                styles.cell,
                wide && styles.cellWide,
                wide && on && styles.cellSpan,
                on && styles.cellOn,
              ]}
              onPress={() => onSelect(key)}
            >
              <Text style={[styles.label, on && styles.labelOn]}>{field?.label}</Text>

              <View style={[styles.inputWrap, wide && on && styles.inputWrapWide]}>
                <View style={styles.inputBox}>
                  <TextInput
                    style={[styles.input, on && styles.inputOn]}
                    placeholder="—"
                    placeholderTextColor={P.faint}
                    keyboardType="decimal-pad"
                    value={values[key]}
                    onChangeText={(t) => onChange(key, t)}
                    onFocus={() => onSelect(key)}
                  />
                  <Text style={styles.unit}>см</Text>
                </View>

                {/* Как мерить — только у выбранной мерки. Восемь пояснений
                    разом человек не читает; одно, ровно про то, что он
                    снимает сейчас, читает всегда */}
                {on && guide ? (
                  <Text style={[styles.guideLine, wide && styles.guideSide]}>{guide.text}</Text>
                ) : null}
              </View>

              {warning ? <Text style={styles.warn}>{warning}</Text> : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center' },
  root: { flex: 1, backgroundColor: P.bg },

  /* ——— заголовок и способ снятия ——— */
  titleRow: { gap: Space.md },
  titleRowWide: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between' },
  titleText: { flex: 1, minWidth: 0 },

  /* ——— сколько заполнено ——— */
  progress: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.lg,
    flexWrap: 'wrap',
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    paddingVertical: Space.lg,
    paddingHorizontal: 18,
    marginTop: Space.lg,
  },
  // На телефоне полоса теснее: каждые сэкономленные здесь точки — это
  // фигура, которая целиком помещается в экран, а не уезжает под край
  progressNarrow: {
    paddingVertical: Space.md - 2,
    paddingHorizontal: Space.md + 2,
    marginTop: Space.md,
    gap: Space.md,
  },
  progressLeft: { minWidth: 120, gap: 2 },
  progressCountRow: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm },
  progressCount: { ...T.number, fontSize: 26, color: P.ink, fontFamily: FontFamily.semibold },
  progressOf: { ...T.body, fontSize: 15, color: P.muted },
  progressMain: { flex: 1, minWidth: 220, gap: Space.sm },
  // Полоска по одному делению на мерку: доля в процентах врала бы —
  // мерка либо снята, либо нет
  segments: { flexDirection: 'row', gap: 4 },
  segment: { flex: 1, height: 6, borderRadius: Radius.pill, backgroundColor: P.lineSoft },
  segmentOn: { backgroundColor: P.ink },
  progressNote: { ...T.meta, fontSize: 13, lineHeight: 19, color: P.ink2 },
  progressUpdated: { ...T.meta, fontSize: 12.5, color: P.faint },

  /* ——— группы полей ——— */
  group: { marginTop: 22, gap: Space.md },
  groupHead: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  // Заголовок группы чернилами: это структура формы, а не служебная метка
  groupTitle: { ...T.label, color: P.ink },
  groupLine: { flex: 1, height: 1, backgroundColor: P.lineSoft },
  groupCount: { ...T.meta, fontSize: 12, color: P.faint },
  groupCountFull: { color: P.accentGreen },
  // Свёрнутая группа на телефоне: строка, а не восемь полей подряд
  restToggle: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: Space.sm,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.lg,
    paddingVertical: 13,
    paddingHorizontal: 14,
  },
  restToggleText: { ...T.meta, fontSize: 13.5, color: P.ink, fontFamily: FontFamily.medium },

  /* ——— полоса сохранения ——— */
  saveBar: {
    borderTopWidth: 1,
    borderTopColor: P.line,
    backgroundColor: P.bg,
    paddingTop: 14,
    paddingHorizontal: Space.lg,
  },
  saveInner: {
    width: '100%',
    maxWidth: PAGE_WIDTH,
    alignSelf: 'center',
    gap: Space.md,
  },
  saveInnerWide: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  saveState: { flexDirection: 'row', alignItems: 'center', gap: Space.sm, flexShrink: 1 },
  saveOk: { ...T.meta, fontSize: 13, color: P.muted, flexShrink: 1 },
  saveWarn: { ...T.meta, fontSize: 13, color: P.warning, flexShrink: 1 },
  /**
   * «Сохранить» — чернильная, а не бордовая.
   *
   * Бордо на этом экране уже занято: им горит выбранная мерка и её лента на
   * фигуре. Второе бордовое пятно нарушило бы главное правило системы —
   * одно действие на экран.
   */
  saveBtn: {
    height: ControlHeight,
    paddingHorizontal: Space.xl,
    borderRadius: Radius.lg,
    backgroundColor: P.fill,
    alignItems: 'center',
    justifyContent: 'center',
  },
  savePressed: { opacity: 0.85 },
  saveBtnText: { ...T.button, color: P.onFill },
  grow: { flex: 1 },
  formColumn: { width: '100%' },
  container: {
    width: '100%',
    // Колонка формы по центру страницы, а шапка встаёт над ней:
    // ширину экран сообщает через useScreenWidth
    maxWidth: Math.min(PAGE_WIDTH, GridWidth) + Space.xl * 2,
    alignSelf: 'center',
    padding: Space.xl,
    paddingTop: Space.lg,
    paddingBottom: 48,
    backgroundColor: P.bg,
  },
  /**
   * На мониторе — как остальные разделы кабинета: поля 40, колонка прижата
   * к левому краю, рядом с колонкой разделов. Здесь было по-своему (поля 32
   * у мерок, колонка посередине у вещей), и при переходе между разделами
   * содержимое прыгало по горизонтали.
   */
  containerWide: { alignSelf: 'flex-start', paddingHorizontal: 40, paddingTop: 36 },
  star: { color: P.brand },
  starHint: { fontSize: 12.5, color: P.muted, marginTop: 4, marginBottom: 4 },
  hint: { fontSize: 14, color: P.muted, lineHeight: 20 },
  updated: { fontSize: 13, color: P.faint, marginTop: 4 },
  // ——— схема фигуры ———
  figureBlock: { alignItems: 'center', marginTop: Space.lg, gap: Space.sm },
  figure: { width: 150, height: 320 },
  figureHint: { fontSize: 13, lineHeight: 19, color: P.muted, textAlign: 'center', maxWidth: 420 },
  // Предупреждение о мерке: заметно, но не тревожно — это вопрос, а не отказ
  warn: { fontSize: 12.5, lineHeight: 17, color: P.warning },
  warnBlock: { gap: Space.sm, marginTop: Space.lg },

  // ——— переключатели пола и проекции ———
  switches: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.lg },
  switchesUnder: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.md },
  // Фигура на своей подложке: она рисунок, а не часть формы
  figureCard: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.bgSoft,
    padding: Space.md,
    alignItems: 'center',
  },
  // Прятать, а не размонтировать: человек переключается туда-обратно, и
  // набранное в полях не должно теряться на каждом щелчке
  hidden: { display: 'none' },
  pillGroup: {
    // По содержимому, а не во всю строку: пилюли — это выбор из двух слов,
    // растянутые на весь экран они читаются как две вкладки
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: 2,
    padding: 3,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
  },
  pill: { paddingHorizontal: 14, paddingVertical: 6, borderRadius: Radius.pill },
  // Выбранное — чернильной пилюлей, а не бордовой: бордо на площадке
  // значит «нажми», а здесь уже нажали
  pillOn: { backgroundColor: P.ink },
  pillText: { ...T.body, fontSize: 13, color: P.muted },
  pillTextOn: { color: P.bg, fontFamily: FontFamily.medium },

  // ——— фигура слева, поля справа ———
  split: { marginTop: Space.lg, gap: Space.xl },
  splitWide: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.xxl },
  figurePaneWide: { width: 320, flexGrow: 0, flexShrink: 0 },
  fieldsPane: { flex: 1, minWidth: 280 },
  viewHint: { ...T.meta, fontSize: 12.5, lineHeight: 18, marginTop: Space.sm },

  /**
   * Сетка шире колонки на поля ячейки, а не ячейка сдвинута в сторону.
   *
   * Было у ячейки width 100% и marginHorizontal -10: ширина считалась от
   * колонки, а сдвиг — влево, и поле ввода кончалось на 20 точек раньше
   * списка «Остальные» и заметок ниже. Правый край скакал.
   */
  grid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    justifyContent: 'space-between',
    marginTop: 16,
    marginHorizontal: -10,
  },
  cell: {
    width: '100%',
    marginBottom: 10,
    gap: 4,
    paddingHorizontal: 10,
    paddingVertical: 8,
    borderRadius: Radius.md,
  },
  cellWide: { width: '47%' },
  // Выбранная ячейка на широком окне — во всю строку: рядом с полем встаёт
  // пояснение, и сетка при переключении мерок больше не прыгает
  cellSpan: { width: '100%' },
  // Выбранная мерка — нейтральной подложкой. Бордовая заливка с бордовой
  // рамкой поля читалась как ошибка ввода («96» подсвечено красным), хотя
  // это просто пояснение, как мерить. Связь с фигурой держит бордовая
  // лента на ней самой
  cellOn: { backgroundColor: P.bgSoft },
  // Подпись мерки — та же метка, что у разделов форм: мелкая, прописными.
  // Крупная полужирная подпись над каждым из восьми полей перебивала
  // сами числа, а числа здесь и есть содержание
  label: { ...T.label, fontSize: 10.5 },
  labelOn: { color: P.ink },
  inputWrap: { gap: 4 },
  inputWrapWide: { flexDirection: 'row', alignItems: 'center', gap: Space.lg },
  inputBox: { flexDirection: 'row', alignItems: 'center', flex: 1, minWidth: 0 },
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
  inputOn: { borderColor: P.ink },
  /**
   * «см» стоит с отступом от края, а не впритык к рамке.
   *
   * Было right: 0 — то есть ровно на границе поля: буквы касались рамки и
   * читались как её часть. Отступ тот же, что слева у самого числа, — тогда
   * поле выглядит симметричным, а не сдвинутым.
   */
  unit: { position: 'absolute', right: Space.md + 2, color: P.faint, fontSize: 13 },
  // Как мерить — под своим полем, спокойным серым: это пояснение, а не
  // предупреждение, и спорить за внимание с числом оно не должно
  guideLine: { ...T.meta, fontSize: 12.5, lineHeight: 18, color: P.muted, marginTop: 2 },
  guideSide: { flex: 1, minWidth: 0, marginTop: 0 },
  section: { marginTop: Space.lg, gap: Space.sm },
  notesHead: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  textArea: {
    minHeight: 80,
    paddingRight: 0,
    fontSize: 15,
    textAlignVertical: 'top',
  },
  errorMsg: { color: P.danger, fontSize: 14, textAlign: 'center', marginTop: 16 },
  savedMsg: { color: P.success, fontSize: 14, textAlign: 'center', marginTop: 16, fontFamily: FontFamily.semibold },
  button: {
    backgroundColor: P.fill,
    borderRadius: 12,
    paddingVertical: 16,
    alignItems: 'center',
    marginTop: 28,
  },
  buttonDisabled: { opacity: 0.5 },
  buttonText: { color: P.onFill, fontSize: 16, fontFamily: FontFamily.semibold },
}));
