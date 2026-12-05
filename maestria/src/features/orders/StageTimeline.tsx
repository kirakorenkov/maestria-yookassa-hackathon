import { Image } from 'expo-image';
import { Check } from 'lucide-react-native';
import { useState } from 'react';
import { Text, useWindowDimensions, View } from 'react-native';

import { PhotoGallery } from '@/components/photo-gallery';
import { ContentWidth, FontFamily, Radius, Space } from '@/constants/design';
import { useResolvedPhotos } from '@/hooks/use-resolved-photos';
import { formatPastDay, formatWhenDay, parseDay } from '@/lib/dates';

import { ORDER_STAGES, lastStage, type OrderStageRow } from './stages';
import { makeStyles, useTheme } from '@/features/theme/theme';

/** С какой ширины лента этапов ложится горизонтально. */
const RIBBON_WIDTH = 560;

/** Сколько фотографий с этапов показываем лентой: три помещаются в ряд. */
const RIBBON_PHOTOS = 3;

/**
 * Ход работы глазами клиента.
 *
 * Показываем ВСЕ этапы, а не только пройденные: человеку важно не только
 * «где мы сейчас», но и «сколько осталось». Список из пяти строк с двумя
 * галочками отвечает на оба вопроса сразу, а строка «шью» — ни на один.
 *
 * На широком экране те же пять этапов лежат горизонтально: пройденный путь
 * и остаток видны одним взглядом, а не прочитыванием списка сверху вниз.
 * Столбик из пяти строк на мониторе занимает половину экрана и всё равно
 * требует читать, чтобы понять — прошли мы половину или почти всё.
 *
 * Пока мастер не отметил ни одного этапа, блок не показываем: пустая полоса
 * из пяти серых кружков выглядит как обещание, которого никто не давал.
 */
export function StageTimeline({
  rows,
  deadline,
  masterName,
  done,
}: {
  rows: OrderStageRow[];
  /** Срок «будет готово до» — он же ответ на «сколько осталось» */
  deadline?: string | null;
  /** Имя мастера под его словами с последнего этапа */
  masterName?: string;
  /**
   * Работа закончена (или прекращена): заказ больше не движется.
   *
   * Без этого блок продолжал жить своей жизнью на завершённом заказе:
   * «Сейчас — к примерке» и «осталось 13 дней» под шапкой «Заказ
   * выполнен». Последний отмеченный этап — не всегда «Готово»: мастер
   * сдаёт вещь и закрывает заказ, не проставив хвост этапов, и лента
   * честно показывала место, где он остановился, — как текущее.
   */
  done?: boolean;
}) {
  const styles = useStyles();
  const { width } = useWindowDimensions();
  const [measured, setMeasured] = useState(0);

  if (rows.length === 0) return null;

  // На законченном заказе текущего этапа нет: есть только то, что было
  const current = done ? null : lastStage(rows);

  /**
   * Ширину берём из двух источников, и это не перестраховка.
   *
   * Окно знает, сколько места у страницы, но не знает, что блок может стоять
   * в колонке уже её. Измерение через onLayout знает точно, но приходит
   * только вторым кадром — а на первом надо уже что-то нарисовать. Поэтому
   * сначала оценка по окну (блок живёт в колонке ContentWidth), потом
   * уточнение по факту.
   */
  const guess = Math.min(width, ContentWidth + Space.lg * 2) - Space.lg * 2;
  const wide = (measured || guess) >= RIBBON_WIDTH;

  return (
    <View
      style={styles.wrap}
      onLayout={(e) => {
        const next = Math.round(e.nativeEvent.layout.width);
        setMeasured((prev) => (prev === next ? prev : next));
      }}
    >
      <Header current={current} deadline={done ? null : deadline} wide={wide} done={done} />

      {/* Законченная работа — списком, а не лентой.
          Лента отвечает на «сколько пройдено и сколько осталось», а у
          закрытого заказа остатка нет. Плюс над ней стоит трекер статуса
          такими же точками: две одинаковые полосы подряд читаются как одно
          и то же, напечатанное дважды. Список выглядит иначе и заодно
          показывает даты и фотографии каждого этапа. */}
      {wide && !done ? (
        <RibbonView rows={rows} current={current} masterName={masterName} />
      ) : (
        <ColumnView rows={rows} onlyDone={done} />
      )}
    </View>
  );
}

/**
 * Шапка блока: где мы сейчас и когда будет готово.
 *
 * Раньше этих двух ответов на экране не было вовсе рядом: этап приходилось
 * вычитывать из списка, а срок стоял отдельным блоком ниже — между ними
 * половина экрана, хотя вопрос у человека один.
 */
