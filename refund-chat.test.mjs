import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession, runAgent, snapshot } from './agent.mjs';
import { prepareChatRefund } from './refund-chat.mjs';
import { converse } from './conversation.mjs';
import { scenarios } from './scenarios.mjs';

export function refundFixture(text, options = {}) {
  const order = structuredClone(scenarios.find(order => order.key === 'no-reply'));
  order.estimate = { version: 4, total: 14500, items: [['Пошив: джинсы', 12000], ['Пошив: сорочка', 2000], ['Доставка', 500]] };
  Object.assign(order, options);
  const session = newSession(order);
  session.payment = { id: 'paid-test', status: 'succeeded' };
  session.afterPayment = [{ id: 3, author: 'Клиент', text }];
  return session;
}
const plan = (kind = 'line', lineIndex = 0, evidence = 3) => async () => ({ kind, lineIndex, evidence });

for (const [text, kind, index, expected] of [
  ['Верните оплату за джинсы.', 'line', 0, 12000],
  ['Можете вернуть оплату за рубашку?', 'line', 1, 2000],
  ['Отменяю весь заказ, верните всю оплату.', 'all', -1, 14500],
  ['Хочу полный возврат.', 'all', -1, 14500],
  ['Верните 2000 ₽ за сорочку.', 'line', 1, 2000],
  ['Сколько вернётся за джинсы?', 'line', 0, null],
  ['Можно ли вернуть деньги за джинсы?', 'line', 0, null],
  ['Если не успеете, верните деньги за джинсы.', 'line', 0, null],
  ['Пока только посчитайте возврат за джинсы.', 'line', 0, null],
  ['Не надо возвращать деньги за джинсы.', 'line', 0, null],
  ['Отмените возврат за джинсы.', 'line', 0, null],
  ['Возврат не нужен.', 'all', -1, null],
  ['Мне не нравится цена джинсов.', 'line', 0, null],
  ['Верните 3000 за джинсы.', 'line', 0, null],
  ['Верните 12000 USD за джинсы.', 'line', 0, null],
  ['Верните деньги.', 'all', -1, null],
  ['Верните за джинсы и рубашку.', 'line', 0, null],
  ['Верните оплату за джинсы.', 'all', -1, null],
  ['Верните оплату за джинсы.', 'line', 1, null],
  ['Верните оплату за джинсы.', 'line', 99, null],
]) test(`переписка о возврате: ${text} [${kind}/${index}]`, async () => {
  const s = refundFixture(text);
  const offer = await prepareChatRefund(s, plan(kind, index));
  assert.equal(offer?.total ?? null, expected);
  assert.equal(s.refund, null); assert.equal(s.refundUncertain, false);
  assert.equal(s.order.estimate.total, 14500);
});

test('после оплаты возврат доступен прямо из ручной переписки, новая реплика отзывает предложение', async () => {
  const s = refundFixture('Здравствуйте');
  const deps = { analyzeRefundChat: target => prepareChatRefund(target, async context => ({ kind: 'line', lineIndex: 0, evidence: context.latest.id })) };
  await converse(s, { text: 'Верните оплату за джинсы' }, deps);
  assert.equal(s.refundOffer.total, 12000);
  assert.equal(snapshot(s).order.afterPayment.at(-1).text, 'Верните оплату за джинсы');
  await converse(s, { text: 'Не надо возвращать деньги за джинсы' }, deps);
  assert.equal(s.refundOffer, null);
  assert.equal(s.refund, null);
});

test('возврат изделия включает связанные услуги', async () => {
  const order = scenarios.find(order => order.key === 'old-estimate');
  const s = refundFixture('Верните оплату за жакет.', { estimate: structuredClone(order.estimate) });
  const offer = await prepareChatRefund(s, plan());
  assert.equal(offer.total, 15000);
  assert.deepEqual(offer.items.map(item => item.label), ['Пошив жакета', 'Подкладка']);
});

