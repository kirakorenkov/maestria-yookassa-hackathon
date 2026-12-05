const orderUrl = '/?case=atelier-order';
const orderApi = '/api/order' + new URL(orderUrl, location.origin).search;
const get = id => document.getElementById(id);

function setupCatalog() {
  const search = get('catalog-search');
  const categories = [...document.querySelectorAll('[data-category]')];
  let category = 'all';
  const update = () => {
    const query = search.value.trim().toLocaleLowerCase('ru-RU');
    const match = !query || ['анна ветрова', 'жакет', 'пальто', 'женские костюмы'].some(term => term.includes(query) || query.includes(term));
    const visible = category !== 'repair' && match;
    get('catalog-master').hidden = !visible;
    get('catalog-count').textContent = visible ? '1 мастер в демо' : '0 мастеров';
    get('catalog-empty').hidden = visible;
  };
  search.addEventListener('input', update);
  for (const button of categories) button.addEventListener('click', () => {
    category = button.dataset.category;
    for (const item of categories) item.setAttribute('aria-pressed', String(item === button));
    update();
  });
  update();
}

export function renderStorefront(view, orderState) {
  const selected = ['master', 'request'].includes(view) ? view : 'catalog';
  get(selected + '-view').hidden = false;
  document.title = ({ catalog: 'Мастера', master: 'Анна Ветрова', request: 'Заявка на пошив' })[selected] + ' — Maestria';
  if (selected === 'catalog') setupCatalog();
  const active = Boolean(orderState.journey || orderState.payment || orderState.uncertain);
  if (selected === 'master' && active) {
    get('request-link').href = orderUrl;
    get('request-link').textContent = 'Открыть заказ';
  }
  if (selected !== 'request') return;
  const form = get('request-form');
  form.hidden = active;
  get('request-existing').hidden = !active;
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const button = get('request-submit');
    const error = get('request-error');
    error.hidden = true;
    button.disabled = true;
    button.textContent = 'Отправляем…';
    try {
      const response = await fetch(orderApi, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'start_order', description: get('request-description').value }),
      });
      const result = await response.json();
      if (!response.ok && !result.journey && !result.payment) throw new Error(result.error);
      location.assign(orderUrl);
    } catch (problem) {
      error.textContent = problem.message || 'Не удалось отправить заявку. Попробуйте ещё раз.';
      error.hidden = false;
      button.disabled = false;
      button.textContent = 'Отправить заявку';
    }
  });
}
