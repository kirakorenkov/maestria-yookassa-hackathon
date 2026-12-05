import { Image } from 'expo-image';
import { X } from 'lucide-react-native';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Animated,
  Easing,
  Modal,
  Platform,
  Pressable,
  Text,
  useWindowDimensions,
  View,
} from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { useReducedMotion } from '@/components/motion';
import { Space } from '@/constants/design';
import { makeStyles } from '@/features/theme/theme';
import { thumbUrl } from '@/lib/thumbs';

/**
 * Откуда фотография прилетела: место плитки на экране в момент нажатия.
 *
 * Меряется по нажатию, а не хранится заранее: список прокручивается, и
 * координаты, снятые при отрисовке, к моменту нажатия уже неверны.
 */
export interface PhotoOrigin {
  x: number;
  y: number;
  width: number;
  height: number;
}


/**
 * Померить плитку и отдать её место — общий помощник для всех, кто
 * открывает фотографию.
 *
 * Меряем по нажатию, а не при отрисовке: почти каждая плитка живёт внутри
 * прокрутки, и координаты, снятые заранее, к моменту нажатия сдвинуты ровно
 * на величину прокрутки. Мерка приходит следующим кадром, поэтому и
 * открывать просмотрщик надо в ответе, а не рядом с вызовом, — иначе он
 * успеет показаться раньше, чем узнает, откуда расти.
 */
export function measureOrigin(node: unknown, done: (from: PhotoOrigin | null) => void) {
  if (!node) return done(null);

  const view = node as Partial<MeasurableView>;
  if (typeof view.measureInWindow === 'function') {
    return view.measureInWindow((x, y, width, height) =>
      done(width && height ? { x, y, width, height } : null),
    );
  }

  /**
   * В браузере ссылка на View — это обычный узел страницы, и метода
   * measureInWindow у него может не быть вовсе. Спрашиваем страницу напрямую:
   * ответ приходит сразу, тем же кадром, и в тех же координатах экрана.
   */
  const element = node as Partial<Element>;
  if (typeof element.getBoundingClientRect === 'function') {
    const r = element.getBoundingClientRect();
    return done(r.width && r.height ? { x: r.left, y: r.top, width: r.width, height: r.height } : null);
  }

  done(null);
}

/**
 * Открыть фотографию с полётом из плитки — в одну строку на экран.
 *
 * Полёту нужны две вещи: адрес снимка и место плитки, из которой его
 * открыли. Место надо померить в момент нажатия, а не заранее (список
 * прокручивается), и открыть просмотрщик уже в ответе на мерку. Каждый
 * экран, который показывает фотографии, повторял эти три шага — а половина
 * экранов их не повторяла, и там снимок открывался подменой кадра.
 *
 * Ключ — обычно сам адрес снимка: он уникален в пределах экрана и уже есть
 * под рукой там, где рисуется плитка.
 */
export function usePhotoOpener() {
  const [url, setUrl] = useState<string | null>(null);
  const [from, setFrom] = useState<PhotoOrigin | null>(null);
  const tiles = useRef<Record<string, unknown>>({});

  const bind = useCallback(
    (key: string) => (node: unknown) => {
      tiles.current[key] = node;
    },
    [],
  );

  const open = useCallback((key: string, photo: string) => {
    measureOrigin(tiles.current[key], (at) => {
      setFrom(at);
      setUrl(photo);
    });
  }, []);

  const close = useCallback(() => setUrl(null), []);

  return { url, from, open, close, bind };
}

/** Всё, что умеет сказать, где оно на экране. */
export interface MeasurableView {
  measureInWindow: (cb: (x: number, y: number, width: number, height: number) => void) => void;
}

/** Короткое имя: проверка на браузер встречается ниже несколько раз. */
const WEB = Platform.OS === 'web';

/**
 * Сколько длится полёт и с каким разгоном.
 *
 * Открытие длиннее закрытия: открывая, человек ждёт и разглядывает — движение
 * успевает объяснить, откуда взялся снимок; закрывая, он уже принял решение,
 * и длинное движение читается как задержка.
 *
 * Кривая с резким стартом и долгим торможением: она читается как «предмет
 * прилетел и мягко встал на место», а не как «сработал таймер».
 */
