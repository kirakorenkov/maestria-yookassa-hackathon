import { ScrollViewStyleReset } from 'expo-router/html';
import { type PropsWithChildren } from 'react';

// Корневой HTML только для веба. Здесь удобно положить глобальные стили,
// которые нельзя задать через React Native StyleSheet.
export default function Root({ children }: PropsWithChildren) {
  return (
    <html lang="ru">
      <head>
        <meta charSet="utf-8" />
        <meta httpEquiv="X-UA-Compatible" content="IE=edge" />
        <meta name="viewport" content="width=device-width, initial-scale=1, shrink-to-fit=no, viewport-fit=cover" />

        {/* Цвет браузерной полосы над сайтом. Без него сверху остаётся серая
            чужая полоса, и на телефоне сайт выглядит вставленным в рамку.
            Два значения: в тёмной теме бордо на чёрном звенит, поэтому там
            берём цвет фона приложения */}
        <meta name="theme-color" media="(prefers-color-scheme: light)" content="#FFFFFF" />
        <meta name="theme-color" media="(prefers-color-scheme: dark)" content="#161311" />

        {/* «Добавить на главный экран»: имя, иконка и запуск без адресной
            строки. Сохранённый на экран сайт открывается как приложение —
            для мастеров, которые заходят каждый день, это и есть приложение */}
        <link rel="manifest" href="/manifest.webmanifest" />
        <link rel="stylesheet" href="/atelier/fonts.css" />

        {/**
         * Значок вкладки — бордовый с белой монограммой.
         *
         * Прежний был почти целиком светлый (измерено на сайте: 77 %
         * ярких точек и ни одной тёмной) и на белой полосе вкладок
         * сливался с фоном — нашу вкладку было не найти среди других.
         *
         * Два размера: 32 для полосы вкладок, 180 для закладки на
         * главный экран. Собираются командой node scripts/make-icons.mjs.
         */}
        <link rel="icon" type="image/png" sizes="32x32" href="/favicon-32.png" />
        <link rel="icon" type="image/png" sizes="64x64" href="/favicon-64.png" />
        <link rel="apple-touch-icon" href="/apple-touch-icon.png" />
        <meta name="apple-mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="Maestria" />
        <meta name="apple-mobile-web-app-status-bar-style" content="default" />
        <ScrollViewStyleReset />
        <style dangerouslySetInnerHTML={{ __html: globalCss }} />
        <script dangerouslySetInnerHTML={{ __html: earlyTheme }} />
      </head>
      <body>{children}</body>
    </html>
  );
}

