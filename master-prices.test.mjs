import test from 'node:test';
import assert from 'node:assert/strict';
import { masterPrices } from './master-prices.mjs';

const master = text => ({ author: 'Мастер', text });
const client = text => ({ author: 'Клиент', text });
const selected = new Map([['trousers', 1], ['jacket', 1]]);

test('джинсы сохраняют контекст торга и не меняют цену обычных брюк', () => {
  const quotes = masterPrices([master('Брюки за 8000'), master('Хорошо, джинсы будут стоить 14333'),
    client('Меня такая цена не устраивает'), master('Хорошо давайте за 10000'), client('Хорошо давайте')],
    new Map([['trousers', 1], ['джинсы', 1]]));
  assert.equal(quotes.get('джинсы').unitPrice, 10000);
  assert.equal(quotes.get('trousers').unitPrice, 8000);
});

test('безымянный торг продолжает тему мастера через несколько коротких реплик клиента', () => {
  const quotes = masterPrices([master('Брюки будут стоить 15666'), client('Мне не нравится такая цена'),
    master('Хорошо'), client('Можно дешевле?'), master('Давайте за 13000'), client('Да давайте')], selected);
  assert.equal(quotes.get('trousers').unitPrice, 13000);
  assert.equal(quotes.has('jacket'), false);
});

test('цена клиента не заменяет предложение мастера при торге', () => {
  const quotes = masterPrices([master('Брюки будут стоить 15666'), client('Давайте за 13000'), master('Нет, цена остаётся прежней')], selected);
  assert.equal(quotes.get('trousers').unitPrice, 15666);
});

test('при двух обсуждаемых изделиях безымянная сумма не относится произвольно к одному из них', () => {
  const quotes = masterPrices([master('Брюки за 15666, пиджак за 18000'), client('Мне не нравится такая цена'), master('Давайте за 13000')], selected);
  assert.equal(quotes.get('trousers').unitPrice, 15666);
  assert.equal(quotes.get('jacket').unitPrice, 18000);
});

test('переход к доставке или общей сумме не меняет цену последнего изделия', () => {
  for (const text of ['Доставка будет стоить 500 рублей', 'Весь заказ за 13000 рублей', 'Новая смета — 33666 ₽']) {
    const quotes = masterPrices([master('Брюки будут стоить 15666'), master(text)], selected);
    assert.equal(quotes.get('trousers').unitPrice, 15666, text);
  }
});

test('явно названное новое изделие переключает контекст торга', () => {
  const quotes = masterPrices([master('Брюки будут стоить 15666'), client('А пиджак?'),
    master('За 18000'), client('Дорого'), master('Хорошо, за 13000')], selected);
  assert.equal(quotes.get('trousers').unitPrice, 15666);
  assert.equal(quotes.get('jacket').unitPrice, 13000);
});
