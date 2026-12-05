export const amount = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
});

const get = id => document.getElementById(id);
const paymentLabels = {
  pending: 'Ожидает оплаты', waiting_for_capture: 'Ожидает завершения',
  succeeded: 'Оплачено', canceled: 'Платёж отменён', uncertain: 'Требуется сверка',
};
const refundLabels = { pending: 'Возврат обрабатывается', succeeded: 'Часть суммы возвращена',
  canceled: 'Возврат отменён', uncertain: 'Требуется сверка возврата' };

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

function cardLink(title, description, href) {
  const link = element('a', '', 'journey-card');
  link.href = href;
  link.append(element('h3', title), element('p', description));
  return link;
}

export function renderMap(state) {
  const phases = state.phases.map(phase => {
    const section = element('section', '', 'journey-phase');
    section.append(element('h2', phase));
    for (const scenario of state.scenarios.filter(item => item.phase === phase)) {
      section.append(cardLink(scenario.label, scenario.description, '/?case=' + scenario.key));
    }
    if (phase === state.phases.at(-1)) {
      section.append(cardLink('Сводка заказов', 'Проверенные оплаты, возвраты и итог по текущему запуску демо.', '/?view=summary'));
    }
    return section;
  });
  get('journey').replaceChildren(...phases);
  get('map-view').hidden = false;
}

export function renderSummary(summary) {
  const metrics = [
    ['Оплачено', amount.format(summary.paid)],
    ['Возвращено', amount.format(summary.refunded)],
    ['После возвратов', amount.format(summary.net)],
    ['Ждут оплаты', String(summary.awaiting)],
  ];
  get('summary-metrics').replaceChildren(...metrics.map(([label, total]) => {
    const item = element('div', '', 'card');
    item.append(element('dt', label), element('dd', total));
    return item;
  }));
  get('summary-empty').hidden = summary.orders.length > 0;
  get('summary-orders').replaceChildren(...summary.orders.map(order => {
    const row = element('li');
    const link = element('a', '', 'summary-order');
    link.href = '/?case=' + order.key;
    const label = element('span', '', 'summary-order-label');
    label.append(element('strong', order.title), element('span', 'Заказ ' + order.id, 'meta'));
    const status = refundLabels[order.refundStatus] ?? paymentLabels[order.paymentStatus] ?? 'Согласование сметы';
    link.append(label, element('span', status, 'stage'), element('strong', amount.format(order.total)));
    row.append(link);
    return row;
  }));
  get('summary-view').hidden = false;
}
