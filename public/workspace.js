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

export function orderFacts({ order, payment, refund, refundOffer, refundUncertain, operationConflict, confirmed, last }) {
  const amounts = [];
  const previous = !confirmed && !payment && (!last || last.reason === 'old_estimate') ? order.previousEstimate : null;
  const surcharge = order.estimate.items.find(([label]) => label === order.refundLine)?.[1];
  if (!operationConflict && payment?.status === 'succeeded' && typeof surcharge === 'number') {
    const paid = order.estimate.total;
    const returned = refund?.status === 'succeeded';
    const adjustment = refund?.total ?? refundOffer?.total ?? surcharge;
    const canceled = refund?.status === 'canceled';
    amounts.push(['Оплачено', paid], [returned ? 'Возвращено' : canceled ? 'Возврат отменён' : refundUncertain ? 'На сверке' : 'К возврату', adjustment],
      [returned || canceled ? 'Оплачено за пошив' : 'Останется за пошив', canceled ? paid : paid - adjustment]);
  } else if (previous && !operationConflict) {
    amounts.push(['Клиент подтвердил', previous.total], ['Текущая смета', order.estimate.total]);
  }
  return { evidenceId: refundOffer?.evidenceId ?? last?.evidenceId ?? previous?.evidenceId, amounts };
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const cases = {
  condition: 'Нужно уточнить условие клиента',
  'no-reply': 'Подготовить напоминание',
  'paid-receipt': 'Сверить оплату и найти чек',
  declined: 'Проверить прежнюю ссылку',
};

function orderLink(scenario, label, className, panel) {
  const link = element('a', label, className);
  const search = new URLSearchParams({ case: scenario.key });
  if (panel) search.set('panel', panel);
  link.href = '/?' + search;
  return link;
}

function priceItem(label, value) {
  const item = element('div');
  item.append(element('dt', label), element('dd', amount.format(value)));
  return item;
}

function jacketFeature(scenario) {
  const feature = element('article', '', 'jacket-feature');
  const copy = element('div', '', 'jacket-copy');
  const prices = element('dl', '', 'jacket-prices');
  prices.append(priceItem('Согласовано', scenario.previousTotal), priceItem('Новая цена', scenario.total));
  const photo = element('img', '', 'jacket-photo');
  photo.src = '/atelier-jacket.jpg';
  photo.alt = '';
  photo.width = 900;
  photo.height = 675;
  photo.fetchPriority = 'high';
  copy.append(element('h2', 'Смета на жакет выросла'), prices, element('p', 'Ждём согласия клиента.'),
    orderLink(scenario, 'Открыть заказ на жакет', 'primary'));
  feature.append(copy, photo);
  return feature;
}

function refundFeature(scenario) {
  const feature = element('article', '', 'refund-feature');
  const prices = element('dl', '', 'refund-prices');
  prices.append(priceItem('Оплачено', scenario.total), priceItem('Останется за пошив', scenario.total - scenario.refundTotal));
  feature.append(element('h2', scenario.label), element('p', 'После оплаты', 'refund-phase'),
    element('p', amount.format(scenario.refundTotal), 'refund-amount'), element('p', 'к возврату за срочность', 'refund-note'),
    prices, orderLink(scenario, 'Открыть сценарий возврата', 'secondary refund-link'));
  return feature;
}

export function renderMap(state) {
  const jacket = state.scenarios.find(scenario => scenario.key === 'old-estimate');
  const refund = state.scenarios.find(scenario => scenario.key === 'partial-refund');
  get('map-highlights').replaceChildren(jacketFeature(jacket), refundFeature(refund));
  const remaining = state.scenarios.filter(scenario => scenario !== jacket && scenario !== refund);
  const phases = state.phases.filter(phase => remaining.some(scenario => scenario.phase === phase)).map(phase => {
    const section = element('section', '', 'scenario-group');
    const list = element('ul');
    for (const scenario of remaining.filter(item => item.phase === phase)) {
      const row = element('li');
      const link = orderLink(scenario, '', 'scenario-row');
      link.append(element('strong', scenario.label), element('span', cases[scenario.key] ?? scenario.description, 'row-detail'),
        element('span', 'Открыть', 'row-action'));
      row.append(link);
      list.append(row);
    }
    section.append(element('h3', phase), list);
    return section;
  });
  get('other-scenarios').replaceChildren(...phases);
  get('map-view').hidden = false;
}

export function renderPanelChoices(scenarios) {
  for (const panel of ['chat', 'agent']) {
    const items = scenarios.map(scenario => {
      const row = element('li');
      const link = orderLink(scenario, '', 'panel-order-link', panel);
      link.append(element('strong', scenario.title), element('span', scenario.label, 'meta'));
      row.append(link);
      return row;
    });
    get(`${panel}-picker`).querySelector('ul').replaceChildren(...items);
  }
}

export function renderSummary(summary) {
  const metrics = [
    ['После возвратов', amount.format(summary.net)],
    ['Оплачено', amount.format(summary.paid)],
    ['Возвращено', amount.format(summary.refunded)],
    ['Ждут оплаты', String(summary.awaiting)],
  ];
  get('summary-metrics').replaceChildren(...metrics.map(([label, total]) => {
    const item = element('div');
    item.append(element('dt', label), element('dd', total));
    return item;
  }));
  get('summary-empty').hidden = summary.orders.length > 0;
  get('summary-orders').replaceChildren(...summary.orders.map(order => {
    const row = element('li');
    const link = orderLink(order, '', 'summary-order');
    const label = element('span', '', 'summary-order-label');
    label.append(element('strong', order.title), element('span', 'Заказ ' + order.id, 'meta'));
    const status = refundLabels[order.refundStatus] ?? paymentLabels[order.paymentStatus] ?? 'Согласование сметы';
    link.append(label, element('span', status, 'stage'), element('strong', amount.format(order.total)),
      element('span', 'Открыть', 'row-action'));
    row.append(link);
    return row;
  }));
  get('summary-view').hidden = false;
}
