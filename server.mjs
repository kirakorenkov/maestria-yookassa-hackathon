import { sendEstimate, respondEstimate, syncEstimateConsent } from './estimate-consent.mjs';
import { carryRefundContinuation } from './refund-context.mjs';
import { findReceipt, receiptOrder, receiptReference, validateReceiptReferences, purchaseHistory } from './purchases.mjs';
import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { fileURLToPath } from 'node:url';
import { createMcpClient } from './mcp.mjs';
import { createModelClient, logAgentEvent, newSession, runAgent, snapshot } from './agent.mjs';
import { openOperationStore, OperationConflictError } from './operations.mjs';
import { scenarios } from './scenarios.mjs';
import { summarizeOrders } from './refund.mjs';
import { createMasterModelClient } from './master-agent.mjs';
import { createOrderModelClient } from './order-agent.mjs';
import { converse } from './conversation.mjs';
import { calculateEstimate, createEstimateModelClient } from './estimate-calculation.mjs';
import { createManualEstimateOffer, priceCalculatedOffer } from './estimates.mjs';
import { prepareChatRefund, createRefundChatClient } from './refund-chat.mjs';

const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '127.0.0.1';
const origin = 'http://127.0.0.1:' + port;
const allowedOrigins = new Set([origin]);
if (process.env.DEMO_ORIGIN) {
  const demoUrl = new URL(process.env.DEMO_ORIGIN);
  if (!['http:', 'https:'].includes(demoUrl.protocol) || demoUrl.origin !== process.env.DEMO_ORIGIN) {
    throw new Error('DEMO_ORIGIN должен содержать адрес демо (HTTP или HTTPS) без пути.');
  }
  allowedOrigins.add(demoUrl.origin);
}
const publicPreview = process.env.MAESTRIA_PUBLIC_PREVIEW === '1';
const token = !publicPreview || process.env.MAESTRIA_PUBLIC_TEST_PAYMENTS === '1' ? process.env.YOOKASSA_MCP_TOKEN : undefined;
const modelKey = process.env.MODEL_API_KEY;
const mcp = token ? createMcpClient(token) : null;
const decide = createModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b', modelKey);
const classifyOrder = createOrderModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b', modelKey);
const speakMaster = createMasterModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b', modelKey);
const extractEstimate = createEstimateModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b', modelKey);
const extractRefund = createRefundChatClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b', modelKey);
const localStore = publicPreview ? null : openOperationStore(process.env.MAESTRIA_STATE_PATH ?? fileURLToPath(new URL('./.maestria/operations.sqlite', import.meta.url)));
const sessions = new Map();
const previewStores = new Map();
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
  const requestOrigin = [...allowedOrigins].find(value => new URL(value).host === req.headers.host);
  if (!requestOrigin) return send(res, 403, 'text/plain', 'Forbidden');
  let operationStore = localStore;
  const json = (status, data) => send(res, status, 'application/json; charset=utf-8',
    JSON.stringify({ ...data, ...(data.scenarios && operationStore && { scenarios: data.scenarios.map(item => {
      const current = operationStore.currentOrder(scenarios.find(scenario => scenario.key === item.key));
      return { ...item, total: current.estimate.total,
        ...(current.previousEstimate && { previousTotal: current.previousEstimate.total }) };
    }) }), publicPreview, paymentsEnabled: Boolean(mcp), shopId: process.env.YOOKASSA_SHOP_ID ?? null }));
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
    if (path === '/api/purchases') {
      try {
        if (publicPreview || !mcp) return json(503, { error: 'История магазина доступна только в запуске команды.' });
        return json(200, await purchaseHistory(mcp.callTool, url.searchParams.get('cursor')));
      } catch { return json(502, { error: 'Не удалось загрузить историю покупок ЮKassa. Попробуйте ещё раз.' }); }
    }
    if (path === '/api/capabilities') {
      try {
        return json(200, { connected: Boolean(mcp), capabilities: mcp ? await mcp.capabilities({ refresh: true }) : null });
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
  if (!sid) {
    sid = randomUUID();
    res.setHeader('Set-Cookie', 'maestria_demo=' + sid + '; Path=/; HttpOnly; SameSite=Strict' + (requestOrigin.startsWith('https:') ? '; Secure' : ''));
  }
  if (publicPreview) {
    // Посетители публичного демо работают со своими учебными заказами.
    if (!previewStores.has(sid)) {
      if (previewStores.size >= 64) {
        const oldest = [...previewStores.keys()].find(id => ![...(sessions.get(id)?.values() ?? [])].some(session => session.busy));
        if (!oldest) return json(503, { error: 'Демо занято. Попробуйте ещё раз.' });
        previewStores.get(oldest).close();
        previewStores.delete(oldest);
        sessions.delete(oldest);
      }
      previewStores.set(sid, openOperationStore(':memory:'));
    }
    operationStore = previewStores.get(sid);
  }
  if (!sessions.has(sid)) sessions.set(sid, new Map());
  const group = sessions.get(sid);
  function currentSession(base) {
    const order = operationStore.currentOrder(base);
    let session = group.get(base.key);
    if (!session) {
      session = newSession(order);
      operationStore.restoreChat(sid, session);
      group.set(base.key, session);
    } else if (!session.busy && (session.order.estimate.version !== order.estimate.version || session.order.estimate.total !== order.estimate.total)) {
      const masterChat = session.masterChat;
      Object.assign(session, newSession(order), { masterChat });
    }
    operationStore.restore(session);
    syncEstimateConsent(session);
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
  async function purchaseSession(reference) {
    if (publicPreview || !mcp) throw new Error('История магазина доступна только в запуске команды.');
    const receipt = await findReceipt(mcp.callTool, reference);
    const payment = await mcp.callTool('get_payment', { id: receipt.payment_id });
    const order = receiptOrder(receipt, payment);
    let target = group.get(order.key);
    if (!target) {
      target = newSession(order);
      operationStore.restoreChat(sid, target);
      group.set(order.key, target);
    }
    if (target.busy) throw new Error('Дождитесь завершения текущего действия по этому чеку.');
    operationStore.restore(target);
    if (target.payment && target.payment.id !== payment.id) throw new Error('Связь покупки с платежом изменилась. Нужна сверка.');
    const firstRead = !target.payment;
    target.payment = { id: payment.id, status: payment.status, link: null };
    if (firstRead) operationStore.save(target);
    return target;
  }
  let session;
  try {
    session = url.searchParams.has('purchase') ? await purchaseSession(url.searchParams.get('purchase')) : currentSession(scenario);
  } catch (error) {
    return json(400, { error: error.message ?? 'Не удалось прочитать покупку.' });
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
    if ((request.action === 'chat_message' && (request.author ?? 'Клиент') === 'Клиент') || request.action === 'prepare_chat_refund') {
      const referenceText = request.action === 'chat_message' ? (typeof request.text === 'string' ? request.text : '') :
        [...session.chat, ...session.afterPayment].findLast(line => line.author === 'Клиент')?.text ?? '';
      const reference = receiptReference(referenceText);
      if (reference) {
        const previous = session;
        if (previous.busy) throw new Error('Дождитесь завершения текущего действия.');
        previous.refundOffer = null;
        const selected = session.order.purchaseReceipt && [session.order.purchaseReceipt.id, String(session.order.purchaseReceipt.number)].includes(reference) ? session : await purchaseSession(reference);
        if (previous.busy || selected.busy) throw new Error('Дождитесь завершения текущего действия.');
        validateReceiptReferences(selected.order.purchaseReceipt, referenceText);
        carryRefundContinuation(previous, selected);
        previous.refundOffer = null;
        selected.refundOffer = null;
        session = selected;
      }
    }
    if (session.order.purchaseReceipt && !['chat_message', 'prepare_chat_refund', 'confirm_refund', 'check_refund', 'receipt'].includes(request.action)) {
      throw new Error('Покупка из чека доступна для переписки и возврата.');
    }
    if (['send_estimate', 'respond_estimate'].includes(request.action)) {
      if (request.action === 'send_estimate') sendEstimate(session);
      else respondEstimate(session, request);
      operationStore.saveChat(sid, session);
      return json(200, snapshot(session));
    }
    if (request.action === 'calculate_estimate') {
      const started = performance.now();
      const offer = await calculateEstimate(session, extractEstimate);
      logAgentEvent(session, 'Qwen', offer.canApply ? 'estimate_ready' : 'estimate_review', started, offer.transitions?.at(-1)?.messageId);
      return json(200, snapshot(session));
    }
    if (request.action === 'price_estimate') {
      if (session.busy) throw new Error('Дождитесь завершения текущего действия.');
      session.estimateOffer = priceCalculatedOffer(session, request.offerId, request.prices);
      return json(200, snapshot(session));
    }
    if (['chat_message', 'master_reply'].includes(request.action)) {
      await converse(session, request, { classify: classifyOrder, speak: speakMaster, decide,
        analyzeRefundChat: target => prepareChatRefund(target, extractRefund),
        autoReply: process.env.MASTER_AUTO_REPLY === '1' });
      syncEstimateConsent(session);
      operationStore.saveChat(sid, session);
      return json(200, snapshot(session));
    }
    if (request.action === 'prepare_chat_refund') {
      await prepareChatRefund(session, extractRefund);
      operationStore.saveChat(sid, session);
      return json(200, snapshot(session));
    }
    if (request.action === 'edit_estimate') {
      const offer = createManualEstimateOffer(session, request);
      const previous = session.estimateOffer;
      session.estimateOffer = offer;
      let next;
      try { next = operationStore.applyEstimate(session, offer.id); }
      catch (error) { session.estimateOffer = previous; throw error; }
      const masterChat = session.masterChat;
      Object.assign(session, newSession(next), { masterChat });
      operationStore.restore(session);
      syncEstimateConsent(session);
      operationStore.saveChat(sid, session);
      return json(200, snapshot(session));
    }
    if (request.action === 'accept_estimate_change') {
      if (session.busy) throw new Error('Дождитесь завершения текущего действия.');
      const next = operationStore.applyEstimate(session, request.offerId);
      const masterChat = [...session.masterChat, { author: 'Мастер', intent: 'estimate', source: 'catalog',
        text: `Смета обновлена до версии ${next.estimate.version}. Итог ${next.estimate.total} ₽. В карточке нужно заново получить согласие клиента на эту сумму; платёж не создавался.` }].slice(-24);
      Object.assign(session, newSession(next), { masterChat });
      operationStore.restore(session);
      syncEstimateConsent(session);
      operationStore.saveChat(sid, session);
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
        capabilities = await mcp.capabilities({ refresh: request.action !== 'check' || request.automatic !== true });
      } catch {
        return json(502, { ...snapshot(session), capabilities: null, error: 'Не удалось получить каталог MCP ЮKassa.' });
      }
      if (!capabilities[capability]) return json(503, { ...snapshot(session), capabilities, error });
    }
    const state = await runAgent(session, request, decide, mcp?.callTool, operationStore);
    if (['reset', 'analyze_message'].includes(request.action)) operationStore.saveChat(sid, session);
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
