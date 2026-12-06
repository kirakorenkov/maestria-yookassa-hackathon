import { garmentPattern, customGarmentKey, extraGarmentMentions } from './garment-names.mjs';
import { requestedService, serviceCatalog, baseEstimateItems } from './estimates.mjs';
import { expandRemovedItems } from './estimate-removals.mjs';

const cancel = /отмен|убер|убир|исключ|не\s+(?:нуж|надо|хочу|будем)|вместо|замен/iu;
const guarded = /если|возможно|пока\s+не|не\s+(?:отмен|убира|убер|исключ)|не\s+надо\s+(?:отмен|убир)/iu;
const agree = /^(?:да[,\s]*)?(?:хорошо[,\s]*)?(?:давайте|давай|добавляйте|добавляй|соглас(?:ен|на)|подходит|подойд[её]т|подтверждаю|хорошо|да)[.!\s]*$/iu;
const quantityWords = { один: 1, одну: 1, одни: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5, шесть: 6, семь: 7, восемь: 8, девять: 9, десять: 10 };

function namedItems(text, extracted) {
  const result = [...text.matchAll(garmentPattern)].map(match => {
    const productId = requestedService(/костюм/iu.test(match[0]) ? text.slice(match.index) : match[0]).productId;
    return { key: productId ?? customGarmentKey(match[0]), productId, name: customGarmentKey(match[0]), index: match.index };
  });
  // Неизвестное каталогу имя, предложенное моделью, допустимо только с опорой
  // на буквальное упоминание в переписке. Суммы модель не определяет.
  for (const ref of extraGarmentMentions(text, extracted.unpriced.map(item => customGarmentKey(item.name)))) {
    const { key, index } = ref;
    if (result.some(ref => ref.key === key)) continue;
    result.push({ key, productId: null, name: key, index });
  }
  return result.sort((a, b) => a.index - b.index);
}

function quantity(text, ref, previousRef, previousQuantity = 1) {
  const prefix = text.slice(previousRef?.index ?? 0, ref.index);
  const amount = prefix.match(/(?:^|\s)(\d+|один|одну|одни|два|две|три|четыре|пять|шесть|семь|восемь|девять|десять)\s*(?:пар[а-яё]*\s+)?$/iu)?.[1]?.toLowerCase();
  if (!amount) return previousQuantity;
  return quantityWords[amount] ?? Number(amount);
}

