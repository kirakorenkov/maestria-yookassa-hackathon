import { Stack, useFocusEffect } from 'expo-router';
import { MessageSquareText, Plus, X } from 'lucide-react-native';
import { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  Platform,
  Pressable,
  ScrollView,
  useWindowDimensions,
  Text,
  TextInput,
  View,
} from 'react-native';

import { ConfirmDialog } from '@/components/confirm-dialog';
import { EmptyState } from '@/components/empty-state';
import { useScreenFrame } from '@/components/screen-width';
import { SectionTitle } from '@/components/section-title';
import { CardsSkeleton } from '@/components/skeletons';
import { ControlHeight, FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import {
  addReplyTemplate,
  getReplyTemplates,
  removeReplyTemplate,
  TEMPLATE_SUGGESTIONS,
  type ReplyTemplate,
} from '@/features/chat/reply-templates';
import { ProfileShell } from '@/features/profile/ProfileShell';
import { makeStyles, useTheme } from '@/features/theme/theme';

/**
 * Заготовки ответов: то, что мастер пишет по двадцать раз в неделю.
 *
 * Управление вынесено на свой экран, а не спрятано в переписке: править и
 * удалять заготовки человек садится отдельно и не в разговоре с клиентом.
 * В самой переписке остаётся только ряд для подстановки.
 */
export default function MasterRepliesScreen() {
  return (
    <ProfileShell>
      <MasterRepliesBody />
    </ProfileShell>
  );
}

function MasterRepliesBody() {
  const styles = useStyles();
  const { P } = useTheme();
  const { session } = useAuth();
  useScreenFrame(styles.page);
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;

  const [items, setItems] = useState<ReplyTemplate[]>([]);
  const [loading, setLoading] = useState(true);
  const [draft, setDraft] = useState('');
  const [busy, setBusy] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [removing, setRemoving] = useState<ReplyTemplate | null>(null);

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      getReplyTemplates(session.user.id).then((rows) => {
        setItems(rows);
        setLoading(false);
      });
    }, [session]),
  );

  async function handleAdd(text: string) {
    if (!session || busy) return;
    const clean = text.trim();
    if (!clean) return;

    setBusy(true);
    setErrorMsg(null);
    const { template, error } = await addReplyTemplate(session.user.id, clean);
    setBusy(false);

    if (error || !template) {
      /* Единственная вероятная причина — не применён SQL. Говорим об этом
         прямо: «не удалось сохранить» без объяснения выглядит как поломка
         на ровном месте */
      setErrorMsg('Не удалось сохранить заготовку. Попробуйте ещё раз.');
      return;
    }

    setItems((rows) => [...rows, template]);
    setDraft('');
  }

  async function handleRemove(item: ReplyTemplate) {
    setItems((rows) => rows.filter((r) => r.id !== item.id));
    const { error } = await removeReplyTemplate(item.id);
    // Не удалилось — возвращаем на место: молча исчезнувшая и вернувшаяся
    // при следующем заходе заготовка хуже, чем не исчезнувшая
    if (error) setItems((rows) => [...rows, item]);
  }

  const unused = TEMPLATE_SUGGESTIONS.filter((s) => !items.some((i) => i.text === s));

  /**
   * Страница в своей колонке, с полями.
   *
   * Экран рисовал содержимое прямо в область рядом с колонкой разделов, без
   * полей и без предела ширины: на мониторе поле ввода и каждая заготовка
   * тянулись на 1700 точек от края до края, крупный текст терялся в пустых
   * рамках, и экран выглядел увеличенным втрое. Остальные разделы кабинета
   * стоят в колонке с полями 40 — теперь и этот.
   */
  return (
    <View style={[styles.page, wide && styles.pageWide]}>
      <Stack.Screen options={{ title: 'Заготовки ответов' }} />
      <SectionTitle
        title="Заготовки ответов"
        subtitle="Подставляются в переписке одним нажатием. Клиент видит обычное сообщение"
      />

      {/* Своя заготовка. Поле сверху, а не под списком: человек приходит
          сюда добавить, а не перечитать уже добавленное */}
      <View style={styles.addBox}>
        <TextInput
          style={styles.input}
          // Коротко: на телефоне поле в одну строку шириной с полэкрана, и
          // длинный пример ломался на две строки и обрезался
          placeholder="Своя фраза для переписки"
          placeholderTextColor={P.faint}
          value={draft}
          onChangeText={setDraft}
          multiline
          // Одна строка по умолчанию: браузер даёт многострочному полю две,
          // и поле стояло выше кнопки «Добавить» — 60 точек против 46
          numberOfLines={1}
          onSubmitEditing={() => handleAdd(draft)}
          returnKeyType="done"
          onKeyPress={(e) => {
            /* Веб: Enter добавляет, Shift+Enter — новая строка. У поля с
               несколькими строками onSubmitEditing в браузере не приходит
               вовсе, и правило приложения «Enter отправляет» тут не
               работало: заготовка добавлялась только кнопкой */
            const native = e.nativeEvent as { key?: string; shiftKey?: boolean };
            if (Platform.OS === 'web' && native.key === 'Enter' && !native.shiftKey) {
              (e as unknown as { preventDefault?: () => void }).preventDefault?.();
              void handleAdd(draft);
            }
          }}
        />
        <Pressable
          style={({ pressed }) => [
            styles.addBtn,
            (!draft.trim() || busy) && styles.disabled,
            pressed && styles.pressed,
          ]}
          onPress={() => handleAdd(draft)}
          disabled={!draft.trim() || busy}
          accessibilityRole="button"
          accessibilityLabel="Добавить заготовку"
        >
          {busy ? (
            <ActivityIndicator color={P.onFill} size="small" />
          ) : (
            <>
              <Plus size={16} color={P.onFill} strokeWidth={2.2} />
              {/* Подпись, а не голый плюс: серый квадрат с плюсом справа от
                  поля читался как неактивная кнопка неизвестно чего */}
              <Text style={styles.addText}>Добавить</Text>
            </>
          )}
        </Pressable>
      </View>

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {loading ? (
        <CardsSkeleton count={3} />
      ) : (
        <ScrollView contentContainerStyle={styles.list}>
          {items.length === 0 ? (
            <EmptyState
              icon={MessageSquareText}
              title="Заготовок пока нет"
              hint="Добавьте фразу, которую пишете чаще всего, — в переписке она встанет в строку ответа одним нажатием."
            />
          ) : (
            <>
              <Text style={styles.groupTitle}>Ваши заготовки · {items.length}</Text>
              {/* Одна группа с тонкими линиями вместо рамки у каждой строки:
                  шесть одинаковых рамок подряд читались как шесть отдельных
                  карточек, а это один список */}
              <View style={styles.group}>
            {items.map((item, index) => (
              <View key={item.id} style={[styles.row, index > 0 && styles.rowDivided]}>
                <Text style={styles.rowText}>{item.text}</Text>
                <Pressable
                  style={({ pressed }) => [styles.removeBtn, pressed && styles.pressed]}
                  onPress={() => setRemoving(item)}
                  hitSlop={8}
                  accessibilityRole="button"
                  accessibilityLabel="Удалить заготовку"
                >
                  <X size={16} color={P.faint} strokeWidth={2} />
                </Pressable>
              </View>
            ))}
              </View>
            </>
          )}

          {/* Готовые фразы — предложение, а не набор площадки: ни одна не
              появится у мастера сама, каждую он добавляет нажатием и потом
              правит как свою */}
          {unused.length > 0 ? (
            <View style={styles.suggestBlock}>
              <Text style={styles.suggestTitle}>Можно взять готовые</Text>
              {unused.map((text) => (
                <Pressable
                  key={text}
                  style={({ pressed }) => [styles.suggest, pressed && styles.pressed]}
                  onPress={() => handleAdd(text)}
                  disabled={busy}
                  accessibilityRole="button"
                  accessibilityLabel={`Добавить: ${text}`}
                >
                  <Plus size={15} color={P.brand} strokeWidth={2} />
                  <Text style={styles.suggestText}>{text}</Text>
                </Pressable>
              ))}
            </View>
          ) : null}
        </ScrollView>
      )}

      {/* Заготовку писали руками — спрашиваем, прежде чем стереть */}
      <ConfirmDialog
        visible={removing !== null}
        title="Удалить заготовку?"
        message={removing?.text}
        confirmLabel="Удалить"
        cancelLabel="Оставить"
        destructive
        onConfirm={() => {
          const item = removing;
          setRemoving(null);
          if (item) void handleRemove(item);
        }}
        onCancel={() => setRemoving(null)}
      />
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  page: { flex: 1, paddingHorizontal: Space.lg, paddingTop: Space.sm },
  // Колонка чтения, как у форм кабинета: заготовка — одна-две строки текста,
  // и строка шире 760 точек читается хуже, а не лучше
  pageWide: { paddingTop: 36, paddingHorizontal: 40, maxWidth: 760 + 80, width: '100%' },

  addBox: { flexDirection: 'row', alignItems: 'flex-end', gap: Space.sm, marginBottom: Space.lg },
  input: {
    flex: 1,
    minHeight: ControlHeight,
    maxHeight: 120,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md + 2,
    paddingVertical: Space.sm + 2,
    fontFamily: FontFamily.regular,
    fontSize: 15,
    color: P.ink,
    backgroundColor: P.surface,
  },
  addBtn: {
    height: ControlHeight,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.md,
    backgroundColor: P.fill,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: Space.xs + 2,
  },
  addText: { ...T.button, fontSize: 14.5, color: P.onFill },
  disabled: { opacity: 0.4 },
  pressed: { opacity: 0.75 },
  error: { ...T.meta, color: P.danger, marginBottom: Space.sm },

  list: { gap: Space.sm, paddingBottom: Space.xxl },
  groupTitle: { ...T.label, color: P.muted, marginBottom: Space.xs },
  group: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.surface,
    overflow: 'hidden',
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    paddingLeft: Space.lg,
    paddingRight: Space.sm,
    paddingVertical: Space.sm + 2,
  },
  rowDivided: { borderTopWidth: 1, borderTopColor: P.lineSoft },
  rowText: { ...T.body, fontSize: 15, lineHeight: 22, flex: 1, minWidth: 0, color: P.ink },
  // 36 точек, а не значок 20: hitSlop в браузере не работает, и крестик
  // рядом с длинным текстом заготовки промахивался в саму заготовку
  removeBtn: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },

  suggestBlock: { marginTop: Space.xl, gap: Space.sm },
  suggestTitle: { ...T.label, color: P.muted, marginBottom: Space.xs },
  suggest: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg,
    // Пунктир — «можно добавить», а не «уже ваше»: сплошная рамка делала
    // готовые фразы неотличимыми от своих
    borderWidth: 1,
    borderStyle: 'dashed',
    borderColor: P.line,
    borderRadius: Radius.xl,
  },
  suggestText: { ...T.meta, flex: 1, minWidth: 0, color: P.ink2, lineHeight: 20 },
}));
