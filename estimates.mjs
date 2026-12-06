import { randomUUID } from 'node:crypto';
import { expandRemovedItems } from './estimate-removals.mjs';
import { customGarments } from './garment-names.mjs';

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
  return customGarments.some(([, pattern]) => pattern.test(text)) && !/костюм|двойк|двоек|тройк|троек/iu.test(text);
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
  if (offer.kind === 'manual') return manuallyEditedOrder(session, offer.rows ?? offer.items);
  if (offer.kind === 'calculated') {
    if (offer.selection.issues?.length) throw new Error(offer.selection.issues.join(' '));
    if (!offer.canApply || offer.unpriced.length) throw new Error('Укажите недостающие цены или измените состав сметы.');
    return calculatedOrder(session, offer.selection);
  }
  return revisedOrder(session.order, offer.productId, offer.quantity);
}

export function baseEstimateItems(order) {
  if (order.estimate.baseItems) return structuredClone(order.estimate.baseItems);
  const old = order.estimate.additions ?? (order.estimate.demoSuit ? [{ productId: order.estimate.demoSuit, quantity: 1 }] : []);
  const oldLabels = new Set(old.flatMap(item => {
    const label = serviceCatalog[item.productId]?.label;
    return [label, label + ' · демо', `${label} × ${item.quantity}`];
  }));
  for (const item of order.estimate.customItems ?? []) oldLabels.add(item.label);
  return order.estimate.items.filter(([label]) => !oldLabels.has(label));
}

function calculatedOrder(session, selection) {
  const { order } = session;
  if (!selection || !Array.isArray(selection.items) || !Array.isArray(selection.unpriced) || selection.items.length + selection.unpriced.length > 10) throw new Error('Проверьте состав сметы.');
  const quantityValid = value => Number.isInteger(value) && value >= 1 && value <= 10;
  const seen = new Set();
  for (const item of selection.items) {
    if (!item || Object.keys(item).some(key => !['productId', 'quantity', 'unitPrice'].includes(key)) || !Object.hasOwn(serviceCatalog, item.productId) || !quantityValid(item.quantity) || seen.has(item.productId) || (item.unitPrice !== undefined && (!Number.isSafeInteger(item.unitPrice) || item.unitPrice <= 0 || item.unitPrice > 10000000))) throw new Error('Проверьте изделия и количество в расчёте.');
    seen.add(item.productId);
  }
  for (const item of selection.unpriced) {
    if (!item || typeof item.name !== 'string' || !item.name.trim() || item.name.length > 80 || !quantityValid(item.quantity) || (item.unitPrice !== null && (!Number.isSafeInteger(item.unitPrice) || item.unitPrice <= 0 || item.unitPrice > 10000000))) throw new Error('Укажите корректную цену и количество изделия.');
  }
  const removed = new Set(expandRemovedItems(order, selection.removed ?? []));
  const originalBase = baseEstimateItems(order);
  if (selection.basePrices && (typeof selection.basePrices !== 'object' || Object.entries(selection.basePrices).some(([label, value]) =>
    !originalBase.some(([name]) => name === label) || !Number.isSafeInteger(value) || value <= 0 || value > 10000000))) throw new Error('Проверьте цены исходных работ.');
  const baseItems = originalBase.filter(([label]) => !removed.has(label)).map(([label, value]) => [label, selection.basePrices?.[label] ?? value]);
  const items = [...baseItems];
  for (const item of selection.items) {
    const product = serviceCatalog[item.productId];
    items.push([item.quantity === 1 ? product.label : `${product.label} × ${item.quantity}`, (item.unitPrice ?? product.price) * item.quantity]);
  }
  const customItems = selection.unpriced.map(item => ({ ...item, label: (item.name === 'доставка' ? 'Доставка' : `Пошив: ${item.name}`) + (item.quantity > 1 ? ` × ${item.quantity}` : '') }));
  for (const item of customItems) items.push([item.label, item.unitPrice === null ? 'Цена не задана' : item.unitPrice * item.quantity]);
  const total = items.reduce((sum, [, price]) => sum + (typeof price === 'number' ? price : 0), 0);
  if (!Number.isSafeInteger(total) || total < 0 || total > 10000000) throw new Error('Проверьте итог сметы.');
  const next = { ...structuredClone(order), previousEstimate: { total: order.estimate.total },
    estimate: { ...order.estimate, items, total, version: order.estimate.version + 1,
      additions: structuredClone(selection.items), customItems, baseItems,
      itemDependencies: Object.fromEntries(Object.entries(order.estimate.itemDependencies ?? {}).filter(([child, parent]) => !removed.has(child) && !removed.has(parent))) }, chat: [...session.chat] };
  delete next.estimate.demoSuit;
  const id = Math.max(...next.chat.map(line => line.id ?? 0), 0) + 1;
  next.chat.push({ id, author: 'Мастер', time: '', source: 'estimate', estimateVersion: next.estimate.version, estimateTotal: total,
    text: `Новая смета — ${new Intl.NumberFormat('ru-RU').format(total)} ₽. Подтвердите, пожалуйста, общую стоимость.` });
  return next;
}

