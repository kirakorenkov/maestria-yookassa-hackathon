import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession, runAgent } from './agent.mjs';
import { summarizeOrders } from './refund.mjs';
import { scenarios } from './scenarios.mjs';

const refundOrder = scenarios.find(order => order.key === 'partial-refund');
const paidPayment = { id: 'paid-order', status: 'succeeded', amount: { value: '9500.00', currency: 'RUB' } };
const refundReply = { id: 'refund-id', payment_id: paidPayment.id, status: 'pending', amount: { value: '1500.00', currency: 'RUB' } };
const noModel = () => assert.fail('На этом шаге не нужен запрос к модели');
const noMcp = () => assert.fail('На этом шаге недопустим вызов ЮKassa');
const suggest = (session, decide = async () => ({ kind: 'remove_rush', evidence: 3 })) =>
  runAgent(session, { action: 'prepare_refund' }, decide, noMcp);

function paidSession() {
  const session = newSession(refundOrder);
  session.payment = { id: paidPayment.id, status: 'succeeded' };
  session.approvedVersion = refundOrder.estimate.version;
  return session;
}

test('ожидание ответа даёт черновик с ценой без платёжного вызова', async () => {
  const session = newSession(scenarios.find(order => order.key === 'no-reply'));
  await runAgent(session, { action: 'analyze' }, async () => ({ kind: 'none', evidence: 0 }), noMcp);
  const state = await runAgent(session, { action: 'draft' }, noModel, noMcp);
  assert.match(state.draft, /1\s800/);
  assert.equal(state.payment, null);
  assert.equal(state.confirmed, false);
});

test('нельзя вернуть оплату до её проверки или без отдельного подтверждения', async () => {
  await assert.rejects(suggest(newSession(refundOrder)), /подтвердите оплату/);
  const session = paidSession();
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, noMcp), /Сначала получите/);
  const rejected = await suggest(session, async () => ({ kind: 'none', evidence: 0 }));
  assert.equal(rejected.refundOffer, null);
  const proposed = await suggest(session);
  assert.equal(proposed.refundOffer.total, 1500);
  assert.equal(proposed.refund, null);
});

test('подтверждённый возврат берёт сумму из сметы и учитывается в сводке только после сверки', async () => {
  const session = paidSession();
  await suggest(session);
  const calls = [];
  const state = await runAgent(session, { action: 'confirm_refund', total: 9999 }, noModel, async (tool, args) => {
    calls.push(tool);
    if (tool === 'get_payment') {
      assert.equal(args.id, paidPayment.id);
      return paidPayment;
    }
    assert.equal(args.payment_id, paidPayment.id);
    if (tool === 'get_refunds') return { items: [] };
    assert.deepEqual(args.amount, refundReply.amount);
    assert.deepEqual(args.receipt.items[0].amount, refundReply.amount);
    return refundReply;
  });
  assert.deepEqual(calls, ['get_payment', 'get_refunds', 'create_refund']);
  assert.equal(state.refund.status, 'pending');
  assert.equal(summarizeOrders([session]).refunded, 0);
  const checked = await runAgent(session, { action: 'check_refund' }, noModel, async (tool, args) => {
    assert.equal(tool, 'get_refund');
    assert.equal(args.id, refundReply.id);
    return { ...refundReply, status: 'succeeded' };
  });
  assert.equal(checked.refund.status, 'succeeded');
  assert.equal(summarizeOrders([session]).net, 8000);
});

test('существующий возврат не допускает повторную операцию', async () => {
  const session = paidSession();
  await suggest(session);
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, async tool => {
    if (tool === 'get_payment') return paidPayment;
    if (tool === 'get_refunds') return { items: [refundReply] };
    return noMcp();
  }), /есть возврат/);
  assert.equal(session.refund, null);
  assert.equal(session.refundUncertain, false);
});

test('неизвестный результат возврата блокирует повтор и сброс сценария', async () => {
  const session = paidSession();
  await suggest(session);
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, async tool => {
    if (tool === 'get_payment') return paidPayment;
    if (tool === 'get_refunds') return { items: [] };
    throw new Error('Потеряно соединение');
  }), /соединение/);
  assert.equal(session.refundUncertain, true);
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, noMcp), /сверки/);
  await assert.rejects(runAgent(session, { action: 'reset' }, noModel, noMcp), /Сначала проверьте/);
});

test('при сверке возврата проверяется исходный платёж', async () => {
  const session = paidSession();
  session.refund = { id: refundReply.id, status: 'pending', total: 1500 };
  await assert.rejects(runAgent(session, { action: 'check_refund' }, noModel, async () => ({
    ...refundReply, payment_id: 'other-payment', status: 'succeeded',
  })), /неожиданные данные/);
  assert.equal(summarizeOrders([session]).refunded, 0);
});
