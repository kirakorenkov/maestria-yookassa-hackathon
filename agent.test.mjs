import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession, runAgent } from './agent.mjs';
import { order, scenarios } from './scenarios.mjs';
import { createCalculatedOffer, validateEstimateOffer } from './estimates.mjs';

const version = order.estimate.version;
const noTool = () => assert.fail('MCP вызван раньше времени');
const noModel = () => assert.fail('Для явного действия не нужна повторная оценка модели');
const decision = (kind = 'condition', evidence = 4) => async () => ({ kind, evidence });
const analyze = (session, decide = decision()) => runAgent(session, { action: 'analyze' }, decide, noTool);
const confirm = (session, callTool, estimateVersion = session.order.estimate.version) =>
  runAgent(session, { action: 'confirm', version: estimateVersion, total: 1 }, noModel, callTool);
const link = 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=test';
const payment = {
  id: 'test',
  amount: { value: '20000.00', currency: 'RUB' },
  status: 'pending',
  confirmation_url: link,
};

test('короткое согласие после серверного предложения новой сметы разрешает оплату именно её суммы', async () => {
  const s = newSession(scenarios[2]);
  s.estimateOffer = createCalculatedOffer(s, { items: [], unpriced: [{ name: 'джинсы', quantity: 1, unitPrice: 12000 }], removed: ['Подгонка брюк'] });
  const revised = newSession(validateEstimateOffer(s, s.estimateOffer.id));
  const evidence = revised.chat.at(-1).id + 1;
  revised.chat = [...revised.chat, { id: evidence, author: 'Клиент', text: 'Да, давайте' }];
  await analyze(revised, decision('agreement', evidence));
  assert.equal(revised.last.reason, 'agreed');
  await confirm(revised, async (tool, args) => {
    assert.equal(args.amount.value, '12000.00');
    return { ...payment, amount: args.amount };
  });
});

test('условие и сообщение мастера после новой сметы не считаются согласием на её оплату', async () => {
  for (const text of ['Да, если успеете', 'А можно ещё рубашку?', 'Сколько стоит?']) {
    const s = newSession(scenarios[2]);
    s.estimateOffer = createCalculatedOffer(s, { items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] });
    const revised = newSession(validateEstimateOffer(s, s.estimateOffer.id));
    const evidence = revised.chat.at(-1).id + 1;
    revised.chat = [...revised.chat, { id: evidence, author: 'Клиент', text }];
    await analyze(revised, decision('agreement', evidence));
    assert.equal(revised.last.paymentApprovalBlocked, true, text);
    await assert.rejects(confirm(revised, noTool), /согласием|Клиент должен подтвердить/);
  }
});

test('условная договорённость выделяет реплику и ждёт отдельного подтверждения', async () => {
  const session = newSession();
  await assert.rejects(confirm(session, noTool), /Сначала проверьте/);
  const state = await analyze(session);
  assert.equal(state.confirmed, false);
  assert.equal(state.payment, null);
  assert.equal(state.last.reason, 'condition');
  assert.equal(state.last.evidenceId, 4);
  await assert.rejects(confirm(session, noTool, version - 1), /обновилась/);
});

test('сервер замечает старую цену даже когда модель нашла согласие без условий', async () => {
  const session = newSession(scenarios[1]);
  const state = await analyze(session, decision('agreement', 2));
  assert.equal(state.last.reason, 'old_estimate');
  assert.equal(state.payment, null);
  await confirm(session, async (tool, args) => {
    assert.equal(tool, 'create_payment');
    assert.equal(args.amount.value, '15000.00');
    return { ...payment, amount: args.amount };
  });
  assert.equal(session.payment.status, 'pending');
});

test('сервер берёт сумму из сметы и повторно использует существующую ссылку', async () => {
  const session = newSession();
  await analyze(session);
  let calls = 0;
  const mcp = async (tool, args) => {
    calls++;
    assert.equal(tool, 'create_payment');
    assert.deepEqual(args.amount, payment.amount);
    assert.equal(args.receipt.items.reduce((sum, item) => sum + Number(item.amount.value) * item.quantity, 0), Number(payment.amount.value));
    return payment;
  };
  await confirm(session, mcp);
  const state = await confirm(session, mcp);
  assert.equal(calls, 1);
  assert.equal(state.payment.link, link);
});

