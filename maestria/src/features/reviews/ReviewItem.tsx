import { CornerDownRight, Pencil } from 'lucide-react-native';
import { useState } from 'react';
import { ActivityIndicator, Pressable, Text, View } from 'react-native';

import { FormInput } from '@/components/form';
import { PhotoGallery } from '@/components/photo-gallery';
import { Stars } from '@/components/rating';
import { ControlHeight, FontFamily, Radius, Space } from '@/constants/design';
import { replyToReview, type ReviewWithAuthor } from '@/features/reviews/reviews';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { formatPastDay } from '@/lib/dates';

// «вчера» вместо «1 сентября»: свежий отзыв так и читается свежим
const formatDay = formatPastDay;

/**
 * Отзыв клиента и ответ мастера — одним блоком.
 *
 * Разметка отзыва раньше жила двумя копиями в карточке мастера (узкая и
 * широкая раскладки) и третьей, укороченной, на главной мастера. Ответ
 * добавил бы к каждой копии ещё и форму, поэтому блок вынесен сюда целиком:
 * отзыв, ответ и правка ответа живут в одном месте.
 *
 * Кто отвечает, решает `canReply` — его считают по «это отзыв обо мне», а не
 * по экрану. Мастер, открывший свою же публичную ссылку, должен отвечать так
 * же, как из предпросмотра карточки.
 */
export function ReviewItem({
  review,
  canReply,
  onReplied,
  compact,
}: {
  review: ReviewWithAuthor;
  /** Текущий пользователь — тот самый мастер: показываем «Ответить». */
  canReply?: boolean;
  /** Ответ сохранён — родитель обновляет свой список без перезапроса. */
  onReplied?: (reviewId: string, text: string) => void;
  /** Сжатый вид для списка на главной: длинный отзыв обрезан до двух строк. */
  compact?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const reply = review.master_reply?.trim() ?? '';

  function startEditing() {
    setDraft(reply);
    setError(null);
    setEditing(true);
  }

  async function send() {
    const text = draft.trim();
    if (!text || saving) return;
    setSaving(true);
    setError(null);
    const { error: err } = await replyToReview(review.id, text);
    setSaving(false);
    if (err) {
      setError('Не удалось отправить ответ. Попробуйте ещё раз.');
      return;
    }
    setEditing(false);
    onReplied?.(review.id, text);
  }

  return (
    <View style={styles.review}>
      <View style={styles.header}>
        <Text style={styles.author}>{review.client?.full_name ?? 'Клиент'}</Text>
        <View style={styles.right}>
          <Stars value={review.rating} size={13} />
          <Text style={styles.meta}>{formatDay(review.created_at)}</Text>
        </View>
      </View>

      {review.text ? (
        // В сжатом виде отзыв обрезан — но как только мастер сел отвечать,
        // текст раскрывается целиком: отвечать на обрезанную фразу нельзя
        <Text style={styles.text} numberOfLines={compact && !editing ? 2 : undefined}>
          {review.text}
        </Text>
      ) : null}

      {compact ? null : <PhotoGallery urls={review.photo_urls} />}

      {/* ——— ответ мастера ———
          Ответ отбит слева волосяной линией: он относится к отзыву, а не
          стоит рядом с ним как второй отзыв. Рамка вокруг делала бы из него
          отдельную карточку и спорила бы с самим отзывом за внимание. */}
      {reply && !editing ? (
        <View style={styles.reply}>
          <View style={styles.replyHead}>
            <CornerDownRight size={12} color={P.faint} strokeWidth={2} />
            <Text style={styles.replyLabel}>Ответ мастера</Text>
            {review.master_reply_at ? (
              <Text style={styles.meta}>{formatDay(review.master_reply_at)}</Text>
            ) : null}
          </View>
          <Text style={styles.replyText}>{reply}</Text>
        </View>
      ) : null}

      {/* Кнопка «Ответить» намеренно тихая, не бордовая: у мастера отзывов
          несколько, и пять бордовых пятен подряд перестают значить «нажми
          сюда». Бордо появляется только в открытой форме — на «Отправить». */}
      {canReply && !editing ? (
        <Pressable
          style={styles.action}
          onPress={startEditing}
          accessibilityLabel={reply ? 'Редактировать ответ' : 'Ответить на отзыв'}
        >
          {reply ? (
            <Pencil size={12} color={P.muted} strokeWidth={2} />
          ) : (
            <CornerDownRight size={12} color={P.muted} strokeWidth={2} />
          )}
          <Text style={styles.actionText}>{reply ? 'Редактировать' : 'Ответить'}</Text>
        </Pressable>
      ) : null}

      {canReply && editing ? (
        <View style={styles.form}>
          <FormInput
            value={draft}
            onChangeText={setDraft}
            placeholder="Ваш ответ клиенту"
            multiline
            autoFocus
            style={styles.input}
          />
          {error ? <Text style={styles.error}>{error}</Text> : null}
          <View style={styles.formRow}>
            <Pressable
              style={({ pressed }) => [
                styles.send,
                pressed && styles.sendPressed,
                (!draft.trim() || saving) && styles.sendOff,
              ]}
              onPress={send}
              disabled={!draft.trim() || saving}
            >
              {saving ? (
                <ActivityIndicator color={P.onBrand} size="small" />
              ) : (
                <Text style={[styles.sendText, !draft.trim() && styles.sendTextOff]}>Отправить</Text>
              )}
            </Pressable>
            <Pressable style={styles.cancel} onPress={() => setEditing(false)} disabled={saving}>
              <Text style={styles.cancelText}>Отмена</Text>
            </Pressable>
          </View>
        </View>
      ) : null}
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  review: {
    paddingVertical: Space.md,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
    gap: Space.sm,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    gap: Space.sm,
  },
  // Звёзды и дата справа: дата уходит под звёзды, если имя длинное
  right: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    justifyContent: 'flex-end',
    gap: Space.sm,
  },
  author: { ...T.meta, color: P.ink, fontFamily: FontFamily.semibold, fontSize: 14 },
  meta: { ...T.meta, fontSize: 12, color: P.faint },
  text: { ...T.body, fontSize: 14, lineHeight: 21 },

  reply: {
    borderLeftWidth: 1,
    borderLeftColor: P.line,
    paddingLeft: Space.md,
    marginTop: Space.xs,
    gap: Space.xs,
  },
  replyHead: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  replyLabel: T.label,
  replyText: { ...T.body, fontSize: 14, lineHeight: 21 },

  action: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2, paddingVertical: Space.xs },
  actionText: { ...T.meta, fontSize: 13, fontFamily: FontFamily.medium, color: P.muted },

  form: { gap: Space.sm, marginTop: Space.xs },
  input: { minHeight: ControlHeight, textAlignVertical: 'top' },
  error: { ...T.meta, fontSize: 12.5, color: P.danger },
  formRow: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  send: {
    height: 38,
    paddingHorizontal: Space.lg,
    borderRadius: Radius.pill,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  sendPressed: { backgroundColor: P.brandPress },
  /**
   * Выключенное — заливкой линии и тихим текстом, а не прозрачностью.
   *
   * Полупрозрачная бордовая кнопка читается как «не дорисовалось», и по ней
   * жмут ещё раз. Серая заливка говорит «сюда пока нельзя» с одного взгляда.
   */
  sendOff: { backgroundColor: P.line },
  sendTextOff: { color: P.faint },
  sendText: { ...T.button, fontSize: 14, color: P.onBrand },
  cancel: { paddingVertical: Space.sm },
  cancelText: { ...T.meta, fontSize: 13, fontFamily: FontFamily.medium, color: P.muted },
}));
