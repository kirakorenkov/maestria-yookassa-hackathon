import assert from 'node:assert/strict';
import test from 'node:test';
import { newSession, runAgent } from './agent.mjs';
import { summarizeOrders } from './refund.mjs';
import { scenarios } from './scenarios.mjs';

const refundOrder = scenarios.find(order => order.key === 'partial-refund');
const paidPayment = { id: 'paid-order', status: 'succeeded', amount: { value: '9500.00', currency: 'RUB' } };
const refundReply = { id: 'refund-id', payment_id: paidPayment.id, status: 'pending', amount: { value: '1500.00', currency: 'RUB' } };
const noModel = () => assert.fail('На этом шаге не нужен запрос к модели');
const noMcp = () => assert.fail('На этом шаге недопустим вызов ЮKassa');
const suggest = (session, decide = async () => ({ kind: 'remove_rush', evidence: 3 })) =>
  runAgent(session, { action: 'prepare_refund' }, decide, noMcp);

function paidSession() {
  const session = newSession(refundOrder);
  session.payment = { id: paidPayment.id, status: 'succeeded' };
  session.approvedVersion = refundOrder.estimate.version;
  return session;
}

test('новая реплика сама выбирает действие по оплаченному заказу', async () => {
  const question = 'Сколько сэкономлю без срочности?';
  const request = 'Отменяем срочность, верните доплату.';
  const decide = async (chat, purpose) => {
    assert.equal(purpose, 'refund');
    assert.ok(!chat.some(line => line.id === refundOrder.afterPayment[0].id), 'Прошлая просьба клиента не должна попадать в разбор новой');
    const last = chat.at(-1);
    return last.text === question ? { kind: 'none', evidence: 0 } : { kind: 'remove_rush', evidence: last.id };
  };
  const asked = await runAgent(paidSession(), { action: 'analyze_message', text: question }, decide, noMcp);
  const requested = await runAgent(paidSession(), { action: 'analyze_message', text: request, total: 9999 }, decide, noMcp);

  assert.equal(asked.order.afterPayment.at(-1).text, question);
  assert.equal(asked.last.reason, 'refund_review');
  assert.equal(asked.last.evidenceId, asked.order.afterPayment.at(-1).id);
  assert.equal(asked.refundOffer, null);
  assert.equal(requested.order.afterPayment.at(-1).text, request);
  assert.equal(requested.last.reason, 'refund_rush');
  assert.equal(requested.refundOffer.evidenceId, requested.order.afterPayment.at(-1).id);
  assert.equal(requested.refundOffer.total, 1500);
  assert.equal(requested.refund, null);
  assert.equal(refundOrder.afterPayment.length, 1);
});

test('новая реплика отзывает прежнее предложение и проверяет основание подтверждения', async () => {
  const session = paidSession();
  const request = { action: 'analyze_message', text: 'Юбку шьём, верните деньги только за срочность.' };
  const decide = async chat => ({ kind: 'remove_rush', evidence: chat.at(-1).id });
  const first = await runAgent(session, request, decide, noMcp);
  const second = await runAgent(session, request, decide, noMcp);
  const anotherSession = paidSession();
  anotherSession.payment.id = 'later-payment';
  const another = await runAgent(anotherSession, request, decide, noMcp);
  assert.equal(first.refundOffer.evidenceId, another.refundOffer.evidenceId);
  await assert.rejects(runAgent(anotherSession, { action: 'confirm_refund', confirmationId: first.refundOffer.confirmationId },
    noModel, noMcp), /последнюю реплику/);
  const scriptedSession = paidSession();
  await suggest(scriptedSession);
  await assert.rejects(runAgent(scriptedSession, { action: 'confirm_refund', confirmationId: first.refundOffer.confirmationId },
    noModel, noMcp), /последнюю реплику/);
  await assert.rejects(runAgent(session, { action: 'confirm_refund', confirmationId: first.refundOffer.confirmationId }, noModel, noMcp),
    /последнюю реплику/);
  const review = await runAgent(session, { action: 'analyze_message', text: 'Пока ничего не меняйте.' },
    async () => ({ kind: 'remove_rush', evidence: second.refundOffer.evidenceId }), noMcp);
  assert.equal(review.refundOffer, null);
  await assert.rejects(suggest(session, async () => { throw new Error('модель недоступна'); }), /модель недоступна/);
  await assert.rejects(runAgent(session, { action: 'confirm_refund', confirmationId: second.refundOffer.confirmationId }, noModel, noMcp),
    /Сначала получите/);
});

