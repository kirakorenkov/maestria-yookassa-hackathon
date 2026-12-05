const refundStatuses = ['pending', 'succeeded', 'canceled'];

export function refundableItem(order) {
  const item = order.estimate.items.find(([label]) => label === order.refundLine);
  return item && Number.isSafeInteger(item[1]) && item[1] > 0 && item[1] < order.estimate.total
    ? { label: item[0], total: item[1] } : null;
}

function readRefund(result, paymentId, total, expectedRefundId) {
  if (
    typeof result?.id !== 'string' || (expectedRefundId && expectedRefundId !== result.id) ||
    result.payment_id !== paymentId ||
    result.amount?.value !== total.toFixed(2) || result.amount?.currency !== 'RUB' ||
    !refundStatuses.includes(result.status)
  ) {
    throw new Error('ЮKassa вернула неожиданные данные возврата.');
  }
  return { id: result.id, status: result.status, total };
}

export async function createRefund(session, list, execute, testReceipt) {
  const { refundOffer, payment } = session;
  const item = refundableItem(session.order);
  if (!refundOffer || refundOffer.paymentId !== payment?.id || !item
    || refundOffer.total !== item.total || session.refund || session.refundUncertain) {
    throw new Error('Сначала получите предложение по этому платежу. Повторный возврат требует сверки.');
  }

  const previous = await list(payment.id);
  if (!Array.isArray(previous?.items) || previous.next_cursor ||
      previous.items.some(refund => refund.payment_id !== payment.id || refund.status !== 'canceled')) {
    throw new Error('По платежу есть возврат или не получена вся история. Проверьте её в тестовом магазине.');
  }

  const amount = { value: item.total.toFixed(2), currency: 'RUB' };
  session.refundUncertain = true;
  const result = await execute({
    payment_id: payment.id,
    amount,
    description: 'Maestria — возврат доплаты за срочность, заказ ' + session.order.id,
    receipt: testReceipt(item.label, amount),
  });
  session.refund = readRefund(result, payment.id, item.total);
  session.refundUncertain = false;
  return session.refund;
}

export async function checkRefund(session, callTool) {
  const id = session.refundUncertain ? session.refundAttempt?.operationId : session.refund?.id;
  const total = session.refund?.total ?? session.refundAttempt?.total ?? refundableItem(session.order)?.total;
  if (!id || !session.payment || !total) throw new Error('Возврат ещё не создан или его ID неизвестен.');
  const result = await callTool('get_refund', { id });
  const checked = readRefund(result, session.payment.id, total, id);
  if (['succeeded', 'canceled'].includes(session.refund?.status) && checked.status !== session.refund.status) {
    throw new Error('ЮKassa вернула статус, который расходится с подтверждённым итогом возврата.');
  }
  session.refund = checked;
  session.refundUncertain = false;
  return session.refund;
}

export function summarizeOrders(group) {
  const summary = { awaiting: 0, paid: 0, refunded: 0, net: 0, orders: [] };
  for (const session of group) {
    const { order, payment, refund } = session;
    if (!payment && !session.last && !session.uncertain && !session.operationConflict) continue;
    const paid = payment?.status === 'succeeded' ? session.operationEstimate?.total ?? order.estimate.total : 0;
    const returned = refund?.status === 'succeeded' ? refund.total : 0;
    if (['pending', 'waiting_for_capture'].includes(payment?.status)) summary.awaiting++;
    summary.paid += paid;
    summary.refunded += returned;
    summary.orders.push({
      key: order.key, id: order.id, title: order.title, total: order.estimate.total, paid, returned,
      paymentStatus: session.uncertain || session.operationConflict ? 'uncertain' : payment?.status ?? null,
      refundStatus: session.refundUncertain ? 'uncertain' : refund?.status ?? null,
    });
  }
  summary.net = summary.paid - summary.refunded;
  return summary;
}