test('платёж и чек используют позиции новой сметы, их цены и количества', async () => {
  const original = structuredClone(scenarios[2]);
  original.estimate = { version: 4, total: 24000, items: [['Пошив: джинсы × 2', 24000]],
    customItems: [{ name: 'джинсы', label: 'Пошив: джинсы × 2', quantity: 2, unitPrice: 12000 }] };
  const session = newSession(original);
  session.last = { reason: 'agreed', paymentApprovalBlocked: false };
  await confirm(session, async (tool, args) => {
    assert.equal(tool, 'create_payment');
    assert.equal(args.amount.value, '24000.00');
    assert.match(args.description, /смета 4/);
    assert.equal(args.receipt.items.length, 1);
    assert.equal(args.receipt.items[0].description, 'Пошив: джинсы × 2');
    assert.equal(args.receipt.items[0].amount.value, '12000.00');
    assert.equal(args.receipt.items[0].quantity, 2);
    return { ...payment, amount: args.amount };
  });
});

test('несовпадение строк сметы с итогом блокирует MCP до попытки создания', async () => {
  const original = structuredClone(scenarios[2]);
  original.estimate.total = 9999;
  const session = newSession(original);
  session.last = { reason: 'agreed', paymentApprovalBlocked: false };
  await assert.rejects(confirm(session, noTool), /сумму и позиции/);
  assert.equal(session.uncertain, false);
  assert.equal(session.paymentAttempt, null);
});

test('при неизвестном результате повторное создание платежа остановлено', async () => {
  const session = newSession();
  await analyze(session);
  await assert.rejects(confirm(session, async () => {
    throw new Error('Потеряно соединение');
  }), /соединение/);
  const state = await confirm(session, noTool);
  assert.equal(state.uncertain, true);
});

test('при параллельных нажатиях создаётся одна ссылка', async () => {
  const session = newSession();
  await analyze(session);
  let release;
  const first = confirm(session, () => new Promise(resolve => { release = resolve; }));
  await confirm(session, noTool);
  release(payment);
  assert.equal((await first).payment.id, payment.id);
});

test('оплата подтверждается ответом ЮKassa по идентификатору и сумме', async () => {
  const session = newSession();
  await analyze(session);
  await confirm(session, async () => payment);
  const check = { action: 'check' };
  const wrong = { ...payment, id: 'unrelated', status: 'succeeded' };
  await assert.rejects(runAgent(session, check, noModel, async () => wrong), /неожиданные данные/);
  assert.equal(session.payment.status, 'pending');

  const result = await runAgent(session, check, noModel, async (tool, args) => {
    assert.equal(tool, 'get_payment');
    assert.deepEqual(args, { id: payment.id });
    return { ...payment, status: 'succeeded' };
  });

  assert.equal(result.payment.status, 'succeeded');
  assert.equal(result.journal.at(-1).tool, 'get_payment');
});

test('новая ссылка выдаётся после отмены, а при ожидающем платеже используется старая', async () => {
  const session = newSession();
  const retry = { action: 'retry' };
  await analyze(session);
  await confirm(session, async () => payment);
  await assert.rejects(runAgent(session, retry, noModel, noTool), /после подтверждённой отмены/);
  await assert.rejects(runAgent(session, { action: 'reset' }, noModel, noTool), /Сначала проверьте/);
  await runAgent(session, { action: 'check' }, noModel, async () => ({ ...payment, status: 'canceled' }));
  const state = await runAgent(session, retry, noModel, async (tool, args) => {
    assert.equal(tool, 'create_payment');
    assert.deepEqual(args.amount, payment.amount);
    return { ...payment, id: 'new-attempt' };
  });
  assert.equal(state.payment.id, 'new-attempt');
  assert.equal(state.payment.status, 'pending');
});

test('после успешной оплаты проверяется только чек этого платежа', async () => {
  const session = newSession();
  await analyze(session);
  await confirm(session, async () => payment);
  const receipt = { action: 'receipt' };
  await assert.rejects(runAgent(session, receipt, noModel, noTool), /подтвердите оплату/);
  await runAgent(session, { action: 'check' }, noModel, async () => ({ ...payment, status: 'succeeded' }));
  const state = await runAgent(session, receipt, noModel, async (tool, args) => {
    assert.equal(tool, 'get_receipts');
    assert.equal(args.payment_id, payment.id);
    return { items: [
      { payment_id: 'unrelated', type: 'payment', status: 'canceled' },
      { payment_id: payment.id, type: 'payment', status: 'succeeded' },
    ] };
  });
  assert.equal(state.receipt.status, 'succeeded');
  assert.equal(state.journal.at(-1).tool, 'get_receipts');
  const restarted = await runAgent(session, { action: 'reset' }, noModel, noTool);
  assert.equal(restarted.payment, null);
  assert.equal(restarted.receipt, null);
  assert.deepEqual(restarted.journal, []);
});
