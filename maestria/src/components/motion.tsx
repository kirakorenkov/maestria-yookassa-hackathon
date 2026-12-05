import { useEffect, useState, useSyncExternalStore } from 'react';
import { AccessibilityInfo, Animated, Easing, Platform, type ViewStyle } from 'react-native';

/**
 * Движение в интерфейсе.
 *
 * Правило одно: движение ничего не сообщает, оно только подтверждает. Если
 * выключить всю анимацию, приложение обязано остаться понятным — поэтому
 * ниже нет ни одного случая, где смысл держится на движении.
 *
 * Зачем оно тогда нужно. Список, появившийся мгновенно и целиком, глаз
 * читает как готовую картинку: непонятно, загрузилось это сейчас или было
 * всегда. Тот же список, проявившийся снизу вверх за четверть секунды,
 * читается как «вот они, приехали» — и человек видит, что страница живая.
 *
 * Величины намеренно малы: 12 пикселей сдвига и 260 миллисекунд. Всё, что
 * заметно само по себе, через неделю начинает раздражать — интерфейсом
 * пользуются каждый день, а не смотрят один раз.
 */

/**
 * Выключено ли движение в настройках системы.
 *
 * На вебе спрашиваем сам браузер: `AccessibilityInfo` в React Native Web
 * отвечает утвердительно и там, где человек ни о чём не просил, — вся
 * анимация тогда гаснет молча, и заглушки просто стоят серыми плитами.
 * Медиазапрос отвечает точно и меняется на лету, если настройку переключат
 * при открытой странице.
 */
const REDUCED_MOTION = '(prefers-reduced-motion: reduce)';
const serverReducedMotion = () => false;

function readWebReducedMotion() {
  return Platform.OS === 'web' && typeof window !== 'undefined' && window.matchMedia(REDUCED_MOTION).matches;
}

function listenToWebReducedMotion(onChange: () => void) {
  if (Platform.OS !== 'web' || typeof window === 'undefined') return () => {};
  const query = window.matchMedia(REDUCED_MOTION);
  query.addEventListener('change', onChange);
  return () => query.removeEventListener('change', onChange);
}

export function useReducedMotion(): boolean {
  // В Expo статические страницы собираются без window. При первом рендере
  // браузер запрещает движение через CSS, пока React не прочитает настройку.
  const webReduced = useSyncExternalStore(listenToWebReducedMotion, readWebReducedMotion, serverReducedMotion);
  const [nativeReduced, setNativeReduced] = useState(false);

  useEffect(() => {
    if (Platform.OS === 'web') return;

    let alive = true;

    AccessibilityInfo.isReduceMotionEnabled().then((value) => {
      if (alive) setNativeReduced(value);
    });

    const sub = AccessibilityInfo.addEventListener('reduceMotionChanged', setNativeReduced);

    return () => {
      alive = false;
      sub.remove();
    };
  }, []);

  return Platform.OS === 'web' ? webReduced : nativeReduced;
}

/**
 * Нативный движок анимации — только на телефоне.
 *
 * В браузере его нет: React Native Web считает такие анимации нативными и
 * не двигает их вовсе. Разница только в том, в каком потоке считается
 * движение, — на вид она незаметна.
 */
const NATIVE_DRIVER = Platform.OS !== 'web';

/** Короткое имя: проверка на браузер встречается в файле часто. */
const WEB = Platform.OS === 'web';

/** Метка `data-skeleton` для браузера — по ней CSS качает прозрачность. */
function skeletonMark(reduced: boolean): object {
  return WEB && !reduced ? { dataSet: { skeleton: '1' } } : {};
}

/**
 * Метка `data-appear` со ступенью задержки — по ней CSS проявляет карточку.
 *
 * Когда движение выключено в системе, метки нет вовсе: элемент рисуется
 * обычным образом, без единого правила-исключения где-то ещё.
 */
function appearMark(index: number, reduced: boolean, fromTop: boolean): object {
  return WEB && !reduced
    ? { dataSet: { appear: String(Math.min(index, 5)), appearOrigin: fromTop ? 'top' : undefined } }
    : {};
}

/**
 * То же появление, но без лишнего слоя в разметке.
 *
 * Обёртка <Appear> годится не везде: в сетке каталога карточка сама
 * растягивается по колонке, и вставленный между ней и строкой контейнер
 * ломает раскладку — плитки схлопываются в полоски. Здесь метка вешается
 * прямо на карточку, разметка не меняется вовсе.
 *
 * Просьбу «не двигать» здесь выполняет само правило в CSS: при выключенном
 * в системе движении анимация гаснет, а элемент остаётся видимым.
 */
export function appearProps(index: number): object {
  return WEB ? { dataSet: { appear: String(Math.min(index, 5)) } } : {};
}

/**
 * Смена страницы: содержимое коротко проявляется.
 *
 * Без этого переход происходит подменой кадра — был один экран, стал
 * другой, ничего между ними. Глазу не за что зацепиться, и переход
 * читается как перезагрузка страницы, а не как движение внутри
 * приложения.
 *
 * Только прозрачность, без сдвига. Сдвинуть содержимое нельзя: шапка
 * живёт в том же дереве, и вместе с ней уезжала бы вся навигация.
 *
 * Имя правила чередуется между двумя, потому что браузер проигрывает
 * анимацию один раз на элемент: если оставить одно имя, второй переход
 * не сыграет. Пересоздавать дерево через key было бы честнее по виду, но
 * дороже по сути — размонтировался бы весь навигатор со всем, что в нём
 * загружено.
 */
