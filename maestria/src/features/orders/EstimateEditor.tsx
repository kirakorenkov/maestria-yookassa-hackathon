import { Plus, X } from 'lucide-react-native';
import { useRef, useState } from 'react';
import { Pressable, Text, TextInput, useWindowDimensions, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';

import { KindButton, useKindPicker } from './EstimateKindPicker';
import {
  ESTIMATE_KINDS,
  ESTIMATE_LABEL,
  replaceEstimate,
  type EstimateDraftItem,
  type EstimateItem,
} from './estimate';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { ActionButton } from '@/components/action-button';
import { humanError } from '@/lib/errors';

/**
 * Смета глазами мастера: строки «вид — уточнение — сумма» и итог.
 *
 * Отдельно цену мастер больше не вводит: итог считается по строкам. Так
 * клиент видит, из чего сложилась сумма, а мастер перестаёт бояться называть
 * настоящую цену — «дорого» превращается в разговор про ткань и работу,
 * а не про его жадность.
 */
export function EstimateEditor({
  orderId,
  items,
  currentPrice,
  onSaved,
  onCancel,
}: {
  orderId: string;
  items: EstimateItem[];
  /**
   * Цена, уже названная без сметы.
   *
   * Цену можно назвать и одной цифрой — тогда строк сметы нет, а цена в
   * заказе есть. Пустой редактор показывал при этом «Итого 0 ₽» рядом с
   * заказом на 24 000, клиент видел 24 000, мастер — ноль, и было непонятно,
   * какой цифре верить. Такую цену кладём в строку «Работа»: итог сходится,
   * а разложить её по строкам можно тут же.
   */
  currentPrice?: number | null;
  /**
   * Итог отдаём наверх: цену в заказе пересчитывает база, и экран узнал бы
   * новую сумму только со следующей загрузкой — а сказать клиенту, что цена
   * изменилась, нужно сразу.
   */
  onSaved: (total: number) => void;
  onCancel?: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [rows, setRows] = useState<EstimateDraftItem[]>(() =>
    items.length > 0
      ? items.map((i) => ({ kind: i.kind, title: i.title ?? '', amount: String(i.amount) }))
      : // Пустую смету открываем с двумя строками, которые есть почти всегда:
        // пустой список заставляет думать «а что сюда писать»
        [
          { kind: 'fabric', title: '', amount: '' },
          {
            kind: 'work',
            title: '',
            amount: currentPrice && currentPrice > 0 ? String(currentPrice) : '',
          },
        ],
  );
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  /**
   * Строка в одну линию — на мониторе, где смета стоит в колонке экрана
   * заказа шириной около 690 точек.
   *
   * Пробовали решать по ширине самой сметы (onLayout): замер приходит
   * только после первой отрисовки, и смета сначала показывалась в два
   * этажа, а потом перескакивала в одну линию. По ширине окна решение
   * известно сразу.
   */
  const { width } = useWindowDimensions();
  const oneLine = width >= WideScreen;
  /** Чей список сейчас открыт: номер строки, «new» для новой, null — ничей */
  const [openFor, setOpenFor] = useState<number | 'new' | null>(null);
  const addRef = useRef<View>(null);
  const picker = useKindPicker();

  const total = rows.reduce(
    (sum, r) => sum + (parseInt(r.amount.replace(/[^0-9]/g, ''), 10) || 0),
    0,
  );

  const setRow = (index: number, patch: Partial<EstimateDraftItem>) =>
    setRows((prev) => prev.map((r, i) => (i === index ? { ...r, ...patch } : r)));

  async function handleSave() {
    setErrorMsg(null);
    setSaving(true);
    const { error } = await replaceEstimate(orderId, rows);
    setSaving(false);
    if (error) {
      setErrorMsg(`Не удалось сохранить смету. ${humanError(error)}`);
      return;
    }
    onSaved(total);
  }

  /**
   * Вид строки — одной кнопкой со списком (макет design/EstimateEditor.dc.html).
   *
   * Раньше над каждой строкой стояли все семь видов пилюлями: строка
   * занимала три этажа, и на экран телефона не помещалось двух строк сметы.
   * Сам вид по-прежнему из списка: свободный ввод развалил бы подсчёты и
   * превратил смету в набор непохожих друг на друга слов.
   */
  const openKind = (target: number | 'new', anchor: View | null) => {
    setOpenFor(target);
    picker.open(target === 'new' ? null : rows[target].kind, anchor, (kind) => {
      if (target === 'new') setRows((prev) => [...prev, { kind, title: '', amount: '' }]);
      else setRow(target, { kind });
    });
  };

  return (
    <View style={styles.wrap}>
      <View style={styles.head}>
        <Text style={styles.label}>Смета</Text>
        <Text style={styles.headNote}>клиент увидит строками</Text>
      </View>

      {rows.map((row, index) => {
        const kindButton = (
          <KindButton
            label={ESTIMATE_LABEL[row.kind] ?? 'Другое'}
            open={openFor === index && picker.visible}
            wide={oneLine}
            onPress={(self) => openKind(index, self)}
          />
        );
        const title = (
          <TextInput
            style={[styles.titleInput, !oneLine && styles.titleInputBelow]}
            placeholder={ESTIMATE_KINDS.find((k) => k.key === row.kind)?.hint ?? 'уточнение'}
            placeholderTextColor={P.faint}
            value={row.title}
            onChangeText={(t) => setRow(index, { title: t })}
            accessibilityLabel={`Что именно: ${ESTIMATE_LABEL[row.kind] ?? ''}`}
          />
        );
        const amount = (
          <TextInput
            style={styles.amountInput}
            placeholder="₽"
            placeholderTextColor={P.faint}
            keyboardType="number-pad"
            value={row.amount}
            onChangeText={(t) => setRow(index, { amount: t })}
            accessibilityLabel="Сумма, рублей"
          />
        );
        const remove = (
          <Pressable
            onPress={() => setRows((prev) => prev.filter((_, i) => i !== index))}
            hitSlop={8}
            style={styles.remove}
            accessibilityRole="button"
            accessibilityLabel="Убрать строку"
          >
            <X size={15} color={P.faint} strokeWidth={2} />
          </Pressable>
        );

        // На мониторе — одна линия, как в настоящей смете. На телефоне —
        // два этажа: вид и сумма, под ними описание во всю ширину
        return oneLine ? (
          <View key={index} style={[styles.row, styles.rowLine]}>
            {kindButton}
            {title}
            {amount}
            {remove}
          </View>
        ) : (
          <View key={index} style={styles.row}>
            <View style={styles.rowTop}>
              {kindButton}
              <View style={styles.spacer} />
              {amount}
              {remove}
            </View>
            {title}
          </View>
        );
      })}

      {/* Новая строка сразу спрашивает, что это: раньше она появлялась как
          «Другое», и вид приходилось перевыбирать в каждой */}
      <Pressable
        ref={addRef}
        style={({ pressed }) => [styles.addBtn, pressed && styles.addPressed]}
        onPress={() => openKind('new', addRef.current)}
        accessibilityRole="button"
      >
        <Plus size={16} color={P.ink} strokeWidth={2} />
        <Text style={styles.addText}>Добавить строку</Text>
      </Pressable>

      <View style={styles.totalRow}>
        <Text style={styles.totalLabel}>Итого</Text>
        <Text style={styles.totalValue}>{total.toLocaleString('ru-RU')} ₽</Text>
      </View>

      <Text style={styles.note}>
        Клиент увидит смету целиком и сможет принять или отклонить цену. Правка сметы после
        согласия снова потребует согласия — это честно по отношению к нему.
      </Text>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      <View style={styles.actions}>
        <ActionButton
          label="Отправить смету"
          busyLabel="Сохраняем…"
          onPress={handleSave}
          busy={saving}
          disabled={total === 0}
          disabledNote="Добавьте хотя бы одну строку — пустую смету отправлять нечего"
          style={styles.saveWrap}
        />
        {onCancel ? (
          <Pressable style={styles.cancelBtn} onPress={onCancel}>
            <Text style={styles.cancelText}>Отмена</Text>
          </Pressable>
        ) : null}
      </View>

      {picker.element}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: {
    gap: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    padding: Space.md,
  },
  label: T.label,

  head: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'baseline' },
  headNote: { ...T.meta, fontSize: 12.5 },

  row: { paddingVertical: Space.sm + 2, borderBottomWidth: 1, borderBottomColor: P.lineSoft },
  rowLine: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  rowTop: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
  spacer: { flex: 1 },
  titleInput: {
    flex: 1,
    minWidth: 0,
    height: ControlHeight - 10,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
  },
  // Под видом и суммой на телефоне — описание во всю ширину
  titleInputBelow: { flex: 0, marginTop: Space.xs },
  amountInput: {
    width: 92,
    height: ControlHeight - 10,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
    fontFamily: FontFamily.medium,
    fontSize: 16,
    color: P.ink,
    textAlign: 'right',
    fontVariant: T.number.fontVariant,
  },
  // Крестик «убрать строку» — квадрат 36 точек, а не значок 19: hitSlop
  // в браузере не работает, и попасть в крестик было трудно
  remove: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  addBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    alignSelf: 'flex-start',
    minHeight: 40,
    paddingRight: Space.sm,
  },
  addPressed: { opacity: 0.6 },
  addText: { ...T.body, fontSize: 14, color: P.ink, fontFamily: FontFamily.medium },

  totalRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    borderTopWidth: 1,
    borderTopColor: P.line,
    paddingTop: Space.sm,
  },
  totalLabel: { ...T.meta, color: P.ink, fontFamily: FontFamily.semibold },
  totalValue: { ...T.price, fontSize: 17 },

  note: { ...T.meta, fontSize: 12, lineHeight: 17 },
  error: { ...T.meta, color: P.danger },

  actions: { flexDirection: 'row', gap: Space.sm },
  saveWrap: { flex: 1 },
  saveBtn: {
    flex: 1,
    height: ControlHeight - 6,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  saveText: { ...T.button, fontSize: 14, color: P.onBrand },
  cancelBtn: {
    height: ControlHeight - 6,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cancelText: { ...T.button, fontSize: 14, color: P.ink },
  disabled: { opacity: 0.5 },
}));
