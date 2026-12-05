export const phases = ['До оплаты', 'Оплата', 'После оплаты'];

const transcript = (lines, start = 1) =>
  lines.map(([author, time, text], index) => ({ id: index + start, author, time, text }));

export const scenarios = [
  {
    key: 'condition', label: 'Условное согласие', phase: phases[0], id: 'М-042', title: 'Пошив платья',
    description: 'Клиент согласен на срочность, если ткань его. Агент выделит условие и дождётся подтверждения сметы.',
    estimate: {
      version: 2, total: 20000,
      items: [['Пошив платья', 18000], ['Срочность', 2000], ['Материал', 'Ткань клиента']],
    },
    chat: [
      ['Мастер', '12:04', 'Пошив платья — 18 000 ₽.'],
      ['Клиент', '12:05', 'А если нужно к субботе?'],
      ['Мастер', '12:06', 'К субботе успею, если ткань уже есть. За срочность +2 000 ₽.'],
      ['Клиент', '12:07', 'Да, давайте, если ткань моя.'],
    ],
  },
  {
    key: 'old-estimate', label: 'Старая смета', phase: phases[0], id: 'М-057', title: 'Пошив жакета',
    description: 'Клиент сказал «да» на 12 000 ₽. Итог вырос до 15 000 ₽. Агент остановит оплату до нового согласия.',
    previousEstimate: { total: 12000, evidenceId: 2 },
    estimate: {
      version: 3, total: 15000,
      items: [['Пошив жакета', 12000], ['Подкладка', 3000]],
    },
    chat: [
      ['Мастер', '13:10', 'Пошив жакета стоит 12 000 ₽.'],
      ['Клиент', '13:11', 'Подтверждаю 12 000 ₽.'],
      ['Мастер', '13:14', 'Магазин ткани подтвердил подкладку. Вместе с ней новая смета — 15 000 ₽.'],
    ],
  },
  {
    key: 'no-reply', label: 'Клиент молчит', phase: phases[0], id: 'М-065', title: 'Подгонка брюк',
    description: 'Мастер назвал цену, клиент ещё не ответил. Агент подготовит текст, который мастер сможет отправить сам.',
    estimate: { version: 1, total: 1800, items: [['Подгонка брюк', 1800]] },
    chat: [
      ['Клиент', '10:10', 'Здравствуйте! Можно укоротить брюки?'],
      ['Мастер', '10:14', 'Да, подгонка стоит 1 800 ₽. Подойдёт?'],
    ],
  },
  {
    key: 'paid-receipt', label: 'Оплата и чек', phase: phases[1], id: 'М-068', title: 'Подгонка платья',
    description: 'Условия согласованы. Агент создаст тестовую ссылку, проверит оплату и найдёт чек этого заказа.',
    estimate: { version: 1, total: 2500, items: [['Подгонка платья', 2500]] },
    chat: [
      ['Клиент', '11:20', 'Можно подогнать платье по талии?'],
      ['Мастер', '11:30', 'Да, подгонка и примерка обойдутся в 2 500 ₽.'],
      ['Клиент', '11:31', 'Подтверждаю 2 500 ₽. Хочу оплатить.'],
    ],
  },
  {
    key: 'declined', label: 'Оплата не прошла', phase: phases[1], id: 'М-061', title: 'Ремонт пальто',
    description: 'Тестовая карта отклонена. Если ЮKassa ждёт оплату, агент оставит прежнюю ссылку для другой карты.',
    estimate: { version: 1, total: 4500, items: [['Замена молнии', 4500]] },
    chat: [
      ['Клиент', '14:20', 'Нужно заменить молнию на пальто.'],
      ['Мастер', '14:22', 'Замена молнии стоит 4 500 ₽ вместе с работой.'],
      ['Клиент', '14:23', 'Сумма 4 500 ₽ подходит, хочу оплатить.'],
    ],
  },
  {
    key: 'partial-refund', label: 'Частичный возврат', phase: phases[2], id: 'М-076', title: 'Пошив юбки',
    description: 'Клиент оплатил 9 500 ₽, затем отказался от срочности. Агент предложит вернуть только доплату.',
    estimate: { version: 2, total: 9500, items: [['Пошив юбки', 8000], ['Срочность', 1500]] },
    refundLine: 'Срочность',
    chat: [
      ['Мастер', '12:10', 'Пошив юбки — 8 000 ₽. К пятнице добавится 1 500 ₽ за срочность.'],
      ['Клиент', '12:15', 'Подтверждаю 9 500 ₽ с доплатой за срочность.'],
    ],
    afterPayment: [
      ['Клиент', '14:06', 'Мероприятие перенесли. Юбку шьём, но срочность отменяем. Можно вернуть доплату?'],
    ],
  },
].map(order => ({
  ...order,
  chat: transcript(order.chat),
  ...(order.afterPayment && { afterPayment: transcript(order.afterPayment, order.chat.length + 1) }),
}));

const jacket = scenarios.find(scenario => scenario.key === 'old-estimate');
scenarios.push({ ...jacket, key: 'atelier-order', id: 'М-081', label: 'Заказ из каталога', fullJourney: true,
  initialEstimate: { version: 2, total: jacket.previousEstimate.total, items: [jacket.estimate.items[0]] } });

export const order = scenarios[0];
export const scenarioList = scenarios.filter(scenario => !scenario.fullJourney).map(({ key, label, phase, id, title, description, estimate, previousEstimate, refundLine }) => ({
  key, label, phase, id, title, description, total: estimate.total,
  ...(previousEstimate && { previousTotal: previousEstimate.total }),
  ...(refundLine && { refundTotal: estimate.items.find(([item]) => item === refundLine)?.[1] }),
}));
