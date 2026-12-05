const get = id => document.getElementById(id);
const manage = location.pathname === '/requests/manage';
const endpoint = '/api/requests' + (manage ? '/manage' : '');
const newRequest = get('new-request');
const feedback = get('request-feedback');
const list = get('request-list');
const currency = new Intl.NumberFormat('ru-RU', { style: 'currency', currency: 'RUB', maximumFractionDigits: 0 });
const date = new Intl.DateTimeFormat('ru-RU', { dateStyle: 'medium' });
const statuses = {
  submitted: 'Ждём смету от мастера', quoted: 'Смета готова', revision: 'Запрошен пересмотр', accepted: 'Смета подтверждена',
};
let configuration;
let requestId = crypto.randomUUID();

if (manage) {
  get('page-title').textContent = 'Заявки ателье';
  document.title = 'Заявки ателье — Maestria';
  document.querySelector('[aria-current]').removeAttribute('aria-current');
}

function say(message, error = false) {
  feedback.toggleAttribute('data-error', error);
  feedback.textContent = message;
}

async function api(data) {
  const response = await fetch(endpoint, data && {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(data),
  });
  const result = await response.json();
  if (!response.ok) throw new Error(result.error ?? 'Не удалось получить заявки.');
  return result;
}

function render(orders) {
  list.replaceChildren(...orders.map(order => {
    const card = get('request-template').content.cloneNode(true);
    const field = name => card.querySelector('[data-' + name + ']');
    const { id, version } = order;
    field('name').textContent = configuration.models[order.model].name;
    field('state').textContent = statuses[order.status];
    field('ref').textContent = '№ ' + id.slice(0, 8).toUpperCase() + ' · ' + date.format(new Date(order.createdAt));
    field('note').textContent = order.note;
    field('quote').hidden = !order.version;
    if (order.version) {
      field('total').textContent = 'Смета: ' + currency.format(order.total);
      field('quote-note').textContent = order.quoteNote;
    }
    const actions = field('actions');
    actions.hidden = manage || order.status !== 'quoted';
    for (const button of actions.querySelectorAll('button')) {
      button.addEventListener('click', () => send(button, { action: 'respond', id, version, status: button.value },
        button.value === 'accepted' ? 'Смета подтверждена.' : 'Запрос на пересмотр отправлен.'));
    }
    const form = field('quote-form');
    form.hidden = !manage || order.status === 'accepted';
    form.elements.total.value = order.total ?? '';
    form.elements.note.value = order.quoteNote ?? '';
    form.addEventListener('submit', event => {
      event.preventDefault();
      const data = new FormData(form);
      void send(form.querySelector('button'), { action: 'quote', id, total: Number(data.get('total')), note: data.get('note') }, 'Смета отправлена.');
    });
    return card;
  }));
}

async function send(button, data, message) {
  button.disabled = true;
  say('Сохраняем…');
  try {
    const result = await api(data);
    if (data.action === 'create') {
      newRequest.reset();
      requestId = crypto.randomUUID();
      newRequest.hidden = true;
    }
    render(result.orders);
    say(message);
  } catch (error) {
    say(error.message, true);
  } finally {
    button.disabled = false;
  }
}

newRequest.addEventListener('submit', event => {
  event.preventDefault();
  const data = new FormData(newRequest);
  void send(event.submitter, { action: 'create', model: data.get('model'), note: data.get('note'), requestId }, 'Заявка отправлена. Здесь появится смета.');
});

get('refresh-requests').addEventListener('click', async event => {
  const button = event.currentTarget;
  button.disabled = true;
  try {
    configuration = await api();
    render(configuration.orders);
    say('Список обновлён.');
  } catch (error) {
    say(error.message, true);
  } finally {
    button.disabled = false;
  }
});

try {
  configuration = await api();
  const { models, orders, accepting } = configuration;
  const model = new URLSearchParams(location.search).get('model');
  if (!manage && accepting && model && Object.hasOwn(models, model)) {
    const select = get('request-model');
    select.replaceChildren(...Object.entries(models).map(([key, item]) =>
      new Option(item.name + ' · от ' + currency.format(item.from), key)));
    select.value = model;
    newRequest.hidden = false;
  }
  render(orders);
  say(!accepting ? 'Ателье пока не принимает заявки.' : orders.length > 0 || !newRequest.hidden ? '' :
    manage ? 'Новые заявки появятся здесь.' : 'Выберите модель на витрине, чтобы оставить заявку.');
} catch (error) {
  say(error.message || 'Не удалось загрузить заявки. Попробуйте обновить страницу.', true);
}
