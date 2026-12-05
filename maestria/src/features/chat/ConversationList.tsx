import { LifeBuoy, MessageCircle, Search, X } from 'lucide-react-native';
import { useEffect, useState } from 'react';
import { FlatList, Platform, Pressable, Text, TextInput, View } from 'react-native';

import { EmptyState } from '@/components/empty-state';
import { PeopleSkeleton } from '@/components/skeletons';
import { OrderPhoto } from '@/components/order-photo';
import { FontFamily, Radius, Space } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { supabase } from '@/lib/supabase';


import { OnlineDot, VerifiedMark } from '@/features/profile/ClientFacts';

import { getConversations, type Conversation } from './conversations';
import { searchMessages, type MessageHit } from './messages';
import { usePeerBadges } from './use-peer-badges';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { InitialsAvatar } from '@/components/initials-avatar';
import { formatStamp } from '@/lib/dates';
import { webHit } from '@/lib/press';

// «14:03» у сегодняшнего, «вчера», дальше — «3 сен». Точки «03.09» в углу
// строки читаются как номер, а не как день.
const formatTime = formatStamp;

/** Пусто и всегда одно и то же: новая пустая карта на каждой отрисовке
 *  заставляла бы список считать себя изменившимся. */
const EMPTY_HITS: Map<string, MessageHit> = new Map();

