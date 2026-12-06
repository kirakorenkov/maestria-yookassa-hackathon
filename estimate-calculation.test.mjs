import assert from 'node:assert/strict';
import test from 'node:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { newSession } from './agent.mjs';
import { scenarios } from './scenarios.mjs';
import { calculateEstimate } from './estimate-calculation.mjs';
import { createCalculatedOffer, priceCalculatedOffer, validateEstimateOffer } from './estimates.mjs';
import { openOperationStore } from './operations.mjs';
import { requestedRemovals, expandRemovedItems } from './estimate-removals.mjs';
const base = scenarios.find(order => order.key === 'no-reply');
const selection = () => ({ items: [{ productId: 'jacket', quantity: 1 }], unpriced: [{ name: 'сорочка', quantity: 1, unitPrice: null }] });

test('джинсы после торга стоят 10000, даже если модель ошибочно выбрала брюки', async () => {
  const order = scenarios.find(order => order.key === 'old-estimate');
  const s = newSession(order);
  s.chat = [...s.chat, { id: 4, author: 'Клиент', text: 'Отмените жакет. Добавьте джинсы.' },
    { id: 5, author: 'Мастер', text: 'Хорошо, джинсы будут стоить 14333' },
    { id: 6, author: 'Клиент', text: 'Меня такая цена не устраивает' },
    { id: 7, author: 'Мастер', text: 'Хорошо давайте за 10000' },
    { id: 8, author: 'Клиент', text: 'Хорошо давайте' }];
  const draft = await calculateEstimate(s, async () => ({ items: [{ productId: 'trousers', quantity: 1 }], unpriced: [] }));
  assert.deepEqual(draft.items, [['Пошив: джинсы', 10000]]);
  assert.equal(draft.total, 10000);
  assert.equal(draft.priceSources[0].messageId, 7);
  const next = newSession(validateEstimateOffer(s, draft.id));
  const again = await calculateEstimate(next, async () => ({ items: [{ productId: 'trousers', quantity: 1 }], unpriced: [] }));
  assert.equal(again.total, 10000);
});

test('джинсы без цены не получают каталожный тариф брюк', async () => {
  const s = newSession(base);
  s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Добавьте джинсы.' }];
  const draft = await calculateEstimate(s, async () => ({ items: [{ productId: 'trousers', quantity: 1 }], unpriced: [] }));
  assert.equal(draft.total, null);
  assert.equal(draft.knownTotal, 1800);
  assert.equal(draft.unpriced[0].name, 'джинсы');
  assert.equal(draft.selection.items.length, 0);
});

test('джинсы и обычные брюки остаются разными позициями со своими ценами', async () => {
  const s = newSession(base);
  s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Добавьте джинсы и брюки.' },
    { id: 4, author: 'Мастер', text: 'Брюки за 13000, джинсы за 14333' },
    { id: 5, author: 'Клиент', text: 'Меня такая цена не устраивает' },
    { id: 6, author: 'Мастер', text: 'Джинсы сделаю за 10000' }];
  const draft = await calculateEstimate(s, async () => ({ items: [{ productId: 'trousers', quantity: 1 }], unpriced: [{ name: 'джинсы', quantity: 1 }] }));
  assert.equal(draft.total, 24800);
  assert.equal(draft.selection.items[0].unitPrice, 13000);
  assert.equal(draft.selection.unpriced[0].unitPrice, 10000);
});

test('замена жакета убирает пошив и связанную подкладку, сохраняет брюки и цену нового пиджака', async () => {
  const order = structuredClone(scenarios.find(order => order.key === 'old-estimate'));
  order.estimate.items.push(['Пошив брюк', 6000]);
  order.estimate.total = 21000;
  order.estimate.additions = [{ productId: 'trousers', quantity: 1, unitPrice: 6000 }];
  const s = newSession(order);
  s.chat = [...s.chat, { id: 4, author: 'Клиент', text: 'А можешь отменить пошив жакета и добавить пиджак' },
    { id: 5, author: 'Мастер', text: 'Пиджак будет стоить 8000' },
    { id: 6, author: 'Мастер', text: 'Да давайте уберу' }];
  const extract = async () => ({ items: [{ productId: 'trousers', quantity: 1 }, { productId: 'jacket', quantity: 1 }], unpriced: [] });
  const draft = await calculateEstimate(s, extract);
  assert.deepEqual(draft.removedItems, ['Пошив жакета', 'Подкладка']);
  assert.deepEqual(draft.items, [['Пошив брюк', 6000], ['Пошив пиджака', 8000]]);
  assert.equal(draft.total, 14000);
  assert.equal(s.order.estimate.total, 21000);
  const next = validateEstimateOffer(s, draft.id);
  assert.equal(next.estimate.version, 4);
  assert.deepEqual(next.estimate.itemDependencies, {});
  assert.equal((await calculateEstimate(newSession(next), extract)).total, 14000);
});

