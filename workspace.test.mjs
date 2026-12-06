import assert from 'node:assert/strict';
import test from 'node:test';
import { scenarios } from './scenarios.mjs';
import { orderFacts } from './public/workspace.js';

const jacket = scenarios.find(order => order.key === 'old-estimate');
const skirt = scenarios.find(order => order.key === 'partial-refund');

test('карточка жакета сопоставляет прежнюю и текущую цену до нового согласия', () => {
  const base = { order: jacket };
  assert.deepEqual(orderFacts(base), {
    evidenceId: 2,
    amounts: [['Клиент подтвердил', 12000], ['Текущая смета', 15000]],
  });
  assert.deepEqual(orderFacts({ ...base, last: { reason: 'agreed', evidenceId: 4 } }), {
    evidenceId: 4,
    amounts: [],
  });
});

test('карточка показывает расчёт возврата только для подтверждённого платежа', () => {
  const base = { order: skirt };
  assert.deepEqual(orderFacts(base).amounts, []);
  assert.deepEqual(orderFacts({ ...base, payment: { status: 'pending' } }).amounts, []);
  const paid = { ...base, payment: { status: 'succeeded' } };
  assert.deepEqual(orderFacts(paid).amounts, [
    ['Оплачено', 9500], ['К возврату', 1500], ['Останется за пошив', 8000],
  ]);
  assert.deepEqual(orderFacts({ ...paid, operationConflict: true }).amounts, []);
  assert.deepEqual(orderFacts({ ...paid, refund: { status: 'succeeded', total: 1500 } }).amounts, [
    ['Оплачено', 9500], ['Возвращено', 1500], ['Оплачено за пошив', 8000],
  ]);
});

test('прежняя смета без реплики согласия не выдаётся за подтверждение клиента', () => {
  const order = { ...skirt, previousEstimate: { total: 9500 }, estimate: { ...skirt.estimate, total: 34500, version: 3 } };
  assert.deepEqual(orderFacts({ order }).amounts, [['Прежняя смета', 9500], ['Текущая смета', 34500]]);
});

test('оплата и возврат показаны отдельно: стоимость сохраняется, остаток меняется только после succeeded', async () => {
  const { paymentAmounts } = await import('./public/workspace.js');
  const order = { estimate: { total: 10000 } }, payment = { status: 'succeeded' };
  assert.deepEqual(paymentAmounts({order,payment}), [['Оплачено',10000],['Возвращено',0],['Осталось оплачено',10000]]);
  assert.deepEqual(paymentAmounts({order,payment,refund:{status:'pending',total:2000}}), [['Оплачено',10000],['Возвращено',0],['Осталось оплачено',10000]]);
  assert.deepEqual(paymentAmounts({order,payment,refund:{status:'succeeded',total:2000}}), [['Оплачено',10000],['Возвращено',2000],['Осталось оплачено',8000]]);
  assert.deepEqual(paymentAmounts({order,payment,refund:{status:'succeeded',total:10000}}), [['Оплачено',10000],['Возвращено',10000],['Осталось оплачено',0]]);
  assert.equal(order.estimate.total,10000);
  assert.deepEqual(paymentAmounts({order,payment,operationConflict:true}), []);
});
