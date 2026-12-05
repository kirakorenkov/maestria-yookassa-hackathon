import { randomUUID } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { createMcpClient } from './mcp.mjs';
import { createModelClient, newSession, runAgent, snapshot } from './agent.mjs';

const port = Number(process.env.PORT ?? 8787);
const origin = 'http://127.0.0.1:' + port;
const token = process.env.YOOKASSA_MCP_TOKEN;
if (!token) throw new Error('Задайте YOOKASSA_MCP_TOKEN для конкурсного магазина.');
const { callTool } = createMcpClient(token);
const decide = createModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-4b');
const sessions = new Map();
const page = await readFile(new URL('./public/index.html', import.meta.url));
const css = await readFile(new URL('./public/demo.css', import.meta.url));
const script = await readFile(new URL('./public/demo.js', import.meta.url));
const regular = await readFile(new URL('./public/onest-regular.ttf', import.meta.url));
const semibold = await readFile(new URL('./public/onest-semibold.ttf', import.meta.url));

function send(res, status, type, content) {
  res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' });
  res.end(content);
}

createServer(async (req, res) => {
  const path = req.url;
  if (req.headers.host !== new URL(origin).host) return send(res, 403, 'text/plain', 'Forbidden');
  if (req.method === 'GET') {
    if (path === '/') return send(res, 200, 'text/html; charset=utf-8', page);
    if (path === '/demo.css') return send(res, 200, 'text/css; charset=utf-8', css);
    if (path === '/demo.js') return send(res, 200, 'text/javascript; charset=utf-8', script);
    if (path === '/onest-regular.ttf') return send(res, 200, 'font/ttf', regular);
    if (path === '/onest-semibold.ttf') return send(res, 200, 'font/ttf', semibold);
  }
  if (path !== '/api/order' || !['GET', 'POST'].includes(req.method)) {
    return send(res, 404, 'text/plain', 'Not found');
  }

  const json = (status, data) => send(res, status, 'application/json; charset=utf-8', JSON.stringify(data));
  if (req.method === 'POST' &&
      (req.headers.origin !== origin || !req.headers['content-type']?.startsWith('application/json'))) {
    return json(403, { error: 'Действие доступно со страницы демо.' });
  }

  let sid = req.headers.cookie?.match(/(?:^|;\s*)maestria_demo=([a-f0-9-]+)(?=;|$)/)?.[1];
  if (!sessions.has(sid)) {
    sid = randomUUID();
    sessions.set(sid, newSession());
    res.setHeader('Set-Cookie', 'maestria_demo=' + sid + '; Path=/; HttpOnly; SameSite=Strict');
  }
  const session = sessions.get(sid);
  if (req.method === 'GET') return json(200, snapshot(session));

  try {
    let body = '';
    for await (const chunk of req) {
      body += chunk;
      if (body.length > 1024) return json(413, { error: 'Запрос слишком большой.' });
    }
    const request = JSON.parse(body);
    return json(200, await runAgent(session, request, decide, callTool));
  } catch (error) {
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