test('отмена всего изделия может дать пустую смету, отмена дочерней услуги сохраняет изделие', async () => {
  const order = scenarios.find(order => order.key === 'old-estimate');
  for (const [text, expected, total] of [
    ['Отмените жакет.', ['Пошив жакета', 'Подкладка'], 0],
    ['Подкладка не нужна.', ['Подкладка'], 12000],
    ['Не отменяйте жакет.', [], 15000],
    ['Если не успеете, отмените жакет.', [], 15000],
  ]) {
    const s = newSession(order);
    s.chat = [...s.chat, { id: 4, author: 'Клиент', text }];
    assert.deepEqual(requestedRemovals(order, s.chat.slice(order.chat.length)), expected, text);
    assert.equal((await calculateEstimate(s, async () => ({ items: [], unpriced: [] }))).total, total, text);
  }
});

test('связи работают каскадом и не удаляют услуги другого изделия', () => {
  const order = structuredClone(base);
  order.estimate.items = [['Пошив жакета', 12000], ['Подкладка', 3000], ['Обработка подкладки', 1000], ['Пошив платья', 18000], ['Подкладка платья', 2000]];
  order.estimate.itemDependencies = { 'Подкладка': 'Пошив жакета', 'Обработка подкладки': 'Подкладка', 'Подкладка платья': 'Пошив платья' };
  assert.deepEqual(expandRemovedItems(order, ['Пошив жакета']), ['Пошив жакета', 'Подкладка', 'Обработка подкладки']);
  assert.throws(() => expandRemovedItems(order, ['Неведомая услуга']), /удаляемые позиции/);
});

test('возврат изделия до применения возвращает и связанные услуги', () => {
  const order = scenarios.find(order => order.key === 'old-estimate');
  assert.deepEqual(requestedRemovals(order, [
    { author: 'Клиент', text: 'Отмените жакет.' }, { author: 'Клиент', text: 'Нет, оставьте жакет.' },
  ]), []);
});

