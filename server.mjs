import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createMcpClient } from './mcp.mjs';
import { createModelClient, newSession, runAgent, snapshot } from './agent.mjs';
import { openOperationStore, OperationConflictError } from './operations.mjs';
import { scenarios, scenarioList } from './scenarios.mjs';
import { summarizeOrders } from './refund.mjs';
import { createRehearsalMcp } from './rehearsal.mjs';
import { journeyActions } from './order-journey.mjs';
import { openRequests } from './atelier-requests.mjs';
import { requestRoutes } from './request-routes.mjs';

const port = Number(process.env.PORT ?? 8787);
const localOrigin = 'http://127.0.0.1:' + port;
const origin = new URL(process.env.MAESTRIA_ORIGIN ?? localOrigin).origin;
const publicMode = origin !== localOrigin;
const password = process.env.MAESTRIA_ATELIER_PASSWORD;
if (password && password.length < 20) throw new Error('MAESTRIA_ATELIER_PASSWORD must contain at least 20 characters.');
if (publicMode && !origin.startsWith('https:')) throw new Error('MAESTRIA_ORIGIN for public use must use HTTPS.');
const requests = requestRoutes(openRequests(process.env.MAESTRIA_REQUESTS_PATH ??
  fileURLToPath(new URL('./.maestria/requests.sqlite', import.meta.url))), { origin, password });
const token = process.env.YOOKASSA_MCP_TOKEN;
const rehearsal = process.env.MAESTRIA_REHEARSAL === '1';
const mcp = rehearsal ? createRehearsalMcp() : token ? createMcpClient(token) : null;
const decide = createModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-4b');
const operationStore = openOperationStore(rehearsal ? ':memory:' :
  process.env.MAESTRIA_STATE_PATH ?? fileURLToPath(new URL('./.maestria/operations.sqlite', import.meta.url)));
const sessions = new Map();
const page = await readFile(new URL('./public/index.html', import.meta.url));
const css = await readFile(new URL('./public/demo.css', import.meta.url));
const script = await readFile(new URL('./public/demo.js', import.meta.url));
const workspace = await readFile(new URL('./public/workspace.js', import.meta.url));
const designFiles = new Map(await Promise.all([
  ['/shop', 'shop.html', 'text/html; charset=utf-8'],
  ['/shop.css', 'shop.css', 'text/css; charset=utf-8'],
  ['/shop.js', 'shop.js', 'text/javascript; charset=utf-8'],
  ['/glass.css', 'glass.css', 'text/css; charset=utf-8'],
  ['/requests', 'requests.html', 'text/html; charset=utf-8'],
  ['/requests/manage', 'requests.html', 'text/html; charset=utf-8'],
  ['/requests.css', 'requests.css', 'text/css; charset=utf-8'],
  ['/requests.js', 'requests.js', 'text/javascript; charset=utf-8'],
].map(async ([path, name, type]) => [path, { type, content: await readFile(new URL('./public/' + name, import.meta.url)) }])));
const atelierImages = new Map(await Promise.all([
  'materials', ...['blazer', 'skirt', 'dress'].flatMap(model => [model, model + '-side', model + '-detail']),
].map(async name => {
  const path = '/atelier-' + name + '.webp';
  return [path, await readFile(new URL('./public' + path, import.meta.url))];
})));
const storefront = await readFile(new URL('./public/storefront.js', import.meta.url));
const fontNames = ['fonts.css', 'manrope-latin.woff2', 'manrope-cyrillic.woff2',
  'cormorant-normal-latin.woff2', 'cormorant-normal-cyrillic.woff2'];
const fonts = new Map(await Promise.all(fontNames.map(async name => [
  '/fonts/' + name, await readFile(new URL('./public/fonts/' + name, import.meta.url)),
])));
const requiredMcpCapability = new Map([
  ['confirm', ['createPayment', 'В каталоге MCP нет полного набора для создания и проверки оплаты.']],
  ['retry', ['createPayment', 'В каталоге MCP нет полного набора для создания и проверки оплаты.']],
  ['check', ['readPayment', 'В каталоге MCP нет инструмента проверки оплаты.']],
  ['receipt', ['receipts', 'В каталоге MCP нет инструмента проверки чека.']],
  ['prepare_refund', ['createRefund', 'В каталоге MCP нет полного набора для возврата.']],
  ['confirm_refund', ['createRefund', 'В каталоге MCP нет полного набора для возврата.']],
  ['check_refund', ['readRefund', 'В каталоге MCP нет инструмента проверки возврата.']],
]);
const legacyViews = new Set(['catalog', 'master', 'request', 'scenarios', 'summary']);

function send(res, status, type, content) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(content);
}

