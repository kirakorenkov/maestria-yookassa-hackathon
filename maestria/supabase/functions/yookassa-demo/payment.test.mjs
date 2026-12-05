import assert from 'node:assert/strict';
import test from 'node:test';
import { providerPayment, runPayment } from './payment.mjs';

const estimate = { id: 'agreed', number: 81, total: 15000 };
const result = {
  id: 'payment',
  status: 'pending',
  amount: { value: '15000.00', currency: 'RUB' },
  confirmation_url: 'https://yookassa.ru/checkout/example',
};

function setup(create) {
  let record;
  return {
    currentEstimate: async () => estimate,
    find: async () => record,
    reserve: async id => {
      if (record) return false;
      record = { agreed_estimate_id: id, payment_id: null };
      return true;
    },
    get: async () => result,
    create,
    remember: async id => { record.payment_id = id; },
  };
}

test('две вкладки создают одну ссылку по согласованной смете', async () => {
  let sent = 0;
  const io = setup(async args => {
    assert.deepEqual(args.amount, result.amount);
    sent++;
    return result;
  });
  const ids = await Promise.all([runPayment('create', estimate, io), runPayment('create', estimate, io)]);
  assert.equal(sent, 1);
  assert.ok(ids.some(payment => payment.status === 'pending'));
  assert.equal((await runPayment('create', estimate, io)).link, result.confirmation_url);
  assert.equal(sent, 1);
});

test('неизвестный результат блокирует повторную отправку', async () => {
  let sent = 0;
  const io = setup(async () => { sent++; throw new Error('Потерян ответ'); });
  await assert.rejects(runPayment('create', estimate, io), /Потерян ответ/);
  assert.equal((await runPayment('create', estimate, io)).status, 'review');
  assert.equal(sent, 1);
});

test('изменение сметы до вызова и неподходящие ответы блокируются', async () => {
  const io = setup(() => assert.fail('Изменённая смета не должна отправляться'));
  io.currentEstimate = async () => ({ ...estimate, id: 'new-version' });
  assert.equal((await runPayment('create', estimate, io)).status, 'review');
  assert.equal(providerPayment({ ...result, confirmation_url: 'https://yookassa.ru.other.net' }, estimate.total).link, null);
  assert.throws(() => providerPayment(result, 12000));
  assert.throws(() => providerPayment({ ...result, test: false }, estimate.total));
  assert.throws(() => providerPayment(result, estimate.total, 'other-id'));
});
