import {
  CalendarCheck,
  Check,
  Clock,
  Inbox,
  Scissors,
  Search,
  Star,
  Tag,
  Wallet,
  XCircle,
  type LucideIcon,
} from 'lucide-react-native';

import { formatSlot } from '@/features/fittings/fittings';
import { type FittingSlot } from '@/features/fittings/types';

import { deadlineWhen } from './status';
import { type Order } from './types';

/**
 * «Что дальше» по заказу — одна фраза о ближайшем шаге.
 *
 * Смысл в том, чтобы человек понимал состояние заказа, не читая карточку
 * целиком. Статус этого не даёт: «В работе» не отвечает ни на «сколько
 * это стоит», ни на «что от меня требуется сейчас».
 *
 * Правило одно и то же на всё приложение: сначала то, где без человека
 * дело стоит (цена, примерка), потом то, что идёт само. Раньше такая
 * логика жила только на главной клиента и знала лишь про заказы целиком;
 * теперь её же читает карточка в списке, поэтому шаг считается по одному
 * заказу, а главная выбирает из них самый срочный по `rank`.
 */

/**
 * Машинное имя шага — чтобы экран знал, куда ведёт кнопка.
 *
 * Раньше шаг умел только рассказать словами, и экран заказа сам заново
 * разбирал состояние, чтобы понять, какой блок показать первым. Два
 * одинаковых разбора в разных местах рано или поздно расходятся: логика
 * шага меняется здесь, а экран продолжает вести по-старому.
 */
export type StepKey =
  /** Решить по цене — открывается смета */
  | 'price'
  /** Подтвердить, состоялась ли примерка */
  | 'fitting-confirm'
  /** Выбрать время примерки */
  | 'fitting-pick'
  /** Оставить отзыв */
  | 'review'
  /** Заполнить бирку вещи */
  | 'label'
  /** Ничего делать не нужно — дело идёт само */
  | 'waiting';

export interface NextStep {
  icon: LucideIcon;
  /** Что за шаг — для кнопок и переходов, см. StepKey */
  key?: StepKey;
  /** Одна строка: что происходит или что сделать */
  text: string;
  /** От человека ждут решения — строку стоит выделить */
  accent?: boolean;
  /**
   * Короткая надпись для кнопки — там, где шаг превращается в действие
   * (карточка заказа на главной, блок «Что дальше» на экране заказа).
   * Полный текст туда не влезает: «Мастер предложил цену 24 000 ₽ — примите
   * или отклоните» на кнопке в 38 точек не помещается ни в одну строку.
   * Пусто — значит шага-действия нет и кнопку рисовать не надо.
   */
  action?: string;
  /** Чем меньше, тем срочнее. Главная берёт заказ с наименьшим. */
  rank: number;
}

/** Что известно про заказ помимо его собственных полей. */
export interface NextStepContext {
  /** Записанная примерка по этому заказу */
  fitting?: FittingSlot;
  /** Отзыв уже оставлен */
  reviewed?: boolean;
  /**
   * Принимает ли мастер заказы. `false` — он на паузе и ответа можно ждать
   * дольше обычного; `undefined` — мы этого не выясняли.
   */
  masterAccepting?: boolean;
}

/** Прошло ли время слота примерки. */
export function isPastSlot(iso: string): boolean {
  return new Date(iso).getTime() < Date.now();
}

const money = (n: number) => `${n.toLocaleString('ru-RU')} ₽`;

export function clientNextStep(order: Order, ctx: NextStepContext = {}): NextStep {
  const { fitting, reviewed, masterAccepting } = ctx;

  // ——— ждут решения клиента ———

  /**
   * Цена названа, а ответа на неё нет.
   *
   * «Взять в работу» мастеру доступно только при согласованной цене — значит
   * заказ в работе без согласия может значить одно: цену изменили уже после
   * того, как клиент её принял. Слова тут разные не для красоты: человек,
   * который помнит, что соглашался, на «примите цену» решит, что приложение
   * потеряло его ответ.
   */
  if (order.price != null && order.price_accepted == null)
    return {
      icon: Wallet,
      key: 'price',
      text:
        order.status === 'in_progress'
          ? `Мастер изменил цену — теперь ${money(order.price)}. Подтвердите или откажитесь`
          : `Мастер предложил цену ${money(order.price)} — примите или отклоните`,
      accent: true,
      action: order.status === 'in_progress' ? 'Подтвердить цену' : 'Решить по цене',
      rank: 0,
    };

  // Время примерки прошло, а состоялась она или нет — знает только клиент
  if (order.status === 'in_progress' && fitting && isPastSlot(fitting.starts_at))
    return {
      icon: CalendarCheck,
      key: 'fitting-confirm',
      text: 'Подтвердите, состоялась ли примерка',
      accent: true,
      action: 'Ответить про примерку',
      rank: 1,
    };

  if (order.status === 'in_progress' && order.fitting_invited && !fitting)
    return {
      icon: CalendarCheck,
      key: 'fitting-pick',
      text: 'Мастер приглашает на примерку — выберите время',
      accent: true,
      action: 'Выбрать время',
      rank: 2,
    };

  if (order.status === 'completed' && reviewed === false)
    return {
      icon: Star,
      key: 'review',
      text: 'Расскажите, как всё прошло — оставьте отзыв',
      accent: true,
      action: 'Оставить отзыв',
      rank: 3,
    };

  // ——— дело идёт само ———

  if (order.status === 'in_progress' && fitting)
    return { icon: CalendarCheck, text: `Примерка ${formatSlot(fitting.starts_at)}`, rank: 4 };

  if (order.status === 'in_progress')
    return {
      icon: Scissors,
      text: order.deadline ? `В работе, готово ${deadlineWhen(order.deadline)}` : 'Мастер шьёт вещь',
      rank: 5,
    };

  if (order.status === 'accepted')
    return {
      icon: Clock,
      text:
        order.price_accepted === true
          ? 'Цена согласована — ждём, когда мастер возьмётся'
          : 'Мастер принял заявку — ждём цену',
      rank: 6,
    };

  if (order.status === 'pending')
    return {
      icon: Clock,
      // Молчание объяснено: иначе клиент ждёт, не зная, что мастер закрылся
      // на приём новых заказов
      text:
        masterAccepting === false
          ? 'Мастер поставил заказы на паузу — ответа можно ждать дольше'
          : 'Заявка отправлена — ждём ответа мастера',
      rank: 7,
    };

  if (order.status === 'completed')
    return { icon: Check, text: 'Заказ завершён', rank: 8 };

  return {
    icon: XCircle,
    text: order.status === 'declined' ? 'Мастер отклонил заявку' : 'Заявка отменена',
    rank: 9,
  };
}

