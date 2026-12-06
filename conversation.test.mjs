import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { newSession } from './agent.mjs';
import { converse } from './conversation.mjs';
import { calculateEstimate } from './estimate-calculation.mjs';
import { openOperationStore } from './operations.mjs';
import { scenarios } from './scenarios.mjs';
const order = scenarios.find(item => item.key === 'no-reply');
function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), 'maestria-conversation-'));
  const store = openOperationStore(join(dir, 'state.sqlite'));
  t.after(() => { store.close(); rmSync(dir, { recursive: true }); });
  const session = newSession(structuredClone(order));
  const deps = { store, autoReply: true, classify: async () => ({ intent: 'new_item', productId: 'jacket', quantity: 1 }),
    decide: async () => ({ kind: 'none', evidence: 0 }),
    speak: async input => ({ reply: input.event === 'quote' ? 'Пошив пиджака — [[UNIT_PRICE]]. Подойдёт?' : 'Обсудим детали заказа.' }) };
  return { session, store, deps };
}
test('обсуждение пиджака и согласие в чате не рассчитывают и не применяют смету', async t => {
  const f = fixture(t);
  const reply = await converse(f.session, { text: 'Можно добавить пошив пиджака?' }, f.deps);
  assert.match(reply.text, /18\s000/);
  assert.equal(reply.offerId, undefined);
  assert.equal(f.session.estimateOffer, null);
  await converse(f.session, { text: 'Да, согласен' }, f.deps);
  assert.deepEqual(f.session.order.estimate, order.estimate);
  assert.equal(f.store.currentOrder(order).estimate.total, 1800);
  const draft = await calculateEstimate(f.session, async context => {
    assert.ok(context.history.some(line => line.text === 'Можно добавить пошив пиджака?'));
    return { items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] };
  });
  assert.equal(draft.total, 19800);
  assert.equal(f.session.order.estimate.total, 1800);
  const next = f.store.applyEstimate(f.session, draft.id);
  assert.equal(next.estimate.total, 19800);
  assert.equal(next.estimate.version, 2);
  assert.notEqual(newSession(next).last?.reason, 'agreed', 'Применение мастером не выдаётся за согласие клиента');
});
test('новая реплика отзывает устаревший расчёт без изменения сохранённой сметы', async t => {
  const f = fixture(t);
  const draft = await calculateEstimate(f.session, async () => ({ items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] }));
  await converse(f.session, { text: 'А если добавить сорочку?' }, f.deps);
  assert.equal(f.session.estimateOffer, null);
  assert.throws(() => f.store.applyEstimate(f.session, draft.id), /актуальное предложение/);
  assert.equal(f.session.order.estimate.total, 1800);
});
test('согласие с новым вопросом о сорочке не применяет цену пиджака и не падает', async t => {
  const f = fixture(t);
  await converse(f.session, { text: 'Добавить пиджак' }, f.deps);
  f.deps.classify = async () => ({ intent: 'payment', productId: 'jacket', quantity: 1 });
  let calls = 0;
  f.deps.speak = async input => {
    assert.equal(input.event, 'new_item');
    assert.equal(input.unpricedItem, 'сорочки');
    assert.equal(input.unconfirmedItem, 'Пошив пиджака');
    assert.equal(input.offer, null);
    assert.deepEqual(input.prices, {});
    assert.doesNotMatch(JSON.stringify(input.history), /18.?000|₽/);
    if (++calls === 1) return { reply: 'Пошив сорочки — 12 000 ₽.' };
    assert.match(input.correction, /не задана/);
    return { reply: 'Какой фасон сорочки хотите и ткань будет ваша?' };
  };
  const reply = await converse(f.session, { text: 'я согласен а если еще добавить пошив сорочки?' }, f.deps);
  assert.match(reply.text, /сорочки/);
  assert.equal(calls, 2);
  assert.equal(f.session.order.estimate.total, 1800);
  assert.equal(f.session.estimateOffer, null);
  assert.equal(f.session.payment, null);
});
test('ручное сообщение мастера не вызывает ИИ и не меняет смету', async t => {
  const f = fixture(t);
  f.deps.classify = f.deps.speak = () => assert.fail('Ручное сообщение не вызывает модель');
  const before = structuredClone(f.session.order.estimate);
  const reply = await converse(f.session, { text: 'Принесите ткань на примерку.', author: 'Мастер' }, f.deps);
  assert.equal(reply.source, 'human');
  assert.equal(f.session.chat.at(-1).author, 'Мастер');
  assert.equal(f.session.chat.at(-1).virtual, false);
  assert.deepEqual(f.session.order.estimate, before);
});
test('нельзя отправить системную роль или подтвердить смету сообщением мастера', async t => {
  const f = fixture(t);
  for (const author of ['system', 'developer', '', 1]) await assert.rejects(converse(f.session, { text: 'Тест', author }, f.deps), /Выберите автора/);
  await calculateEstimate(f.session, async () => ({ items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] }));
  await converse(f.session, { text: 'Да, согласен', author: 'Мастер' }, f.deps);
  assert.equal(f.session.estimateOffer, null);
  assert.equal(f.session.last.paymentApprovalBlocked, true);
  assert.equal(f.store.currentOrder(order).estimate.total, 1800);
});


test('по умолчанию клиент и мастер пишут вручную без единого вызова LLM', async t => {
  const f = fixture(t);
  const never = () => assert.fail('Автоответы выключены: LLM не вызывается');
  const deps = { classify: never, speak: never, decide: never };
  const before = f.session.chat.length;
  await converse(f.session, { text: 'Я согласен, а если ещё добавить сорочку?' }, deps);
  assert.equal(f.session.chat.length, before + 1);
  assert.equal(f.session.chat.at(-1).author, 'Клиент');
  await converse(f.session, { text: 'Сорочка будет стоить 6 000 ₽.', author: 'Мастер' }, deps);
  assert.equal(f.session.chat.length, before + 2);
  assert.equal(f.session.chat.at(-1).author, 'Мастер');
  assert.equal(f.session.order.estimate.total, 1800);
  assert.equal(f.session.estimateOffer, null);
});
