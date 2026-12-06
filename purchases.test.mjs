import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { receiptReference, receiptOrder, findReceipt, purchaseHistory, readPages } from './purchases.mjs';
import { prepareChatRefund } from './refund-chat.mjs';
import { newSession, runAgent } from './agent.mjs';
import { openOperationStore } from './operations.mjs';
const payment = { id: 'payment-1', status: 'succeeded', amount: { value: '10000.00', currency: 'RUB' } };
const receipt = { id: 'receipt-1', payment_id: payment.id, type: 'payment', status: 'succeeded', fiscal_document_number: '123456', tax_system_code: 1,
  items: [{ description: 'Пошив брюк', amount: { value: '8000.00', currency: 'RUB' }, quantity: 1, vat_code: 1, measure: 'piece', payment_mode: 'full_payment', payment_subject: 'service' },
    { description: 'Пошив рубашки', amount: { value: '2000.00', currency: 'RUB' }, quantity: 1, vat_code: 1, measure: 'piece', payment_mode: 'full_payment', payment_subject: 'service' }] };
const decision = index => async context => ({ kind: 'line', lineIndex: index, evidence: context.latest.id });

test('номер и полный ID чека извлекаются, два разных чека не выбираются наугад', () => {
  assert.equal(receiptReference('Верните за рубашку по чеку №123456'), '123456');
  assert.equal(receiptReference('Чек ra-1234-5678: верните всю оплату'), 'ra-1234-5678');
  assert.equal(receiptReference('Верните оплату за рубашку'), null);
  assert.throws(() => receiptReference('Чек 1234 и чек 5678'), /один чек/);
});

test('поиск чека проходит страницы, отвергает дубли номера и чек возврата', async () => {
  const call = async (_name, args) => ({ items: args.cursor ? [receipt] : [], ...(!args.cursor && { next_cursor: 'next' }) });
  assert.equal((await findReceipt(call, '123456')).id, receipt.id);
  await assert.rejects(findReceipt(async () => ({ items: [receipt, { ...receipt, id: 'second' }] }), '123456'), /неоднозначен/);
  await assert.rejects(findReceipt(async () => ({ items: [{ ...receipt, type: 'refund' }] }), receipt.id), /исходный/);
  await assert.rejects(findReceipt(call, 'missing'), /не найден/);
  await assert.rejects(readPages(async () => ({ items: [], next_cursor: 'same' }), 'get_receipts'), /всю историю/);
});

test('суммы и привязка покупки проверяются, личные данные не копируются', () => {
  const order = receiptOrder({ ...receipt, customer: { email: 'secret@example.com' } }, payment);
  assert.equal(order.estimate.total, 10000);
  assert.doesNotMatch(JSON.stringify(order), /secret@example/);
  for (const bad of [{ ...payment, status: 'pending' }, { ...payment, id: 'other' }, { ...payment, amount: { value: '9999.00', currency: 'RUB' } }]) assert.throws(() => receiptOrder(receipt, bad));
});

for (const [text, index, total] of [['Верните за рубашку по чеку №123456', 1, 2000], ['Верните оплату за позицию 2 по чеку №123456', 1, 2000], ['Верните за брюки по чеку receipt-1', 0, 8000]]) {
  test('позиция чека: ' + text, async () => {
    const s = newSession(receiptOrder(receipt, payment)); s.payment = payment;
    s.afterPayment = [{ id: 1, author: 'Клиент', text }];
    assert.equal((await prepareChatRefund(s, decision(index))).total, total);
    const calls = [];
    const tools = async (name, args) => {
      calls.push(name);
      if (name === 'get_payment') return payment;
      if (name === 'get_refunds') return { items: [] };
      assert.equal(name, 'create_refund'); assert.equal(args.amount.value, total.toFixed(2));
      assert.equal(args.receipt.items.length, 1);
      assert.equal(args.receipt.items[0].description, receipt.items[index].description);
      return { id: 'refund', payment_id: payment.id, status: 'succeeded', amount: args.amount };
    };
    await runAgent(s, { action: 'confirm_refund', confirmationId: s.refundOffer.confirmationId }, null, tools);
    assert.equal(s.refund.total, total);
    assert.deepEqual(calls, ['get_payment', 'get_refunds', 'create_refund']);
  });
}

test('история содержит подтверждённый возврат, ожидание отдельно, контактов клиента нет', async () => {
  const call = async name => name === 'get_payments' ? { items: [{ ...payment, customer: { email: 'private@example.com' } }], next_cursor: 'next' } : name === 'get_receipts' ? { items: [receipt] } : { items: [
    { id: 'returned', payment_id: payment.id, status: 'succeeded', amount: { value: '2000.00', currency: 'RUB' } },
    { id: 'pending', payment_id: payment.id, status: 'pending', amount: { value: '500.00', currency: 'RUB' } }] };
  const result = await purchaseHistory(call);
  assert.equal(result.purchases[0].returned, 2000); assert.equal(result.purchases[0].net, 8000);
  assert.equal(result.purchases[0].refunds[1].status, 'pending'); assert.equal(result.nextCursor, 'next');
  assert.doesNotMatch(JSON.stringify(result), /private@example/);
});

test('единый платёж защищён от одновременного возврата из заказа и чека', t => {
  const dir = mkdtempSync(join(tmpdir(), 'purchases-')); const store = openOperationStore(join(dir, 'state.sqlite'));
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }); });
  const a = newSession(receiptOrder(receipt, payment)); a.payment = payment; a.refundUncertain = true; store.save(a);
  const b = newSession({ ...a.order, id: 'original-order' }); b.payment = payment; b.refundUncertain = true;
  assert.throws(() => store.save(b), /уже выполняется возврат/);
});
