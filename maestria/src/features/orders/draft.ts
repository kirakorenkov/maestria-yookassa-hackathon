import AsyncStorage from '@react-native-async-storage/async-storage';

import { formatPast } from '@/lib/dates';

import { type OrderAttachment } from './types';

/**
 * Черновик заявки — то, что человек успел заполнить и не отправил.
 *
 * Лежит на устройстве, а не в базе. Причины две. Заявка — это разговор,
 * который ещё не начался: показывать мастеру недописанное нельзя, а хранить
 * в общей таблице то, чего он не увидит, значит держать мусор в базе.
 * И вторая: черновик должен переживать закрытие приложения мгновенно,
 * без сети — иначе он не спасёт как раз в том случае, ради которого нужен.
 *
 * Плата за это честная: черновик не переедет на другой телефон.
 * Для получаса работы над заявкой это правильный размен.
 */
export interface OrderDraft {
  masterId: string;
  /** Имя мастера — чтобы показать «черновик для Каролины», не запрашивая базу */
  masterName: string;
  description: string;
  /** Фото и файлы уже лежат в хранилище: в черновике только ссылки */
  photos: string[];
  files: OrderAttachment[];
  /** Работа мастера, взятая за основу («Хочу похожее») */
  basis: { id: string; title: string; photo: string } | null;
  updatedAt: string;
}

/**
 * Ключ включает id человека: на общем устройстве под двумя аккаунтами
 * черновик одного не должен всплыть у другого.
 */
const PREFIX = 'order-draft';
const keyFor = (userId: string, masterId: string) => `${PREFIX}:${userId}:${masterId}`;

/** Через сколько дней черновик считается протухшим */
const TTL_DAYS = 14;

function isExpired(draft: OrderDraft): boolean {
  const age = Date.now() - new Date(draft.updatedAt).getTime();
  return age > TTL_DAYS * 24 * 60 * 60 * 1000;
}

/**
 * Есть ли что сохранять.
 *
 * Пустой черновик хуже отсутствия черновика: он всплывает в списке
 * «незаконченные» и требует внимания, ничего при этом не храня. Одно
 * открытие формы черновиком не считается.
 */
export function isDraftWorthKeeping(draft: OrderDraft): boolean {
  return (
    draft.description.trim().length > 0 ||
    draft.photos.length > 0 ||
    draft.files.length > 0 ||
    draft.basis != null
  );
}

export async function saveDraft(userId: string, draft: OrderDraft): Promise<void> {
  try {
    if (!isDraftWorthKeeping(draft)) {
      await removeDraft(userId, draft.masterId);
      return;
    }
    await AsyncStorage.setItem(keyFor(userId, draft.masterId), JSON.stringify(draft));
  } catch {
    // Память устройства могла кончиться. Молчим: потеря черновика — досадно,
    // но ронять из-за неё заполнение заявки нельзя
  }
}

export async function loadDraft(userId: string, masterId: string): Promise<OrderDraft | null> {
  try {
    const raw = await AsyncStorage.getItem(keyFor(userId, masterId));
    if (!raw) return null;

    const draft = JSON.parse(raw) as OrderDraft;
    if (isExpired(draft)) {
      await removeDraft(userId, masterId);
      return null;
    }
    return draft;
  } catch {
    return null;
  }
}

export async function removeDraft(userId: string, masterId: string): Promise<void> {
  try {
    await AsyncStorage.removeItem(keyFor(userId, masterId));
  } catch {
    // см. saveDraft
  }
}

/**
 * Все незаконченные заявки человека, свежие сверху.
 *
 * Нужны экрану «Мои заказы»: черновик, о котором можно узнать, только снова
 * открыв форму того же мастера, — это не сохранение работы, а её сокрытие.
 * Протухшие вычищаются здесь же, заодно.
 */
export async function listDrafts(userId: string): Promise<OrderDraft[]> {
  try {
    const keys = await AsyncStorage.getAllKeys();
    const mine = keys.filter((k) => k.startsWith(`${PREFIX}:${userId}:`));
    if (mine.length === 0) return [];

    const pairs = await AsyncStorage.multiGet(mine);
    const drafts: OrderDraft[] = [];
    const stale: string[] = [];

    for (const [key, raw] of pairs) {
      if (!raw) continue;
      try {
        const draft = JSON.parse(raw) as OrderDraft;
        if (isExpired(draft) || !isDraftWorthKeeping(draft)) stale.push(key);
        else drafts.push(draft);
      } catch {
        stale.push(key); // испорченная запись — выбрасываем
      }
    }

    if (stale.length > 0) await AsyncStorage.multiRemove(stale);
    return drafts.sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1));
  } catch {
    return [];
  }
}

/** «вчера, 14:03» — когда человек последний раз трогал черновик */
export function formatDraftTime(iso: string): string {
  return formatPast(iso);
}
