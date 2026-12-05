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
  'old-estimate': ['Смета выросла на 3\u00a0000\u00a0₽', 'Ждём согласия на новую цену.'],
  'paid-receipt': ['Оплата и чек', 'Сверяем платёж на 2\u00a0500\u00a0₽.'],
  'partial-refund': ['Частичный возврат', '1\u00a0500\u00a0₽ за срочность к возврату.'],
  condition: ['Условное согласие', 'Нужно уточнить условие клиента.'],
  'no-reply': ['Клиент молчит', 'Готовим напоминание.'],
  declined: ['Оплата не прошла', 'Проверяем прежнюю ссылку.'],
};

function cardLink(scenario, featured) {
  const [title, description] = cases[scenario.key] ?? [scenario.label, scenario.description];
  const link = element('a', '', featured ? 'journey-card featured' : 'journey-card compact');
  link.href = '/?case=' + encodeURIComponent(scenario.key);
  const context = featured ? scenario.title : scenario.phase;
  link.append(element('span', context, 'case-context'), element('h3', title), element('p', description));
  const arrow = element('span', '', 'case-arrow');
  arrow.setAttribute('aria-hidden', 'true');
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 20 20');
  path.setAttribute('d', 'M5.5 14.5l9-9m-6 0h6v6');
  svg.append(path);
  arrow.append(svg);
  link.append(arrow);
  return link;
}

export function renderMap(state) {
  const featuredKeys = new Set(['old-estimate', 'paid-receipt', 'partial-refund']);
  const phases = state.phases.map((phase, index) => {
    const section = element('section', '', 'journey-phase');
    const title = element('h2', phase);
    title.id = 'phase-' + index;
    section.setAttribute('aria-labelledby', title.id);
    const entries = state.scenarios.filter(item => item.phase === phase);
    const featured = entries.find(item => featuredKeys.has(item.key)) ?? entries[0];
    section.append(title);
    if (featured) section.append(cardLink(featured, true));
    return section;
  });
  get('journey').replaceChildren(...phases);
  get('other-scenarios').replaceChildren(...state.scenarios.filter(item => !featuredKeys.has(item.key)).map(item => cardLink(item, false)));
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
