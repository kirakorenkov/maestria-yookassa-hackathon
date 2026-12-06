import { amount, orderFacts, paymentAmounts, renderMap, renderSummary } from './workspace.js';

const get = id => document.getElementById(id);
const action = get('action');
const pay = get('pay');
const stage = get('stage');
const message = get('assistant-message');
const error = get('error');
const reset = get('reset');
const extra = get('extra');
const refundReview = get('refund-review');
let workspaceView = 'chat';
let estimateEdit = null;
const scenarioPicker = get('scenario-picker');
const chat = get('chat-panel');
const chatScroll = get('chat-scroll');
const chatError = get('chat-error');
const messageForm = get('message-form');
const messageInput = get('client-message');
const analyzeMessage = get('analyze-message');
const authorButtons = [...document.querySelectorAll('[data-chat-author]')];
let messageAuthor = 'Клиент';
function fitChatViewport() {
  const viewport = window.visualViewport;
  const height = viewport?.height ?? window.innerHeight;
  const inset = Math.max(0, window.innerHeight - height - (viewport?.offsetTop ?? 0));
  chat.style.setProperty('--chat-height', height + 'px');
  chat.style.setProperty('--keyboard-inset', inset + 'px');
  chat.classList.toggle('compact-chat', height < 450);
}
window.visualViewport?.addEventListener('resize', fitChatViewport);
window.visualViewport?.addEventListener('scroll', fitChatViewport);
window.addEventListener('resize', fitChatViewport);
fitChatViewport();
let current;
let busy = false;
let activeIntent = null;
let paymentCapabilities;
let capabilitiesLoading = false;
let capabilitiesError = false;
let paymentTimer;
let checkingPayment = false;
const preparationFailures = new Set();

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
const content = get('content');
let leavingPage;

document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || link.target || link.hasAttribute('download') || leavingPage || reduceMotion.matches ||
      event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
      link.origin !== location.origin || link.pathname !== location.pathname || link.hash || link.href === location.href) return;
  event.preventDefault();
  leavingPage = content.animate([{ opacity: 1 }, { opacity: .14, transform: 'translateY(-6px)' }],
    { duration: 115, easing: 'ease-in', fill: 'forwards' });
  leavingPage.onfinish = () => location.assign(link.href);
});

window.addEventListener('pageshow', event => {
  if (event.persisted) {
    leavingPage?.cancel();
    leavingPage = undefined;
  }
});

