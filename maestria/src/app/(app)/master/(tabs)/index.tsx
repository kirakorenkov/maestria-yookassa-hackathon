import { useFocusEffect, useRouter } from 'expo-router';
import {
  ArrowRight,
  CalendarCheck,
  ChevronRight,
  Clock,
  MessageSquare,
  Plus,
  Scissors,
  Shirt,
  type LucideIcon,
} from 'lucide-react-native';
import { useCallback, useState } from 'react';
import { Pressable, ScrollView, Text, useWindowDimensions, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { InitialsAvatar } from '@/components/initials-avatar';
import { OrderPhoto } from '@/components/order-photo';
import { ThumbImage } from '@/components/thumb-image';
import { DocumentsBadge } from '@/components/documents-badge';
import { Toggle } from '@/components/toggle';
import { formatRating, Stars } from '@/components/rating';
import { CardsSkeleton } from '@/components/skeletons';
import { FontFamily, Radius, Space, WideScreen } from '@/constants/design';
import { useAuth } from '@/features/auth/auth-context';
import { useScrollTop } from '@/hooks/use-scroll-top';
import { getFreeSlots, getMasterBookings } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';
import { profileSteps, type ProfileStep } from '@/features/masters/completeness';
import { getMyMasterProfile, getPortfolio, setAcceptsOrders } from '@/features/masters/masters';
import { type MasterProfile, type PortfolioItem } from '@/features/masters/types';
import { earnings, money } from '@/features/orders/earnings';
import { itemLabel } from '@/features/orders/item-label';
import { formatWhen, formatWhenDay, parseDay } from '@/lib/dates';
import { getIncomingOrders, type OrderWithClient } from '@/features/orders/orders';
import { formatWaiting } from '@/features/orders/response-time';
import { deadlineWhen } from '@/features/orders/status';
import { ReviewItem } from '@/features/reviews/ReviewItem';
import { getMasterReviews, type ReviewWithAuthor } from '@/features/reviews/reviews';
import { makeStyles, useTheme } from '@/features/theme/theme';
import { webHit } from '@/lib/press';

/**
 * Главная мастера.
 *
 * Логика экрана была продумана и раньше — переделана подача. Всё, кроме двух
 * цифр, рисовалось одним приёмом: значок, строка, шеврон, линия. Пятнадцать
 * таких полос подряд, и «клиент ждёт ответа третий день» весило ровно
 * столько же, сколько «Моя карточка».
 *
 * Порядок теперь задают деньги и очередь, а не список разделов:
 *
 *  1. Заявка, которая ждёт ответа, — целиком, с текстом и кнопкой «Ответить»
 *     прямо здесь. Про заявки экран говорил четырежды разом (строка «что
 *     дальше», цифра в сводке, карточки «требует внимания», надпись на
 *     кнопке) — осталось одно место.
 *  2. Деньги за месяц крупно — то, за чем сюда и заходят; раньше они лежали
 *     предпоследней строкой блока «Статистика».
 *  3. «В работе» — карточками с обложкой и полосой срока: содержание дня
 *     мастера, а не число `counts.active`.
 *  4. Неделя, готовность профиля и последний отзыв — ниже, спокойно.
 *
 * Переключатель «Принимаю заказы» уехал в шапку, к имени: это состояние
 * мастера, а не пункт списка переходов.
 */
export default function MasterHomeScreen() {
  const styles = useStyles();
  const { P } = useTheme();
  const router = useRouter();
  const scrollTop = useScrollTop();
  const insets = useSafeAreaInsets();
  const { profile, session } = useAuth();
  const { width } = useWindowDimensions();
  const wide = width >= WideScreen;

  const [loading, setLoading] = useState(true);
  const [reviews, setReviews] = useState<ReviewWithAuthor[]>([]);
  const [orders, setOrders] = useState<OrderWithClient[]>([]);
  const [bookings, setBookings] = useState<Record<string, FittingSlot>>({});
  const [master, setMaster] = useState<MasterProfile | null>(null);
  const [works, setWorks] = useState<PortfolioItem[]>([]);
  const [freeSlots, setFreeSlots] = useState<FittingSlot[]>([]);
  const [pauseError, setPauseError] = useState<string | null>(null);

  /**
   * Момент, от которого экран считает время: «ждёт 3 часа», «3 дня до
   * сдачи», прошедшие примерки.
   *
   * Отдельным состоянием, а не `Date.now()` по месту. Во-первых, читать часы
   * во время отрисовки нельзя: перерисовка может случиться когда угодно, и
   * подписи начнут разъезжаться сами собой. Во-вторых, так весь экран
   * считает от одного мгновения, а не каждая строка от своего.
   */
  const [now, setNow] = useState(() => Date.now());

  useFocusEffect(
    useCallback(() => {
      if (!session) return;
      const uid = session.user.id;

      /**
       * Ответ, пришедший после ухода с экрана, выбрасываем.
       *
       * Экран перезапрашивает данные при каждом возврате на него, и запрос,
       * начатый до ухода, доезжает уже к чужому экрану: React ругается на
       * обновление состояния снятого компонента, а в худшем случае старый
       * ответ затирает свежий.
       */
      let alive = true;

      Promise.all([
        getIncomingOrders(uid),
        getMasterReviews(uid),
        getMasterBookings(uid),
        getMyMasterProfile(uid),
        getPortfolio(uid),
        getFreeSlots(uid),
      ])
        .then(([ord, revs, books, mp, port, slots]) => {
          if (!alive) return;
          setNow(Date.now());
          setOrders(ord);
          setReviews(revs);
          setBookings(books);
          setMaster(mp);
          setWorks(port);
          setFreeSlots(slots);
          setLoading(false);
        })
        .catch(() => {
          // Связи нет — показываем экран с тем, что уже есть, вместо вечного
          // скелетона: пустая главная честнее бесконечной загрузки
          if (alive) setLoading(false);
        });

      return () => {
        alive = false;
      };
    }, [session]),
  );

  // Ответ вписываем в уже загруженный список — блок обновляется на месте
  const applyReply = useCallback((reviewId: string, text: string) => {
    setReviews((prev) =>
      prev.map((r) =>
        r.id === reviewId
          ? { ...r, master_reply: text, master_reply_at: new Date().toISOString() }
          : r,
      ),
    );
  }, []);

  /**
   * Пауза приёма заявок — переключателем на месте.
   *
   * Меняем сразу на экране и только одно поле: `setAcceptsOrders` пишет
   * `accepts_orders` точечно, не трогая остальную карточку. Показываем новое
   * состояние не дожидаясь ответа базы — переключатель, который думает
   * полсекунды, кажется сломанным, — а если база откажет, возвращаем всё
   * назад и говорим об этом словами.
   */
  const togglePause = async (accepts: boolean) => {
    if (!session || !master) return;
    setPauseError(null);
    setMaster({ ...master, accepts_orders: accepts });
    const { error } = await setAcceptsOrders(session.user.id, accepts);
    if (error) {
      setMaster({ ...master, accepts_orders: !accepts });
      setPauseError('Не удалось сохранить. Проверьте связь и попробуйте ещё раз.');
    }
  };

  const openOrder = (id: string) =>
    router.push({
      pathname: '/(app)/master/order-details/[orderId]',
      params: { orderId: id },
    });

  const openChat = (id: string) =>
    router.push({ pathname: '/(app)/master/chat/[orderId]', params: { orderId: id } });

  if (loading) {
    return (
      <ScrollView contentContainerStyle={[styles.container, { paddingTop: insets.top + Space.lg }]}>
        <CardsSkeleton count={3} />
      </ScrollView>
    );
  }

  const firstName = profile?.full_name?.trim().split(' ')[0] ?? '';
  const pending = orders.filter((o) => o.status === 'pending');
  const working = orders.filter((o) => o.status === 'accepted' || o.status === 'in_progress');
  const overdueCount = (() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    return working.filter((o) => o.deadline && parseDay(o.deadline) < start).length;
  })();
  const earned = earnings(orders);
  const avgRating =
    reviews.length > 0 ? reviews.reduce((s, r) => s + r.rating, 0) / reviews.length : null;

  const steps = profileSteps(profile, master, works.length);
  const stepsLeft = steps.filter((s) => !s.done);

  // Ближайшие примерки: только будущие и по возрастанию времени
  const fittings = Object.entries(bookings)
    .map(([orderId, slot]) => {
      const order = orders.find((o) => o.id === orderId);
      return {
        orderId,
        at: new Date(slot.starts_at),
        clientName: order?.client?.full_name ?? 'Клиент',
        number: order?.number,
      };
    })
    .filter((f) => f.at.getTime() > now)
    .sort((a, b) => a.at.getTime() - b.at.getTime());

  /**
   * Что впереди: примерки и сроки сдачи одним списком по времени.
   *
   * Вместе, а не двумя блоками: и то и другое — день, к которому надо
   * успеть. Разложенные по разным углам, они заставляли мастера складывать
   * расписание в уме.
   *
   * Показываем три ближайших дела. Дальше — уже не «что впереди», а
   * расписание; для него есть «Моя загрузка».
   */
  const upcoming: Upcoming[] = [
    ...fittings.map((f) => ({
      key: `fit-${f.orderId}`,
      orderId: f.orderId,
      at: f.at,
      kind: 'fitting' as const,
      text: `Примерка · ${f.clientName}${f.number ? `, заказ №${f.number}` : ''}`,
    })),
    ...working
      .filter((o) => o.deadline)
      .map((o) => {
        const [y, m, d] = o.deadline!.split('-').map(Number);
        return {
          key: `due-${o.id}`,
          orderId: o.id,
          at: new Date(y, m - 1, d),
          kind: 'deadline' as const,
          text: `Сдать · ${itemLabel(o.description, 28)}`,
        };
      })
      // Просроченное сюда не берём: «что впереди» про будущее, а
      // опоздание видно на самой карточке заказа — красной полосой срока
      .filter((o) => o.at.getTime() >= new Date().setHours(0, 0, 0, 0)),
  ]
    .sort((a, b) => a.at.getTime() - b.at.getTime())
    .slice(0, 3);


  // Совсем новый мастер: заявок не было ни одной. Тогда деньги и работа —
  // пустые обещания, и единственная его задача сейчас — профиль
  const isNew = orders.length === 0;

  const profileBlock =
    stepsLeft.length > 0 ? (
      <ProfileBlock steps={steps} left={stepsLeft} onOpen={(r) => router.push(r as never)} />
    ) : null;

  /**
   * Отзывов столько, сколько экрану нужно.
   *
   * Когда наверху заявки и три заказа, довольно одного: он там напоминание,
   * а не чтение. Когда сверху один заказ, экран заканчивается на середине
   * монитора — и три отзыва оказываются не «заполнением», а тем, что мастеру
   * и правда интересно перечитать. Правило то же, что у карточек заказов:
   * подача зависит от того, сколько на экране всего остального.
   */
  const busyScreen = pending.length > 0 || working.length > 2;
  const shownReviews = reviews.slice(0, busyScreen ? 1 : 3);

  const reviewBlock =
    reviews.length > 0 ? (
      <View style={styles.block}>
        <Text style={styles.label}>
          {shownReviews.length > 1 ? 'Отзывы' : 'Последний отзыв'}
        </Text>
        {shownReviews.map((r) => (
          <ReviewItem key={r.id} review={r} canReply onReplied={applyReply} compact />
        ))}
      </View>
    ) : null;

  /**
   * Заказы в работе — отдельной переменной: место у блока разное.
   *
   * Когда заявок нет, он встаёт в левую колонку рядом с деньгами. Иначе
   * денежная полоса растягивается во всю ширину, под ней начинается ещё
   * один ярус, и экран читается лесенкой широких полос с воздухом справа.
   * Когда заявки есть, наверху они, а работа идёт ярусом ниже.
   */
  const workBlock =
    working.length > 0 ? (
        <View style={styles.block}>
          <View style={styles.blockHead}>
            <Text style={styles.label}>В работе · {working.length}</Text>
            <Underlined
              label={wide ? 'Все заказы' : 'Все'}
              onPress={() => router.push('/(app)/master/(tabs)/orders')}
            />
          </View>

          {wide && working.length > 2 ? (
            /* Три и больше — плиткой в ряд: ряд заполнен, и все вещи видно
               разом, как в макете */
            <View style={styles.workRow}>
              {working.slice(0, 4).map((o) => (
                <WorkCard
                  key={o.id}
                  order={o}
                  fittingAt={bookings[o.id]?.starts_at}
                  onPress={() => openOrder(o.id)}
                />
              ))}
            </View>
          ) : wide ? (
            /* Один-два заказа — карточка во всю ширину.
               Так и должно быть: у мастера почти всегда один-два заказа, а
               плитка, рассчитанная на трёх, при одном оставляла три четверти
               строки пустыми — заказ, ради которого человек сюда зашёл,
               занимал угол экрана. Когда места много, оно уходит не в
               пустоту, а в дело: обложка крупнее, видно описание, срок и
               действия. */
            <View style={styles.workStack}>
              {working.slice(0, 2).map((o) => (
                <WorkCardWide
                  key={o.id}
                  order={o}
                  fittingAt={bookings[o.id]?.starts_at}
                  onOpen={() => openOrder(o.id)}
                  onChat={() => openChat(o.id)}
                />
              ))}
            </View>
          ) : working.length <= 2 ? (
            /* На телефоне то же правило: один-два заказа — карточка во всю
               ширину, обложкой сверху. Лента из одной карточки шириной в
               полтораста точек оставляла справа пустое поле вдвое шире
               самой карточки */
            <View style={styles.workStack}>
              {working.map((o) => (
                <WorkCardWide
                  key={o.id}
                  order={o}
                  fittingAt={bookings[o.id]?.starts_at}
                  onOpen={() => openOrder(o.id)}
                  onChat={() => openChat(o.id)}
                  stacked
                />
              ))}
            </View>
          ) : (
            /* Три и больше — лента вбок: единственный способ показать их
               обложками на узком экране. Третья карточка нарочно
               выглядывает из-за края, так видно, что лента прокручивается */
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={styles.workStrip}
            >
              {working.map((o) => (
                <WorkCard
                  key={o.id}
                  order={o}
                  fittingAt={bookings[o.id]?.starts_at}
                  onPress={() => openOrder(o.id)}
                  narrow
                />
              ))}
            </ScrollView>
          )}
        </View>
    ) : null;

  /**
   * Лента работ — отдельной переменной: место у неё разное.
   *
   * На мониторе она идёт своим ярусом под верхним рядом. На телефоне —
   * сразу под заказом, ДО денег и календаря: там всё выстроено в один
   * столбец, и лента, стоящая третьей, уезжала за нижний край экрана.
   * Портфолио — единственное на этом экране, где есть на что смотреть, и
   * прятать его под прокрутку значит оставить телефон без картинки вовсе.
   */
  const worksBlock =
    works.length > 0 ? (
        <View style={styles.block}>
          <View style={styles.blockHead}>
            <Text style={styles.label}>Мои работы · {works.length}</Text>
            <Underlined
              label="Портфолио"
              onPress={() => router.push('/(app)/master/(tabs)/portfolio')}
            />
          </View>
          {/* Портфолио на главной — не украшение: это витрина, по которой
              мастера выбирают, и он должен видеть её так же часто, как
              заказы. Раньше на него звала кнопка вполовину экрана — от неё
              в макете отказались, и правильно: звать надо не кнопкой, а
              самими работами */}
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.worksStrip}
          >
            {works.slice(0, 10).map((w) => (
              <Pressable
                key={w.id}
                style={({ pressed }) => [styles.workTile, pressed && styles.pressedSoft]}
                onPress={() => router.push('/(app)/master/(tabs)/portfolio')}
              >
                <ThumbImage url={w.photo_url} style={styles.workTileImage} />
              </Pressable>
            ))}
            <Pressable
              style={({ pressed }) => [styles.addTile, pressed && styles.pressedSoft]}
              onPress={() => router.push('/(app)/master/(tabs)/portfolio')}
            >
              <Plus size={18} color={P.muted} strokeWidth={2} />
              <Text style={styles.addTileText}>Добавить</Text>
            </Pressable>
          </ScrollView>
        </View>
    ) : null;

  return (
    <ScrollView
      ref={scrollTop}
      contentContainerStyle={[styles.container, { paddingTop: insets.top + Space.lg }]}
      showsVerticalScrollIndicator={false}
    >
      {/* ——— шапка: имя, дата и приём заявок ——— */}
      <View style={[styles.head, wide && styles.headWide]}>
        <View style={styles.headText}>
          <Text style={[styles.hello, !wide && styles.helloPhone]}>
            {firstName ? `Здравствуйте, ${firstName}` : 'Здравствуйте'}
          </Text>
          <Text style={styles.today}>{todayLabel()}</Text>
          {master?.documents_verified_at ? (
            <DocumentsBadge kind={master.documents_kind} verifiedAt={master.documents_verified_at} />
          ) : null}
        </View>

        {/* На телефоне рядом с именем — только сам переключатель: подпись
            «Принимаю заказы» заняла бы половину строки заголовка */}
        <View style={[styles.accept, wide && styles.acceptWide]}>
          {/* Подпись и на телефоне: переключатель без слов в углу экрана
              не говорил, что он включает, и нажимать его было страшно —
              вдруг отключит карточку совсем. На узком экране — короче */}
          <Text style={[styles.acceptLabel, !wide && styles.acceptLabelPhone]}>
            {master?.accepts_orders === false
              ? wide
                ? 'Заказы на паузе'
                : 'Пауза'
              : wide
                ? 'Принимаю заказы'
                : 'Приём заявок'}
          </Text>
          <Toggle
            value={master?.accepts_orders !== false}
            onValueChange={togglePause}
            disabled={!master}
            label="Принимать новые заявки"
          />
        </View>
      </View>
      {pauseError ? <Text style={styles.pauseError}>{pauseError}</Text> : null}

      {!wide && master?.accepts_orders === false ? (
        <Text style={styles.acceptNote}>Заказы на паузе — новые заявки не приходят</Text>
      ) : null}

      {/* Новый мастер без проверки в каталоге не виден — и пока он об этом
          не знает, он ждёт заявок, которых не будет. Поэтому первым делом
          на главной, пока проверка не пройдена */}
      {master?.needs_documents === true && !master.documents_verified_at ? (
        <Pressable
          style={({ pressed }) => [styles.docsCard, pressed && styles.pressedSoft]}
          onPress={() => router.push('/(app)/master/documents')}
          accessibilityRole="link"
        >
          <View style={styles.docsText}>
            <Text style={styles.docsTitle}>Вас пока не видно в каталоге</Text>
            <Text style={styles.docsHint}>
              Пройдите проверку документов — это пара минут. Карточку и работы можно заполнять уже сейчас.
            </Text>
          </View>
          <ChevronRight size={18} color={P.ink} strokeWidth={2} />
        </Pressable>
      ) : null}

      {/* ——— заявки и деньги ———
          Ряд из двух: слева очередь, справа деньги. Когда очереди нет, деньги
          занимают всю ширину и раскладываются вдоль, а не столбиком: узкая
          карточка одна посреди пустой строки читается как «что-то не
          догрузилось» */}
      <View style={[styles.topRow, wide && styles.topRowWide]}>
        {/* Левая колонка держит всё, чем мастер занят: заявки, заказ в
            работе и ленту работ. Раньше лента стояла ярусом ниже, и левая
            колонка кончалась на карточке заказа — рядом с денежным столбцом
            оставалась дыра в полтораста точек, ровно посреди экрана */}
        <View style={wide ? styles.topMain : undefined}>
          {pending.length > 0 ? (
            <PendingBlock
              pending={pending}
              wide={wide}
              onAnswer={openChat}
              onOpen={openOrder}
            />
          ) : null}
          {workBlock}
          {wide ? worksBlock : null}
        </View>

        {/* На телефоне работы идут сразу за заказом: столбец один, и ниже
            денег с календарём ленту уже не видно */}
        {wide ? null : worksBlock}

        {isNew ? (
          <StartCard wide={wide} onOpen={() => router.push('/(app)/master/edit-profile')} />
        ) : (
          <View style={wide ? styles.topSide : undefined}>
            <MoneyBlock
              earned={earned}
              rating={avgRating}
              reviews={reviews.length}
              layout={wide ? 'column' : 'phone'}
            />

            {/* Мастерская стоит сразу под деньгами, а не в самом низу.
                Внизу правой колонки её не видно вовсе: экран мастера
                помещается в монитор целиком, прокручивать его незачем — и
                четыре ссылки, до которых человек не доходит, всё равно что
                отсутствуют. Слоты и загрузка нужны ему регулярно. */}
            {wide ? <ShopLinks column onOpen={(r) => router.push(r as never)} /> : null}
          </View>
        )}
      </View>


      {/* У новичка готовность профиля стоит сразу под пустым блоком денег,
          а не в колонке ниже: это единственная его задача сегодня, и
          прятать её под календарь незачем */}
      {isNew ? profileBlock : null}

      {/* ——— неделя, профиль и отзыв ——— */}
      <View style={[styles.bottom, wide && styles.bottomWide]}>
        <View style={styles.bottomMain}>
          <UpcomingBlock
            overdue={overdueCount}
            items={upcoming}
            freeSlots={freeSlots}
            onOpenOrder={openOrder}
            onSlots={() => router.push('/(app)/master/slots')}
          />
        </View>

        <View style={[styles.bottomSide, wide && styles.bottomSideWide]}>
          {isNew ? null : profileBlock}
          {reviewBlock}
          {/* На телефоне мастерская идёт последней: там экран всё равно
              листают, и ссылки на слоты внизу — уместный конец страницы */}
          {wide ? null : <ShopLinks onOpen={(r) => router.push(r as never)} />}
        </View>
      </View>
    </ScrollView>
  );
}