export function usePageTransition(pathname: string): object {
  const reduced = useReducedMotion();
  const [step, setStep] = useState(0);

  useEffect(() => {
    setStep((n) => n + 1);
  }, [pathname]);

  if (!WEB || reduced) return {};
  return { dataSet: { page: step % 2 === 0 ? 'a' : 'b' } };
}

/**
 * Блок проявляется снизу вверх.
 *
 * `index` разводит соседей во времени: карточки в списке появляются не
 * разом, а одна за другой. Это тот самый признак, по которому страница
 * читается как собранная только что. Задержка обрезана пятью шагами —
 * иначе двадцатая карточка ждала бы секунду, и человек успел бы решить,
 * что список кончился.
 */
export function Appear({
  children,
  index = 0,
  style,
  fromTop = false,
}: {
  children: React.ReactNode;
  index?: number;
  style?: ViewStyle | ViewStyle[];
  fromTop?: boolean;
}) {
  const reduced = useReducedMotion();
  // Значение живёт в useState, а не в useRef: содержимое ref нельзя
  // читать во время отрисовки, и линтер справедливо на это ругается.
  const [progress] = useState(() => new Animated.Value(WEB ? 1 : 0));

  /**
   * В браузере проявлением занимается CSS (см. +html.tsx), и начинается
   * оно с видимого состояния. Это не придирка к движку: прозрачностью
   * управляет анимация, и если она не запустится — например, вкладку
   * открыли в фоне и кадры не рисуются, — карточка останется невидимой.
   * Контент не должен пропадать из-за украшения.
   */
  useEffect(() => {
    if (reduced || WEB) {
      progress.setValue(1);
      return;
    }

    const animation = Animated.timing(progress, {
      toValue: 1,
      duration: 260,
      delay: Math.min(index, 5) * 45,
      easing: Easing.out(Easing.cubic),
      useNativeDriver: NATIVE_DRIVER,
    });

    animation.start();
    return () => animation.stop();
  }, [index, progress, reduced]);

  return (
    <Animated.View
      {...appearMark(index, reduced, fromTop)}
      style={[
        style,
        {
          opacity: progress,
          transform: [
            {
              translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [fromTop ? -12 : 12, 0] }),
            },
          ],
        },
      ]}
    >
      {children}
    </Animated.View>
  );
}

/**
 * Заглушка на время загрузки.
 *
 * Крутилка на пустом экране сообщает только одно: «ждите». Сколько ждать и
 * что приедет — неизвестно, и первые секунды человек смотрит в пустоту.
 * Серая заготовка будущей карточки отвечает на оба вопроса сразу: контент
 * такой формы, столько-то штук, вот-вот будет. Страница при этом не
 * прыгает, когда данные приезжают, — место под них уже занято.
 *
 * Пульсация медленная, 1100 мс на цикл: заглушка должна дышать, а не
 * мигать. Мигание глаз воспринимает как поломку.
 */
export function Skeleton({
  height = 16,
  width = '100%',
  radius = 8,
  square = false,
  style,
}: {
  height?: number;
  width?: number | `${number}%`;
  radius?: number;
  /**
   * Квадрат под будущую фотографию: высота считается от ширины ячейки, а не
   * задаётся числом. Задать её числом нельзя — ширина колонки известна
   * только в браузере и меняется вместе с окном.
   */
  square?: boolean;
  style?: ViewStyle | ViewStyle[];
}) {
  const reduced = useReducedMotion();
  const [pulse] = useState(() => new Animated.Value(0.5));

  useEffect(() => {
    // В браузере дышать заглушке помогает CSS (см. +html.tsx): зацикленная
    // анимация React Native там не двигается, и заготовки замирали серыми
    // плитами — хуже, чем совсем без них.
    if (reduced || WEB) {
      pulse.setValue(reduced ? 0.5 : 1);
      return;
    }

    const animation = Animated.loop(
      Animated.sequence([
        Animated.timing(pulse, {
          toValue: 1,
          duration: 550,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
        Animated.timing(pulse, {
          toValue: 0.5,
          duration: 550,
          easing: Easing.inOut(Easing.quad),
          useNativeDriver: NATIVE_DRIVER,
        }),
      ]),
    );

    animation.start();
    return () => animation.stop();
  }, [pulse, reduced]);

  return (
    <Animated.View
      // Метка для CSS-правила, которое качает прозрачность в браузере.
      // Когда движение выключено в системе, метки нет — и заглушка стоит
      // ровно, без единого правила-исключения где-то ещё.
      //
      // `dataSet` — свойство React Native Web: типов для него в React Native
      // нет, поэтому подмешиваем отдельно, как это уже сделано в чате.
      {...skeletonMark(reduced)}
      // Цвет намеренно не из палитры бренда: заглушка не должна выглядеть
      // содержимым. Полупрозрачный серый ложится и на светлую, и на тёмную
      // тему, не заводя отдельный набор цветов ради временного элемента.
      style={[
        square
          ? { width, aspectRatio: 1 }
          : { height, width },
        {
          borderRadius: radius,
          backgroundColor: 'rgba(128, 128, 128, 0.18)',
          opacity: pulse,
        },
        style,
      ]}
    />
  );
}
