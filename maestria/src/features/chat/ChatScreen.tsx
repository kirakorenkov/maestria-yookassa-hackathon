import { Image } from 'expo-image';
import { Stack, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { Check, CheckCheck, ChevronRight, CornerUpLeft, EyeOff, Image as ImageIcon, Pencil, Trash2, UserRound, X } from 'lucide-react-native';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { AttachmentList } from '@/components/attachment-list';
import { BackButton } from '@/components/back-button';
import { DisclosureChevron } from '@/components/disclosure-chevron';
import { GentlefacePaperclip, GentlefaceReply, GentlefaceSend } from '@/components/gentleface-icons';
import { Appear } from '@/components/motion';
import { ChatSkeleton } from '@/components/skeletons';
import { ChatActionCard } from './ChatActionCard';
import { getChatHeader, getDirectChatHeader } from '@/features/chat/conversations';
import { getReplyTemplates, type ReplyTemplate } from '@/features/chat/reply-templates';
import { OnlineDot, PresenceText, useClientFacts, VerifiedMark } from '@/features/profile/ClientFacts';
import { ClientPanel } from '@/features/profile/ClientPanel';
import { usePeerBadges } from './use-peer-badges';
import { PhotoGallery } from '@/components/photo-gallery';
import { ContentWidth, FontFamily, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { getMasterBookings, getMyBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { clientNextStep, masterNextStep } from '@/features/orders/next-step';
import { getOrderById } from '@/features/orders/orders';
import { getPassportByOrder } from '@/features/orders/passport';
import { getMyReviewedOrderIds } from '@/features/reviews/reviews';
import { type Order } from '@/features/orders/types';
import { setActiveChat } from '@/features/notifications/use-push';
import {
  deleteMessage,
  editMessage,
  getMessages,
  hideMessage,
  markMessagesRead,
  type ChatTarget,
  sendMessage,
  toggleReaction,
  type ChatMessage,
} from '@/features/chat/messages';
import { supabase } from '@/lib/supabase';
import { pickDocument } from '@/lib/file-picker';
import { pickImageBase64 } from '@/lib/image-picker';
import { uploadFile, uploadImage, uploadThumb } from '@/lib/storage';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { TOP_NAV_FROM } from '@/components/app-nav';
import { useKeyboardInset } from '@/hooks/use-keyboard-inset';
import { isCoarsePointer } from '@/lib/press';
import { humanError } from '@/lib/errors';

// Имя файла в хранилище: только безопасные символы (оригинал храним отдельно)
function safeFileName(name: string): string {
  return name.replace(/[^a-zA-Z0-9._-]/g, '_');
}

// Строка чата: сообщение или разделитель даты (как в Телеграме).
// tail — последнее сообщение в группе (у него «хвостик» и время);
// grouped — есть сообщение того же автора выше (жмём плотнее).
type Row =
  | { kind: 'msg'; msg: ChatMessage; tail: boolean; grouped: boolean }
  | { kind: 'date'; id: string; at: string };

const MONTHS_GEN = [
  'января', 'февраля', 'марта', 'апреля', 'мая', 'июня',
  'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря',
];

// На вебе двойной тап выделяет текст — глушим выделение на пузырях
const noSelect = Platform.OS === 'web' ? ({ userSelect: 'none' } as object) : null;

// Короткое превью сообщения (для ответа/цитаты)
function msgPreview(m: ChatMessage | undefined): string {
  if (!m) return 'сообщение';
  if (m.deleted_at) return 'сообщение удалено';
  if (m.text) return m.text;
  if (m.photo_urls?.length) return 'Фото';
  if (m.attachments?.length) return 'Файл';
  return 'сообщение';
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;
}

function formatDateLabel(iso: string): string {
  const d = new Date(iso);
  const now = new Date();
  const yest = new Date(now);
  yest.setDate(now.getDate() - 1);
  if (dayKey(iso) === dayKey(now.toISOString())) return 'Сегодня';
  if (dayKey(iso) === dayKey(yest.toISOString())) return 'Вчера';
  const base = `${d.getDate()} ${MONTHS_GEN[d.getMonth()]}`;
  return d.getFullYear() === now.getFullYear() ? base : `${base} ${d.getFullYear()}`;
}

// Общий экран чата: используется и у клиента, и у мастера.
// Чат адресован либо заказу (orderId), либо прямой переписке с мастером
// до заявки (chatId). peerName — имя собеседника для заголовка.
export default function ChatScreen({
  orderId: orderIdProp,
  chatId: chatIdProp,
  peerName: peerNameProp,
  subject,
  embedded,
}: {
  orderId?: string;
  chatId?: string;
  peerName?: string;
  subject?: string;
  embedded?: boolean;
} = {}) {
  const styles = useStyles();
  const { P } = useTheme();
  const params = useLocalSearchParams<{ orderId?: string; chatId?: string; peerName?: string }>();
  const orderId = orderIdProp ?? params.orderId;
  const chatId = chatIdProp ?? params.chatId;
  // Один адресат на весь экран: дальше везде работаем через него
  const target: ChatTarget | null = orderId ? { orderId } : chatId ? { chatId } : null;
  const targetKey = orderId ?? chatId;
  const passedName = peerNameProp ?? params.peerName;
  const passedSubject = subject;

  // Из уведомления в чат приходят без имени и заказа — тогда берём их из базы.
  // Иначе в шапке было просто «Чат», и человек не понимал, с кем говорит.
  const [loadedHeader, setLoadedHeader] = useState<{
    peerId: string | null;
    peerName: string;
    peerAvatar: string | null;
    subject: string;
  } | null>(null);
  const peerName = passedName ?? loadedHeader?.peerName;
  const subjectLine = passedSubject ?? loadedHeader?.subject;
  const { session, profile } = useAuth();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const keyboard = useKeyboardInset();
  const { width, height } = useWindowDimensions();
  // Та же граница, что у навигации: ниже неё — телефон
  const narrow = width < TOP_NAV_FROM;

  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [loading, setLoading] = useState(true);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [showAttach, setShowAttach] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [activeMsg, setActiveMsg] = useState<ChatMessage | null>(null); // меню действий
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null); // позиция меню (правый клик)
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  /**
   * Заказ и примерка — ради карточки действия над полем ввода.
   *
   * Держим их состоянием, а не сообщением в переписке: карточка должна
   * исчезнуть, как только дело сделано, а сообщение осталось бы навсегда.
   */
  const [order, setOrder] = useState<Order | null>(null);
  const [fitting, setFitting] = useState<FittingSlot | null>(null);
  /**
   * Оставлен ли отзыв по этому заказу.
   *
   * Без этого шаг «расскажите, как всё прошло» не появляется вовсе:
   * логика считает его только когда точно знает, что отзыва нет, — иначе
   * она звала бы писать отзыв второй раз.
   */
  const [reviewed, setReviewed] = useState<boolean | undefined>(undefined);
  /**
   * Заполнена ли бирка вещи — только это гасит последний шаг мастера.
   *
   * Раньше чат её не спрашивал, и шаг считался с пустым `hasLabel`: для
   * логики «неизвестно» и «не заполнена» — одно и то же, поэтому после
   * сдачи заказа карточка «Заполните бирку вещи» висела в переписке
   * вечно, сколько бирку ни заполняй.
   */
  const [hasLabel, setHasLabel] = useState(false);
  const [editing, setEditing] = useState<ChatMessage | null>(null);
  const composerMessage = editing ?? replyTo;
  const reactGuard = useRef<Record<string, number>>({}); // защита реакции от двойного срабатывания
  const lastTap = useRef<Record<string, number>>({}); // для детекта двойного тапа

  const isMaster = profile?.role === 'master';

  /**
   * Шаг, который сейчас ждут от этого человека.
   *
   * Считается той же логикой, что и на экране заказа и на главной, — иначе
   * чат обещал бы одно, а заказ показывал другое.
   *
   * Показываем шаг, который ждёт решения (`accent`), — «мастер шьёт» это
   * новость, а не повод куда-то идти. Раньше условием было наличие
   * подписи для кнопки (`action`), и это молча выключило карточку у
   * мастера целиком: подпись придумывалась для карточки заказа клиента,
   * и у мастера её не было ни в одном шаге. Теперь подпись — украшение,
   * а не выключатель: нет её — ведём словом «Открыть заказ».
   */
  const actionStep = (() => {
    if (!order || !orderId) return null;
    const step = isMaster
      ? masterNextStep(order, { fitting: fitting ?? undefined, hasLabel })
      : clientNextStep(order, { fitting: fitting ?? undefined, reviewed });
    if (!step.accent && !step.action) return null;
    return { ...step, action: step.action ?? 'Открыть заказ' };
  })();

  /**
   * Заголовок нужен и тогда, когда имя с подписью пришли параметрами: в нём
   * же приезжает id собеседника, а без него не спросить, был ли он в сети.
   *
   * Две ветки, потому что переписки две: по заказу и прямая, до заявки. У
   * второй заказа нет вовсе, и запрос про заказы для неё возвращал пустоту —
   * шапка оставалась голой, и человек писал мастеру, не видя кому.
   */
  useEffect(() => {
    if (!session) return;
    const me = session.user.id;

    const ask = orderId
      ? getChatHeader(orderId, me)
      : chatId
        ? getDirectChatHeader(chatId, me)
        : null;

    ask?.then((h) => {
      if (h) setLoadedHeader(h);
    });
  }, [orderId, chatId, session]);

  /**
   * «В сети» / «был два часа назад» и галочка доверия — про собеседника.
   *
   * Первое отвечает на вопрос, который в переписке задают чаще всего и
   * вслух: «он вообще там?». Молчание живого человека, который заходил час
   * назад, и молчание не заходившего неделю — разные молчания, и вести себя
   * в них надо по-разному.
   *
   * Тот же хук, что у списка переписок: одно место, которое знает, откуда
   * берутся обе отметки и как часто их перечитывать.
   */
  const peerId = loadedHeader?.peerId ?? null;
  const peerBadges = usePeerBadges(peerId ? [peerId] : [], !isMaster);
  const peerPresence = peerId ? (peerBadges.presence[peerId] ?? null) : null;
  const peerVerified = !!peerId && peerBadges.verified.has(peerId);

  /**
   * Карточка собеседника прямо из переписки.
   *
   * Раньше единственной дорогой к ней был экран заказа: чтобы посмотреть,
   * кто пишет, приходилось уйти из разговора и вернуться. А смотрят её
   * именно во время разговора — когда решают, браться ли.
   *
   * Только у мастера: карточка — про клиента. Клиенту про мастера отвечает
   * его витрина, куда ведёт имя в шапке.
   */
  const clientFacts = useClientFacts(isMaster ? peerId : null);
  const [clientCardOpen, setClientCardOpen] = useState(false);
  const canOpenClientCard = isMaster && !!peerId;

  /**
   * Карточка клиента целиком — своей страницей.
   *
   * На телефоне она заменила окно. Окно показывало факты и упиралось в
   * собственный размер: общие заказы и отзывы в него не помещались, а
   * решают мастера именно они. Уйти со страницы — та же стрелка «назад»,
   * какой он пользуется весь день, и разговор при этом никуда не девается.
   */
  const openClientCard = () => {
    if (!peerId) return;
    router.push({
      pathname: '/(app)/master/client/[id]',
      params: { id: peerId, name: peerName ?? '' },
    });
  };

  /**
   * Клиенту — витрина мастера, тем же движением, что мастеру карточка клиента.
   *
   * Обещание «клиенту про мастера отвечает его витрина, куда ведёт имя в
   * шапке» стояло в коде комментарием, а ссылки не было ни одной: человек,
   * уже разговаривающий с мастером, не мог посмотреть его работы, отзывы и
   * цены — только вернуться в каталог и найти его там заново. Теперь имя в
   * шапке переписки и правда туда ведёт (см. openPeerCard).
   */
  const openMasterCard = () => {
    if (!peerId) return;
    router.push({ pathname: '/(app)/client/master/[id]', params: { id: peerId } });
  };

  /**
   * Нажатие по собеседнику в шапке переписки — к его карточке.
   *
   * Одно движение на обе роли: мастер попадает к клиенту, клиент — к
   * мастеру. До этого нажатие по имени не делало ничего вовсе, и узнать,
   * с кем говоришь, можно было только через кнопку рядом; половина людей
   * её просто не находила, потому что жмут по человеку, а не по подписи.
   */
  const openPeerCard = isMaster ? openClientCard : openMasterCard;
  /**
   * Панель — только когда экран это выдержит.
   *
   * `narrow` здесь тот же порог, по которому навигация уезжает наверх: на
   * телефоне 288 точек панели съели бы половину переписки, и вместо
   * «смотрю карточку, не теряя разговор» вышло бы то же окно, только без
   * крестика. Там остаётся окно.
   */
  const showAboutPanel = canOpenClientCard && clientCardOpen && !narrow;


  /**
   * Всё, из чего считается карточка действия: заказ, примерка, отзыв, бирка.
   *
   * Вынесено в отдельную функцию, потому что перечитывать это нужно из трёх
   * разных мест — при возвращении на экран, при новом сообщении и по
   * изменению самого заказа. Ссылка на функцию живая: `useRef` с флагом
   * `alive` не нужен, лишний ответ просто перезапишет состояние тем же.
   */
  const reloadOrderState = useCallback(async () => {
    if (!orderId || !session) return;

    const [o] = await Promise.all([
      getOrderById(orderId),
      // У клиента и мастера примерки лежат в разных выборках: клиент видит
      // свои брони, мастер — брони по всем своим заказам
      profile?.role === 'master'
        ? getMasterBookings(session.user.id).then((byOrder) => setFitting(byOrder[orderId] ?? null))
        : getMyBookings(session.user.id).then((slots) =>
            setFitting(slots.find((s) => s.order_id === orderId) ?? null),
          ),
      profile?.role === 'master'
        ? getPassportByOrder(orderId).then((label) => setHasLabel(label != null))
        : getMyReviewedOrderIds(session.user.id).then((ids) => setReviewed(ids.has(orderId))),
    ]);
    setOrder(o);
  }, [orderId, session, profile?.role]);

  /**
   * Заказ перечитываем каждый раз, когда возвращаемся в чат.
   *
   * Человек уходит из чата по карточке, делает дело и приходит обратно —
   * ровно в этот момент карточка и должна пропасть.
   */
  useFocusEffect(
    useCallback(() => {
      void reloadOrderState();
    }, [reloadOrderState]),
  );

  /**
   * И ещё раз — когда заказ меняется, пока чат открыт.
   *
   * Возвращения на экран мало: собеседники чаще всего в переписке
   * одновременно. Мастер выставляет смету — клиент в этот момент смотрит в
   * чат, и до перехода на другой экран и обратно карточка у него не
   * появится вовсе; клиент выбирает время примерки — у мастера продолжает
   * висеть «клиент ещё не выбрал». Отсюда две дороги, обе дешёвые:
   *
   *  - изменение строки заказа приходит через Realtime (для этого таблица
   *    orders должна быть в публикации — см. supabase/REALTIME_ORDERS.sql;
   *    без неё подписка просто молчит и ничего не ломает);
   *  - любое новое сообщение тоже повод перечитать: о смете и примерке
   *    почти всегда пишут словами, а перечитывание — три коротких запроса.
   */
  useFocusEffect(
    useCallback(() => {
      if (!orderId) return;

      const channel = supabase
        .channel(`order-card-${orderId}-${Math.random().toString(36).slice(2)}`)
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'orders', filter: `id=eq.${orderId}` },
          () => void reloadOrderState(),
        )
        .subscribe();

      return () => {
        supabase.removeChannel(channel);
      };
    }, [orderId, reloadOrderState]),
  );

  // Всё живое — загрузка, пометка «прочитано», Realtime-подписка — работает
  // ТОЛЬКО пока экран чата в фокусе. Вкладки в приложении не закрываются при
  // переключении, поэтому обычный useEffect «читал» бы сообщения даже когда
  // пользователь давно ушёл с экрана. useFocusEffect: ушёл — чат «заснул».
  useFocusEffect(
    useCallback(() => {
      if (!target || !targetKey) return;
      const column = orderId ? 'order_id' : 'chat_id';

      // этот чат открыт — не показывать push о его же сообщениях
      setActiveChat(targetKey);

      getMessages(target).then((data) => {
        setMessages(data);
        setLoading(false);
      });
      // открыли чат — входящие считаются прочитанными
      if (session) markMessagesRead(target, session.user.id);

      // Уникальное имя канала на каждый монт — иначе при повторном открытии чата
      // Supabase вернёт уже подписанный канал и `.on()` после `subscribe()` упадёт.
      const channel = supabase
        .channel(`chat-${targetKey}-${Math.random().toString(36).slice(2)}`)
        .on(
          'postgres_changes',
          { event: 'INSERT', schema: 'public', table: 'messages', filter: `${column}=eq.${targetKey}` },
          (payload) => {
            const incoming = payload.new as ChatMessage;
            // своё сообщение мы уже добавили при отправке — не дублируем
            setMessages((prev) => (prev.some((m) => m.id === incoming.id) ? prev : [incoming, ...prev]));
            // чат перед глазами — входящее сразу помечаем прочитанным
            if (session && incoming.sender_id !== session.user.id) {
              markMessagesRead(target, session.user.id);
              // Собеседник что-то написал — возможно, он же только что
              // выставил смету или позвал на примерку. Перечитываем заказ,
              // чтобы карточка появилась (или ушла) вместе с сообщением
              void reloadOrderState();
            }
          },
        )
        .on(
          'postgres_changes',
          { event: 'UPDATE', schema: 'public', table: 'messages', filter: `${column}=eq.${targetKey}` },
          (payload) => {
            // собеседник прочитал — обновляем сообщение, чтобы ✓ стала ✓✓
            const updated = payload.new as ChatMessage;
            setMessages((prev) => prev.map((m) => (m.id === updated.id ? updated : m)));
          },
        )
        .subscribe();

      // ушли с экрана — отписываемся, чат больше ничего не «читает»
      return () => {
        setActiveChat(null);
        supabase.removeChannel(channel);
      };
    }, [orderId, targetKey, session, reloadOrderState]),
  );

  async function handleSend() {
    if (!session || !target) return;
    const trimmed = text.trim();
    if (!trimmed) return;
    setErrorMsg(null);

    // режим редактирования
    if (editing) {
      setSending(true);
      const { error } = await editMessage(editing.id, trimmed);
      setSending(false);
      if (error) {
        setErrorMsg(`Не удалось изменить. ${humanError(error)}`);
        return;
      }
      setMessages((prev) =>
        prev.map((m) =>
          m.id === editing.id ? { ...m, text: trimmed, edited_at: new Date().toISOString() } : m,
        ),
      );
      setEditing(null);
      setText('');
      return;
    }

    setSending(true);
    const { message, error } = await sendMessage({
      target,
      senderId: session.user.id,
      text: trimmed,
      replyTo: replyTo?.id,
    });
    setSending(false);
    if (error || !message) {
      setErrorMsg(`Не удалось отправить: ${error?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    setMessages((prev) => [message, ...prev]); // список перевёрнут — новое добавляем в начало
    setText('');
    setReplyTo(null);
  }

  // Оптимистично переключить реакцию локально (потом придёт realtime-UPDATE)
  function localToggle(reactions: Record<string, string[]>, emoji: string, uid: string) {
    const arr = reactions?.[emoji] ?? [];
    const next = arr.includes(uid) ? arr.filter((id) => id !== uid) : [...arr, uid];
    const out = { ...(reactions ?? {}) };
    if (next.length === 0) delete out[emoji];
    else out[emoji] = next;
    return out;
  }

  const closeMenu = () => {
    setActiveMsg(null);
    setMenuPos(null);
  };

  // правый клик / долгое нажатие → открыть меню действий
  const openMenu = (m: ChatMessage, pos: { x: number; y: number } | null) => {
    setActiveMsg(m);
    setMenuPos(pos);
  };

  async function hideForMe() {
    const m = activeMsg;
    closeMenu();
    if (!m || !session) return;
    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, hidden_for: [...(x.hidden_for ?? []), session.user.id] } : x)),
    );
    await hideMessage(m.id);
  }

  async function toggleChip(m: ChatMessage, emoji: string) {
    if (!session) return;
    // защита от двойного срабатывания клика (иначе реакция мигает вкл/выкл)
    const key = m.id + emoji;
    const now = Date.now();
    if (now - (reactGuard.current[key] ?? 0) < 600) return;
    reactGuard.current[key] = now;

    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, reactions: localToggle(x.reactions, emoji, session.user.id) } : x)),
    );
    await toggleReaction(m.id, emoji);
  }

  function startReply() {
    setReplyTo(activeMsg);
    setEditing(null);
    closeMenu();
  }

  function startEdit() {
    const m = activeMsg;
    closeMenu();
    if (!m) return;
    setEditing(m);
    setReplyTo(null);
    setText(m.text);
  }

  async function deleteForAll() {
    const m = activeMsg;
    closeMenu();
    if (!m) return;
    setMessages((prev) =>
      prev.map((x) => (x.id === m.id ? { ...x, deleted_at: new Date().toISOString(), text: '' } : x)),
    );
    await deleteMessage(m.id);
  }

  // Выбрать фото → загрузить в хранилище → сразу отправить сообщением
  async function handleSendPhoto() {
    if (!session || !target) return;
    setErrorMsg(null);

    const image = await pickImageBase64();
    if (!image) return; // отменил выбор

    setSending(true);
    const path = `${session.user.id}/${Date.now()}.${image.ext}`;
    const { url, error: uploadError } = await uploadImage(
      'order-photos',
      path,
      image.base64,
      image.ext,
      false,
    );
    if (uploadError || !url) {
      setSending(false);
      setErrorMsg(`Не удалось загрузить фото: ${uploadError?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    // Копия рядом — её показывает список переписок
    await uploadThumb('order-photos', path, image.thumb);

    const { message, error } = await sendMessage({
      target,
      senderId: session.user.id,
      text: text.trim(), // если что-то было набрано — уйдёт вместе с фото
      photoUrls: [url],
    });
    setSending(false);

    if (error || !message) {
      setErrorMsg(`Не удалось отправить: ${error?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    setMessages((prev) => [message, ...prev]);
    setText('');
  }

  // Выбрать документ (PDF/DOC) → загрузить → отправить сообщением
  async function handleSendFile() {
    if (!session || !target) return;
    setErrorMsg(null);

    const picked = await pickDocument();
    if (!picked) return; // отменил выбор
    if (picked === 'too-big') {
      setErrorMsg('Файл слишком большой — до 10 МБ.');
      return;
    }

    setSending(true);
    const path = `${session.user.id}/${Date.now()}-${safeFileName(picked.name)}`;
    const { url, error: uploadError } = await uploadFile('order-photos', path, picked.data, picked.mime);
    if (uploadError || !url) {
      setSending(false);
      setErrorMsg(`Не удалось загрузить файл: ${uploadError?.message ?? 'неизвестная ошибка'}`);
      return;
    }

    const { message, error } = await sendMessage({
      target,
      senderId: session.user.id,
      text: text.trim(),
      attachments: [{ name: picked.name, url }],
    });
    setSending(false);

    if (error || !message) {
      setErrorMsg(`Не удалось отправить: ${error?.message ?? 'неизвестная ошибка'}`);
      return;
    }
    setMessages((prev) => [message, ...prev]);
    setText('');
  }

  // Вставляем разделители дат: перед самым старым сообщением каждого дня.
  // Список перевёрнут (новые первыми), поэтому маркер кладём ПОСЛЕ сообщения.
  const rows = useMemo<Row[]>(() => {
    const sameDay = (a: ChatMessage, b: ChatMessage) => dayKey(a.created_at) === dayKey(b.created_at);
    const uid = session?.user.id ?? '';
    const visible = messages.filter((m) => !(m.hidden_for ?? []).includes(uid));
    const out: Row[] = [];
    for (let i = 0; i < visible.length; i++) {
      const m = visible[i];
      const older = visible[i + 1]; // визуально выше
      const newer = visible[i - 1]; // визуально ниже
      const grouped = !!older && older.sender_id === m.sender_id && sameDay(older, m);
      const tail = !newer || newer.sender_id !== m.sender_id || !sameDay(newer, m);
      out.push({ kind: 'msg', msg: m, tail, grouped });
      if (!older || !sameDay(older, m)) {
        out.push({ kind: 'date', id: `date-${dayKey(m.created_at)}`, at: m.created_at });
      }
    }
    return out;
  }, [messages, session]);

  /**
   * Заготовки ответов — только у мастера и только пока строка ответа пуста.
   *
   * Пустая строка — это и есть тот момент, когда мастер отвечает на новое
   * сообщение; как только он начал печатать, ряд уходит и не отнимает
   * высоту у переписки. Заготовка не отправляется, а подставляется: почти
   * всегда её дописывают именем или деталью, а отправить готовый текст
   * одним нажатием — быстрый способ ответить не на тот вопрос.
   */
  const [templates, setTemplates] = useState<ReplyTemplate[]>([]);
  const [openedTemplatesFor, setOpenedTemplatesFor] = useState<string>();
  const templatesOpen = Boolean(targetKey && openedTemplatesFor === targetKey);

  useEffect(() => {
    if (!isMaster || !session) return;
    let alive = true;
    getReplyTemplates(session.user.id).then((rows) => {
      if (alive) setTemplates(rows);
    });
    return () => {
      alive = false;
    };
  }, [isMaster, session]);

  // Заготовка вместо кружка: кружок не говорит, чего ждать, и страница
  // прыгает, когда сообщения приезжают на его место
  if (loading) {
    return <ChatSkeleton />;
  }

  /**
   * Кнопка перехода к заказу. Собрана заранее, потому что на телефоне и на
   * мониторе она стоит в разных местах шапки: на мониторе — в одной строке
   * с именем, на телефоне — отдельной строкой под ним.
   */
  const orderChip = orderId ? (
    <Pressable
      style={({ pressed }) => [
        styles.orderLink,
        narrow && styles.orderLinkNarrow,
        pressed && styles.orderLinkPressed,
      ]}
      onPress={() =>
        router.push({
          pathname:
            profile?.role === 'master'
              ? '/(app)/master/order-details/[orderId]'
              : '/(app)/client/order-details/[orderId]',
          params: { orderId },
        })
      }
    >
      <Text style={styles.orderLinkText} numberOfLines={1}>
        {subjectLine || 'К заказу'}
      </Text>
      <ChevronRight size={14} color={P.faint} strokeWidth={2} />
    </Pressable>
  ) : null;

  return (
    <>
      {/* Имя собеседника стоит в собственной шапке переписки строкой ниже —
          вместе с «был в сети» и заказом. Повторять его ещё и в шапке экрана
          значит занять целую строку тем же словом; на переписке это дорого —
          место уходит у самих сообщений */}
      {/* Своей шапки у переписки нет вовсе: имя собеседника, его портрет и
          стрелка «назад» стоят ниже, в шапке самой переписки. Пустая полоса
          сверху ради одной стрелки отняла бы строку у сообщений — на
          телефоне это заметно. */}
      {!embedded ? <Stack.Screen options={{ title: '', headerShown: false }} /> : null}
      <KeyboardAvoidingView
        style={styles.container}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        /**
         * Высота шапки, а не круглое число.
         *
         * Здесь стояло 90 — подобранное под телефон с чёлкой. На айфонах
         * без неё безопасная зона сверху 20 вместо 47, и строка ответа
         * повисала на три сантиметра выше клавиатуры.
         */
        keyboardVerticalOffset={insets.top + 44}
      >
        {/* Переписка и панель «О клиенте» — в ряд. На узком экране панели
            нет вовсе, и ряд из одной колонки ничего не меняет */}
        <View style={styles.withPanel}>
        <View style={styles.chatColumn}>
        {/* Шапка: имя собеседника, а справа — переход к заказу.
            Раньше перехода не было намеренно: он закрывал чат, уводил
            в список заказов и подсвечивал там карточку — человек терял
            переписку ради того, чтобы посмотреть на неё же со стороны.
            Теперь у заказа есть свой экран: он открывается поверх чата,
            и «назад» возвращает ровно в переписку. */}
        {/* Шапка переписки есть всегда: имя собеседника живёт теперь только
            здесь. Раньше на телефоне его показывала шапка экрана, а тут оно
            пряталось, чтобы не отнимать ширину у строки заказа, — и выходило,
            что нажать на человека нельзя: сверху надпись, здесь пусто. */}
        <View style={styles.chatHead}>
          {/* СТРОКА ПЕРВАЯ: стрелка, собеседник, действия.

              Раньше шапка была одной строкой, которой на телефоне разрешали
              переноситься (flexWrap). Перенос решал браузер по остатку места,
              а места остаётся разное — от длины имени и названия заказа. В
              одной переписке имя оказывалось над строкой заказа, в другой
              рядом с ней, в третьей схлопывалось в одну букву. Теперь строк
              ровно две, и они не зависят ни от имени, ни от заказа. */}
          <View style={styles.chatHeadMain}>
            {/* Уйти из переписки. В браузере на телефоне это единственный
                способ вернуться к списку: браузерная стрелка про стопку
                экранов внутри приложения не знает и выбрасывает на главную */}
            {!embedded ? <BackButton size="sm" /> : null}
            <View style={styles.chatHeadText}>
              {/* Рисуем по имени, а не по id собеседника: имя приезжает
                  ссылкой сразу, а id — ответом базы через мгновение. Пока
                  шапка ждала id, она стояла пустой, и в прямой переписке —
                  где id не приходил вовсе — так и оставалась */}
              {peerName ? (
                /**
                 * Портрет — имя — присутствие, как в мессенджерах.
                 *
                 * Было иначе: имя с галочкой в одну строку, а «● в сети»
                 * отдельной строкой под всем этим — точка висела сама по
                 * себе слева, ни к чему не привязанная, и рядом с галочкой
                 * получалась россыпь мелких значков.
                 *
                 * Теперь присутствие показывает сам портрет — точкой в углу,
                 * — а под именем идёт только фраза, которую читают.
                 */
                <Pressable
                  style={({ pressed }) => [
                    styles.chatHeadRow,
                    peerId && pressed && styles.orderLinkPressed,
                  ]}
                  onPress={openPeerCard}
                  // Пока id собеседника не приехал, вести некуда: нажатие
                  // впустую хуже, чем нажатие, которого нет
                  disabled={!peerId}
                  accessibilityRole={peerId ? 'link' : undefined}
                  accessibilityLabel={peerId ? `Карточка: ${peerName}` : undefined}
                >
                  <View style={styles.chatHeadFace}>
                    {loadedHeader?.peerAvatar ? (
                      <Image
                        source={{ uri: loadedHeader.peerAvatar }}
                        style={styles.chatHeadAvatar}
                        contentFit="cover"
                      />
                    ) : (
                      <View style={[styles.chatHeadAvatar, styles.chatHeadAvatarEmpty]}>
                        <Text style={styles.chatHeadInitial}>
                          {peerName?.[0]?.toUpperCase() ?? '?'}
                        </Text>
                      </View>
                    )}
                    <OnlineDot presence={peerPresence} size={34} />
                  </View>

                  <View style={styles.chatHeadWho}>
                    <View style={styles.chatHeadNameRow}>
                      <Text style={styles.chatHeadName} numberOfLines={1}>
                        {peerName || 'Чат'}
                      </Text>
                      {/* Та же галочка, что в списке переписок и в карточке:
                          «с этим именем всё в порядке» */}
                      <VerifiedMark verified={peerVerified} />
                    </View>
                    <PresenceText presence={peerPresence} />
                  </View>
                  {peerId ? <ChevronRight size={16} color={P.faint} strokeWidth={2} /> : null}
                </Pressable>
              ) : null}
              {subjectLine && !orderId ? (
                <Text style={styles.chatHeadSub} numberOfLines={1}>
                  {subjectLine}
                </Text>
              ) : null}

              {/* Присутствие показывает сам портрет — точкой в углу — и
                  строка под именем. Второй раз здесь оно стояло, пока
                  портрета на телефоне не было */}
            </View>

            {/* «О клиенте» — значком, без подписи: в шапке рядом уже стоит
                кнопка заказа, и две подписи в ряд на телефоне не помещаются */}
            {/* Кнопка с подписью, а не голый значок: «человечек» в квадрате
                читается как «профиль» или «выйти», и мастер узнаёт, что это,
                только нажав. Открытая панель — заливка, чтобы было видно,
                что она сейчас на экране */}
            {/* Кнопка осталась там, где делает не то же, что имя: на
                мониторе она открывает панель сбоку, не уводя с разговора.
                На телефоне панели нет, и кнопка повторяла бы нажатие по
                имени — там её убрали */}
            {canOpenClientCard && !narrow ? (
              <Pressable
                style={({ pressed }) => [
                  styles.peerBtn,
                  showAboutPanel && styles.peerBtnOn,
                  pressed && !showAboutPanel && styles.orderLinkPressed,
                ]}
                onPress={() => setClientCardOpen((v) => !v)}
                accessibilityRole="button"
                aria-expanded={showAboutPanel}
                accessibilityLabel={`О клиенте: ${peerName ?? ''}`}
              >
                <UserRound
                  size={14}
                  color={showAboutPanel ? P.onFill : P.ink}
                  strokeWidth={1.9}
                />
                <Text style={[styles.peerBtnText, showAboutPanel && styles.peerBtnTextOn]}>
                  О клиенте
                </Text>
              </Pressable>
            ) : null}

            {/* Витрина мастера открывается нажатием по имени в шапке —
                отдельной кнопки для того же больше нет, она дублировала жест */}

            {/* На мониторе заказ помещается в ту же строку */}
            {!narrow ? orderChip : null}
          </View>

          {/* СТРОКА ВТОРАЯ: заказ. Только на телефоне — там он не влезает
              рядом с именем, а ужимать его до трёх слов значит спрятать
              единственное, по чему переписка отличается от других */}
          {narrow ? orderChip : null}
        </View>

        <FlatList
          data={rows}
          keyExtractor={(row) => (row.kind === 'msg' ? row.msg.id : row.id)}
          inverted // список «вверх ногами»: последнее сообщение всегда внизу, как в мессенджерах
          contentContainerStyle={styles.list}
          ListEmptyComponent={
            <View style={styles.emptyWrap}>
              <Text style={styles.empty}>Сообщений пока нет — напишите первым!</Text>
            </View>
          }
          renderItem={({ item: row }) => {
            if (row.kind === 'date') {
              return (
                <View style={styles.dateWrap}>
                  <Text style={styles.dateChip}>{formatDateLabel(row.at)}</Text>
                </View>
              );
            }
            const m = row.msg;
            const mine = m.sender_id === session?.user.id;
            const myId = session?.user.id;
            const gap = { marginTop: row.grouped ? 2 : 10 };

            if (m.deleted_at) {
              return (
                <View style={[styles.msgWrap, mine ? styles.wrapMine : styles.wrapTheirs, gap]}>
                  <View style={[styles.bubble, styles.bubbleDeleted]}>
                    <Text style={styles.deletedText}>Сообщение удалено</Text>
                  </View>
                </View>
              );
            }

            const reactions = Object.entries(m.reactions ?? {}).filter(([, ids]) => ids.length > 0);
            const orig = m.reply_to ? messages.find((x) => x.id === m.reply_to) : undefined;

            return (
              <View style={[styles.msgWrap, mine ? styles.wrapMine : styles.wrapTheirs, gap]}>
                <Pressable
                  onPress={() => {
                    // двойной тап по сообщению → ❤️
                    const now = Date.now();
                    if (now - (lastTap.current[m.id] ?? 0) < 300) {
                      lastTap.current[m.id] = 0;
                      toggleChip(m, '❤️');
                    } else {
                      lastTap.current[m.id] = now;
                    }
                  }}
                  // На телефоне в браузере правой кнопки нет, и меню
                  // сообщения было недостижимо вовсе: правка, удаление,
                  // ответ и реакции существовали только для мыши
                  onLongPress={
                    Platform.OS === 'web' && !isCoarsePointer()
                      ? undefined
                      : () => openMenu(m, null)
                  }
                  delayLongPress={300}
                  ref={(node) => {
                    if (Platform.OS === 'web' && node) {
                      (node as unknown as HTMLElement).oncontextmenu = (e: Event) => {
                        e.preventDefault();
                        const me = e as MouseEvent;
                        openMenu(m, { x: me.clientX, y: me.clientY });
                      };
                    }
                  }}
                  style={[
                    styles.bubble,
                    noSelect,
                    mine ? styles.bubbleMine : styles.bubbleTheirs,
                    row.tail && (mine ? styles.tailMine : styles.tailTheirs),
                  ]}
                >
                  {/* Цитата в одну строку: «Ваня: привет». Раньше имя и текст
                      стояли на разных строках, и ответ на одно слово получался
                      выше самого сообщения. */}
                  {m.reply_to ? (
                    <View style={[styles.replyQuote, mine ? styles.replyQuoteMine : styles.replyQuoteTheirs]}>
                      <Text numberOfLines={1} style={styles.replyLine}>
                        <Text style={[styles.replyName, mine && styles.replyOnDark]}>
                          {orig ? (orig.sender_id === myId ? 'Вы' : peerName || 'Собеседник') : ''}
                        </Text>
                        <Text style={[styles.replySnippet, mine && styles.replyOnDark]}>
                          {'  '}
                          {msgPreview(orig)}
                        </Text>
                      </Text>
                    </View>
                  ) : null}
                  <PhotoGallery urls={m.photo_urls} />
                  <AttachmentList attachments={m.attachments} onDark={mine} />
                  {m.text ? (
                    <Text selectable={false} style={mine ? styles.textMine : styles.textTheirs}>
                      {m.text}
                    </Text>
                  ) : null}
                  <View style={styles.metaRow}>
                    {m.edited_at ? (
                      <Text style={[styles.edited, mine ? styles.timeMine : styles.timeTheirs]}>изменено</Text>
                    ) : null}
                    <Text style={[styles.time, mine ? styles.timeMine : styles.timeTheirs]}>
                      {new Date(m.created_at).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' })}
                    </Text>
                    {mine ? (
                      m.read_at ? (
                        <CheckCheck size={16} color={P.onBubble} strokeWidth={2.25} />
                      ) : (
                        <Check size={16} color={P.onBubbleSoft} strokeWidth={2.25} />
                      )
                    ) : null}
                  </View>
                </Pressable>

                {reactions.length > 0 ? (
                  <View style={styles.reactionRow}>
                    {reactions.map(([emoji, ids]) => {
                      const mineReacted = !!myId && ids.includes(myId);
                      return (
                        <Pressable
                          key={emoji}
                          onPress={() => toggleChip(m, emoji)}
                          style={[styles.reactionChip, mineReacted && styles.reactionChipMine]}
                        >
                          <Text style={styles.reactionEmoji}>{emoji}</Text>
                          <Text style={[styles.reactionCount, mineReacted && styles.reactionCountMine]}>
                            {ids.length}
                          </Text>
                        </Pressable>
                      );
                    })}
                  </View>
                ) : null}
              </View>
            );
          }}
        />

        {errorMsg ? <Text style={styles.error}>{errorMsg}</Text> : null}

        {composerMessage ? (
          <Appear key={`${editing ? 'edit' : 'reply'}:${composerMessage.id}`} style={styles.replyFrame} fromTop>
            <View style={styles.replyBar}>
              {editing ? <Pencil size={18} color={P.ink2} /> : <GentlefaceReply color={P.ink2} />}
              <View style={styles.replyBarBody}>
                <Text style={styles.replyBarTitle} numberOfLines={1}>
                  {editing ? 'Редактирование' : replyTo?.sender_id === session?.user.id ? 'Ответ себе' : peerName ? `Ответ — ${peerName}` : 'Ответ'}
                </Text>
                <Text style={styles.replyBarText} numberOfLines={2}>{msgPreview(composerMessage)}</Text>
              </View>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={editing ? 'Отменить редактирование' : 'Отменить ответ'}
                onPress={() => {
                  if (editing) {
                    setEditing(null);
                    setText('');
                  } else {
                    setReplyTo(null);
                  }
                }}
                style={styles.replyClose}
              >
                <X size={18} color={P.ink2} />
              </Pressable>
            </View>
          </Appear>
        ) : null}

        {showAttach ? (
          <>
            <Pressable style={styles.attachBackdrop} onPress={() => setShowAttach(false)} />
            <View
              pointerEvents="box-none"
              style={[styles.attachMenuFrame, { bottom: insets.bottom + 58 + keyboard }]}
            >
              <Appear style={styles.attachMenu}>
                <Pressable
                  style={styles.attachItem}
                  onPress={() => {
                    setShowAttach(false);
                    handleSendPhoto();
                  }}
                >
                  <ImageIcon size={20} color={P.ink} strokeWidth={2} />
                  <Text style={styles.attachItemText}>Фото</Text>
                </Pressable>
                <View style={styles.attachDivider} />
                <Pressable
                  style={styles.attachItem}
                  onPress={() => {
                    setShowAttach(false);
                    handleSendFile();
                  }}
                >
                  <GentlefacePaperclip size={20} color={P.ink} />
                  <Text style={styles.attachItemText}>Файл или видео</Text>
                </Pressable>
              </Appear>
            </View>
          </>
        ) : null}

        {/* ——— что сейчас ждут по заказу ———
            Единственное место в переписке, которое просит нажать. Ведёт на
            заказ и пропадает само, когда дело сделано: это состояние
            заказа, а не сообщение о нём. */}
        {actionStep ? (
          <ChatActionCard
            step={actionStep}
            onPress={() =>
              router.push({
                pathname: isMaster
                  ? '/(app)/master/order-details/[orderId]'
                  : '/(app)/client/order-details/[orderId]',
                params: { orderId: orderId as string },
              })
            }
          />
        ) : null}

        {/* Список растёт вверх от поля и оставляет место переписке на низком экране. */}
        {isMaster && templates.length > 0 && !text.trim() ? (
          <View style={styles.templates}>
            <Pressable
              style={({ pressed }) => [styles.templatesToggle, pressed && styles.orderLinkPressed]}
              onPress={() => setOpenedTemplatesFor(templatesOpen ? undefined : targetKey)}
              accessibilityRole="button"
              aria-expanded={templatesOpen}
            >
              <GentlefaceReply color={P.ink2} />
              <Text style={styles.templateText}>Заготовки ответов</Text>
              <DisclosureChevron open={templatesOpen} color={P.muted} />
            </Pressable>
            {templatesOpen ? (
              <Appear>
                <ScrollView
                  style={[styles.templatesScroll, { maxHeight: Math.min(256, height * 0.32) }]}
                  contentContainerStyle={styles.templatesList}
                  nestedScrollEnabled
                  keyboardShouldPersistTaps="handled"
                >
                  {templates.map((t) => (
                    <Pressable
                      key={t.id}
                      style={({ pressed }) => [styles.template, pressed && styles.orderLinkPressed]}
                      onPress={() => {
                        setText(t.text);
                        setOpenedTemplatesFor(undefined);
                      }}
                      accessibilityRole="button"
                      accessibilityLabel={`Заготовка: ${t.text}`}
                    >
                      <Text style={styles.templateText} numberOfLines={3}>{t.text}</Text>
                    </Pressable>
                  ))}
                </ScrollView>
              </Appear>
            ) : null}
          </View>
        ) : null}

        {/* Клавиатура на вебе: приподнимаем строку ответа ровно на её
            высоту. На своём устройстве это делает KeyboardAvoidingView,
            в браузере он про клавиатуру не знает — и человек писал
            вслепую, не видя набранного (см. hooks/use-keyboard-inset.ts) */}
        <View style={[styles.inputRow, { paddingBottom: insets.bottom + 8 + keyboard }]}>
          <Pressable
            style={styles.iconBtn}
            onPress={() => setShowAttach((v) => !v)}
            disabled={sending}
            accessibilityRole="button"
            accessibilityLabel="Прикрепить файл"
            aria-expanded={showAttach}
          >
            <GentlefacePaperclip size={20} color={P.ink2} />
          </Pressable>
          <TextInput
            style={styles.input}
            placeholder="Сообщение…"
            placeholderTextColor={P.faint}
            value={text}
            onChangeText={setText}
            multiline
            onKeyPress={(e) => {
              // Веб: Enter — отправить, Shift+Enter — новая строка (на телефоне не срабатывает)
              const native = e.nativeEvent as { key?: string; shiftKey?: boolean };
              if (Platform.OS === 'web' && native.key === 'Enter' && !native.shiftKey) {
                (e as unknown as { preventDefault?: () => void }).preventDefault?.();
                handleSend();
              }
            }}
          />
          <Pressable
            style={[styles.sendBtn, (sending || !text.trim()) && styles.disabled]}
            onPress={handleSend}
            disabled={sending || !text.trim()}
            accessibilityRole="button"
            accessibilityLabel="Отправить сообщение"
          >
            {sending ? (
              <ActivityIndicator color={P.onBrand} size="small" />
            ) : (
              /* Пустое поле — кнопка гаснет вместе со значком: бордовый
                 самолётик на сером фоне выглядел бы как «нажми, но нельзя» */
              <GentlefaceSend
                size={20}
                color={text.trim() ? P.onBrand : P.faint}
              />
            )}
          </Pressable>
        </View>

        <Modal visible={!!activeMsg} transparent animationType="fade" onRequestClose={closeMenu}>
          <Pressable style={styles.menuBackdrop} onPress={closeMenu}>
            <Pressable
              onPress={() => {}}
              style={[
                styles.menuSheet,
                menuPos
                  ? {
                      position: 'absolute',
                      left: Math.max(8, Math.min(menuPos.x, width - 236)),
                      top: Math.max(8, Math.min(menuPos.y, height - 220)),
                    }
                  : null,
              ]}
            >
              <Pressable style={styles.menuItem} onPress={startReply}>
                <CornerUpLeft size={19} color={P.ink} />
                <Text style={styles.menuItemText}>Ответить</Text>
              </Pressable>
              {activeMsg?.sender_id === session?.user.id && activeMsg?.text ? (
                <Pressable style={styles.menuItem} onPress={startEdit}>
                  <Pencil size={19} color={P.ink} />
                  <Text style={styles.menuItemText}>Редактировать</Text>
                </Pressable>
              ) : null}
              <Pressable style={styles.menuItem} onPress={hideForMe}>
                <EyeOff size={19} color={P.ink} />
                <Text style={styles.menuItemText}>Удалить только у меня</Text>
              </Pressable>
              {activeMsg?.sender_id === session?.user.id ? (
                <Pressable style={styles.menuItem} onPress={deleteForAll}>
                  <Trash2 size={19} color={P.danger} />
                  <Text style={[styles.menuItemText, styles.menuItemDanger]}>Удалить у всех</Text>
                </Pressable>
              ) : null}
            </Pressable>
          </Pressable>
        </Modal>

        </View>

        {/* Панель вместо окна — только там, где для неё есть место.
            Окно закрывало собой ровно то, ради чего его открыли */}
        {showAboutPanel ? (
          <ClientPanel
            name={peerName ?? 'Клиент'}
            avatarUrl={loadedHeader?.peerAvatar}
            card={clientFacts.card}
            presence={peerPresence}
            onClose={() => setClientCardOpen(false)}
            onOpenCard={openClientCard}
          />
        ) : null}
        </View>
      </KeyboardAvoidingView>
    </>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  center: { flex: 1, justifyContent: 'center', alignItems: 'center', backgroundColor: P.bg },
  container: { flex: 1, backgroundColor: P.bg },
  withPanel: { flex: 1, flexDirection: 'row' },
  chatColumn: { flex: 1, minWidth: 0 },

  /**
   * Шапка — столбец из строк, а не одна строка с переносом.
   *
   * Перенос (flexWrap) решал браузер по остатку места, а места остаётся
   * разное — от длины имени и названия заказа. Отсюда и разный вид у разных
   * переписок: где-то имя над заказом, где-то рядом, где-то сжато до одной
   * буквы. Строки заданы явно, и вид у всех переписок один.
   */
  chatHead: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    gap: Space.sm,
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.md - 1,
    borderBottomWidth: 1,
    borderBottomColor: P.line,
    backgroundColor: P.surface,
  },
  chatHeadMain: { flexDirection: 'row', alignItems: 'center', gap: Space.md },
  chatHeadRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm + 2 },
  // Портрет вырос с 26 до 34: на нём теперь горит точка присутствия, а на
  // портрете в 26 точек она была бы больше четверти лица
  chatHeadFace: { position: 'relative' },
  chatHeadAvatar: { width: 34, height: 34, borderRadius: 17, backgroundColor: P.lineSoft },
  chatHeadAvatarEmpty: { alignItems: 'center', justifyContent: 'center' },
  chatHeadInitial: { ...T.meta, fontSize: 14, color: P.muted, fontFamily: FontFamily.medium },
  chatHeadWho: { flex: 1, flexShrink: 1 },
  chatHeadNameRow: { flexDirection: 'row', alignItems: 'center', gap: Space.xs + 2 },
  chatHeadText: { flex: 1, minWidth: 0, gap: 1 },
  chatHeadName: { ...T.meta, fontSize: 14.5, color: P.ink, fontFamily: FontFamily.semibold },
  chatHeadSub: { ...T.meta, fontSize: 12, color: P.faint },

  // Ссылка на заказ — обводкой, не заливкой: на экране чата главное действие
  // это отправка сообщения, и спорить с ним нечему
  /**
   * Кнопка заказа уступает ширину, а не выезжает за край.
   *
   * Стояло `flexShrink: 0` — «не сжимайся», — и на телефоне кнопка с
   * названием заказа («Заказ №1035 · интимные носочки хочется») уходила за
   * правый край экрана вместе с половиной подписи. Обрезать подпись честнее,
   * чем обрезать саму кнопку: по ней ещё и нажимать.
   */
  orderLink: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs,
    height: 34,
    paddingHorizontal: Space.md,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    flexShrink: 1,
    minWidth: 0,
  },
  // Отдельной строкой заказ занимает её целиком: место есть, а обрезанное
  // название заказа — единственное, по чему переписка отличается от других
  orderLinkNarrow: { alignSelf: 'stretch', justifyContent: 'space-between' },
  orderLinkPressed: { backgroundColor: P.bgSoft },
  // Кнопка с подписью: та же высота и рамка, что у кнопки заказа рядом
  peerBtn: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.xs + 2,
    height: 34,
    paddingHorizontal: 11,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.sm,
    flexGrow: 0,
    flexShrink: 0,
  },
  peerBtnOn: { backgroundColor: P.fill, borderColor: P.fill },
  peerBtnText: { ...T.meta, fontSize: 12.5, color: P.ink, fontFamily: FontFamily.medium },
  peerBtnTextOn: { color: P.onFill },
  orderLinkText: {
    ...T.meta,
    flexShrink: 1,
    minWidth: 0,
    fontSize: 12.5,
    color: P.ink,
    fontFamily: FontFamily.medium,
  },

  attachBackdrop: { position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, zIndex: 25 },
  attachMenuFrame: {
    position: 'absolute',
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.sm + 2,
    zIndex: 30,
  },
  attachMenu: {
    alignSelf: 'flex-start',
    minWidth: 190,
    backgroundColor: P.bg,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
    overflow: 'hidden',
  },
  attachItem: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.md + 1,
  },
  attachItemText: { ...T.meta, color: P.ink, fontSize: 14.5, fontFamily: FontFamily.medium },
  attachDivider: { height: 1, backgroundColor: P.lineSoft },
  // Колонка ограничена: на мониторе переписка растягивалась во всю ширину,
  // и одно сообщение висело в пустоте
  list: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.lg - 2,
    paddingVertical: Space.md,
  },
  dateWrap: { alignItems: 'center', marginVertical: Space.sm },
  // Дата — белая пилюля в тонкой рамке, как в макете
  dateChip: {
    fontFamily: FontFamily.regular,
    fontSize: 11.5,
    color: P.faint,
    backgroundColor: P.surface,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.md,
    paddingVertical: 3,
    overflow: 'hidden',
  },
  emptyWrap: { transform: [{ scaleY: -1 }] }, // компенсируем inverted, чтобы текст не был вверх ногами
  empty: { ...T.meta, textAlign: 'center', marginTop: Space.xxl + Space.sm },
  bubble: { maxWidth: '100%', borderRadius: 16, paddingHorizontal: Space.md + 1, paddingVertical: Space.sm + 1, gap: 2 },
  // Свои сообщения чёрные, а не бордовые: бордо — цвет действия, и если им
  // залить половину переписки, он перестанет что-либо значить.
  bubbleMine: { backgroundColor: P.bubble },
  bubbleTheirs: { backgroundColor: P.surface, borderWidth: 1, borderColor: P.line },
  tailMine: { borderBottomRightRadius: 5 },
  tailTheirs: { borderBottomLeftRadius: 5 },
  textMine: { fontFamily: FontFamily.regular, color: P.onBubble, fontSize: 14.5, lineHeight: 20 },
  textTheirs: { fontFamily: FontFamily.regular, color: P.ink, fontSize: 14.5, lineHeight: 20 },
  metaRow: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-end', gap: 4, marginTop: 1 },
  time: { fontFamily: FontFamily.regular, fontSize: 10.5 },
  timeMine: { color: P.onBubbleSoft },
  timeTheirs: { color: P.faint },
  error: { ...T.meta, color: P.danger, paddingHorizontal: Space.lg, paddingBottom: Space.xs },
  templates: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.sm + 2,
    paddingBottom: Space.sm,
    gap: Space.xs,
  },
  templatesToggle: {
    alignSelf: 'flex-start',
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    minHeight: 40,
    paddingHorizontal: Space.md,
    borderRadius: Radius.sm,
  },
  templatesScroll: {
    flexGrow: 0,
    flexShrink: 0,
    borderRadius: Radius.lg,
    borderWidth: 1,
    borderColor: P.line,
    backgroundColor: P.surface,
  },
  templatesList: { gap: Space.xs, padding: Space.xs },
  template: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: Space.md,
    paddingVertical: Space.sm,
    borderRadius: Radius.sm,
    backgroundColor: P.bgSoft,
  },
  templateText: { ...T.meta, fontSize: 13, color: P.ink2 },
  inputRow: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'flex-end',
    gap: Space.sm - 2,
    paddingHorizontal: Space.sm + 2,
    paddingTop: Space.sm,
    borderTopWidth: 1,
    borderTopColor: P.line,
  },
  iconBtn: { width: 38, height: 42, alignItems: 'center', justifyContent: 'center' },
  input: {
    flex: 1,
    borderRadius: Radius.pill,
    borderWidth: 1,
    borderColor: P.line,
    paddingHorizontal: Space.lg,
    paddingVertical: Space.sm + 2,
    fontFamily: FontFamily.regular,
    // 16 — иначе Safari на iPhone увеличивает страницу при фокусе
    fontSize: 16,
    color: P.ink,
    backgroundColor: P.surface,
    maxHeight: 120,
    minHeight: 42,
  },
  // Отправка — единственное бордовое пятно в чате
  sendBtn: {
    width: 42,
    height: 42,
    borderRadius: 21,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
  },
  /**
   * Выключенное — заливкой линии, а не прозрачностью: полупрозрачная
   * бордовая кнопка читается как «не дорисовалось», и по ней жмут ещё раз.
   */
  disabled: { backgroundColor: P.line },

  msgWrap: {},
  wrapMine: { alignSelf: 'flex-end', alignItems: 'flex-end', maxWidth: '82%' },
  wrapTheirs: { alignSelf: 'flex-start', alignItems: 'flex-start', maxWidth: '82%' },
  bubbleDeleted: { backgroundColor: P.bgSoft, borderWidth: 1, borderColor: P.line },
  deletedText: { fontFamily: FontFamily.regular, fontSize: 13.5, color: P.faint, fontStyle: 'italic' },

  replyQuote: { borderLeftWidth: 2, paddingLeft: Space.sm, paddingVertical: 1, marginBottom: Space.xs },
  replyQuoteMine: { borderLeftColor: P.onBubbleLine },
  replyQuoteTheirs: { borderLeftColor: P.line },
  replyLine: { fontSize: 12 },
  replyName: { fontFamily: FontFamily.semibold, fontSize: 12, color: P.ink },
  replySnippet: { fontFamily: FontFamily.regular, fontSize: 12, color: P.muted },
  replyOnDark: { color: P.onBubbleSoft },
  edited: { fontFamily: FontFamily.regular, fontSize: 10.5, fontStyle: 'italic' },

  reactionRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 4, marginTop: 3 },
  reactionChip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    backgroundColor: P.surface,
    borderRadius: Radius.pill,
    paddingHorizontal: Space.sm,
    paddingVertical: 3,
    borderWidth: 1,
    borderColor: P.line,
  },
  reactionChipMine: { backgroundColor: P.brandTint, borderColor: P.brand },
  reactionEmoji: { fontSize: 13 },
  reactionCount: { fontFamily: FontFamily.semibold, fontSize: 11.5, color: P.muted },
  reactionCountMine: { color: P.brandOnTint },

  replyFrame: {
    width: '100%',
    maxWidth: ContentWidth,
    alignSelf: 'center',
    paddingHorizontal: Space.sm + 2,
    paddingBottom: Space.sm,
  },
  replyBar: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm + 2,
    paddingStart: Space.md,
    paddingEnd: Space.xs,
    paddingVertical: Space.xs,
    backgroundColor: P.bgSoft,
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.md,
  },
  replyBarBody: { flex: 1, minWidth: 0 },
  replyClose: { width: 40, height: 40, borderRadius: Radius.md, alignItems: 'center', justifyContent: 'center' },
  replyBarTitle: { fontFamily: FontFamily.semibold, fontSize: 11.5, color: P.ink },
  replyBarText: { fontFamily: FontFamily.regular, fontSize: 12.5, color: P.muted },

  menuBackdrop: {
    flex: 1,
    backgroundColor: 'rgba(0,0,0,0.35)',
    alignItems: 'center',
    justifyContent: 'center',
    padding: Space.xl,
  },
  menuSheet: {
    minWidth: 214,
    backgroundColor: P.bg,
    borderRadius: Radius.lg,
    overflow: 'hidden',
    paddingVertical: Space.xs,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.18,
    shadowRadius: 24,
    elevation: 12,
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
}));
