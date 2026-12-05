import { type Measurements, type MeasurementKey } from '@/features/measurements/types';

/**
 * Сколько ткани купить.
 *
 * Ткань почти всегда покупает клиент — сам, до начала работы, в магазине, где
 * никто не подскажет. Ошибиться можно в обе стороны, и обе плохие: не хватило —
 * второй отрез из другой партии отличается по оттенку, и вещь приходится
 * перекраивать; взял вдвое больше — деньги выброшены.
 *
 * Считаем не «по таблице из интернета», а по одному правилу, которое эти
 * таблицы и порождает: помещаются ли перед и спинка рядом поперёк рулона.
 * Помещаются — берём одну длину, нет — две. Отсюда и разница между «1,3 м»
 * и «2,6 м» на одно и то же платье при разной ширине ткани.
 *
 * Это прикидка, а не выкройка, и приложение так её и называет: последнее
 * слово за мастером, который подтверждает или правит число.
 */

/** Кромки по краям рулона в крой не идут. */
const SELVEDGE = 4;

/** Припуски на швы и свободу облегания по обхвату. */
const EASE = 14;

/** Подгибы низа и горловины. */
const HEM = 10;

/** На рукава, когда они есть: длина руки плюс припуски. */
const SLEEVE_EXTRA = 10;

/**
 * Надбавка на подгонку рисунка.
 *
 * Клетку и крупный рисунок совмещают по швам, и на это уходит до раппорта
 * ткани на каждом стыке. 15% — осторожная средняя: точнее скажет мастер,
 * когда увидит саму ткань.
 */
const PATTERN_RATE = 0.15;

export interface Garment {
  key: string;
  label: string;
  /** Какой обхват определяет ширину раскладки */
  girth: 'chest' | 'hips';
  /** Доля роста, дающая длину изделия, если мерить нечем */
  lengthOfHeight: number;
  /** Нужен ли отдельный расход на рукава */
  sleeves: boolean;
  /** Мерка, которая даёт длину напрямую (если есть) */
  lengthFrom?: MeasurementKey;
}

/**
 * Типы изделий и нормы.
 *
 * Доли роста — не выдумка: это привычные пропорции готовых вещей (юбка до
 * колена примерно треть роста, платье — около двух третей). Там, где длину
 * можно взять меркой напрямую, берём мерку: она точнее любой доли.
 */
export const GARMENTS: Garment[] = [
  { key: 'dress', label: 'Платье', girth: 'hips', lengthOfHeight: 0.62, sleeves: true },
  { key: 'skirt', label: 'Юбка', girth: 'hips', lengthOfHeight: 0.3, sleeves: false },
  {
    key: 'trousers',
    label: 'Брюки',
    girth: 'hips',
    lengthOfHeight: 0.62,
    sleeves: false,
    lengthFrom: 'leg_length',
  },
  { key: 'blouse', label: 'Блузка или рубашка', girth: 'chest', lengthOfHeight: 0.4, sleeves: true },
  { key: 'jacket', label: 'Жакет или пиджак', girth: 'chest', lengthOfHeight: 0.45, sleeves: true },
  { key: 'coat', label: 'Пальто', girth: 'chest', lengthOfHeight: 0.68, sleeves: true },
];

/** Ходовые ширины рулона в магазинах. */
export const FABRIC_WIDTHS = [90, 110, 140, 150] as const;

export interface FabricInput {
  garment: Garment;
  /** Ширина рулона, см */
  width: number;
  measurements: Measurements | null;
  /** Клетка или крупный рисунок — их совмещают по швам */
  patterned: boolean;
}

export interface FabricPart {
  label: string;
  cm: number;
}

export interface FabricResult {
  /** Итог в метрах, округлённый вверх до 10 см */
  meters: number;
  /** В одну длину или в две */
  layout: 'one' | 'two';
  /** Из чего сложилось — человек должен видеть, а не верить на слово */
  parts: FabricPart[];
  /** Почему одна длина или две — объясняем словами */
  layoutReason: string;
}

/** Каких мерок не хватает для расчёта. */
export function missingFor(garment: Garment, m: Measurements | null): MeasurementKey[] {
  if (!m) return ['height', garment.girth];

  const need: MeasurementKey[] = [];
  const hasLength = garment.lengthFrom ? m[garment.lengthFrom] : null;
  if (!hasLength && !m.height) need.push('height');
  if (!m[garment.girth]) need.push(garment.girth);
  if (garment.sleeves && !m.arm_length) need.push('arm_length');
  return need;
}

/**
 * Длина изделия в сантиметрах.
 *
 * Сначала мерка, если она подходит напрямую (длина ноги для брюк), иначе
 * доля роста. Доля — грубее, поэтому и результат называется прикидкой.
 */
function garmentLength(garment: Garment, m: Measurements): number {
  // Чистая длина изделия, без подгибов: их прибавляет расчёт, и прибавляет
  // на каждую выкроенную длину. Если добавить их и здесь, для брюк подгиб
  // посчитается дважды
  const direct = garment.lengthFrom ? m[garment.lengthFrom] : null;
  if (direct) return direct;
  return Math.round((m.height ?? 0) * garment.lengthOfHeight);
}

export function calcFabric(input: FabricInput): FabricResult | null {
  const { garment, width, measurements: m, patterned } = input;
  if (!m || missingFor(garment, m).length > 0) return null;

  const girth = m[garment.girth] ?? 0;
  const length = garmentLength(garment, m);

  // Помещаются ли перед и спинка рядом поперёк рулона. Это и есть всё
  // правило: ткани в ширину либо хватает на две детали, либо нет
  const needed = girth + EASE;
  const usable = width - SELVEDGE;
  const layout: FabricResult['layout'] = needed <= usable ? 'one' : 'two';

  const lengths = layout === 'one' ? 1 : 2;
  const parts: FabricPart[] = [
    {
      label: lengths === 1 ? 'Длина изделия' : 'Две длины изделия',
      cm: (length + HEM) * lengths,
    },
  ];

  if (garment.sleeves) {
    parts.push({ label: 'На рукава', cm: (m.arm_length ?? 0) + SLEEVE_EXTRA });
  }

  let total = parts.reduce((sum, p) => sum + p.cm, 0);

  if (patterned) {
    const extra = Math.round(total * PATTERN_RATE);
    parts.push({ label: 'На подгонку рисунка', cm: extra });
    total += extra;
  }

  return {
    // Округляем вверх до 10 см: ткань и продают отрезами, и лишние
    // сантиметры дешевле, чем поездка за вторым куском
    meters: Math.ceil(total / 10) / 10,
    layout,
    parts,
    layoutReason:
      layout === 'one'
        ? `Обхват ${girth} см с припусками укладывается в ширину рулона — хватит одной длины`
        : `Обхват ${girth} см с припусками шире рулона (${width} см) — нужны две длины`,
  };
}

/** «2.6» → «2,6 м» */
export function formatMeters(meters: number): string {
  return `${meters.toFixed(1).replace('.', ',')} м`;
}
