import { useCallback, useState } from 'react';
import { Modal, Pressable, Text, View } from 'react-native';

import { ControlHeight, Radius, Space } from '@/constants/design';
import { useLingeringContent } from '@/hooks/use-lingering-content';
import { makeStyles } from '@/features/theme/theme';

/**
 * Сообщение без выбора: «вот что случилось», одна кнопка «понятно».
 *
 * Существует потому, что `Alert.alert` на вебе — пустая функция. Не «куцая»,
 * как сказано у ConfirmDialog, а буквально `static alert() {}` в
 * react-native-web: вызов молча ничего не делает. На телефоне окно всплывает,
 * в браузере на его месте тишина — и человек видит кнопку, которая «не
 * работает», хотя ему пытались объяснить, чего не хватает.
 *
 * Поэтому — тот же Modal на всех платформах, как у ConfirmDialog и
 * ChoiceDialog.
 */

export interface Notice {
  title: string;
  message?: string;
}

export function NoticeDialog({
  notice,
  closeLabel = 'Понятно',
  onClose,
}: {
  /** null — окна нет; объект — показываем его */
  notice: Notice | null;
  closeLabel?: string;
  onClose: () => void;
}) {
  const styles = useStyles();

  // Пока окно гаснет, оно ещё видно, а `notice` экран уже обнулил: без этого
  // последние 250 мс на экране висела пустая карточка — см. use-lingering-content
  const shown = useLingeringContent(!!notice, notice);

  return (
    <Modal visible={!!notice} transparent animationType="fade" onRequestClose={onClose}>
      <Pressable style={styles.backdrop} onPress={onClose}>
        {/* внутренний Pressable гасит тап, чтобы клик по карточке не закрывал её */}
        <Pressable style={styles.card} onPress={() => {}}>
          <Text style={styles.title}>{shown?.title}</Text>
          {shown?.message ? <Text style={styles.message}>{shown.message}</Text> : null}

          <View style={styles.actions}>
            <Pressable
              style={({ pressed }) => [styles.btn, pressed && styles.btnPressed]}
              onPress={onClose}
            >
              <Text style={styles.btnText} numberOfLines={1}>
                {closeLabel}
              </Text>
            </Pressable>
          </View>
        </Pressable>
      </Pressable>
    </Modal>
  );
}

/**
 * Императивная обёртка над NoticeDialog.
 *
 * Нужна затем, что сообщения об ошибке рождаются посреди `async`-обработчика,
 * а не в разметке: «не удалось загрузить» становится известно после ответа
 * сервера. Хук возвращает `show` с той же сигнатурой, что у `Alert.alert`,
 * поэтому строки вида `return show('Ошибка', e.message)` читаются как прежде.
 */
export function useNotice() {
  const [notice, setNotice] = useState<Notice | null>(null);

  const show = useCallback((title: string, message?: string) => {
    setNotice({ title, message });
  }, []);

  const hide = useCallback(() => setNotice(null), []);

  return { notice, show, hide };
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
  // Кнопка одна, но ряд тот же, что у ConfirmDialog: окна стоят рядом в одном
  // потоке, и низ у них должен совпадать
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
    backgroundColor: P.fill,
  },
  btnPressed: { opacity: 0.85 },
  btnText: { ...T.button, color: P.onFill },
}));
