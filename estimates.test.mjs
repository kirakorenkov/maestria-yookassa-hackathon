import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { newSession, runAgent } from './agent.mjs';
import { createEstimateOffer, revisedOrder, suitProduct } from './estimates.mjs';
import { openOperationStore } from './operations.mjs';
import { scenarios } from './scenarios.mjs';

const base = scenarios.find(order => order.key === 'partial-refund');
const noCall = () => assert.fail('На этом шаге нет вызова модели или MCP');
function database(t) {
  const dir = mkdtempSync(join(tmpdir(), 'maestria-estimates-'));
  const stores = [];
  t.after(() => { for (const store of stores) store.close(); rmSync(dir, { recursive: true }); });
  return () => {
    const store = openOperationStore(join(dir, 'operations.sqlite'));
    stores.push(store);
    return store;
  };
}

test('подтверждённое добавление тройки увеличивает смету, а замена на двойку пересчитывает разницу', t => {
  const store = database(t)();
  const session = newSession(base);
  session.estimateOffer = createEstimateOffer(session, 'suit_three');
  assert.equal(session.order.estimate.total, 9500, 'Предложение не меняет смету');
  const next = store.applyEstimate(session, session.estimateOffer.id);
  assert.equal(next.estimate.total, 34500);
  assert.equal(next.estimate.version, 3);
  assert.equal(base.estimate.total, 9500, 'Исходные сценарии не мутируют');
  const updated = newSession(next);
  updated.estimateOffer = createEstimateOffer(updated, 'suit_two');
  assert.equal(updated.estimateOffer.delta, -5000);
  const changed = store.applyEstimate(updated, updated.estimateOffer.id);
  assert.equal(changed.estimate.total, 29500);
  assert.equal(changed.estimate.version, 4);
  assert.equal(changed.estimate.items.filter(([label]) => label.includes('костюма')).length, 1);
  assert.throws(() => revisedOrder(changed, 'suit_two'), /уже включены/);
});

test('смета восстанавливается другим подключением и устаревшее предложение не применяется дважды', t => {
  const open = database(t);
  const first = open();
  const second = open();
  const a = newSession(base);
  const b = newSession(base);
  a.estimateOffer = createEstimateOffer(a, 'suit_three');
  b.estimateOffer = createEstimateOffer(b, 'suit_three');
  first.applyEstimate(a, a.estimateOffer.id);
  assert.equal(second.currentOrder(base).estimate.total, 34500);
  assert.throws(() => second.applyEstimate(b, b.estimateOffer.id), /уже изменилась/);
  assert.throws(() => first.applyEstimate(a, a.estimateOffer.id), /уже изменилась/);
  assert.equal(open().currentOrder(base).estimate.version, 3);
});

test('подмена предложения и попытка менять смету с платежом блокируются', t => {
  const store = database(t)();
  const session = newSession(base);
  session.estimateOffer = createEstimateOffer(session, 'suit_three');
  assert.throws(() => store.applyEstimate(session, 'forged-id'), /актуальное предложение/);
  for (const status of ['pending', 'succeeded', 'waiting_for_capture']) {
    session.payment = { id: 'test-payment', status };
    assert.throws(() => store.applyEstimate(session, session.estimateOffer.id), /уже есть платёж/);
  }
  session.payment = null;
  session.uncertain = true;
  assert.throws(() => store.applyEstimate(session, session.estimateOffer.id), /сверке/);
  assert.equal(store.currentOrder(base).estimate.total, 9500);
});

test('платёж в другой вкладке блокирует изменение, а новая смета блокирует старый платёж', t => {
  const open = database(t);
  const first = open();
  const second = open();
  const quote = newSession(base);
  quote.estimateOffer = createEstimateOffer(quote, 'suit_three');
  const paying = newSession(base);
  first.restore(paying);
  paying.uncertain = true;
  first.save(paying);
  assert.throws(() => second.applyEstimate(quote, quote.estimateOffer.id), /уже начата/);

  const another = { ...base, id: 'М-076-isolated' };
  const old = newSession(another);
  first.restore(old);
  const changing = newSession(another);
  changing.estimateOffer = createEstimateOffer(changing, 'suit_three');
  second.applyEstimate(changing, changing.estimateOffer.id);
  old.uncertain = true;
  assert.throws(() => first.save(old), /Смета изменилась/);
});

test('старое согласие сбрасывается и платёж получает сумму новой версии из сметы', async t => {
  const store = database(t)();
  const session = newSession(base);
  session.approvedVersion = 2;
  session.estimateOffer = createEstimateOffer(session, 'suit_three');
  const updated = newSession(store.applyEstimate(session, session.estimateOffer.id));
  assert.equal(updated.approvedVersion, null);
  await assert.rejects(runAgent(updated, { action: 'confirm', version: 2 }, noCall, noCall, store), /Смета обновилась/);
  await runAgent(updated, { action: 'analyze_message', text: 'Подтверждаю 34 500 ₽.' }, async lines => ({ kind: 'agreement', evidence: lines.at(-1).id }), noCall, store);
  assert.equal(updated.last.reason, 'agreed');
  let amount;
  await runAgent(updated, { action: 'confirm', version: 3 }, noCall, async (name, args) => {
    assert.equal(name, 'create_payment');
    amount = args.amount;
    return { id: 'test-new-estimate', status: 'pending', amount: args.amount, confirmation_url: 'https://yookassa.ru/test' };
  }, store);
  assert.deepEqual(amount, { value: '34500.00', currency: 'RUB' });
});

test('вариант выбирается из реплики или контекста, цена не берётся из пользовательского текста', () => {
  assert.equal(suitProduct('Сколько будет стоить пошив костюма тройка?'), 'suit_three');
  assert.equal(suitProduct('Тройка', [{ author: 'Клиент', text: 'Можно добавить костюм?' }]), 'suit_three');
  assert.equal(suitProduct('Костюм двойка за 1 ₽'), 'suit_two');
  assert.equal(revisedOrder(base, suitProduct('Костюм двойка за 1 ₽')).estimate.total, 29500);
  assert.equal(suitProduct('Добавить костюм'), null);
});
