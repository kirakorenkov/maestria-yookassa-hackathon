import {
  Check,
  CheckCheck,
  CornerUpLeft,
  EyeOff,
  Image as ImageIcon,
  Paperclip,
  Pencil,
  Plus,
  Trash2,
  X,
} from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native';

import { AttachmentList } from '@/components/attachment-list';
import { PhotoGallery } from '@/components/photo-gallery';
import { ChatSkeleton } from '@/components/skeletons';
import { FontFamily, Radius, Space } from '@/constants/design';
import { type OrderAttachment } from '@/features/orders/types';
import { formatPast } from '@/lib/dates';
import { MAX_FILE_SIZE, pickDocument } from '@/lib/file-picker';
import { pickImageBase64 } from '@/lib/image-picker';
import { resolveSupportFileUrl, uploadFile, uploadPrivateImage } from '@/lib/storage';

import {
  deleteSupportMessage,
  editSupportMessage,
  getSupportMessages,
  hideSupportMessage,
  markSupportRead,
  sendSupportMessage,
  SUPPORT_BUCKET,
  toggleSupportReaction,
  type SupportMessage,
} from './support';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { isCoarsePointer, webHit } from '@/lib/press';
import { humanError } from '@/lib/errors';

interface SupportThreadProps {
  /** Чей канал открыт */
  userId: string;
  /** Кто пишет: сам человек или модератор */
  senderId: string;
  /** true — пишем от имени площадки, false — от своего */
  asModeration: boolean;
  /** Высота ленты сообщений: в окне панели она ограничена, на экране — нет */
  maxHeight?: number;
  /** Позвать после отправки: снаружи надо обновить счётчик и уведомить вторую сторону */
  onSent?: (body: string) => void;
}

/**
 * Реакция одна — лайк.
 *
 * Набор смайликов здесь ни к чему: это переписка с поддержкой, а не лента.
 * Одна реакция значит ровно «увидел, согласен» и не требует выбирать оттенок
 * чувства к ответу службы поддержки.
 */
const REACTIONS = ['❤️'];

// На вебе двойное нажатие выделяет слово синим. Гасим выделение там, где
// нажатие — это жест, а не работа с текстом.
const noSelect = Platform.OS === 'web' ? ({ userSelect: 'none' } as object) : null;

/** Убрать синюю подсветку, которую браузер ставит по двойному нажатию */
function clearSelection() {
  if (Platform.OS === 'web' && typeof window !== 'undefined') {
    window.getSelection()?.removeAllRanges();
  }
}

/** Короткая подпись сообщения — для цитаты и меню */
function shortText(m: SupportMessage): string {
  if (m.body) return m.body;
  if (m.photo_urls?.length) return 'Фото';
  if (m.attachments?.length) return 'Файл';
  return 'Сообщение';
}

/**
 * Переписка с поддержкой. Одна на обе стороны.
 *
 * Кто «свой», решает asModeration: в панели свои — сообщения площадки,
 * у человека — его собственные. Всё остальное совпадает, поэтому держать
 * два похожих экрана незачем.
 *
 * Действия над сообщением — те же, что в чате по заказу: ответ цитатой,
 * правка своего, удаление у себя и у всех, реакция двойным нажатием.
 * Разговор с площадкой не должен вести себя иначе, чем разговор с мастером.
 */
