import { newSession, runAgent } from './agent.mjs';
import { isEstimateConsent } from './estimates.mjs';
import { runMasterAgent, writeMasterReply } from './master-agent.mjs';

function append(session, author, text, details = {}) {
  const key = session.payment?.status === 'succeeded' ? 'afterPayment' : 'chat';
  const id = Math.max(...session.chat.map(line => line.id ?? 0), ...session.afterPayment.map(line => line.id ?? 0), 0) + 1;
  const line = { id, author, time: '', text, ...details };
  session[key] = [...session[key], line];
  return line;
}

export async function converse(session, request, { classify, speak, decide, store }) {
  const text = typeof request.text === 'string' ? request.text.trim() : '';
  if (!text || text.length > 500) throw new Error('Введите сообщение длиной от 1 до 500 символов.');
  if (session.busy) throw new Error('Дождитесь завершения текущего действия.');
  const author = request.author ?? 'Клиент';
  if (!['Клиент', 'Мастер'].includes(author)) throw new Error('Выберите автора: Клиент или Мастер.');
  if (author === 'Мастер') {
    const reply = { author, text, intent: 'manual', source: 'human' };
    append(session, author, text, { virtual: false });
    session.masterChat = [...session.masterChat, reply].slice(-24);
    // Новые слова мастера могут изменить условия: прежнее предложение нельзя принять молча.
    session.estimateOffer = null;
    session.refundOffer = null;
    session.last = { reason: session.payment?.status === 'succeeded' ? 'refund_review' : 'missing_consent',
      paymentApprovalBlocked: true, message: 'После сообщения мастера проверьте актуальную договорённость с клиентом.' };
    return reply;
  }
  const offer = session.estimateOffer;
  const lastMaster = session.masterChat.at(-1);
  if (offer && lastMaster?.offerId === offer.id && isEstimateConsent(text, offer)) {
    session.busy = true;
    try {
      const generated = await writeMasterReply(session, text, { intent: 'agreement', quantity: offer.quantity }, speak);
      const next = store.applyEstimate(session, offer.id, text, generated);
      const masterChat = [...session.masterChat, { author: 'Клиент', text }];
      Object.assign(session, newSession(next), { masterChat });
      store.restore(session);
      const evidence = next.chat.findLast(line => line.author === 'Клиент');
      session.last = { reason: 'agreed', evidenceId: evidence.id, paymentApprovalBlocked: false,
        message: 'Клиент согласовал новую стоимость в переписке.' };
      const reply = { author: 'Мастер', text: generated, intent: 'agreement', source: 'model' };
      session.masterChat = [...masterChat, reply].slice(-24);
      return reply;
    } finally { session.busy = false; }
  }

  const reply = await runMasterAgent(session, { text }, classify, speak);
  const canAnalyze = ['payment', 'refund'].includes(reply.intent) &&
    (!session.payment || session.payment.status !== 'succeeded' || (session.order.refundLine && !session.refund && !session.refundUncertain));
  if (canAnalyze) {
    try {
      await runAgent(session, { action: 'analyze_message', text }, decide, () => { throw new Error('Платёжное действие в чате недоступно.'); });
    } catch {
      if (![...session.chat, ...session.afterPayment].some(line => line.text === text && line.author === 'Клиент')) append(session, 'Клиент', text);
      session.last = { reason: 'missing_consent', paymentApprovalBlocked: true, message: 'Повторите проверку договорённости перед оплатой.' };
    }
  } else append(session, 'Клиент', text);
  append(session, 'Мастер', reply.text, { virtual: true });
  if (session.estimateOffer) {
    session.last = { reason: 'missing_consent', paymentApprovalBlocked: true, message: 'Согласуйте с клиентом предложенное изменение заказа.' };
  }
  return reply;
}
