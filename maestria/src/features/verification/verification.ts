import { type CameraShot } from '@/lib/image-picker';
import { uploadPrivateImage } from '@/lib/storage';
import { supabase } from '@/lib/supabase';

/**
 * Проверка документов мастера (макет design/Verification.dc.html,
 * база — supabase/MASTER_DOCUMENTS.sql, ИНН — функция check-inn).
 *
 * Всё здесь переживает отсутствие таблиц: пока SQL не применён, запросы
 * отвечают ошибкой, и экраны честно говорят «проверка пока недоступна»
 * вместо падения.
 */

export type DocumentsKind = 'self_employed' | 'ip' | 'ooo' | 'private';

export const DOCUMENT_KINDS: {
  key: DocumentsKind;
  label: string;
  /** Коротко — для отметки в каталоге: «Документы проверены · ИП» */
  short: string;
  hint: string;
  needsInn: boolean;
}[] = [
  {
    key: 'self_employed',
    label: 'Самозанятый',
    short: 'самозанятый',
    hint: 'ИНН — проверим статус в налоговой. И фото паспорта с селфи',
    needsInn: true,
  },
  {
    key: 'ip',
    label: 'Индивидуальный предприниматель',
    short: 'ИП',
    hint: 'ИНН — сверим с реестром ИП. И фото паспорта с селфи',
    needsInn: true,
  },
  {
    key: 'ooo',
    label: 'Ателье (ООО)',
    short: 'ателье',
    hint: 'ИНН организации — сверим с реестром. И паспорт руководителя',
    needsInn: true,
  },
  {
    key: 'private',
    label: 'Частный мастер',
    short: 'частный мастер',
    hint: 'Без статуса — только фото паспорта и селфи',
    needsInn: false,
  },
];

export function kindInfo(kind: DocumentsKind | null | undefined) {
  return DOCUMENT_KINDS.find((k) => k.key === kind) ?? null;
}

/**
 * Жест для селфи — выдаётся прямо перед съёмкой, каждый раз случайный.
 *
 * Готовое фото с паспортом (своё старое, чужое из интернета, картинка из
 * нейросети) этот жест не угадает. Жесты простые и видны одной рукой:
 * другой человек держит паспорт.
 */
export const GESTURES = [
  'Покажите три пальца',
  'Покажите большой палец вверх',
  'Покажите два пальца — «победа»',
  'Покажите знак «окей»',
  'Приложите ладонь к щеке',
  'Покажите один палец',
] as const;

export function randomGesture(): string {
  return GESTURES[Math.floor(Math.random() * GESTURES.length)];
}

