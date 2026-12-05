import { createHash, randomUUID, timingSafeEqual } from 'node:crypto';
import { models } from './atelier-requests.mjs';

const uuid = /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/i;
const digest = value => createHash('sha256').update(value).digest();
const reply = (res, status, data, headers = {}) => {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', ...headers });
  res.end(JSON.stringify(data));
};

async function readJson(req) {
  let size = 0;
  let oversized = false;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 8192) oversized = true;
    if (!oversized) chunks.push(chunk);
  }
  if (oversized) return null;
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return null; }
}

export function requestRoutes(store, { origin, password }) {
  const credential = password && digest('Basic ' + Buffer.from('atelier:' + password).toString('base64'));
  const sessionCookie = '; Path=/; HttpOnly; SameSite=Lax; Max-Age=2592000' + (origin.startsWith('https:') ? '; Secure' : '');
  const valid = req => credential && timingSafeEqual(credential, digest(req.headers.authorization ?? ''));
  const denied = res => credential ?
    reply(res, 401, { error: 'Введите пароль кабинета мастера.' }, { 'WWW-Authenticate': 'Basic realm="Maestria"' }) :
    reply(res, 503, { error: 'Кабинет мастера пока не подключён.' });

  return async (req, res, path) => {
    const manage = path === '/requests/manage' || path === '/api/requests/manage';
    if (manage && !valid(req)) { denied(res); return true; }
    if (path !== '/api/requests' && path !== '/api/requests/manage') return false;

    const buyer = req.headers.cookie?.match(/(?:^|;\s*)maestria_buyer=([a-f0-9-]+)(?:;|$)/)?.[1];
    const owner = uuid.test(buyer) ? buyer : null;
    try {
      if (req.method === 'GET') {
        if (!manage && !owner) res.setHeader('Set-Cookie', 'maestria_buyer=' + randomUUID() + sessionCookie);
        return done(200, {
          orders: manage ? store.list() : owner ? store.list(owner) : [],
          models, accepting: Boolean(credential),
        });
      }
      if (req.method !== 'POST') return done(405, { error: 'Метод недоступен.' });
      if (req.headers.origin !== origin || !/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
        return done(403, { error: 'Отправьте запрос со страницы Maestria.' });
      }
      if (!credential) return done(503, { error: 'Ателье пока не принимает заявки.' });
      const body = await readJson(req);
      if (!body || typeof body !== 'object') return done(400, { error: 'Не удалось прочитать данные формы.' });
      const note = typeof body.note === 'string' ? body.note.trim() : '';

      if (manage && body.action === 'quote' && uuid.test(body.id) &&
          Number.isSafeInteger(body.total) && body.total > 0 && body.total <= 10000000 && note.length <= 1000) {
        return store.quote(body.id, body.total, note) ? done(200, { orders: store.list() }) : conflict();
      }
      if (!manage && !owner) return done(409, { error: 'Обновите страницу, чтобы восстановить доступ к заявкам.' });
      if (!manage && body.action === 'create' && Object.hasOwn(models, body.model) &&
          typeof body.requestId === 'string' && uuid.test(body.requestId) && note.length >= 5 && note.length <= 1000) {
        const order = store.create(owner, { ...body, note });
        return done(201, { order, orders: store.list(owner) });
      }
      if (!manage && body.action === 'respond' && uuid.test(body.id) && Number.isSafeInteger(body.version) &&
          ['accepted', 'revision'].includes(body.status)) {
        return store.respond(owner, body.id, body.version, body.status) ? done(200, { orders: store.list(owner) }) : conflict();
      }
      return done(422, { error: 'Проверьте поля и отправьте форму ещё раз.' });
    } catch {
      return done(503, { error: 'Заявки временно недоступны. Попробуйте ещё раз.' });
    }

    function done(status, data) { reply(res, status, data); return true; }
    function conflict() { return done(409, { error: 'Заявка изменилась. Обновите список перед следующим действием.' }); }
  };
}
