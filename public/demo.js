import { amount, renderMap, renderSummary } from './workspace.js';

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
const messageForm = get('message-form');
const messageInput = get('client-message');
const analyzeMessage = get('analyze-message');
let current;
let busy = false;
let paymentCapabilities;
let capabilitiesLoading = false;
let capabilitiesError = false;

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

function renderMessages(order, last, confirmed, paid, refundOffer) {
  const lines = [...order.chat];
  if (confirmed) {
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
    if (line.id && line.id === (refundOffer?.evidenceId ?? last?.evidenceId)) {
      item.classList.add('evidence');
      const marker = document.createElement('span');
      marker.className = 'evidence-label';
      marker.textContent = 'Реплика для проверки';
      info.append(marker);
    }
    author.textContent = line.author;
    time.textContent = line.time;
    text.textContent = line.text;
    info.prepend(author, time);
    item.append(info, text);
    return item;
  }));
}

function renderJournal(events) {
  get('empty-log').hidden = events.length > 0;
  get('journal').replaceChildren(...events.map(event => {
    const row = document.createElement('li');
    const name = document.createElement('strong');
    const result = document.createElement('span');
    name.textContent = event.tool;
    const label = event.tool === 'get_receipts' && event.result === 'pending' ? 'Чек обрабатывается' :
      event.tool === 'Qwen' && event.result === 'refund_review' ? 'Возврат не предложен' : results[event.result] ?? event.result;
    result.textContent = label + ' · ' +
      (event.ms / 1000).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' с';
    row.append(name, result);
    return row;
  }));
}

function render(state) {
  current = state;
  const { order, confirmed, payment, uncertain, last, receipt, journal, canRestart, paymentsEnabled,
    draft, refundOffer, refund, refundUncertain, canCheckPayment, canCheckRefund, operationConflict, operationEstimate } = state;
  const paid = payment?.status === 'succeeded';
  get('demo-mode').textContent = paymentsEnabled ? 'Тестовый магазин ЮKassa' : 'Проверка переписки';
  renderCapabilities(paymentsEnabled);
  for (const button of get('scenario-picker').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.scenario === order.key));
    button.disabled = busy;
  }
  renderMessages(order, last, confirmed, paid, refundOffer);
  renderJournal(journal);
  get('order-id').textContent = 'Заказ ' + order.id;
  get('order-title').textContent = order.title;
  get('estimate-version').textContent = 'Версия ' + order.estimate.version;
  get('estimate-total').textContent = amount.format(order.estimate.total);
  get('estimate').replaceChildren(...order.estimate.items.map(([label, value]) => {
    const row = document.createElement('div');
    const term = document.createElement('dt');
    const description = document.createElement('dd');
    term.textContent = label;
    description.textContent = typeof value === 'number' ? amount.format(value) : value;
    row.append(term, description);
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

  stage.textContent = operationConflict || uncertain || refundUncertain ? 'Нужна сверка' :
    refundPaid ? 'Часть суммы возвращена' : refund?.status === 'pending' ? 'Возврат в обработке' :
    paid ? 'Оплачено' : canceled ? 'Платёж отменён' :
    awaiting ? 'Ожидает оплаты' : draftAvailable ? 'Ждём ответ клиента' :
    last ? 'Подтверждение сметы' : 'Согласование сметы';
  stage.dataset.state = needsReview ? 'review' : paid ? 'paid' : last && !awaiting ? 'review' : '';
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
    last?.message ?? 'Помощник проверит, к какой смете относится ответ клиента.';

  if (refundCase && !needsReview) {
    if (refundPaid) {
      message.textContent = 'ЮKassa подтвердила возврат ' + amount.format(refund.total) +
        '. После возврата за заказ оплачено ' + amount.format(order.estimate.total - refund.total) + '.';
    } else if (refund?.status === 'pending') {
      message.textContent = 'ЮKassa обрабатывает тестовый возврат на ' + amount.format(refund.total) + '.';
    } else if (refundOffer) {
      message.textContent = 'Клиент отказался от срочности и сохранил заказ. Доплата по смете — ' +
        amount.format(refundOffer.total) + '.';
      if (paymentCapabilities?.createRefund) message.textContent += ' Для возврата подтвердите предложение.';
    } else if (last?.reason === 'refund_review') {
      message.textContent = last.message;
    }
  }
  if (refund?.status === 'canceled') message.textContent += ' ЮKassa сообщила об отмене возврата.';
  if (last && !paymentsEnabled) {
    message.textContent += ' Для тестовой оплаты запустите демо с токеном ЮKassa.';
  }

  get('draft').hidden = !draft;
  get('draft').textContent = draft ? 'Черновик для мастера: ' + draft : '';

  let actionName = last || confirmed ? 'confirm' : 'analyze';
  let actionLabel = last || confirmed ? 'Подтвердить смету' : 'Проверить договорённость';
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
  action.textContent = busy ? 'Проверяем…' : actionLabel;
  extra.hidden = !refundCase || !receiptAction || refundUncertain || !canRunAction('receipt');
  extra.disabled = busy;
  extra.textContent = 'Проверить тестовый чек';
  pay.hidden = !canPay;
  if (canPay) pay.href = payment.link;
  check.hidden = (!awaiting && !reconcilePayment) || !canRunAction('check');
  check.disabled = busy;
  check.className = canPay ? 'secondary' : 'primary';
  check.textContent = busy ? 'Проверяем…' : 'Проверить оплату';
  reset.hidden = !journal.length || !canRestart;
  reset.disabled = busy;
  reset.textContent = payment || refund ? 'Сбросить разбор' : 'Начать заново';
  get('test-cards').hidden = !canPay;
  get('decline-card').hidden = order.key !== 'declined';
}

function apiPath(key) {
  return '/api/order' + (key ? '?case=' + encodeURIComponent(key) : '');
}

async function submit(intent, details = {}) {
  if (busy) return;
  busy = true;
  error.hidden = true;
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
    return false;
  } finally {
    busy = false;
    render(current);
  }
}

async function loadScenario(key) {
  if (busy || (key && key === current?.order.key)) return;
  busy = true;
  error.hidden = true;
  if (current) render(current);
  try {
    const response = await fetch(apiPath(key));
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!current) {
      get('scenario-picker').replaceChildren(...data.scenarios.map(scenario => {
        const button = document.createElement('button');
        button.type = 'button';
        button.dataset.scenario = scenario.key;
        button.textContent = scenario.label;
        button.addEventListener('click', () => loadScenario(scenario.key));
        return button;
      }));
    }
    current = data;
    messageInput.value = '';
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
    if (current) render(current);
  }
}

action.addEventListener('click', () => {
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
extra.addEventListener('click', () => submit('receipt'));
check.addEventListener('click', () => submit('check'));
reset.addEventListener('click', () => submit('reset'));

const params = new URLSearchParams(location.search);
if (params.has('case')) {
  await loadScenario(params.get('case'));
  if (!current) {
    get('page-error').textContent = error.textContent;
    get('page-error').hidden = false;
  }
} else {
  try {
    const summary = params.get('view') === 'summary';
    const response = await fetch(summary ? '/api/summary' : '/api/order');
    if (!response.ok) throw new Error();
    const data = await response.json();
    get('demo-mode').textContent = data.paymentsEnabled ? 'Тестовый магазин ЮKassa' : 'Проверка переписки';
    if (summary) renderSummary(data);
    else renderMap(data);
  } catch {
    get('page-error').textContent = 'Не удалось открыть демо. Обновите страницу.';
    get('page-error').hidden = false;
  }
}
