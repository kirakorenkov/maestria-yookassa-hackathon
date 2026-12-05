// Supabase Edge Function: проверка ИНН мастера по открытым данным налоговой.
//
// Зачем на сервере, а не в приложении. Два повода:
// 1) сайты налоговой не отвечают браузеру с чужого адреса (CORS);
// 2) результат должен записать тот, кому мастер не может подсказать ответ.
//    Функция пишет его в inn_checks сервисным ключом, а приложение туда
//    писать не может (см. supabase/MASTER_DOCUMENTS.sql). Иначе мастер
//    отправил бы модератору любое «имя из реестра» — то, что в его паспорте.
//
// Откуда данные:
// — самозанятые: официальный сервис ФНС «Проверить статус налогоплательщика
//   НПД» (statusnpd.nalog.ru). Отвечает только «да/нет», имени не отдаёт;
// — ИП и ООО: поиск по ЕГРЮЛ/ЕГРИП (egrul.nalog.ru) — имя, ОГРН, дата
//   регистрации, прекращена ли деятельность.
//
// Развёртывание: supabase functions deploy check-inn
// (инструкция — в описании PR и в supabase/MASTER_DOCUMENTS.sql)
import { createClient } from 'npm:@supabase/supabase-js@2.108.1';

type Kind = 'self_employed' | 'ip' | 'ooo';
const REGISTRY_TIMEOUT_MS = 8_000;

interface CheckResult {
  status: 'active' | 'closed' | 'not_found' | 'unavailable';
  name?: string;
  ogrn?: string;
  registered?: string;
  closed?: string;
  message?: string;
}

const cors = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...cors, 'Content-Type': 'application/json' },
  });
}

/** Контрольные цифры ИНН: 10 знаков у организаций, 12 — у людей и ИП. */
function innValid(inn: string, kind: Kind): boolean {
  if (inn.length !== (kind === 'ooo' ? 10 : 12) || !/^\d+$/.test(inn)) return false;
  const d = inn.split('').map(Number);
  const sum = (w: number[]) => (w.reduce((s, x, i) => s + x * d[i], 0) % 11) % 10;
  if (d.length === 10) return sum([2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[9];
  return (
    sum([7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[10] &&
    sum([3, 7, 2, 4, 10, 3, 5, 9, 4, 6, 8]) === d[11]
  );
}

async function checkSelfEmployed(inn: string, signal: AbortSignal): Promise<CheckResult> {
  const today = new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Moscow', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const res = await fetch('https://statusnpd.nalog.ru/api/v1/tracker/taxpayer_status', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ inn, requestDate: today }),
    signal,
  });
  if (!res.ok) return { status: 'unavailable', message: `ФНС ответила ${res.status}` };
  const data = (await res.json()) as { status?: boolean; message?: string };
  if (typeof data?.status !== 'boolean') {
    return { status: 'unavailable', message: 'ФНС вернула неожиданный ответ' };
  }
  return data.status
    ? { status: 'active', message: data.message }
    : { status: 'not_found', message: data.message };
}

async function checkRegistry(inn: string, kind: 'ip' | 'ooo', signal: AbortSignal): Promise<CheckResult> {
  const start = await fetch('https://egrul.nalog.ru/', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ query: inn }).toString(),
    signal,
  });
  if (!start.ok) return { status: 'unavailable', message: `Реестр ответил ${start.status}` };
  const { t, captchaRequired } = (await start.json()) as { t?: string; captchaRequired?: boolean };
  if (captchaRequired) return { status: 'unavailable', message: 'Реестр попросил капчу' };
  if (typeof t !== 'string' || !t) return { status: 'unavailable', message: 'Реестр не выдал номер запроса' };

  // Реестр готовит ответ не сразу: пока он «в работе», переспрашиваем
  for (let attempt = 0; attempt < 6; attempt++) {
    const res = await fetch(`https://egrul.nalog.ru/search-result/${encodeURIComponent(t)}`, { signal });
    if (res.ok) {
      const data = (await res.json()) as {
        status?: string;
        rows?: { n?: string; c?: string; i?: string; o?: string; r?: string; e?: string; k?: string }[];
      };
      if (data.status !== 'wait') {
        if (!Array.isArray(data.rows)) {
          return { status: 'unavailable', message: 'Реестр вернул неожиданный ответ' };
        }
        const rows = data.rows.filter((r) => r.i === inn);
        // У ИП и ООО один ИНН; ищем запись нужного вида: fl — ИП, ul — организация
        const row = rows.find((r) => (kind === 'ip' ? r.k === 'fl' : r.k === 'ul'));
        if (!row && rows.some((r) => r.k !== 'fl' && r.k !== 'ul')) {
          return { status: 'unavailable', message: 'Реестр не указал тип записи' };
        }
        if (!row) return { status: 'not_found' };
        return {
          status: row.e ? 'closed' : 'active',
          name: row.n ?? row.c,
          ogrn: row.o,
          registered: row.r,
          closed: row.e,
        };
      }
    }
    await new Promise((r) => setTimeout(r, 600));
  }
  return { status: 'unavailable', message: 'Реестр не ответил вовремя' };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.method !== 'POST') return json({ error: 'Отправьте запрос на проверку' }, 405);

  const url = Deno.env.get('SUPABASE_URL')!;
  const anon = Deno.env.get('SUPABASE_ANON_KEY')!;
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!;

  // Кто спрашивает — по его же ключу входа, а не по полю в запросе
  const auth = req.headers.get('Authorization') ?? '';
  const asUser = createClient(url, anon, { global: { headers: { Authorization: auth } } });
  const { data: userData } = await asUser.auth.getUser();
  const user = userData?.user;
  if (!user) return json({ error: 'Нужно войти' }, 401);

  const { data: profile, error: profileError } = await asUser
    .from('profiles').select('role').eq('id', user.id).maybeSingle();
  if (profileError) return json({ error: 'Не удалось прочитать профиль. Попробуйте ещё раз.' }, 503);
  if (profile?.role !== 'master') return json({ error: 'Проверка доступна мастеру' }, 403);

  let body: { inn?: string; kind?: Kind };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Пустой запрос' }, 400);
  }
  const inn = String(body?.inn ?? '').replace(/\D/g, '');
  const kind = body?.kind;
  if (!kind || !['self_employed', 'ip', 'ooo'].includes(kind)) return json({ error: 'Не указан вид' }, 400);
  if (!innValid(inn, kind)) return json({ error: 'ИНН с ошибкой — проверьте цифры' }, 400);

  let result: CheckResult;
  // Все обращения к реестру делят один срок. Если из региона нет связи,
  // форма получит «unavailable» и сможет отправить заявку на ручную сверку.
  const signal = AbortSignal.timeout(REGISTRY_TIMEOUT_MS);
  try {
    result = kind === 'self_employed'
      ? await checkSelfEmployed(inn, signal)
      : await checkRegistry(inn, kind, signal);
  } catch {
    result = {
      status: 'unavailable',
      message: signal.aborted ? 'ФНС не ответила вовремя' : 'Связь с ФНС недоступна',
    };
  }

  // Записываем ответ налоговой — модератор увидит именно его
  const admin = createClient(url, service);
  const { error: saveError } = await admin
    .from('inn_checks')
    .upsert({ user_id: user.id, inn, kind, result, checked_at: new Date().toISOString() }, { onConflict: 'user_id,inn' });
  if (saveError) return json({ error: 'Не удалось сохранить результат. Попробуйте ещё раз.' }, 503);

  return json({ inn, kind, result });
});