function setWorkspaceView(view, focus = false) {
  workspaceView = view;
  get('order-view').dataset.view = view;
  get('workspace-layout').hidden = view === 'activity';
  get('agent-panel').hidden = view !== 'activity';
  for (const button of document.querySelectorAll('[data-workspace-view]')) button.setAttribute('aria-pressed', String(button.dataset.workspaceView === view));
  if (focus && view === 'chat') messageInput.focus();
  if (view === 'details') get('order-details').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
function openPanel(panel, focusInput = false) {
  setWorkspaceView(panel === chat ? 'chat' : 'activity', focusInput);
  if (panel === chat) chatScroll.scrollTop = chatScroll.scrollHeight;
}
for (const trigger of document.querySelectorAll('[data-workspace-view]')) trigger.addEventListener('click', () => setWorkspaceView(trigger.dataset.workspaceView));

const actionCapabilities = {
  confirm: 'createPayment', retry: 'createPayment', check: 'readPayment', receipt: 'receipts',
  prepare_refund: 'createRefund', prepare_chat_refund: 'createRefund', show_refund: 'createRefund', check_refund: 'readRefund',
};
const capabilityLabels = {
  createPayment: 'создание платежа', readPayment: 'проверка оплаты', receipts: 'проверка чека',
  createRefund: 'создание возврата', readRefund: 'проверка возврата',
};

function canRunAction(name) {
  const required = actionCapabilities[name];
  return !required || Boolean(paymentCapabilities?.[required]);
}

function renderCapabilities(configured) {
  const notice = get('mcp-capabilities');
  notice.hidden = !configured;
  if (!configured) return;
  if (!paymentCapabilities) {
    notice.textContent = capabilitiesError ? 'Каталог MCP ЮKassa недоступен. Обновите страницу для повторной проверки.' :
      'Проверяем доступные операции ЮKassa…';
    return;
  }
  const available = [];
  const unavailable = [];
  for (const [capability, label] of Object.entries(capabilityLabels)) {
    (paymentCapabilities[capability] ? available : unavailable).push(label);
  }
  notice.hidden = false;
  notice.textContent = 'MCP ЮKassa подключён' + (current?.shopId ? ` · магазин ${current.shopId}` : '') + '. ' +
    (available.length ? `Доступно: ${available.join(', ')}. ` : '') +
    (unavailable.length ? `Недоступно: ${unavailable.join(', ')}.` : '');
}

async function loadCapabilities() {
  capabilitiesLoading = true;
  capabilitiesError = false;
  try {
    const response = await fetch('/api/capabilities');
    if (!response.ok) throw new Error();
    ({ capabilities: paymentCapabilities } = await response.json());
  } catch {
    capabilitiesError = true;
  } finally {
    capabilitiesLoading = false;
    if (current) render(current);
  }
}

const results = {
  estimate_ready: 'Черновик сметы готов',
  estimate_review: 'Черновик требует проверки мастера',
  condition: 'Согласие с условием',
  old_estimate: 'Согласие на прежнюю сумму',
  missing_consent: 'Нужно подтверждение',
  agreed: 'Согласие на текущую сумму',
  pending: 'Ожидает подтверждения',
  succeeded: 'Подтверждён',
  canceled: 'Отменён',
  waiting_for_capture: 'Ожидает завершения',
  unavailable: 'Чек пока не получен',
  refund_rush: 'Просьба вернуть доплату',
  refund_ready: 'Подготовлено предложение возврата',
  refund_review: 'Нужна сверка',
  refund_history: 'Есть предыдущие возвраты',
  no_refunds: 'Возвратов по платежу пока нет',
};
const qwenOutcomes = {
  condition: 'Уточните условие с клиентом перед отправкой сметы на оплату.',
  old_estimate: 'Запросите у клиента согласие на текущую сумму.',
  missing_consent: 'Оплату можно подготовить после подтверждения сметы клиентом.',
  agreed: 'Согласие относится к этому заказу. Сумма берётся из сметы.',
  estimate_ready: 'Модель выделила изменения в переписке. Проверьте позиции и цены перед отправкой.',
  estimate_review: 'Проверьте цены или уточните состав заказа перед отправкой.',
  refund_rush: 'Клиент сохраняет заказ и просит вернуть доплату за срочность.',
  refund_ready: 'Сверьте сумму и подтвердите возврат отдельной кнопкой.',
  refund_review: 'Уточните, какую услугу нужно отменить и какой платёж относится к заказу.',
};
const receiptStatus = {
  succeeded: 'Тестовый чек подтверждён.',
  pending: 'Тестовый чек ещё обрабатывается.',
  canceled: 'ЮKassa сообщила об отмене чека.',
  unavailable: 'ЮKassa пока не вернула тестовый чек.',
};

function renderMessages(order, { evidenceId, paid, stale, estimateOffer, refundOffer, refund, refundUncertain, last }) {
  get('review-content').replaceChildren();
  const lines = [...order.chat];
  if (paid && order.afterPayment) lines.push(...order.afterPayment);
  get('messages').replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    const info = document.createElement('p');
    const author = document.createElement('strong');
    const time = document.createElement('span');
    const text = document.createElement('p');
    info.className = 'message-info';
    item.className = 'message' + (line.author === 'Клиент' ? ' client' : '');
    if (line.id && (refundOffer?.evidenceIds ?? [evidenceId]).includes(line.id)) {
      item.classList.add('evidence');
      const marker = document.createElement('span');
      marker.className = 'evidence-label';
      marker.textContent = stale ? 'Прежняя цена' : 'Реплика для проверки';
      info.append(marker);
    }
    author.textContent = line.author;
    time.textContent = line.time;
    text.textContent = line.text;
    info.prepend(author, time);
    item.append(info, text);
    return item;
  }));
  if (paid && (refundOffer || refund || refundUncertain || (last?.reason === 'refund_review' && !/^(Переписка обновлена|После сообщения мастера)/u.test(last.message)))) {
    const card = document.createElement('li');
    card.className = 'estimate-proposal';
    const heading = document.createElement('strong');
    heading.textContent = refund?.status === 'succeeded' ? 'Возврат завершён' : refundOffer ? 'Возврат готов к проверке' : 'Проверка возврата';
    const info = document.createElement('p');
    info.textContent = refundUncertain ? 'Результат запроса неизвестен. Нужна сверка, повторный возврат запрещён.' :
      refund?.status === 'succeeded' ? `ЮKassa подтвердила возврат ${amount.format(refund.total)}. Осталось оплачено ${amount.format(order.estimate.total - refund.total)}.` :
      refund?.status === 'pending' ? `Возврат ${amount.format(refund.total)} обрабатывается ЮKassa.` :
      refund?.status === 'canceled' ? 'ЮKassa сообщила об отмене возврата. Проверьте операцию.' :
      refundOffer ? `Предлагается вернуть ${amount.format(refundOffer.total)}: ${refundOffer.label}. Деньги ещё не возвращались.` : last.message;
    card.append(heading, info);
    if (refundOffer && !refund && !refundUncertain) {
      const reference = document.createElement('p'); reference.className = 'meta';
      reference.textContent = 'Проверьте позиции и подтвердите в разделе «Заказ и оплата».';
      const button = document.createElement('button'); button.type = 'button'; button.className = 'primary';
      button.dataset.refundAction = 'show_refund'; button.textContent = 'Посмотреть возврат'; button.disabled = busy;
      card.append(reference, button);
    } else if (refund?.status === 'pending' || (refundUncertain && current?.canCheckRefund)) {
      const button = document.createElement('button'); button.type = 'button'; button.className = 'primary';
      button.dataset.refundAction = 'check_refund'; button.textContent = 'Проверить возврат'; button.disabled = busy;
      card.append(button);
    }
    get('messages').append(card);
  }
  if (estimateOffer) {
    const proposal = document.createElement('li');
    proposal.className = 'estimate-proposal';
    const heading = document.createElement('strong');
    heading.textContent = 'Расчёт сметы · версия ' + estimateOffer.version;
    const items = document.createElement('dl');
    for (const [label, value] of estimateOffer.items) {
      const name = document.createElement('dt');
      const price = document.createElement('dd');
      name.textContent = label;
      price.textContent = typeof value === 'number' ? amount.format(value) : value;
      items.append(name, price);
    }
    const total = document.createElement('p');
    total.className = 'proposal-total';
    total.textContent = estimateOffer.issues?.length && !estimateOffer.items.length ? 'Расчёт требует уточнения' :
      estimateOffer.total === null ? 'Известная часть ' + amount.format(estimateOffer.knownTotal) : 'Итого ' + amount.format(estimateOffer.total);
    const status = document.createElement('p');
    status.className = 'meta';
    status.textContent = estimateOffer.issues?.length ? estimateOffer.issues.join(' ') : estimateOffer.unpriced?.length ? 'Мастеру нужно указать недостающие цены за одно изделие' :
      !estimateOffer.changed ? 'Состав сметы не изменился' : estimateOffer.canApply ? 'Мастер: проверьте состав и отправьте смету клиенту' : 'Сначала нужна сверка оплаты';
    proposal.append(heading, items, total, status);
    if (estimateOffer.removedItems?.length) {
      const note = document.createElement('p');
      note.className = 'meta';
      note.textContent = 'Убрано из сметы: ' + estimateOffer.removedItems.join(', ');
      proposal.append(note);
    }
    for (const source of estimateOffer.priceSources ?? []) {
      const note = document.createElement('p');
      note.className = 'meta';
      note.textContent = 'Цена из сообщения мастера: «' + source.text + '»';
      proposal.append(note);
    }
    for (const item of estimateOffer.unpriced ?? []) {
      const label = document.createElement('label');
      label.textContent = item.name + (item.quantity > 1 ? `, ${item.quantity} шт.` : '') + ' · цена за шт., ₽';
      const input = document.createElement('input');
      input.type = 'number'; input.min = '1'; input.max = '10000000'; input.step = '1'; input.inputMode = 'numeric';
      input.dataset.estimatePrice = item.key;
      label.append(input); proposal.append(label);
    }
    if (estimateOffer.kind === 'calculated') {
      const button = document.createElement('button');
      button.type = 'button'; button.className = 'primary';
      button.dataset.estimateAction = estimateOffer.unpriced.length ? 'price_estimate' : 'accept_estimate_change';
      button.textContent = estimateOffer.unpriced.length ? 'Учесть цены' : 'Отправить смету клиенту';
      button.disabled = busy || (!estimateOffer.unpriced.length && !estimateOffer.canApply);
      proposal.append(button);
    }
    const edit = document.createElement('button'); edit.type='button'; edit.className='secondary'; edit.textContent='Редактировать смету'; edit.dataset.editEstimate='true'; edit.disabled=busy;
    proposal.append(edit);
    get('review-content').append(proposal);
    const note = document.createElement('li'); note.className = 'agent-note';
    const label = document.createElement('p'); label.textContent = 'Расчёт сметы готов. Проверьте изменения перед применением.';
    const open = document.createElement('button'); open.type = 'button'; open.className = 'secondary'; open.dataset.reviewAction = 'open'; open.textContent = 'Посмотреть смету';
    note.append(label, open); get('messages').append(note);
  }
  if (!lines.length && !estimateOffer && !refundOffer) {
    const empty = document.createElement('li'); empty.className = 'conversation-empty';
    empty.textContent = paid ? 'Напишите, какую вещь клиент хочет вернуть. Сумму возьмём из оплаченного чека.' : 'Обсудите состав и цены с клиентом, затем рассчитайте смету.';
    get('messages').prepend(empty);
  }
}

