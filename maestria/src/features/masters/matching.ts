import { coversService } from './services';
import { type MasterCard } from './types';

/**
 * Подбор мастера по трём ответам вместо перебора каталога.
 *
 * Каталог с фильтрами предполагает, что человек знает, чего хочет, и готов
 * сравнивать. На деле у клиента три условия — что сшить, к какому числу и
 * сколько он готов потратить, — а каталог отвечает на них частично: срок в
 * нём не спросишь вовсе. Мастер, который возьмётся только через месяц,
 * выглядит в списке ровно так же, как свободный, и выясняется это уже в
 * переписке — после того как человек выбрал, написал и подождал ответа.
 *
 * Здесь наоборот: сначала условия, потом короткий список тех, кто им
 * отвечает. Пять мастеров, а не сорок, — выбор из сорока это не выбор.
 */

export interface MatchQuery {
  /** Что шить — из справочника SERVICES */
  service: string;
  /** К какому числу нужна вещь, ISO (YYYY-MM-DD) */
  needBy: string | null;
  /** Сколько человек готов потратить, ₽. Пусто — не ограничивает */
  budget: number | null;
}

/**
 * Почему мастер не подошёл. Нужно не для отчёта, а чтобы объяснить пустой
 * список: «никого» без причины выглядит как поломка.
 */
export type Miss = 'service' | 'paused' | 'deadline' | 'budget';

export interface Match {
  master: MasterCard;
  /** Короткие доводы «почему он» — их и показываем в карточке */
  reasons: string[];
}

export interface MatchResult {
  matches: Match[];
  /**
   * Условия, которые пришлось ослабить, чтобы вообще кого-то показать.
   * Пусто — подошли все по исходным условиям.
   */
  relaxed: Miss[];
  /** Сколько мастеров отсеялось по каждой причине — для объяснения */
  missed: Record<Miss, number>;
}

/** Сколько показываем. Больше пяти — снова каталог, ради которого всё и затевалось */
const LIMIT = 5;

/** Свободен ли мастер к нужному числу. */
function freeInTime(master: MasterCard, needBy: string): boolean {
  // Пусто — занят все ближайшие 8 недель, дальше база не считает
  if (!master.free_from) return false;
  // Дата в прошлом — свободен прямо сейчас, что подходит под любой срок
  return master.free_from <= needBy;
}

/**
 * Укладывается ли в бюджет.
 *
 * Сравниваем с нижней границей цены мастера: это «от», то есть самая
 * дешёвая его работа. Если даже она дороже бюджета — разговаривать не о чем.
 * Мастера без указанной цены не отсеиваем: молчание про цену не значит
 * «дорого», а вычёркивать за незаполненное поле нечестно к обоим.
 */
function fitsBudget(master: MasterCard, budget: number): boolean {
  return master.price_from === null || master.price_from <= budget;
}

/** Первая причина, по которой мастер не подошёл, или null. */
function missOf(master: MasterCard, q: MatchQuery, ignore: Miss[]): Miss | null {
  if (!coversService(master, q.service)) return 'service';
  if (!master.accepts_orders && !ignore.includes('paused')) return 'paused';
  if (q.needBy && !ignore.includes('deadline') && !freeInTime(master, q.needBy)) return 'deadline';
  if (q.budget !== null && !ignore.includes('budget') && !fitsBudget(master, q.budget)) {
    return 'budget';
  }
  return null;
}

/**
 * Порядок выдачи.
 *
 * Рейтинг первым — это главное, что человек и так смотрит. Дальше срок
 * ответа: между двумя мастерами с одинаковой оценкой лучше тот, кто отвечает
 * за час, а не за сутки. Число отзывов третьим: 4,9 по двум отзывам и 4,9 по
 * тридцати — разные вещи, но это уточнение, а не главный признак.
 */
function score(a: MasterCard, b: MasterCard): number {
  if (b.rating !== a.rating) return b.rating - a.rating;

  const ra = a.answered_orders >= 3 ? (a.response_minutes ?? Infinity) : Infinity;
  const rb = b.answered_orders >= 3 ? (b.response_minutes ?? Infinity) : Infinity;
  if (ra !== rb) return ra - rb;

  return b.reviews_count - a.reviews_count;
}

function reasonsFor(master: MasterCard, q: MatchQuery): string[] {
  const out: string[] = [];

  if (q.needBy && master.free_from && master.free_from <= todayISO()) {
    out.push('Свободен сейчас');
  } else if (q.needBy && master.free_from) {
    out.push('Успевает к сроку');
  }

  if (q.budget !== null && master.price_from !== null) out.push('В рамках бюджета');
  if (master.reviews_count > 0) out.push(`${master.rating.toFixed(1).replace('.', ',')} по отзывам`);
  if (master.answered_orders >= 3 && master.response_minutes !== null) {
    out.push(responseReason(master.response_minutes));
  }

  return out.slice(0, 3);
}

function responseReason(minutes: number): string {
  if (minutes < 60) return `Отвечает за ${Math.max(1, Math.round(minutes))} мин`;
  if (minutes < 60 * 24) return `Отвечает за ${Math.round(minutes / 60)} ч`;
  return `Отвечает за ${Math.round(minutes / (60 * 24))} дн`;
}

export function todayISO(): string {
  const d = new Date();
  d.setHours(12, 0, 0, 0);
  return d.toISOString().slice(0, 10);
}

/**
 * Подобрать мастеров.
 *
 * Если по исходным условиям не нашлось никого, ослабляем их по одному —
 * сначала бюджет, потом срок, — и говорим, что именно ослабили. Пустой
 * список с объяснением «никто не берётся к 5 августа» полезнее, чем пустой
 * список молча: человек сразу видит, какое из его условий мешает.
 *
 * Пауза приёма заявок не ослабляется никогда: мастер прямо сказал, что не
 * берёт заказы, и предлагать его — значит отправить человека в тишину.
 */
export function findMasters(all: MasterCard[], q: MatchQuery): MatchResult {
  const missed: Record<Miss, number> = { service: 0, paused: 0, deadline: 0, budget: 0 };

  for (const master of all) {
    const miss = missOf(master, q, []);
    if (miss) missed[miss] += 1;
  }

  // Порядок ослабления: бюджет дешевле подвинуть, чем срок — цену можно
  // обсудить, а сроки у мастера уже заняты чужими заказами
  const steps: Miss[][] = [[], ['budget'], ['budget', 'deadline']];

  for (const ignore of steps) {
    const fit = all.filter((m) => missOf(m, q, ignore) === null);
    if (fit.length > 0) {
      return {
        matches: fit
          .sort(score)
          .slice(0, LIMIT)
          .map((master) => ({ master, reasons: reasonsFor(master, q) })),
        relaxed: ignore,
        missed,
      };
    }
  }

  return { matches: [], relaxed: [], missed };
}
