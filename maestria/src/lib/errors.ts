/**
 * Ошибка базы или сети — словами для человека.
 *
 * Экраны показывали `error.message` как есть: «Не удалось отправить заявку:
 * Failed to fetch» или «new row violates row-level security policy». Человеку
 * это ничего не говорит и звучит как поломка, в которой он виноват. Здесь
 * частые случаи переведены в то, что с ними делать.
 *
 * Сообщения по-русски пропускаем как есть: их пишут наши же проверки в
 * базе («В одном запросе не может быть больше пяти мастеров»), и они уже
 * сказаны человеческим языком.
 */
export function humanError(error: unknown): string {
  const e = (error ?? {}) as { message?: unknown; code?: unknown; status?: unknown };
  const message = typeof e.message === 'string' ? e.message : typeof error === 'string' ? error : '';
  const code = typeof e.code === 'string' ? e.code : '';

  if (/[а-яё]/i.test(message)) return message;

  if (/failed to fetch|network ?error|network request failed|fetch failed|load failed|timeout/i.test(message)) {
    return 'Нет связи с сервером. Проверьте интернет и попробуйте ещё раз.';
  }
  if (/jwt|refresh token|not authenticated|invalid claim/i.test(message) || e.status === 401) {
    return 'Вход устарел. Выйдите и войдите снова — данные не пропадут.';
  }
  if (code === '42501' || /row-level security|permission denied/i.test(message) || e.status === 403) {
    return 'Это действие сейчас недоступно — возможно, заказ уже изменился. Обновите страницу.';
  }
  if (code === '23505' || /duplicate key/i.test(message)) {
    return 'Такая запись уже есть.';
  }
  if (code === '23514' || code === '22P02' || /violates check constraint|invalid input/i.test(message)) {
    return 'Проверьте, что всё заполнено верно.';
  }
  if (/payload too large|exceeded the maximum allowed size|entity too large/i.test(message)) {
    return 'Файл слишком большой — выберите поменьше.';
  }
  return 'Что-то пошло не так. Попробуйте ещё раз через минуту.';
}