function renderConsent(state) {
  const consent=state.estimateConsent;
  if (!consent || consent.status==='unsent' || state.payment || state.estimateOffer) return;
  const node=(tag,text,cls)=>{const e=document.createElement(tag); if(text)e.textContent=text;if(cls)e.className=cls;return e;};
  const card=node('li','','consent-card');
  card.append(node('p', 'Смета от мастера · версия '+consent.version, 'section-caption'));
  if (consent.status==='waiting') {
    card.append(node('h3','Решение клиента'));
    const items=node('dl','','consent-items');
    for(const[label,value]of state.order.estimate.items){items.append(node('dt',label),node('dd',amount.format(value)));}
    card.append(items,node('p',amount.format(consent.total),'consent-total'),node('p','Подтвердите стоимость и состав или отклоните смету для обсуждения.','meta'));
    const controls=node('div','','consent-controls');
    for(const[decision,label,cls]of [['accepted','Подтвердить смету','primary'],['rejected','Отклонить','secondary']]){
      const button=node('button',label,cls);button.type='button';button.dataset.consentDecision=decision;button.disabled=busy;controls.append(button);
    }
    card.append(controls);
  } else {
    card.append(node('h3',consent.status==='accepted'?'Клиент подтвердил смету':consent.status==='rejected'?'Клиент отклонил смету':'Условия требуют уточнения'));
    card.append(node('p',consent.status==='accepted'?amount.format(consent.total)+' · ссылка на оплату появится в заказе.':'Обсудите изменения. Мастер составит и отправит новую смету.','meta'));
    const button=node('button',consent.status==='accepted'?'Перейти к оплате':'Обсудить изменения','secondary');button.type='button';button.dataset.consentNavigate=consent.status==='accepted'?'details':'chat';card.append(button);
  }
  const timeline = get('messages');
  const index = state.order.chat.findIndex(line => line.id === consent.timelineMessageId);
  const anchor = index >= 0 ? timeline.children[index] : null;
  if (anchor) anchor.after(card);
  else timeline.append(card);
}

function renderReview(state) {
  const {order, refundOffer, refund, refundUncertain, estimateOffer} = state;
  const canReviewRefund = Boolean(refundOffer && !refund && !refundUncertain);
  const visible = canReviewRefund || Boolean(estimateOffer);
  get('review-panel').hidden = !visible;
  get('review-count').hidden = !visible;
  get('review-title').textContent = canReviewRefund ? 'Подтверждение возврата' : 'Новая смета';
  refundReview.hidden = !canReviewRefund;
  if (!canReviewRefund) return;
  get('refund-description').textContent = 'Возвращаем только выбранные позиции:';
  const rows = [...(refundOffer.items ?? [{ label: refundOffer.label, total: refundOffer.total }]).map(item => [item.label.replace(/ \[позиция \d+\]$/u, ''), item.total]),
    ['К возврату', refundOffer.total], ['Останется оплачено', order.estimate.total - refundOffer.total]];
  get('refund-breakdown').replaceChildren(...rows.map(([label, value]) => {
    const row=document.createElement('div'), dt=document.createElement('dt'), dd=document.createElement('dd');
    dt.textContent=label; dd.textContent=amount.format(value); row.append(dt,dd); return row;
  }));
  get('refund-reference').textContent = (order.purchaseReceipt ? 'Чек №' + (order.purchaseReceipt.number ?? order.purchaseReceipt.id) + '\n' : '') + refundOffer.paymentId;
  refundReview.dataset.confirmationId = refundOffer.confirmationId ?? '';
  const confirm = get('confirm-refund');
  confirm.textContent = busy ? 'Обрабатываем…' : 'Вернуть ' + amount.format(refundOffer.total);
  confirm.disabled = busy || !canRunAction('show_refund');
}

const eventLabels = {
  create_payment: 'Создал платёж', get_payment: 'Сверил оплату', get_receipts: 'Проверил чек',
  get_refunds: 'Сверил историю возвратов', create_refund: 'Отправил возврат', get_refund: 'Сверил возврат',
};

function renderJournal(events, lines) {
  const journal = get('journal');
  const previous = new Map([...journal.querySelectorAll('details')].map(row => [row.dataset.event, row.open]));
  const latestQwen = events.findLastIndex(event => event.tool === 'Qwen');
  get('empty-log').hidden = events.length > 0;
  get('agent-button').classList.toggle('has-events', events.length > 0);
  journal.replaceChildren(...events.map((event, index) => {
    const row = document.createElement('li');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const body = document.createElement('div');
    const name = document.createElement('code');
    const result = document.createElement('p');
    const evidence = event.evidenceId && lines.findLast(line => line.id === event.evidenceId);
    details.dataset.event = `${index}-${event.tool}-${event.result}`;
    details.open = previous.get(details.dataset.event) ?? (index === latestQwen);
    summary.textContent = eventLabels[event.tool] ?? (event.tool === 'Qwen' ?
      results[event.result] ?? 'Разобрал переписку' : event.tool);
    name.textContent = event.tool;
    const label = event.tool === 'get_receipts' && event.result === 'pending' ? 'Чек обрабатывается' :
      event.tool === 'Qwen' && event.result === 'refund_review' ? 'Возврат не предложен' : results[event.result] ?? event.result;
    result.className = 'event-result';
    const status = document.createElement('span');
    status.textContent = label;
    const duration = document.createElement('span');
    duration.className = 'event-duration';
    duration.textContent = (event.ms / 1000).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + '\u00a0с';
    result.append(name, status, duration);
    body.className = 'event-detail';
    if (evidence) {
      const quote = document.createElement('blockquote');
      quote.textContent = `«${evidence.text}»`;
      body.append(quote);
    }
    if (event.tool === 'Qwen') {
      const explanation = document.createElement('p');
      explanation.textContent = qwenOutcomes[event.result] ?? 'Модель разобрала переписку. Проверьте вывод перед действием.';
      body.append(explanation);
    }
    body.append(result);
    details.append(summary, body);
    row.append(details);
    return row;
  }));
}

