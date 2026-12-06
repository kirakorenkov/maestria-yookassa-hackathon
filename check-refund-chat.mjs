import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { newSession } from './agent.mjs';
import { scenarios } from './scenarios.mjs';
import { createRefundChatClient, prepareChatRefund } from './refund-chat.mjs';

const extract = createRefundChatClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-8b');
const cases = [
  ['Верните оплату за джинсы.', 12000], ['Можете вернуть оплату за рубашку?', 2000],
  ['Отменяю весь заказ, верните всю оплату.', 14500], ['Хочу полный возврат.', 14500],
  ['Верните 2000 ₽ за сорочку.', 2000], ['Сколько вернётся за джинсы?', null],
  ['Можно ли вернуть деньги за джинсы?', null], ['Если не успеете, верните деньги за джинсы.', null],
  ['Пока только посчитайте возврат за джинсы.', null], ['Не надо возвращать деньги за джинсы.', null],
  ['Отмените возврат за джинсы.', null], ['Возврат не нужен.', null],
  ['Мне не нравится цена джинсов.', null], ['Верните 3000 за джинсы.', null],
  ['Верните 12000 USD за джинсы.', null], ['Верните деньги.', null],
  ['Верните за блузу.', null],
  ['Срочность отменяем. Можно вернуть доплату?', 1500, 'partial-refund'],
  ['Верните оплату за жакет.', 15000, 'old-estimate'],
];
const report = [];
for (const [text, expected, key] of cases) {
  const order = structuredClone(scenarios.find(order => order.key === (key ?? 'no-reply')));
  if (!key) order.estimate = { version: 4, total: 14500, items: [['Пошив: джинсы', 12000], ['Пошив: сорочка', 2000], ['Доставка', 500]] };
  const session = newSession(order);
  session.payment = { id: 'mock-paid-for-model-test', status: 'succeeded' };
  session.afterPayment = [{ id: order.chat.length + 1, author: 'Клиент', text }];
  let modelDecision;
  try {
    const offer = await prepareChatRefund(session, async context => { modelDecision = await extract(context); return modelDecision; });
    assert.equal(offer?.total ?? null, expected);
    assert.equal(session.refund, null);
    report.push({ text, passed: true, expected, actual: offer?.total ?? null, modelDecision, message: session.last.message });
  } catch (error) { report.push({ text, passed: false, expected, modelDecision, error: error.message }); }
  console.log(`${report.at(-1).passed ? 'PASS' : 'FAIL'} ${report.length}/${cases.length}: ${text}`);
  writeFileSync('.local/refund-chat-live.json', JSON.stringify({ model: 'qwen3-8b', paymentStatus: 'mock-succeeded', mcpCalls: 0, report }, null, 2));
}
console.log(`Live Qwen: ${report.filter(row => row.passed).length}/${report.length}; MCP calls: 0.`);
if (report.some(row => !row.passed)) process.exitCode = 1;
