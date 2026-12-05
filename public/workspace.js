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

export function orderFacts({ order, payment, refund, refundOffer, refundUncertain, operationConflict, confirmed, last, journal = [], journey }) {
  const amounts = [];
  const showPrevious = !order.fullJourney || journey?.step === 'revised';
  const previous = showPrevious && !confirmed && !payment && (order.fullJourney || !last || last.reason === 'old_estimate') ? order.previousEstimate : null;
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
  const refundEvidence = refund && journal.findLast(event => event.tool === 'Qwen' && event.result === 'refund_rush');
  return { evidenceId: refundOffer?.evidenceId ?? refundEvidence?.evidenceId ?? last?.evidenceId ?? previous?.evidenceId, amounts };
}

function element(tag, text, className) {
  const node = document.createElement(tag);
  if (text) node.textContent = text;
  if (className) node.className = className;
  return node;
}

const cases = {
  condition: ['Уточнить условие', 'M4 5h16v11H9l-5 4zm5 5 2 2 4-4'],
  'no-reply': ['Подготовить напоминание', 'M12 6v6l4 2 M12 3a9 9 0 1 1 0 18 9 9 0 0 1 0-18Z'],
  'paid-receipt': ['Найти чек', 'M6 3l2 2 2-2 2 2 2-2 2 2 2-2v18l-2-2-2 2-2-2-2 2-2-2-2 2zm3 6h6m-6 4h6'],
  declined: ['Сверить статус платежа', 'M4 10a8 8 0 1 1 2 7M4 5v5h5'],
};

const chevron = 'm10 6 6 6-6 6';

function linkIcon(pathData, className) {
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  const path = document.createElementNS(svg.namespaceURI, 'path');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('class', className);
  svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', pathData);
  svg.append(path);
  return svg;
}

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

function jacketScene() {
  const scene = element('div', '', 'atelier-scene');
  scene.setAttribute('aria-hidden', 'true');
  const layers = element('div', '', 'atelier-layers');
  const photo = element('img', '', 'jacket-photo');
  photo.src = '/atelier-blazer.webp';
  photo.alt = '';
  photo.width = 760;
  photo.height = 760;
  photo.fetchPriority = 'high';
  layers.append(element('div', '', 'atelier-frame'), element('div', '', 'atelier-footing'), photo);
  scene.append(layers);

  const canTilt = matchMedia('(hover: hover) and (pointer: fine) and (prefers-reduced-motion: no-preference)');
  scene.addEventListener('pointermove', event => {
    if (!canTilt.matches || event.pointerType !== 'mouse') return;
    const box = scene.getBoundingClientRect();
    scene.style.setProperty('--tilt-x', `${(0.5 - (event.clientY - box.top) / box.height) * 13}deg`);
    scene.style.setProperty('--tilt-y', `${((event.clientX - box.left) / box.width - 0.5) * 17}deg`);
  });
  scene.addEventListener('pointerleave', () => {
    scene.style.removeProperty('--tilt-x');
    scene.style.removeProperty('--tilt-y');
  });
  return scene;
}

function jacketFeature(scenario) {
  const feature = element('article', '', 'jacket-feature glass-panel');
  const copy = element('div', '', 'jacket-copy');
  const prices = element('dl', '', 'jacket-prices');
  prices.append(priceItem('Согласовано', scenario.previousTotal), priceItem('Новая цена', scenario.total));
  copy.append(element('h2', 'Смета на жакет выросла'), prices, element('p', 'Ждём согласия клиента.'),
    orderLink(scenario, 'Открыть заказ на жакет', 'primary glass'));
  feature.append(copy, jacketScene());
  return feature;
}

function refundFeature(scenario) {
  const feature = element('article', '', 'refund-feature glass-panel');
  const material = element('img', '', 'refund-material');
  material.src = '/atelier-materials.webp';
  material.alt = '';
  material.width = 420;
  material.height = 384;
  const prices = element('dl', '', 'refund-prices');
  prices.append(priceItem('Оплачено', scenario.total), priceItem('Останется за пошив', scenario.total - scenario.refundTotal));
  feature.append(element('h2', scenario.label), element('p', 'После оплаты', 'refund-phase'),
    element('p', amount.format(scenario.refundTotal), 'refund-amount'), element('p', 'к возврату за срочность', 'refund-note'),
    prices, orderLink(scenario, 'Открыть сценарий возврата', 'secondary glass refund-link'), material);
  return feature;
}

export function renderMap(state) {
  const jacket = state.scenarios.find(scenario => scenario.key === 'old-estimate');
  const refund = state.scenarios.find(scenario => scenario.key === 'partial-refund');
  get('map-highlights').replaceChildren(jacketFeature(jacket), refundFeature(refund));
  const remaining = state.scenarios.filter(scenario => scenario !== jacket && scenario !== refund);
  const phases = state.phases.filter(phase => remaining.some(scenario => scenario.phase === phase)).map(phase => {
    const section = element('section', '', 'scenario-group glass-panel');
    const list = element('ul');
    for (const scenario of remaining.filter(item => item.phase === phase)) {
      const row = element('li');
      const link = orderLink(scenario, '', 'scenario-link');
      const [description, symbol] = cases[scenario.key] ?? [scenario.description, chevron];
      const copy = element('div', '', 'scenario-copy');
      copy.append(element('strong', scenario.label), element('span', description));
      link.append(linkIcon(symbol, 'scenario-symbol'), copy, linkIcon(chevron, 'link-chevron'));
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
    link.append(label, element('span', status, 'stage'), element('strong', amount.format(order.total)), linkIcon(chevron, 'link-chevron'));
    row.append(link);
    return row;
  }));
  get('summary-view').hidden = false;
}