function render(state) {
  current = state;
  const { order, confirmed, payment, uncertain, last, receipt, journal, canRestart, paymentsEnabled,
    draft, refundOffer, refund, refundUncertain, canCheckPayment, canCheckRefund, operationConflict, operationEstimate } = state;
  const paid = payment?.status === 'succeeded';
  const consent = state.estimateConsent;
  const consentStatus = consent?.status ?? 'unsent';
  get('decision-caption').textContent = paid ? 'Оплата и возвраты' : 'Согласование сметы';
  const { evidenceId, amounts } = orderFacts(state);
  const stale = amounts.length === 2;
  get('purchases-link').hidden = state.publicPreview;
  get('demo-mode').textContent = state.publicPreview && !paymentsEnabled ? 'Публичное демо · Qwen' : !paymentsEnabled ? 'Проверка переписки' : paymentCapabilities ?
    'ЮKassa · тестовый магазин' + (state.shopId ? ' ' + state.shopId : '') :
    capabilitiesError ? 'ЮKassa · подключение недоступно' : 'ЮKassa · проверяем подключение…';
  renderCapabilities(paymentsEnabled);
  get('scenario-switch').hidden = Boolean(order.purchaseReceipt);
  scenarioPicker.value = order.key;
  scenarioPicker.disabled = busy;
  const chatPosition = chatScroll.scrollTop;
  renderMessages(order, { evidenceId, paid, stale, estimateOffer: state.estimateOffer,
    refundOffer, refund, refundUncertain, last });
  renderConsent(state);
  chatScroll.scrollTop = chatPosition;
  renderReview(state);
  renderJournal(journal, [...order.chat, ...(order.afterPayment ?? [])]);
  get('order-id').textContent = order.purchaseReceipt ? 'Чек №' + (order.purchaseReceipt.number ?? order.purchaseReceipt.id) : 'Заказ ' + order.id;
  get('order-title').textContent = order.purchaseReceipt ? 'Покупка' : order.title;
  get('order-back').href = order.purchaseReceipt ? '/?view=purchases' : '/';
  get('order-back').textContent = order.purchaseReceipt ? '← Все покупки' : '← Все сценарии';
  get('map-link').removeAttribute('aria-current'); get('purchases-link').removeAttribute('aria-current');
  get(order.purchaseReceipt ? 'purchases-link' : 'map-link').setAttribute('aria-current','page');
  get('chat-context').textContent = order.purchaseReceipt ? 'Чек №' + (order.purchaseReceipt.number ?? order.purchaseReceipt.id) + ' · ' + order.estimate.items.length + ' поз. · ' + amount.format(order.estimate.total) : 'Переписка с клиентом · учебный заказ';
  get('chat-action-hint').textContent = paid ? 'Возврат — по просьбе клиента' : 'Смета — после обсуждения цен';
  document.title = order.title + ' — Maestria';
  get('estimate-title').textContent = order.purchaseReceipt ? 'Позиции чека' : state.estimateOffer ? 'Смета до изменений' : 'Состав заказа';
  get('estimate-version').textContent = 'Версия ' + order.estimate.version;
  get('estimate-total').textContent = amount.format(order.estimate.total);
  get('estimate').replaceChildren(...order.estimate.items.map(([label, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = typeof value === 'number' ? amount.format(value) : value;
    row.classList.toggle('is-adjustment', paid && label === order.refundLine);
    row.append(term, description);
    return row;
  }));
  const decisionAmounts = get('decision-amounts');
  const financeAmounts = paid ? paymentAmounts(state) : amounts;
  decisionAmounts.hidden = financeAmounts.length === 0;
  decisionAmounts.replaceChildren(...financeAmounts.map(([label, total]) => {
    const row = document.createElement('div');
    const caption = document.createElement('dt');
    const sum = document.createElement('dd');
    caption.textContent = label;
    sum.textContent = amount.format(total);
    row.append(caption, sum);
    return row;
  }));

  const canceled = payment?.status === 'canceled';
  const awaiting = Boolean(payment && !paid && !canceled && !uncertain);
  const retry = canceled && !uncertain;
  const receiptAction = paid && receipt?.status !== 'succeeded';
  const canPay = awaiting && !operationConflict && payment.status === 'pending' && Boolean(payment.link);
  const reconcilePayment = uncertain && canCheckPayment;
  const reconcileRefund = refundUncertain && canCheckRefund;

  const draftAvailable = order.key === 'no-reply' && last?.reason === 'missing_consent' && !confirmed;
  const refundCase = paid;
  const refundPaid = refund?.status === 'succeeded';
  const needsReview = operationConflict || uncertain || refundUncertain || canceled || refund?.status === 'canceled';
  messageForm.hidden = false;
  messageInput.readOnly = busy;
  get('calculate-estimate').disabled = busy || paid;
  get('calculate-estimate').hidden = paid;
  get('calculate-estimate').hidden ||= Boolean(order.purchaseReceipt);
  get('prepare-chat-refund').hidden = !paid || Boolean(refund || refundUncertain);
  get('prepare-chat-refund').disabled = busy;
  get('send-estimate').hidden = paid || Boolean(payment) || uncertain || operationConflict || Boolean(state.estimateOffer) || ['waiting','accepted'].includes(consentStatus);
  get('send-estimate').disabled = busy || !order.estimate.total;
  get('edit-estimate').hidden = Boolean(order.purchaseReceipt || uncertain || refundUncertain || operationConflict || refund || (payment && payment.status !== 'canceled'));
  get('edit-estimate').disabled = busy;
  for (const control of get('estimate-editor').querySelectorAll('button,input')) control.disabled=busy;
  if (estimateEdit && (estimateEdit.orderId!==order.id || estimateEdit.version!==order.estimate.version)) { estimateEdit=null; get('estimate-editor').hidden=true; }
  get('calculate-estimate').textContent = busy && activeIntent === 'calculate_estimate' ? 'Qwen разбирает переписку…' : 'Составить смету';
  messageInput.placeholder = messageAuthor === 'Клиент' ? 'Сообщение клиента…' : 'Ответ мастера…';
  get('message-label').textContent = messageAuthor === 'Клиент' ? 'Сообщение клиента' : 'Сообщение мастера';
  for (const button of authorButtons) {
    button.disabled = busy;
    button.setAttribute('aria-pressed', String(button.dataset.chatAuthor === messageAuthor));
  }
  analyzeMessage.disabled = busy || !messageInput.value.trim();
  analyzeMessage.textContent = busy && activeIntent === 'chat_message' ? 'Отправляем…' : 'Отправить';

  const total = amount.format(order.estimate.total);
  const nextStage = operationConflict || uncertain || refundUncertain ? 'Нужна сверка' :
    refundPaid ? (refund.total === order.estimate.total ? 'Оплата возвращена' : 'Частичный возврат') : refund?.status === 'pending' ? 'Возврат в обработке' :
    refundOffer && !refund ? 'Ждёт подтверждения мастера' :
    paid ? 'Оплачено ' + total : canceled ? 'Платёж отменён' :
    awaiting ? 'Ожидает оплаты' : state.estimateOffer ? 'Мастер готовит смету' : consentStatus === 'waiting' ? 'Ожидает ответа клиента' : consentStatus === 'rejected' ? 'Смета отклонена' : consentStatus === 'needs_review' ? 'Нужно уточнить смету' : consentStatus === 'accepted' ? 'Смета подтверждена' : draftAvailable ? 'Смета не отправлена' :
    stale ? 'Ждём подтверждения ' + total : last?.reason === 'agreed' ? 'Цена подтверждена' :
    last ? 'Подтверждение сметы' : 'Проверьте смету';
  if (stage.textContent !== nextStage) {
    const totalStart = nextStage.search(/\d[\d\s]*₽/);
    if (totalStart < 0) {
      stage.textContent = nextStage;
    } else {
      const sum = document.createElement('span');
      sum.className = 'stage-amount';
      sum.textContent = nextStage.slice(totalStart);
      stage.replaceChildren(nextStage.slice(0, totalStart), sum);
    }
    if (!reduceMotion.matches) {
      stage.getAnimations().forEach(animation => animation.cancel());
      stage.animate([{ opacity: .52, transform: 'translateY(4px)' }, { opacity: 1, transform: 'none' }],
        { duration: 230, easing: 'cubic-bezier(.2, .75, .25, 1)' });
    }
  }
  get('decision').dataset.state = needsReview ? 'review' : paid ? 'paid' : '';
  message.textContent = operationConflict ? 'В журнале есть операция по версии ' + operationEstimate.version + ' на ' +
    amount.format(operationEstimate.total) + '. Сверьте её перед новой оплатой.' :
    refundUncertain ? (reconcileRefund ? 'Сохранён ID возврата. Проверьте его статус.' :
      'Результат возврата неизвестен. Сверьте операцию в тестовом магазине.') :
    uncertain ? (reconcilePayment ? 'Сверяем платёж с ЮKassa по сохранённому номеру.' :
      'Результат создания платежа неизвестен. Сверьте его в тестовом магазине.') :
    paid ? 'ЮKassa подтвердила тестовую оплату на ' + amount.format(order.estimate.total) + '.' +
      (receipt ? ' ' + receiptStatus[receipt.status] : '') :
    canceled ? 'ЮKassa подтвердила отмену. Можно открыть новую ссылку на ту же сумму.' :
    awaiting ? (payment.status === 'pending' && payment.call === 'get_payment'
      ? 'ЮKassa ещё ждёт оплату. Если карта не прошла, попробуйте другую по той же ссылке.'
      : 'Оплатите в новой вкладке ЮKassa и вернитесь к этому заказу. Статус обновится автоматически.') :
    draftAvailable ? 'Клиент ещё не подтвердил цену. Можно подготовить черновик напоминания.' :
    stale || last?.reason === 'agreed' ? '' : last?.message ?? '';

  if (refundCase && !needsReview) {
    if (refundPaid) {
      message.textContent = 'ЮKassa подтвердила возврат ' + amount.format(refund.total) +
        '. После возврата за заказ оплачено ' + amount.format(order.estimate.total - refund.total) + '.';
    } else if (refund?.status === 'pending') {
      message.textContent = 'ЮKassa обрабатывает тестовый возврат на ' + amount.format(refund.total) + '.';
    } else if (refundOffer) {
      message.textContent = 'Предложение возврата: ' + refundOffer.label + '.';
    } else if (last?.reason === 'refund_review') {
      message.textContent = last.message;
    }
  }
  if (!payment && !uncertain && !operationConflict) {
    message.textContent = state.estimateOffer ? 'Проверьте расчёт и отправьте смету клиенту. Оплата появится после его подтверждения.' :
      consentStatus === 'accepted' ? 'Готовим ссылку на оплату в ЮKassa.' :
      consentStatus !== 'unsent' ? last?.message ?? '' : 'Мастер составляет смету и отправляет её. Клиент подтверждает или отклоняет в переписке.';
  }
  if (refund?.status === 'canceled') message.textContent += ' ЮKassa сообщила об отмене возврата.';
  if (last && !paymentsEnabled && !stale) {
    message.textContent = [message.textContent, 'Тестовый магазин не подключён.'].filter(Boolean).join(' ');
  }
  message.hidden = !message.textContent || !error.hidden;

  get('draft').hidden = !draft;
  get('draft').textContent = draft ? 'Черновик для мастера: ' + draft : '';

  let actionName = '';
  let actionLabel = '';
  if (retry) {
    actionName = 'retry';
    actionLabel = 'Создать новую ссылку';
  }
  if (refundCase) {
    actionName = refund?.status === 'pending' || reconcileRefund ? 'check_refund' :
      refund ? '' : refundOffer ? '' : 'get_consent';
    actionLabel = actionName === 'check_refund' ? 'Проверить возврат' :
      refundOffer ? 'Посмотреть возврат' : 'Открыть переписку';
  }
  if (!payment) {
    actionName = consentStatus === 'accepted' && preparationFailures.has(paymentPreparationKey(state)) ? 'confirm' :
      ['waiting', 'rejected', 'needs_review'].includes(consentStatus) ? 'get_consent' : '';
    actionLabel = actionName === 'confirm' ? 'Повторить подготовку оплаты' : 'Открыть переписку';
  }
  const blocked = (operationConflict && actionCapabilities[actionName] && actionName !== 'check_refund') ||
    (last?.paymentApprovalBlocked && ['confirm', 'retry'].includes(actionName));
  action.hidden = Boolean(state.estimateOffer) || awaiting || uncertain || (refundUncertain && !reconcileRefund) || blocked || !actionName || !canRunAction(actionName);
  action.disabled = busy;
  action.dataset.action = actionName;
  action.dataset.busy = String(busy);
  action.textContent = busy ? 'Проверяем…' : actionLabel;
  extra.hidden = !refundCase || !receiptAction || refundUncertain || !canRunAction('receipt');
  extra.disabled = busy;
  extra.textContent = 'Проверить тестовый чек';
  pay.hidden = !canPay;
  if (canPay) pay.href = payment.link;
  reset.hidden = !journal.length || !canRestart;
  reset.disabled = busy;
  reset.textContent = payment || refund ? 'Сбросить разбор' : 'Начать заново';
  if (order.purchaseReceipt) reset.hidden = true;
  schedulePaymentUpdate();
}

function apiPath(key) {
  return key?.startsWith('purchase:') ? '/api/order?purchase=' + encodeURIComponent(key.slice(9)) : '/api/order' + (key ? '?case=' + encodeURIComponent(key) : '');
}

function paymentPreparationKey(state) {
  return JSON.stringify([state.order.key, state.order.estimate.version, state.estimateConsent?.messageId]);
}

function schedulePaymentUpdate(delay = 3000) {
  clearTimeout(paymentTimer);
  if (!current?.paymentsEnabled || busy || checkingPayment || document.hidden) return;
  const { payment, uncertain, operationConflict, estimateConsent, estimateOffer, order } = current;
  if (!order.purchaseReceipt && current.canCheckPayment && canRunAction('check') &&
      (uncertain || ['pending', 'waiting_for_capture'].includes(payment?.status))) {
    paymentTimer = setTimeout(refreshPaymentStatus, delay);
  } else if (!payment && !uncertain && !operationConflict && !estimateOffer && !current.last?.paymentApprovalBlocked &&
      estimateConsent?.status === 'accepted' && canRunAction('confirm') && !preparationFailures.has(paymentPreparationKey(current))) {
    paymentTimer = setTimeout(() => void submit('confirm'), 0);
  }
}

function postOrderAction(state, intent, details = {}) {
  return fetch(apiPath(state.order.key), {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: intent, version: state.order.estimate.version, ...details }),
  });
}