// Хронологический журнал договорённостей. Пропуск изделия моделью не является
// его отменой: удалить позицию можно только по явной реплике клиента.
export function composeEstimate(order, discussion, extracted, removed) {
  extracted = { ...extracted, unpriced: [...extracted.unpriced, ...(order.estimate.customItems ?? [])] };
  const rows = new Map();
  const issues = [];
  const transitions = [];
  const base = baseEstimateItems(order);
  for (const item of order.estimate.additions ?? (order.estimate.demoSuit ? [{ productId: order.estimate.demoSuit, quantity: 1 }] : [])) {
    rows.set(item.productId, { ...item, key: item.productId, name: serviceCatalog[item.productId]?.label });
  }
  for (const item of order.estimate.customItems ?? []) {
    const key = customGarmentKey(item.name);
    rows.set(key, { key, name: key, quantity: item.quantity, unitPrice: item.unitPrice });
  }
  let topic = [];
  let proposed = [];
  let explicitlyCleared = false;
  const baseFor = ref => base.find(([label]) => !removed.includes(label) && namedItems(label, { unpriced: [] }).some(name => name.key === ref.key));
  const change = (action, ref, line, amount) => {
    if (action === 'remove') {
      if (!rows.has(ref.key)) {
        const original = baseFor(ref);
        if (original && !removed.includes(original[0])) removed.push(original[0]);
      }
      rows.delete(ref.key);
    }
    else {
      const old = rows.get(ref.key);
      rows.set(ref.key, { ...old, key: ref.key, ...(ref.productId && { productId: ref.productId }), name: ref.name,
        quantity: amount ?? old?.quantity ?? 1, unitPrice: old?.unitPrice ?? null });
    }
    transitions.push({ action, item: ref.key, quantity: rows.get(ref.key)?.quantity, messageId: line.id, text: line.text });
  };
  for (const line of discussion) {
    if (!['Клиент', 'Мастер'].includes(line.author)) continue;
    const refs = namedItems(line.text, extracted);
    if (refs.length) topic = refs;
    else if (/достав|курьер|адрес|срок|общая\s+сумма|весь\s+заказ|вс[её]\s+вместе/iu.test(line.text)) { topic = []; proposed = []; }
    if (line.author === 'Мастер') {
      if (!refs.length && !topic.length && /(?:за|сто(?:ит|ить))\s+\d|\d\s*(?:₽|руб)/iu.test(line.text)) {
        issues.push('Не удалось определить изделие, к которому относится цена мастера. Уточните его название.');
      }
      if (refs.length) proposed = refs.map((ref, index) => ({ ...ref, baseOnly: !rows.has(ref.key) && Boolean(baseFor(ref)), quantity: quantity(line.text, ref, refs[index - 1], rows.get(ref.key)?.quantity) }));
      continue;
    }
    if (guarded.test(line.text)) continue;
    for (const part of line.text.split(/[.!?;,]|\s+и\s+(?=добав)/iu)) {
      if (/добав(?:ить|ьте|им)\s+\S|сшить|пошив/iu.test(part) && !namedItems(part, extracted).length) {
        issues.push('Не удалось распознать добавляемое изделие. Уточните его название.');
      }
    }
    if (!refs.length) {
      const count = line.text.match(/^(?:теперь|лучше|нужно|давайте|сделайте|оставьте)\s+(?:только\s+)?(\d+|один|одну|одни|два|две|три|четыре|пять)(?:\s+(?:штук[а-яё]*|шт|пар[а-яё]*))?[.!\s]*$/iu)?.[1]?.toLowerCase();
      if (count) {
        if (topic.length === 1) change('quantity', topic[0], line, quantityWords[count] ?? Number(count));
        else issues.push('Уточните, количество какого изделия нужно изменить.');
        proposed = [];
      } else if (cancel.test(line.text) && !/цен|дорог|нрав|устраив/iu.test(line.text)) {
        if (topic.length === 1) change('remove', topic[0], line);
        else issues.push('Уточните, какое изделие нужно убрать.');
        proposed = [];
      } else if (agree.test(line.text.trim())) {
        for (const ref of proposed) if (!ref.baseOnly) change('add', ref, line, ref.quantity);
        proposed = [];
      }
      continue;
    }
    for (let index = 0; index < refs.length; index++) {
      const ref = refs[index];
      if (ref.key === 'доставка' && !/добав|включ|закаж|оформ|нуж|хочу/iu.test(line.text)) continue;
      // Каждое изделие относится к своей части фразы: «убрать жакет и добавить пиджак».
      const prefix = line.text.slice(refs[index - 1]?.index ?? 0, ref.index);
      const after = line.text.slice(ref.index, refs[index + 1]?.index ?? line.text.length);
      const before = prefix.split(/[.!?;,]|\s+и\s+/iu).at(-1);
      const removal = cancel.test(before) || /не\s+(?:нуж|надо|хочу)/iu.test(after);
      if (removal) { change('remove', ref, line); proposed = proposed.filter(item => item.key !== ref.key); explicitlyCleared = true; continue; }
      const existingBase = base.find(([label]) => {
        const names = namedItems(label, { unpriced: [] });
        return names.some(name => name.key === ref.key) && !removed.includes(label) &&
          !( /подгон|укорот|ремонт/iu.test(label) && /пошив|сшить|добав|ещ[её]/iu.test(line.text)) &&
          !/ещ[её]|дополн|нов(?:ый|ую|ые)/iu.test(line.text);
      });
      if (existingBase) continue;
      let amount = quantity(line.text, ref, refs[index - 1], rows.get(ref.key)?.quantity);
      if (/ещ[её]\s+(?:одн|дв|три|\d)/iu.test(before) && rows.has(ref.key)) amount += rows.get(ref.key).quantity;
      change('add', ref, line, amount);
    }
    proposed = [];
  }
  removed = expandRemovedItems(order, removed);
  for (const [key, row] of rows) {
    const label = row.productId ? serviceCatalog[row.productId]?.label : order.estimate.customItems?.find(item => customGarmentKey(item.name) === key)?.label;
    if (removed.includes(label) || removed.includes(`${label} × ${row.quantity}`)) rows.delete(key);
  }
  // Пустой результат после неопределённого диалога не выдаётся за согласованную отмену.
  if (!rows.size && !base.some(([label]) => !removed.includes(label)) && !explicitlyCleared && !removed.length) {
    issues.push('Не удалось определить состав заказа. Уточните, какое изделие нужно включить.');
  }
  if (!rows.size && !base.some(([label]) => !removed.includes(label))) {
    const lastRemoval = Math.max(-1, ...transitions.filter(event => event.action === 'remove').map(event => discussion.findIndex(line => line.id === event.messageId)));
    if (discussion.some((line, index) => index > lastRemoval && line.author === 'Мастер' && /(?:за|сто(?:ит|ить))\s+\d|\d\s*(?:₽|руб)/iu.test(line.text))) {
      issues.push('Мастер назвал цену, но изделие не определено. Уточните состав заказа перед применением.');
    }
  }
  if (proposed.some(ref => !ref.baseOnly && !rows.has(ref.key))) issues.push('Мастер предложил изделие. Уточните, нужно ли включить его в смету.');
  const items = [], unpriced = [];
  for (const row of rows.values()) {
    if (row.productId) items.push({ productId: row.productId, quantity: row.quantity, ...(row.unitPrice !== null && row.unitPrice !== undefined && { unitPrice: row.unitPrice }) });
    else unpriced.push({ name: row.name, quantity: row.quantity, unitPrice: row.unitPrice ?? null });
  }
  const basePriceTargets = base.flatMap(([label]) => removed.includes(label) ? [] :
    namedItems(label, { unpriced: [] }).filter(ref => !rows.has(ref.key)).map(ref => ({ key: ref.key, label })));
  return { items, unpriced, removed, basePriceTargets, issues: [...new Set(issues)], transitions };
}
