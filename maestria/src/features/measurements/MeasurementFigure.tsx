import { Pressable, Text, View } from 'react-native';
import Svg, { Circle, Ellipse, G, Line, Path, Rect } from 'react-native-svg';

import { FontFamily, Radius } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import {
  ARM_OFFSET,
  FIGURE_GEOMETRY,
  FIGURE_VIEWBOX,
  TORSO,
  type FigureSex,
  type FigureView,
  type MeasureLine,
} from './figure-spec';
import { type MeasurementKey } from './types';

/**
 * Фигура для снятия мерок: где именно проходит лента.
 *
 * Половина людей не знает, что мерить, — и это не про невнимательность.
 * «Обхват груди» звучит понятно ровно до момента, когда человек берёт
 * ленту и не понимает, вести её по самым выступающим точкам или под
 * грудью. Текст это объясняет, но текст читают после того, как ошиблись.
 *
 * Здесь связь двусторонняя: нажали линию на фигуре — открылось поле,
 * встали в поле — загорелась линия. Ошибиться, видя ленту на теле, почти
 * невозможно.
 *
 * Почему плоская фигура, а не трёхмерная модель. Задача — показать, где
 * идёт лента, а не показать тело: объёмная модель тянет мегабайты и
 * вращение, но вращать нечего — человеку нужна одна линия, и она
 * прекрасно живёт на плоскости. Зато проекций три: спереди, сбоку и
 * сзади — ширину плеч и длину руки честнее мерить по спине.
 */

/** Подпись у ленты: значение или прочерк, если мерки ещё нет. */
function labelText(key: MeasurementKey, value: string | undefined, vertical: boolean): string {
  const shown = value?.trim() ? `${value.trim()} см` : '—';
  if (!vertical) return shown;

  // Вертикальную выноску без имени не опознать: их на фигуре три, и все
  // выглядят одинаково — палка с засечками у края
  const name =
    key === 'height' ? 'Рост' : key === 'arm_length' ? 'длина руки' : 'длина ноги';
  return `${name} · ${shown}`;
}