test('предложение возврата требует явной просьбы про доплату, даже если Qwen ошиблась', async () => {
  const messages = [
    'Сколько сэкономлю без срочности?',
    'Если к пятнице не получится, верните доплату за срочность.',
    'Передумали, отмените весь заказ и верните всю оплату.',
    'Не нужно вернуть доплату за срочность, оставьте всё как есть.',
  ];
  for (const text of messages) {
    const state = await runAgent(paidSession(), { action: 'analyze_message', text },
      async chat => ({ kind: 'remove_rush', evidence: chat.at(-1).id }), noMcp);
    assert.equal(state.refundOffer, null, text);
    assert.equal(state.last.evidenceId, state.order.afterPayment.at(-1).id);
  }
  const explicit = await runAgent(paidSession(), { action: 'analyze_message',
    text: 'Юбку шьём, срочность отменяем. Можно вернуть доплату?' },
  async chat => ({ kind: 'remove_rush', evidence: chat.at(-1).id }), noMcp);
  assert.equal(explicit.refundOffer?.total, 1500);
});

test('новое условное согласие проверяется в текущей смете и исчезает при сбросе', async () => {
  const session = newSession(scenarios.find(order => order.key === 'condition'));
  const text = 'Подходит, только если успеете к пятнице.';
  const state = await runAgent(session, { action: 'analyze_message', text }, async (chat, purpose) => {
    assert.equal(purpose, 'agreement');
    assert.equal(chat.at(-1).text, text);
    return { kind: 'condition', evidence: chat.at(-1).id };
  }, noMcp);
  assert.equal(state.last.reason, 'condition');
  assert.equal(state.last.evidenceId, state.order.chat.at(-1).id);
  assert.equal(state.confirmed, false);
  assert.equal(state.payment, null);
  await assert.rejects(runAgent(session, { action: 'confirm', version: state.order.estimate.version }, noModel, noMcp),
    /безусловным согласием/);
  const reset = await runAgent(session, { action: 'reset' }, noModel, noMcp);
  assert.notEqual(reset.order.chat.at(-1).text, text);
});

test('ожидание ответа даёт черновик с ценой без платёжного вызова', async () => {
  const session = newSession(scenarios.find(order => order.key === 'no-reply'));
  await runAgent(session, { action: 'analyze' }, async () => ({ kind: 'none', evidence: 0 }), noMcp);
  const state = await runAgent(session, { action: 'draft' }, noModel, noMcp);
  assert.match(state.draft, /1\s800/);
  assert.equal(state.payment, null);
  assert.equal(state.confirmed, false);
});

test('нельзя вернуть оплату до её проверки или без отдельного подтверждения', async () => {
  await assert.rejects(suggest(newSession(refundOrder)), /подтвердите оплату/);
  const session = paidSession();
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, noMcp), /Сначала получите/);
  const rejected = await suggest(session, async () => ({ kind: 'none', evidence: 0 }));
  assert.equal(rejected.refundOffer, null);
  const proposed = await suggest(session);
  assert.equal(proposed.refundOffer.total, 1500);
  assert.equal(proposed.refund, null);
});

