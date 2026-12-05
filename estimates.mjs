import { randomUUID } from 'node:crypto';

// Test rates for the demonstration, not a real atelier price list.
export const serviceCatalog = Object.freeze({
  suit_two: Object.freeze({ label: 'Пошив костюма-двойки', price: 20000, family: 'suit' }),
  suit_three: Object.freeze({ label: 'Пошив костюма-тройки', price: 25000, family: 'suit' }),
  jacket: Object.freeze({ label: 'Пошив пиджака', price: 18000, family: 'jacket' }),
  trousers: Object.freeze({ label: 'Пошив брюк', price: 8000, family: 'trousers' }),
  skirt: Object.freeze({ label: 'Пошив юбки', price: 8000, family: 'skirt' }),
  dress: Object.freeze({ label: 'Пошив платья', price: 18000, family: 'dress' }),
});

export function suitProduct(text, history = []) {
  const clientTexts = [text, ...history.filter(line => line.author === 'Клиент').map(line => line.text).reverse()];
  if (!clientTexts.some(line => /костюм/iu.test(line))) return null;
  for (const line of clientTexts) {
    if (/тройк|троек|три\s+предмет|жилет/iu.test(line)) return 'suit_three';
    if (/двойк|двоек|два\s+предмет/iu.test(line)) return 'suit_two';
  }
  return null;
}

export function canChangeEstimate(session) {
  return !session.operationConflict && !session.uncertain && !session.refundUncertain && !session.refund &&
    (!session.payment || session.payment.status === 'canceled');
}

export function requestedService(text, history = []) {
  const named = /пиджак|жакет/iu.test(text) ? 'jacket' : /брюк|брюч|штаны|штан/iu.test(text) ? 'trousers' : /юбк/iu.test(text) ? 'skirt' : /плать/iu.test(text) ? 'dress' : null;
  const otherItem = unsupportedGarment(text);
  let productId = !/костюм/iu.test(text) && named ? named : otherItem ? null : suitProduct(text, history);
  if (!productId && !otherItem && !/костюм/iu.test(text)) {
    const previous = history.findLast(line => line.author === 'Мастер');
    if (previous?.intent === 'new_item' && Object.hasOwn(serviceCatalog, previous.productId)) productId = previous.productId;
  }
  const number = text.match(/(?:^|\s)(\d+)\s*(?:костюм|пиджак|жакет|пар|юбк|плать|брюк|штук|шт\b)/iu)?.[1];
  const words = text.match(/(?:^|\s)(один|одну|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)(?:\s|$)/iu)?.[1]?.toLowerCase();
  const quantities = { один: 1, одну: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10 };
  const previous = history.findLast(line => line.author === 'Мастер');
  const continuing = previous?.intent === 'new_item' &&
    (!productId || previous.productId === 'none' || previous.productId === productId ||
      serviceCatalog[previous.productId]?.family === serviceCatalog[productId]?.family) &&
    !(/костюм/iu.test(text) && serviceCatalog[previous.productId]?.family === 'jacket');
  return { productId, quantity: number ? Number(number) : quantities[words] ?? (continuing ? previous.quantity ?? 1 : 1) };
}

export function unsupportedGarment(text) {
  return /пальто|рубашк|блуз|плащ|сорочк|жилет|куртк|шорт|комбинезон/iu.test(text) && !/костюм|двойк|двоек|тройк|троек/iu.test(text);
}

export function isEstimateConsent(text, offer) {
  const normalized = text.trim().toLowerCase().replace(/[.!]+$/u, '');
  if (/[?？]|если|пока|подума|не\s|можете|пиджак|костюм/iu.test(normalized)) return false;
  if (/^(?:да|хорошо|да[,\s]+хорошо)$/iu.test(normalized)) return true;
  if (!/^(?:да[,\s]+)?(?:я\s+)?(?:соглас(?:ен|на|ны)|подтверждаю|подходит|подойд[её]т|оформляй(?:те)?|давай(?:те)?|добавляй(?:те)?)(?:\s+(?:на|с|ценой|цену|сметой|смету|новой|новую|сумму|всё|все|заказ|вами|это|меня|устраивает|[\d\s]+|₽|рублей|рубля|руб))*$/iu.test(normalized)) return false;
  const numbers = [...normalized.matchAll(/\d[\d\s]*/gu)].map(match => Number(match[0].replace(/\s/g, '')));
  return numbers.every(value => value === offer.total || value === offer.price * offer.quantity);
}

export function revisedOrder(order, productId, quantity = 1) {
  if (!Object.hasOwn(serviceCatalog, productId)) throw new Error('Неизвестный демо-тариф.');
  if (!Number.isInteger(quantity) || quantity < 1 || quantity > 10) throw new Error('Укажите количество от 1 до 10 изделий.');
  const product = serviceCatalog[productId];
  const oldAdditions = order.estimate.additions ?? (order.estimate.demoSuit ? [{ productId: order.estimate.demoSuit, quantity: 1 }] : []);
  if (oldAdditions.some(item => item.productId === productId && item.quantity === quantity)) throw new Error('Эти изделия уже включены в смету.');
  const replaced = oldAdditions.filter(item => serviceCatalog[item.productId]?.family === product.family);
  const oldLabels = new Set(replaced.flatMap(item => [serviceCatalog[item.productId].label,
    serviceCatalog[item.productId].label + ' · демо', `${serviceCatalog[item.productId].label} × ${item.quantity}`]));
  const items = order.estimate.items.filter(([label]) => !oldLabels.has(label));
  items.push([quantity === 1 ? product.label : `${product.label} × ${quantity}`, product.price * quantity]);
  const additions = [...oldAdditions.filter(item => !replaced.includes(item)), { productId, quantity }];
  const total = items.reduce((sum, [, value]) => sum + (typeof value === 'number' ? value : 0), 0);
  const version = order.estimate.version + 1;
  const id = Math.max(...order.chat.map(line => line.id), 0) + 1;
  const text = `${product.label}, ${quantity} шт. по ${product.price} ₽. Общая стоимость заказа — ${total} ₽. Подойдёт?`;
  return {
    ...structuredClone(order), previousEstimate: { total: order.estimate.total },
    estimate: { ...order.estimate, version, total, items, additions,
      ...(product.family === 'suit' && { demoSuit: productId }) },
    chat: [...order.chat, { id, author: 'Мастер', time: '', text }],
  };
}

export function createEstimateOffer(session, productId, quantity = 1) {
  const next = revisedOrder(session.order, productId, quantity);
  const product = serviceCatalog[productId];
  return {
    id: randomUUID(), productId, quantity, label: product.label, price: product.price,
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
  return revisedOrder(session.order, offer.productId, offer.quantity);
}
