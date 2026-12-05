import { getUnreadByUser } from '@/features/admin/alerts';
import { getAdminSupportChannels } from '@/features/admin/support-admin';
import { getSupportMessages } from '@/features/support/support';
import { supabase } from '@/lib/supabase';

/** Единственная переписка, у которой нет заказа: разговор с площадкой */
export const SUPPORT_ID = 'support';

export const SUPPORT_NAME = 'Поддержка Maestria';

// Одна переписка в списке чатов
export interface Conversation {
  /** id строки списка: id заказа, id прямого чата, SUPPORT_ID либо id человека (у админа) */
  id: string;
  /**
   * Последнее слово за собеседником — значит, ход мой.
   *
   * По нему список поднимает наверх тех, кто ждёт ответа, и ставит на строке
   * пометку. Отдельно от `unread`: прочитанное сообщение без ответа — тоже
   * долг, и как раз его труднее всего заметить.
   */
  lastFromPeer: boolean;
  /**
   * Что за разговор:
   *  order — по заказу, с человеком;
   *  direct — с мастером до заявки, заказа ещё нет;
   *  support — мой разговор с площадкой;
   *  moderation — разговор площадки с человеком (виден только админу).
   */
  kind: 'order' | 'direct' | 'support' | 'moderation';
  orderId: string | null;
  /** Прямая переписка до заявки — только для kind='direct' */
  chatId?: string;
  /** Чей канал открывать — только для moderation */
  peerUserId?: string;
  /** Разбор ещё идёт — только для moderation. Закрытый помечается иначе */
  moderationActive?: boolean;
  /**
   * id собеседника. По нему спрашиваются «был в сети» и признак доверия —
   * сразу на весь список одним запросом, а не по строке на каждую переписку.
   * У поддержки и разбора его нет: там на той стороне площадка.
   */
  peerId: string | null;
  peerName: string;
  peerAvatar: string | null;
  subject: string; // короткое описание заказа — чтобы отличать чаты с одним человеком
  lastText: string;
  /**
   * Фотография из последнего сообщения, если она там была.
   *
   * Переписка про пошив на треть состоит из фотографий: референс, ткань,
   * шов вблизи, готовая вещь. В списке от них оставалось слово «Фото» —
   * самая бесполезная строка из возможных. Миниатюра отвечает на «что там
   * прислали» до того, как чат открыли.
   */
  lastPhoto: string | null;
  lastAt: string;
  unread: number;
}

type PeerRow = { full_name: string; avatar_url: string | null } | null;

function preview(m: { text: string; photo_urls: string[] | null; attachments: unknown[] | null }): string {
  if (m.text) return m.text;
  if (m.photo_urls && m.photo_urls.length) return 'Фото';
  if (m.attachments && m.attachments.length) return 'Файл';
  return 'Сообщение';
}

// Список переписок пользователя: по одной на заказ, где есть сообщения.
// isClient=true → собеседник мастер; иначе клиент. Сортировка — свежие сверху.
/**
 * Подпись чата: «Заказ №1042 · вечернее платье».
 *
 * Раньше здесь было сырое описание заказа — то, что клиент написал в заявке.
 * По нему нельзя понять, какой это заказ, а с одним человеком их может быть
 * несколько. Номер — то самое, за что можно зацепиться и в чате, и в разговоре
 * с поддержкой.
 */
export function orderSubject(number: number | null | undefined, description?: string): string {
  const num = number != null ? `Заказ №${number}` : 'Заказ';
  const desc = description?.trim().replace(/\s+/g, ' ');
  if (!desc) return num;
  const short = desc.length > 40 ? `${desc.slice(0, 40).trimEnd()}…` : desc;
  return `${num} · ${short}`;
}

