import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession, order, runAgent } from './agent.mjs';

const version = order.estimate.version;
const decide = action => async () => ({ action, message: 'Уточните, чья ткань.' });
const link = 'https://yoomoney.ru/checkout/payments/v2/contract?orderId=test';
const payment = {
  id: 'test',
  amount: { value: '20000.00', currency: 'RUB' },
  status: 'pending',
  confirmation_url: link,
};

test('условная договорённость не создаёт платёж даже при ошибке модели', async () => {
  const never = () => assert.fail('MCP вызван до подтверждения сметы');
  const state = await runAgent(newSession(), { action: 'analyze' }, decide('prepare_payment'), never);
  assert.equal(state.confirmed, false);
  assert.equal(state.payment, null);
  await assert.rejects(runAgent(newSession(), { action: 'confirm', version: version - 1 }, decide('prepare_payment'), never), /обновилась/);
});

test('сервер берёт сумму из сметы и повторно использует существующую ссылку', async () => {
  const session = newSession();
  let calls = 0;
  const mcp = async (tool, args) => {
    calls++;
    assert.equal(tool, 'create_payment');
    assert.deepEqual(args.amount, payment.amount);
    assert.deepEqual(args.receipt.items[0].amount, payment.amount);
    return payment;
  };
  const request = { action: 'confirm', version, total: 1 };
  await runAgent(session, request, decide('prepare_payment'), mcp);
  const state = await runAgent(session, request, decide('prepare_payment'), mcp);
  assert.equal(calls, 1);
  assert.equal(state.payment.link, link);
});

test('при неизвестном результате повторное создание платежа остановлено', async () => {
  const session = newSession();
  const request = { action: 'confirm', version };
  await assert.rejects(runAgent(session, request, decide('prepare_payment'), async () => {
    throw new Error('Потеряно соединение');
  }), /соединение/);
  const state = await runAgent(session, request, decide('prepare_payment'), () => assert.fail('Создан повторный платёж'));
  assert.equal(state.uncertain, true);
});

test('оплата подтверждается ответом ЮKassa по идентификатору и сумме', async () => {
  const session = newSession();
  await runAgent(session, { action: 'confirm', version }, decide('prepare_payment'), async () => payment);
  const check = { action: 'check' };
  const wrong = { ...payment, id: 'unrelated', status: 'succeeded' };
  await assert.rejects(runAgent(session, check, decide('check_payment'), async () => wrong), /неожиданные данные/);
  assert.equal(session.payment.status, 'pending');

  const result = await runAgent(session, check, decide('check_payment'), async (tool, args) => {
    assert.equal(tool, 'get_payment');
    assert.deepEqual(args, { id: payment.id });
    return { ...payment, status: 'succeeded' };
  });

  assert.equal(result.payment.status, 'succeeded');
  assert.equal(result.payment.call, 'get_payment');
});
