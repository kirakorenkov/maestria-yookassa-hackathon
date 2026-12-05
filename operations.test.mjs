import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { newSession, runAgent, snapshot } from './agent.mjs';
import { openOperationStore } from './operations.mjs';
import { summarizeOrders } from './refund.mjs';
import { scenarios } from './scenarios.mjs';

const order = scenarios.find(({ key }) => key === 'partial-refund');
const amount = { value: '9500.00', currency: 'RUB' };
const payment = { id: 'm076-payment', amount, status: 'pending', confirmation_url: 'https://yookassa.ru/test' };
const refund = { id: 'm076-refund', payment_id: payment.id, amount: { value: '1500.00', currency: 'RUB' }, status: 'pending' };
const noTool = () => assert.fail('Вызов инструмента не разрешён');
const noModel = () => assert.fail('На этом шаге модель не нужна');
const decide = async () => ({ kind: 'agreement', evidence: order.chat.at(-1).id });
const decideRefund = async () => ({ kind: 'remove_rush', evidence: order.afterPayment.at(-1).id });
const confirm = { action: 'confirm', version: order.estimate.version };

function database(t) {
  const dir = mkdtempSync(join(tmpdir(), 'maestria-operations-'));
  const stores = new Set();
  t.after(() => {
    for (const store of stores) store.close();
    rmSync(dir, { recursive: true });
  });
  return {
    open() {
      const store = openOperationStore(join(dir, 'operations.sqlite'));
      stores.add(store);
      return store;
    },
    close(store) {
      stores.delete(store);
      store.close();
    },
  };
}

async function analyzed(store, scenario = order) {
  const session = newSession(scenario);
  await runAgent(session, { action: 'analyze' }, decide, noTool, store);
  return session;
}

async function paid(store) {
  const session = await analyzed(store);
  await runAgent(session, confirm, noModel, async name => {
    assert.equal(name, 'create_payment');
    return payment;
  }, store);
  await runAgent(session, { action: 'check' }, noModel, async name => {
    assert.equal(name, 'get_payment');
    return { ...payment, status: 'succeeded' };
  }, store);
  return session;
}

async function beginRefund(session, store, createReply) {
  await runAgent(session, { action: 'prepare_refund' }, decideRefund, noTool, store);
  return runAgent(session, { action: 'confirm_refund' }, noModel, async (name, args) => {
    if (name === 'get_payment') return { ...payment, status: 'succeeded' };
    if (name === 'get_refunds') return { items: [] };
    assert.equal(name, 'create_refund');
    assert.equal(args.payment_id, payment.id);
    assert.deepEqual(args.amount, refund.amount);
    return createReply();
  }, store);
}

test('задержанный create_payment выполняется один раз для двух подключений к хранилищу', async t => {
  const db = database(t);
  const firstStore = db.open();
  const secondStore = db.open();
  const firstSession = await analyzed(firstStore);
  const secondSession = await analyzed(secondStore);
  const entered = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const first = runAgent(firstSession, confirm, noModel, (name) => {
    assert.equal(name, 'create_payment');
    entered.resolve();
    return reply.promise;
  }, firstStore);
  await entered.promise;
  try {
    const duplicate = await runAgent(secondSession, confirm, noModel, noTool, secondStore);
    assert.equal(duplicate.uncertain, true);
    assert.equal(duplicate.canRestart, false);
  } finally {
    reply.resolve(payment);
    assert.equal((await first).payment.id, payment.id);
  }
  secondStore.restore(secondSession);
  assert.equal(snapshot(secondSession).payment.link, payment.confirmation_url);
});

test('перезапуск сохраняет блокировку после неопределённого создания без ID', async t => {
  const db = database(t);
  const firstStore = db.open();
  const session = await analyzed(firstStore);
  await assert.rejects(runAgent(session, confirm, noModel, async () => { throw new Error('timeout'); }, firstStore), /timeout/);
  db.close(firstStore);
  const nextStore = db.open();
  const restored = await analyzed(nextStore);
  const result = await runAgent(restored, confirm, noModel, noTool, nextStore);
  assert.equal(result.uncertain, true);
  assert.equal(result.payment, null);
  assert.equal(summarizeOrders([restored]).paid, 0);
  await assert.rejects(runAgent(restored, { action: 'reset' }, noModel, noTool, nextStore), /проверьте/);
});

