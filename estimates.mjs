import { randomUUID } from 'node:crypto';

// Test rates for the demonstration, not a real atelier price list.
export const demoSuitCatalog = Object.freeze({
  suit_two: Object.freeze({ label: 'Пошив костюма-двойки · демо', price: 20000 }),
  suit_three: Object.freeze({ label: 'Пошив костюма-тройки · демо', price: 25000 }),
});

export function suitProduct(text, history = []) {
  const clientTexts = [text, ...history.filter(line => line.author === 'Клиент').map(line => line.text).reverse()];
  if (!clientTexts.some(line => /костюм/iu.test(line))) return null;
  for (const line of clientTexts) {
    if (/тройк|три\s+предмет|жилет/iu.test(line)) return 'suit_three';
    if (/двойк|два\s+предмет/iu.test(line)) return 'suit_two';
  }
  return null;
}

export function canChangeEstimate(session) {
  return !session.operationConflict && !session.uncertain && !session.refundUncertain && !session.refund &&
    (!session.payment || session.payment.status === 'canceled');
}

export function revisedOrder(order, productId) {
  if (!Object.hasOwn(demoSuitCatalog, productId)) throw new Error('Неизвестный демо-тариф.');
  if (order.estimate.demoSuit === productId) throw new Error('Этот костюм уже включён в смету.');
  const product = demoSuitCatalog[productId];
  const previousProduct = demoSuitCatalog[order.estimate.demoSuit];
  const items = order.estimate.items.filter(([label]) => label !== previousProduct?.label);
  items.push([product.label, product.price]);
  const total = items.reduce((sum, [, value]) => sum + (typeof value === 'number' ? value : 0), 0);
  const version = order.estimate.version + 1;
  const id = Math.max(...order.chat.map(line => line.id), 0) + 1;
  const text = `Новая смета версии ${version}: ${product.label} за ${product.price} ₽. Итого ${total} ₽. Тариф тестовый, ткань клиента.`;
  return {
    ...structuredClone(order), previousEstimate: { total: order.estimate.total },
    estimate: { ...order.estimate, version, total, items, demoSuit: productId },
    chat: [...order.chat, { id, author: 'Мастер', time: '', text }],
  };
}

export function createEstimateOffer(session, productId) {
  const next = revisedOrder(session.order, productId);
  const product = demoSuitCatalog[productId];
  return {
    id: randomUUID(), productId, label: product.label, price: product.price,
    fromVersion: session.order.estimate.version, fromTotal: session.order.estimate.total,
    version: next.estimate.version, total: next.estimate.total, items: next.estimate.items,
    delta: next.estimate.total - session.order.estimate.total, canApply: canChangeEstimate(session),
  };
}

export function validateEstimateOffer(session, id) {
  const offer = session.estimateOffer;
  if (!offer || typeof id !== 'string' || offer.id !== id) throw new Error('Откройте актуальное предложение сметы.');
  if (!canChangeEstimate(session)) throw new Error('По этой смете уже есть платёж или операция на сверке. Для показа изменения выберите заказ без оплаты.');
  if (offer.fromVersion !== session.order.estimate.version || offer.fromTotal !== session.order.estimate.total) {
    throw new Error('Смета изменилась. Запросите новый расчёт.');
  }
  return revisedOrder(session.order, offer.productId);
}
