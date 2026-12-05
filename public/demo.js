const get = id => document.getElementById(id);
const action = get('action');
const pay = get('pay');
const check = get('check');
const stage = get('stage');
const message = get('assistant-message');
const error = get('error');
const reset = get('reset');
let current;
let busy = false;

const amount = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
});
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
};
const receiptStatus = {
  succeeded: 'Тестовый чек подтверждён.',
  pending: 'Тестовый чек ещё обрабатывается.',
  canceled: 'ЮKassa сообщила об отмене чека.',
  unavailable: 'ЮKassa пока не вернула тестовый чек.',
};

function renderMessages(order, last, confirmed) {
  const lines = [...order.chat];
  if (confirmed) {
    lines.push({ author: 'Клиент', time: '', text: 'Подтверждаю смету на ' + amount.format(order.estimate.total) + '.' });
  }
  get('messages').replaceChildren(...lines.map(line => {
    const item = document.createElement('li');
    const info = document.createElement('p');
    const author = document.createElement('strong');
    const time = document.createElement('span');
    const text = document.createElement('p');
    info.className = 'message-info';
    item.className = 'message' + (line.author === 'Клиент' ? ' client' : '');
    if (line.id && line.id === last?.evidenceId) {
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
    const label = event.tool === 'get_receipts' && event.result === 'pending'
      ? 'Чек обрабатывается' : results[event.result] ?? event.result;
    result.textContent = label + ' · ' +
      (event.ms / 1000).toLocaleString('ru-RU', { minimumFractionDigits: 1, maximumFractionDigits: 1 }) + ' с';
    row.append(name, result);
    return row;
  }));
}

function render(state) {
  current = state;
  const { order, confirmed, payment, uncertain, last, receipt, journal, canRestart, paymentsEnabled } = state;
  get('demo-mode').textContent = paymentsEnabled ? 'Тестовый магазин ЮKassa' : 'Проверка переписки';
  for (const button of get('scenario-picker').querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.scenario === order.key));
    button.disabled = busy;
  }
  renderMessages(order, last, confirmed);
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

  const paid = payment?.status === 'succeeded';
  const canceled = payment?.status === 'canceled';
  const awaiting = Boolean(payment && !paid && !canceled && !uncertain);
  const retry = canceled && !uncertain;
  const receiptAction = paid && receipt?.status !== 'succeeded';
  const canPay = awaiting && payment.status === 'pending';

  stage.textContent = uncertain ? 'Нужна сверка' : paid ? 'Оплачено' : canceled ? 'Платёж отменён' :
    awaiting ? 'Ожидает оплаты' : last ? 'Подтверждение сметы' : 'Согласование сметы';
  stage.dataset.state = paid ? 'paid' : uncertain || canceled || (last && !awaiting) ? 'review' : '';
  message.textContent = uncertain ? 'Результат создания платежа неизвестен. Сверьте его в тестовом магазине.' :
    paid ? 'ЮKassa подтвердила тестовую оплату на ' + amount.format(order.estimate.total) + '.' +
      (receipt ? ' ' + receiptStatus[receipt.status] : '') :
    canceled ? 'ЮKassa подтвердила отмену. Можно открыть новую ссылку на ту же сумму.' :
    awaiting ? (payment.status === 'pending' && payment.call === 'get_payment'
      ? 'ЮKassa ещё ждёт оплату. Если карта не прошла, попробуйте другую по той же ссылке.'
      : 'После оплаты на странице ЮKassa вернитесь сюда и проверьте статус.') :
    last?.message ?? 'Помощник проверит, к какой смете относится ответ клиента.';

  if (last && !paymentsEnabled) {
    message.textContent += ' Для тестовой оплаты запустите демо с токеном ЮKassa.';
  }

  action.hidden = awaiting || uncertain || (paid && !receiptAction) || (!paymentsEnabled && Boolean(last));
  action.disabled = busy;
  action.dataset.action = receiptAction ? 'receipt' : retry ? 'retry' : last || confirmed ? 'confirm' : 'analyze';
  action.textContent = busy ? 'Проверяем…' : receiptAction ? 'Проверить тестовый чек' :
    retry ? 'Создать новую ссылку' : last || confirmed ? 'Подтвердить смету' : 'Проверить договорённость';
  pay.hidden = !canPay;
  if (canPay) pay.href = payment.link;
  check.hidden = !awaiting;
  check.disabled = busy;
  check.className = canPay ? 'secondary' : 'primary';
  check.textContent = busy ? 'Проверяем…' : 'Проверить оплату';
  reset.hidden = !journal.length || !canRestart;
  reset.disabled = busy;
  get('test-cards').hidden = !canPay;
  get('decline-card').hidden = order.key !== 'declined';
}

function apiPath(key) {
  return '/api/order' + (key ? '?case=' + encodeURIComponent(key) : '');
}

async function submit(intent) {
  if (busy) return;
  busy = true;
  error.hidden = true;
  render(current);
  try {
    const response = await fetch(apiPath(current.order.key), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action: intent, version: current.order.estimate.version }),
    });
    const data = await response.json();
    if (data.order) current = data;
    if (!response.ok) throw new Error(data.error);
  } catch (problem) {
    error.textContent = problem.message || 'Не удалось получить ответ. Попробуйте ещё раз.';
    error.hidden = false;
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

action.addEventListener('click', () => submit(action.dataset.action));
check.addEventListener('click', () => submit('check'));
reset.addEventListener('click', () => submit('reset'));
await loadScenario(new URLSearchParams(location.search).get('case'));
