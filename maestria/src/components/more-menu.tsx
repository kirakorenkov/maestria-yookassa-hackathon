import { EllipsisVertical } from 'lucide-react-native';
import { useState } from 'react';
import { Modal, Pressable, Text } from 'react-native';

import { FontFamily, Radius, Space } from '@/constants/design';
import { stopPress } from '@/lib/press';
import { makeStyles, useTheme } from '@/features/theme/theme';

export interface MoreMenuItem {
  label: string;
  onPress: () => void;
  /** Пункт про жалобу/удаление — подпись красная */
  destructive?: boolean;
  /** Пункт виден, но нажать нельзя (например, «Жалоба уже отправлена») */
  disabled?: boolean;
}

/**
 * Три точки со списком второстепенных действий.
 *
 * Зачем отдельным меню: на карточке заказа уже тесно от кнопок, а жалоба —
 * действие редкое. Выносить её в общий ряд значит ставить рядом с «Перейти
 * в чат» кнопку, которой почти никто не воспользуется.
 *
 * Список раскрывается не выпадашкой, а окном: карточка лежит внутри
 * FlatList, и всё, что вылезает за её границы, там обрезается.
 * Вид взят у ConfirmDialog — то же окно на линиях, чтобы новых
 * визуальных приёмов в приложении не заводилось.
 *
 * Нажатие гасим, чтобы оно не дошло до карточки: она сама стала кнопкой и
 * ведёт на экран заказа. На телефоне вложенное нажатие родителю и так не
 * достаётся, а в браузере событие всплывает — открылось бы и меню, и заказ.
 */
export function MoreMenu({ items }: { items: MoreMenuItem[] }) {
  const styles = useStyles();
  const { P } = useTheme();
  const [open, setOpen] = useState(false);

  return (
    <>
      <Pressable
        style={({ pressed }) => [styles.trigger, pressed && styles.triggerPressed]}
        onPress={(e) => {
          stopPress(e);
          setOpen(true);
        }}
        accessibilityRole="button"
        accessibilityLabel="Другие действия"
        hitSlop={6}
      >
        <EllipsisVertical size={19} color={P.muted} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable style={styles.backdrop} onPress={() => setOpen(false)}>
          {/* внутренний Pressable гасит тап, чтобы клик по меню его не закрывал */}
          <Pressable style={styles.sheet} onPress={() => {}}>
            {items.map((item, i) => (
              <Pressable
                key={item.label}
                style={({ pressed }) => [
                  styles.item,
                  i > 0 && styles.itemDivided,
                  pressed && !item.disabled && styles.itemPressed,
                ]}
                disabled={item.disabled}
                onPress={() => {
                  // Сначала закрываем меню: иначе на телефоне два окна
                  // (меню и форма) пытаются открыться одновременно
                  setOpen(false);
                  item.onPress();
                }}
              >
                <Text
                  style={[
                    styles.itemText,
                    item.destructive && styles.itemDanger,
                    item.disabled && styles.itemDisabled,
                  ]}
                >
                  {item.label}
                </Text>
              </Pressable>
            ))}

            <Pressable
              style={({ pressed }) => [styles.cancel, pressed && styles.itemPressed]}
              onPress={() => setOpen(false)}
            >
              <Text style={styles.cancelText}>Отмена</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  trigger: {
    width: 34,
    height: 34,
    borderRadius: 17,
    alignItems: 'center',
    justifyContent: 'center',
  },
  triggerPressed: { backgroundColor: P.bgSoft },

  backdrop: {
    flex: 1,
    backgroundColor: 'rgba(20,18,16,0.35)',
    justifyContent: 'center',
    alignItems: 'center',
    padding: Space.xl,
  },
  sheet: {
    width: '100%',
    maxWidth: 360,
    backgroundColor: P.surface,
    borderRadius: Radius.lg,
    paddingVertical: Space.xs,
  },
  item: { paddingVertical: Space.lg, paddingHorizontal: Space.xl },
  itemDivided: { borderTopWidth: 1, borderTopColor: P.lineSoft },
  itemPressed: { backgroundColor: P.bgSoft },
  itemText: { ...T.body, fontSize: 15, color: P.ink, fontFamily: FontFamily.medium },
  itemDanger: { color: P.danger },
  itemDisabled: { color: P.faint, fontFamily: FontFamily.regular },

  cancel: {
    paddingVertical: Space.lg,
    paddingHorizontal: Space.xl,
    borderTopWidth: 1,
    borderTopColor: P.line,
    alignItems: 'center',
  },
  cancelText: { ...T.button, color: P.muted },
}));
