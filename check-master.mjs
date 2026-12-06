import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newSession } from './agent.mjs';
import { scenarios } from './scenarios.mjs';
import { converse } from './conversation.mjs';
import { calculateEstimate, createEstimateModelClient } from './estimate-calculation.mjs';
import { priceCalculatedOffer } from './estimates.mjs';
import { openOperationStore } from './operations.mjs';
const url = process.env.MODEL_URL ?? 'http://127.0.0.1:8087', model = process.env.MODEL_NAME ?? 'qwen3-8b';
const directory = mkdtempSync(join(tmpdir(), 'maestria-live-estimate-'));
const store = openOperationStore(join(directory, 'state.sqlite'));
const noDialogueModel = () => assert.fail('Автоответы мастера выключены');
const deps = { store, classify: noDialogueModel, speak: noDialogueModel, decide: noDialogueModel };
const extract = createEstimateModelClient(url, model);
const base = scenarios.find(order => order.key === 'no-reply');
try {
  for (const [text, total] of [ ['Добавьте пошив пиджака', 19800], ['Давай 2 костюмов двоек', 41800], ['Да, можно ещё брюки сшить?', 9800] ]) {
    const s = newSession({ ...structuredClone(base), id: base.id + '-' + total });
    const reply = await converse(s, { text }, deps);
    console.log('Клиент: ' + reply.text);
    assert.equal(s.estimateOffer, null); assert.equal(s.order.estimate.total, 1800);
    await converse(s, { text: 'Да, согласен' }, deps);
    assert.equal(s.order.estimate.total, 1800);
    const offer = await calculateEstimate(s, extract);
    console.log('Состав: ' + JSON.stringify(offer.selection));
    assert.equal(offer.total, total);
    assert.equal(s.order.estimate.total, 1800);
    const next = store.applyEstimate(s, offer.id);
    assert.equal(next.estimate.total, total); assert.equal(s.payment, null);
    console.log(`Расчёт по кнопке: ${total} ₽. Применение: версия ${next.estimate.version}.`);
  }
  const s = newSession({ ...structuredClone(base), id: base.id + '-shirt' });
  await converse(s, { text: 'Сколько будет стоить пошив ещё пиджака?' }, deps);
  const reply = await converse(s, { text: 'я согласен а если еще добавить пошив сорочки?' }, deps);
  console.log('Ручная реплика со скриншота: ' + reply.text);
  assert.equal(reply.author, 'Клиент');
  assert.equal(s.order.estimate.total, 1800); assert.equal(s.estimateOffer, null);
  const offer = await calculateEstimate(s, extract);
  console.log('Состав расчёта: ' + JSON.stringify(offer.selection));
  assert.equal(offer.total, null); assert.equal(offer.knownTotal, 19800);
  assert.equal(offer.unpriced.length, 1);
  s.estimateOffer = priceCalculatedOffer(s, offer.id, { [offer.unpriced[0].key]: 6000 });
  assert.equal(s.estimateOffer.total, 25800);
  const next = store.applyEstimate(s, s.estimateOffer.id);
  assert.equal(next.estimate.total, 25800);
  console.log('Тестовый мастер явно указал 6 000 ₽ за сорочку. Применён итог 25 800 ₽. Сумма не являлась тарифом модели.');
  const quoted = newSession({ ...structuredClone(base), id: base.id + '-master-price' });
  await converse(quoted, { text: 'Добавьте пошив рубашки.' }, deps);
  await converse(quoted, { author: 'Мастер', text: 'Готов сделать рубашку за 2000 рублей.' }, deps);
  const priced = await calculateEstimate(quoted, extract);
  assert.equal(priced.total, 3800);
  assert.equal(priced.unpriced.length, 0);
  assert.equal(priced.priceSources[0].text, 'Готов сделать рубашку за 2000 рублей.');
  assert.equal(quoted.order.estimate.total, 1800);
  assert.equal(store.applyEstimate(quoted, priced.id).estimate.total, 3800);
  console.log('Реплика мастера → рубашка 2 000 ₽, итог 3 800 ₽, поля цены нет. Проверено с живой Qwen.');
  const replacementBase = structuredClone(scenarios.find(order => order.key === 'old-estimate'));
  replacementBase.id += '-replace-jacket';
  replacementBase.estimate.items.push(['Пошив брюк', 6000]);
  replacementBase.estimate.total = 21000;
  replacementBase.estimate.additions = [{ productId: 'trousers', quantity: 1, unitPrice: 6000 }];
  const replacement = newSession(replacementBase);
  await converse(replacement, { text: 'А можешь отменить пошив жакета и добавить пиджак' }, deps);
  await converse(replacement, { author: 'Мастер', text: 'Пиджак будет стоить 8000' }, deps);
  await converse(replacement, { author: 'Мастер', text: 'Да давайте уберу' }, deps);
  const replacementOffer = await calculateEstimate(replacement, extract);
  console.log('Замена жакета: ' + JSON.stringify(replacementOffer.items));
  assert.deepEqual(Object.fromEntries(replacementOffer.items), { 'Пошив брюк': 6000, 'Пошив пиджака': 8000 });
  assert.equal(replacementOffer.total, 14000);
  const replaced = store.applyEstimate(replacement, replacementOffer.id);
  assert.equal(store.currentOrder(replacementBase).estimate.total, 14000);
  assert.equal(replaced.estimate.version, 4);
  console.log('Жакет и связанная подкладка удалены, брюки сохранены. Применено 14 000 ₽, версия 4.');
  const bargainingBase = structuredClone(base);
  bargainingBase.id += '-bargaining';
  bargainingBase.estimate = { version: 3, total: 40000, items: [['Пошив костюма-двойки', 40000]] };
  const bargaining = newSession(bargainingBase);
  for (const [author, text] of [['Клиент', 'Добавьте ещё пошив брюк.'], ['Мастер', 'Брюки будут стоить 15666'],
    ['Клиент', 'Мне не нравится такая цена'], ['Мастер', 'Хорошо давайте за 13000'], ['Клиент', 'Да давайте']]) {
    await converse(bargaining, { author, text }, deps);
  }
  const bargained = await calculateEstimate(bargaining, extract);
  assert.equal(bargained.total, 53000);
  assert.equal(bargained.priceSources.find(quote => quote.key === 'trousers').unitPrice, 13000);
  assert.equal(store.applyEstimate(bargaining, bargained.id).estimate.total, 53000);
  console.log('Торг без названия: брюки 15 666 → 13 000 ₽. Костюм 40 000 ₽ сохранён, итог 53 000 ₽.');
  const jeansBase = structuredClone(scenarios.find(order => order.key === 'old-estimate'));
  jeansBase.id += '-jeans';
  const jeans = newSession(jeansBase);
  for (const [author, text] of [['Клиент', 'Отмените жакет. Добавьте джинсы.'],
    ['Мастер', 'Хорошо, джинсы будут стоить 14333'], ['Клиент', 'Меня такая цена не устраивает'],
    ['Мастер', 'Хорошо давайте за 10000'], ['Клиент', 'Хорошо давайте']]) {
    await converse(jeans, { author, text }, deps);
  }
  const jeansOffer = await calculateEstimate(jeans, extract);
  assert.deepEqual(jeansOffer.items, [['Пошив: джинсы', 10000]]);
  assert.equal(jeansOffer.total, 10000);
  assert.equal(jeansOffer.priceSources.find(quote => quote.key === 'джинсы').unitPrice, 10000);
  const appliedJeans = store.applyEstimate(jeans, jeansOffer.id);
  assert.equal(appliedJeans.estimate.customItems[0].unitPrice, 10000);
  assert.equal((await calculateEstimate(newSession(appliedJeans), extract)).total, 10000);
  console.log('Джинсы 14 333 → 10 000 ₽; название сохранено, тариф брюк 8 000 ₽ не подставлен. Применение и повторный расчёт пройдены.');
  console.log('Живая Qwen: 3 расчёта и точная переписка со скриншота пройдены. Вызовов MCP нет.');
} finally { store.close(); rmSync(directory, { recursive: true }); }
