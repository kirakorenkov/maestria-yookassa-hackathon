const get = id => document.getElementById(id);
const action = get('action');
const pay = get('pay');
const check = get('check');
const stage = get('stage');
const message = get('assistant-message');
const error = get('error');
let current;
let busy = false;

const amount = new Intl.NumberFormat('ru-RU', {
  style: 'currency', currency: 'RUB', maximumFractionDigits: 0,
});

function render(state) {
  current = state;
  const { order, confirmed, payment, uncertain, last } = state;
  const lines = [...order.chat];
  if (confirmed) {
    lines.push({ author: 'Клиент', time: '', text: 'Подтверждаю смету на ' + amount.format(order.estimate.total) + '. Ткань моя.' });
  }
  get('messages').replaceChildren(...lines.map((line, index) => {
    const item = document.createElement('li');
    const info = document.createElement('p');
    const author = document.createElement('strong');
    const time = document.createElement('span');
    const text = document.createElement('p');
    info.className = 'message-info';
    item.className = 'message' + (line.author === 'Клиент' ? ' client' : '');
    if (index === 3 && last && !confirmed) item.classList.add('attention');
    author.textContent = line.author;
    time.textContent = line.time;
    text.textContent = line.text;
    info.append(author, time);
    item.append(info, text);
    return item;
  }));
  get('estimate-base').textContent = amount.format(order.estimate.original);
  get('estimate-rush').textContent = amount.format(order.estimate.rush);
  get('estimate-fabric').textContent = order.estimate.fabric;
  get('estimate-total').textContent = amount.format(order.estimate.total);

  const paid = payment?.status === 'succeeded';
  const canceled = payment?.status === 'canceled';
  stage.textContent = paid ? 'Оплачено' : canceled ? 'Платёж отменён' :
    payment ? 'Ожидает оплаты' : uncertain ? 'Нужна сверка' :
    confirmed ? 'Смета подтверждена' : last ? 'Подтверждение сметы' : 'Согласование сметы';
  stage.dataset.state = paid ? 'paid' : last && !payment ? 'review' : '';
  message.textContent = paid ? 'ЮKassa подтвердила тестовую оплату на ' + amount.format(order.estimate.total) + '.' :
    canceled ? 'ЮKassa сообщила об отмене платежа.' :
    payment ? 'Ссылка готова. После оплаты проверьте статус здесь.' :
    last?.message ?? 'Помощник проверит, к какой смете относится ответ клиента.';

  action.hidden = Boolean(payment || uncertain);
  action.disabled = busy;
  action.textContent = busy ? 'Проверяем…' : confirmed ? 'Подготовить оплату' :
    last ? 'Подтвердить смету' : 'Проверить договорённость';
  pay.hidden = !payment || paid || canceled;
  if (payment) pay.href = payment.link;
  check.hidden = !payment || paid || canceled;
  check.disabled = busy;
  check.textContent = busy ? 'Проверяем…' : 'Проверить оплату';
  const call = get('mcp-call');
  call.hidden = !payment;
  call.textContent = payment ? 'MCP ЮKassa · ' + payment.call : '';
}

async function submit(intent) {
  if (busy) return;
  busy = true;
  error.hidden = true;
  render(current);
  try {
    const response = await fetch('/api/order', {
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

action.addEventListener('click', () => submit(current.last || current.confirmed ? 'confirm' : 'analyze'));
check.addEventListener('click', () => submit('check'));
try {
  const response = await fetch('/api/order');
  if (!response.ok) throw new Error();
  render(await response.json());
} catch {
  error.textContent = 'Не удалось открыть демо. Обновите страницу.';
  error.hidden = false;
}