const OPEN_MS = 360;
const CLOSE_MS = 220;
const EASE_OUT = 'cubic-bezier(0.16, 1, 0.3, 1)';
const EASE_IN = 'cubic-bezier(0.5, 0, 0.75, 0)';

/** Доля экрана под фотографию — та же, что была у неподвижного просмотра. */
const FULL_WIDTH = 0.94;
const FULL_HEIGHT = 0.84;

/**
 * Фото на весь экран. Один просмотрщик на всё приложение.
 *
 * Раньше открыть фото умели только отзывы, заказы и чаты — через
 * PhotoGallery. На странице мастера обложка и работы были обычными
 * картинками: человек нажимал на работу, чтобы разглядеть шов, и ничего не
 * происходило. Витрина, на которую нельзя посмотреть вблизи.
 *
 * Закрывается нажатием куда угодно: на телефоне это привычнее, чем искать
 * крестик, — но крестик всё равно рисуем, потому что на вебе мышью ищут
 * именно его.
 *
 * Открывается фотография ростом из своей плитки, а не подменой кадра.
 * Причина не в красоте: подмена кадра не отвечает на вопрос «а это то же
 * самое фото или другое?». В ленте из восьми работ, нажав на третью,
 * человек видел вспышку чёрного и незнакомую картинку во весь экран — и
 * первым делом сверял, ту ли он открыл. Рост из плитки отвечает на это
 * движением: связь между плиткой и большим снимком видна, а не додумана.
 *
 * Когда движение в системе выключено, роста нет — фотография просто
 * появляется. Смысл на движении здесь не держится, как и везде в проекте.
 */
