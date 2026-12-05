import { Pressable, Text, View } from 'react-native';
import Svg, { G, Line, Path } from 'react-native-svg';

import { FontFamily, Radius, Space } from '@/constants/design';
import { makeStyles, useTheme } from '@/features/theme/theme';

import { type GarmentField, type GarmentKind } from './garment';

/**
 * Схема разложенной вещи: где прикладывать линейку.
 *
 * Мерки вещи снимают иначе, чем мерки тела: вещь лежит на столе, и почти
 * всё меряется «в один слой» — то есть половина обхвата. Именно здесь
 * люди ошибаются вдвое, и никакой текст этого не спасает: нужна картинка,
 * где видно, что линия идёт от края до края лежащей вещи.
 *
 * Рисунок условный — не рубашка конкретного кроя, а её схема. Задача та
 * же, что у фигуры на мерках тела: показать, где проходит линия, а не
 * изобразить изделие.
 */

const VIEWBOX = { top: { w: 280, h: 300 }, bottom: { w: 280, h: 360 } };

type MeasureLine =
  | { kind: 'h'; y: number; a: number; b: number }
  | { kind: 'v'; x: number; a: number; b: number };

/**
 * Где проходит каждая мерка на схеме.
 *
 * Числа подобраны под контуры ниже: сдвинешь контур — поедут и линии,
 * поэтому правятся они вместе.
 */
const LINES: Record<GarmentKind, Partial<Record<GarmentField, MeasureLine>>> = {
  top: {
    shoulder: { kind: 'h', y: 60, a: 96, b: 184 },
    chest: { kind: 'h', y: 112, a: 82, b: 198 },
    waist: { kind: 'h', y: 168, a: 88, b: 192 },
    hips: { kind: 'h', y: 246, a: 84, b: 196 },
    back_length: { kind: 'v', x: 232, a: 52, b: 254 },
    sleeve: { kind: 'v', x: 44, a: 66, b: 186 },
    sleeve_width: { kind: 'h', y: 96, a: 52, b: 84 },
  },
  bottom: {
    waist: { kind: 'h', y: 40, a: 86, b: 194 },
    hips: { kind: 'h', y: 92, a: 84, b: 196 },
    thigh: { kind: 'h', y: 122, a: 86, b: 134 },
    length: { kind: 'v', x: 228, a: 24, b: 334 },
    inseam: { kind: 'v', x: 141, a: 172, b: 334 },
    leg_opening: { kind: 'h', y: 326, a: 96, b: 128 },
  },
};

/** Короткое имя для вертикальной выноски — без него их не различить. */
const SHORT: Partial<Record<GarmentField, string>> = {
  back_length: 'спинка',
  sleeve: 'рукав',
  length: 'длина',
  inseam: 'шаг',
};

export function GarmentFigure({
  kind,
  selected,
  values,
  onSelect,
}: {
  kind: GarmentKind;
  selected: GarmentField | null;
  values: Partial<Record<GarmentField, string>>;
  onSelect: (key: GarmentField) => void;
}) {
  const styles = useStyles();
  const { P } = useTheme();

  const box = VIEWBOX[kind];
  const lines = LINES[kind];
  const body = { fill: P.figureFill, stroke: P.figureLine, strokeWidth: 1.5 };

  return (
    <View style={styles.card}>
      <View style={[styles.stage, { aspectRatio: box.w / box.h }]}>
        <Svg width="100%" height="100%" viewBox={`0 0 ${box.w} ${box.h}`}>
          <G {...body} strokeLinejoin="round">
            {kind === 'top' ? (
              <>
                {/* Рукава — отдельными деталями: по ним меряют длину и
                    ширину, и на общем контуре они бы потерялись */}
                <Path d="M96 62 L52 84 L52 188 L84 188 L84 104 Z" />
                <Path d="M184 62 L228 84 L228 188 L196 188 L196 104 Z" />
                {/* Корпус с горловиной */}
                <Path
                  d="M96 62
                     C112 56 126 54 140 54
                     C154 54 168 56 184 62
                     L196 104
                     L192 168
                     L196 250
                     L84 250
                     L88 168
                     L84 104
                     Z"
                />
                {/* Горловина: без неё схема читается как мешок */}
                <Path d="M120 57 C128 68 152 68 160 57" fill="none" />
              </>
            ) : (
              <>
                {/* Пояс */}
                <Path d="M84 24 L196 24 L199 60 L81 60 Z" />
                {/* Штанины: сужаются книзу и расходятся от шагового шва.
                    Вырез между ними широкий — иначе схема читается одним
                    прямоугольником, и непонятно, где мерить штанину */}
                <Path d="M81 60 L199 60 L193 150 L184 334 L152 334 L142 168 L128 334 L96 334 L87 150 Z" />
                {/* Линия середины: от пояса до шагового шва */}
                <Path d="M140 60 L142 168" fill="none" />
              </>
            )}
          </G>

          {/* ——— линии замеров ——— */}
          {(Object.entries(lines) as [GarmentField, MeasureLine][]).map(([key, line]) => {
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

        {/* Подписи поверх — обычным текстом, как на фигуре тела */}
        {(Object.entries(lines) as [GarmentField, MeasureLine][]).map(([key, line]) => {
          const on = selected === key;
          const vertical = line.kind === 'v';
          const value = values[key]?.trim() ? `${values[key]?.trim()} см` : '—';
          const text = vertical && SHORT[key] ? `${SHORT[key]} · ${value}` : value;

          const anchor = (vertical ? line.x : line.b) / box.w;
          const toLeft = vertical && anchor > 0.6;
          const top = `${((vertical ? line.a : line.y) / box.h) * 100}%`;

          return (
            <Pressable
              key={key}
              onPress={() => onSelect(key)}
              style={[
                styles.hit,
                (toLeft ? { right: `${(1 - anchor) * 100}%`, top } : { left: `${anchor * 100}%`, top }) as object,
                vertical ? styles.hitVertical : styles.hitHorizontal,
                toLeft && styles.hitLeft,
              ]}
              accessibilityRole="button"
              accessibilityLabel={text}
            >
              <Text style={[styles.label, on && styles.labelOn]} numberOfLines={1}>
                {text}
              </Text>
            </Pressable>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = makeStyles(({ P, T }) => ({
  card: {
    borderWidth: 1,
    borderColor: P.line,
    borderRadius: Radius.xl,
    backgroundColor: P.bgSoft,
    padding: Space.md,
  },
  stage: { width: '100%' },

  hit: { position: 'absolute', paddingVertical: 4, paddingHorizontal: 4 },
  hitHorizontal: { transform: [{ translateY: -10 }], marginLeft: 6 },
  hitVertical: { transform: [{ translateX: -14 }, { translateY: -20 }] },
  hitLeft: { transform: [{ translateX: 14 }, { translateY: -20 }] },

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
