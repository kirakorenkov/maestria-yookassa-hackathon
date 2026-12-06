import { requestedService } from './estimates.mjs';
import { customGarmentKey, garmentPattern, extraGarmentMentions } from './garment-names.mjs';

export const priceKey = name => requestedService(name).productId ?? customGarmentKey(name);

// Суммы читаются только из буквального текста мастера, а не из ответа модели.
export function masterPrices(history, selected, previousHistory = [], transitions = []) {
  const quotes = new Map();
  quotes.issues = [];
  const quantities = new Map(selected);
  let topicKeys = [];
  for (const line of [...previousHistory.filter(line => !/^Новая смета —/u.test(line.text)).map(line => ({ ...line, contextOnly: true })), ...history]) {
    const text = line.text ?? '';
    if (!line.contextOnly) for (const event of transitions.filter(event => event.messageId === line.id && event.quantity)) quantities.set(event.item, event.quantity);
    const named = [...text.matchAll(garmentPattern)].map(match => ({ key: priceKey(match[0]), index: match.index, end: match.index + match[0].length }));
    for (const ref of extraGarmentMentions(text, [...selected.keys()].filter(key => !/^[a-z_]+$/u.test(key)))) {
      if (!named.some(item => item.index === ref.index)) named.push(ref);
    }
    named.sort((a, b) => a.index - b.index);
    if (!['Клиент', 'Мастер'].includes(line.author)) continue;
    if (named.length) topicKeys = [...new Set(named.map(item => item.key))];
    // Безымянные реплики торга сохраняют предмет обсуждения обеих сторон.
    // Переход к другой услуге или общей сумме сбрасывает его.
    else if (/достав|пересыл|курьер|адрес|срок|предоплат|доплат|общ(?:ая|ую)\s+(?:сумм|стоимост)|весь\s+заказ|вс[её]\s+вместе|новая\s+смета/iu.test(text)) topicKeys = [];
    if (line.author === 'Клиент') continue;
    if (line.author !== 'Мастер') continue;
    if (line.contextOnly) continue;
    if (!named.length && topicKeys.length > 1 && /(?:за|по)\s+\d|\d\s*(?:₽|руб)/iu.test(text)) {
      quotes.issues = ['Уточните, к какому изделию относится новая цена мастера.'];
    }
    const targets = named.length ? named : topicKeys.length === 1 ? [{ key: topicKeys[0], index: 0, end: 0 }] : [];
    for (let index = 0; index < targets.length; index++) {
      const target = targets[index];
      if (!selected.has(target.key)) continue;
      const clause = text.slice(target.end, targets[index + 1]?.index ?? text.length).split(/[;!\n]/u)[0];
      const prefix = text.slice(Math.max(0, text.lastIndexOf('.', target.index) + 1), target.index);
      if (/(?:если|возможно|может|сколько|пример|допустим|не\s+(?:готов|могу|буду|стоит|сделаю))/iu.test(prefix + clause)) continue;
      const amounts = [...clause.matchAll(/(?:за\s+|по\s+|сто(?:ит|ить)\s+|обойд[её]тся\s+в\s+|стоимость\s*[:—-]?\s*|цен[а-яё]*\s*[:—-]?\s*)?(\d{1,3}(?:[ \u00a0\u202f]\d{3})+|\d+)(?:\s*(тыс(?:яч[а-яё]*)?\.?|к))?\s*(₽|руб[а-яё]*\.?|р\.)?/giu)]
        .filter(match => match[2] || match[3] || /^(?:за|по|сто(?:ит|ить)|обойд[её]тся|стоимость|цен)/iu.test(match[0]));
      if (amounts.length !== 1) continue;
      const match = amounts[0];
      let unitPrice = Number(match[1].replace(/\s/gu, '')) * (match[2] ? 1000 : 1);
      const explicit = prefix.match(/(?:^|\s)(\d+|один|одну|одни|два|две|три|четыре|пять)\s*$/iu)?.[1]?.toLowerCase();
      const countWords = { один: 1, одну: 1, одни: 1, два: 2, две: 2, три: 3, четыре: 4, пять: 5 };
      const quantity = explicit ? countWords[explicit] ?? Number(explicit) : quantities.get(target.key);
      // «Две рубашки за 4 000» — общая цена, «по 2 000» — цена за штуку.
      const total = /итого|всего|за\s+(?:обе|все|две|два|три|\d+)|общая\s+(?:цена|стоимость)/iu.test(prefix + clause) ||
        (quantity > 1 && /(?:две|два|три|\d+)\s*$/iu.test(prefix) && !/(?:^|\s)по\s|за\s+(?:штук|одн)|за\s*1\b/iu.test(clause));
      if (total) unitPrice /= quantity;
      if (!Number.isSafeInteger(unitPrice) || unitPrice <= 0 || unitPrice > 10000000) continue;
      quotes.set(target.key, { unitPrice, text, messageId: line.id });
      if (named.length) quotes.issues = [];
    }
  }
  return quotes;
}