export function MeasurementFigure({
  sex,
  view,
  selected,
  values,
  onSelect,
  maxHeight,
}: {
  sex: FigureSex;
  view: FigureView;
  selected: MeasurementKey | null;
  values: Partial<Record<MeasurementKey, string>>;
  onSelect: (key: MeasurementKey) => void;
  /**
   * Потолок высоты картинки. Задаёт экран, а не она сама.
   *
   * Фигура вытянута почти вдвое (280 к 600), и по ширине телефона она
   * выходила под шестьсот точек — выше, чем весь экран: чтобы увидеть ноги,
   * приходилось листать. Здесь экран говорит, сколько высоты он может
   * отдать, а ширина считается от неё по тем же пропорциям.
   */
  maxHeight?: number;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const lines = FIGURE_GEOMETRY[sex][view];
  const arms = ARM_OFFSET[sex];

  const body = { fill: P.figureFill, stroke: P.figureLine, strokeWidth: 1.5 };

  return (
    <View style={styles.card}>
      <View style={[styles.stage, maxHeight ? { height: maxHeight, width: undefined } : null]}>
        <Svg
          width="100%"
          height="100%"
          viewBox={`0 0 ${FIGURE_VIEWBOX.width} ${FIGURE_VIEWBOX.height}`}
        >
          {/* ——— силуэт ——— */}
          <G {...body} strokeLinejoin="round">
            {view === 'side' ? (
              <>
                <Path d="M 136,17 C 155,17 166,31 166,50 C 166,59 169,63 171,68 C 173,72 170,75 166,75 L 161,75 C 159,83 151,86 141,86 C 125,86 113,70 113,49 C 113,30 121,17 136,17 Z" />
                <Path d="M 129,80 L 151,80 L 151,104 C 151,110 146,113 140,113 C 133,113 129,110 129,104 Z" />
                <Circle cx={152} cy={124} r={18} />
                <Path d="M 122,340 C 120,370 122,410 125,440 C 127,462 130,486 131,510 L 131,552 L 149,552 L 150,508 C 152,480 154,452 155,424 C 157,392 158,362 156,338 Z" />
                <Path d="M 128,548 L 150,548 L 152,566 L 170,576 C 173,580 170,582 166,582 L 128,582 C 124,582 122,579 123,574 Z" />
                <Path d={TORSO[sex][view]} />
                <Rect x={156} y={116} width={19} height={112} rx={9.5} transform="rotate(-3 165 116)" />
                <Rect x={158} y={218} width={17} height={98} rx={8.5} transform="rotate(-1 166 218)" />
                <Ellipse cx={166} cy={324} rx={8} ry={13.5} />
              </>
            ) : (
              <>
                <Ellipse cx={140} cy={50} rx={25} ry={33} />
                <Rect x={129} y={76} width={22} height={34} rx={9} />

                <G transform={`translate(${arms.left},0)`}>
                  <Rect x={80} y={112} width={21} height={122} rx={10.5} transform="rotate(4 90 112)" />
                  <Rect x={76} y={222} width={19} height={102} rx={9.5} transform="rotate(2 85 222)" />
                  <Ellipse cx={85} cy={332} rx={8.5} ry={14} />
                </G>
                <G transform={`translate(${arms.right},0)`}>
                  <Rect x={179} y={112} width={21} height={122} rx={10.5} transform="rotate(-4 190 112)" />
                  <Rect x={185} y={222} width={19} height={102} rx={9.5} transform="rotate(-2 195 222)" />
                  <Ellipse cx={195} cy={332} rx={8.5} ry={14} />
                </G>

                <Rect x={110} y={330} width={28} height={150} rx={14} />
                <Rect x={113} y={450} width={22} height={115} rx={11} />
                <Path d="M 115,556 L 133,556 L 139,575 C 140,579 137,581 133,581 L 112,581 C 109,581 108,578 110,574 Z" />
                <Rect x={142} y={330} width={28} height={150} rx={14} />
                <Rect x={145} y={450} width={22} height={115} rx={11} />
                <Path d="M 147,556 L 165,556 L 170,574 C 172,578 171,581 168,581 L 147,581 C 143,581 140,579 141,575 Z" />
                <Path d={TORSO[sex][view]} />
              </>
            )}
          </G>

          {/* ——— ленты замеров ———
              Каждая — своя линия и две засечки по концам. Активная толще и
              бордовая: на фигуре должна гореть ровно одна, иначе она
              превращается в чертёж. */}
          {(Object.entries(lines) as [MeasurementKey, MeasureLine][]).map(([key, line]) => {
            const on = selected === key;
            const stroke = on ? P.brand : P.figureMeasure;
            const width = on ? 2.6 : 1.2;
            const cap = on ? 7 : 5;

            return (
              <G key={key} stroke={stroke} strokeWidth={width} strokeLinecap="round">
                {line.kind === 'h' ? (
                  <>
                    <Line x1={line.a} y1={line.y} x2={line.b} y2={line.y} />
                    <Line x1={line.a} y1={line.y - cap} x2={line.a} y2={line.y + cap} />
                    <Line x1={line.b} y1={line.y - cap} x2={line.b} y2={line.y + cap} />
                  </>
                ) : (
                  <>
                    <Line x1={line.x} y1={line.a} x2={line.x} y2={line.b} />
                    <Line x1={line.x - cap} y1={line.a} x2={line.x + cap} y2={line.a} />
                    <Line x1={line.x - cap} y1={line.b} x2={line.x + cap} y2={line.b} />
                  </>
                )}
              </G>
            );
          })}
        </Svg>

        {/* ——— подписи и нажатия ———
            Поверх картинки, обычным текстом: у <text> внутри SVG свой
            шрифт и свои правила переноса, и он выбивается из интерфейса.
            Заодно это область нажатия — по ней и выбирают мерку. */}
        {(Object.entries(lines) as [MeasurementKey, MeasureLine][]).map(([key, line]) => {
          const on = selected === key;
          const vertical = line.kind === 'v';

          /**
           * Проценты, а не точки: картинка тянется по ширине колонки, и
           * подпись обязана ехать вместе с ней.
           *
           * Вертикальные выноски у правого края растут влево — иначе
           * «длина руки · —» уезжает за карточку. Обхваты так прижимать
           * нельзя: их подпись тогда наползает на само тело, а лента
           * должна кончаться там, где кончается подпись.
           */
          const anchor = (vertical ? line.x : line.b) / FIGURE_VIEWBOX.width;
          const toLeft = vertical && anchor > 0.6;
          const top = `${((vertical ? line.a : line.y) / FIGURE_VIEWBOX.height) * 100}%`;
          const pos = toLeft
            ? { right: `${(1 - anchor) * 100}%`, top }
            : { left: `${anchor * 100}%`, top };

          /**
           * ПОДПИСЬ ПОКАЗЫВАЕТ ТОЛЬКО ВЫБРАННАЯ ЛЕНТА — на любой ширине.
           *
           * Подписей восемь, а лежат они там, где кончаются ленты: у шеи,
           * плеч и руки концы приходятся почти на одну точку, и подписи
           * налезали друг на друга — «60 см» и «70 см» сливались в
           * нечитаемое «6070 см». На телефоне это било в глаза, но замер
           * показал то же самое и на мониторе: там просто чаще стояли
           * прочерки, и наложение было незаметным.
           *
           * Разложить восемь подписей так, чтобы они не пересекались ни при
           * какой ширине, нельзя: положение задаёт сама фигура, а длина
           * подписи — введённое число. Поэтому подпись одна, у той ленты,
           * которую человек сейчас заполняет. Числа никуда не деваются: все
           * восемь стоят в полях под фигурой, каждое со своим названием.
           *
           * Нажатие остаётся у всех лент: у безымянных область нажатия
           * задана размером, а не текстом, — иначе по ним нельзя было бы
           * попасть пальцем.
           */
          const showLabel = on;

          return (
            <Pressable
              key={key}
              onPress={() => onSelect(key)}
              style={[
                styles.hit,
                pos as object,
                vertical ? styles.hitVertical : styles.hitHorizontal,
                toLeft && (vertical ? styles.hitVerticalLeft : styles.hitHorizontalLeft),
                !showLabel && styles.hitBlank,
              ]}
              accessibilityRole="button"
              // В голос читаем полное имя всегда: тесно бывает глазу, а не слуху
              accessibilityLabel={labelText(key, values[key], vertical)}
            >
              {showLabel ? (
                <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
                  {labelText(key, values[key], vertical)}
                </Text>
              ) : null}
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  /**
   * Просто обёртка, без рамки и заливки.
   *
   * Рамка тут была своя, и экран рисует вокруг фигуры ещё одну — пока
   * картинка занимала всю ширину, вторая рамка совпадала с первой и её не
   * было заметно. Стоило картинке стать уже колонки, как рамка отъехала
   * внутрь, и получилась коробка в коробке.
   */
  card: {},
  // Пропорции макета: 280×600. Подписи лежат поверх в тех же долях
  stage: {
    width: '100%',
    aspectRatio: FIGURE_VIEWBOX.width / FIGURE_VIEWBOX.height,
    // При заданной высоте ширину считает aspectRatio, и картинку надо
    // держать посередине карточки — иначе она прижимается к левому краю
    alignSelf: 'center',
  },

  hit: { position: 'absolute', paddingVertical: 4, paddingHorizontal: 4 },
  // Лента без подписи всё равно нажимается: размер вместо текста
  hitBlank: { width: 28, height: 24 },
  // Лента: подпись справа от правого конца, по центру по высоте
  hitHorizontal: { transform: [{ translateY: -10 }], marginLeft: 6 },
  // Выноска: подпись над верхним концом
  hitVertical: { transform: [{ translateX: -14 }, { translateY: -20 }] },
  // У правого края растём влево: иначе подпись уезжает за карточку
  hitHorizontalLeft: { marginLeft: 0, marginRight: 6 },
  hitVerticalLeft: { transform: [{ translateX: 14 }, { translateY: -20 }] },

  label: {
    ...T.meta,
    fontSize: 11,
    color: P.faint,
    paddingHorizontal: 4,
    paddingVertical: 1,
    borderRadius: Radius.sm - 3,
  },
  labelOn: {
    fontSize: 12,
    fontFamily: FontFamily.semibold,
    color: P.brandOnTint,
    backgroundColor: P.brandTint,
  },
}));