export function createCalculatedOffer(session, selection) {
  const next = calculatedOrder(session, selection);
  const unpriced = selection.unpriced.flatMap((item, index) => item.unitPrice === null ? [{ key: 'custom-' + index, name: item.name, quantity: item.quantity }] : []);
  const changed = JSON.stringify(next.estimate.items) !== JSON.stringify(session.order.estimate.items);
  return { id: randomUUID(), kind: 'calculated', fromVersion: session.order.estimate.version,
    fromTotal: session.order.estimate.total, version: next.estimate.version, items: next.estimate.items,
    knownTotal: next.estimate.total, total: unpriced.length ? null : next.estimate.total,
    selection: structuredClone(selection), unpriced, changed,
    issues: selection.issues ?? [], transitions: selection.transitions ?? [],
    canApply: !unpriced.length && !selection.issues?.length && changed && canChangeEstimate(session) };
}

export function priceCalculatedOffer(session, id, prices) {
  const offer = session.estimateOffer;
  if (offer?.kind !== 'calculated' || offer.id !== id || offer.fromVersion !== session.order.estimate.version || offer.fromTotal !== session.order.estimate.total) throw new Error('Рассчитайте актуальную смету заново.');
  if (!prices || typeof prices !== 'object' || Object.keys(prices).some(key => !offer.unpriced.some(item => item.key === key))) throw new Error('Проверьте цены в расчёте.');
  const selection = structuredClone(offer.selection);
  for (const [key, value] of Object.entries(prices)) selection.unpriced[Number(key.slice(7))].unitPrice = value;
  return createCalculatedOffer(session, selection);
}

// Manual row amounts are provided explicitly by the master, never by the model.
function manuallyEditedOrder(session, rows) {
  if (!Array.isArray(rows) || !rows.length || rows.length > 10) throw new Error('В смете должно быть от 1 до 10 позиций.');
  const originalNames = new Set(session.order.estimate.items.map(([name]) => name));
  const edits = rows.map(row => {
    if (!Array.isArray(row) || ![2, 3].includes(row.length) || typeof row[0] !== 'string' || !row[0].trim() || row[0].length > 120 || !Number.isSafeInteger(row[1]) || row[1] <= 0 || row[1] > 10000000) throw new Error('Укажите название и целую стоимость позиции в рублях.');
    const [label, price, original] = row;
    const name = label.trim();
    const originalName = row.length === 2 ? (originalNames.has(name) ? name : null) : original;
    if (originalName !== null && !originalNames.has(originalName)) throw new Error('Позиция в исходной смете изменилась.');
    return { name, price, originalName };
  });
  if (new Set(edits.map(({ name }) => name.toLowerCase())).size !== edits.length) throw new Error('Названия позиций не должны повторяться.');
  const retained = edits.filter(({ originalName }) => originalName !== null);
  const renamed = new Map(retained.map(({ originalName, name }) => [originalName, name]));
  if (renamed.size !== retained.length) throw new Error('Исходные позиции не должны повторяться.');
  const removed = new Set(expandRemovedItems(session.order, [...originalNames].filter(name => !renamed.has(name))));
  const kept = edits.filter(({ originalName }) => !removed.has(originalName)).map(({ name, price }) => [name, price]);
  const total = kept.reduce((sum,[,price])=>sum+price,0);
  if (!kept.length || !Number.isSafeInteger(total) || total > 10000000) throw new Error('Проверьте итог сметы: от 1 до 10 000 000 ₽.');
  const next = structuredClone(session.order);
  next.previousEstimate = { total: next.estimate.total };
  next.estimate = { ...next.estimate, version: next.estimate.version + 1, items: kept, total,
    baseItems: structuredClone(kept), additions: [], customItems: [],
    itemDependencies: Object.fromEntries(Object.entries(next.estimate.itemDependencies ?? {})
      .filter(([child, parent]) => renamed.has(child) && renamed.has(parent) && !removed.has(child) && !removed.has(parent))
      .map(([child, parent]) => [renamed.get(child), renamed.get(parent)])) };
  delete next.estimate.demoSuit;
  next.chat = [...session.chat, { id: Math.max(0,...session.chat.map(line=>line.id??0))+1,
    author:'Мастер', time:'', source:'estimate', estimateVersion:next.estimate.version, estimateTotal:total,
    text:`Обновил смету №${next.estimate.version}. Общая стоимость — ${new Intl.NumberFormat('ru-RU').format(total)} ₽. Подтвердите состав и стоимость или отклоните смету.` }];
  return next;
}
export function createManualEstimateOffer(session, request) {
  if (session.busy || !canChangeEstimate(session) || session.order.purchaseReceipt) throw new Error('Редактирование доступно для неоплаченной сметы без операции на сверке.');
  if (request.version !== session.order.estimate.version || request.total !== session.order.estimate.total || (request.offerId ?? null) !== (session.estimateOffer?.id ?? null)) throw new Error('Смета изменилась. Откройте редактор заново.');
  const next = manuallyEditedOrder(session, request.items);
  return { id:randomUUID(), kind:'manual', fromVersion:session.order.estimate.version, fromTotal:session.order.estimate.total,
    version:next.estimate.version, items:next.estimate.items, rows:structuredClone(request.items), total:next.estimate.total, canApply:true };
}