/** Контрольные цифры ИНН: 10 знаков у организаций, 12 — у людей и ИП. */
export function innValid(inn: string, kind: DocumentsKind): boolean {
  const need = kind === 'ooo' ? 10 : 12;
  if (inn.length !== need || !/^\d+$/.test(inn)) return false;
  const d = inn.split('').map(Number);
  const sum = (w: number[]) => (w.reduce((s, x, i) => s + x * d[i], 0) % 11) % 10;
  if (need === 10) return sum([2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[9];
  return (
    sum([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[10] &&
    sum([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[11]
  );
}

export interface InnResult {
  status: 'active' | 'closed' | 'not_found' | 'unavailable';
  name?: string;
  ogrn?: string;
  registered?: string;
  closed?: string;
  message?: string;
}

/**
 * Проверка ИНН — через функцию на стороне базы (см. её заголовок, почему
 * не из приложения). Не развёрнута или налоговая молчит — «unavailable»:
 * заявка всё равно уходит, модератор сверит ИНН на сайте налоговой сам.
 */
export async function checkInn(inn: string, kind: DocumentsKind): Promise<InnResult> {
  try {
    const { data, error } = await supabase.functions.invoke('check-inn', { body: { inn, kind } });
    if (error || !data?.result) return { status: 'unavailable' };
    return data.result as InnResult;
  } catch {
    return { status: 'unavailable' };
  }
}

export interface Verification {
  id: string;
  master_id: string;
  kind: DocumentsKind;
  inn: string | null;
  gesture: string;
  passport_path: string | null;
  selfie_path: string | null;
  passport_taken_at: string | null;
  selfie_taken_at: string | null;
  from_camera: boolean;
  status: 'pending' | 'approved' | 'rejected';
  reject_reason: string | null;
  created_at: string;
  decided_at: string | null;
}

/**
 * Последняя заявка мастера. `available: false` — таблицы ещё нет (SQL не
 * применён): экран тогда не предлагает отправлять то, что некуда положить.
 */
export async function getMyVerification(
  masterId: string,
): Promise<{ available: boolean; verification: Verification | null }> {
  const { data, error } = await supabase
    .from('master_verifications')
    .select('*')
    .eq('master_id', masterId)
    .order('created_at', { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error) return { available: false, verification: null };
  return { available: true, verification: (data as Verification | null) ?? null };
}

const BUCKET = 'master-documents';

export async function submitVerification(input: {
  masterId: string;
  kind: DocumentsKind;
  inn: string | null;
  gesture: string;
  passport: CameraShot;
  selfie: CameraShot;
}): Promise<{ error: Error | null }> {
  const stamp = Date.now();
  const passport = await uploadPrivateImage(
    BUCKET,
    `${input.masterId}/${stamp}-passport.jpg`,
    input.passport.base64,
    'jpg',
  );
  if (passport.error) return { error: passport.error };
  const selfie = await uploadPrivateImage(
    BUCKET,
    `${input.masterId}/${stamp}-selfie.jpg`,
    input.selfie.base64,
    'jpg',
  );
  if (selfie.error) return { error: selfie.error };

  const { error } = await supabase.from('master_verifications').insert({
    master_id: input.masterId,
    kind: input.kind,
    inn: input.inn,
    gesture: input.gesture,
    passport_path: passport.path,
    selfie_path: selfie.path,
    passport_taken_at: input.passport.takenAt.toISOString(),
    selfie_taken_at: input.selfie.takenAt.toISOString(),
    from_camera: input.passport.fromCamera && input.selfie.fromCamera,
  });
  return { error: (error as Error) ?? null };
}

/* ─────────────────────────  модерация  ───────────────────────── */

/** Сколько заявок ждёт — для ссылки с экрана жалоб. Нет таблицы — ноль. */
export async function countPendingVerifications(): Promise<number> {
  const { count, error } = await supabase
    .from('master_verifications')
    .select('id', { count: 'exact', head: true })
    .eq('status', 'pending');
  return error ? 0 : (count ?? 0);
}

export interface PendingVerification extends Verification {
  masterName: string | null;
  masterCity: string | null;
  registeredAt: string | null;
  innCheck: InnResult | null;
  passportUrl: string | null;
  selfieUrl: string | null;
}

/**
 * Ссылки на фото документов — на 10 минут и без запоминания.
 *
 * Общий createSignedUrls хранит ссылки у себя и на диске, чтобы не
 * подписывать их заново, — для фото заказов это правильно. Для паспорта
 * нет: ссылка не должна пережить экран модерации, а сами файлы удаляются
 * сразу после решения.
 */
async function signDocuments(paths: (string | null)[]): Promise<(string | null)[]> {
  const real = paths.filter((p): p is string => !!p);
  if (real.length === 0) return paths.map(() => null);
  const { data, error } = await supabase.storage.from(BUCKET).createSignedUrls(real, 600);
  if (error || !data) return paths.map(() => null);
  const byPath = new Map(data.map((d) => [d.path, d.signedUrl]));
  return paths.map((p) => (p ? (byPath.get(p) ?? null) : null));
}

/** Заявки на проверке — старые первыми: кто ждёт дольше, того и смотрим. */
export async function getPendingVerifications(): Promise<{
  available: boolean;
  items: PendingVerification[];
}> {
  const { data, error } = await supabase
    .from('master_verifications')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true });
  if (error) return { available: false, items: [] };
  const rows = (data ?? []) as Verification[];
  if (rows.length === 0) return { available: true, items: [] };

  const ids = rows.map((r) => r.master_id);
  const [{ data: profiles }, { data: checks }, urls] = await Promise.all([
    supabase.from('profiles').select('id, full_name, city, created_at').in('id', ids),
    supabase.from('inn_checks').select('user_id, inn, result').in('user_id', ids),
    signDocuments(rows.flatMap((r) => [r.passport_path, r.selfie_path])),
  ]);

  const byId = new Map(
    ((profiles ?? []) as { id: string; full_name: string | null; city: string | null; created_at: string }[]).map(
      (p) => [p.id, p],
    ),
  );
  const checkOf = (r: Verification) =>
    (((checks ?? []) as { user_id: string; inn: string; result: InnResult }[]).find(
      (c) => c.user_id === r.master_id && c.inn === r.inn,
    )?.result ?? null);

  return {
    available: true,
    items: rows.map((r, i) => ({
      ...r,
      masterName: byId.get(r.master_id)?.full_name ?? null,
      masterCity: byId.get(r.master_id)?.city ?? null,
      registeredAt: byId.get(r.master_id)?.created_at ?? null,
      innCheck: r.inn ? checkOf(r) : null,
      passportUrl: urls[i * 2] ?? null,
      selfieUrl: urls[i * 2 + 1] ?? null,
    })),
  };
}

/**
 * Решение модератора: одобрить или отклонить с причиной. Фото удаляются в
 * обоих случаях — сразу, как только база приняла решение.
 */
export async function decideVerification(
  id: string,
  approve: boolean,
  reason: string | null,
): Promise<{ masterId: string | null; error: Error | null }> {
  const { data, error } = await supabase.rpc('decide_master_verification', {
    p_id: id,
    p_approve: approve,
    p_reason: reason,
  });
  if (error) return { masterId: null, error: error as Error };
  const row = ((data ?? []) as { master_id: string; passport_path: string | null; selfie_path: string | null }[])[0];
  const paths = [row?.passport_path, row?.selfie_path].filter((p): p is string => !!p);
  if (paths.length) await supabase.storage.from(BUCKET).remove(paths);
  return { masterId: row?.master_id ?? null, error: null };
}

/** Причины отказа — из списка: мастеру нужна понятная, одинаковая формулировка. */
export const REJECT_REASONS = [
  'Жест на селфи не тот, что просили',
  'Лицо на селфи не совпадает с паспортом',
  'Имя в паспорте не совпадает с реестром',
  'Фото нечёткое — не читается',
  'Паспорт не виден целиком',
  'Снято не камерой, а взято готовое фото',
] as const;
