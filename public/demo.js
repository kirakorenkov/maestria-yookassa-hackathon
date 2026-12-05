import { amount, orderFacts, renderMap, renderSummary } from './workspace.js';

const get = id => document.getElementById(id);
const action = get('action');
const pay = get('pay');
const check = get('check');
const stage = get('stage');
const message = get('assistant-message');
const error = get('error');
const reset = get('reset');
const extra = get('extra');
const refundDialog = get('refund-dialog');
const scenarioPicker = get('scenario-picker');
const chat = get('chat-panel');
const chatScroll = get('chat-scroll');
const chatError = get('chat-error');
const messageForm = get('message-form');
const messageInput = get('client-message');
const analyzeMessage = get('analyze-message');
const masterPanel = get('master-panel');
const masterInput = get('master-message');
const masterSend = get('send-master');
const masterError = get('master-error');
let current;
let busy = false;
let paymentCapabilities;
let capabilitiesLoading = false;
let capabilitiesError = false;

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

function openPanel(panel, focusInput = false) {
  if (panel.open) return;
  panel.showModal();
  if (panel === masterPanel) {
    get('master-scroll').scrollTop = get('master-scroll').scrollHeight;
    return;
  }
  if (panel !== chat) return;
  const evidence = chatScroll.querySelector('.evidence');
  chatScroll.scrollTop = evidence ? chatScroll.scrollTop + evidence.getBoundingClientRect().top - chatScroll.getBoundingClientRect().top - 16 : chatScroll.scrollHeight;
  if (focusInput) messageInput.focus();
}

for (const trigger of document.querySelectorAll('[data-panel]')) {
  trigger.addEventListener('click', () => openPanel(get(trigger.dataset.panel)));
}

const actionCapabilities = {
  confirm: 'createPayment', retry: 'createPayment', check: 'readPayment', receipt: 'receipts',
  prepare_refund: 'createRefund', show_refund: 'createRefund', check_refund: 'readRefund',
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
  notice.hidden = !unavailable.length;
  notice.textContent = (available.length ? `Доступно — ${available.join(', ')}. ` : '') +
    `В каталоге MCP недоступны операции — ${unavailable.join(', ')}.`;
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
  refund_review: 'Нужна сверка',
  refund_history: 'Есть предыдущие возвраты',
  no_refunds: 'Возвратов по платежу пока нет',
};
const receiptStatus = {
  succeeded: 'Тестовый чек подтверждён.',
  pending: 'Тестовый чек ещё обрабатывается.',
  canceled: 'ЮKassa сообщила об отмене чека.',
  unavailable: 'ЮKassa пока не вернула тестовый чек.',
};

