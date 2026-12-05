import { Modal, Pressable, Text, View } from 'react-native';

import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { useLingeringContent } from '@/hooks/use-lingering-content';
import { makeStyles } from '@/features/theme/theme';

export interface DialogChoice {
  /** Что человек про себя думает — от первого лица, а не название действия */
  label: string;
  /** Что произойдёт, если выбрать этот пункт */
  hint?: string;
  onPress: () => void;
}

/**
 * Окно с выбором, а не «да / отмена».
 *
 * Обычное подтверждение спрашивает «точно?» — и на него отвечают не думая:
 * кнопка одна, палец уже над ней. Вопрос «зачем вы это делаете» так не
 * проскочишь: пункты надо прочитать, чтобы выбрать.
 *
 * Но лишним трением это было бы, веди оба пункта к одному и тому же. Поэтому
 * ответы должны РАЗВОДИТЬСЯ по последствиям: одному человеку нужно исправить
 * ошибку, другому — сделать что-то другое, и мы обязаны предложить ему это
 * другое, а не молча выполнить то, о чём он попросил на автомате.
 */
export function ChoiceDialog({
  visible,
  title,
  message,
  choices,
  cancelLabel = 'Отмена',
  onCancel,
}: {
  visible: boolean;
  title: string;
  message?: string;
  choices: DialogChoice[];
  cancelLabel?: string;
  onCancel: () => void;
}) {
  const styles = useStyles();

  // Пока окно гаснет — держим прочитанное: заголовок и пункты экран стирает
  // раньше, чем окно исчезает (см. use-lingering-content)
  const shown = useLingeringContent(visible, { title, message, choices, cancelLabel });

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        {/* внутренний Pressable гасит тап, чтобы клик по карточке не закрывал её */}
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>{shown.title}</Text>
          {shown.message ? <Text style={styles.message}>{shown.message}</Text> : null}

          <View style={styles.choices}>
            {shown.choices.map((c) => (
              <Pressable
                key={c.label}
                style={({ pressed }) => [styles.choice, pressed && styles.choicePressed]}
                onPress={c.onPress}
              >
                <Text style={styles.choiceLabel}>{c.label}</Text>
                {c.hint ? <Text style={styles.choiceHint}>{c.hint}</Text> : null}
              </Pressable>
            ))}
          </View>

          {/* Отказ — тихой строкой, а не третьей кнопкой в ряд: иначе «ничего
              не делать» весит столько же, сколько осознанный выбор */}
          <Pressable style={styles.cancel} onPress={onCancel}>
            <Text style={styles.cancelText}>{shown.cancelLabel}</Text>
          </Pressable>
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
    maxWidth: 380,
    backgroundColor: P.surface,
    borderRadius: Radius.lg,
    padding: Space.xl,
    gap: Space.sm,
  },
  title: { ...T.title, fontSize: 18 },
  message: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted },

  choices: { gap: Space.sm, marginTop: Space.lg },
  // Пункты в рамке и столбиком: их читают, а не находят взглядом кнопку
  choice: {
    minHeight: ControlHeight,
    justifyContent: 'center',
    gap: 2,
    paddingVertical: Space.md - 2,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
  },
  choicePressed: { backgroundColor: P.bgSoft, borderColor: P.ink },
  choiceLabel: { ...T.meta, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.medium },
  choiceHint: { ...T.meta, fontSize: 12.5, lineHeight: 18 },

  cancel: { alignItems: 'center', paddingVertical: Space.md, marginTop: Space.xs },
  cancelText: { ...T.meta, fontSize: 14, fontFamily: FontFamily.medium, color: P.muted },
}));
