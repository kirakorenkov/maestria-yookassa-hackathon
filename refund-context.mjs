import { garmentPattern } from './garment-names.mjs';
import { receiptReference, stripReceiptReferences, validateReceiptReferences } from './purchases.mjs';

export const normalizeRefundText = text => text.replace(/(?<!\p{L})возрат(?!\p{L})/giu, 'возврат');
export const refundDenied = /не\s+(?:(?:надо|нужно|стоит|хочу|прошу|будем)\s+)?(?:верн|возвр|возмест)|без\s+возврата|возврат\s+не\s+нуж|ничего\s+не\s+возвращ|отмен(?:ите|яем|яю)\s+(?:просьбу\s+о\s+)?возврат/iu;
export const refundHypothetical = /(?:^|[^\p{L}])(?:если|пока|сколько|посчитайте|прикиньте|возможно|подумаю)(?!\p{L})|как\s+(?:вернуть|оформить)|можно\s+ли/iu;
export const refundAsks = /верните|возвратите|возместите|(?:хочу|прошу|нужно|давайте|сделайте)\s+(?:оформить\s+)?(?:(?:полный|частичный)\s+)?(?:возврат|вернуть)|(?:можете|можешь)\s+вернуть|^возврат(?:\s|$)/iu;

function cleaned(text) { return normalizeRefundText(stripReceiptReferences(text)).replace(/^[\s·,:;.!?—-]+|[\s·,:;.!?—-]+$/gu, '').trim(); }
function fragment(text) {
  const value = cleaned(text);
  if (!value) return Boolean(receiptReference(text));
  const rest = value.replace(garmentPattern, '').replace(/позици[яюией]*\s*(?:№|номер|#)?\s*\d+/giu, '')
    .replace(/(?:^|\s)(?:за|это|именно|только|пошив|пожалуйста)(?=\s|$)/giu, '').replace(/[\s,.!?;:—-]/gu, '');
  return !rest && Boolean(value.match(garmentPattern) || /позици/iu.test(value));
}

// Только непрерывная просьба с уточнениями. Отказ, условие, смена темы и слова
// мастера прерывают цепочку; старый запрос не становится новым поручением.
export function refundContinuation(lines) {
  const suffix = [];
  for (const line of lines.slice(-12).toReversed()) {
    if (line.author !== 'Клиент') return [];
    const text = cleaned(line.text);
    if (refundDenied.test(text) || refundHypothetical.test(text)) return [];
    if (refundAsks.test(text)) return [line, ...suffix];
    if (!fragment(line.text)) return [];
    suffix.unshift(line);
  }
  return [];
}

export function refundRequestContext(session) {
  const lines = session.afterPayment;
  const original = lines.findLast(line => line.author === 'Клиент');
  if (!original) return null;
  const chain = lines.at(-1) === original ? refundContinuation(lines) : [];
  const source = chain.length ? chain : [original];
  if (session.order.purchaseReceipt) for (const line of source) validateReceiptReferences(session.order.purchaseReceipt, line.text);
  return { latest: { ...original, text: source.map(line => cleaned(line.text)).filter(Boolean).join('. ') },
    evidenceIds: source.map(line => line.id), original };
}

export function shouldAnalyzeRefundChat(session, text) {
  return /верн|возврат|возрат|возмест|отмен|деньг/iu.test(text) || Boolean(receiptReference(text)) || refundContinuation(session.afterPayment).length > 1;
}

export function carryRefundContinuation(previous, selected) {
  if (previous === selected) return;
  if (previous.order.purchaseReceipt && previous.order.purchaseReceipt.paymentId !== selected.order.purchaseReceipt?.paymentId) return;
  const source = refundContinuation([...previous.chat, ...previous.afterPayment]);
  if (!source.length) return;
  for (const line of source) validateReceiptReferences(selected.order.purchaseReceipt, line.text);
  let id = Math.max(...selected.chat.map(line => line.id ?? 0), ...selected.afterPayment.map(line => line.id ?? 0), 0);
  selected.afterPayment = [...selected.afterPayment, ...source.map(line => ({ ...line, id: ++id,
    sourceOrderId: previous.order.id, sourceMessageId: line.id }))];
}