test('неоплаченный заказ и чужая реплика не разрешают возврат', async () => {
  const s = refundFixture('Верните оплату за джинсы');
  s.payment.status = 'pending';
  await assert.rejects(prepareChatRefund(s, () => assert.fail('модель не вызывается')), /оплату/);
  s.payment.status = 'succeeded';
  assert.equal(await prepareChatRefund(s, plan('line', 0, 1)), null);
});

test('подтверждение вызывает MCP с суммой из сметы, затем статус сверяется по ID', async () => {
  const s = refundFixture('Верните всю оплату за весь заказ.');
  await prepareChatRefund(s, plan('all', -1));
  const calls = [];
  const payment = { id: s.payment.id, status: 'succeeded', amount: { value: '14500.00', currency: 'RUB' } };
  const refund = { id: 'refund-test', payment_id: payment.id, status: 'pending', amount: payment.amount };
  const tools = async (name, args) => {
    calls.push(name);
    if (name === 'get_payment') return payment;
    if (name === 'get_refunds') return { items: [] };
    if (name === 'get_refund') return { ...refund, status: 'succeeded' };
    assert.equal(name, 'create_refund');
    assert.equal(args.payment_id, payment.id);
    assert.equal(args.amount.value, '14500.00');
    assert.equal(args.receipt.items.reduce((sum, row) => sum + Number(row.amount.value) * row.quantity, 0), 14500);
    return refund;
  };
  const noModel = () => assert.fail('повторная модель не нужна');
  await assert.rejects(runAgent(s, { action: 'confirm_refund', confirmationId: 'stale' }, noModel, tools), /последнюю реплику/);
  assert.equal(calls.length, 0);
  await runAgent(s, { action: 'confirm_refund', confirmationId: s.refundOffer.confirmationId, amount: 1 }, noModel, tools);
  assert.equal(s.refund.status, 'pending');
  await runAgent(s, { action: 'check_refund' }, noModel, tools);
  assert.equal(s.refund.status, 'succeeded'); assert.equal(s.refund.total, 14500);
  await assert.rejects(runAgent(s, { action: 'confirm_refund' }, noModel, tools), /сверки/);
  assert.equal(calls.filter(name => name === 'create_refund').length, 1);
});

test('предыдущий возврат и подмена состава запрещают новое создание', async () => {
  for (const tampered of [false, true]) {
    const s = refundFixture('Верните за джинсы.');
    await prepareChatRefund(s, plan());
    if (tampered) s.refundOffer.items[0].total = 1;
    await assert.rejects(runAgent(s, { action: 'confirm_refund', confirmationId: s.refundOffer.confirmationId }, () => assert.fail(), async name => {
      if (name === 'get_payment') return { id: s.payment.id, status: 'succeeded', amount: { value: '14500.00', currency: 'RUB' } };
      if (name === 'get_refunds') return { items: [{ id: 'earlier', payment_id: s.payment.id, status: 'succeeded' }] };
      assert.fail('create_refund не должен вызываться');
    }), /сверки|истор|возврат/);
    assert.equal(s.refund, null);
  }
});

test('сценарий юбки возвращает только срочность, когда клиент оставляет пошив', async () => {
  const order = scenarios.find(item => item.key === 'partial-refund');
  const session = newSession(order);
  session.payment = { id: 'paid-skirt-test', status: 'succeeded' };
  const id = session.afterPayment.at(-1).id;
  const extract = plan('line', 1, id);
  const offer = await prepareChatRefund(session, extract);
  assert.equal(offer?.total, 1500);
  assert.deepEqual(offer.items.map(item => item.label), ['Срочность']);
  assert.equal(await prepareChatRefund(session, plan('line', 0, id)), null);
  session.afterPayment = [{ id, author: 'Клиент', text: 'Верните деньги за юбку и срочность.' }];
  assert.equal(await prepareChatRefund(session, extract), null);
});