const globalCss = `
/* Шрифт страницы, а не только наших надписей.

   Каждую надпись приложение красит само (fontFamily из дизайн-системы), но
   страница вокруг них — до запуска JS, в полях ввода, в подсказках внутри
   полей — берёт шрифт браузера. У Chrome по умолчанию он с засечками, и на
   маке это особенно заметно. Здесь тот же список, что в дизайн-системе:
   сначала наш Onest, дальше системный гротеск каждой платформы. */
html, body, input, textarea, select, button {
  font-family: 'Onest_400Regular', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif;
}

/* Убираем браузерную синюю рамку фокуса на всех полях ввода —
   свои поля рисуют фокус сами (подсветка рамки), остальным она не нужна. */
input:focus, textarea:focus, select:focus { outline: none; }

/* Порядок обхода с клавиатуры должен читаться и на кнопках без рамки. */
:where(button, a[href], [role="button"], [role="tab"], [role="checkbox"], [role="switch"]):focus-visible {
  outline: 2px solid currentColor;
  outline-offset: -2px;
}

[data-switch-thumb] { transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1); }

@media (forced-colors: active) {
  [data-maestria-switch] :is([data-switch-track], [data-switch-thumb]) { forced-color-adjust: none; }
  [data-maestria-switch] [data-switch-track] { background-color: Canvas; border-color: ButtonText; }
  [data-maestria-switch] [data-switch-thumb] { background-color: ButtonText; }
  [data-maestria-switch][aria-checked="true"] [data-switch-track] { background-color: Highlight; border-color: Highlight; }
  [data-maestria-switch][aria-checked="true"] [data-switch-thumb] { background-color: HighlightText; }
  :is(button, [role="button"], [role="tab"], [role="checkbox"], [role="switch"], input, textarea, select) {
    /* Outline рисуется даже у кнопок RN Web с нулевой толщиной border. */
    outline: 1px solid ButtonText;
    outline-offset: -1px;
  }
  :is([aria-selected="true"], [aria-pressed="true"], [aria-expanded="true"], [aria-checked="true"]) {
    outline: 2px solid Highlight;
    outline-offset: -2px;
  }
  :is([aria-disabled="true"], :disabled) {
    outline-color: GrayText;
  }
  [data-tab-indicator] {
    forced-color-adjust: none;
    background-color: Highlight !important;
  }
  :is(button, a[href], [role="button"], [role="tab"], [role="checkbox"], [role="switch"], input, textarea, select):focus-visible {
    outline: 3px solid Highlight;
    outline-offset: -3px;
  }
  :is(button, [role="button"], [role="tab"]) svg[fill]:not([fill="none"]),
  :is(button, [role="button"], [role="tab"]) svg [fill]:not([fill="none"]) {
    fill: currentColor;
  }
  :is(button, [role="button"], [role="tab"]) svg[stroke]:not([stroke="none"]),
  :is(button, [role="button"], [role="tab"]) svg [stroke]:not([stroke="none"]) {
    stroke: currentColor;
  }
}

/* ЦВЕТ ФОНА СТРАНИЦЫ — ПО ВЫБОРУ ЧЕЛОВЕКА, А НЕ ПО НАСТРОЙКЕ СИСТЕМЫ.

   Метку data-theme ставит приложение (см. features/theme/theme.tsx),
   медиазапрос ниже — запасной вариант на первый кадр, пока приложение ещё
   не запустилось. Разделять их обязательно: когда система тёмная, а в
   приложении выбрана светлая, страница по одному медиазапросу получала бы
   тёмные правила поверх светлых экранов.

   Своих курсоров здесь больше нет. Были три плотности отрисованной стрелки
   и руки под цвет темы — картинка вместо системного курсора всегда чуть
   отстаёт от него в размере и в задержке, и вместо «наш стиль» получалось
   «курсор ведёт себя не как везде». Системный курсор рисует сам браузер,
   и попасть в него точнее нельзя. */

:root { --page-bg: #FFFFFF; }

html[data-theme="dark"] { --page-bg: #161311; }

@media (prefers-color-scheme: dark) {
  html:not([data-theme="light"]) { --page-bg: #161311; }
}

/* Курсор страницы — обычная стрелка.

   Названа явно, а не оставлена на auto: auto над текстом браузер
   превращает в текстовую балку «I», а правило ниже раздаёт курсор страницы
   всем блокам по наследству. Без этой строки балка вернулась бы. */
body { cursor: default; }

/* Обычные блоки наследуют курсор страницы.

   Без этой строки браузер решает сам: у элемента с текстом курсор auto
   превращается в текстовую балку «I». Приложение написано на React Native,
   где КАЖДАЯ подпись — текстовый узел, и человек, ведя мышь по экрану,
   видел балку на каждом слове: между буквами будто стоят разделители, а
   экран выглядит редактором, а не приложением.

   Выделение при этом не запрещаем — скопировать номер заказа или сообщение
   по-прежнему можно. Меняется только вид курсора. Специфичность нулевая
   (:where), поэтому правила для нажимаемого и для полей ввода сильнее. */
:where(div, span, p, h1, h2, h3, h4, h5, h6, li, td, th, label, strong, em) {
  cursor: inherit;
}

input, textarea, select, [contenteditable="true"] { cursor: text; }

/* ——————————————————————————————————————————————————————————————
   Телефонные мелочи, которых не видно на мониторе

   1. Серая вспышка по тапу. Браузеры на телефоне подсвечивают нажатое
      прямоугольником — поверх наших собственных состояний нажатия это
      выглядит как чужая, случайная подсветка. Гасим: своё у нас есть.

   2. Задержка в треть секунды. Браузер ждёт, не будет ли второго касания
      (двойной тап = увеличить), и только потом отдаёт нажатие. На кнопках
      это ощущается как «приложение думает». Значение manipulation говорит,
      что двойной тап здесь ничего не увеличивает, и ждать незачем. */

* { -webkit-tap-highlight-color: transparent; }

[tabindex]:not(input):not(textarea):not(select),
a, [role="button"] { touch-action: manipulation; }

/* Фон страницы до того, как приложение отрисуется. Без этого при тёмной
   теме браузер сначала показывает белый лист, и человека бьёт вспышкой. */
/* ——————————————————————————————————————————————————————————————
   Страницы витрины прокручиваются сами

   По умолчанию Expo кладёт приложение в блок высотой ровно в экран, а
   прокрутку отдаёт контейнеру внутри. Для вкладок и переписки это верно, для
   витрины — нет: адресная строка браузера не прячется, «потянуть, чтобы
   обновить» не работает, а на iPhone тап по часам не поднимает страницу.

   Метку data-page-scroll вешает хук usePageScroll на тех экранах, где
   прилипших к низу кнопок нет (см. hooks/use-page-scroll.ts). */

html[data-page-scroll],
html[data-page-scroll] body {
  height: auto;
  overflow: visible;
}

html[data-page-scroll] #root {
  height: auto;
  min-height: 100%;
}

body { background-color: var(--page-bg); }

/* Отклика на наведение здесь больше нет — и это осознанный отказ.

   Было общее правило: всё, до чего можно дойти с клавиатуры (а React
   Native Web помечает так каждый нажимаемый элемент), под курсором
   приподнималось, отбрасывало тень и слегка меняло яркость. Задумано как
   подтверждение «элемент живой», на деле — правило по слишком широкому
   признаку: под него попадали и карточка мастера, и одно слово в строке,
   и иконка в шапке. Одинаковое движение на таких разных предметах
   выглядит не откликом, а дрожью; заплатки вроде data-flat, гасившие
   подъём в плотных рядах, — признак того, что признак выбран неверно.

   Что осталось вместо него: у каждого нажимаемого места есть свой вид
   нажатия, заданный в самом экране (pressed && styles.pressed), — он
   привязан к предмету и знает, как этому предмету положено отзываться.
   Курсор над нажимаемым остаётся пальцем: это и есть ответ страницы на
   вопрос «сюда можно нажать». */

/* ——————————————————————————————————————————————————————————————
   Дыхание заглушек
   ——————————————————————————————————————————————————————————————

   Пока грузятся данные, на месте будущих карточек стоят серые заготовки.
   Неподвижная серая плита читается как поломка вёрстки; та же плита,
   медленно пульсирующая, читается как «идёт загрузка».

   Здесь это делает CSS, а не React Native: зацикленная анимация React
   Native в браузере не двигается вовсе, и заглушки замирали. Заодно CSS
   считает такое движение сам, не занимая тот же поток, в котором
   приложение разбирает пришедшие данные. */

@keyframes maestria-pulse {
  0%, 100% { opacity: 0.5; }
  50% { opacity: 1; }
}

[data-skeleton] {
  animation: maestria-pulse 1100ms ease-in-out infinite;
}

/* ——————————————————————————————————————————————————————————————
   Появление карточек
   ——————————————————————————————————————————————————————————————

   Список, возникший разом, глаз читает как готовую картинку: непонятно,
   загрузилось это сейчас или лежало всегда. Тот же список, проявившийся
   снизу вверх, читается как найденный только что ответ.

   Здесь это делает CSS, а не React Native, по важной причине: анимацией
   управляет прозрачность, и если она почему-то не запустится, карточка
   останется невидимой — контент пропадёт из-за украшения. У CSS-правила
   обычное состояние элемента — видимое; анимация только проявляет его.

   Соседи разведены во времени на 45 мс. Дальше шестого шага задержку не
   наращиваем: двадцатая карточка ждала бы почти секунду, и человек успел
   бы решить, что список кончился. */

@keyframes maestria-appear {
  from { opacity: 0; transform: translateY(var(--maestria-appear-offset, 12px)); }
  to { opacity: 1; transform: translateY(0); }
}

[data-appear] {
  animation: maestria-appear 260ms cubic-bezier(0.22, 1, 0.36, 1) both;
}

[data-appear-origin="top"] { --maestria-appear-offset: -12px; }

/* Смена страницы: содержимое коротко проявляется.

   Два одинаковых правила с разными именами — не дублирование: браузер
   проигрывает анимацию один раз на элемент, и приложение чередует имена,
   чтобы каждый следующий переход сыграл заново.

   Только прозрачность и только с 0.82: страница не должна гаснуть
   насовсем, иначе переход внутри приложения выглядит как перезагрузка. */

@keyframes maestria-page-a {
  from { opacity: 0.82; }
  to { opacity: 1; }
}

@keyframes maestria-page-b {
  from { opacity: 0.82; }
  to { opacity: 1; }
}

[data-page="a"] { animation: maestria-page-a 180ms ease-out; }
[data-page="b"] { animation: maestria-page-b 180ms ease-out; }

[data-disclosure] { transition: transform 160ms ease-out; }
[data-disclosure="open"] { transform: rotate(180deg); }

[data-appear="1"] { animation-delay: 45ms; }
[data-appear="2"] { animation-delay: 90ms; }
[data-appear="3"] { animation-delay: 135ms; }
[data-appear="4"] { animation-delay: 180ms; }
[data-appear="5"] { animation-delay: 225ms; }

/* ——————————————————————————————————————————————————————————————
   Тем, кому движение мешает
   ——————————————————————————————————————————————————————————————

   У части людей анимация вызывает тошноту и головокружение — от
   вестибулярных нарушений до мигрени, и они выключают движение в
   настройках системы. Эту просьбу мы выполняем: всё гаснет разом,
   включая появление блоков. Сайт остаётся полностью рабочим — он и
   задуман так, что движение ничего не сообщает, а только подтверждает. */

@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    transition-duration: 0.01ms !important;
  }
}
`;

/**
 * Тема из сохранённого выбора — до загрузки приложения.
 *
 * Медиазапрос выше знает только про настройку системы. Если человек выбрал
 * тему руками, вспышка вернулась бы: светлая система и тёмное приложение
 * дали бы белый лист на полсекунды. Поэтому выбор читается здесь, самым
 * первым делом на странице.
 *
 * Ключ — тот же `maestria.theme`, что и в приложении: на вебе AsyncStorage
 * складывает значения прямо в localStorage под тем же именем.
 */
const earlyTheme = `
(function () {
  try {
    var choice = window.localStorage.getItem('maestria.theme');
    if (choice !== 'light' && choice !== 'dark') return;
    document.documentElement.style.colorScheme = choice;
    // Метка, по которой стили выше выбирают цвета темы. Ставим её здесь, до
    // первого кадра: иначе страница успевает нарисоваться по настройке
    // системы, и человек с тёмной системой и светлым приложением видит
    // вспышку чужой темы, а следом — тёмные правила наведения на светлом.
    document.documentElement.setAttribute('data-theme', choice);
  } catch (e) {
    /* localStorage может быть закрыт настройками браузера — тогда просто
       остаёмся на системной теме */
  }
})();
`;
