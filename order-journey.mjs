const nextStep = new Map([
  ['view_offer', ['requested', 'initial_offered']],
  ['accept_initial', ['initial_offered', 'initial_accepted']],
  ['update_estimate', ['initial_accepted', 'revised']],
  ['accept_estimate', ['revised', 'accepted']],
  ['decline_estimate', ['revised', 'declined']],
]);

export const journeyActions = new Set(['start_order', ...nextStep.keys()]);

export function advanceJourney(session, request) {
  const { order, journey } = session;
  if (!order.fullJourney || session.payment || session.uncertain || session.operationConflict) {
    throw new Error('В этом заказе нельзя изменить смету.');
  }
  if (request.action === 'start_order') {
    const description = typeof request.description === 'string' ? request.description.trim() : '';
    if (!description || description.length > 500) throw new Error('Опишите заказ в 1–500 символах.');
    if (journey) throw new Error('Заявка уже отправлена. Откройте заказ.');
    session.journey = { description, step: 'requested' };
    session.chat = [];
    return;
  }
  const [expected, next] = nextStep.get(request.action);
  if (journey?.step !== expected) throw new Error('Откройте заказ и проверьте его текущий этап.');
  const estimate = expected === 'revised' ? order.estimate : order.initialEstimate;
  if (request.version !== estimate.version) throw new Error('Смета обновилась. Проверьте актуальную версию.');

  if (next === 'initial_offered') session.chat = order.chat.slice(0, 1);
  if (next === 'initial_accepted') session.chat = order.chat.slice(0, 2);
  if (next === 'revised') session.chat = order.chat;
  session.journey = { ...journey, step: next };
}