function Header({
  current,
  deadline,
  wide,
  done,
}: {
  current: OrderStageRow | null;
  deadline?: string | null;
  wide: boolean;
  done?: boolean;
}) {
  const styles = useStyles();
  const left = daysLeft(deadline);

  return (
    <View style={[styles.head, wide && styles.headWide]}>
      <View style={styles.headMain}>
        <Text style={styles.label}>{done ? 'Как шили' : 'Ход работы'}</Text>
        <Text style={styles.now}>{done ? 'Работа закончена' : nowText(current)}</Text>
        {/* На узком экране срок идёт строкой под заголовком: колонка справа
            там сжала бы дату в столбик по слову */}
        {!wide && deadline ? (
          <Text style={styles.narrowDeadline}>
            Готово до {formatDeadline(deadline)}
            {left ? ` · ${left}` : ''}
          </Text>
        ) : null}
      </View>

      {wide && deadline ? (
        <View style={styles.headSide}>
          <Text style={styles.deadline}>{formatDeadline(deadline)}</Text>
          {left ? <Text style={styles.left}>{left}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}

/** Горизонтальная лента: точки, подписи, фотографии и слова мастера. */
function RibbonView({
  rows,
  current,
  masterName,
}: {
  rows: OrderStageRow[];
  current: OrderStageRow | null;
  masterName?: string;
}) {
  const styles = useStyles();
  const byStage = new Map(rows.map((r) => [r.stage, r]));

  // Фотографии показываем с последних отмеченных этапов: они рассказывают,
  // как вещь выглядит сейчас, а снимок раскроя двухнедельной давности —
  // уже история
  const withPhotos = ORDER_STAGES.flatMap(({ key, label }) => {
    const row = byStage.get(key);
    return row && row.photo_urls.length > 0 ? [{ key, label, row }] : [];
  }).slice(-RIBBON_PHOTOS);

  const shown = useResolvedPhotos(withPhotos.map((p) => p.row.photo_urls[0]));

  return (
    <>
      <View style={styles.ribbon}>
        {ORDER_STAGES.map(({ key }, index) => {
          const done = byStage.has(key);
          const isCurrent = current?.stage === key;

          return (
            // Первая ячейка — только точка, без доли ширины: линии слева у
            // неё нет, и равная доля превращалась в пустоту после точки —
            // первый промежуток выходил вдвое шире остальных
            <View key={key} style={index === 0 ? styles.ribbonStart : styles.ribbonCell}>
              {index > 0 ? <View style={[styles.link, done && styles.linkDone]} /> : null}
              <View
                style={[
                  styles.dot,
                  done && styles.dotDone,
                  // Текущий этап крупнее и бордовый: единственное место, где
                  // человек стоит сейчас, — и единственное бордовое пятно
                  isCurrent && styles.dotCurrent,
                ]}
              />
            </View>
          );
        })}
      </View>

      <View style={styles.captions}>
        {ORDER_STAGES.map(({ key, label }, index) => {
          const row = byStage.get(key);
          const isCurrent = current?.stage === key;
          const align =
            index === 0 ? 'left' : index === ORDER_STAGES.length - 1 ? 'right' : 'center';

          return (
            <View key={key} style={styles.caption}>
              <Text
                style={[
                  styles.captionName,
                  { textAlign: align },
                  !row && styles.captionPending,
                  isCurrent && styles.captionCurrent,
                ]}
              >
                {label}
              </Text>
              {row ? (
                <Text
                  style={[
                    styles.captionDate,
                    { textAlign: align },
                    isCurrent && styles.captionDateCurrent,
                  ]}
                >
                  {formatWhen(row.created_at)}
                </Text>
              ) : null}
            </View>
          );
        })}
      </View>

      {withPhotos.length > 0 ? (
        <View style={styles.photos}>
          {withPhotos.map((item, index) => (
            <View key={item.key} style={styles.photoCell}>
              <View
                style={[
                  styles.photoFrame,
                  current?.stage === item.key && styles.photoFrameCurrent,
                ]}
              >
                {shown[index] ? (
                  <Image source={{ uri: shown[index] }} style={styles.photo} contentFit="cover" />
                ) : null}
              </View>
              <Text style={styles.photoLabel}>{item.label}</Text>
              <Text style={styles.photoDate}>{formatWhen(item.row.created_at)}</Text>
            </View>
          ))}
          {/* Добивка ряда: два фото из трёх тянулись бы во всю ширину и
              выглядели бы крупнее, чем когда их три */}
          {Array.from({ length: RIBBON_PHOTOS - withPhotos.length }, (_, i) => (
            <View key={`gap-${i}`} style={styles.photoCell} />
          ))}
        </View>
      ) : null}

      {/* Слова мастера с последнего этапа: это единственное место на экране,
          где он говорит от себя, — поэтому не строкой в списке, а цитатой */}
      {current?.note ? (
        <View style={styles.quote}>
          <Text style={styles.quoteText}>«{current.note}»</Text>
          <Text style={styles.quoteWho}>{masterName ? `${masterName} · мастер` : 'мастер'}</Text>
        </View>
      ) : null}
    </>
  );
}

/** Вертикальный список — телефон, узкое окно и законченная работа. */
function ColumnView({ rows, onlyDone }: { rows: OrderStageRow[]; onlyDone?: boolean }) {
  const styles = useStyles();
  const { P } = useTheme();
  const byStage = new Map(rows.map((r) => [r.stage, r]));

  /**
   * У закрытого заказа показываем только пройденное.
   *
   * Мастер часто закрывает заказ, не проставив хвост этапов, и «Отделка —
   * петли, подшив, отпаривание» серым висела бы обещанием того, чего уже
   * не будет. Пока работа идёт, неотмеченные этапы наоборот нужны: это и
   * есть ответ на «сколько осталось».
   */
  const stages = onlyDone ? ORDER_STAGES.filter((s) => byStage.has(s.key)) : ORDER_STAGES;

  return (
    <View style={styles.column}>
      {stages.map(({ key, label, hint }) => {
        const row = byStage.get(key);
        const done = !!row;

        return (
          <View key={key} style={styles.row}>
            <View style={styles.markColumn}>
              <View style={[styles.mark, done && styles.markDone]}>
                {done ? <Check size={11} color={P.bg} strokeWidth={3} /> : null}
              </View>
              {/* Линия связывает отметки в одну ленту, а не в пять отдельных
                  строк. У последнего этапа её нет — вести некуда */}
              {key !== stages[stages.length - 1].key ? (
                <View style={[styles.line, done && styles.lineDone]} />
              ) : null}
            </View>

            <View style={styles.body}>
              <Text style={[styles.stage, !done && styles.stagePending]}>{label}</Text>
              {done ? (
                <>
                  <Text style={styles.when}>{formatWhen(row.created_at)}</Text>
                  {row.note ? <Text style={styles.note}>{row.note}</Text> : null}
                  <PhotoGallery urls={row.photo_urls} />
                </>
              ) : (
                <Text style={styles.hint}>{hint}</Text>
              )}
            </View>
          </View>
        );
      })}
    </View>
  );
}

/**
 * «Сейчас — к примерке».
 *
 * Последний этап называется так же, как в списке, только со строчной буквы:
 * фраза читается целиком, а не как подпись, приклеенная к слову «сейчас».
 */
function nowText(current: OrderStageRow | null): string {
  if (!current) return 'Работа началась';
  if (current.stage === 'ready') return 'Вещь готова';

  const label = ORDER_STAGES.find((s) => s.key === current.stage)?.label ?? '';
  return `Сейчас — ${label.charAt(0).toLowerCase()}${label.slice(1)}`;
}

/**
 * Сколько осталось до срока.
 *
 * Дату человек всё равно переводит в дни («третье сентября — это долго?»),
 * поэтому переводим за него. Просроченный срок не прячем: молчание тут
 * читается как «всё идёт по плану», а это неправда.
 */
function daysLeft(deadline?: string | null): string | null {
  if (!deadline) return null;

  const day = 24 * 60 * 60 * 1000;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  const target = parseDay(deadline);
  target.setHours(0, 0, 0, 0);

  const days = Math.round((target.getTime() - today.getTime()) / day);
  if (days < 0) return 'срок прошёл';
  if (days === 0) return 'сегодня';
  if (days === 1) return 'остался 1 день';
  return `осталось ${days} ${plural(days, 'день', 'дня', 'дней')}`;
}

// Без дня недели: строка читается как «Готово до …», а «до в пятницу» —
// не по-русски. «Завтра» и «послезавтра» с предлогом уживаются, они и остаются.
function formatDeadline(iso: string): string {
  return formatWhenDay(iso, { weekday: false });
}

/**
 * Когда этап отмечен.
 *
 * Свежие отметки — словами: «вчера» человек понимает мгновенно, а «12
 * августа» приходится сверять с календарём. Общий помощник в lib/dates
 * делает ровно это; своя копия правила здесь жила до него.
 */
const formatWhen = formatPastDay;

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

const useStyles = makeStyles(({ P, T }) => ({
  wrap: { gap: Space.xs, paddingVertical: Space.sm },
  label: T.label,

  head: { gap: Space.sm },
  headWide: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between', gap: Space.lg },
  headMain: { flexShrink: 1, gap: 6 },
  now: { ...T.h2, fontSize: 21 },
  narrowDeadline: { ...T.meta, fontSize: 12.5, lineHeight: 18 },
  headSide: { alignItems: 'flex-end', gap: 4 },
  /**
   * Дата готовности — шрифтом логотипа, как все крупные числа в проекте.
   * Это единственный ответ на «когда», и он должен читаться раньше подписей.
   */
  deadline: {
    fontFamily: FontFamily.logo,
    fontSize: 26,
    letterSpacing: -0.8,
    color: P.ink,
    fontVariant: ['tabular-nums'],
  },
  left: { ...T.meta, fontSize: 12.5 },

  // ——— горизонтальная лента ———
  ribbon: { flexDirection: 'row', alignItems: 'center', marginTop: Space.lg + 2 },
  /** Ячейка этапа: линия слева от точки и сама точка */
  ribbonCell: { flex: 1, flexDirection: 'row', alignItems: 'center' },
  ribbonStart: { flexDirection: 'row', alignItems: 'center' },
  link: { flex: 1, height: 1.5, backgroundColor: P.line },
  linkDone: { backgroundColor: P.accentGreen },
  dot: { width: 11, height: 11, borderRadius: Radius.pill, backgroundColor: P.line },
  // Пройденный этап зелёный, а не бордовый: бордо в системе значит «нажать»,
  // а здесь нажимать нечего — это состояние
  dotDone: { backgroundColor: P.accentGreen },
  // Текущий этап — янтарный, а не бордовый: бордо значит действие, и на
  // состоянии оно обещало нажатие, которого здесь нет
  dotCurrent: { width: 14, height: 14, backgroundColor: P.accentAmber },

  captions: { flexDirection: 'row', marginTop: 9 },
  caption: { flex: 1, gap: 1 },
  captionName: { ...T.meta, fontSize: 11, lineHeight: 15 },
  captionPending: { color: P.faint },
  captionCurrent: { color: P.ink, fontFamily: FontFamily.semibold },
  captionDate: { ...T.meta, fontSize: 11, lineHeight: 15, color: P.faint },
  captionDateCurrent: { color: P.accentAmber },

  photos: { flexDirection: 'row', gap: 14, marginTop: Space.xl + 2 },
  photoCell: { flex: 1 },
  photoFrame: {
    aspectRatio: 1,
    borderRadius: Radius.lg,
    backgroundColor: P.sand,
    borderWidth: 1,
    borderColor: P.figureLine,
    overflow: 'hidden',
  },
  photoFrameCurrent: { borderColor: P.accentAmber },
  photo: { width: '100%', height: '100%' },
  photoLabel: { ...T.meta, fontSize: 13, color: P.ink, fontFamily: FontFamily.medium, marginTop: 9 },
  photoDate: { ...T.meta, fontSize: 12, color: P.faint, marginTop: 2 },

  quote: {
    marginTop: Space.xl - 2,
    padding: Space.lg,
    backgroundColor: P.sand,
    borderRadius: Radius.xl,
    gap: 10,
  },
  quoteText: { ...T.body, fontSize: 14, lineHeight: 21 },
  quoteWho: { ...T.meta, fontSize: 12.5 },

  // ——— вертикальный список ———
  column: { marginTop: Space.md, gap: Space.xs },
  row: { flexDirection: 'row', gap: Space.md },
  markColumn: { alignItems: 'center', width: 18 },
  mark: {
    width: 16,
    height: 16,
    borderRadius: 8,
    borderWidth: 1,
    borderColor: P.line,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 2,
  },
  markDone: { backgroundColor: P.accentGreen, borderColor: P.accentGreen },
  line: { flex: 1, width: 1, backgroundColor: P.line, marginVertical: 2 },
  lineDone: { backgroundColor: P.success },

  body: { flex: 1, gap: 2, paddingBottom: Space.md },
  stage: { ...T.meta, fontSize: 14, color: P.ink, fontFamily: FontFamily.semibold },
  stagePending: { color: P.faint, fontFamily: FontFamily.regular },
  when: { ...T.meta, fontSize: 12, color: P.faint },
  hint: { ...T.meta, fontSize: 12, color: P.faint },
  note: { ...T.meta, fontSize: 13, lineHeight: 19 },
}));
