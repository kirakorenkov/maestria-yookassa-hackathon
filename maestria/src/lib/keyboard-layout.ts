// Распознавание «не той раскладки»: человек печатает «vjcrdf», думая, что пишет
// «москва». Ищем сначала как введено, а если ничего не нашлось — пробуем
// прочитать ввод в другой раскладке. Текст в поле не подменяем: подсказки
// показываем с пометкой, что нашли по исправленному варианту.
//
// Пары — по физическим клавишам QWERTY / ЙЦУКЕН.

const EN = "`qwertyuiop[]asdfghjkl;'zxcvbnm,./";
const RU = 'ёйцукенгшщзхъфывапролджэячсмитьбю.';

const EN_SHIFT = '~QWERTYUIOP{}ASDFGHJKL:"ZXCVBNM<>?';
const RU_SHIFT = 'ЁЙЦУКЕНГШЩЗХЪФЫВАПРОЛДЖЭЯЧСМИТЬБЮ,';

function buildMap(from: string, to: string): Map<string, string> {
  const m = new Map<string, string>();
  for (let i = 0; i < from.length; i++) m.set(from[i], to[i]);
  return m;
}

const EN_TO_RU = new Map([...buildMap(EN, RU), ...buildMap(EN_SHIFT, RU_SHIFT)]);
const RU_TO_EN = new Map([...buildMap(RU, EN), ...buildMap(RU_SHIFT, EN_SHIFT)]);

function convert(text: string, map: Map<string, string>): string {
  let out = '';
  for (const ch of text) out += map.get(ch) ?? ch;
  return out;
}

/** «vjcrdf» → «москва» */
export function enToRu(text: string): string {
  return convert(text, EN_TO_RU);
}

/** «москва» → «vjcrdf» */
export function ruToEn(text: string): string {
  return convert(text, RU_TO_EN);
}

/**
 * Возможные прочтения ввода в другой раскладке — без самого ввода и пустых
 * строк. Обычно вернёт одну строку: раскладку видно по алфавиту.
 */
export function layoutVariants(text: string): string[] {
  const t = text.trim();
  if (!t) return [];
  const out: string[] = [];
  for (const v of [enToRu(t), ruToEn(t)]) {
    if (v !== t && v.trim() && !out.includes(v)) out.push(v);
  }
  return out;
}

/**
 * Поиск с исправлением раскладки для полей с известным списком вариантов
 * (города, справочник услуг). Сначала ищет как введено; если пусто — пробует
 * другую раскладку.
 *
 * `corrected` — что реально искали, когда исходный ввод ничего не дал; по нему
 * экран рисует пометку «Показаны результаты для «…»». Если совпадения нашлись
 * сразу, corrected = null.
 */
export function searchWithLayoutFallback<T>(
  query: string,
  find: (q: string) => T[],
): { results: T[]; corrected: string | null } {
  const direct = find(query);
  if (direct.length > 0 || !query.trim()) return { results: direct, corrected: null };

  for (const variant of layoutVariants(query)) {
    const found = find(variant);
    if (found.length > 0) return { results: found, corrected: variant };
  }
  return { results: direct, corrected: null };
}