async function refreshPaymentStatus() {
  if (busy || document.hidden) return;
  const state = current;
  checkingPayment = true;
  try {
    const response = await postOrderAction(state, 'check', { automatic: true });
    const data = await response.json();
    if (response.ok && !busy && current === state && data.order) {
      current = data;
      if (data.payment?.status === 'succeeded') error.hidden = true;
      render(current);
    }
  } catch {
    // Keep the last confirmed state while the connection recovers.
  } finally {
    checkingPayment = false;
    schedulePaymentUpdate();
  }
}

window.addEventListener('focus', () => schedulePaymentUpdate(0));
document.addEventListener('visibilitychange', () => schedulePaymentUpdate(0));

async function submit(intent, details = {}) {
  if (busy) return;
  const preparationKey = intent === 'confirm' ? paymentPreparationKey(current) : null;
  activeIntent = intent;
  busy = true;
  error.hidden = true;
  chatError.hidden = true;
  render(current);
  try {
    const response = await postOrderAction(current, intent, details);
    if (!response.headers.get('content-type')?.includes('application/json')) {
      throw new Error('Сервер демо временно недоступен. Повторите действие через несколько секунд.');
    }
    const data = await response.json();
    if (Object.hasOwn(data, 'capabilities')) {
      paymentCapabilities = data.capabilities;
      capabilitiesError = !paymentCapabilities;
    }
    if (data.order) {
      current = data;
      if (data.order.purchaseReceipt) {
        const url = new URL(location.href); url.search = ''; url.searchParams.set('purchase', data.order.purchaseReceipt.id); history.replaceState(null, '', url);
      }
    }
    if (!response.ok) throw new Error(data.error);
    if (preparationKey && !current.payment && !current.uncertain) {
      throw new Error('Ссылка на оплату ещё не готова. Повторите подготовку.');
    }
    if (preparationKey) preparationFailures.delete(preparationKey);
    return true;
  } catch (problem) {
    if (preparationKey) preparationFailures.add(preparationKey);
    error.textContent = problem.message || 'Не удалось получить ответ. Попробуйте ещё раз.';
    error.hidden = false;
    if (['analyze_message', 'chat_message', 'calculate_estimate', 'price_estimate', 'accept_estimate_change', 'prepare_chat_refund', 'confirm_refund', 'check_refund'].includes(intent)) {
      chatError.textContent = error.textContent;
      chatError.hidden = false;
    }
    return false;
  } finally {
    busy = false;
    render(current);
  }
}