test('старые сохранённые сметы получают связь подкладки с жакетом и сохраняют удаление после открытия базы', t => {
  const dir = mkdtempSync(join(tmpdir(), 'maestria-linked-'));
  const store = openOperationStore(join(dir, 'store.sqlite'));
  t.after(() => { store.close(); rmSync(dir, { recursive: true }); });
  const scenario = scenarios.find(order => order.key === 'old-estimate');
  const legacy = structuredClone(scenario);
  delete legacy.estimate.itemDependencies;
  const s = newSession(legacy);
  s.estimateOffer = createCalculatedOffer(s, { items: [{ productId: 'trousers', quantity: 1, unitPrice: 6000 }], unpriced: [] });
  store.applyEstimate(s, s.estimateOffer.id);
  const loaded = store.currentOrder(scenario);
  assert.equal(loaded.estimate.itemDependencies['Подкладка'], 'Пошив жакета');
  const next = newSession(loaded);
  next.estimateOffer = createCalculatedOffer(next, { items: [{ productId: 'trousers', quantity: 1, unitPrice: 6000 }], unpriced: [], removed: ['Пошив жакета'] });
  store.applyEstimate(next, next.estimateOffer.id);
  assert.deepEqual(store.currentOrder(scenario).estimate.items, [['Пошив брюк', 6000]]);
  assert.deepEqual(store.currentOrder(scenario).estimate.itemDependencies, {});
});
test('пиджак и сорочка: частичный расчёт → цена мастера → полный итог', () => {
  const s = newSession(base);
  s.estimateOffer = createCalculatedOffer(s, selection());
  assert.equal(s.estimateOffer.total, null);
  assert.equal(s.estimateOffer.knownTotal, 19800);
  assert.equal(s.estimateOffer.canApply, false);
  assert.throws(() => validateEstimateOffer(s, s.estimateOffer.id), /недостающие цены/);
  s.estimateOffer = priceCalculatedOffer(s, s.estimateOffer.id, { 'custom-0': 6000 });
  assert.equal(s.estimateOffer.total, 25800);
  const next = validateEstimateOffer(s, s.estimateOffer.id);
  assert.equal(next.estimate.total, 25800);
  assert.equal(next.estimate.version, 2);
  assert.equal(s.order.estimate.total, 1800);
  assert.equal(next.estimate.customItems[0].unitPrice, 6000);
});
test('две двойки имеют цену из каталога, модель не может прислать другую цену', () => {
  const s = newSession(base);
  const draft = createCalculatedOffer(s, { items: [{ productId: 'suit_two', quantity: 2 }], unpriced: [] });
  assert.equal(draft.total, 41800);
  assert.throws(() => createCalculatedOffer(s, { items: [{ productId: 'jacket', quantity: 1, price: 1 }], unpriced: [] }), /Проверьте/);
  for (const price of [-1, 0, 1.5, 10000001, '6000']) {
    s.estimateOffer = createCalculatedOffer(s, selection());
    assert.throws(() => priceCalculatedOffer(s, s.estimateOffer.id, { 'custom-0': price }), /корректную цену/);
  }
});
test('повторный расчёт сохраняет прежние цены новых услуг, не дублирует базу и меняет версию один раз', async () => {
  const s = newSession(base);
  const selected = selection(); selected.unpriced[0].unitPrice = 6000;
  s.estimateOffer = createCalculatedOffer(s, selected);
  const next = validateEstimateOffer(s, s.estimateOffer.id);
  const revised = newSession(next);
  revised.chat = [...revised.chat, { id: 10, author: 'Клиент', text: 'Хочу две сорочки и добавить пошив брюк.' }];
  const draft = await calculateEstimate(revised, async () => ({ items: [{ productId: 'jacket', quantity: 1 }, { productId: 'trousers', quantity: 1 }], unpriced: [{ name: 'сорочка', quantity: 2 }] }));
  assert.equal(draft.total, 39800);
  assert.equal(draft.version, 3);
  assert.equal(draft.items.filter(([label]) => label === 'Подгонка брюк').length, 1);
  assert.equal(next.estimate.total, 25800);
});
test('блокировка оплаты, новая версия и другая вкладка не дают применить старый расчёт', t => {
  const dir = mkdtempSync(join(tmpdir(), 'maestria-calc-'));
  const store = openOperationStore(join(dir, 'store.sqlite'));
  t.after(() => { store.close(); rmSync(dir, { recursive: true }); });
  const a = newSession(base), b = newSession(base);
  const selected = { items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] };
  a.estimateOffer = createCalculatedOffer(a, selected); b.estimateOffer = createCalculatedOffer(b, selected);
  store.applyEstimate(b, b.estimateOffer.id);
  assert.throws(() => store.applyEstimate(a, a.estimateOffer.id), /другой вкладке/);
  a.payment = { id: 'test', status: 'succeeded' };
  assert.throws(() => validateEstimateOffer(a, a.estimateOffer.id), /платёж/);
});
test('ошибка модели отзывает расчёт, а цена от модели для новой услуги отклоняется', async () => {
  const s = newSession(base);
  s.estimateOffer = createCalculatedOffer(s, { items: [], unpriced: [] });
  await assert.rejects(calculateEstimate(s, async () => { throw new Error('offline'); }), /offline/);
  assert.equal(s.estimateOffer, null); assert.equal(s.busy, false);
  await assert.rejects(calculateEstimate(s, async () => ({ items: [], unpriced: [{ name: 'сорочка', quantity: 1, unitPrice: 1 }] })), /мастером/);
  assert.equal(s.order.estimate.total, 1800);
});

test('названная сорочка не теряется, если модель пропустила её; отмена отзывает позицию', async () => {
  const s = newSession(base);
  s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Добавьте пошив пиджака и сорочки.' }];
  const extract = async () => ({ items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] });
  const draft = await calculateEstimate(s, extract);
  assert.equal(draft.total, null);
  assert.equal(draft.knownTotal, 19800);
  assert.equal(draft.unpriced[0].name, 'сорочка');
  s.chat = [...s.chat, { id: 4, author: 'Клиент', text: 'Сорочка не нужна.' }];
  assert.equal((await calculateEstimate(s, extract)).total, 19800);
});

test('цена рубашки берётся из реплики мастера, клиент не может её подменить', async () => {
  const s = newSession(base);
  s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Добавьте рубашку.' },
    { id: 4, author: 'Мастер', text: 'Готов сделать рубашку за 2 000 рублей.' },
    { id: 5, author: 'Клиент', text: 'Давайте рубашку за 1 рубль.' }];
  const draft = await calculateEstimate(s, async () => ({ items: [], unpriced: [] }));
  assert.equal(draft.total, 3800);
  assert.equal(draft.unpriced.length, 0);
  assert.equal(draft.canApply, true);
  assert.equal(draft.priceSources[0].messageId, 4);
  assert.equal(s.order.estimate.total, 1800);
  assert.equal(validateEstimateOffer(s, draft.id).estimate.customItems[0].unitPrice, 2000);
});

