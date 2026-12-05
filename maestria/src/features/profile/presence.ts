import { supabase } from '@/lib/supabase';

/**
 * «Был в сети недавно».
 *
 * Показываем не ради красоты: человек, отправивший заявку, сидит в тишине и
 * не знает, случилось ли что-нибудь вообще. Строчка «заходил час назад»
 * отвечает на это лучше любого обещания — видно, что на той стороне живой
 * человек, который просто ещё не ответил.
 *
 * Видно только собеседникам — тем, с кем есть заказ или переписка. Правила
 * доступа к таблице (supabase/PRESENCE.sql) следят за этим сами: чужую
 * отметку база просто не отдаст, сколько её ни спрашивай.
 */

/** Реже этого отмечаться незачем: точность до минуты нам не нужна. */
const HEARTBEAT_MS = 3 * 60 * 1000;

let lastTouch = 0;

/**
 * Отметить, что человек у экрана.
 *
 * Время ставит база — приложение не передаёт дату вовсе, поэтому «был в
 * сети» нельзя нарисовать себе задним числом. Частые вызовы гасятся здесь:
 * экраны зовут эту функцию свободно, лишних запросов от этого не будет.
 */
export interface Presence {
  /** Когда человек последний раз был у экрана */
  lastSeenAt: string;
  /**
   * Стоит ли он «здесь» прямо сейчас.
   *
   * Отдельно от времени, потому что одного времени мало: вышедший из
   * аккаунта человек ещё пять минут выглядел бы «в сети». И одного признака
   * тоже мало: приложение закрывают крестиком, не выходя, и признак остался
   * бы правдивым навсегда. «В сети» — это оба условия сразу.
   */
  online: boolean;
}

export async function touchPresence(force = false): Promise<void> {
  const now = Date.now();
  if (!force && now - lastTouch < HEARTBEAT_MS) return;
  lastTouch = now;

  // Молча: отметка присутствия — не то, ради чего стоит показывать ошибку.
  // Не прошла — значит в следующий раз
  await supabase.rpc('touch_presence');
}

/** Сбросить счётчик — например, при смене пользователя. */
export function resetPresenceThrottle(): void {
  lastTouch = 0;
}

/**
 * Когда человек последний раз был у экрана. Пусто — база не отдала отметку:
 * либо мы ему никто, либо он ни разу не заходил после появления этой затеи.
 */
export async function getPresence(userId: string): Promise<Presence | null> {
  const { data } = await supabase
    .from('user_presence')
    .select('last_seen_at, online')
    .eq('user_id', userId)
    .maybeSingle();

  if (!data?.last_seen_at) return null;
  return { lastSeenAt: data.last_seen_at, online: !!data.online };
}

/**
 * Отметить уход — при выходе из аккаунта.
 *
 * Время последнего движения база не подделывает: человек правда был здесь
 * только что. Гаснет ровно признак «сейчас у экрана».
 */
export async function leavePresence(): Promise<void> {
  resetPresenceThrottle();
  await supabase.rpc('leave_presence');
}

/**
 * То же самое, но сразу про многих — для списка переписок.
 *
 * По запросу на строку список из десяти чатов стоил бы десять запросов при
 * каждом обновлении, а обновляется он на каждое новое сообщение. Правила
 * доступа работают как обычно: чужие отметки в ответ просто не попадут.
 */
export async function getPresenceMany(userIds: string[]): Promise<Record<string, Presence>> {
  if (userIds.length === 0) return {};

  const { data } = await supabase
    .from('user_presence')
    .select('user_id, last_seen_at, online')
    .in('user_id', userIds);

  const byUser: Record<string, Presence> = {};
  for (const row of (data ?? []) as { user_id: string; last_seen_at: string; online: boolean }[]) {
    byUser[row.user_id] = { lastSeenAt: row.last_seen_at, online: !!row.online };
  }
  return byUser;
}

/** Сколько минут человек считается «в сети» после последнего движения. */
const ONLINE_MINUTES = 5;

/**
 * «В сети», «был 20 минут назад», «был вчера».
 *
 * Округляем крупно и вниз до понятных делений. Точная минута тут никому не
 * нужна, а «был 3 минуты назад» вместо «в сети» заставляет вычитать в уме.
 * Дальше суток — уже не про ожидание ответа, поэтому просто дата.
 */
export function formatLastSeen(presence: Presence | null): string | null {
  if (!presence) return null;
  const iso = presence.lastSeenAt;

  const minutes = Math.floor((Date.now() - new Date(iso).getTime()) / 60000);
  // «В сети» — только пока человек и правда здесь: вышедшего из аккаунта
  // мы больше так не называем, хоть он и был тут минуту назад
  if (presence.online && minutes < ONLINE_MINUTES) return 'в сети';
  if (minutes < 0) return 'был только что'; // часы устройства спешат
  if (minutes < ONLINE_MINUTES) return 'был только что';
  if (minutes < 60) return `был ${minutes} ${plural(minutes, 'минуту', 'минуты', 'минут')} назад`;

  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `был ${hours} ${plural(hours, 'час', 'часа', 'часов')} назад`;

  const days = Math.floor(hours / 24);
  if (days === 1) return 'был вчера';
  if (days < 7) return `был ${days} ${plural(days, 'день', 'дня', 'дней')} назад`;
  return `был ${new Date(iso).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' })}`;
}

/** Человек прямо сейчас у экрана — для точки рядом с именем. */
export function isOnline(presence: Presence | null): boolean {
  if (!presence || !presence.online) return false;
  return Date.now() - new Date(presence.lastSeenAt).getTime() < ONLINE_MINUTES * 60000;
}

function plural(n: number, one: string, few: string, many: string): string {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return one;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return few;
  return many;
}
