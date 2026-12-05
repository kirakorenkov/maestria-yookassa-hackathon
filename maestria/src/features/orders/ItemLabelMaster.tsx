import { Check, Tag } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, TextInput, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { ActionButton } from '@/components/action-button';

import { buildCare, CARE_FLAGS, parseCare, type CareFlag } from './care-flags';
import { savePassport, type ItemPassport } from './passport';
import { webHit } from '@/lib/press';

/**
 * Бирка вещи — то, что заполняет мастер при сдаче заказа.
 *
 * У фабричной одежды к шву пришита бирка: состав, температура стирки, можно
 * ли гладить. У вещи, сшитой на заказ, такой бирки нет вообще — человек
 * заплатил сорок тысяч за пальто и не знает, можно ли его стирать.
 *
 * Заполняет мастер, а не клиент, по двум причинам. Он знает состав: ткань
 * покупал или выбирал он. И он же получает от этого пользу — на странице
 * вещи стоит его имя и ссылка на карточку, а страницей делятся.
 *
 * Публиковать бирку мастер не может: вещь чужая. Это запрещено в самой базе,
 * а не только здесь (см. supabase/ITEM_PASSPORT_ROLES.sql).
 */
export function ItemLabelMaster({
  orderId,
  masterId,
  defaultTitle,
  passport,
  onSaved,
}: {
  orderId: string;
  masterId: string;
  /** Чем подписать вещь, если бирки ещё нет: первая строка заявки */
  defaultTitle: string;
  passport: ItemPassport | null;
  onSaved: (next: ItemPassport) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(passport?.title ?? defaultTitle);
  const [fabric, setFabric] = useState(passport?.fabric ?? '');
  /**
   * Уход разложен на отметки и дописанное.
   *
   * Раньше это была одна строка свободного ввода — и она оставалась пустой:
   * печатать «стирка 30, не отжимать, гладить через марлю» для каждой вещи
   * никто не станет. Нажать три кнопки — станет (см. care-flags).
   */
  const parsed = parseCare(passport?.care ?? null);
  const [careFlags, setCareFlags] = useState<CareFlag[]>(parsed.flags);
  const [careTail, setCareTail] = useState(parsed.tail);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSave() {
    if (!title.trim()) return;
    setSaving(true);
    setError(null);

    const { data, error: dbErr } = await savePassport({
      orderId,
      masterId,
      title: title.trim(),
      fabric: fabric.trim() || null,
      care: buildCare(careFlags, careTail),
      // Своё клиент пишет сам — не затираем его текст и фотографии
      note: passport?.note ?? null,
      photos: passport?.photos ?? [],
    });
    setSaving(false);

    if (dbErr || !data) {
      setError('Не удалось сохранить. Попробуйте ещё раз.');
      return;
    }
    onSaved(data as ItemPassport);
    setOpen(false);
  }

  // Уже заполнено — показываем коротко, с возможностью поправить
  if (passport && !open) {
    return (
      <View style={styles.done}>
        <Check size={15} color={P.success} strokeWidth={2.4} />
        <View style={styles.doneText}>
          <Text style={styles.doneTitle}>Бирка заполнена</Text>
          <Text style={styles.doneHint} numberOfLines={2}>
            {[passport.fabric, passport.care].filter(Boolean).join(' · ') || passport.title}
          </Text>
        </View>
        <Pressable onPress={() => setOpen(true)} hitSlop={8} style={webHit(8)}>
          <Text style={styles.change}>Поправить</Text>
        </Pressable>
      </View>
    );
  }

  if (!open) {
    return (
      <Pressable
        style={({ pressed }) => [styles.invite, pressed && styles.invitePressed]}
        onPress={() => setOpen(true)}
      >
        <Tag size={16} color={P.brand} strokeWidth={1.8} />
        <View style={styles.inviteText}>
          <Text style={styles.inviteTitle}>Заполнить бирку вещи</Text>
          <Text style={styles.inviteHint}>
            Состав ткани и уход — клиент этого не знает. На странице вещи будет ваше имя
          </Text>
        </View>
      </Pressable>
    );
  }

  return (
    <View style={styles.form}>
      <Text style={styles.label}>Что за вещь</Text>
      <TextInput
        style={styles.input}
        value={title}
        onChangeText={setTitle}
        placeholder="Шерстяное пальто"
        placeholderTextColor={P.faint}
      />

      <Text style={styles.label}>Состав ткани</Text>
      <TextInput
        style={styles.input}
        value={fabric}
        onChangeText={setFabric}
        placeholder="Шерсть 80%, кашемир 20%"
        placeholderTextColor={P.faint}
      />

      <Text style={styles.label}>Уход</Text>
      <Text style={styles.careHint}>
        Отметьте, что можно делать с вещью. Из отметок соберётся текст бирки.
      </Text>

      <View style={styles.chips}>
        {CARE_FLAGS.map((flag) => {
          const on = careFlags.includes(flag.key);
          return (
            <Pressable
              key={flag.key}
              style={({ pressed }) => [styles.chip, on && styles.chipOn, pressed && styles.chipPressed]}
              onPress={() =>
                setCareFlags((prev) =>
                  prev.includes(flag.key) ? prev.filter((f) => f !== flag.key) : [...prev, flag.key],
                )
              }
              accessibilityRole="checkbox"
              accessibilityState={{ checked: on }}
            >
              {/* Выбранное — чёрной заливкой, а не бордовой: бордо на экране
                  принадлежит действию, а это состояние */}
              {on ? <Check size={13} color={P.onFill} strokeWidth={2.6} /> : null}
              <Text style={[styles.chipText, on && styles.chipTextOn]}>{flag.label}</Text>
            </Pressable>
          );
        })}
      </View>

      {/* Поле остаётся: отметки покрывают частые случаи, а не все. Дописанное
          здесь переживает изменение отметок — оно хранится отдельно */}
      <TextInput
        style={[styles.input, styles.multiline]}
        value={careTail}
        onChangeText={setCareTail}
        placeholder="Если нужно добавить словами: «подклад не гладить»"
        placeholderTextColor={P.faint}
        multiline
      />

      {/**
       * Как это увидит клиент — прямо здесь, по мере ввода.
       *
       * Мастер заполняет бирку вслепую: поля с подписями «Состав», «Уход» —
       * это форма, а клиент увидит карточку вещи. Между ними разрыв, и
       * из-за него бирку заполняют коряво: «шерсть» в одно слово, уход из
       * одной отметки. Показанный результат — самая дешёвая правка этого:
       * человек сам видит, что получилось скупо, и дописывает.
       *
       * И тут же ответ на вопрос, который мастер задаёт первым: видна ли
       * клиенту цена. Не видна — и об этом сказано прямо.
       */}
      <View style={styles.preview}>
        <Text style={styles.previewLabel}>Как увидит клиент</Text>
        <Text style={styles.previewTitle} numberOfLines={2}>
          {title.trim() || 'Название вещи'}
        </Text>

        <View style={styles.previewRow}>
          <Text style={styles.previewKey}>Состав</Text>
          <Text style={[styles.previewValue, !fabric.trim() && styles.previewEmpty]} numberOfLines={2}>
            {fabric.trim() || 'не указан'}
          </Text>
        </View>

        <View style={styles.previewRow}>
          <Text style={styles.previewKey}>Уход</Text>
          <Text
            style={[styles.previewValue, !buildCare(careFlags, careTail) && styles.previewEmpty]}
            numberOfLines={3}
          >
            {buildCare(careFlags, careTail) || 'не указан'}
          </Text>
        </View>

        <Text style={styles.previewNote}>
          Цена, мерки и переписка на бирке не показываются никогда.
        </Text>
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <View style={styles.actions}>
        <ActionButton
          label="Сохранить"
          busyLabel="Сохраняем…"
          onPress={handleSave}
          busy={saving}
          disabled={!title.trim()}
          disabledNote="Напишите, что за вещь"
          style={styles.primaryWrap}
        />
        <Pressable
          style={({ pressed }) => [styles.ghost, pressed && styles.ghostPressed]}
          onPress={() => setOpen(false)}
          disabled={saving}
        >
          <Text style={styles.ghostText}>Отмена</Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  invite: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    marginTop: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  invitePressed: { backgroundColor: P.bgSoft },
  inviteText: { flex: 1, gap: 2 },
  inviteTitle: { ...T.meta, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.semibold },
  inviteHint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },

  form: {
    marginTop: Space.md,
    padding: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  label: { ...T.label, marginTop: Space.sm, marginBottom: Space.xs },
  input: {
    minHeight: ControlHeight - 6,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
  },
  multiline: { minHeight: 64, textAlignVertical: 'top' },

  // ——— отметки ухода ———
  careHint: { ...T.meta, fontSize: 12, lineHeight: 17, color: P.faint, marginTop: -Space.xs },
  chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm, marginBottom: Space.xs },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    height: 34,
    paddingHorizontal: Space.md,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
  },
  chipOn: { backgroundColor: P.fill, borderColor: P.fill },
  chipPressed: { backgroundColor: P.bgSoft },
  chipText: { ...T.meta, fontSize: 12.5, color: P.ink2 },
  chipTextOn: { color: P.onFill, fontFamily: FontFamily.medium },
  // Итог — тем же текстом, что уйдёт в базу: мастер видит результат, а не
  // догадывается о нём
  // ——— предпросмотр ———
  // Песочная подложка: это не поле и не действие, а показ результата.
  // Тот же приём, что в полосе фактов на карточке мастера
  preview: {
    marginTop: Space.md,
    padding: Space.md + 2,
    borderRadius: Radius.md,
    backgroundColor: P.sand,
    gap: Space.xs + 1,
  },
  previewLabel: { ...T.label, fontSize: 10.5 },
  previewTitle: { ...T.body, fontSize: 15, color: P.ink, fontFamily: FontFamily.medium },
  previewRow: { flexDirection: 'row', gap: Space.md },
  previewKey: { ...T.meta, fontSize: 12, width: 54 },
  previewValue: { ...T.meta, fontSize: 12.5, color: P.ink2, flex: 1, lineHeight: 17 },
  // Незаполненное — тише и курсивом не выделяем: это не ошибка, а «ещё нет»
  previewEmpty: { color: P.faint },
  previewNote: { ...T.meta, fontSize: 11.5, color: P.faint, lineHeight: 16, marginTop: 2 },
  error: { ...T.meta, fontSize: 12.5, color: P.danger, marginTop: Space.sm },

  actions: { flexDirection: 'row', gap: Space.sm, marginTop: Space.md },
  primaryWrap: { flex: 1 },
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
  doneText: { flex: 1, gap: 2 },
  doneTitle: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  // Высота строки задана явно: с «normal» две строки в 12,5 умещаются в 32
  // точки, и Safari на телефоне режет хвосты букв — по снимку это выглядит
  // как оборванная строка
  doneHint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  change: { ...T.meta, fontSize: 13, color: P.ink, textDecorationLine: 'underline' },
}));
