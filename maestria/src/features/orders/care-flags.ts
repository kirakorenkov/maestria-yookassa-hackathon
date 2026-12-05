/**
 * Уход за вещью — отметками, а не сочинением.
 *
 * Поле «Уход» было обычной строкой ввода, и это главная причина, по которой
 * бирки оставались пустыми: печатать «стирка 30, не отжимать, гладить через
 * марлю» для каждой вещи никто не станет, а нажать три кнопки — станет.
 *
 * Список закрытый и короткий. Он не описывает все случаи жизни и не должен:
 * это те шесть вещей, которые чаще всего губят сшитую на заказ вещь в первую
 * же стирку. Всё остальное мастер дописывает словами.
 *
 * Схему базы это не меняет: в `item_passports.care` по-прежнему лежит строка.
 * Отметки собираются в её начало в фиксированном порядке, дописанное мастером
 * идёт следом — по этому и разбираем обратно. Отдельная колонка была бы
 * чище, но она стоит человеку ручного изменения базы, а выгода — нулевая:
 * набор фраз закрыт и меняется только вместе с этим файлом.
 */

export type CareFlag =
  | 'dry_clean'
  | 'wash_30'
  | 'no_wring'
  | 'iron_cloth'
  | 'no_sun'
  | 'hanger';

/**
 * Порядок важен: в собранной строке отметки идут именно так, и по этому же
 * порядку строка разбирается обратно. Менять его — ломать разбор уже
 * сохранённых бирок, поэтому новые отметки дописываются в конец.
 */
export const CARE_FLAGS: { key: CareFlag; label: string; phrase: string }[] = [
  { key: 'dry_clean', label: 'Только химчистка', phrase: 'только химчистка' },
  { key: 'wash_30', label: 'Стирка 30°', phrase: 'стирка при 30°' },
  { key: 'no_wring', label: 'Не отжимать', phrase: 'не отжимать' },
  { key: 'iron_cloth', label: 'Гладить через марлю', phrase: 'гладить через марлю' },
  { key: 'no_sun', label: 'Не сушить на солнце', phrase: 'не сушить на солнце' },
  { key: 'hanger', label: 'Хранить на плечиках', phrase: 'хранить на плечиках' },
];

const BY_KEY = new Map(CARE_FLAGS.map((f) => [f.key, f]));

/**
 * Собрать строку ухода: отметки, затем дописанное словами.
 *
 * Первая фраза с заглавной буквы, дальше через запятую — так это читается
 * как предложение, а не как перечень настроек. Дописанное отделено точкой:
 * это уже отдельная мысль мастера.
 */
export function buildCare(flags: CareFlag[], tail: string): string | null {
  const phrases = CARE_FLAGS.filter((f) => flags.includes(f.key)).map((f) => f.phrase);
  const head = phrases.length > 0 ? capitalize(phrases.join(', ')) : '';
  const rest = tail.trim();

  if (!head) return rest || null;
  if (!rest) return head;
  return `${head}. ${rest}`;
}

/**
 * Разобрать сохранённую строку обратно на отметки и хвост.
 *
 * Разбираем только то, что сами и собрали: строка должна начинаться с наших
 * фраз в нашем порядке. Всё, что мастер написал руками до появления отметок,
 * целиком попадёт в хвост и останется как есть — потерять чужой текст
 * ради красивых кнопок нельзя.
 */
export function parseCare(care: string | null): { flags: CareFlag[]; tail: string } {
  const text = (care ?? '').trim();
  if (!text) return { flags: [], tail: '' };

  const lower = text.toLowerCase();
  const flags: CareFlag[] = [];
  let cursor = 0;

  for (const flag of CARE_FLAGS) {
    // Фраза считается отметкой, только если стоит на своём месте по порядку:
    // «не отжимать» в середине рассказа мастера — это его слова, а не отметка
    const next = lower.indexOf(flag.phrase, cursor);
    if (next !== cursor && next !== cursor + 2) continue; // 2 — «, » между фразами

    flags.push(flag.key);
    cursor = next + flag.phrase.length;
  }

  if (flags.length === 0) return { flags: [], tail: text };

  // Хвост — всё после собранной части, без разделяющей точки
  const tail = text.slice(cursor).replace(/^[.\s]+/, '');
  return { flags, tail };
}

/** Короткая подпись для списков: «Стирка 30°, не отжимать». */
export function careSummary(flags: CareFlag[]): string {
  const labels = flags.map((f) => BY_KEY.get(f)?.label).filter(Boolean) as string[];
  return labels.join(', ');
}

function capitalize(s: string): string {
  return s.charAt(0).toUpperCase() + s.slice(1);
}