export async function getConversations(
  userId: string,
  isClient: boolean,
  isAdmin = false,
): Promise<Conversation[]> {
  const peerJoin = isClient
    ? 'master:profiles!orders_master_id_fkey(full_name, avatar_url)'
    : 'client:profiles!orders_client_id_fkey(full_name, avatar_url)';
  const col = isClient ? 'client_id' : 'master_id';
  // Колонка второй стороны: клиент смотрит на мастера, мастер на клиента
  const peerCol = isClient ? 'master_id' : 'client_id';

  const { data: orders } = await supabase
    .from('orders')
    .select(`id, number, description, ${peerCol}, ${peerJoin}`)
    .eq(col, userId);

  const peerByOrder: Record<string, PeerRow> = {};
  const peerIdByOrder: Record<string, string | null> = {};
  const subjectByOrder: Record<string, string> = {};
  for (const o of (orders ?? []) as Record<string, unknown>[]) {
    peerByOrder[o.id as string] = (isClient ? o.master : o.client) as PeerRow;
    peerIdByOrder[o.id as string] = (o[peerCol] as string | null) ?? null;
    subjectByOrder[o.id as string] = orderSubject(o.number as number | null, o.description as string);
  }

  // Прямые переписки с мастером — те, что ещё не уехали в заказ
  const peerChatJoin = isClient
    ? 'master:profiles!direct_chats_master_id_fkey(full_name, avatar_url)'
    : 'client:profiles!direct_chats_client_id_fkey(full_name, avatar_url)';
  const { data: chats } = await supabase
    .from('direct_chats')
    .select(`id, ${peerCol}, ${peerChatJoin}`)
    .eq(col, userId)
    .is('merged_order_id', null);

  const peerByChat: Record<string, PeerRow> = {};
  const peerIdByChat: Record<string, string | null> = {};
  for (const c of (chats ?? []) as Record<string, unknown>[]) {
    peerByChat[c.id as string] = (isClient ? c.master : c.client) as PeerRow;
    peerIdByChat[c.id as string] = (c[peerCol] as string | null) ?? null;
  }

  // все мои сообщения (RLS ограничивает выборку), новые первыми
  const { data: msgs } = await supabase
    .from('messages')
    .select('order_id, chat_id, text, created_at, sender_id, read_at, photo_urls, attachments')
    .order('created_at', { ascending: false });

  const convos: Record<string, Conversation> = {};
  for (const m of (msgs ?? []) as Record<string, unknown>[]) {
    const orderId = (m.order_id as string) ?? null;
    const chatId = (m.chat_id as string) ?? null;
    const id = orderId ?? chatId;
    if (!id) continue; // сообщение без адресата — пропускаем, чтобы не рвать список

    if (!convos[id]) {
      const peer = orderId ? peerByOrder[orderId] : peerByChat[chatId!];
      convos[id] = {
        id,
        kind: orderId ? 'order' : 'direct',
        orderId,
        ...(orderId ? {} : { chatId: chatId! }),
        peerId: orderId ? (peerIdByOrder[orderId] ?? null) : (peerIdByChat[chatId!] ?? null),
        peerName: peer?.full_name ?? 'Собеседник',
        peerAvatar: peer?.avatar_url ?? null,
        // у прямой переписки заказа ещё нет — так и пишем
        subject: orderId ? (subjectByOrder[orderId] ?? '') : 'Вопрос до заявки',
        lastText: preview(m as never),
        lastPhoto: ((m.photo_urls as string[] | null) ?? [])[0] ?? null,
        lastAt: m.created_at as string,
        /* Чьё слово последнее. Сообщения приходят новыми вперёд, поэтому
           здесь, при создании строки, мы держим в руках именно последнее */
        lastFromPeer: (m.sender_id as string) !== userId,
        unread: 0,
      };
    }
    if (m.sender_id !== userId && m.read_at == null) convos[id].unread += 1;
  }

  /**
   * Сверху — те, кто ждёт ответа.
   *
   * Список был просто списком имён по дате последнего сообщения. Мастеру с
   * двумя десятками переписок он не отвечал на единственный вопрос, с которым
   * туда заходят: «кому я ещё не ответил». Непрочитанное видно по значку, а
   * прочитанное, но оставшееся без ответа, не видно никак — и терялось
   * между свежими разговорами, где всё уже сказано.
   *
   * «Ждёт ответа» — это непрочитанное ИЛИ последнее слово за собеседником.
   * Второе важнее: прочитать сообщение и не ответить — самый частый способ
   * потерять заказ.
   *
   * Внутри каждой группы порядок прежний, по времени: свежее выше.
   */
  const waits = (c: Conversation) => c.unread > 0 || c.lastFromPeer;

  const byDate = Object.values(convos).sort((a, b) => {
    if (waits(a) !== waits(b)) return waits(a) ? -1 : 1;
    return a.lastAt < b.lastAt ? 1 : -1;
  });

  // Поддержка всегда первой строкой, даже если писем ещё не было: это
  // единственный способ написать площадке, и искать его в профиле человек
  // не догадается. Из общей сортировки по дате она поэтому исключена.
  const head = [await supportConversation(userId)];

  // У владельца площадки следом идут все его переписки с людьми: разбирать
  // жалобу и отвечать по ней удобнее там же, где остальные разговоры.
  // Свой собственный канал в этот список не попадает — он уже выше.
  if (isAdmin) head.push(...(await moderationConversations(userId)));

  return [...head, ...byDate];
}

/** Переписки площадки с людьми — только для админа */
async function moderationConversations(adminId: string): Promise<Conversation[]> {
  const [channels, unread] = await Promise.all([
    getAdminSupportChannels(adminId),
    getUnreadByUser(),
  ]);

  return channels.map((c) => ({
    id: c.userId,
    kind: 'moderation' as const,
    orderId: null,
    peerUserId: c.userId,
    moderationActive: c.active,
    // Разбор ведёт площадка: «был в сети» и галочка тут ни при чём
    peerId: null,
    peerName: c.name,
    peerAvatar: c.avatar,
    subject: c.subject,
    lastText: c.lastText,
    // Разбор жалобы ведётся словами — миниатюре тут взяться неоткуда
    lastPhoto: null,
    // Поддержка и разборы стоят в начале списка своим порядком, в общую
    // сортировку по «ждёт ответа» они не попадают
    lastFromPeer: false,
    lastAt: c.lastAt,
    // Непрочитанные считаем и здесь: раньше у разборов всегда стоял ноль,
    // и понять, где ждут ответа, можно было только открыв каждый
    unread: unread[c.userId] ?? 0,
  }));
}

