import { useCallback, useEffect, useState } from 'react';

import { useAuth } from '@/features/auth/auth-context';

import { getFavoriteWorkIds, toggleFavoriteWork } from './favorite-works';

/**
 * Отметки «отложить вещь» для экрана с работами.
 *
 * Хук, а не пропсы из родителя: работы показываются в четырёх местах
 * (карточка мастера, сетка портфолио, лента на главной, страница работы), и
 * протаскивать через каждое из них список отметок и обработчик значило бы
 * четыре раза написать одно и то же — а потом четыре раза чинить.
 *
 * Сердечко закрашивается сразу, до ответа сервера: отметка стоит дёшево, а
 * задержка в полсекунды на такое действие читается как «не нажалось», и
 * человек жмёт второй раз. При ошибке возвращаем как было.
 *
 * Гостю отметки не показываем вовсе: сердечко, которое ведёт на вход, —
 * обман ожидания, а сохранять отметки на устройстве без входа нельзя (на
 * ноутбуке их уже не будет).
 */
export function useFavoriteWorks() {
  const { session } = useAuth();
  const [ids, setIds] = useState<Set<string>>(new Set());
  /**
   * Готовы ли мы вообще показывать сердечки.
   *
   * Пока база не ответила — не показываем: сердечко, нарисованное до
   * ответа, полсекунды стоит пустым и у отмеченных вещей тоже, то есть
   * врёт. А если таблицы ещё нет (SQL не применён), не показываем совсем —
   * иначе каждое нажатие отскакивало бы обратно.
   */
  const [ready, setReady] = useState(false);

  /**
   * При выходе множество не сбрасываем намеренно.
   *
   * Сброс из эффекта — лишняя перерисовка на каждом экране с работами, а
   * смысла в нём нет: без сессии `canMark` равен false, и сердечки не
   * рисуются вовсе. Вход другим человеком меняет `session` и перезаписывает
   * список целиком.
   */
  useEffect(() => {
    if (!session) return;
    let alive = true;

    getFavoriteWorkIds(session.user.id).then((next) => {
      if (!alive || !next) return;
      setIds(next);
      setReady(true);
    });

    return () => {
      alive = false;
    };
  }, [session]);

  const toggle = useCallback(
    async (workId: string) => {
      if (!session) return;

      const next = !ids.has(workId);
      setIds((prev) => {
        const copy = new Set(prev);
        if (next) copy.add(workId);
        else copy.delete(workId);
        return copy;
      });

      const { error } = await toggleFavoriteWork(session.user.id, workId, next);
      if (!error) return;

      // Не вышло — возвращаем сердечко в прежнее состояние, молча: своего
      // экрана у этой ошибки нет, а всплывающее окно поверх ленты работ
      // мешало бы больше, чем незакрашенное сердечко
      setIds((prev) => {
        const copy = new Set(prev);
        if (next) copy.delete(workId);
        else copy.add(workId);
        return copy;
      });
    },
    [ids, session],
  );

  return { canMark: Boolean(session) && ready, ids, toggle };
}
