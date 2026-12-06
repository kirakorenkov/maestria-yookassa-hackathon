import { shouldAnalyzeRefundChat } from './refund-context.mjs';
import { runAgent } from './agent.mjs';
import { runMasterAgent } from './master-agent.mjs';

function append(session, author, text, details = {}) {
  const key = session.payment?.status === 'succeeded' ? 'afterPayment' : 'chat';
  const id = Math.max(...session.chat.map(line => line.id ?? 0), ...session.afterPayment.map(line => line.id ?? 0), 0) + 1;
  const line = { id, author, time: '', text, ...details };
  session[key] = [...session[key], line];
  return line;
}

export async function converse(session, request, { classify, speak, decide, analyzeRefundChat, autoReply = false }) {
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
  if (!autoReply) {
    const reply = { author, text, intent: 'manual', source: 'human' };
    append(session, author, text);
    session.masterChat = [...session.masterChat, reply].slice(-24);
    session.estimateOffer = null;
    session.refundOffer = null;
    session.last = { reason: session.payment?.status === 'succeeded' ? 'refund_review' : 'missing_consent', paymentApprovalBlocked: true,
      message: session.payment?.status === 'succeeded' ? 'Переписка обновлена. Можно разобрать просьбу о возврате.' : 'Переписка обновлена. Рассчитайте смету отдельной кнопкой.' };
    if (session.payment?.status === 'succeeded' && analyzeRefundChat && shouldAnalyzeRefundChat(session, text)) {
      try { await analyzeRefundChat(session); }
      catch { session.refundOffer = null; session.last = { reason: 'refund_review', message: 'Не удалось подготовить возврат. Повторите разбор просьбы. Деньги не возвращались.' }; }
    }
    return reply;
  }
  // Диалог использует цены для ответа, но его предложения не становятся сметой.
  session.estimateOffer = null;
  session.busy = true;
  let reply;
  try {
    const dialogue = { ...session, busy: false, estimateOffer: null };
    reply = await runMasterAgent(dialogue, { text }, classify, speak);
    delete reply.offerId;
    session.masterChat = dialogue.masterChat;
  } finally { session.busy = false; }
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