scenarioPicker.addEventListener('change', () => void loadScenario(scenarioPicker.value));

async function loadScenario(key) {
  if (busy || (key && key === current?.order.key)) return;
  const previousKey = current?.order.key;
  busy = true;
  error.hidden = true;
  if (current) render(current);
  try {
    const response = await fetch(apiPath(key));
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!scenarioPicker.options.length) {
      scenarioPicker.replaceChildren(...data.phases.map(phase => {
        const group = document.createElement('optgroup');
        group.label = phase;
        group.append(...data.scenarios.filter(scenario => scenario.phase === phase)
          .map(scenario => new Option(scenario.label, scenario.key)));
        return group;
      }));
    }
    current = data;
    messageInput.value = '';
    messageAuthor = 'Клиент';
    chatError.hidden = true;
    setWorkspaceView('chat');
    chatScroll.scrollTop = 0;
    if (data.paymentsEnabled && !paymentCapabilities && !capabilitiesLoading) void loadCapabilities();
    get('order-view').hidden = false;
    get('reset').hidden ||= Boolean(data.order.purchaseReceipt);
    const url = new URL(location.href);
    url.search = '';
    url.searchParams.set(data.order.purchaseReceipt ? 'purchase' : 'case', data.order.purchaseReceipt?.id ?? data.order.key);
    history.replaceState(null, '', url);
  } catch {
    error.textContent = 'Не удалось открыть этот сценарий. Попробуйте ещё раз.';
    error.hidden = false;
  } finally {
    busy = false;
    if (current) {
      render(current);
      if (previousKey && current.order.key !== previousKey && !reduceMotion.matches) {
        get('order-title').animate([{ opacity: .46, transform: 'translateX(6px)' }, { opacity: 1, transform: 'none' }],
          { duration: 250, easing: 'cubic-bezier(.2, .75, .25, 1)' });
      }
    }
  }
}

