/**
 * Полнота карточки мастера — одно определение на всё приложение.
 *
 * Раньше список пунктов жил внутри главной мастера. Той же меркой хочет
 * мериться и сама форма карточки: пока мастер её заполняет, ему полезно
 * видеть, сколько осталось. Две копии списка разошлись бы на первой же
 * правке — например, добавили бы пункт на главной и забыли в форме, и
 * человек закрывал бы шкалу, которая не сходится с той, что он видел.
 *
 * Мерка честная и грубая: пункт либо закрыт, либо нет. Проценты внутри
 * пункта («био на 40 знаков») никому ничего не говорят.
 */

/** Сколько работ в портфолио считаем достаточным началом. */
export const PORTFOLIO_GOAL = 3;

export interface ProfileStep {
  title: string;
  /**
   * Короткая подпись для чипа на главной.
   *
   * Там незакрытые пункты стоят не списком со шкалой, а несколькими чипами в
   * ряд, и полное название («Работы в портфолио — 1 из 3») занимает всю
   * строку. Смысл тот же, слов меньше: чип и так показывается только у
   * незакрытого пункта, поэтому «сколько сделано» в нём не нужно — нужно
   * «чего не хватает».
   */
  chip: string;
  done: boolean;
  /** Экран, где пункт можно закрыть */
  route: string;
}

/** Что из карточки нужно для подсчёта. Годится и сохранённая, и та, что сейчас в форме. */
export interface CompletenessCard {
  works_any_type?: boolean | null;
  services?: string[] | null;
  specializations?: string[] | null;
  bio?: string | null;
  price_from?: number | null;
}

/**
 * Шаги готовности профиля.
 *
 * Порядок — от того, что клиент видит первым (фото, город, что шью),
 * к тому, что он читает потом. Каждый пункт ведёт на экран, где его закрыть.
 */
export function profileSteps(
  profile: { avatar_url: string | null; city: string | null } | null,
  card: CompletenessCard | null,
  worksCount: number,
): ProfileStep[] {
  return [
    {
      title: 'Фото профиля',
      chip: 'Фото профиля',
      done: Boolean(profile?.avatar_url),
      route: '/(app)/master/personal',
    },
    {
      title: 'Город',
      chip: 'Город',
      done: Boolean(profile?.city),
      route: '/(app)/master/personal',
    },
    {
      /**
       * Проверяем именно «Что шью» — услуги.
       *
       * Раньше здесь стояли specializations, то есть «Для кого шью»:
       * пункт назывался одним полем, а смотрел на другое. Мастер,
       * отметивший «женская одежда», видел галочку «Что шью — готово», а
       * при сохранении карточки получал отказ «выберите хотя бы один пункт
       * в „Что шью“» — форма-то требует ровно это поле.
       */
      title: 'Что шью',
      chip: 'Что шью',
      done: Boolean(card?.works_any_type || (card?.services?.length ?? 0) > 0),
      route: '/(app)/master/edit-profile',
    },
    {
      title: 'Для кого шью',
      chip: 'Для кого шью',
      done: (card?.specializations?.length ?? 0) > 0,
      route: '/(app)/master/edit-profile',
    },
    {
      title: 'Рассказ о себе',
      chip: 'Рассказ о себе',
      done: Boolean(card?.bio?.trim()),
      route: '/(app)/master/edit-profile',
    },
    {
      title: 'Цена от',
      chip: 'Услуги и цены',
      done: card?.price_from != null,
      route: '/(app)/master/edit-profile',
    },
    {
      title: `Работы в портфолио — ${worksCount} из ${PORTFOLIO_GOAL}`,
      chip: `Ещё ${PORTFOLIO_GOAL - worksCount} ${plural(PORTFOLIO_GOAL - worksCount, 'работа', 'работы', 'работ')}`,
      done: worksCount >= PORTFOLIO_GOAL,
      route: '/(app)/master/(tabs)/portfolio',
    },
  ];
}

/** «1 работа / 2 работы / 5 работ» — только для подписи чипа выше. */
function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