/**
 * Мастерская: куда ещё можно зайти.
 *
 * Раньше это был блок «Быстрые действия» — четыре строки со значком,
 * названием и шевроном, такие же с виду, как срочные дела выше. Из-за них
 * экран и читался сплошной лентой одинаковых полосок, и в макете их убрали.
 *
 * Но убрать совсем оказалось перебором: у мастера с одним заказом низ экрана
 * пустует, а слоты и загрузка нужны ему регулярно. Возвращаем тем же
 * приёмом, что и незакрытые пункты профиля, — чипами. Чип не спорит с
 * карточкой заказа за внимание: это ряд ссылок, а не список дел.
 */
function ShopLinks({
  onOpen,
  column,
}: {
  onOpen: (route: string) => void;
  /**
   * Узкая колонка: чипы вытягиваются на её ширину.
   *
   * Чип по содержимому хорош в ряду — там разная длина читается как живой
   * набор ссылок. В колонке шириной в 300 точек ряд не складывается, чипы
   * встают лесенкой разной длины, и аккуратного столбца из них не выходит.
   * Растянутые по ширине, они становятся ровным списком со стрелкой у края.
   */
  column?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const links = [
    { title: 'Слоты для примерки', route: '/(app)/master/slots' },
    { title: 'Календарь работ', route: '/(app)/master/calendar' },
    { title: 'Моя загрузка', route: '/(app)/master/workload' },
    { title: 'Ремонт и подгонка', route: '/(app)/master/services' },
    { title: 'Моя карточка', route: '/(app)/master/preview' },
  ];

  return (
    <View style={styles.block}>
      <Text style={styles.label}>Мастерская</Text>
      <View style={[styles.chips, column && styles.chipsColumn]}>
        {links.map((l) => (
          <Pressable
            key={l.route}
            style={({ pressed }) => [
              styles.chip,
              column && styles.chipWide,
              pressed && styles.pressedSoft,
            ]}
            onPress={() => onOpen(l.route)}
          >
            <Text style={styles.chipText}>{l.title}</Text>
            <ArrowRight size={13} color={P.muted} strokeWidth={2} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/* ─────────────────────────────  заявки  ───────────────────────────── */

/**
 * Очередь заявок.
 *
 * Первая — целиком: имя, сколько ждёт, текст заявки и «Ответить» прямо
 * отсюда, без захода в заказ. Остальные строками: они тоже ждут, но читать
 * их все сразу мастер не будет.
 */
function PendingBlock({
  pending,
  wide,
  onAnswer,
  onOpen,
}: {
  pending: OrderWithClient[];
  wide: boolean;
  onAnswer: (id: string) => void;
  onOpen: (id: string) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();
  const [first, ...rest] = pending;

  return (
    <View style={[styles.pendingCard, wide && styles.pendingCardWide]}>
      <View style={styles.pendingHead}>
        <Text style={styles.pendingLabel}>Ждут ответа · {pending.length}</Text>
        {wide ? (
          <Text style={styles.pendingHint}>кто ответит первым, тот и шьёт</Text>
        ) : null}
      </View>

      <View style={[styles.pendingFirst, !wide && styles.pendingFirstPhone]}>
        <View style={styles.pendingTop}>
          <InitialsAvatar
            url={first.client?.avatar_url}
            name={first.client?.full_name}
            size={wide ? 52 : 44}
          />
          <View style={styles.pendingText}>
            <View style={styles.pendingNameRow}>
              <Text style={styles.pendingName}>{first.client?.full_name ?? 'Клиент'}</Text>
              <Text style={styles.pendingMeta}>
                заявка №{first.number} · {formatWaiting(first.created_at)}
              </Text>
            </View>
            <Text style={styles.pendingDesc} numberOfLines={3}>
              {first.description.trim()}
            </Text>
            {/* На мониторе кнопки стоят под текстом заявки, на телефоне —
                полосой во всю ширину карточки: там им нужен палец, а не
                хвост строки */}
            {wide ? (
              <PendingActions
                onAnswer={() => onAnswer(first.id)}
                onOpen={() => onOpen(first.id)}
                wide
              />
            ) : null}
          </View>
        </View>

        {wide ? null : (
          <PendingActions onAnswer={() => onAnswer(first.id)} onOpen={() => onOpen(first.id)} />
        )}
      </View>

      {rest.slice(0, 3).map((o) => (
        <Pressable
          key={o.id}
          style={({ pressed }) => [
            styles.pendingRow,
            !wide && styles.pendingRowPhone,
            pressed && styles.pressedSoft,
          ]}
          onPress={() => onOpen(o.id)}
        >
          <InitialsAvatar
            url={o.client?.avatar_url}
            name={o.client?.full_name}
            size={wide ? 36 : 32}
          />
          <View style={styles.pendingRowText}>
            <Text style={styles.pendingRowName}>
              {o.client?.full_name ?? 'Клиент'} · №{o.number}
            </Text>
            <Text style={styles.pendingRowDesc} numberOfLines={1}>
              {o.description.trim()} · {formatWaiting(o.created_at)}
            </Text>
          </View>
          <ChevronRight size={16} color={P.faint} strokeWidth={2} />
        </Pressable>
      ))}
    </View>
  );
}

function PendingActions({
  onAnswer,
  onOpen,
  wide,
}: {
  onAnswer: () => void;
  onOpen: () => void;
  wide?: boolean;
}) {
  const styles = useStyles();

  return (
    <View style={[styles.pendingActions, !wide && styles.pendingActionsPhone]}>
      <Pressable
        style={({ pressed }) => [
          styles.answerBtn,
          !wide && styles.answerBtnPhone,
          pressed && styles.answerPressed,
        ]}
        onPress={onAnswer}
      >
        <Text style={styles.answerText}>Ответить</Text>
      </Pressable>
      <Pressable
        style={({ pressed }) => [
          styles.openBtn,
          !wide && styles.answerBtnPhone,
          pressed && styles.pressedSoft,
        ]}
        onPress={onOpen}
      >
        <Text style={styles.openText}>{wide ? 'Открыть заявку' : 'Открыть'}</Text>
      </Pressable>
    </View>
  );
}

/* ─────────────────────────────  деньги  ───────────────────────────── */

/**
 * Деньги за месяц.
 *
 * Три раскладки на один смысл — потому что мест, куда карточка встаёт, тоже
 * три. Рядом с очередью заявок она узкая колонка, и факты в ней прижаты к
 * низу, чтобы карточка сравнялась по высоте с соседней. Одна на строке —
 * раскладывается вдоль: узкая карточка посреди пустой строки читается как
 * «что-то не догрузилось». На телефоне сумма слева, число заказов и рейтинг
 * справа, а «всего за год» уходит вовсе: на маленьком экране показываем то,
 * что меняется.
 */
function MoneyBlock({
  earned,
  rating,
  reviews,
  layout,
}: {
  earned: ReturnType<typeof earnings>;
  rating: number | null;
  reviews: number;
  layout: 'column' | 'band' | 'phone';
}) {
  const styles = useStyles();

  const ratingValue =
    rating != null ? (
      <View style={styles.ratingValue}>
        <Stars value={rating} size={13} />
        <Text style={styles.moneyValue}>{formatRating(rating)}</Text>
      </View>
    ) : (
      // Со словом «отзывов»: на телефоне подписи «Рейтинг» рядом нет, и
      // голое «пока нет» под числом заказов не значило ничего
      <Text style={styles.moneyKey}>отзывов пока нет</Text>
    );

  const sum = (
    <View style={styles.moneySum}>
      <Text style={styles.label}>Заработано за {monthName()}</Text>
      <Text style={[styles.moneyTotal, layout === 'phone' && styles.moneyTotalPhone]}>
        {money(earned.month)}
      </Text>
      {layout === 'phone' ? null : (
        <Text style={styles.moneyNote}>
          {earned.monthOrders}{' '}
          {plural(earned.monthOrders, 'заказ сдан', 'заказа сданы', 'заказов сдано')}
        </Text>
      )}
    </View>
  );

  if (layout === 'phone')
    return (
      <View style={[styles.money, styles.moneyRow]}>
        {sum}
        <View style={styles.moneyPhoneSide}>
          <Text style={styles.moneyKey}>
            {earned.monthOrders}{' '}
            {plural(earned.monthOrders, 'заказ сдан', 'заказа сданы', 'заказов сдано')}
          </Text>
          {ratingValue}
        </View>
      </View>
    );

  const facts = (
    <>
      <View style={styles.moneyLine}>
        <Text style={styles.moneyKey}>Всего за год</Text>
        <Text style={styles.moneyValue}>{money(earned.year)}</Text>
      </View>
      <View style={[styles.moneyLine, styles.moneyLineLast]}>
        <Text style={styles.moneyKey}>Рейтинг</Text>
        {rating != null ? (
          <View style={styles.ratingValue}>
            <Stars value={rating} size={13} />
            <Text style={styles.moneyValue}>
              {formatRating(rating)} · {reviews} {plural(reviews, 'отзыв', 'отзыва', 'отзывов')}
            </Text>
          </View>
        ) : (
          <Text style={styles.moneyKey}>пока нет</Text>
        )}
      </View>
    </>
  );

  if (layout === 'band')
    return (
      <View style={[styles.money, styles.moneyRow, styles.moneyWide]}>
        {sum}
        {/* Два факта — двумя столбцами, а не строчками, прижатыми к правому
            краю: строчки оставляли посередине полосы пустое поле шире их
            самих */}
        <View style={styles.bandFact}>
          <Text style={styles.moneyKey}>Всего за год</Text>
          <Text style={styles.bandValue}>{money(earned.year)}</Text>
        </View>
        <View style={styles.bandFact}>
          <Text style={styles.moneyKey}>Рейтинг</Text>
          {rating != null ? (
            <View style={styles.ratingValue}>
              <Stars value={rating} size={13} />
              <Text style={styles.bandValue}>
                {formatRating(rating)} · {reviews} {plural(reviews, 'отзыв', 'отзыва', 'отзывов')}
              </Text>
            </View>
          ) : (
            <Text style={styles.bandValue}>пока нет</Text>
          )}
        </View>
      </View>
    );

  return (
    <View style={[styles.money, styles.moneyColumn]}>
      {sum}
      <View style={styles.moneyTail}>{facts}</View>
    </View>
  );
}

/** Мастеру без единой заявки деньги и работа — пустые обещания. */
function StartCard({ wide, onOpen }: { wide: boolean; onOpen: () => void }) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={[styles.money, wide && styles.moneyRow, wide && styles.moneyWide]}>
      <View style={styles.moneySum}>
        <Text style={styles.label}>Пока тихо</Text>
        <Text style={styles.startText}>
          Здесь появятся заявки, заработок за месяц и заказы в работе. Первое, что для этого
          нужно, — заполненная карточка: клиент выбирает мастера глазами.
        </Text>
      </View>
      <Pressable
        style={({ pressed }) => [
          styles.startBtn,
          !wide && styles.startBtnPhone,
          pressed && styles.pressedSoft,
        ]}
        onPress={onOpen}
      >
        <Text style={styles.startBtnText}>Заполнить карточку</Text>
        <ArrowRight size={14} color={P.muted} strokeWidth={2} />
      </Pressable>
    </View>
  );
}

/* ──────────────────────────────  в работе  ────────────────────────────── */

function WorkCard({
  order,
  fittingAt,
  onPress,
  narrow,
}: {
  order: OrderWithClient;
  fittingAt?: string;
  onPress: () => void;
  narrow?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const cover = order.photo_urls?.[0];
  const state = workState(order, fittingAt);
  const share = deadlineShare(order);

  return (
    <Pressable
      style={({ pressed }) => [
        styles.work,
        narrow ? styles.workNarrow : styles.workWide,
        pressed && styles.pressedSoft,
      ]}
      onPress={onPress}
    >
      <View style={[styles.workCover, narrow && styles.workCoverNarrow]}>
        {cover ? (
          <OrderPhoto url={cover} style={styles.workImage} />
        ) : (
          <Shirt size={narrow ? 18 : 20} color={P.faint} strokeWidth={1.8} />
        )}
      </View>

      <View style={[styles.workBody, narrow && styles.workBodyNarrow]}>
        <Text style={styles.workTitle} numberOfLines={1}>
          {itemLabel(order.description, narrow ? 14 : 24)} ·{' '}
          {order.client?.full_name?.split(' ')[0] ?? 'Клиент'}
        </Text>
        {narrow ? null : <Text style={styles.workNumber}>№{order.number}</Text>}

        {/* Полоса срока. Считается от заявки до «готово до»: отдельной даты
            принятия у заказа нет, а заявка и принятие почти всегда рядом */}
        <View style={styles.trackBase}>
          {share != null ? (
            <View
              style={[
                styles.trackFill,
                { width: `${Math.round(share * 100)}%` },
                state.warn && styles.trackWarn,
              ]}
            />
          ) : null}
        </View>

        <View style={styles.workState}>
          {narrow ? null : (
            <state.icon size={13} color={state.warn ? P.warning : P.muted} strokeWidth={1.8} />
          )}
          <Text style={[styles.workStateText, state.warn && styles.workStateWarn]} numberOfLines={1}>
            {state.text}
          </Text>
        </View>
      </View>
    </Pressable>
  );
}

/**
 * Заказ в работе, когда их один или два.
 *
 * Карточка — одно целое, а не набор деталей рядом. Это не украшение:
 * нажатие по фотографии, по названию, по клиенту и по пустому месту ведёт
 * в одно и то же место — на экран заказа. Раз ответ один, то и предмет на
 * экране должен быть один. Пока внутри стояли отдельные нажимаемые куски и
 * кнопка в рамке, карточка распадалась на части, между которыми человек
 * зачем-то выбирал.
 *
 * Что из этого следует по вёрстке:
 *
 *  • Всю карточку берёт одно нажатие. Отдельных нажимаемых мест внутри —
 *    ровно одно, и то по необходимости: «написать» нажатием по карточке не
 *    сделаешь. Оно и выглядит иначе — кружок со значком в углу, а не
 *    кнопка в рамке, повторяющая форму самой карточки.
 *  • Фотография прижата к краям: она часть карточки, а не картинка,
 *    вставленная внутрь с отступом. Без фотографии её место не пустует —
 *    вещь обозначает значок размером со строку рядом с названием.
 *  • Полоса срока лежит по нижнему краю во всю ширину карточки и держит
 *    её как рама. Внутри столбца она была ещё одной деталью в ряду
 *    прочих, а по краю — это уже сама карточка, показывающая, сколько
 *    времени у неё осталось.
 */
function WorkCardWide({
  order,
  fittingAt,
  onOpen,
  onChat,
  stacked,
}: {
  order: OrderWithClient;
  fittingAt?: string;
  onOpen: () => void;
  onChat: () => void;
  /** Телефон: обложка сверху, а не слева */
  stacked?: boolean;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const cover = order.photo_urls?.[0];
  const state = workState(order, fittingAt);
  const share = deadlineShare(order);
  const client = order.client?.full_name ?? 'Клиент';

  return (
    <View style={[styles.wideCard, stacked && styles.wideCardStacked, !cover && styles.wideCardFlat]}>
      {/*
        Нажимаемое — всё тело карточки одним куском.
        Кнопка «написать» лежит РЯДОМ с ним, а не внутри: вложенная кнопка —
        это и недопустимая разметка в браузере (он честно ругается в
        консоли), и путаница для чтения с экрана.
      */}
      <Pressable
        style={({ pressed }) => [
          styles.wideRow,
          stacked && styles.wideRowStacked,
          !cover && styles.wideRowFlat,
          pressed && styles.wideCardPressed,
        ]}
        onPress={onOpen}
        accessibilityRole="button"
        accessibilityLabel={`Заказ №${order.number}, ${itemLabel(order.description, 40)}`}
      >
        {cover ? (
          <View style={[styles.wideCover, stacked && styles.wideCoverStacked]}>
            <OrderPhoto url={cover} style={styles.workImage} />
          </View>
        ) : null}

        <View style={[styles.wideBody, stacked && styles.wideBodyStacked]}>
          <View style={styles.wideHead}>
            {/* Значок вещи — вместо пустой обложки: место занимает строку,
                а не треть карточки, но вещь по-прежнему обозначена */}
            {cover ? null : (
              <View style={styles.wideMark}>
                <Shirt size={16} color={P.muted} strokeWidth={1.8} />
              </View>
            )}
            <Text style={styles.wideTitle} numberOfLines={1}>
              {itemLabel(order.description, 40)}
            </Text>
            <Text style={[styles.wideNumber, styles.wideNumberSpace]} numberOfLines={1}>
              №{order.number}
            </Text>
            {/* Место под кружок «написать»: сам он лежит поверх карточки,
                и без этой заглушки название заезжало бы под него */}
            <View style={styles.wideChatSpace} />
          </View>

          <View style={styles.wideClientRow}>
            <InitialsAvatar name={client} size={22} />
            <Text style={styles.wideClient} numberOfLines={1}>
              {client}
              {order.client?.city ? ` · ${order.client.city}` : ''}
            </Text>
          </View>

          {/* Срок и цена — одной строкой: это два ответа на один вопрос
              «что у меня с этим заказом», и разносить их по углам карточки
              значит заставлять глаз ходить туда-сюда */}
          <View style={styles.wideFacts}>
            <View style={styles.workState}>
              <state.icon size={14} color={state.warn ? P.warning : P.muted} strokeWidth={1.8} />
              <Text style={[styles.workStateText, state.warn && styles.workStateWarn]}>
                {state.text}
              </Text>
            </View>
            {order.price != null ? (
              <Text style={styles.widePrice}>{money(order.price)}</Text>
            ) : null}
          </View>
        </View>
      </Pressable>

      {/* Единственное действие, которого нажатием по карточке не сделаешь */}
      <Pressable
        style={({ pressed }) => [styles.wideChat, pressed && styles.wideChatPressed]}
        onPress={onChat}
        hitSlop={8}
        accessibilityRole="button"
        accessibilityLabel={`Написать: ${client}`}
      >
        <MessageSquare size={16} color={P.ink} strokeWidth={1.8} />
      </Pressable>

      {/* Полоса срока по нижнему краю — рама карточки, а не строка в ней */}
      <View style={styles.wideTrack}>
        {share != null ? (
          <View
            style={[
              styles.wideTrackFill,
              { width: `${Math.round(share * 100)}%` },
              state.warn && styles.trackWarn,
            ]}
          />
        ) : null}
      </View>
    </View>
  );
}

/* ────────────────────────────  что впереди  ──────────────────────────── */

/** Одно дело впереди: примерка или сдача заказа. */
interface Upcoming {
  key: string;
  orderId: string;
  at: Date;
  kind: 'fitting' | 'deadline';
  text: string;
}

/**
 * Что впереди — вместо календаря на неделю.
 *
 * Календарь был семью клетками с числами и точками. На вопрос, ради
 * которого мастер смотрит в расписание, — «что у меня ближайшее и когда» —
 * он не отвечал: клетки надо было пересчитывать глазами, а у мастера без
 * назначенных примерок неделя выглядела таблицей из семи пустот. Красиво
 * это тоже не было: семь одинаковых квадратов посреди экрана.
 *
 * Здесь то же самое сказано строками и словами: «завтра, 18:00 — примерка,
 * Кирилл». Каждая строка ведёт на свой заказ. Сдачи и примерки идут вместе,
 * по времени, потому что и то и другое — день, к которому надо успеть, а не
 * две разные темы.
 */
function UpcomingBlock({
  items,
  freeSlots,
  overdue,
  onOpenOrder,
  onSlots,
}: {
  items: Upcoming[];
  freeSlots: FittingSlot[];
  /** Сколько заказов в работе с уже прошедшим сроком */
  overdue: number;
  onOpenOrder: (id: string) => void;
  onSlots: () => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={styles.block}>
      <Text style={styles.label}>Что впереди</Text>

      {items.length === 0 ? (
        <Text style={styles.upcomingEmpty}>
          {/* «Можно брать новый заказ» при сорванном сроке — худший совет,
              который может дать экран: заказ с прошедшим сроком стоит тут же,
              выше, с пометкой «срок прошёл» */}
          {overdue > 0
            ? 'Новых примерок и сроков на ближайшие дни нет — сначала закончите заказ, у которого срок прошёл.'
            : 'Ни примерок, ни сроков на ближайшие дни — можно брать новый заказ.'}
        </Text>
      ) : (
        items.map((item) => (
          <Pressable
            key={item.key}
            style={({ pressed }) => [styles.eventRow, pressed && styles.pressedSoft]}
            onPress={() => onOpenOrder(item.orderId)}
          >
            {/* Слово вперёд, число следом: «завтра» человек понимает раньше,
                чем прочитает дату, а дальше трёх дней слов уже нет */}
            <Text style={styles.eventTime}>
              {item.kind === 'fitting' ? formatWhen(item.at) : formatWhenDay(item.at)}
            </Text>
            <Text style={styles.eventText} numberOfLines={1}>
              {item.text}
            </Text>
            <ChevronRight size={15} color={P.faint} strokeWidth={2} />
          </Pressable>
        ))
      )}

      {/* Строка про окна записи стоит всегда: «свободных окон нет» — тоже
          новость, и как раз та, из-за которой к мастеру не записываются */}
      <View style={styles.eventRow}>
        {/* Колонка времени — только когда есть что в неё поставить. «нет
            окон» в ней, а рядом «клиентам некуда записаться» разъезжались на
            три столбца и читались обрывками */}
        {freeSlots.length > 0 ? (
          <Text style={[styles.eventTime, styles.eventTimeFree]}>свободно</Text>
        ) : null}
        <Text style={styles.eventFree} numberOfLines={2}>
          {freeSlots.length > 0
            ? `${freeSlots.length} ${plural(freeSlots.length, 'окно', 'окна', 'окон')} для записи`
            : 'Окон для примерки нет — клиентам некуда записаться'}
        </Text>
        <Underlined label={freeSlots.length > 0 ? 'Изменить' : 'Добавить'} onPress={onSlots} />
      </View>
    </View>
  );
}

/* ────────────────────────  профиль и отзыв  ──────────────────────── */

function ProfileBlock({
  steps,
  left,
  onOpen,
}: {
  steps: ProfileStep[];
  left: ProfileStep[];
  onOpen: (route: string) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  return (
    <View style={styles.block}>
      <View style={styles.blockHead}>
        <Text style={styles.label}>
          Профиль · {steps.length - left.length} из {steps.length}
        </Text>
        <Text style={styles.blockHint}>чем полнее, тем чаще пишут</Text>
      </View>

      {/* Полоса из делений по числу пунктов: шкала в процентах врала бы —
          пункт либо закрыт, либо нет */}
      {/* Сначала закрытые пункты, потом открытые: полоса заполняется слева
          направо. В порядке пунктов пустое деление вставало первым, и «6 из
          7» выглядело как «почти пусто» */}
      <View style={styles.bars}>
        {[...steps].sort((a, b) => Number(b.done) - Number(a.done)).map((s) => (
          <View key={s.title} style={[styles.bar, s.done && styles.barDone]} />
        ))}
      </View>

      <View style={styles.chips}>
        {left.map((s) => (
          <Pressable
            key={s.title}
            style={({ pressed }) => [styles.chip, pressed && styles.pressedSoft]}
            onPress={() => onOpen(s.route)}
          >
            <Text style={styles.chipText}>{s.chip}</Text>
            <ArrowRight size={13} color={P.muted} strokeWidth={2} />
          </Pressable>
        ))}
      </View>
    </View>
  );
}

/* ─────────────────────────────  мелочи  ───────────────────────────── */

/**
 * Ссылка-действие: чёрная с подчёркиванием, а не бордовая.
 *
 * Бордо на экране одно — кнопка «Ответить». Второе бордовое пятно рассеяло
 * бы внимание ровно там, где мы его собрали.
 */
function Underlined({ label, onPress }: { label: string; onPress: () => void }) {
  const styles = useStyles();

  return (
    <Pressable onPress={onPress} hitSlop={8} style={webHit(8)}>
      <Text style={styles.underlined}>{label}</Text>
    </Pressable>
  );
}

/* ─────────────────────────────  расчёты  ───────────────────────────── */

/** «понедельник, 1 сентября» */
function todayLabel(): string {
  return new Date().toLocaleDateString('ru-RU', {
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  });
}

function monthName(): string {
  return new Date().toLocaleDateString('ru-RU', { month: 'long' });
}

// Сколько дней до срока (по календарным дням, без учёта часов)
function daysLeft(deadline: string): number {
  const [y, m, d] = deadline.split('-').map(Number);
  const target = new Date(y, m - 1, d).getTime();
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  return Math.round((target - today.getTime()) / 86_400_000);
}

/** Три дня до сдачи — тот порог, после которого срок становится новостью. */
const SOON = 3;

/**
 * Что сказать о заказе одной строкой.
 *
 * Порядок — по срочности: горящий срок, потом ближайшая примерка, потом
 * просто дата сдачи. Одна строка на карточку: две превратили бы ленту
 * заказов обратно в список полосок.
 */
function workState(
  order: OrderWithClient,
  fittingAt?: string,
): { icon: LucideIcon; text: string; warn?: boolean } {
  if (order.deadline) {
    const n = daysLeft(order.deadline);
    if (n < 0) return { icon: Clock, text: 'срок прошёл', warn: true };
    if (n === 0) return { icon: Clock, text: 'сдать сегодня', warn: true };
    if (n === 1) return { icon: Clock, text: 'сдать завтра', warn: true };
    if (n <= SOON)
      return { icon: Clock, text: `${n} ${plural(n, 'день', 'дня', 'дней')} до сдачи`, warn: true };
  }

  if (fittingAt) {
    const at = new Date(fittingAt);
    if (at.getTime() > Date.now())
      return { icon: CalendarCheck, text: `примерка ${slotLabel(at)}` };
  }

  if (order.deadline) return { icon: Scissors, text: `сдать ${deadlineWhen(order.deadline)}` };

  return { icon: Scissors, text: 'в работе' };
}

/**
 * Доля пройденного срока — от заявки до «готово до».
 *
 * Отдельной даты принятия у заказа нет, а между заявкой и согласием обычно
 * проходят часы: как мерка пути к сроку заявка годится, и полоса получается
 * честной. Без срока полосы нет вовсе — рисовать пустую значит обещать
 * шкалу, которой не существует.
 */
function deadlineShare(order: OrderWithClient): number | null {
  if (!order.deadline) return null;

  const [y, m, d] = order.deadline.split('-').map(Number);
  const end = new Date(y, m - 1, d).getTime();
  const start = new Date(order.created_at).getTime();
  if (!(end > start)) return 1;

  return Math.max(0, Math.min(1, (Date.now() - start) / (end - start)));
}

/** «вт, 14:00» — колонка времени в строках недели. */
function slotLabel(at: Date): string {
  const day = at.toLocaleDateString('ru-RU', { weekday: 'short' });
  const time = at.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
  return `${day}, ${time}`;
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

/* ─────────────────────────────  стили  ───────────────────────────── */

const useStyles = makeStyles(({ P, T, scheme }) => {
  const dark = scheme === 'dark';

  /**
   * Тёмное пятно на светлой теме — и светлое на тёмной.
   *
   * `fill` в тёмной теме серо-коричневый (#4D4541) и на карточке почти
   * сливается с фоном: точка занятости и пройденная часть полосы срока
   * пропадали. Там, где нужна не заливка, а отметка, берём нейтральный
   * `muted` — он виден в обеих темах.
   */
  const mark = dark ? P.muted : P.fill;

  return {
    container: {
      width: '100%',
      /**
       * Уже, чем сетка каталога.
       *
       * `GridWidth` (1400) хорош для плиток, которых много: каталог,
       * портфолио. Главная — это несколько блоков разного назначения, и на
       * широком мониторе они от такой ширины расползались: три карточки
       * заказов вставали в ряд с провалом справа, семь коробочек недели
       * растягивались в пустую таблицу, а экран целиком читался как
       * недоделанный. Макет и нарисован под тысячу точек содержимого.
       */
      maxWidth: 1200,
      alignSelf: 'center',
      paddingHorizontal: Space.lg,
      paddingBottom: Space.xxl,
      gap: Space.xl + 2,
    },

    /* ——— шапка ——— */
    head: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.md },
    headWide: { alignItems: 'flex-end' },
    headText: { flex: 1, minWidth: 0 },
    hello: T.h1,
    helloPhone: { fontSize: 24, letterSpacing: -0.7 },
    today: { ...T.meta, fontSize: 12.5, marginTop: Space.xs + 1 },

    accept: { marginTop: Space.xs, flexDirection: 'row', alignItems: 'center', gap: Space.sm },
    acceptWide: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm + 2,
      marginTop: 0,
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.pill,
      paddingVertical: 7,
      paddingLeft: Space.lg - 2,
      paddingRight: Space.sm,
    },
    acceptLabel: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },
    acceptLabelPhone: { fontSize: 12, color: P.muted },
    acceptNote: { ...T.meta, fontSize: 12.5, color: P.warning, marginTop: -Space.md },
    pauseError: { ...T.meta, fontSize: 12.5, color: P.danger, marginTop: -Space.md },

    /* ——— ряд «заявки + деньги» ——— */
    topRow: { gap: Space.lg },
    topRowWide: { flexDirection: 'row', alignItems: 'stretch' },
    // Правая колонка верхнего ряда: деньги и мастерская одним столбцом
    topSide: { width: 300, flexGrow: 0, flexShrink: 0, gap: Space.lg },
    // Шаг между блоками левой колонки тот же, что и между ярусами
    topMain: { flex: 1, minWidth: 0, gap: Space.lg },

    /* ——— заявки ——— */
    pendingCard: {
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.xl,
      overflow: 'hidden',
      backgroundColor: P.surface,
    },
    pendingCardWide: { flex: 1, minWidth: 0 },
    pendingHead: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      paddingVertical: Space.md - 1,
      paddingHorizontal: Space.lg + 2,
      borderBottomWidth: 1,
      borderBottomColor: P.lineSoft,
      backgroundColor: P.brandTint,
    },
    // Текст на бордовой подложке — своим токеном: обычное бордо на тёмной
    // теме даёт 3,5:1 при норме 4,5:1
    pendingLabel: { ...T.label, flex: 1, color: P.brandOnTint },
    pendingHint: { ...T.meta, fontSize: 12, color: dark ? P.ink2 : P.brandOnTint },

    pendingFirst: {
      paddingVertical: Space.lg,
      paddingHorizontal: Space.lg + 2,
      borderBottomWidth: 1,
      borderBottomColor: P.lineSoft,
    },
    pendingFirstPhone: { paddingHorizontal: Space.lg - 2, gap: Space.md },
    pendingTop: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.md + 2 },
    pendingText: { flex: 1, minWidth: 0 },
    pendingNameRow: { flexDirection: 'row', alignItems: 'baseline', flexWrap: 'wrap', gap: Space.sm },
    pendingName: {
      fontFamily: FontFamily.semibold,
      fontSize: 16,
      letterSpacing: -0.2,
      color: P.ink,
    },
    pendingMeta: { ...T.meta, fontSize: 12.5, color: P.faint },
    pendingDesc: { ...T.body, fontSize: 14.5, lineHeight: 20, marginTop: Space.xs },

    pendingActions: { flexDirection: 'row', gap: Space.sm, marginTop: Space.md },
    pendingActionsPhone: { marginTop: 0 },
    answerBtn: {
      height: 38,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.md,
      backgroundColor: P.brand,
      alignItems: 'center',
      justifyContent: 'center',
    },
    answerBtnPhone: { flex: 1, height: 44, paddingHorizontal: Space.sm },
    answerPressed: { backgroundColor: P.brandPress },
    answerText: { ...T.button, fontSize: 13.5, color: P.onBrand },
    openBtn: {
      height: 38,
      paddingHorizontal: Space.lg,
      borderRadius: Radius.md,
      borderWidth: 1,
      borderColor: P.line,
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs + 2,
    },
    openText: { ...T.button, fontSize: 13.5, color: P.ink },

    pendingRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md + 2,
      paddingVertical: Space.md + 1,
      paddingHorizontal: Space.lg + 2,
    },
    pendingRowPhone: { paddingHorizontal: Space.lg - 2, paddingVertical: Space.md },
    pendingRowText: { flex: 1, minWidth: 0 },
    pendingRowName: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.medium },
    pendingRowDesc: { ...T.meta, fontSize: 12.5 },

    /* ——— деньги ——— */
    money: {
      backgroundColor: P.sand,
      borderRadius: Radius.xl,
      padding: Space.lg + 2,
      // В тёмной теме песочного оттенка нет, зоны разделяет светлота —
      // и тогда карточке нужна граница, иначе она растворяется в фоне
      borderWidth: dark ? 1 : 0,
      borderColor: P.lineSoft,
    },
    // Рядом с очередью — узкая колонка ровно по макету; факты в ней уезжают
    // вниз, чтобы две карточки ряда кончались на одной линии
    moneyColumn: { width: 270, flexGrow: 0, flexShrink: 0 },
    moneyRow: { flexDirection: 'row', alignItems: 'flex-end', gap: Space.xl },
    // Заявок нет — деньги занимают всю строку: узкая карточка одна посреди
    // пустой строки читается как «остальное не догрузилось»
    moneyWide: { flex: 1, minWidth: 0 },
    moneySum: { flex: 1, minWidth: 0 },
    moneyFacts: { width: 280, gap: Space.xs },
    bandFact: { width: 200, flexGrow: 0, flexShrink: 0, gap: Space.sm - 2 },
    bandValue: { ...T.number, fontSize: 15 },
    moneyPhoneSide: { alignItems: 'flex-end', gap: Space.xs + 1 },
    moneyTail: { marginTop: 'auto', paddingTop: Space.lg },
    moneyTotalPhone: { fontSize: 28, lineHeight: 32, letterSpacing: -1 },
    moneyTotal: {
      fontFamily: FontFamily.semibold,
      fontSize: 32,
      lineHeight: 36,
      letterSpacing: -1.2,
      color: P.ink,
      fontVariant: T.number.fontVariant,
      marginTop: Space.sm + 2,
    },
    moneyNote: { ...T.meta, fontSize: 12.5, marginTop: Space.xs + 2 },
    moneyLine: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: Space.md,
      paddingTop: Space.md - 2,
      borderTopWidth: 1,
      borderTopColor: P.figureLine,
    },
    moneyLineLast: { borderTopWidth: 0, paddingTop: Space.sm + 2 },
    moneyKey: { ...T.meta, fontSize: 12.5 },
    moneyValue: { ...T.number, fontSize: 13 },
    ratingValue: { flexDirection: 'row', alignItems: 'center', gap: Space.sm - 2 },

    startText: { ...T.meta, fontSize: 13, lineHeight: 19, marginTop: Space.sm, maxWidth: 520 },
    startBtn: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.sm,
      alignSelf: 'flex-start',
      borderWidth: 1,
      borderColor: P.figureLine,
      borderRadius: Radius.pill,
      paddingVertical: Space.sm + 2,
      paddingHorizontal: Space.lg - 2,
    },
    startBtnPhone: { marginTop: Space.lg },
    startBtnText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },

    /* ——— блоки ——— */
    block: { gap: Space.md },
    docsCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      padding: Space.lg,
      borderWidth: 1.5,
      borderColor: P.ink,
      borderRadius: Radius.lg,
    },
    docsText: { flex: 1, minWidth: 0, gap: 3 },
    docsTitle: { ...T.title, fontSize: 16 },
    docsHint: { ...T.meta, fontSize: 13, lineHeight: 18, color: P.muted },
    blockHead: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', gap: Space.md },
    blockHint: { ...T.meta, fontSize: 12, color: P.faint },
    label: T.label,
    underlined: {
      ...T.meta,
      fontSize: 13,
      color: P.ink,
      fontFamily: FontFamily.medium,
      textDecorationLine: 'underline',
    },

    /* ——— в работе ——— */
    /**
     * Ряд заказов в работе — с переносом и с потолком по ширине карточки.
     *
     * Без потолка `flex: 1` делил строку между тем, что есть: три карточки
     * выглядели как в макете, а одна растягивалась во всю ширину монитора,
     * и обложка вещи превращалась в баннер на полторы тысячи точек. Заказ в
     * работе — это карточка вещи, и её размер не должен зависеть от того,
     * сколько их сегодня. Растём до потолка и переносимся, а не делим
     * строку поровну любой ценой.
     */
    workRow: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.md + 2 },
    workStrip: { gap: Space.sm + 2, paddingRight: Space.lg },
    workStack: { gap: Space.md + 2 },

    worksStrip: { gap: Space.sm + 2, paddingRight: Space.lg },
    workTile: {
      width: 150,
      height: 150,
      borderRadius: Radius.lg,
      overflow: 'hidden',
      backgroundColor: P.lineSoft,
    },
    workTileImage: { width: '100%', height: '100%' },
    addTile: {
      width: 150,
      height: 150,
      borderRadius: Radius.lg,
      borderWidth: 1,
      borderColor: P.figureLine,
      borderStyle: 'dashed',
      alignItems: 'center',
      justifyContent: 'center',
      gap: Space.xs + 2,
    },
    addTileText: { ...T.meta, fontSize: 12, color: P.muted },

    /**
     * Карточка — одно целое: рамка, скруглённые углы и обрезка по ним.
     *
     * Внутри неё нет ни одной своей рамки: и фотография, и полоса срока
     * прижаты к краям, поэтому обрезка обязательна — иначе прямые углы
     * фотографии вылезут из скруглённых углов карточки.
     */
    wideCard: {
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.xl,
      overflow: 'hidden',
      backgroundColor: P.surface,
    },
    // Нажата — вся целиком, а не отдельным куском внутри
    wideCardPressed: { backgroundColor: P.bgSoft },
    wideCardStacked: {},
    wideCardFlat: {},

    // Ряд «обложка — дело»: на телефоне становится столбцом
    wideRow: { flexDirection: 'row' },
    wideRowStacked: { flexDirection: 'column' },
    wideRowFlat: { flexDirection: 'column' },
    wideCoverStacked: { width: '100%', alignSelf: 'auto', minHeight: 150 },
    wideBodyStacked: { paddingHorizontal: Space.lg, paddingVertical: Space.lg },

    /**
     * Полоса срока по нижнему краю карточки.
     *
     * Ни отступов, ни скругления: она и есть край. Внутри столбца эта же
     * полоса была одной деталью среди прочих — глаз считал её ещё одной
     * строкой, а не рамой.
     */
    wideTrack: { height: 3, backgroundColor: P.lineSoft },
    wideTrackFill: { height: 3, backgroundColor: mark },

    // Кружок «написать» в углу: единственное действие, которого нажатием по
    // карточке не сделаешь, — и выглядит он поэтому иначе, чем сама карточка
    wideChat: {
      position: 'absolute',
      top: Space.lg,
      right: Space.lg,
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: P.bgSoft,
    },
    // Столько же, сколько занимает кружок вместе с отступом
    wideChatSpace: { width: 34 + Space.sm },
    wideChatPressed: { backgroundColor: P.line },
    // Обложка крупная и в постоянных пропорциях: вещь должно быть видно,
    // а не угадывать её по полоске в сто точек
    wideCover: {
      width: 260,
      flexGrow: 0,
      flexShrink: 0,
      alignSelf: 'stretch',
      minHeight: 164,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: dark ? P.figureFill : P.shareSupplies,
    },
    wideBody: {
      flex: 1,
      minWidth: 0,
      justifyContent: 'center',
      // Шаг между строками один и тот же: карточка читается сверху вниз
      // ровным столбцом, а не тремя группами, разведёнными по-разному
      gap: Space.md,
      paddingVertical: Space.lg + 2,
      paddingHorizontal: Space.xl - 2,
    },
    wideFacts: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: Space.md,
    },
    wideHead: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
    // Номер отжимает кружок «написать» вправо, к самому краю карточки
    wideNumberSpace: { flex: 1 },
    wideTitle: { ...T.title, flexShrink: 1 },
    /**
     * Номер не сжимается и не переносится.
     *
     * Стоял `flex: 1`, и пока слева была обложка, места номеру хватало. Без
     * обложки название стало длиннее, номер сжался до нулевой ширины и
     * рассыпался в столбик по одному знаку: «№ / 10 / 37». Сжимается пусть
     * название — у него для этого есть многоточие, а у номера нет.
     */
    wideNumber: { ...T.meta, flexShrink: 0, fontSize: 12.5, color: P.faint },
    widePrice: T.price,
    /**
     * Значок вещи вместо обложки. Квадрат со стороной в строку: он метка,
     * а не картинка, и разрастаться ему нельзя — иначе вернётся ровно то
     * пустое пятно, ради которого обложку и убрали.
     */
    wideMark: {
      width: 30,
      height: 30,
      borderRadius: Radius.sm,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: P.bgSoft,
    },
    wideClientRow: { flexDirection: 'row', alignItems: 'center', gap: Space.sm },
    wideClient: { ...T.meta, fontSize: 13.5, flexShrink: 1, minWidth: 0 },
    wideActions: { flexDirection: 'row', gap: Space.sm },
    work: {
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.xl,
      overflow: 'hidden',
      backgroundColor: P.surface,
    },
    /**
     * Ширина — отдельными стилями, а не «общий flex, а сверху ширина».
     *
     * Так и было сперва, и в ленте на телефоне карточки схлопывались в
     * полоски: `flex: 1` тянет за собой основу шириной в ноль, и никакая
     * `width` поверх её уже не отменяет — в горизонтальной прокрутке
     * растягивать карточку нечему, и от неё остаётся ровно этот ноль.
     */
    workWide: { flexGrow: 1, flexShrink: 1, flexBasis: 260, minWidth: 0, maxWidth: 380 },
    workNarrow: { width: 150, flexGrow: 0, flexShrink: 0, borderRadius: Radius.lg },
    workCover: {
      height: 96,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: dark ? P.figureFill : P.shareSupplies,
    },
    workCoverNarrow: { height: 76 },
    workImage: { width: '100%', height: '100%' },
    workBody: { paddingTop: Space.md, paddingHorizontal: Space.md + 2, paddingBottom: Space.md + 2 },
    workBodyNarrow: { paddingTop: Space.sm + 2, paddingHorizontal: Space.md, paddingBottom: Space.md },
    workTitle: { fontFamily: FontFamily.semibold, fontSize: 14, color: P.ink },
    workNumber: { ...T.meta, fontSize: 12, color: P.faint, marginTop: 2 },

    trackBase: {
      height: 3,
      borderRadius: 2,
      overflow: 'hidden',
      backgroundColor: P.lineSoft,
      marginTop: Space.xs,
    },
    trackFill: { height: 3, backgroundColor: mark },
    trackWarn: { backgroundColor: P.warning },

    upcomingEmpty: { ...T.meta, fontSize: 13, lineHeight: 19 },
    workState: { flexDirection: 'row', alignItems: 'center', gap: 5, flexShrink: 1, minWidth: 0 },
    workStateText: { ...T.meta, fontSize: 12.5, flexShrink: 1 },
    workStateWarn: { color: P.warning, fontFamily: FontFamily.medium },

    /* ——— низ экрана ——— */
    bottom: { gap: Space.xl + 2 },
    bottomWide: { flexDirection: 'row', alignItems: 'flex-start', gap: Space.xxl + Space.xs },
    bottomMain: { flex: 1, minWidth: 0 },
    bottomSide: { gap: Space.xl + 2 },
    bottomSideWide: { width: 340, flexGrow: 0, flexShrink: 0 },

    /* ——— неделя ——— */
    // Потолка по ширине больше нет: в коробочках теперь стоит время, и
    // растянуться им есть чем. Пустой таблицей неделя выглядела как раз
    // из-за того, что внутри ничего не было
    week: { flexDirection: 'row', gap: 6 },
    day: {
      flex: 1,
      minWidth: 0,
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.md,
      paddingVertical: 9,
      paddingHorizontal: 6,
      alignItems: 'center',
      gap: Space.xs,
    },
    dayToday: { borderColor: P.ink },
    dayName: { fontFamily: FontFamily.regular, fontSize: 11, color: P.muted },
    dayNumber: { fontFamily: FontFamily.regular, fontSize: 15, color: P.ink },
    dayNumberToday: { fontFamily: FontFamily.semibold },
    dayOff: { color: P.faint },
    /**
     * Плашка времени в коробочке дня — во всю её ширину.
     *
     * По содержимому она бы вылезала: колонка недели узкая, и «14:00» с
     * полями в неё не всегда входит. Растянутая отдаёт лишнее тексту, а
     * текст обрезается, а не выезжает на рамку (ту же беду чинили на экране
     * слотов).
     */
    slotChip: {
      alignSelf: 'stretch',
      alignItems: 'center',
      borderRadius: 6,
      paddingVertical: 3,
      paddingHorizontal: 4,
    },
    // Занято — заливка, свободно — обводка: занятое время это факт, а
    // свободное — приглашение, и оно должно быть тише
    slotTaken: { backgroundColor: dark ? P.lineSoft : P.sand },
    slotFree: { borderWidth: 1, borderColor: P.line },
    slotText: { ...T.number, fontSize: 11, color: P.muted },
    slotTextTaken: { color: P.ink },
    slotMore: { ...T.meta, fontSize: 11, color: P.faint },

    weekRows: { marginTop: Space.xs },
    eventRow: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: Space.md,
      paddingVertical: Space.md,
      borderTopWidth: 1,
      borderTopColor: P.lineSoft,
    },
    eventTime: {
      ...T.number,
      fontSize: 12.5,
      width: 74,
      color: P.ink,
    },
    eventTimeFree: { fontFamily: FontFamily.regular, color: P.faint },
    eventText: { ...T.meta, fontSize: 13.5, color: P.ink2, flex: 1, minWidth: 0 },
    eventFree: { ...T.meta, fontSize: 13.5, flex: 1, minWidth: 0 },

    /* ——— профиль ——— */
    bars: { flexDirection: 'row', gap: Space.xs },
    bar: { flex: 1, height: 4, borderRadius: 2, backgroundColor: dark ? P.line : P.shareSupplies },
    barDone: { backgroundColor: P.ink },
    chips: { flexDirection: 'row', flexWrap: 'wrap', gap: Space.sm },
    chipsColumn: { flexDirection: 'column', flexWrap: 'nowrap' },
    chipWide: { justifyContent: 'space-between' },
    chip: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 7,
      borderWidth: 1,
      borderColor: P.line,
      borderRadius: Radius.pill,
      paddingVertical: Space.sm,
      paddingHorizontal: Space.lg - 2,
    },
    chipText: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium },

    /* ——— общее ——— */
    pressedSoft: { backgroundColor: P.bgSoft },
  };
});
