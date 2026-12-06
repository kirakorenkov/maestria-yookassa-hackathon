import { canChangeEstimate, isEstimateConsent } from './estimates.mjs';

const rejected = /^(?:не\s+(?:подтверждаю|соглас(?:ен|на))|отклоняю|отказываюсь)(?:[\s.!]|$)/iu;
const acknowledgement = /^(?:(?:большое\s+)?спасибо(?:[,!\s]+(?:начинаем работу|приступаем к работе))?|благодарю)[.!\s]*$/iu;
export function estimateConsent(session) {
  const { version, total } = session.order.estimate;
  const index = session.chat.findLastIndex(line => line.author === 'Мастер' && line.source === 'estimate' && line.estimateVersion === version && line.estimateTotal === total);
  if (index < 0) return { status: 'unsent', version, total, messageId: null };
  const offer = session.chat[index], tail = session.chat.slice(index + 1);
  let status = !tail.length ? 'waiting' : 'needs_review';
  const reply = tail[0];
  const changedTerms = tail.slice(1).find(line => !acknowledgement.test(line.text.trim()));
  if (reply?.author === 'Клиент') {
    if (reply.source === 'estimate_decision' && reply.estimateMessageId === offer.id && reply.estimateVersion === version && reply.estimateTotal === total && ['accepted','rejected'].includes(reply.decision)) status = reply.decision;
    else if (rejected.test(reply.text)) status = 'rejected';
    else if (isEstimateConsent(reply.text, { total, price: total })) status = 'accepted';
  }
  // Реплика согласия и событие, изменившее состояние сметы, могут различаться.
  const invalidated = changedTerms && (status === 'accepted' || status === 'rejected');
  if (invalidated) status = 'needs_review';
  return { status, version, total, messageId: offer.id,
    timelineMessageId: invalidated ? changedTerms.id : reply?.id ?? offer.id,
    ...(reply && { evidenceId: reply.id }) };
}
export function syncEstimateConsent(session) {
  if (session.payment || session.uncertain || session.operationConflict) return;
  const consent = estimateConsent(session);
  if (consent.status === 'unsent') return;
  const accepted = consent.status === 'accepted';
  session.last = { reason: accepted ? 'agreed' : consent.status === 'rejected' ? 'estimate_rejected' : consent.status === 'waiting' ? 'estimate_pending' : 'estimate_review',
    evidenceId: consent.evidenceId ?? consent.messageId, paymentApprovalBlocked: !accepted,
    message: accepted ? 'Клиент подтвердил текущую версию сметы. Можно подготовить оплату.' : consent.status === 'rejected' ? 'Клиент отклонил смету. Обсудите изменения и отправьте новую.' : consent.status === 'waiting' ? 'Смета отправлена. Клиент может подтвердить или отклонить её в переписке.' : 'Условия обсуждаются. Мастеру нужно проверить состав и заново отправить смету.' };
}
function editable(session) {
  if (session.busy || !canChangeEstimate(session)) throw new Error('Сначала завершите или сверьте текущую платёжную операцию.');
  if (session.order.purchaseReceipt || !session.order.estimate.total) throw new Error('Для согласования нужна непустая неоплаченная смета.');
}
export function sendEstimate(session) {
  editable(session);
  if (session.estimateOffer) throw new Error('Сначала проверьте рассчитанные изменения сметы.');
  const { version, total, items } = session.order.estimate;
  if (!items.length || items.some(([,value]) => !Number.isSafeInteger(value) || value <= 0) || items.reduce((sum,[,value])=>sum+value,0)!==total) throw new Error('Проверьте позиции и цены сметы.');
  const id=Math.max(...[...session.chat, ...session.afterPayment].map(line => line.id ?? 0), 0) + 1;
  session.chat=[...session.chat,{id,author:'Мастер',time:'',source:'estimate',estimateVersion:version,estimateTotal:total,
    text:`Отправляю смету №${version} на ${new Intl.NumberFormat('ru-RU').format(total)} ₽. Подтвердите её или отклоните.`}];
  session.approvedVersion=null; session.draft=null;
  syncEstimateConsent(session);
}
export function respondEstimate(session, request) {
  editable(session);
  const consent=estimateConsent(session);
  if (consent.status!=='waiting' || request.version!==consent.version || request.total!==consent.total || request.estimateMessageId!==consent.messageId) throw new Error('Откройте актуальную смету, которая ожидает ответа клиента.');
  if (!['accepted','rejected'].includes(request.decision)) throw new Error('Выберите подтверждение или отказ.');
  const id=Math.max(...[...session.chat, ...session.afterPayment].map(line => line.id ?? 0), 0) + 1;
  const accepted=request.decision==='accepted';
  session.chat=[...session.chat,{id,author:'Клиент',time:'',source:'estimate_decision',decision:request.decision,
    estimateMessageId:consent.messageId,estimateVersion:consent.version,estimateTotal:consent.total,
    ...(accepted && {acceptedEstimateVersion:consent.version,acceptedEstimateTotal:consent.total}),
    text:accepted?`Подтверждаю смету №${consent.version} на ${new Intl.NumberFormat('ru-RU').format(consent.total)} ₽.`:`Отклоняю смету №${consent.version} на ${new Intl.NumberFormat('ru-RU').format(consent.total)} ₽.`}];
  session.approvedVersion=null; session.draft=null;
  syncEstimateConsent(session);
}