export function PhotoViewer({
  url,
  from,
  onClose,
}: {
  url: string | null;
  /** Плитка, из которой открыли. Нет — фотография просто проявится. */
  from?: PhotoOrigin | null;
  onClose: () => void;
}) {
  const styles = useStyles();
  const insets = useSafeAreaInsets();
  const { width, height } = useWindowDimensions();
  const reduced = useReducedMotion();

  const open = url !== null;

  /**
   * 0 — фотография в плитке, 1 — раскрыта.
   *
   * Значение в useState, а не в useRef: содержимое ref нельзя читать во
   * время отрисовки — то же правило, что и в остальной анимации проекта.
   */
  const [progress] = useState(() => new Animated.Value(0));

  /**
   * Куда лететь: прямоугольник раскрытой фотографии в середине экрана.
   *
   * Считаем сами, а не спрашиваем разметку: анимация должна начаться в том
   * же кадре, что и открытие, а измерение приходит на кадр позже — и
   * фотография успевала бы мигнуть в конечном размере.
   */
  /** Уменьшенная копия того же снимка — подложка на время загрузки */
  const thumb = thumbUrl(url);

  const fullWidth = width * FULL_WIDTH;
  const fullHeight = height * FULL_HEIGHT;

  /**
   * Насколько плитка меньше раскрытой фотографии — и куда сдвинут её центр.
   *
   * Масштаб один на обе стороны, хотя плитка почти всегда другой формы.
   * Разные масштабы по осям на четверть секунды растянули бы лицо или
   * вещь — а именно вещь человек в этот момент и разглядывает.
   */
  const scale = from ? Math.max(from.width / fullWidth, from.height / fullHeight) : 1;
  const shiftX = from ? from.x + from.width / 2 - width / 2 : 0;
  const shiftY = from ? from.y + from.height / 2 - height / 2 : 0;

  /**
   * ПОЛЁТ ИЗ ПЛИТКИ. Почему теперь он не дёргается.
   *
   * Он переделывался несколько раз и каждый раз дёргался, пока причину не
   * нашли: движению отдавали те же кадры, в которые браузер РАЗЖИМАЛ снимок
   * в полный размер — несколько тысяч точек по стороне. Никакая кривая и
   * никакой способ анимации этого не обходят.
   *
   * Теперь летит не оригинал, а уменьшенная копия, которую человек только
   * что видел в списке: она уже разжата и лежит в памяти браузера, и на
   * время полёта у браузера нет ни одной тяжёлой работы. Оригинал
   * подключается ПОСЛЕ приземления (см. showFull ниже), а качается
   * параллельно полёту — к моменту подмены он обычно уже здесь, и подмена не
   * видна: кадр тот же, меняется только резкость.
   *
   * Двигаем только превращение и прозрачность — их браузер считает на той же
   * стороне, что и прокрутку, не трогая разметку. Ни размеров, ни теней, ни
   * яркости в анимации нет намеренно: любое из них заставляет пересчитывать
   * страницу каждый кадр.
   *
   * Растём из уменьшенного, а не в увеличенное: сам блок всегда конечного
   * размера, и в начале он ПРИЖАТ масштабом меньше единицы. Поэтому картинку
   * браузер растрирует сразу в конечном разрешении, и на финише она резкая —
   * при обратном порядке она приезжала бы мыльной.
   *
   * В приложении то же самое считает нативный движок (Animated с
   * useNativeDriver), там разметка не участвует и подавно.
   */
  const box = useRef<View | null>(null);
  /** Затемнение и надписи поверх него — гаснут и зажигаются вместе с полётом */
  const tint = useRef<View | null>(null);
  const chrome = useRef<View | null>(null);

  /**
   * Оригинал подключён? Ключом служит сам адрес, а не «да/нет»: при переходе
   * к другому снимку значение перестаёт совпадать само, и обнулять его
   * отдельно не нужно.
   */
  const [fullFor, setFullFor] = useState<string | null>(null);
  const flying = WEB && !reduced && !!from;
  const showFull = !flying || fullFor === url;

  /** Идёт обратный полёт — чтобы второе нажатие не запустило его снова */
  const closing = useRef(false);

  useEffect(() => {
    if (!open) return;

    if (WEB) {
      const node = box.current as unknown as HTMLElement | null;
      const tintNode = tint.current as unknown as HTMLElement | null;
      const chromeNode = chrome.current as unknown as HTMLElement | null;
      if (!node) return;

      const paint = (el: HTMLElement | null, opacity: string, transition: string) => {
        if (!el) return;
        el.style.transition = transition;
        el.style.opacity = opacity;
      };

      /**
       * На страницу никто не смотрит — не летим вовсе.
       *
       * В скрытой вкладке браузер не выдаёт кадров: начатый полёт замирает на
       * первом кадре и остаётся так до возвращения. Показывать потом «снимок,
       * застрявший в пути» незачем — если движение увидеть некому, его и нет.
       */
      const hidden = typeof document !== 'undefined' && document.hidden;

      const willFly = flying && !hidden;

      if (willFly) {
        // Начало: снимок стоит ровно на месте своей плитки, экран ещё светлый
        node.style.transition = 'none';
        node.style.transform = `translate(${shiftX}px, ${shiftY}px) scale(${scale})`;
        // Предупреждаем браузер заранее: слой готовится до первого кадра
        // движения, а не в нём — иначе первый кадр уходит на подготовку слоя
        node.style.willChange = 'transform';
        paint(tintNode, '0', 'none');
        paint(chromeNode, '0', 'none');

        // Оригинал качаем параллельно полёту, но на экран не выпускаем: сеть
        // движению не мешает, а разжатие мешает, и оно будет после посадки
        if (url) void Image.prefetch(url);
      }

      /* Два кадра ожидания, а не один: браузер должен успеть нарисовать
         снимок в исходном месте, иначе превращать будет нечего */
      let second = 0;
      const first = willFly
        ? requestAnimationFrame(() => {
            second = requestAnimationFrame(() => {
              node.style.transition = `transform ${OPEN_MS}ms ${EASE_OUT}`;
              node.style.transform = 'translate(0px, 0px) scale(1)';
              paint(tintNode, '1', `opacity ${OPEN_MS}ms linear`);
              paint(chromeNode, '1', `opacity ${OPEN_MS}ms linear`);
            });
          })
        : 0;

      /**
       * Посадка — по времени, а не по кадрам.
       *
       * Она нужна и тогда, когда полёта не было: именно здесь подключается
       * оригинал снимка. Без неё в скрытой вкладке (и при выключенном в
       * системе движении) на экране навсегда оставалась бы уменьшенная копия.
       */
      const landed = setTimeout(() => {
        // Слой больше не нужен: держать его после движения — зря занятая
        // память видеокарты, на слабом телефоне это заметно
        node.style.willChange = 'auto';

        /* Конечное положение ставим руками. Для полёта это страховка на
           случай, когда кадров не было вовсе; без полёта — единственный
           способ стереть смещение, оставшееся от прошлого открытия: слой
           совместимости не переписывает превращение, когда новое значение
           единица, и считает, что писать нечего. */
        node.style.transition = 'none';
        node.style.transform = 'translate(0px, 0px) scale(1)';
        paint(tintNode, '1', 'none');
        paint(chromeNode, '1', 'none');

        setFullFor(url);
      }, willFly ? OPEN_MS + 40 : 0);

      return () => {
        cancelAnimationFrame(first);
        cancelAnimationFrame(second);
        clearTimeout(landed);
      };
    }

    if (reduced || !from) {
      progress.setValue(1);
      return;
    }

    progress.setValue(0);
    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: OPEN_MS,
      easing: Easing.out(Easing.cubic),
      // Нативному движку такую анимацию отдать можно: сдвиг, масштаб и
      // прозрачность он считает сам, не трогая разметку
      useNativeDriver: true,
    });

    animation.start();
    return () => animation.stop();
  }, [open, from, progress, reduced, width, height, flying, shiftX, shiftY, scale, url]);

  /**
   * Закрытие — тот же полёт наоборот.
   *
   * Без него снимок исчезал подменой кадра: только что был во весь экран — и
   * сразу список, в котором ещё надо найти глазами, откуда ты вышел. Обратный
   * полёт возвращает взгляд ровно на ту плитку.
   *
   * Окно закрывает не сам просмотрщик, а тот, кто его открыл, поэтому сначала
   * проигрываем движение и только потом сообщаем наверх.
   */
  const requestClose = useCallback(() => {
    const node = box.current as unknown as HTMLElement | null;
    // В скрытой вкладке кадров нет — движение всё равно никто не увидит, а
    // задержка перед закрытием останется. Закрываем сразу
    const hidden = typeof document !== 'undefined' && document.hidden;
    if (!flying || hidden || !node || closing.current) return onClose();

    closing.current = true;
    const tintNode = tint.current as unknown as HTMLElement | null;
    const chromeNode = chrome.current as unknown as HTMLElement | null;

    node.style.willChange = 'transform';
    node.style.transition = `transform ${CLOSE_MS}ms ${EASE_IN}`;
    node.style.transform = `translate(${shiftX}px, ${shiftY}px) scale(${scale})`;
    for (const el of [tintNode, chromeNode]) {
      if (!el) continue;
      el.style.transition = `opacity ${CLOSE_MS}ms linear`;
      el.style.opacity = '0';
    }

    setTimeout(() => {
      closing.current = false;
      onClose();
    }, CLOSE_MS);
  }, [flying, onClose, shiftX, shiftY, scale]);

  /**
   * Полёт для приложения. В браузере его ведёт сам узел страницы (выше),
   * и обычных стилей здесь нет вовсе.
   */
  const flight =
    WEB || !from
      ? null
      : {
          opacity: progress.interpolate({ inputRange: [0, 0.4, 1], outputRange: [0.4, 1, 1] }),
          transform: [
            { translateX: progress.interpolate({ inputRange: [0, 1], outputRange: [shiftX, 0] }) },
            { translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [shiftY, 0] }) },
            { scale: progress.interpolate({ inputRange: [0, 1], outputRange: [scale, 1] }) },
          ],
        };

  return (
    <Modal
      visible={open}
      transparent
      /* Проявление окна отдано нам, а не системе.

         В браузере системное проявление ведёт JS: он покадрово меняет
         прозрачность целого экрана со снимком в полный размер — те же кадры,
         в которые браузер снимок разжимает. Ниже это делает отдельный тонкий
         слой затемнения, и работы в кадре ровно одна: сложить два готовых
         слоя. В приложении проявление ведёт система, там оно бесплатное. */
      animationType={WEB ? 'none' : 'fade'}
      onRequestClose={requestClose}
    >
      <Pressable style={styles.backdrop} onPress={requestClose}>
        {/* Затемнение — отдельным слоем ПОД снимком, а не заливкой подложки:
            иначе гасить его пришлось бы вместе со снимком, который в это
            время летит. Нажатия не принимает — их принимает подложка */}
        <View ref={tint} style={styles.tint} pointerEvents="none" />

        {url ? (
          <Animated.View ref={box} style={[{ width: fullWidth, height: fullHeight }, flight]}>
            {/* Во время полёта показываем уменьшенную копию — ту самую, что
                человек только что видел в списке: она уже разжата, и кадрам
                движения не достаётся никакой работы. Оригинал подключается
                после посадки; пока он грузится, его собственная подложка —
                та же копия, поэтому пустоты не бывает ни на миг.

                Копии может не быть (снимки, загруженные до её появления) —
                тогда полёта нет вовсе и сразу показывается оригинал. */}
            <Image
              source={{ uri: showFull || !thumb ? url : thumb }}
              placeholder={thumb ? { uri: thumb } : undefined}
              placeholderContentFit="contain"
              style={styles.full}
              contentFit="contain"
              cachePolicy="memory-disk"
              /* Своего проявления у картинки нет: подмена копии на оригинал
                 должна быть незаметной, а плавное появление поверх копии
                 читалось бы как мигание */
              transition={0}
            />
          </Animated.View>
        ) : null}

        {/* Надписи поверх затемнения — своим слоем, чтобы гаснуть вместе с
            ним и не мешать снимку лететь. Слой сквозной для нажатий, его
            дети — нет: крестик должен нажиматься */}
        <View ref={chrome} style={styles.chrome} pointerEvents="box-none">
          <Text style={styles.hint}>Нажмите, чтобы закрыть</Text>

          {/* Настоящая кнопка, а не рисунок. Раньше крестик был просто View:
              нажатие всё равно срабатывало, потому что закрывает вся
              подложка, — но курсор над ним не менялся, и с клавиатуры он был
              недоступен */}
          <Pressable
            style={({ pressed }) => [
              styles.close,
              // Отступ от чёлки, а не от края экрана: при жёстких 24 точках
              // крестик на айфоне оказывался под строкой состояния
              { top: Math.max(insets.top, Space.sm) + Space.md },
              pressed && styles.closePressed,
            ]}
            onPress={requestClose}
            hitSlop={10}
            accessibilityRole="button"
            accessibilityLabel="Закрыть фото"
          >
            <X size={20} color="#FFFFFF" strokeWidth={2} />
          </Pressable>
        </View>
      </Pressable>
    </Modal>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  backdrop: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  // Затемнение и слой надписей занимают весь экран и лежат по обе стороны
  // от снимка: одно под ним, другое над
  tint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(0,0,0,0.92)',
  },
  chrome: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
  },
  full: { width: '100%', height: '100%' },
  // Подсказка внизу, а не под снимком: слой надписей не участвует в раскладке
  hint: {
    ...T.meta,
    color: P.faint,
    position: 'absolute',
    left: 0,
    right: 0,
    bottom: Space.xl,
    textAlign: 'center',
  },
  /**
   * Крестик белый и в кружке — и то и другое жёстко, мимо темы.
   *
   * Подложка просмотрщика всегда тёмная, какая бы тема ни стояла, поэтому
   * цвет из палитры делал крестик невидимым: в тёмной теме он брал почти
   * чёрный, и казалось, что крестика вовсе нет. Кружок нужен затем, что
   * фото под крестиком бывает светлым — белые линии на белом платье теряются.
   */
  close: {
    position: 'absolute',
    right: Space.xl,
    width: 36,
    height: 36,
    borderRadius: 18,
    alignItems: 'center',
    justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.45)',
  },
  closePressed: { backgroundColor: 'rgba(0,0,0,0.7)' },
}));