export function ConversationList({
  isClient,
  selectedId,
  onSelect,
}: {
  isClient: boolean;
  selectedId?: string | null;
  onSelect: (conversation: Conversation) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const { session, isAdmin } = useAuth();
  const [items, setItems] = useState<Conversation[]>([]);
  const [loading, setLoading] = useState(true);

  /**
   * Список пересобирается на каждое новое сообщение.
   *
   * Раньше он читался один раз при открытии виджета: пишешь в чате, а в
   * превью слева висит позавчерашняя фраза, и непрочитанные не убывают.
   * Особенно заметно, когда переписка открыта рядом — список и чат
   * показывали разное.
   *
   * Подписка на обе таблицы: сообщения по заказам и переписка с поддержкой.
   */
  useEffect(() => {
    if (!session) return;
    const userId = session.user.id;

    let active = true;
    const refresh = () => {
      getConversations(userId, isClient, isAdmin).then((c) => {
        if (!active) return;
        setItems(c);
        setLoading(false);
      });
    };
    refresh();

    // Каналы раздельные. Если таблица не включена в публикацию Realtime,
    // подписка на неё не поднимается — и утаскивает за собой всё, что было
    // на том же канале. Так живые сообщения молчали из-за support_messages.
    const suffix = Math.random().toString(36).slice(2);
    const onOrders = supabase
      .channel(`chat-list-orders-${userId}-${suffix}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, refresh)
      .subscribe();

    const onSupport = supabase
      .channel(`chat-list-support-${userId}-${suffix}`)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'support_messages' }, refresh)
      .subscribe();

    /**
     * Подстраховка на случай, когда Realtime молчит.
     *
     * Список короткий и запрашивается дёшево, а «превью отстало от переписки»
     * человек замечает мгновенно и считает поломкой. Двадцать секунд — предел,
     * после которого несоответствие бросается в глаза.
     */
    const timer = setInterval(refresh, 20_000);

    return () => {
      active = false;
      clearInterval(timer);
      supabase.removeChannel(onOrders);
      supabase.removeChannel(onSupport);
    };
  }, [session, isClient, isAdmin]);

  /**
   * Поиск по перепискам.
   *
   * Ищем в двух местах сразу, и это не прихоть. По именам и заказам человек
   * ищет, когда помнит, С КЕМ говорил; по словам сообщений — когда помнит
   * только, О ЧЁМ («мы же договаривались про пуговицы»). Второе случается
   * чаще, а до сих пор не работало ни то ни другое: список чатов был
   * простой лентой, и найти разговор трёхмесячной давности можно было
   * только прокруткой.
   *
   * По именам фильтруем на месте — данные уже здесь, и ответ должен
   * появляться под пальцем. По текстам спрашиваем базу: в списке лежит одна
   * последняя строка каждой переписки, а искомое почти всегда не в ней.
   */
  const [query, setQuery] = useState('');
  /**
   * Находки помним вместе с запросом, которому они принадлежат.
   *
   * Иначе после стирания буквы на экране остаются ответы на прежний запрос,
   * и приходится гасить их отдельным присвоением прямо в эффекте — а это
   * лишняя отрисовка на каждое нажатие клавиши. Пара «запрос и его ответ»
   * отвечает на это сама: не совпало — показывать нечего.
   */
  const [found, setFound] = useState<{ query: string; hits: Map<string, MessageHit> }>({
    query: '',
    hits: new Map(),
  });
  const needle = query.trim().toLowerCase();
  const hits = found.query === needle ? found.hits : EMPTY_HITS;

  useEffect(() => {
    if (!session || needle.length < 2) return;

    let alive = true;
    /**
     * Ждём паузу в наборе.
     *
     * Иначе на слово из семи букв уходит семь запросов, и ответы приходят
     * вразнобой: список успевает мигнуть чужими находками.
     */
    const timer = setTimeout(() => {
      searchMessages(session.user.id, needle).then((rows) => {
        if (!alive) return;
        // Оставляем по одному попаданию на переписку — самое свежее.
        // Список показывает разговоры, а не сообщения: десять строк из
        // одного чата вытеснили бы все остальные
        const byConversation = new Map<string, MessageHit>();
        for (const h of rows) if (!byConversation.has(h.conversationId)) byConversation.set(h.conversationId, h);
        setFound({ query: needle, hits: byConversation });
      });
    }, 250);

    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [session, needle]);

  const shown = needle
    ? items.filter(
        (c) =>
          c.peerName.toLowerCase().includes(needle) ||
          c.subject.toLowerCase().includes(needle) ||
          c.lastText.toLowerCase().includes(needle) ||
          hits.has(c.id),
      )
    : items;

  // «Был в сети» и признак доверия — одним запросом на весь список:
  // по нему решают, кому ответить первым
  const badges = usePeerBadges(
    items.map((c) => c.peerId).filter((id): id is string => !!id),
    isClient,
  );

  return (
    <FlatList
      data={shown}
      keyExtractor={(c) => c.id}
      contentContainerStyle={styles.list}
      keyboardShouldPersistTaps="handled"
      /* Строка поиска едет вместе со списком, а не висит над ним: своей
         полосы она не заслуживает — ищут в чатах не каждый раз */
      ListHeaderComponent={
        items.length === 0 && !query ? null : (
          <View style={styles.searchWrap}>
            <Search size={16} color={P.faint} strokeWidth={1.8} />
            <TextInput
              style={styles.searchInput}
              placeholder="Поиск по перепискам"
              placeholderTextColor={P.faint}
              value={query}
              onChangeText={setQuery}
              returnKeyType="search"
              /* Enter открывает первое найденное — как везде в приложении,
                 где Enter доводит начатое до конца */
              onSubmitEditing={() => {
                if (shown.length > 0) onSelect(shown[0]);
              }}
            />
            {query ? (
              <Pressable onPress={() => setQuery('')} hitSlop={8} style={webHit(8)} accessibilityLabel="Очистить поиск">
                <X size={16} color={P.faint} strokeWidth={2} />
              </Pressable>
            ) : null}
          </View>
        )
      }
      ListEmptyComponent={
        /* Заготовка вместо колеса: колесо говорит «ждите», заготовка — «вот
           что сейчас появится». Список переписок при этом не прыгает: строки
           встают на те же места, где через мгновение будут настоящие */
        loading ? (
          <PeopleSkeleton count={5} />
        ) : query ? (
          <EmptyState
            icon={Search}
            title="Ничего не нашлось"
            hint="Попробуйте имя мастера, номер заказа или слово из сообщения."
          />
        ) : (
          <EmptyState icon={MessageCircle} title="Чатов пока нет" hint="Здесь появятся переписки по вашим заказам." />
        )
      }
      renderItem={({ item }) => {
        const active = item.id === selectedId;
        const support = item.kind === 'support';
        const moderation = item.kind === 'moderation';
        return (
          <Pressable
            style={[styles.row, active && styles.rowActive]}
            onPress={() => onSelect(item)}
          >
            {/* Поддержку отличаем значком и бордовой подложкой: это не человек,
                а площадка, и путать её с мастером нельзя */}
            {support || (moderation && !item.peerAvatar) ? (
              <View style={[styles.avatar, styles.avatarSupport]}>
                <LifeBuoy size={20} color={P.brand} strokeWidth={1.8} />
              </View>
            ) : (
              /* Портрет с точкой присутствия в углу. Точка на портрете, а не
                 у имени: в списке глаз идёт по левому краю, и «кто сейчас
                 здесь» считывается до чтения имён. Обводка цветом строки —
                 иначе зелёное пятно сливается с тёмной фотографией */
              <View style={styles.avatarWrap}>
                {/* Кружок цветной, а цвет из имени: список переписок читался
                    строчками без лиц, все портреты были одинаково серыми */}
                <InitialsAvatar url={item.peerAvatar} name={item.peerName} size={42} />
                {/* Точка присутствия — общая с остальными экранами, размер
                    считается от портрета (см. OnlineDot) */}
                <OnlineDot presence={item.peerId ? badges.presence[item.peerId] ?? null : null} size={44} />
              </View>
            )}
            <View style={styles.mid}>
              <View style={styles.nameRow}>
                {/* Имя без «· Заказ №1042»: вместе они не помещались, и
                    обрезалось как раз имя. Заказ ушёл в третью строку.
                    У непрочитанного имя жирнее — по списку видно, где ждут */}
                <Text
                  style={[styles.name, item.unread > 0 && styles.nameUnread]}
                  numberOfLines={1}
                >
                  {item.peerName}
                </Text>
                {/* Галочка тихая и та же, что на экране заказа: «с этим
                    именем всё в порядке». У клиента она про мастера — его
                    уровень доверия, у мастера про клиента — телефон и
                    доведённый до конца заказ */}
                <VerifiedMark verified={!!item.peerId && badges.verified.has(item.peerId)} />
                {/* Метка следует за разбором: пока жалоба открыта — бордовая
                    «разбор», после закрытия — тихая «закрыт». Раньше она
                    висела одинаковой всегда, и закрытое дело выглядело живым */}
                {moderation ? (
                  <Text style={[styles.tag, !item.moderationActive && styles.tagDone]}>
                    {item.moderationActive ? 'разбор' : 'закрыт'}
                  </Text>
                ) : null}
              </View>
              {/* Из-за какой жалобы разговор — отдельной строкой: в имени
                  это не помещается, а без неё непонятно, о чём речь */}
              {moderation && item.subject ? (
                <Text style={styles.reason} numberOfLines={1}>
                  {item.subject}
                </Text>
              ) : null}
              {/* Когда нашли по словам сообщения, показываем найденное, а
                  не последнюю фразу: человек должен увидеть, ЗА ЧТО эта
                  переписка попала в ответ, иначе список выглядит случайным */}
              <Text style={[styles.preview, item.unread > 0 && styles.previewUnread]} numberOfLines={1}>
                {hits.get(item.id)?.text ?? item.lastText}
              </Text>
              {/* По какому заказу разговор. У переписки до заявки заказа нет,
                  и молчать об этом нельзя: иначе непонятно, почему один
                  разговор с мастером ведёт в заказ, а другой — никуда */}
              {!moderation && !support ? (
                <Text style={styles.subject} numberOfLines={1}>
                  {item.subject || 'Без заказа'}
                </Text>
              ) : null}
            </View>
            {/* Миниатюра последнего присланного фото.
                В списке от фотографии оставалось слово «Фото» — самая
                бесполезная строка из возможных: человек открывал чат, чтобы
                узнать, что именно прислали. Теперь видно сразу. */}
            {item.lastPhoto ? (
              <OrderPhoto url={item.lastPhoto} style={styles.lastPhoto} />
            ) : null}

            <View style={styles.right}>
              <Text style={styles.time}>{item.lastAt ? formatTime(item.lastAt) : ''}</Text>
              {item.unread > 0 ? (
                <View style={styles.badge}>
                  <Text style={styles.badgeText}>{item.unread}</Text>
                </View>
              ) : /* Прочитано, но ответа не было — а список поднял эту строку
                     наверх. Без пометки такой порядок читался бы как сбой:
                     разговор без единого значка стоит выше свежего */
              item.lastFromPeer && !support && !moderation ? (
                <Text style={styles.waiting}>ждёт ответа</Text>
              ) : null}
            </View>
          </Pressable>
        );
      }}
    />
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  list: { paddingBottom: Space.md },

  searchWrap: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.sm,
    height: 40,
    marginHorizontal: Space.lg,
    marginBottom: Space.sm,
    paddingHorizontal: Space.md,
    borderRadius: Radius.md,
    backgroundColor: P.bgSoft,
  },
  searchInput: {
    flex: 1,
    minWidth: 0,
    ...T.meta,
    // 16, а не 14: Safari на iPhone насильно увеличивает страницу, когда
    // кегль поля меньше шестнадцати, — как во всех остальных полях поиска
    fontSize: 16,
    // Поле растягиваем на всю высоту рамки. Без этого сам ввод был высотой
    // в строку текста (21 точка), а рамка вокруг — 46–52: нажатие по рамке
    // выше или ниже строки в браузере не ставило курсор, и казалось, что
    // поле не реагирует
    alignSelf: 'stretch',
    color: P.ink,
    // Браузер рисует полю свою синюю рамку по нажатию — она чужая этому
    // экрану: поле и так обведено подложкой. Тот же приём, что в остальных
    // полях приложения (см. components/form.tsx)
    ...(Platform.OS === 'web' ? ({ outlineStyle: 'none' } as object) : null),
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Space.md,
    paddingVertical: Space.md,
    paddingHorizontal: Space.lg - 2,
    borderBottomWidth: 1,
    borderBottomColor: P.lineSoft,
  },
  // Открытый чат — тёплая подложка, а не голубая заливка
  // Выбранная строка — бордовым оттенком, а не подложкой: у поддержки
  // подложка своя, и две серые зоны рядом не различались
  rowActive: { backgroundColor: P.brandTint },
  avatarWrap: { position: 'relative' },
  avatar: { width: 42, height: 42, borderRadius: 21, backgroundColor: P.lineSoft },
  /**
   * Точка присутствия в углу портрета.
   *
   * Десять точек вместе с обводкой — меньше на фотографии не видно, больше
   * начинает спорить с портретом. Обводка цветом строки, а не белым:
   * выбранная строка подсвечена бордовым в разбавлении, и белое кольцо на
   * ней выглядело бы дыркой.
   */
  onlineDot: {
    position: 'absolute',
    right: -1,
    bottom: -1,
    width: 10,
    height: 10,
    borderRadius: 5,
    backgroundColor: P.success,
    borderWidth: 2,
    borderColor: P.bg,
  },
  onlineDotActive: { borderColor: P.brandTint },
  // Квадратом, а не кружком: кружок — это человек, квадрат — вещь.
  // Рядом с круглым портретом собеседника разница читается сразу
  lastPhoto: { width: 38, height: 38, borderRadius: Radius.sm, backgroundColor: P.lineSoft },
  avatarSupport: { alignItems: 'center', justifyContent: 'center', backgroundColor: P.brandTint },
  mid: { flex: 1, gap: 2 },
  nameRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },
  // Метка «админ» — обводкой, а не заливкой: это пояснение, а не действие
  tag: {
    ...T.meta,
    fontSize: 10,
    color: P.brandOnTint,
    fontFamily: FontFamily.semibold,
    borderWidth: 1,
    borderColor: P.brand,
    borderRadius: Radius.pill,
    paddingHorizontal: 6,
    paddingVertical: 1,
  },
  tagDone: { color: P.faint, borderColor: P.line },
  // Без рамки и без бордового: это не событие, а напоминание. Рамка
  // поставила бы его вровень со значком непрочитанного, которого здесь нет
  waiting: { ...T.meta, fontSize: 10.5, color: P.muted },
  name: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold, flexShrink: 1 },
  subject: { fontFamily: FontFamily.regular, fontSize: 11, color: P.faint, marginTop: 1 },
  nameUnread: { fontFamily: FontFamily.semibold },
  reason: { ...T.meta, fontSize: 11.5, color: P.brandOnTint },
  preview: { ...T.meta, fontSize: 12.5 },
  previewUnread: { color: P.ink, fontFamily: FontFamily.medium },
  right: { alignItems: 'flex-end', gap: Space.xs + 2 },
  time: { fontFamily: FontFamily.regular, fontSize: 11, color: P.faint },
  badge: {
    minWidth: 18,
    height: 18,
    borderRadius: 9,
    backgroundColor: P.brand,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 5,
  },
  badgeText: { fontFamily: FontFamily.semibold, color: P.onBrand, fontSize: 10.5 },
}));
