import { useEffect, useState } from 'react';
import { Modal, Platform, Pressable, ScrollView, Text, TextInput, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { ActionButton } from '@/components/action-button';

import { formatPriceDelta, PRICE_REASONS, type PriceReason } from './price-changes';

/**
 * «Почему цена изменилась» — окно, которое мастер видит перед отправкой.
 *
 * Появляется не всегда, и это главное правило: когда мастер называет цену
 * впервые, объяснять нечего — он просто посчитал. Спрашиваем только когда
 * сумма меняется у заказа, по которому клиент уже соглашался: именно этот
 * случай он и переживает как «мы так не договаривались».
 *
 * Сверху — что происходит с деньгами: было, стало и разница. Человек должен
 * увидеть цифру, которую сейчас отправит, а не вспоминать, что он там ввёл
 * на прошлом экране: отправляют её один раз, а живёт она до конца заказа.
 *
 * Причина обязательна, пояснение — нет. Обязательное поле для слов
 * превратилось бы в «.» и «см. чат»: человек, которому нечего добавить,
 * всё равно должен нажать «дальше».
 */
export function PriceReasonDialog({
  visible,
  oldPrice,
  newPrice,
  busy,
  onCancel,
  onSubmit,
}: {
  visible: boolean;
  oldPrice: number | null;
  newPrice: number;
  busy?: boolean;
  onCancel: () => void;
  onSubmit: (reason: PriceReason, comment: string) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [reason, setReason] = useState<PriceReason | null>(null);
  const [comment, setComment] = useState('');

  // Каждое открытие — чистое окно: иначе в следующем изменении окажется
  // причина от предыдущего, а она почти наверняка другая
  useEffect(() => {
    if (visible) {
      setReason(null);
      setComment('');
    }
  }, [visible]);

  const cheaper = oldPrice != null && newPrice < oldPrice;
  const delta = formatPriceDelta(oldPrice, newPrice);

  function submit() {
    if (!reason || busy) return;
    onSubmit(reason, comment);
  }

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        {/* внутренний Pressable гасит тап, чтобы клик по окну не закрывал его */}
        <Pressable style={styles.card} onPress={() => {}}>
          <ScrollView contentContainerStyle={styles.body} keyboardShouldPersistTaps="handled">
            <Text style={styles.title}>Почему цена изменилась?</Text>
            <Text style={styles.subtitle}>
              Клиент уже соглашался на прежнюю сумму — он увидит ваш ответ рядом с новой ценой.
            </Text>

            {/* Деньги — крупно и в одну строку: было, стрелка, стало.
                Разница подписью под ними, а не рядом: рядом она спорит с
                самой суммой за внимание */}
            <View style={styles.money}>
              <View style={styles.moneyRow}>
                {oldPrice != null ? (
                  <>
                    <Text style={styles.old}>{oldPrice.toLocaleString('ru-RU')} ₽</Text>
                    <Text style={styles.arrow}>→</Text>
                  </>
                ) : null}
                <Text style={styles.new}>{newPrice.toLocaleString('ru-RU')} ₽</Text>
              </View>
              {delta ? (
                <Text style={[styles.delta, cheaper && styles.deltaDown]}>{delta}</Text>
              ) : null}
            </View>

            <Text style={styles.label}>Причина</Text>
            <View style={styles.reasons}>
              {PRICE_REASONS.map((item) => {
                const active = reason === item.key;
                return (
                  <Pressable
                    key={item.key}
                    style={({ pressed }) => [
                      styles.reason,
                      active && styles.reasonOn,
                      pressed && styles.reasonPressed,
                    ]}
                    onPress={() => setReason(item.key)}
                    accessibilityRole="radio"
                    accessibilityState={{ selected: active }}
                  >
                    <View style={[styles.radio, active && styles.radioOn]}>
                      {active ? <View style={styles.radioDot} /> : null}
                    </View>
                    <View style={styles.reasonText}>
                      <Text style={[styles.reasonLabel, active && styles.reasonLabelOn]}>
                        {item.label}
                      </Text>
                      {/* Пояснение — только у выбранной причины.
                          Со всеми шестью сразу список занимал два экрана
                          прокрутки: мастер листал стену текста, чтобы найти
                          одну строку. Названия хватает, чтобы выбрать;
                          подсказка нужна ровно в тот момент, когда человек
                          проверяет себя — «то ли я нажал» */}
                      {active ? <Text style={styles.reasonHint}>{item.hint}</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>

            <Text style={styles.label}>Пояснение — если есть что добавить</Text>
            <TextInput
              style={styles.input}
              placeholder="Например: ткань такого состава нашлась только в другом магазине"
              placeholderTextColor={P.faint}
              value={comment}
              onChangeText={(t) => setComment(t.slice(0, 300))}
              multiline
              onKeyPress={(e) => {
                // Веб: Enter отправляет, Shift+Enter — новая строка (как везде у нас)
                const native = e.nativeEvent as { key?: string; shiftKey?: boolean };
                if (Platform.OS === 'web' && native.key === 'Enter' && !native.shiftKey) {
                  (e as unknown as { preventDefault?: () => void }).preventDefault?.();
                  submit();
                }
              }}
            />

            <ActionButton
              label="Отправить клиенту"
              busyLabel="Отправляем…"
              onPress={submit}
              busy={busy}
              disabled={!reason}
              disabledNote="Выберите причину — клиент увидит её рядом с новой ценой"
              style={styles.sendWrap}
            />

            <Pressable style={styles.cancel} onPress={onCancel} disabled={busy}>
              <Text style={styles.cancelText}>Не менять цену</Text>
            </Pressable>
          </ScrollView>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20,18,16,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Space.xl,
  },
  card: {
    width: '100%',
    maxWidth: 420,
    maxHeight: '88%',
    backgroundColor: P.surface,
    borderRadius: Radius.lg,
  },
  body: { padding: Space.xl, gap: Space.sm },

  title: { ...T.h2, fontSize: 19 },
  subtitle: { ...T.meta, lineHeight: 18, marginTop: -Space.xs },
  label: { ...T.label, marginTop: Space.md },

  // ——— было / стало ———
  money: {
    marginTop: Space.md,
    padding: Space.md + 2,
    borderRadius: Radius.md,
    backgroundColor: P.sand,
    gap: 2,
  },
  moneyRow: { flexDirection: 'row', alignItems: 'baseline', gap: Space.sm },
  // Прежняя сумма зачёркнута и тише: она уже в прошлом, но должна быть видна —
  // именно на неё человек соглашался
  old: { ...T.number, fontSize: 15, color: P.muted, textDecorationLine: 'line-through' },
  arrow: { ...T.meta, fontSize: 14, color: P.faint },
  new: { ...T.number, fontSize: 22, color: P.ink },
  // Рост — чернильным, а не красным: подорожание это факт, а не ошибка.
  // Красный здесь читался бы как «что-то не так с заказом»
  delta: { ...T.meta, fontSize: 12.5, color: P.muted },
  deltaDown: { color: P.success },

  // ——— причины ———
  reasons: { gap: Space.xs + 2 },
  reason: {
    flexDirection: 'row',
    gap: Space.md,
    paddingVertical: Space.sm + 3,
    paddingHorizontal: Space.lg - 2,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  reasonOn: { borderColor: P.ink, backgroundColor: P.bgSoft },
  reasonPressed: { backgroundColor: P.bgSoft },
  radio: {
    width: 18,
    height: 18,
    borderRadius: 9,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 1,
  },
  radioOn: { borderColor: P.ink },
  radioDot: { width: 8, height: 8, borderRadius: 4, backgroundColor: P.ink },
  reasonText: { flex: 1, gap: 1 },
  reasonLabel: { ...T.body, fontSize: 14.5, lineHeight: 19 },
  reasonLabelOn: { color: P.ink, fontFamily: FontFamily.medium },
  reasonHint: { ...T.meta, fontSize: 12, color: P.faint, lineHeight: 16 },

  input: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    padding: Space.lg - 2,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
    minHeight: 72,
    textAlignVertical: 'top',
  },

  sendWrap: { marginTop: Space.lg },
  send: {
    marginTop: Space.lg,
    height: ControlHeight,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendPressed: { backgroundColor: P.brandPress },
  sendText: { ...T.button, color: P.onBrand },
  disabled: { opacity: 0.4 },

  cancel: { paddingVertical: Space.md, alignItems: 'center' },
  cancelText: { ...T.button, color: P.muted },
}));
