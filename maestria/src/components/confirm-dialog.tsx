import { Modal, Pressable, Text, View } from 'react-native';

import { ControlHeight, Radius, Space } from '@/constants/design';
import { useLingeringContent } from '@/hooks/use-lingering-content';
import { makeStyles } from '@/features/theme/theme';

interface ConfirmDialogProps {
  visible: boolean;
  title: string;
  message?: string;
  confirmLabel: string;
  cancelLabel: string;
  /** true → кнопка подтверждения красная (необратимое действие) */
  destructive?: boolean;
  onConfirm: () => void;
  onCancel: () => void;
}

// Переиспользуемое подтверждение действия (в стиле Maestria: линии, без теней).
// На вебе Alert.alert не «куцый», а пустой: в react-native-web это
// `static alert() {}`. Поэтому единый Modal для всех платформ — см. соседние
// choice-dialog и notice-dialog.
export function ConfirmDialog({
  visible,
  title,
  message,
  confirmLabel,
  cancelLabel,
  destructive,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const styles = useStyles();

  // Пока окно гаснет, показываем то, что в нём было: экран своё состояние
  // («какой черновик стираем») обнуляет сразу — см. use-lingering-content
  const shown = useLingeringContent(visible, {
    title,
    message,
    confirmLabel,
    cancelLabel,
    destructive,
  });

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onCancel}>
      <Pressable style={styles.backdrop} onPress={onCancel}>
        {/* внутренний Pressable гасит тап, чтобы клик по карточке не закрывал её */}
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>{shown.title}</Text>
          {shown.message ? <Text style={styles.message}>{shown.message}</Text> : null}
          {/* Кнопка подтверждения стоит в разметке ПЕРВОЙ, а ряд развёрнут
              (row-reverse). Пока подписи короткие, она оказывается справа, как
              и положено главному действию. Когда подписи не влезают и ряд
              переносится, первая строка — верхняя, и главное действие уходит
              наверх, а не под отказ. */}
          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [
                styles.btn,
                styles.confirmBtn,
                shown.destructive && styles.confirmDanger,
                pressed && styles.confirmPressed,
              ]}
              onPress={onConfirm}
            >
              <Text
                style={[styles.confirmText, shown.destructive && styles.confirmTextDanger]}
                numberOfLines={1}
              >
                {shown.confirmLabel}
              </Text>
            </Pressable>
            <Pressable
              style={({ pressed }) => [styles.btn, styles.cancelBtn, pressed && styles.cancelPressed]}
              onPress={onCancel}
            >
              <Text style={styles.cancelText} numberOfLines={1}>
                {shown.cancelLabel}
              </Text>
            </Pressable>
          </View>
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
    maxWidth: 360,
    backgroundColor: P.surface,
    borderRadius: Radius.lg,
    padding: Space.xl,
    gap: Space.sm,
  },
  title: { ...T.title, fontSize: 18 },
  message: { ...T.body, fontSize: 14, lineHeight: 21, color: P.muted },
  /**
   * Ряд, умеющий стать столбцом.
   *
   * Было `flex: 1` на каждой кнопке — то есть ровно половина ширины независимо
   * от подписи. «Отправить без мерок» в 152 точки не влезало и разрывалось на
   * две строки, а короткое «Заполнить мерки» оставалось однострочным: две
   * кнопки разной внутренней высоты, обе с текстом по центру — ряд выглядел
   * перекошенным.
   *
   * Теперь ширину задаёт сама подпись (`flexBasis: 'auto'`), сжиматься кнопкам
   * запрещено, а ряд умеет переноситься. Пока пара помещается — кнопки стоят
   * рядом и растягиваются на всю ширину поровну; как только не помещается —
   * каждая занимает свою строку целиком. Ничего не надо измерять заранее.
   */
  actions: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: Space.sm, marginTop: Space.lg },
  btn: {
    flexGrow: 1,
    flexBasis: 'auto',
    flexShrink: 0,
    minHeight: ControlHeight,
    paddingHorizontal: Space.lg,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: Radius.md,
  },
  cancelBtn: {
    borderWidth: 1,
    borderColor: P.line,
  },
  cancelPressed: { backgroundColor: P.bgSoft },
  cancelText: { ...T.button, color: P.ink },
  confirmBtn: {
    backgroundColor: P.fill,
  },
  // Необратимое — обводкой красным, а не заливкой (иначе сольётся с брендом)
  confirmDanger: { backgroundColor: P.surface, borderWidth: 1, borderColor: P.danger },
  confirmPressed: { opacity: 0.85 },
  confirmText: { ...T.button, color: P.onFill },
  confirmTextDanger: { color: P.danger },
}));