export function SupportThread({
  userId,
  senderId,
  asModeration,
  maxHeight,
  onSent,
}: SupportThreadProps) {
  const styles = useStyles();
  const { P } = useTheme();
  const keyboard = useKeyboardInset();
  const [messages, setMessages] = useState<SupportMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  // Уже загруженные, но ещё не отправленные вложения
  const [photos, setPhotos] = useState<{ path: string; preview: string }[]>([]);
  const [files, setFiles] = useState<OrderAttachment[]>([]);
  const [uploading, setUploading] = useState(false);
  const [showAttach, setShowAttach] = useState(false); // меню «Фото / Файл»

  // Действия над сообщением
  const [activeMsg, setActiveMsg] = useState<SupportMessage | null>(null);
  const [replyTo, setReplyTo] = useState<SupportMessage | null>(null);
  const [editing, setEditing] = useState<SupportMessage | null>(null);
  const lastTap = useRef<Record<string, number>>({});
  const reactGuard = useRef<Record<string, number>>({});

  const load = useCallback(() => {
    getSupportMessages(userId).then((data) => {
      setMessages(data);
      setLoading(false);
    });
    // Входящие сразу считаем прочитанными: переписка открыта на экране
    markSupportRead(userId);
  }, [userId]);

  useEffect(() => load(), [load]);

  // Скрытые «только у меня» и правда не показываем
  const visible = messages.filter((m) => !(m.hidden_for ?? []).includes(senderId));

  // ——— вложения ———
  // Файлы кладём в папку ВЛАДЕЛЬЦА КАНАЛА, а не отправителя: ответ площадки
  // иначе попал бы в папку модератора, куда человеку хода нет
  async function handleAddPhoto() {
    if (uploading) return;
    setErrorMsg(null);

    const image = await pickImageBase64();
    if (!image) return;

    setUploading(true);
    const path = `${userId}/${Date.now()}.${image.ext}`;
    const { path: saved, error } = await uploadPrivateImage(
      SUPPORT_BUCKET,
      path,
      image.base64,
      image.ext,
    );
    setUploading(false);

    if (error || !saved) {
      setErrorMsg(`Не удалось загрузить фото: ${error?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    const mime = image.ext === 'jpg' ? 'jpeg' : image.ext;
    setPhotos((prev) => [...prev, { path: saved, preview: `data:image/${mime};base64,${image.base64}` }]);
  }

  async function handleAddFile() {
    if (uploading) return;
    setErrorMsg(null);

    const picked = await pickDocument();
    if (!picked) return;
    if (picked === 'too-big') {
      setErrorMsg(`Файл больше ${Math.round(MAX_FILE_SIZE / 1024 / 1024)} МБ`);
      return;
    }

    setUploading(true);
    // Имя в пути чистим до безопасных символов, исходное храним рядом
    const safe = picked.name.replace(/[^a-zA-Z0-9._-]/g, '_');
    const path = `${userId}/${Date.now()}_${safe}`;
    const { error } = await uploadFile(SUPPORT_BUCKET, path, picked.data, picked.mime);
    setUploading(false);

    if (error) {
      setErrorMsg(`Не удалось загрузить файл. ${humanError(error)}`);
      return;
    }
    setFiles((prev) => [...prev, { name: picked.name, url: path }]);
  }

  // ——— отправка и правка ———
  async function handleSend() {
    const body = text.trim();

    // Правка своего сообщения идёт тем же полем ввода, что и отправка
    if (editing) {
      if (!body) return;
      setSending(true);
      const { error } = await editSupportMessage(editing.id, body);
      setSending(false);
      if (error) {
        setErrorMsg(`Не удалось изменить. ${humanError(error)}`);
        return;
      }
      setEditing(null);
      setText('');
      load();
      return;
    }

    const hasAttachments = photos.length > 0 || files.length > 0;
    if ((!body && !hasAttachments) || sending || uploading) return;
    setErrorMsg(null);
    setSending(true);

    const { error } = await sendSupportMessage({
      userId,
      senderId,
      body,
      fromModeration: asModeration,
      photoPaths: photos.map((p) => p.path),
      attachments: files,
      replyTo: replyTo?.id ?? null,
    });
    setSending(false);

    if (error) {
      setErrorMsg(`Не удалось отправить. ${humanError(error)}`);
      return;
    }
    setText('');
    setPhotos([]);
    setFiles([]);
    setReplyTo(null);
    load();
    onSent?.(body || (photos.length ? 'Фото' : 'Файл'));
  }

  // ——— действия над сообщением ———
  /**
   * Реакция ставится сразу на экране, а в базу уходит следом.
   *
   * Раньше здесь перезагружалась вся переписка, и сердце появлялось через
   * заметную паузу — казалось, что нажатие не сработало, человек жал ещё раз
   * и снимал только что поставленную реакцию. Ответ базы не ждём: она всё
   * равно вернёт то же самое.
   */
  function toggleLocal(reactions: Record<string, string[]>, emoji: string) {
    const ids = reactions?.[emoji] ?? [];
    const next = ids.includes(senderId) ? ids.filter((id) => id !== senderId) : [...ids, senderId];
    const out = { ...(reactions ?? {}) };
    if (next.length === 0) delete out[emoji];
    else out[emoji] = next;
    return out;
  }

  async function handleReaction(m: SupportMessage, emoji: string) {
    // Защита от двойного срабатывания: тап и «нажатие» на вебе приходят
    // парой, и реакция ставилась и тут же снималась
    const key = m.id + emoji;
    const now = Date.now();
    if (now - (reactGuard.current[key] ?? 0) < 600) return;
    reactGuard.current[key] = now;

    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, reactions: toggleLocal(x.reactions, emoji) } : x)),
    );
    await toggleSupportReaction(m.id, emoji);
  }

  async function handleHide() {
    if (!activeMsg) return;
    const id = activeMsg.id;
    setActiveMsg(null);
    await hideSupportMessage(id);
    load();
  }

  async function handleDelete() {
    if (!activeMsg) return;
    const id = activeMsg.id;
    setActiveMsg(null);
    await deleteSupportMessage(id);
    load();
  }

  // Отправлять можно и одно вложение без текста — как в обычном чате
  const canSend = editing ? !!text.trim() : !!text.trim() || photos.length > 0 || files.length > 0;

  return (
    <View style={styles.wrap}>
      {/* Заготовка переписки: та же, что в чате по заказу, — разговор с
          площадкой не должен грузиться иначе, чем разговор с мастером */}
      {loading ? (
        <ChatSkeleton count={4} />
      ) : visible.length === 0 ? (
        <Text style={styles.empty}>
          {asModeration
            ? 'Переписки ещё не было. Первое сообщение придёт человеку в уведомления.'
            : 'Напишите нам, если что-то пошло не так с заказом или мастером. Отвечаем не сразу, но читаем всё.'}
        </Text>
      ) : (
        <ScrollView style={maxHeight ? { maxHeight } : styles.grow} contentContainerStyle={styles.listInner}>
          {visible.map((m) => {
            const mine = m.from_moderation === asModeration;
            const reactions = Object.entries(m.reactions ?? {}).filter(([, ids]) => ids.length > 0);
            const quoted = m.reply_to ? messages.find((x) => x.id === m.reply_to) : undefined;

            if (m.deleted_at) {
              return (
                <View key={m.id} style={[styles.bubbleWrap, mine && styles.bubbleWrapMine]}>
                  <View style={[styles.bubble, styles.bubbleDeleted]}>
                    <Text style={styles.deletedText}>Сообщение удалено</Text>
                  </View>
                </View>
              );
            }

            return (
              <View key={m.id} style={[styles.bubbleWrap, mine && styles.bubbleWrapMine]}>
                <Pressable
                  onPress={() => {
                    // двойное нажатие по сообщению → ❤️, как в чате
                    const now = Date.now();
                    if (now - (lastTap.current[m.id] ?? 0) < 300) {
                      lastTap.current[m.id] = 0;
                      // Браузер к этому моменту уже выделил слово синим — снимаем.
                      // Текст при этом остаётся выделяемым обычным способом:
                      // из переписки с поддержкой копируют номера заказов.
                      clearSelection();
                      handleReaction(m, '❤️');
                    } else {
                      lastTap.current[m.id] = now;
                    }
                  }}
                  onLongPress={
                    Platform.OS === 'web' && !isCoarsePointer()
                      ? undefined
                      : () => setActiveMsg(m)
                  }
                  delayLongPress={300}
                  ref={(node) => {
                    // на вебе меню открывается правой кнопкой
                    if (Platform.OS === 'web' && node) {
                      (node as unknown as HTMLElement).oncontextmenu = (e: Event) => {
                        e.preventDefault();
                        setActiveMsg(m);
                      };
                    }
                  }}
                  style={[styles.bubble, mine && styles.bubbleMine]}
                >
                  <Text style={[styles.author, mine && styles.authorMine]}>
                    {m.from_moderation ? 'Поддержка' : 'Вы'}
                  </Text>

                  {quoted ? (
                    <View style={[styles.quote, mine && styles.quoteMine]}>
                      <Text style={[styles.quoteText, mine && styles.quoteTextMine]} numberOfLines={2}>
                        {shortText(quoted)}
                      </Text>
                    </View>
                  ) : null}

                  {m.body ? (
                    <Text style={[styles.body, mine && styles.bodyMine]}>{m.body}</Text>
                  ) : null}
                  <PhotoGallery urls={m.photos ?? []} />
                  <AttachmentList
                    attachments={m.attachments ?? []}
                    onDark={mine}
                    resolveUrl={resolveSupportFileUrl}
                  />

                  <View style={styles.metaRow}>
                    <Text style={[styles.when, mine && styles.whenMine]}>
                      {formatPast(m.created_at)}
                      {m.edited_at ? ' · изменено' : ''}
                    </Text>
                    {/* Галочки только на своих: чужое «прочитано» человеку не нужно */}
                    {mine ? (
                      m.read_at ? (
                        <CheckCheck size={14} color={P.onBubble} strokeWidth={2.2} />
                      ) : (
                        <Check size={14} color={P.onBubbleSoft} strokeWidth={2.2} />
                      )
                    ) : null}
                  </View>
                </Pressable>

                {reactions.length > 0 ? (
                  <View style={styles.reactionRow}>
                    {reactions.map(([emoji, ids]) => (
                      <Pressable
                        key={emoji}
                        onPress={() => {
                          clearSelection();
                          handleReaction(m, emoji);
                        }}
                        style={[
                          styles.reactionChip,
                          ids.includes(senderId) && styles.reactionChipMine,
                          noSelect,
                        ]}
                      >
                        <Text style={styles.reactionText}>
                          {emoji} {ids.length}
                        </Text>
                      </Pressable>
                    ))}
                  </View>
                ) : null}
              </View>
            );
          })}
        </ScrollView>
      )}

      {/* Меню действий над сообщением */}
      {activeMsg ? (
        <>
          <Pressable style={styles.menuBackdrop} onPress={() => setActiveMsg(null)} />
          <View style={styles.menu}>
            {/* Реакции первой строкой: двойное нажатие срабатывает не всегда
                (особенно мышью), и надёжный способ должен быть виден глазами */}
            <View style={styles.emojiRow}>
              {REACTIONS.map((emoji) => {
                const picked = (activeMsg.reactions?.[emoji] ?? []).includes(senderId);
                return (
                  <Pressable
                    key={emoji}
                    style={({ pressed }) => [
                      styles.emojiBtn,
                      picked && styles.emojiBtnPicked,
                      pressed && styles.emojiBtnPressed,
                      noSelect,
                    ]}
                    onPress={() => {
                      clearSelection();
                      handleReaction(activeMsg, emoji);
                      setActiveMsg(null);
                    }}
                  >
                    <Text style={styles.emoji}>{emoji}</Text>
                  </Pressable>
                );
              })}
            </View>
            <View style={styles.menuDivider} />

            <Pressable
              style={styles.menuItem}
              onPress={() => {
                setReplyTo(activeMsg);
                setActiveMsg(null);
              }}
            >
              <CornerUpLeft size={19} color={P.ink} />
              <Text style={styles.menuItemText}>Ответить</Text>
            </Pressable>

            {activeMsg.sender_id === senderId && activeMsg.body ? (
              <Pressable
                style={styles.menuItem}
                onPress={() => {
                  setEditing(activeMsg);
                  setText(activeMsg.body);
                  setActiveMsg(null);
                }}
              >
                <Pencil size={19} color={P.ink} />
                <Text style={styles.menuItemText}>Редактировать</Text>
              </Pressable>
            ) : null}

            <Pressable style={styles.menuItem} onPress={handleHide}>
              <EyeOff size={19} color={P.ink} />
              <Text style={styles.menuItemText}>Удалить только у меня</Text>
            </Pressable>

            {activeMsg.sender_id === senderId ? (
              <Pressable style={styles.menuItem} onPress={handleDelete}>
                <Trash2 size={19} color={P.danger} />
                <Text style={[styles.menuItemText, styles.menuItemDanger]}>Удалить у всех</Text>
              </Pressable>
            ) : null}
          </View>
        </>
      ) : null}

      {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

      {/* Ответ или правка — полоска над полем ввода, как в чате */}
      {replyTo || editing ? (
        <View style={styles.bar}>
          <View style={styles.barBody}>
            <Text style={styles.barTitle}>{editing ? 'Редактирование' : 'Ответ'}</Text>
            <Text style={styles.barText} numberOfLines={1}>
              {shortText((editing ?? replyTo) as SupportMessage)}
            </Text>
          </View>
          <Pressable
            onPress={() => {
              if (editing) setText('');
              setReplyTo(null);
              setEditing(null);
            }}
            hitSlop={8}
            style={webHit(8)}
          >
            <X size={18} color={P.faint} />
          </Pressable>
        </View>
      ) : null}

      {/* Что уже приложено к неотправленному сообщению */}
      {photos.length > 0 || files.length > 0 ? (
        <View style={styles.pending}>
          {photos.map((p) => (
            <View key={p.path} style={styles.chip}>
              <ImageIcon size={13} color={P.muted} strokeWidth={1.9} />
              <Text style={styles.chipText} numberOfLines={1}>
                Фото
              </Text>
              <Pressable
                onPress={() => setPhotos((prev) => prev.filter((x) => x.path !== p.path))}
                hitSlop={6}
                style={webHit(6)}
              >
                <X size={13} color={P.muted} strokeWidth={2.2} />
              </Pressable>
            </View>
          ))}
          {files.map((f) => (
            <View key={f.url} style={styles.chip}>
              <Paperclip size={13} color={P.muted} strokeWidth={1.9} />
              <Text style={styles.chipText} numberOfLines={1}>
                {f.name}
              </Text>
              <Pressable
                onPress={() => setFiles((prev) => prev.filter((x) => x.url !== f.url))}
                hitSlop={6}
                style={webHit(6)}
              >
                <X size={13} color={P.muted} strokeWidth={2.2} />
              </Pressable>
            </View>
          ))}
        </View>
      ) : null}

      {/* Меню вложений — одной кнопкой, как в чате по заказу */}
      {showAttach ? (
        <>
          <Pressable style={styles.menuBackdrop} onPress={() => setShowAttach(false)} />
          <View style={styles.attachMenu}>
            <Pressable
              style={styles.menuItem}
              onPress={() => {
                setShowAttach(false);
                handleAddPhoto();
              }}
            >
              <ImageIcon size={20} color={P.ink} strokeWidth={2} />
              <Text style={styles.menuItemText}>Фото</Text>
            </Pressable>
            <View style={styles.menuDivider} />
            <Pressable
              style={styles.menuItem}
              onPress={() => {
                setShowAttach(false);
                handleAddFile();
              }}
            >
              <Paperclip size={20} color={P.ink} strokeWidth={2} />
              <Text style={styles.menuItemText}>Файл</Text>
            </Pressable>
          </View>
        </>
      ) : null}

      {/* Та же поправка на клавиатуру, что в переписке по заказу: в браузере
          на телефоне она накрывает строку ответа, и человек пишет вслепую */}
      <View style={[styles.inputRow, keyboard > 0 && { marginBottom: keyboard }]}>
        <Pressable
          style={styles.iconBtn}
          onPress={() => setShowAttach((v) => !v)}
          disabled={uploading || sending || !!editing}
        >
          <Plus size={22} color={P.faint} strokeWidth={2} />
        </Pressable>
        <TextInput
          style={styles.input}
          placeholder="Сообщение…"
          placeholderTextColor={P.faint}
          value={text}
          onChangeText={setText}
          multiline
          onKeyPress={(e) => {
            // Веб: Enter — отправить, Shift+Enter — новая строка (как в чате)
            const native = e.nativeEvent as { key?: string; shiftKey?: boolean };
            if (Platform.OS === 'web' && native.key === 'Enter' && !native.shiftKey) {
              (e as unknown as { preventDefault?: () => void }).preventDefault?.();
              handleSend();
            }
          }}
        />
        <Pressable
          style={({ pressed }) => [
            styles.sendBtn,
            pressed && styles.sendPressed,
            (!canSend || sending || uploading) && styles.sendOff,
          ]}
          onPress={handleSend}
          disabled={!canSend || sending || uploading}
        >
          <Text style={[styles.sendText, !canSend && styles.sendTextOff]}>
            {uploading || sending ? '…' : editing ? 'Сохранить' : 'Отправить'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * Лента переписки ограничена по ширине и стоит по центру панели.
   *
   * Обычный чат так и был устроен (720 точек), а поддержка — нет: во вкладке
   * «Чаты» панель шире тысячи точек, и пузырьки разъезжались к самым краям.
   * Читать переписку, где реплики собеседников разделяет полметра пустоты,
   * невозможно — глаз каждый раз ищет, где начинается следующая.
   */
  wrap: { gap: Space.sm, flexShrink: 1, width: '100%', maxWidth: 720, alignSelf: 'center' },
  grow: { flexGrow: 0 },
  loader: { marginVertical: Space.lg },
  empty: { ...T.meta, paddingVertical: Space.lg, textAlign: 'center' },

  listInner: { gap: Space.sm, paddingVertical: Space.xs },

  bubbleWrap: { alignItems: 'flex-start' },
  bubbleWrapMine: { alignItems: 'flex-end' },
  bubble: {
    maxWidth: '86%',
    borderRadius: Radius.md,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.bgSoft,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    gap: 2,
  },
  // Свои сообщения — чёрные, как в чате заказа: стороны отличаем заливкой,
  // а не цветом бренда
  bubbleMine: { backgroundColor: P.bubble, borderColor: P.bubble },
  bubbleDeleted: { backgroundColor: P.surface, borderStyle: 'dashed' },
  deletedText: { ...T.meta, fontSize: 13, color: P.faint, fontStyle: 'italic' },

  author: { ...T.label, fontSize: 10 },
  authorMine: { color: P.line },
  body: { ...T.body, fontSize: 14, lineHeight: 20, color: P.ink },
  bodyMine: { color: P.onBubble },

  // Цитата — полоской слева, а не рамкой: рамка в рамке выглядит коробкой
  quote: {
    borderLeftWidth: 2,
    borderLeftColor: P.line,
    paddingLeft: Space.sm,
    paddingVertical: 1,
    marginBottom: 2,
  },
  quoteMine: { borderLeftColor: P.onBubbleLine },
  quoteText: { ...T.meta, fontSize: 12, lineHeight: 17, color: P.muted },
  quoteTextMine: { color: P.onBubbleSoft },

  metaRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 1, marginTop: 1 },
  when: { ...T.meta, fontSize: 11, color: P.faint },
  whenMine: { color: P.onBubbleSoft },

  reactionRow: { flexDirection: 'row', gap: Space.xs, marginTop: -2 },
  reactionChip: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.sm,
    paddingVertical: 1,
    backgroundColor: P.surface,
  },
  reactionChipMine: { borderColor: P.brand, backgroundColor: P.brandTint },
  reactionText: { ...T.meta, fontSize: 12, color: P.ink },

  error: { ...T.meta, color: P.danger },

  // ——— полоска ответа/правки ———
  bar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    borderLeftWidth: 2,
    borderLeftColor: P.brand,
    backgroundColor: P.bgSoft,
    borderRadius: Radius.sm,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
  },
  barBody: { flex: 1, gap: 1 },
  barTitle: { ...T.label, fontSize: 10, color: P.brandOnTint },
  barText: { ...T.meta, fontSize: 12.5 },

  // ——— приложено, но ещё не отправлено ———
  pending: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm - 2 },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm - 2,
    maxWidth: 200,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    paddingLeft: Space.md - 2,
    paddingRight: Space.sm,
    paddingVertical: Space.xs + 1,
  },
  chipText: { ...T.meta, fontSize: 12.5, color: P.ink, flexShrink: 1 },

  inputRow: { flexDirection: 'row', gap: Space.sm - 2, alignItems: 'flex-end' },
  iconBtn: { width: 34, height: 38, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm + 2,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
    maxHeight: 110,
  },
  sendBtn: {
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm + 3,
    borderRadius: Radius.md,
    backgroundColor: P.brand,
  },
  sendPressed: { backgroundColor: P.brandPress },
  sendText: { ...T.button, fontSize: 14, color: P.onBrand },
  /**
   * Выключенное — заливкой линии и тихим текстом, а не прозрачностью:
   * полупрозрачная бордовая кнопка читается как «не дорисовалось».
   */
  sendOff: { backgroundColor: P.line },
  sendTextOff: { color: P.faint },

  // ——— всплывающие меню (действия и вложения) ———
  menuBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 25 },
  menu: {
    position: 'absolute',
    left: 0,
    bottom: 46,
    zIndex: 30,
    minWidth: 220,
    backgroundColor: P.bg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.14,
    shadowRadius: 20,
    elevation: 10,
  },
  attachMenu: {
    position: 'absolute',
    left: 0,
    bottom: 46,
    zIndex: 30,
    minWidth: 170,
    backgroundColor: P.bg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
    overflow: 'hidden',
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 6 },
    shadowOpacity: 0.12,
    shadowRadius: 18,
    elevation: 8,
  },
  menuItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md + 1,
  },
  menuItemText: { ...T.meta, color: P.ink, fontSize: 14.5, fontFamily: FontFamily.medium },
  menuItemDanger: { color: P.danger },
  menuDivider: { height: 1, backgroundColor: P.lineSoft },

  // ——— ряд реакций в меню ———
  emojiRow: {
    flexDirection: 'row',
    gap: Space.xs,
    paddingHorizontal: Space.md - 2,
    paddingVertical: Space.sm + 2,
  },
  emojiBtn: {
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emojiBtnPicked: { backgroundColor: P.brandTint },
  emojiBtnPressed: { backgroundColor: P.bgSoft },
  emoji: { fontSize: 19 },
}));
