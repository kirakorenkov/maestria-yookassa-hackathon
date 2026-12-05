import { formatWhenDay } from '@/lib/dates';

import { AUDIENCE_ANY } from './constants';

/** Дни, названные словом: перед ними предлог «с» не ставится. */
const WORDS_FOR_DAY = new Set(['сегодня', 'завтра', 'послезавтра']);

/**
 * Очередь мастера одной строкой: сколько взял и когда ближайшее окно.
 *
 * Одна дата отвечала на «когда возьмётся» и молчала о главном — насколько
 * он занят. «Свободен сейчас» у того, кто ведёт восемь заказов, и у того,
 * кто не ведёт ни одного, выглядело одинаково, хотя для человека со сроком
 * это очень разные вещи.
 *
 * Число заказов, а не оценка «загружен / свободен»: оценку мастер вправе
 * оспорить, число — факт, который он и так знает про себя.
 *
 * Пустой `free_from` значит «занят все восемь недель вперёд» — дальше база
 * не заглядывает. Молчать об этом нельзя: человек решит, что данных нет,
 * и отправит заявку тому, кто её точно не возьмёт.
 */
export function queueLabel(master: {
  free_from?: string | null;
  active_orders?: number | null;
}): string | null {
  const busy = master.active_orders ?? 0;
  const inWork = busy > 0 ? `${busy} ${plural(busy, 'заказ', 'заказа', 'заказов')} в работе` : null;

  /**
   * Нет заказов — значит свободен, что бы ни лежало в `free_from`.
   *
   * Пустое окно у базы означает две разные вещи: «занят все восемь недель»
   * и «ещё ни разу не считали». Второе — обычное состояние новичка: окна
   * пересчитываются триггером при изменении заказа, а у мастера без единого
   * заказа этот триггер не срабатывал ни разу. Такой человек получал
   * «занят на ближайшие два месяца» в первый же день, ничего не сделав, —
   * то есть площадка отговаривала клиентов от того, кому нужнее всего
   * первый заказ.
   */
  if (busy === 0) return 'Свободен, заказов нет';

  if (!master.free_from) {
    return `${inWork} · занят на ближайшие два месяца`;
  }

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

  if (master.free_from <= today) return `Свободен сейчас · ${inWork}`;

  const [y, m, d] = master.free_from.split('-').map(Number);
  const when = formatWhenDay(new Date(y, m - 1, d));
  return `${inWork} · ближайшее окно ${when}`;
}

/** Прежнее название — короткая форма без очереди, осталась для мест, где нет места */
export function freeFromLabel(freeFrom: string | null | undefined): string | null {
  if (!freeFrom) return null;

  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
  if (freeFrom <= today) return 'Свободен сейчас';

  // «Свободен завтра», но «Свободен с 12 сентября»: предлог «с» нужен числу
  // и не нужен слову — «свободен с завтра» звучит как оговорка
  const [y, m, d] = freeFrom.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  const when = formatWhenDay(date, { weekday: false });
  return WORDS_FOR_DAY.has(when) ? `Свободен ${when}` : `Свободен с ${when}`;
}

/** «1 заказ / 2 заказа / 5 заказов» */
function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}

// Единые правила «что шьёт мастер».
//
// У мастера два взаимоисключающих режима:
//  1) works_any_type = false — берётся только за перечисленное в services;
//  2) works_any_type = true  — берётся за ЛЮБОЙ тип одежды, кроме exclusions.
//
// Когда режим «любые типы» включён, services игнорируются везде: в поиске, в
// каталоге и в карточке. Данные при этом не стираем — выключит тумблер, и
// прежние теги вернутся. Источник истины один: works_any_type.

/** Минимум полей, нужный правилам: подходит и MasterCard, и MasterProfile. */
export interface ServiceScope {
  services?: string[] | null;
  works_any_type?: boolean | null;
  exclusions?: string[] | null;
}

const norm = (v: string) => v.trim().toLowerCase();

/** Исключил ли мастер эту услугу (только для режима «любые типы»). */
function isExcluded(scope: ServiceScope, service: string): boolean {
  const s = norm(service);
  return (scope.exclusions ?? []).some((e) => norm(e) === s);
}

/**
 * Берётся ли мастер за услугу — основа фильтра «Что шьют».
 * «Любые типы» подходит под любой запрос, кроме исключённого.
 */
export function coversService(scope: ServiceScope, service: string): boolean {
  const s = norm(service);
  if (!s) return true;
  if (scope.works_any_type) return !isExcluded(scope, s);
  return (scope.services ?? []).some((x) => norm(x) === s);
}

/**
 * Совпадение со свободным текстом из строки поиска. У «любых типов» нет списка
 * тегов, поэтому сверяем с общим справочником: мастер выпадает по любому
 * знакомому типу одежды, если он не в исключениях.
 */
export function matchesServiceText(
  scope: ServiceScope,
  query: string,
  catalog: readonly string[],
): boolean {
  const q = norm(query);
  if (!q) return true;
  if (scope.works_any_type) {
    return catalog.some((c) => norm(c).includes(q) && !isExcluded(scope, c));
  }
  return (scope.services ?? []).some((s) => norm(s).includes(q));
}

/** Заполнена ли карточка: «любые типы» — сам по себе валидный ответ. */
export function hasServiceInfo(scope: ServiceScope): boolean {
  return !!scope.works_any_type || (scope.services ?? []).length > 0;
}

/**
 * Подходит ли мастер под фильтр «для кого шьют» (specializations).
 * «Унисекс» означает «пол не важен» — такой мастер проходит любой фильтр,
 * иначе он был бы виден только тем, кто ищет ровно «Унисекс».
 */
export function coversAudience(
  scope: { specializations?: string[] | null },
  audience: string,
): boolean {
  const a = norm(audience);
  if (!a) return true;
  const list = scope.specializations ?? [];
  return list.some((s) => norm(s) === a || norm(s) === norm(AUDIENCE_ANY));
}

/** Однострочная подпись для списка каталога. */
/**
 * То же самое списком, а не строкой — для карточек, где услуги показываются
 * тегами.
 *
 * Строка «Блузки · Женские костюмы · Юбки · Брюки» в узкой колонке
 * обрезается на первом же теге и превращается в «Блузки и рубашки · Женски…»
 * — то есть перестаёт отвечать на вопрос, что мастер шьёт. Тегами видно
 * два-три целых, а сколько осталось, скажет счётчик.
 *
 * Режим «любые типы» остаётся одной фразой: это не перечень, а его отмена,
 * и разбивать её на теги нечего.
 */
export function servicesList(scope: ServiceScope): string[] {
  if (scope.works_any_type) {
    const ex = scope.exclusions ?? [];
    return [ex.length > 0 ? `Любые типы, кроме: ${ex.join(', ')}` : 'Любые типы одежды'];
  }
  return scope.services ?? [];
}

export function servicesLabel(scope: ServiceScope): string {
  if (scope.works_any_type) {
    const ex = scope.exclusions ?? [];
    return ex.length > 0 ? `Любые типы одежды · кроме: ${ex.join(', ')}` : 'Любые типы одежды';
  }
  return (scope.services ?? []).join(' · ');
}