test('подтверждённый возврат берёт сумму из сметы и учитывается в сводке только после сверки', async () => {
  const session = paidSession();
  const proposal = await runAgent(session, { action: 'analyze_message', text: 'Отменяем срочность, верните доплату.' },
    async chat => ({ kind: 'remove_rush', evidence: chat.at(-1).id }), noMcp);
  const calls = [];
  const state = await runAgent(session, { action: 'confirm_refund', confirmationId: proposal.refundOffer.confirmationId, total: 9999 }, noModel, async (tool, args) => {
    calls.push(tool);
    if (tool === 'get_payment') {
      assert.equal(args.id, paidPayment.id);
      return paidPayment;
    }
    assert.equal(args.payment_id, paidPayment.id);
    if (tool === 'get_refunds') return { items: [] };
    assert.deepEqual(args.amount, refundReply.amount);
    assert.deepEqual(args.receipt.items[0].amount, refundReply.amount);
    return refundReply;
  });
  assert.deepEqual(calls, ['get_payment', 'get_refunds', 'create_refund']);
  assert.equal(state.refund.status, 'pending');
  assert.equal(summarizeOrders([session]).refunded, 0);
  const checked = await runAgent(session, { action: 'check_refund' }, noModel, async (tool, args) => {
    assert.equal(tool, 'get_refund');
    assert.equal(args.id, refundReply.id);
    return { ...refundReply, status: 'succeeded' };
  });
  assert.equal(checked.refund.status, 'succeeded');
  assert.equal(summarizeOrders([session]).net, 8000);
});

test('существующий возврат не допускает повторную операцию', async () => {
  const session = paidSession();
  await suggest(session);
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, async tool => {
    if (tool === 'get_payment') return paidPayment;
    if (tool === 'get_refunds') return { items: [refundReply] };
    return noMcp();
  }), /есть возврат/);
  assert.equal(session.refund, null);
  assert.equal(session.refundUncertain, false);
});

test('неизвестный результат возврата блокирует повтор и сброс сценария', async () => {
  const session = paidSession();
  await suggest(session);
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, async tool => {
    if (tool === 'get_payment') return paidPayment;
    if (tool === 'get_refunds') return { items: [] };
    throw new Error('Потеряно соединение');
  }), /соединение/);
  assert.equal(session.refundUncertain, true);
  await assert.rejects(runAgent(session, { action: 'confirm_refund' }, noModel, noMcp), /сверки/);
  await assert.rejects(runAgent(session, { action: 'reset' }, noModel, noMcp), /Сначала проверьте/);
});

test('при сверке возврата проверяется исходный платёж', async () => {
  const session = paidSession();
  session.refund = { id: refundReply.id, status: 'pending', total: 1500 };
  await assert.rejects(runAgent(session, { action: 'check_refund' }, noModel, async () => ({
    ...refundReply, payment_id: 'other-payment', status: 'succeeded',
  })), /неожиданные данные/);
  assert.equal(summarizeOrders([session]).refunded, 0);
});

test('заказ из каталога требует принятия актуальной сметы перед первым вызовом MCP', async () => {
  const session = newSession(scenarios.find(order => order.fullJourney));
  const apply = (action, options = {}, mcp = noMcp) => runAgent(session, { action, ...options }, noModel, mcp);
  await assert.rejects(apply('accept_estimate', { version: 3 }), /текущий этап/);
  const started = await apply('start_order', { description: 'Жакет по фото' });
  assert.equal(started.journey.description, 'Жакет по фото');
  await assert.rejects(apply('start_order', { description: 'Вторая заявка' }), /уже отправлена/);
  await apply('view_offer', { version: 2 });
  await apply('accept_initial', { version: 2 });
  await assert.rejects(apply('confirm', { version: 3 }), /примите актуальную смету/);
  await apply('update_estimate', { version: 2 });
  const result = await runAgent(session, { action: 'analyze' },
    async () => ({ kind: 'agreement', evidence: 2 }), noMcp);
  assert.equal(result.last.reason, 'old_estimate');
  await assert.rejects(apply('accept_estimate', { version: 2 }), /обновилась/);
  await apply('accept_estimate', { version: 3 });
  const paid = await apply('confirm', { version: 3, total: 1 }, async (tool, args) => {
    assert.equal(tool, 'create_payment');
    assert.equal(args.amount.value, '15000.00');
    return { id: 'm081', amount: args.amount, status: 'pending', confirmation_url: 'https://yookassa.ru/' };
  });
  assert.equal(paid.payment.id, 'm081');
  await apply('confirm', { version: 3 });
  await assert.rejects(apply('decline_estimate', { version: 3 }), /нельзя изменить/);
});