test('известный ID платежа можно сверить после перезапуска, подтверждённый итог переживает сброс', async t => {
  const db = database(t);
  const firstStore = db.open();
  const session = await analyzed(firstStore);
  await assert.rejects(runAgent(session, confirm, noModel,
    async () => ({ ...payment, confirmation_url: 'https://example.com/fixture' }), firstStore), /ожидаемую ссылку/);
  db.close(firstStore);
  const nextStore = db.open();
  const restored = newSession(order);
  nextStore.restore(restored);
  assert.equal(snapshot(restored).canCheckPayment, true);
  assert.equal(summarizeOrders([restored]).paid, 0);
  const checked = await runAgent(restored, { action: 'check' }, noModel, async (name, args) => {
    assert.equal(name, 'get_payment');
    assert.equal(args.id, payment.id);
    return { id: payment.id, status: 'succeeded', amount };
  }, nextStore);
  assert.equal(checked.uncertain, false);
  assert.equal(checked.payment.status, 'succeeded');
  const reset = await runAgent(restored, { action: 'reset' }, noModel, noTool, nextStore);
  assert.equal(reset.payment.id, payment.id);
  assert.equal(summarizeOrders([restored]).paid, 9500);
});

test('неизвестный возврат блокирует повтор после перезапуска', async t => {
  const db = database(t);
  const firstStore = db.open();
  const session = await paid(firstStore);
  await assert.rejects(beginRefund(session, firstStore, () => { throw new Error('timeout'); }), /timeout/);
  db.close(firstStore);
  const nextStore = db.open();
  const restored = newSession(order);
  nextStore.restore(restored);
  assert.equal(restored.refundUncertain, true);
  assert.equal(summarizeOrders([restored]).net, 9500);
  await assert.rejects(runAgent(restored, { action: 'confirm_refund' }, noModel, noTool, nextStore), /сверки/);
});

test('два подтверждения возврата по одной смете выполняют один create_refund', async t => {
  const db = database(t);
  const firstStore = db.open();
  const secondStore = db.open();
  const first = await paid(firstStore);
  const second = newSession(order);
  const bothReadHistory = Promise.withResolvers();
  let historyRequests = 0;
  let creations = 0;
  const tool = async (name) => {
    if (name === 'get_payment') return { ...payment, status: 'succeeded' };
    if (name === 'get_refunds') {
      if (++historyRequests === 2) bothReadHistory.resolve();
      await bothReadHistory.promise;
      return { items: [] };
    }
    assert.equal(name, 'create_refund');
    creations++;
    return refund;
  };
  await runAgent(first, { action: 'prepare_refund' }, decideRefund, noTool, firstStore);
  await runAgent(second, { action: 'prepare_refund' }, decideRefund, noTool, secondStore);
  const results = await Promise.allSettled([
    runAgent(first, { action: 'confirm_refund' }, noModel, tool, firstStore),
    runAgent(second, { action: 'confirm_refund' }, noModel, tool, secondStore),
  ]);
  assert.equal(creations, 1);
  assert.equal(results.filter(result => result.status === 'fulfilled').length, 1);
  assert.match(results.find(result => result.status === 'rejected').reason.message, /изменилось/);
  secondStore.restore(second);
  assert.equal(second.refund.id, refund.id);
  assert.equal(second.refund.status, 'pending');
  assert.equal(summarizeOrders([second]).refunded, 0);
});

