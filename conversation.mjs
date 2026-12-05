import { newSession, runAgent } from './agent.mjs';
import { isEstimateConsent } from './estimates.mjs';
import { runMasterAgent } from './master-agent.mjs';

function append(session, author, text, details = {}) {
  const key = session.payment?.status === 'succeeded' ? 'afterPayment' : 'chat';
  const id = Math.max(...session.chat.map(line => line.id ?? 0), ...session.afterPayment.map(line => line.id ?? 0), 0) + 1;
  const line = { id, author, time: '', text, ...details };
  session[key] = [...session[key], line];
  return line;
}

export async function converse(session, request, { classify, decide, store }) {
  const text = typeof request.text === 'string' ? request.text.trim() : '';
  if (!text || text.length > 500) throw new Error('Введите сообщение длиной от 1 до 500 символов.');
  if (session.busy) throw new Error('Дождитесь завершения текущего действия.');
  const offer = session.estimateOffer;
  const lastMaster = session.masterChat.at(-1);
  if (offer && lastMaster?.offerId === offer.id && isEstimateConsent(text, offer)) {
    const next = store.applyEstimate(session, offer.id, text);
    const masterChat = [...session.masterChat, { author: 'Клиент', text }];
    Object.assign(session, newSession(next), { masterChat });
    store.restore(session);
    const evidence = next.chat.findLast(line => line.author === 'Клиент');
    session.last = { reason: 'agreed', evidenceId: evidence.id, paymentApprovalBlocked: false,
      message: 'Клиент согласовал новую стоимость в переписке.' };
    const reply = { author: 'Мастер', text: next.chat.at(-1).text, intent: 'agreement', source: 'catalog' };
    session.masterChat = [...masterChat, reply].slice(-24);
    return reply;
  }

  const reply = await runMasterAgent(session, { text }, classify);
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