test('реплика со скриншота «Рубашка будет стоить 30000» задаёт цену без валюты и формы', async () => {
  for (const text of ['Рубашка будет стоить 30000', 'Рубашка будет стоить 30 000', 'Рубашка обойдётся в 30000']) {
    const order = structuredClone(base);
    order.estimate.items = [['Пошив жакета', 12000], ['Подкладка', 3000]];
    order.estimate.total = 15000;
    order.estimate.version = 3;
    const s = newSession(order);
    s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Можно ли ещё рубашку' },
      { id: 4, author: 'Мастер', text }, { id: 5, author: 'Клиент', text: 'Хорошо' }];
    const draft = await calculateEstimate(s, async () => ({ items: [], unpriced: [{ name: 'сорочка', quantity: 1 }] }));
    assert.equal(draft.total, 45000, text);
    assert.equal(draft.unpriced.length, 0, text);
    assert.equal(draft.priceSources[0].unitPrice, 30000, text);
    assert.equal(draft.canApply, true);
    assert.equal(s.order.estimate.total, 15000);
    assert.equal(validateEstimateOffer(s, draft.id).estimate.version, 4);
  }
});

test('последняя цена мастера заменяет старую, включая каталожную услугу', async () => {
  const s = newSession(base);
  s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Добавьте пиджак и рубашку.' },
    { id: 4, author: 'Мастер', text: 'Рубашка стоит 3000 ₽.' },
    { id: 5, author: 'Мастер', text: 'Пиджак за 15000 ₽, рубашка за 2000 ₽.' }];
  const draft = await calculateEstimate(s, async () => ({ items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] }));
  assert.equal(draft.total, 18800);
  const applied = newSession(validateEstimateOffer(s, draft.id));
  assert.equal((await calculateEstimate(applied, async () => ({ items: [{ productId: 'jacket', quantity: 1 }], unpriced: [] }))).total, 18800);
});

test('торг без повторения названия: брюки 15666 → 13000, костюм остаётся 40000', async () => {
  const order = structuredClone(base);
  order.estimate.items = [['Пошив костюма-двойки', 40000]];
  order.estimate.total = 40000;
  order.estimate.version = 3;
  const s = newSession(order);
  s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Добавьте ещё пошив брюк.' },
    { id: 4, author: 'Мастер', text: 'Брюки будут стоить 15666' },
    { id: 5, author: 'Клиент', text: 'Мне не нравится такая цена' },
    { id: 6, author: 'Мастер', text: 'Хорошо давайте за 13000' },
    { id: 7, author: 'Клиент', text: 'Да давайте' }];
  const draft = await calculateEstimate(s, async () => ({ items: [{ productId: 'trousers', quantity: 1 }], unpriced: [] }));
  assert.equal(draft.total, 53000);
  assert.equal(draft.selection.items[0].unitPrice, 13000);
  assert.equal(draft.priceSources[0].messageId, 6);
  assert.equal(draft.priceSources[0].text, 'Хорошо давайте за 13000');
  assert.equal(s.order.estimate.total, 40000);
  assert.equal(validateEstimateOffer(s, draft.id).estimate.total, 53000);
});

test('две рубашки: различаем общую цену и цену за штуку', async () => {
  for (const text of ['Две рубашки за 4000 ₽.', 'Рубашки по 2 000 рублей.', 'Две рубашки по 2 тыс. рублей.']) {
    const s = newSession(base);
    s.chat = [...s.chat, { id: 3, author: 'Клиент', text: 'Добавьте две рубашки.' }, { id: 4, author: 'Мастер', text }];
    const draft = await calculateEstimate(s, async () => ({ items: [], unpriced: [] }));
    assert.equal(draft.total, 5800, text);
    assert.equal(draft.selection.unpriced[0].unitPrice, 2000, text);
  }
});

test('контекстная цена без названия допустима только для одного изделия; вопросы не задают цену', async () => {
  for (const [client, master, total] of [
    ['Добавьте рубашку.', 'Сделаю за 2000 рублей.', 3800],
    ['Добавьте рубашку.', 'Рубашка за 2000 рублей подойдёт?', 3800],
    ['Добавьте рубашку.', 'Может, рубашка за 2000 рублей?', null],
    ['Добавьте рубашку.', 'Если ткань простая, рубашка за 2000 рублей.', null],
    ['Добавьте рубашку и пальто.', 'Сделаю за 2000 рублей.', null],
  ]) {
    const s = newSession(base);
    s.chat = [...s.chat, { id: 3, author: 'Клиент', text: client }, { id: 4, author: 'Мастер', text: master }];
    assert.equal((await calculateEstimate(s, async () => ({ items: [], unpriced: [] }))).total, total, master);
  }
});