test('проверка уже подтверждённой оплаты не затирает ID ответа на возврат', async t => {
  const db = database(t);
  const firstStore = db.open();
  const secondStore = db.open();
  const session = await paid(firstStore);
  const entered = Promise.withResolvers();
  const reply = Promise.withResolvers();
  const creating = beginRefund(session, firstStore, () => {
    entered.resolve();
    return reply.promise;
  });
  await entered.promise;
  try {
    const another = newSession(order);
    const checked = await runAgent(another, { action: 'check' }, noModel, async name => {
      assert.equal(name, 'get_payment');
      return { ...payment, status: 'succeeded' };
    }, secondStore);
    assert.equal(checked.refundUncertain, true);
  } finally {
    reply.resolve(refund);
    assert.equal((await creating).refund.id, refund.id);
  }
});

test('новая версия сметы не снимает неопределённость прежней попытки', async t => {
  const db = database(t);
  const store = db.open();
  const session = await analyzed(store);
  await assert.rejects(runAgent(session, confirm, noModel, async () => { throw new Error('timeout'); }, store), /timeout/);
  const revised = { ...order, estimate: { ...order.estimate, version: order.estimate.version + 1, total: 9800 } };
  const afterChange = await analyzed(store, revised);
  assert.equal(snapshot(afterChange).operationConflict, true);
  await assert.rejects(runAgent(afterChange, { action: 'confirm', version: revised.estimate.version }, noModel, noTool, store),
    /прежней смете/);
  assert.equal(summarizeOrders([afterChange]).paid, 0);
});

test('при новой смете сверка использует сохранённую сумму и оставляет оплату в сводке', async t => {
  const db = database(t);
  const store = db.open();
  const session = await analyzed(store);
  await runAgent(session, confirm, noModel, async () => payment, store);
  const revised = { ...order, estimate: { ...order.estimate, version: order.estimate.version + 1, total: 9800 } };
  const afterChange = newSession(revised);
  const checked = await runAgent(afterChange, { action: 'check' }, noModel, async (name, args) => {
    assert.equal(name, 'get_payment');
    assert.equal(args.id, payment.id);
    return { ...payment, status: 'succeeded' };
  }, store);
  assert.equal(checked.operationConflict, true);
  assert.equal(checked.operationEstimate.total, 9500);
  assert.equal(summarizeOrders([afterChange]).paid, 9500);
  await assert.rejects(runAgent(afterChange, { action: 'confirm', version: revised.estimate.version }, noModel, noTool, store),
    /прежней смете/);
});

test('подтверждённая отмена по прежней смете сразу освобождает текущую версию', async t => {
  const db = database(t);
  const store = db.open();
  const session = await analyzed(store);
  await runAgent(session, confirm, noModel, async () => payment, store);
  const revised = { ...order, estimate: { ...order.estimate, version: order.estimate.version + 1, total: 9800 } };
  const afterChange = newSession(revised);
  const checked = await runAgent(afterChange, { action: 'check' }, noModel, async () => ({ ...payment, status: 'canceled' }), store);
  assert.equal(checked.operationConflict, false);
  assert.equal(checked.payment, null);
  assert.equal(checked.confirmed, false);
});

test('известный возврат сверяется по ID и учитывается только после succeeded', async t => {
  const db = database(t);
  const firstStore = db.open();
  const session = await paid(firstStore);
  await assert.rejects(beginRefund(session, firstStore, () => ({ ...refund, status: 'unexpected' })), /неожиданные данные/);
  db.close(firstStore);
  const nextStore = db.open();
  const restored = newSession(order);
  nextStore.restore(restored);
  assert.equal(snapshot(restored).canCheckRefund, true);
  const check = (status) => runAgent(restored, { action: 'check_refund' }, noModel, async (name, args) => {
    assert.equal(name, 'get_refund');
    assert.equal(args.id, refund.id);
    return { ...refund, status };
  }, nextStore);
  await check('pending');
  assert.equal(summarizeOrders([restored]).refunded, 0);
  await check('succeeded');
  assert.equal(summarizeOrders([restored]).net, 8000);
  db.close(nextStore);
  const finalStore = db.open();
  const reopened = newSession(order);
  finalStore.restore(reopened);
  assert.equal(summarizeOrders([reopened]).net, 8000);
});