createServer(async (req, res) => {
  if (req.headers.host !== new URL(origin).host) return send(res, 403, 'text/plain', 'Forbidden');
  let url;
  try { url = new URL(req.url, origin); } catch { return send(res, 400, 'text/plain', 'Bad request'); }
  const path = url.pathname;
  const legacyView = path === '/' && (url.searchParams.has('case') || legacyViews.has(url.searchParams.get('view')));
  if (await requests(req, res, path)) return;
  if (publicMode && (path.startsWith('/api/') || legacyView)) {
    return send(res, 404, 'text/plain; charset=utf-8', 'Страница не найдена');
  }
  const json = (status, data) => send(res, status, 'application/json; charset=utf-8',
    JSON.stringify({ ...data, paymentsEnabled: Boolean(mcp), rehearsal }));
  if (req.method === 'GET') {
    if (path === '/' && !legacyView) {
      const { type, content } = designFiles.get('/shop');
      return send(res, 200, type, content);
    }
    if (path === '/') return send(res, 200, 'text/html; charset=utf-8', page);
    if (path === '/demo.css') return send(res, 200, 'text/css; charset=utf-8', css);
    if (path === '/demo.js') return send(res, 200, 'text/javascript; charset=utf-8', script);
    if (path === '/storefront.js') return send(res, 200, 'text/javascript; charset=utf-8', storefront);
    if (path === '/workspace.js') return send(res, 200, 'text/javascript; charset=utf-8', workspace);
    if (path === '/atelier-jacket.jpg') return send(res, 200, 'image/webp', atelierImages.get('/atelier-blazer.webp'));
    if (designFiles.has(path)) {
      const { type, content } = designFiles.get(path);
      return send(res, 200, type, content);
    }
    if (atelierImages.has(path)) return send(res, 200, 'image/webp', atelierImages.get(path));
    if (fonts.has(path)) {
      const type = path.endsWith('.css') ? 'text/css; charset=utf-8' : 'font/woff2';
      return send(res, 200, type, fonts.get(path));
    }
    if (path === '/api/capabilities') {
      try {
        return json(200, { capabilities: mcp ? await mcp.capabilities({ refresh: true }) : null });
      } catch {
        return json(502, { error: 'Не удалось получить каталог MCP ЮKassa.' });
      }
    }
  }
  if ((path !== '/api/order' || !['GET', 'POST'].includes(req.method)) && !(path === '/api/summary' && req.method === 'GET')) {
    return send(res, 404, 'text/plain', 'Not found');
  }

  if (req.method === 'POST' &&
      (req.headers.origin !== origin || !req.headers['content-type']?.startsWith('application/json'))) {
    return json(403, { error: 'Действие доступно со страницы демо.' });
  }

  const key = url.searchParams.get('case') ?? scenarios[0].key;
  const order = scenarios.find(item => item.key === key);
  if (!order) return json(404, { error: 'Сценарий не найден.' });

  let sid = req.headers.cookie?.match(/(?:^|;\s*)maestria_demo=([a-f0-9-]+)(?=;|$)/)?.[1];
  if (!sessions.has(sid)) {
    sid = randomUUID();
    sessions.set(sid, new Map());
    res.setHeader('Set-Cookie', 'maestria_demo=' + sid + '; Path=/; HttpOnly; SameSite=Strict');
  }
  const group = sessions.get(sid);
  if (path === '/api/summary') {
    try {
      const allOrders = scenarios.map(scenario => {
        const session = group.get(scenario.key) ?? newSession(scenario);
        operationStore.restore(session);
        return session;
      });
      return json(200, { ...summarizeOrders(allOrders), scenarios: scenarioList });
    } catch {
      return json(503, { error: 'Не удалось прочитать локальный журнал операций.' });
    }
  }
  if (!group.has(key)) group.set(key, newSession(order));
  const session = group.get(key);

  try {
    operationStore.restore(session);
  } catch {
    return json(503, { error: 'Не удалось прочитать локальный журнал операций.' });
  }
  if (req.method === 'GET') return json(200, snapshot(session));

  try {
    req.setEncoding('utf8');
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 4096) return json(413, { error: 'Запрос слишком большой.' });
    }
    const request = JSON.parse(body);
    if (rehearsal && request.action === 'simulate_checkout') {
      if (session.busy || session.payment?.status !== 'pending' || session.uncertain || session.operationConflict) {
        return json(409, { ...snapshot(session), error: 'Сначала создайте и откройте ожидающий платёж.' });
      }
      mcp.settle(session.payment.id, request.outcome);
      request.action = 'check';
    }
    if (!mcp && !journeyActions.has(request.action) && !['analyze', 'analyze_message', 'draft', 'reset'].includes(request.action)) {
      return json(503, { ...snapshot(session), error: 'Для тестовой оплаты запустите демо с токеном ЮKassa.' });
    }
    const requirement = requiredMcpCapability.get(request.action);
    let capabilities;
    if (requirement) {
      const [capability, error] = requirement;
      try {
        capabilities = await mcp.capabilities({ refresh: true });
      } catch {
        return json(502, { ...snapshot(session), capabilities: null, error: 'Не удалось получить каталог MCP ЮKassa.' });
      }
      if (!capabilities[capability]) return json(503, { ...snapshot(session), capabilities, error });
    }
    const state = await runAgent(session, request, decide, mcp?.callTool, operationStore);
    return json(200, { ...state, ...(capabilities && { capabilities }) });
  } catch (error) {
    if (error instanceof OperationConflictError) {
      try {
        operationStore.restore(session);
      } catch {
        return json(503, { error: 'Не удалось прочитать локальный журнал операций.' });
      }
      return json(409, { ...snapshot(session), error: error.message });
    }
    if (session.refundUncertain) {
      return json(502, { ...snapshot(session), error: 'Не удалось сверить возврат. Проверьте историю тестового магазина перед повтором.' });
    }
    if (session.uncertain) {
      return json(502, { ...snapshot(session), error: 'Не удалось сверить создание платежа. Проверьте историю тестового магазина.' });
    }
    const message = error instanceof TypeError || error instanceof SyntaxError ||
      ['TimeoutError', 'AbortError'].includes(error.name)
      ? 'Не удалось получить ответ от модели или ЮKassa. Попробуйте ещё раз.'
      : error.message;
    return json(400, { ...snapshot(session), error: message });
  }
}).listen(port, '127.0.0.1', () => console.log('Демо Maestria: ' + origin));