/** Строка «Поддержка Maestria» для списка чатов */
async function supportConversation(userId: string): Promise<Conversation> {
  const messages = await getSupportMessages(userId);
  const last = messages[messages.length - 1];
  const lastText = last
    ? last.body || preview({ text: '', photo_urls: last.photo_urls, attachments: last.attachments })
    : null;

  return {
    id: SUPPORT_ID,
    kind: 'support',
    orderId: null,
    peerId: null, // на той стороне площадка, а не человек
    peerName: SUPPORT_NAME,
    peerAvatar: null,
    subject: '',
    lastText: lastText ?? 'Напишите нам, если что-то пошло не так',
    /**
     * У поддержки вложения лежат в своём бакете и подписываются другой
     * функцией. Показать их тем же способом нельзя — получился бы белый
     * квадрат, а ради одной строки списка заводить второй способ незачем.
     */
    lastPhoto: null,
    // Поддержка и разборы стоят в начале списка своим порядком, в общую
    // сортировку по «ждёт ответа» они не попадают
    lastFromPeer: false,
    lastAt: last?.created_at ?? '',
    unread: 0,
  };
}

/**
 * Кто собеседник и о каком заказе идёт речь.
 *
 * Нужно, когда в чат попали не из списка: из уведомления, по ссылке или
 * после перезагрузки страницы. Раньше в таких случаях в шапке было просто
 * «Чат» — человек не понимал, с кем говорит.
 */
/**
 * Шапка ПРЯМОЙ переписки — той, что до заявки.
 *
 * Отдельная функция, потому что getChatHeader умеет только заказы: он
 * спрашивает таблицу orders, а у прямого разговора заказа нет. Из-за этого
 * в такой переписке шапка оставалась пустой — человек писал мастеру и не
 * видел, кому пишет.
 *
 * Имя приходит и параметром ссылки, но одного имени мало: id собеседника
 * нужен, чтобы спросить «был в сети» и открыть его карточку.
 */
export async function getDirectChatHeader(
  chatId: string,
  myUserId: string,
): Promise<{
  peerId: string | null;
  peerName: string;
  peerAvatar: string | null;
  subject: string;
} | null> {
  const { data } = await supabase
    .from('direct_chats')
    .select(
      'client_id, master_id, ' +
        'client:profiles!direct_chats_client_id_fkey(full_name, avatar_url), ' +
        'master:profiles!direct_chats_master_id_fkey(full_name, avatar_url)',
    )
    .eq('id', chatId)
    .maybeSingle();

  if (!data) return null;
  const row = data as unknown as {
    client_id: string | null;
    master_id: string | null;
    client: { full_name: string; avatar_url: string | null } | null;
    master: { full_name: string; avatar_url: string | null } | null;
  };

  // Собеседник — тот из двоих, кто не я
  const iAmClient = row.client_id === myUserId;
  const peer = iAmClient ? row.master : row.client;

  return {
    peerId: (iAmClient ? row.master_id : row.client_id) ?? null,
    peerName: peer?.full_name ?? 'Собеседник',
    peerAvatar: peer?.avatar_url ?? null,
    // Заказа здесь нет и быть не может: разговор идёт до заявки
    subject: '',
  };
}

export async function getChatHeader(
  orderId: string,
  myUserId: string,
): Promise<{
  /** id собеседника: по нему спрашивается «был в сети» */
  peerId: string | null;
  peerName: string;
  peerAvatar: string | null;
  subject: string;
} | null> {
  const { data } = await supabase
    .from('orders')
    .select(
      'number, description, client_id, master_id, ' +
        'client:profiles!orders_client_id_fkey(full_name, avatar_url), ' +
        'master:profiles!orders_master_id_fkey(full_name, avatar_url)',
    )
    .eq('id', orderId)
    .maybeSingle();

  if (!data) return null;
  const row = data as unknown as {
    number: number | null;
    description: string;
    client_id: string | null;
    master_id: string | null;
    client: { full_name: string; avatar_url: string | null } | null;
    master: { full_name: string; avatar_url: string | null } | null;
  };

  // Собеседник — тот из двоих, кто не я
  const iAmClient = row.client_id === myUserId;
  const peer = iAmClient ? row.master : row.client;

  return {
    peerId: (iAmClient ? row.master_id : row.client_id) ?? null,
    peerName: peer?.full_name ?? 'Собеседник',
    peerAvatar: peer?.avatar_url ?? null,
    subject: orderSubject(row.number, row.description),
  };
}