function openRefundConfirmation() {
  if (!current.refundOffer) return;
  setWorkspaceView('details');
  get('review-panel').scrollIntoView({ behavior: 'smooth', block: 'start' });
  get('confirm-refund').focus({ preventScroll: true });
}
action.addEventListener('click', () => {
  if (action.dataset.action === 'get_consent') {
    openPanel(chat, true);
    return;
  }
  if (action.dataset.action === 'show_refund') {
    openRefundConfirmation();
    return;
  }
  void submit(action.dataset.action);
});
get('confirm-refund').addEventListener('click', async () => {
  if (await submit('confirm_refund', { confirmationId: refundReview.dataset.confirmationId })) {
    if (current.refund?.id && !current.refundUncertain) await submit('check_refund');
  }
});
messageInput.addEventListener('input', () => { analyzeMessage.disabled = busy || !messageInput.value.trim(); });
messageInput.addEventListener('keydown', event => {
  if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return;
  event.preventDefault();
  if (!busy && messageInput.value.trim()) messageForm.requestSubmit();
});
get('calculate-estimate').addEventListener('click', async () => {
  if (await submit('calculate_estimate')) setWorkspaceView('details');
});
get('prepare-chat-refund').addEventListener('click', async () => {
  if (await submit('prepare_chat_refund') && current.refundOffer) openRefundConfirmation();
});
get('send-estimate').addEventListener('click', async()=>{if(await submit('send_estimate')){setWorkspaceView('chat');chatScroll.scrollTop=chatScroll.scrollHeight;}});
async function handleReviewAction(event) {
  if(event.target.closest('[data-edit-estimate]')) { openEstimateEditor(); return; }
  const decision=event.target.closest('[data-consent-decision]');
  if(decision && !busy && current.estimateConsent){
    const consent = current.estimateConsent;
    const accepted = await submit('respond_estimate', { decision: decision.dataset.consentDecision, version: consent.version,
      total: consent.total, estimateMessageId: consent.messageId });
    if (accepted && current.estimateConsent.status === 'accepted' && current.paymentsEnabled) setWorkspaceView('details');
    else chatScroll.scrollTop = chatScroll.scrollHeight;
    return;
  }
  const navigation=event.target.closest('[data-consent-navigate]');
  if(navigation){setWorkspaceView(navigation.dataset.consentNavigate,true);return;}
  if (event.target.closest('[data-review-action]')) { setWorkspaceView('details'); get('review-panel').scrollIntoView({behavior:'smooth',block:'start'}); return; }
  const refundButton = event.target.closest('[data-refund-action]');
  if (refundButton && !busy) {
    if (refundButton.dataset.refundAction === 'show_refund') openRefundConfirmation();
    else await submit('check_refund');
    return;
  }
  const button = event.target.closest('[data-estimate-action]');
  if (!button || busy || !current.estimateOffer) return;
  const prices = Object.fromEntries([...get('review-content').querySelectorAll('[data-estimate-price]')].map(input => [input.dataset.estimatePrice, Number(input.value)]));
  if (await submit(button.dataset.estimateAction, { offerId: current.estimateOffer.id, prices })) { setWorkspaceView(button.dataset.estimateAction === 'accept_estimate_change' ? 'chat' : 'details'); chatScroll.scrollTop=chatScroll.scrollHeight; }
}
get('messages').addEventListener('click', handleReviewAction);
get('review-content').addEventListener('click', handleReviewAction);
for (const button of authorButtons) button.addEventListener('click', () => {
  if (busy) return;
  messageAuthor = button.dataset.chatAuthor;
  if (current) render(current);
});
messageForm.addEventListener('submit', async event => {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text || busy) return;
  const paid = current.payment?.status === 'succeeded';
  const previousConsent = current.estimateConsent?.status;
  const latest = () => (paid ? current.order.afterPayment : current.order.chat)?.at(-1);
  const previousId = latest()?.id;
  const accepted = await submit('chat_message', { text, author: messageAuthor });
  if (accepted || (latest()?.id !== previousId && latest()?.text === text)) {
    messageInput.value = '';
    analyzeMessage.disabled = true;
    if (previousConsent !== 'accepted' && current.estimateConsent?.status === 'accepted' && current.paymentsEnabled) setWorkspaceView('details');
    else chatScroll.scrollTop = chatScroll.scrollHeight;
  }
});
extra.addEventListener('click', () => submit('receipt'));
reset.addEventListener('click', () => submit('reset'));

function purchaseCard(purchase) {
  const node = (tag, text, className) => { const item=document.createElement(tag); if (text) item.textContent=text; if (className) item.className=className; return item; };
  const card=node('article', '', 'purchase-card');
  const receipt=purchase.receipts?.[0];
  const pendingRefund=purchase.refunds?.some(item=>item.status==='pending');
  const status=pendingRefund ? 'Возврат в обработке' : purchase.returned > 0 ? (purchase.net===0 ? 'Оплата возвращена' : 'Частичный возврат') :
    ({succeeded:'Оплачено',pending:'Ожидает оплаты',waiting_for_capture:'Ожидает завершения',canceled:'Оплата отменена'}[purchase.status] ?? 'Нужна сверка');
  const header=node('div','','purchase-heading');
  const heading=node('div'); heading.append(node('h2',receipt ? 'Чек №' + (receipt.number ?? '—') : 'Платёж без чека'));
  if (purchase.createdAt) heading.append(node('p',new Date(purchase.createdAt).toLocaleString('ru-RU',{day:'numeric',month:'long',hour:'2-digit',minute:'2-digit'}),'meta'));
  header.append(heading,node('span',status,'status-badge')); card.append(header);
  const metrics=node('dl','','purchase-metrics');
  const rows=[['Сумма покупки',Number(purchase.amount?.value)]];
  if (!purchase.error && purchase.status==='succeeded') rows.push(['Возвращено',purchase.returned],['Осталось оплачено',purchase.net]);
  for (const [label,value] of rows) { const row=node('div'); row.append(node('dt',label),node('dd',amount.format(value))); metrics.append(row); }
  card.append(metrics);
  if (purchase.error) card.append(node('p',purchase.error,'error'));
  else {
    const items=node('ul','','purchase-items');
    for (const row of receipt?.items ?? []) { const item=node('li'); item.append(node('span',row.label + (Number(row.quantity)>1 ? ' × '+row.quantity : '')),node('strong',amount.format(Number(row.amount?.value)*Number(row.quantity)))); items.append(item); }
    if (items.childElementCount) card.append(items);
    for (const refund of purchase.refunds) {
      const text='Возврат ' + amount.format(Number(refund.amount?.value)) + ' · ' + ({succeeded:'подтверждён',pending:'в обработке',canceled:'отменён'}[refund.status] ?? refund.status);
      card.append(node('p',text,'purchase-refund'));
      if (refund.items?.length) card.append(node('p',refund.items.map(item=>item.label + (Number(item.quantity)>1 ? ' × '+item.quantity : '')).join(', '),'meta'));
    }
    if (!purchase.receipts.length && purchase.status==='succeeded') card.append(node('p','Чек ещё не получен. Обновите историю после регистрации.','meta'));
    const footer=node('div','','purchase-footer');
    for (const receipt of purchase.receipts) if (purchase.status==='succeeded' && receipt.status==='succeeded') {
      const link=node('a',purchase.returned > 0 || pendingRefund ? 'Посмотреть покупку' : 'Открыть переписку','secondary');
      link.href='/?purchase='+encodeURIComponent(receipt.id); footer.append(link);
    }
    const details=node('details','','operation-reference'); details.append(node('summary','Реквизиты и номер чека'));
    for (const receipt of purchase.receipts) details.append(node('p','Чек №'+(receipt.number??'—')+' · '+receipt.id));
    details.append(node('p','Платёж: '+purchase.id));
    for (const refund of purchase.refunds) details.append(node('p','Возврат: '+refund.id));
    footer.append(details); card.append(footer);
  }
  return card;
}

