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

test('после возврата карточка показывает просьбу клиента вместо согласия на оплату', () => {
  const state = {
    order: skirt,
    payment: { status: 'succeeded' },
    refund: { status: 'succeeded', total: 1500 },
    last: { reason: 'agreed', evidenceId: 2 },
    journal: [{ tool: 'Qwen', result: 'refund_rush', evidenceId: 3 }, { tool: 'get_refund', result: 'succeeded' }],
  };
  assert.equal(orderFacts(state).evidenceId, 3);
});