/** Что известно про заказ у мастера помимо его собственных полей. */
export interface MasterStepContext {
  /** Назначенная примерка по этому заказу */
  fitting?: FittingSlot;
  /** Бирка вещи заполнена */
  hasLabel?: boolean;
}

/**
 * «Что дальше» глазами мастера.
 *
 * У него другая работа и другая срочность: клиента держит ожидание, мастера
 * — очередь. Поэтому шаги свои, а не зеркало клиентских: первым идёт то,
 * из-за чего заказ стоит и клиент уходит к другому.
 */
export function masterNextStep(order: Order, ctx: MasterStepContext = {}): NextStep {
  const { fitting, hasLabel } = ctx;

  if (order.status === 'pending')
    return {
      icon: Inbox,
      text: 'Новая заявка — примите или отклоните',
      accent: true,
      action: 'Открыть заявку',
      rank: 0,
    };

  if (order.status === 'accepted') {
    // Отдельный признак «смета составлена» не нужен: итог сметы база
    // переносит в цену заказа, значит пустая цена и есть пустая смета
    if (order.price == null)
      return {
      icon: Wallet,
      text: 'Составьте смету — клиент ждёт цену',
      accent: true,
      action: 'Составить смету',
      rank: 1,
    };

    if (order.price_accepted === false)
      return {
        icon: Wallet,
        text: `Клиент отклонил ${money(order.price ?? 0)} — предложите другую цену`,
        accent: true,
        action: 'Изменить цену',
        rank: 2,
      };

    if (order.price_accepted === true)
      return {
      icon: Scissors,
      text: 'Цена согласована — можно брать в работу',
      accent: true,
      action: 'Взять в работу',
      rank: 3,
    };

    return { icon: Clock, text: `Ждём ответа клиента на ${money(order.price ?? 0)}`, rank: 6 };
  }

  if (order.status === 'in_progress') {
    // Цена в работе без согласия значит, что её меняли уже после
    if (order.price != null && order.price_accepted == null)
      return { icon: Clock, text: 'Ждём, что клиент подтвердит новую цену', rank: 4 };

    if (!order.deadline)
      return {
        icon: CalendarCheck,
        text: 'Назначьте срок — клиент не знает, когда забирать',
        accent: true,
        action: 'Назначить срок',
        rank: 5,
      };

    if (fitting) return { icon: CalendarCheck, text: `Примерка ${formatSlot(fitting.starts_at)}`, rank: 7 };

    return {
      icon: Scissors,
      text: `В работе, сдать ${deadlineWhen(order.deadline)}`,
      rank: 8,
    };
  }

  if (order.status === 'completed')
    return hasLabel
      ? { icon: Check, text: 'Заказ сдан', rank: 10 }
      : {
          icon: Tag,
          text: 'Заполните бирку вещи — состав ткани и уход',
          action: 'Заполнить бирку',
          rank: 9,
        };

  return {
    icon: XCircle,
    text: order.status === 'declined' ? 'Вы отклонили заявку' : 'Клиент отменил заказ',
    rank: 11,
  };
}

/**
 * Один шаг на всю главную: самый срочный из заказов.
 *
 * Если срочного нет вовсе (заказов нет), зовём искать мастера — это
 * единственное, что человек может сделать на пустой главной.
 */
export function topNextStep(
  orders: Order[],
  ctxFor: (order: Order) => NextStepContext = () => ({}),
): NextStep & { orderId?: string; orderNumber?: number } {
  let best: (NextStep & { orderId: string; orderNumber: number }) | null = null;
  for (const order of orders) {
    const step = {
      ...clientNextStep(order, ctxFor(order)),
      orderId: order.id,
      // Номер нужен именно здесь: строка одна на все заказы, и без номера
      // непонятно, о каком из них речь. В карточке заказа он уже написан
      // в шапке, и повторять его в строке незачем
      orderNumber: order.number,
    };
    if (!best || step.rank < best.rank) best = step;
  }
  return best ?? { icon: Search, text: 'Найдём мастера под вашу задачу', rank: 99 };
}
