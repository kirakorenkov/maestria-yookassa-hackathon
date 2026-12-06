import test from 'node:test';
import assert from 'node:assert/strict';
import { newSession } from './agent.mjs';
import { scenarios } from './scenarios.mjs';
import { converse } from './conversation.mjs';
import { prepareChatRefund } from './refund-chat.mjs';
import { receiptOrder, receiptReference, validateReceiptReferences } from './purchases.mjs';
import { refundRequestContext, carryRefundContinuation } from './refund-context.mjs';

const payment = { id: 'paid-jeans', status: 'succeeded', amount: { value: '2000.00', currency: 'RUB' } };
const receipt = { id: 'ra-32a6f094-0002-0050-ead8-da1eb1053086', fiscal_document_number: '3433059200', type: 'payment', status: 'succeeded', payment_id: payment.id,
  items: [{ description: 'Пошив: джинсы', quantity: 1, amount: payment.amount }] };
const receiptText = `Чек №${receipt.fiscal_document_number} · ${receipt.id}`;
const paid = () => { const s = newSession(receiptOrder(receipt, payment)); s.payment = payment; return s; };
const model = async context => ({ kind: 'line', lineIndex: 0, evidence: context.latest.id });
const deps = { analyzeRefundChat: s => prepareChatRefund(s, model) };

for (const request of ['Возрат джинс', 'Возврат джинс', 'Хочу возврат', 'Верните оплату за джинсы']) {
  test(`раздельные сообщения: ${request} → Джинсы → полный чек`, async () => {
    const s = paid();
    await converse(s, { text: request }, deps);
    await converse(s, { text: 'Джинсы' }, deps);
    await converse(s, { text: receiptText }, deps);
    assert.equal(s.refundOffer?.total, 2000);
    assert.equal(s.refundOffer.paymentId, payment.id);
    assert.deepEqual(s.refundOffer.evidenceIds, [1,2,3]);
    assert.equal(s.afterPayment[0].text, request); // Оригинал переписки не переписывается.
    assert.match(refundRequestContext(s).latest.text, /возврат|Верните/iu);
    assert.doesNotMatch(refundRequestContext(s).latest.text, /3433059200|ra-/u);
    assert.equal(s.refund, null);
  });
}

test('переход из обычного заказа к чеку переносит только текущую просьбу и уточнения', async () => {
  const old = newSession(scenarios[0]);
  await converse(old, { text: 'Прошлая посторонняя тема' }, {});
  await converse(old, { text: 'Возрат джинс' }, {});
  await converse(old, { text: 'Джинсы' }, {});
  const s = paid();
  carryRefundContinuation(old, s);
  await converse(s, { text: receiptText }, deps);
  assert.deepEqual(s.afterPayment.map(line => line.text), ['Возрат джинс', 'Джинсы', receiptText]);
  assert.equal(s.refundOffer.total, 2000);
  assert.equal(new Set(s.afterPayment.map(line => line.id)).size, 3);
  assert.equal(s.afterPayment[0].sourceOrderId, old.order.id);
});

for (const interruption of ['Не надо возвращать деньги', 'Возрат не нужен', 'Если успеете, возврат не нужен', 'Можно ли вернуть джинсы?', 'Сколько вернут за джинсы?', 'Спасибо, потом обсудим', 'Давайте добавим рубашку']) {
  test(`старый возврат не возобновляется после «${interruption}»`, async () => {
    const s = paid();
    await converse(s, { text: 'Возрат джинс' }, deps);
    await converse(s, { text: interruption }, deps);
    await converse(s, { text: receiptText }, deps);
    assert.equal(s.refundOffer, null);
    assert.equal(s.refund, null);
  });
}

test('новая самостоятельная просьба после отмены допустима', async () => {
  const s = paid();
  for (const text of ['Возрат джинс', 'Не надо возвращать деньги', 'Верните за джинсы']) await converse(s, { text }, deps);
  assert.equal(s.refundOffer.total, 2000);
  assert.deepEqual(s.refundOffer.evidenceIds, [3]);
});

test('сообщение мастера прерывает незавершённую цепочку', async () => {
  const s = paid();
  await converse(s, { text: 'Возрат джинс' }, deps);
  await converse(s, { author:'Мастер', text:'Условия изменились, обсудим позже' }, deps);
  await converse(s, { text: receiptText }, deps);
  assert.equal(s.refundOffer, null);
});

test('пустой контекст и только чек не создают просьбу о возврате', async () => {
  const s = paid(); await converse(s, { text: receiptText }, deps);
  assert.equal(s.refundOffer, null);
});

test('копирование номера и полного ID одной покупки допустимо, несовпадение блокируется', () => {
  assert.equal(receiptReference(receiptText), receipt.id);
  validateReceiptReferences(receipt, receiptText);
  assert.throws(() => validateReceiptReferences(receipt, receiptText.replace('3433059200','123456')), /разным чекам/);
  assert.throws(() => receiptReference('Чек 12345 и чек 56789'), /один чек/);
});

test('при смене выбранной покупки просьба по прежнему чеку не переносится', () => {
  const a=paid(), b=paid(); b.order={...b.order,purchaseReceipt:{...b.order.purchaseReceipt,paymentId:'different'}};
  a.afterPayment=[{id:1,author:'Клиент',text:'Верните за джинсы'}];
  carryRefundContinuation(a,b);
  assert.equal(b.afterPayment.length,0);
});

test('другая вещь не подменяется единственной строкой чека', async () => {
  const s=paid();
  for (const text of ['Возрат рубашки',receiptText]) await converse(s,{text},deps);
  assert.equal(s.refundOffer,null);
});
