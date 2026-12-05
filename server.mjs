import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createMcpClient } from './mcp.mjs';
import { createModelClient, newSession, runAgent, snapshot } from './agent.mjs';
import { openOperationStore, OperationConflictError } from './operations.mjs';
import { scenarios } from './scenarios.mjs';
import { summarizeOrders } from './refund.mjs';
import { createMasterModelClient } from './master-agent.mjs';
import { createOrderModelClient } from './order-agent.mjs';
import { converse } from './conversation.mjs';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const origin = 'http://127.0.0.1:' + port;
const allowedOrigins = new Set([origin]);
if (process.env.DEMO_ORIGIN) {
  const demoUrl = new URL(process.env.DEMO_ORIGIN);
  if (demoUrl.protocol !== 'http:' || demoUrl.origin !== process.env.DEMO_ORIGIN) {
    throw new Error('DEMO_ORIGIN должен содержать HTTP-адрес демо без пути.');
  }
  allowedOrigins.add(demoUrl.origin);
}
const token = process.env.YOOKASSA_MCP_TOKEN;
const mcp = token ? createMcpClient(token) : null;
const decide = createModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b');
const classifyOrder = createOrderModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b');
const speakMaster = createMasterModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b');
const operationStore = openOperationStore(process.env.MAESTRIA_STATE_PATH ?? fileURLToPath(new URL('./.maestria/operations.sqlite', import.meta.url)));
const sessions = new Map();
const page = await readFile(new URL('./public/index.html', import.meta.url));
const css = await readFile(new URL('./public/demo.css', import.meta.url));
const script = await readFile(new URL('./public/demo.js', import.meta.url));
const workspace = await readFile(new URL('./public/workspace.js', import.meta.url));
const jacket = await readFile(new URL('./public/atelier-jacket.jpg', import.meta.url));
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

function send(res, status, type, content) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(content);
}

createServer(async (req, res) => {
  const url = new URL(req.url, origin);
  const path = url.pathname;
  const requestOrigin = 'http://' + req.headers.host;
  if (!allowedOrigins.has(requestOrigin)) return send(res, 403, 'text/plain', 'Forbidden');
  const json = (status, data) => send(res, status, 'application/json; charset=utf-8',
    JSON.stringify({ ...data, ...(data.scenarios && { scenarios: data.scenarios.map(item => {
      const current = operationStore.currentOrder(scenarios.find(scenario => scenario.key === item.key));
      return { ...item, total: current.estimate.total,
        ...(current.previousEstimate && { previousTotal: current.previousEstimate.total }) };
    }) }), paymentsEnabled: Boolean(mcp) }));
  if (req.method === 'GET') {
    if (path === '/') return send(res, 200, 'text/html; charset=utf-8', page);
    if (path === '/demo.css') return send(res, 200, 'text/css; charset=utf-8', css);
    if (path === '/demo.js') return send(res, 200, 'text/javascript; charset=utf-8', script);
    if (path === '/workspace.js') return send(res, 200, 'text/javascript; charset=utf-8', workspace);
    if (path === '/atelier-jacket.jpg') return send(res, 200, 'image/jpeg', jacket);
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
      (req.headers.origin !== requestOrigin || !req.headers['content-type']?.startsWith('application/json'))) {
    return json(403, { error: 'Действие доступно со страницы демо.' });
  }

  const key = url.searchParams.get('case') ?? scenarios[0].key;
  const scenario = scenarios.find(item => item.key === key);
  if (!scenario) return json(404, { error: 'Сценарий не найден.' });

  let sid = req.headers.cookie?.match(/(?:^|;\s*)maestria_demo=([a-f0-9-]+)(?=;|$)/)?.[1];
  if (!sessions.has(sid)) {
    sid = randomUUID();
    sessions.set(sid, new Map());
    res.setHeader('Set-Cookie', 'maestria_demo=' + sid + '; Path=/; HttpOnly; SameSite=Strict');
  }
  const group = sessions.get(sid);
  function currentSession(base) {
    const order = operationStore.currentOrder(base);
    let session = group.get(base.key);
    if (!session) {
      session = newSession(order);
      group.set(base.key, session);
    } else if (!session.busy && (session.order.estimate.version !== order.estimate.version || session.order.estimate.total !== order.estimate.total)) {
      const masterChat = session.masterChat;
      Object.assign(session, newSession(order), { masterChat });
    }
    operationStore.restore(session);
    return session;
  }
  if (path === '/api/summary') {
    try {
      const allOrders = scenarios.map(currentSession);
      return json(200, summarizeOrders(allOrders));
    } catch {
      return json(503, { error: 'Не удалось прочитать локальный журнал операций.' });
    }
  }
  let session;
  try {
    session = currentSession(scenario);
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
    if (['chat_message', 'master_reply'].includes(request.action)) {
      await converse(session, request, { classify: classifyOrder, speak: speakMaster, decide, store: operationStore });
      return json(200, snapshot(session));
    }
    if (request.action === 'accept_estimate_change') {
      if (session.busy) throw new Error('Дождитесь завершения текущего действия.');
      const next = operationStore.applyEstimate(session, request.offerId);
      const masterChat = [...session.masterChat, { author: 'Мастер · ИИ', intent: 'estimate', source: 'catalog',
        text: `Смета обновлена до версии ${next.estimate.version}. Итог ${next.estimate.total} ₽. В карточке нужно заново получить согласие клиента на эту сумму; платёж не создавался.` }].slice(-24);
      Object.assign(session, newSession(next), { masterChat });
      operationStore.restore(session);
      return json(200, snapshot(session));
    }
    if (!mcp && !['analyze', 'analyze_message', 'draft', 'reset'].includes(request.action)) {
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
}).listen(port, host, () => {
  console.log('Демо Maestria: ' + origin);
  if (process.env.DEMO_ORIGIN) console.log('Демо в локальной сети: ' + process.env.DEMO_ORIGIN);
});