function renderMessages(order, { evidenceId, confirmed, paid, stale, hasCurrentAgreement }) {
  const scroll = chatScroll.scrollTop;
  const lines = [...order.chat];
  if (confirmed && !hasCurrentAgreement) {
    lines.push({ author: 'Клиент', time: '', text: 'Подтверждаю смету на ' + amount.format(order.estimate.total) + '.' });
  }
  if (paid && order.afterPayment) lines.push(...order.afterPayment);
  get('messages').replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    const info = document.createElement('p');
    const author = document.createElement('strong');
    const time = document.createElement('span');
    const text = document.createElement('p');
    info.className = 'message-info';
    item.className = 'message' + (line.author === 'Клиент' ? ' client' : '');
    if (line.id && line.id === evidenceId) {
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
  chatScroll.scrollTop = scroll;
}

const eventLabels = {
  create_payment: 'Создал платёж', get_payment: 'Сверил оплату', get_receipts: 'Проверил чек',
  get_refunds: 'Сверил историю возвратов', create_refund: 'Отправил возврат', get_refund: 'Сверил возврат',
};

function renderJournal(events, lines) {
  const journal = get('journal');
  const expanded = new Set([...journal.querySelectorAll('details[open]')].map(row => row.dataset.event));
  get('empty-log').hidden = events.length > 0;
  get('agent-button').classList.toggle('has-events', events.length > 0);
  journal.replaceChildren(...events.map((event, index) => {
    const row = document.createElement('li');
    const details = document.createElement('details');
    const summary = document.createElement('summary');
    const body = document.createElement('div');
    const name = document.createElement('code');
    const result = document.createElement('p');
    const evidence = event.evidenceId && lines.find(line => line.id === event.evidenceId);
    details.dataset.event = `${index}-${event.tool}-${event.result}`;
    details.open = expanded.has(details.dataset.event);
    summary.textContent = eventLabels[event.tool] ?? (event.tool === 'Qwen' ?
      event.result === 'refund_rush' ? 'Нашёл просьбу о возврате' : evidence ? 'Нашёл реплику клиента' : 'Разобрал переписку' : event.tool);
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
      const quote = document.createElement('p');
      quote.textContent = `«${evidence.text}»`;
      body.append(quote);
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
  const { evidenceId, amounts } = orderFacts(state);
  const stale = amounts.length === 2;
  get('demo-mode').textContent = paymentsEnabled ? 'Тестовый магазин ЮKassa' : 'Проверка переписки';
  renderCapabilities(paymentsEnabled);
  scenarioPicker.value = order.key;
  scenarioPicker.disabled = busy;
  renderMaster(state);
  renderMessages(order, { evidenceId, confirmed, paid, stale, hasCurrentAgreement: last?.reason === 'agreed' });
  renderJournal(journal, [...order.chat, ...(order.afterPayment ?? [])]);
  get('order-id').textContent = 'Заказ ' + order.id;
  get('order-title').textContent = order.title;
  document.title = order.title + ' — Maestria';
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
  decisionAmounts.hidden = amounts.length === 0;
  decisionAmounts.replaceChildren(...amounts.map(([label, total]) => {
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
  const canPay = awaiting && !operationConflict && payment.status === 'pending' && canRunAction('check');
  const reconcilePayment = uncertain && canCheckPayment;
  const reconcileRefund = refundUncertain && canCheckRefund;

  const draftAvailable = order.key === 'no-reply' && last?.reason === 'missing_consent' && !confirmed;
  const refundCase = paid && Boolean(order.refundLine || canCheckRefund);
  const refundPaid = refund?.status === 'succeeded';
  const needsReview = operationConflict || uncertain || refundUncertain || canceled || refund?.status === 'canceled';
  messageForm.hidden = paid && (!refundCase || Boolean(refund) || refundUncertain);
  messageInput.readOnly = busy;
  analyzeMessage.disabled = busy || !messageInput.value.trim();
  analyzeMessage.textContent = busy ? 'Проверяем…' : 'Разобрать реплику';

  const total = amount.format(order.estimate.total);
  const nextStage = operationConflict || uncertain || refundUncertain ? 'Нужна сверка' :
    refundPaid ? 'Возвращено ' + amount.format(refund.total) : refund?.status === 'pending' ? 'Возврат в обработке' :
    refundOffer && !refund ? 'К возврату ' + amount.format(refundOffer.total) :
    paid ? 'Оплачено ' + total : canceled ? 'Платёж отменён' :
    awaiting ? 'Ожидает оплаты' : draftAvailable ? 'Ждём ответ клиента' :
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
    uncertain ? (reconcilePayment ? 'Сохранён ID платежа. Проверьте его статус.' :
      'Результат создания платежа неизвестен. Сверьте его в тестовом магазине.') :
    paid ? 'ЮKassa подтвердила тестовую оплату на ' + amount.format(order.estimate.total) + '.' +
      (receipt ? ' ' + receiptStatus[receipt.status] : '') :
    canceled ? 'ЮKassa подтвердила отмену. Можно открыть новую ссылку на ту же сумму.' :
    awaiting ? (payment.status === 'pending' && payment.call === 'get_payment'
      ? 'ЮKassa ещё ждёт оплату. Если карта не прошла, попробуйте другую по той же ссылке.'
      : 'После оплаты на странице ЮKassa вернитесь сюда и проверьте статус.') :
    draftAvailable ? 'Клиент ещё не подтвердил цену. Можно подготовить черновик напоминания.' :
    stale || last?.reason === 'agreed' ? '' : last?.message ?? '';

  if (refundCase && !needsReview) {
    if (refundPaid) {
      message.textContent = 'ЮKassa подтвердила возврат ' + amount.format(refund.total) +
        '. После возврата за заказ оплачено ' + amount.format(order.estimate.total - refund.total) + '.';
    } else if (refund?.status === 'pending') {
      message.textContent = 'ЮKassa обрабатывает тестовый возврат на ' + amount.format(refund.total) + '.';
    } else if (refundOffer) {
      message.textContent = 'Клиент отменил срочность.';
    } else if (last?.reason === 'refund_review') {
      message.textContent = last.message;
    }
  }
  if (refund?.status === 'canceled') message.textContent += ' ЮKassa сообщила об отмене возврата.';
  if (last && !paymentsEnabled && !stale) {
    message.textContent = [message.textContent, 'Тестовый магазин не подключён.'].filter(Boolean).join(' ');
  }
  message.hidden = !message.textContent || !error.hidden;

  get('draft').hidden = !draft;
  get('draft').textContent = draft ? 'Черновик для мастера: ' + draft : '';

  let actionName = last || confirmed ? 'confirm' : 'analyze';
  let actionLabel = last || confirmed ? 'Подтвердить смету' : 'Проверить переписку';
  if (last?.reason === 'agreed') actionLabel = 'Создать ссылку на ' + total;
  if (stale && last) {
    actionName = 'get_consent';
    actionLabel = 'Добавить согласие клиента';
  }
  if (draftAvailable) {
    actionName = draft ? 'confirm' : 'draft';
    actionLabel = draft ? 'Подтвердить от лица клиента' : 'Подготовить напоминание';
  }
  if (retry) {
    actionName = 'retry';
    actionLabel = 'Создать новую ссылку';
  }
  if (paid) {
    actionName = receiptAction ? 'receipt' : '';
    actionLabel = 'Проверить тестовый чек';
  }
  if (refundCase) {
    actionName = refund?.status === 'pending' || reconcileRefund ? 'check_refund' :
      refund ? '' : refundOffer ? 'show_refund' : 'prepare_refund';
    actionLabel = actionName === 'check_refund' ? 'Проверить возврат' :
      refundOffer ? 'Посмотреть условия возврата' : 'Разобрать просьбу клиента';
  }
  const blocked = (operationConflict && actionCapabilities[actionName] && actionName !== 'check_refund') ||
    (last?.paymentApprovalBlocked && ['confirm', 'retry'].includes(actionName));
  action.hidden = awaiting || uncertain || (refundUncertain && !reconcileRefund) || blocked || !actionName || !canRunAction(actionName);
  action.disabled = busy;
  action.dataset.action = actionName;
  action.dataset.busy = String(busy);
  action.textContent = busy ? 'Проверяем…' : actionLabel;
  extra.hidden = !refundCase || !receiptAction || refundUncertain || !canRunAction('receipt');
  extra.disabled = busy;
  extra.textContent = 'Проверить тестовый чек';
  pay.hidden = !canPay;
  if (canPay) pay.href = payment.link;
  check.hidden = (!awaiting && !reconcilePayment) || !canRunAction('check');
  check.disabled = busy;
  check.dataset.busy = String(busy && action.hidden);
  check.className = canPay ? 'secondary' : 'primary';
  check.textContent = busy ? 'Проверяем…' : 'Проверить оплату';
  reset.hidden = !journal.length || !canRestart;
  reset.disabled = busy;
  reset.textContent = payment || refund ? 'Сбросить разбор' : 'Начать заново';
  get('test-cards').hidden = !canPay;
  get('decline-card').hidden = order.key !== 'declined';
}

function renderMaster({ order, masterChat = [], estimateOffer }) {
  get('master-context').textContent = `Заказ ${order.id} · смета ${order.estimate.version} · ${amount.format(order.estimate.total)}`;
  get('master-empty').hidden = masterChat.length > 0;
  const list = get('master-messages');
  const changed = list.dataset.thread !== JSON.stringify(masterChat);
  if (changed) {
    list.dataset.thread = JSON.stringify(masterChat);
    list.replaceChildren(...masterChat.map(line => {
      const item = document.createElement('li');
      item.className = 'message' + (line.author === 'Клиент' ? ' client' : '');
      const info = document.createElement('p');
      info.className = 'message-info';
      const author = document.createElement('strong');
      author.textContent = line.author;
      info.append(author);
      const text = document.createElement('p');
      text.textContent = line.text;
      item.append(info, text);
      return item;
    }));
    get('master-scroll').scrollTop = get('master-scroll').scrollHeight;
  }
  masterInput.readOnly = busy;
  masterSend.disabled = busy || !masterInput.value.trim();
  masterSend.textContent = busy ? 'Ждём ответа…' : 'Написать мастеру';
  get('estimate-offer').hidden = !estimateOffer;
  if (estimateOffer) {
    get('estimate-offer-details').textContent = `${estimateOffer.label}: ${amount.format(estimateOffer.price)}. ` +
      `Итог: ${amount.format(estimateOffer.fromTotal)} → ${amount.format(estimateOffer.total)} · версия ${estimateOffer.version}.`;
    get('estimate-offer-blocked').hidden = estimateOffer.canApply;
    get('apply-estimate').disabled = busy || !estimateOffer.canApply;
    get('apply-estimate').textContent = 'Применить смету на ' + amount.format(estimateOffer.total);
  }
}

function apiPath(key) {
  return '/api/order' + (key ? '?case=' + encodeURIComponent(key) : '');
}

async function submit(intent, details = {}) {
  if (busy) return;
  busy = true;
  error.hidden = true;
  chatError.hidden = true;
  masterError.hidden = true;
  render(current);
  try {
    const response = await fetch(apiPath(current.order.key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: intent, version: current.order.estimate.version, ...details }),
    });
    const data = await response.json();
    if (Object.hasOwn(data, 'capabilities')) {
      paymentCapabilities = data.capabilities;
      capabilitiesError = !paymentCapabilities;
    }
    if (data.order) current = data;
    if (!response.ok) throw new Error(data.error);
    return true;
  } catch (problem) {
    error.textContent = problem.message || 'Не удалось получить ответ. Попробуйте ещё раз.';
    error.hidden = false;
    if (intent === 'analyze_message') {
      chatError.textContent = error.textContent;
      chatError.hidden = false;
    }
    if (['master_reply', 'accept_estimate_change'].includes(intent)) {
      masterError.textContent = error.textContent;
      masterError.hidden = false;
    }
    return false;
  } finally {
    busy = false;
    render(current);
  }
}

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
    if (!current) scenarioPicker.replaceChildren(...data.scenarios.map(scenario => new Option(scenario.label, scenario.key)));
    current = data;
    messageInput.value = '';
    masterInput.value = '';
    if (data.paymentsEnabled && !paymentCapabilities && !capabilitiesLoading) void loadCapabilities();
    get('order-view').hidden = false;
    const url = new URL(location.href);
    url.searchParams.set('case', data.order.key);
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

action.addEventListener('click', () => {
  if (action.dataset.action === 'get_consent') {
    openPanel(chat, true);
    return;
  }
  if (action.dataset.action === 'show_refund') {
    const { refundOffer, order } = current;
    get('refund-description').textContent = 'Вернуть ' + amount.format(refundOffer.total) +
      ' за срочность по заказу ' + order.id + '. После возврата оплачено ' +
      amount.format(order.estimate.total - refundOffer.total) + '.';
    refundDialog.dataset.confirmationId = refundOffer.confirmationId ?? '';
    refundDialog.showModal();
    return;
  }
  void submit(action.dataset.action);
});
scenarioPicker.addEventListener('change', () => void loadScenario(scenarioPicker.value));
get('confirm-refund').addEventListener('click', () => {
  refundDialog.close();
  void submit('confirm_refund', { confirmationId: refundDialog.dataset.confirmationId });
});
messageInput.addEventListener('input', () => { analyzeMessage.disabled = busy || !messageInput.value.trim(); });
messageForm.addEventListener('submit', async event => {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text || busy) return;
  const paid = current.payment?.status === 'succeeded';
  const latest = () => (paid ? current.order.afterPayment : current.order.chat)?.at(-1);
  const previousId = latest()?.id;
  const accepted = await submit('analyze_message', { text });
  if (accepted || (latest()?.id !== previousId && latest()?.text === text)) {
    messageInput.value = '';
    analyzeMessage.disabled = true;
  }
});
masterInput.addEventListener('input', () => { masterSend.disabled = busy || !masterInput.value.trim(); });
get('master-form').addEventListener('submit', async event => {
  event.preventDefault();
  const text = masterInput.value.trim();
  if (!text || busy) return;
  if (await submit('master_reply', { text })) {
    masterInput.value = '';
    masterSend.disabled = true;
  }
});
get('apply-estimate').addEventListener('click', () => {
  if (current?.estimateOffer) void submit('accept_estimate_change', { offerId: current.estimateOffer.id });
});
extra.addEventListener('click', () => submit('receipt'));
check.addEventListener('click', () => submit('check'));
reset.addEventListener('click', () => submit('reset'));

const params = new URLSearchParams(location.search);
const summary = params.get('view') === 'summary';
get(summary ? 'summary-link' : 'map-link').setAttribute('aria-current', 'page');
if (params.has('case')) {
  await loadScenario(params.get('case'));
  if (!current) {
    get('page-error').textContent = error.textContent;
    get('page-error').hidden = false;
  }
} else {
  try {
    const response = await fetch(summary ? '/api/summary' : '/api/order');
    if (!response.ok) throw new Error();
    const data = await response.json();
    get('demo-mode').textContent = data.paymentsEnabled ? 'Тестовый магазин ЮKassa' : 'Проверка переписки';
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