let purchaseCursor = null;
async function loadPurchases(more = false) {
  const status = get('purchases-status'), list = get('purchases-list');
  get('refresh-purchases').disabled = true; get('more-purchases').disabled = true;
  status.textContent = 'Сверяем покупки и возвраты с ЮKassa…';
  if (!more) list.replaceChildren();
  try {
    const response = await fetch('/api/purchases' + (more && purchaseCursor ? '?cursor=' + encodeURIComponent(purchaseCursor) : ''));
    const data = await response.json(); if (!response.ok) throw new Error(data.error);
    for (const purchase of data.purchases) list.append(purchaseCard(purchase));
    purchaseCursor = data.nextCursor; get('more-purchases').hidden = !purchaseCursor;
    status.textContent = data.purchases.length ? 'Статусы сверены с ЮKassa.' : 'Покупок пока нет.';
  } catch (error) { status.textContent = error.message || 'Не удалось загрузить историю.'; }
  finally { get('refresh-purchases').disabled = false; get('more-purchases').disabled = false; }
}
get('refresh-purchases').addEventListener('click', () => void loadPurchases());
get('more-purchases').addEventListener('click', () => void loadPurchases(true));
const params = new URLSearchParams(location.search);
const summary = params.get('view') === 'summary';
get(summary ? 'summary-link' : 'map-link').setAttribute('aria-current', 'page');
if (params.get('view') === 'purchases') {
  document.title = 'История покупок — Maestria'; get('map-link').removeAttribute('aria-current');
  get('purchases-view').hidden = false; get('purchases-link').setAttribute('aria-current', 'page'); await loadPurchases();
} else if (params.has('case') || params.has('purchase')) {
  await loadScenario(params.has('purchase') ? 'purchase:' + params.get('purchase') : params.get('case'));
  if (current) openPanel(chat);
  if (!current) {
    get('page-error').textContent = error.textContent;
    get('page-error').hidden = false;
  }
} else {
  try {
    const response = await fetch(summary ? '/api/summary' : '/api/order');
    if (!response.ok) throw new Error();
    const data = await response.json();
    get('purchases-link').hidden = data.publicPreview;
    get('demo-mode').textContent = data.paymentsEnabled ? 'Тестовый магазин ЮKassa' : data.publicPreview ? 'Публичное демо · Qwen' : 'Проверка переписки';
    if (summary) {
      document.title = 'Сводка заказов — Maestria';
      renderSummary(data);
    }
    else renderMap(data);
  } catch {
    get('page-error').textContent = 'Не удалось открыть демо. Обновите страницу.';
    get('page-error').hidden = false;
  }
}

function updateEditorTotal() {
  const rows=[...get('estimate-editor-rows').children];
  get('estimate-editor-total').textContent='Итого '+amount.format(rows.reduce((sum,row)=>sum+Number(row.querySelector('[data-row-price]').value||0),0));
  get('estimate-add-row').disabled=busy || rows.length>=10;
}
function addEditorRow(name='',price='',originalName='') {
  const row=document.createElement('div'); row.className='estimate-edit-row'; row.dataset.originalName=originalName;
  const label=document.createElement('label'); label.textContent='Позиция';
  const input=document.createElement('input');input.type='text';input.value=name;input.required=true;input.maxLength=120;input.dataset.rowName='true';label.append(input);
  const money=document.createElement('label');money.textContent='Стоимость строки, ₽';
  const value=document.createElement('input');value.type='number';value.min='1';value.max='10000000';value.step='1';value.required=true;value.inputMode='numeric';value.value=typeof price==='number'?price:'';value.dataset.rowPrice='true';money.append(value);
  const remove=document.createElement('button');remove.type='button';remove.className='quiet';remove.textContent='Удалить';remove.setAttribute('aria-label','Удалить позицию '+name);
  remove.addEventListener('click',()=>{
    const removed=new Set([row.dataset.originalName]);
    let changed=true;
    while(changed){changed=false;for(const[child,parent]of Object.entries(current.order.estimate.itemDependencies??{})){if(removed.has(parent)&&!removed.has(child)){removed.add(child);changed=true;}}}
    for(const other of [...get('estimate-editor-rows').children]) if(other===row || (other.dataset.originalName && removed.has(other.dataset.originalName)))other.remove();
    updateEditorTotal();
  });
  row.append(label,money,remove);get('estimate-editor-rows').append(row);updateEditorTotal();
}
function openEstimateEditor() {
  if(busy)return;
  estimateEdit={orderId:current.order.id,version:current.order.estimate.version,total:current.order.estimate.total,offerId:current.estimateOffer?.id??null};
  get('estimate-editor-rows').replaceChildren();
  const originalNames = new Set(current.order.estimate.items.map(([name]) => name));
  for (const [name, price] of current.estimateOffer?.items ?? current.order.estimate.items) {
    addEditorRow(name, price, originalNames.has(name) ? name : '');
  }
  get('estimate-editor-error').hidden=true;get('estimate-editor').hidden=false;
  setWorkspaceView('details');get('estimate-editor').scrollIntoView({behavior:'smooth',block:'start'});
}
get('edit-estimate').addEventListener('click',openEstimateEditor);
get('estimate-add-row').addEventListener('click',()=>addEditorRow());
get('estimate-editor-rows').addEventListener('input',updateEditorTotal);
get('estimate-editor-cancel').addEventListener('click',()=>{estimateEdit=null;get('estimate-editor').hidden=true;});
get('estimate-editor').addEventListener('submit',async event=>{
  event.preventDefault();if(busy||!estimateEdit)return;
  const items = [...get('estimate-editor-rows').children].map(row => [
    row.querySelector('[data-row-name]').value.trim(),
    Number(row.querySelector('[data-row-price]').value),
    row.dataset.originalName || null,
  ]);
  get('estimate-editor-error').hidden=true;
  if(await submit('edit_estimate',{...estimateEdit,items})){estimateEdit=null;get('estimate-editor').hidden=true;setWorkspaceView('chat');chatScroll.scrollTop=chatScroll.scrollHeight;}
  else{get('estimate-editor-error').textContent=error.textContent;get('estimate-editor-error').hidden=false;}
});
