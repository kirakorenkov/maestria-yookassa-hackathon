import { amount, orderFacts, renderMap, renderPanelChoices, renderSummary } from './workspace.js';
import { renderStorefront } from './storefront.js';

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
const agentHistory = get('agent-history');
const chatError = get('chat-error');
const messageForm = get('message-form');
const messageInput = get('client-message');
const analyzeMessage = get('analyze-message');
const chatFeedback = get('chat-feedback');
const suggestConsent = get('suggest-consent');
const chatNext = get('chat-next');
const fileInput = get('attachment-file');
const fileLabel = get('attachment-name');
const fileError = get('attachment-error');
const removeFile = get('remove-attachment');
const fileTypes = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf'];
const attachmentKey = 'maestria-demo-attachments';
let attachments = {};
try { attachments = JSON.parse(sessionStorage.getItem(attachmentKey)) ?? {}; } catch { /* Хранилище может быть отключено. */ }
let selectedFile;
let current;
let busy = false;
let paymentCapabilities;
let capabilitiesLoading = false;
let capabilitiesError = false;

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)');
let exitMotion;

document.addEventListener('click', event => {
  const link = event.target.closest('a[href]');
  if (!link || link.target || link.hasAttribute('download') || reduceMotion.matches ||
      event.defaultPrevented || event.button || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey ||
      link.origin !== location.origin || link.pathname !== location.pathname || link.hash || link.href === location.href ||
      link.closest('dialog')) return;
  event.preventDefault();
  exitMotion?.cancel();
  exitMotion = get('content').animate([
    { opacity: 1, transform: 'none' },
    { opacity: .3, transform: 'translateY(-8px)' },
  ], { duration: 135, easing: 'ease-in', fill: 'forwards' });
  exitMotion.onfinish = () => location.assign(link.href);
});

window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  exitMotion?.cancel();
});

function openPanel(panel, focusInput = false, trigger) {
  if (panel.open) return;
  const origin = trigger && !reduceMotion.matches ? trigger.getBoundingClientRect() : null;
  panel.showModal();
  if (origin) {
    const box = panel.getBoundingClientRect();
    const x = Math.min(box.width - origin.width, Math.max(0, origin.left - box.left));
    const y = Math.min(box.height - origin.height, Math.max(0, origin.top - box.top));
    panel.animate([
      { clipPath: `inset(${y}px ${box.width - x - origin.width}px ${box.height - y - origin.height}px ${x}px round 999px)` },
      { clipPath: 'inset(0px round var(--drawer-corner))' },
    ], { duration: 360, easing: 'cubic-bezier(.16, 1, .3, 1)' });
  }
  if (panel !== chat || !current) return;
  const evidence = chatScroll.querySelector('.evidence');
  chatScroll.scrollTop = evidence ? chatScroll.scrollTop + evidence.getBoundingClientRect().top - chatScroll.getBoundingClientRect().top - 16 : chatScroll.scrollHeight;
  if (focusInput) messageInput.focus();
}

for (const trigger of document.querySelectorAll('[data-panel]')) {
  trigger.addEventListener('click', () => openPanel(get(trigger.dataset.panel), false, trigger));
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

function updateFile(file) {
  selectedFile = file;
  if (!file) fileInput.value = '';
  fileLabel.textContent = file?.name ?? 'Фото или PDF до 1 МБ';
  removeFile.hidden = !file;
}

function readAttachment(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.addEventListener('load', () => resolve({ name: file.name, type: file.type, url: reader.result }));
    reader.addEventListener('error', reject);
    reader.readAsDataURL(file);
  });
}

function attachmentLink({ name, type, url }, download = true) {
  if (!fileTypes.includes(type) || !url.startsWith('data:' + type + ';base64,') && url !== '/atelier-jacket.jpg') return '';
  const link = document.createElement('a');
  link.className = 'attachment';
  link.href = url;
  if (download) link.download = name;
  else {
    link.target = '_blank';
    link.rel = 'noopener';
  }
  if (type.startsWith('image/')) {
    const image = new Image();
    image.src = url;
    image.alt = '';
    link.append(image);
  }
  link.append(name);
  return link;
}

function saveAttachment(key, line, file) {
  attachments[key] ??= {};
  attachments[key][line.id] = { ...file, text: line.text };
  try { sessionStorage.setItem(attachmentKey, JSON.stringify(attachments)); }
  catch {
    fileError.textContent = 'Хранилище браузера заполнено. Файл виден до закрытия страницы.';
    fileError.hidden = false;
  }
}

function renderMode({ rehearsal, paymentsEnabled }) {
  const mode = get('run-mode');
  mode.hidden = !rehearsal;
  mode.textContent = 'Репетиция · Qwen работает с перепиской, ответы платёжного сервера имитируются.';
  get('demo-mode').textContent = rehearsal ? 'Репетиция' : paymentsEnabled ? 'Тестовый магазин ЮKassa' : 'Проверка переписки';
}

const modelNotes = {
  condition: 'Нашла согласие с условием. Посмотрите, что ещё нужно уточнить.',
  old_estimate: 'Нашла согласие на прежнюю сумму.',
  agreed: 'Нашла согласие на актуальную сумму.',
  missing_consent: 'Подтверждения цены в переписке пока нет.',
  refund_rush: 'Распознала просьбу вернуть доплату за срочность.',
  refund_review: 'Явной просьбы вернуть доплату пока нет.',
};

function renderEvidence(state, evidenceId) {
  const { order, payment, refundOffer, refund, journal, rehearsal, paymentsEnabled, last } = state;
  const lines = [...order.chat, ...(payment?.status === 'succeeded' ? order.afterPayment ?? [] : [])];
  const evidence = evidenceId && lines.find(line => line.id === evidenceId);
  const recent = evidence ?? lines.findLast(line => line.author === 'Клиент') ?? lines.at(-1);
  get('quote-label').textContent = !recent ? '' : evidence && journal.some(event => event.tool === 'Qwen' && event.evidenceId === evidenceId)
    ? 'Реплика, которую выделила Qwen' : recent.author + (recent.time ? ' · ' + recent.time : '');
  get('order-quote').textContent = recent?.text ?? '';
  const files = get('order-files');
  files.replaceChildren();
  if (order.key === 'old-estimate') files.append(attachmentLink({
    name: 'Фото жакета', type: 'image/jpeg', url: '/atelier-jacket.jpg',
  }, false));
  const file = attachments[order.key]?.[recent?.id];
  if (file && file.text === recent.text) files.append(attachmentLink(file));
  const analysis = journal.findLast(event => event.tool === 'Qwen');
  const provider = journal.findLast(event => event.tool !== 'Qwen');
  get('model-step').textContent = analysis ? modelNotes[analysis.result] : 'Прочитает переписку и найдёт согласие, условие или просьбу клиента.';
  get('order-step').textContent = state.journey?.step === 'accepted' ? 'Клиент принял актуальную версию сметы.' :
    state.journey?.step === 'declined' ? 'Клиент отклонил актуальную смету.' : refundOffer || refund ? 'Сумма возврата взята из строки «Срочность» оплаченной сметы.' :
    payment?.status === 'succeeded' ? 'Платёж привязан к этой версии сметы.' : last?.reason === 'agreed' ?
      'Подтверждена текущая смета на ' + amount.format(order.estimate.total) + '.' :
    last ? 'Для создания ссылки нужно согласие на ' + amount.format(order.estimate.total) + '.' : 'Сверит вывод с актуальной сметой.';
  get('provider-step').textContent = provider ? (rehearsal ? 'Имитация · ' : '') +
    (eventLabels[provider.tool] ?? provider.tool) + ' · ' + (results[provider.result] ?? provider.result) + '.' :
    !paymentsEnabled ? 'Тестовый магазин не подключён.' :
    payment || refund ? 'Статус восстановлен из журнала операций.' : 'Обращений к платёжному серверу пока не было.';
}

function renderMessages(order, { evidenceId, paid, stale }) {
  const scroll = chatScroll.scrollTop;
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
    const file = attachments[order.key]?.[line.id];
    if (file?.text === line.text) item.append(attachmentLink(file));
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

const journeyStages = {
  requested: {
    title: 'Заявка отправлена',
    message: 'В заказе сохранились ваше описание и фото жакета. Откройте ответ мастера со сметой.',
    next: 'view_offer', label: 'Открыть ответ мастера',
  },
  initial_offered: {
    title: 'Мастер предложил цену',
    message: 'Первая смета на пошив жакета. Подкладка пока не входит в стоимость.',
    next: 'accept_initial', label: 'Принять смету на 12 000 ₽',
  },
  initial_accepted: {
    title: 'Согласовано 12 000 ₽',
    message: 'Основная ткань у клиента. Если понадобится подкладка, мастер обновит смету.',
    next: 'update_estimate', label: 'Добавить подкладку',
  },
  revised: {
    title: 'Мастер изменил цену',
    message: 'Подкладка добавила 3 000 ₽. Клиенту нужно принять смету заново.',
    next: 'accept_estimate', label: 'Принять смету на 15 000 ₽',
  },
  accepted: {
    title: 'Согласовано 15 000 ₽',
    message: 'Клиент принял актуальную смету. Можно создать ссылку на оплату.',
    next: 'confirm', label: 'Создать ссылку на 15 000 ₽',
  },
  declined: {
    title: 'Клиент отклонил смету',
    message: 'Обсудите изменения в чате. Оплата ждёт согласованную смету.',
  },
};

function render(state) {
  current = state;
  const { order, confirmed, payment, uncertain, last, receipt, journal, canRestart, paymentsEnabled,
    draft, refundOffer, refund, refundUncertain, canCheckPayment, canCheckRefund, operationConflict, operationEstimate, rehearsal, journey } = state;
  const fullJourney = Boolean(order.fullJourney);
  const journeyStage = fullJourney && !payment && !uncertain && !operationConflict ? journeyStages[journey?.step] : null;
  const emptyJourney = fullJourney && !journey && !payment && !uncertain && !operationConflict;
  const initialOffer = ['requested', 'initial_offered', 'initial_accepted'].includes(journey?.step);
  const estimate = initialOffer ? order.initialEstimate : order.estimate;
  action.dataset.version = estimate.version;
  get('order-back').href = fullJourney ? '/?view=master' : '/?view=scenarios';
  get('order-back').textContent = fullJourney ? '← К профилю мастера' : '← К сценариям';
  scenarioPicker.closest('label').hidden = fullJourney;
  get('empty-order-link').hidden = !emptyJourney;
  get('request-record').hidden = !journey;
  get('request-record-text').textContent = journey?.description ?? '';
  get('order-evidence').hidden = fullJourney && (emptyJourney || initialOffer);
  get('review-chat').hidden = !fullJourney || journey?.step !== 'revised' || Boolean(payment) || uncertain;
  get('review-chat').disabled = busy;
  get('decline-estimate').hidden = get('review-chat').hidden;
  get('decline-estimate').disabled = busy;
  get('estimate-title').closest('section').hidden = emptyJourney || journey?.step === 'requested';
  const paid = payment?.status === 'succeeded';
  const { evidenceId, amounts } = orderFacts(state);
  const stale = amounts.length === 2;
  renderMode(state);
  renderEvidence(state, evidenceId);
  renderCapabilities(paymentsEnabled);
  scenarioPicker.value = order.key;
  scenarioPicker.disabled = busy;
  renderMessages(order, { evidenceId, paid, stale });
  renderJournal(journal, [...order.chat, ...(order.afterPayment ?? [])]);
  get('order-id').textContent = 'Заказ ' + order.id + (fullJourney ? ' · Анна Ветрова' : '');
  get('order-title').textContent = order.title;
  document.querySelectorAll('[data-order-context]').forEach(label => {
    label.textContent = order.title + ' (' + order.id + ')';
    label.hidden = false;
  });
  document.title = order.title + ' — Maestria';
  get('estimate-version').textContent = 'Версия ' + estimate.version;
  get('estimate-total').textContent = amount.format(estimate.total);
  get('estimate').replaceChildren(...estimate.items.map(([label, value]) => {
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
  get('attach').disabled = busy;
  removeFile.disabled = busy;
  analyzeMessage.disabled = busy || !messageInput.value.trim();
  analyzeMessage.textContent = busy ? 'Проверяем…' : 'Разобрать реплику';

  const total = amount.format(order.estimate.total);
  const nextStage = emptyJourney ? 'Заявка на пошив ещё не отправлена' : journeyStage ? journeyStage.title : operationConflict || uncertain || refundUncertain ? 'Нужна сверка' :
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
  if (journeyStage) message.textContent = journeyStage.message +
    (journeyStage.next === 'confirm' && !paymentsEnabled ? ' Тестовый магазин не подключён.' : '');
  if (emptyJourney) message.textContent = 'Откройте заявку и опишите, что хотите сшить.';
  if (rehearsal) message.textContent = message.textContent.replaceAll('ЮKassa', 'Имитация ЮKassa').replace('на странице Имитация ЮKassa', 'в окне репетиции');
  if (refund?.status === 'canceled') message.textContent += ' ЮKassa сообщила об отмене возврата.';
  if (!fullJourney && last && !paymentsEnabled && !stale) {
    message.textContent = [message.textContent, 'Тестовый магазин не подключён.'].filter(Boolean).join(' ');
  }
  message.hidden = !message.textContent || !error.hidden;

  get('draft').hidden = !draft;
  get('draft').textContent = draft ? 'Черновик для мастера: ' + draft : '';

  let actionName = last || confirmed ? 'confirm' : 'analyze';
  let actionLabel = last || confirmed ? 'Подтвердить смету' : 'Проверить переписку';
  if (last?.reason === 'agreed') actionLabel = 'Создать ссылку на ' + total;
  if (last?.paymentApprovalBlocked && !draftAvailable) {
    actionName = 'get_consent';
    actionLabel = 'Добавить согласие клиента';
  }
  if (draftAvailable) {
    actionName = draft ? 'get_consent' : 'draft';
    actionLabel = draft ? 'Добавить ответ клиента' : 'Подготовить напоминание';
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
  if (journeyStage || emptyJourney) {
    actionName = journeyStage?.next ?? '';
    actionLabel = journeyStage?.label ?? '';
  }
  const blocked = (operationConflict && actionCapabilities[actionName] && actionName !== 'check_refund') ||
    (!fullJourney && last?.paymentApprovalBlocked && ['confirm', 'retry'].includes(actionName));
  action.hidden = awaiting || uncertain || (refundUncertain && !reconcileRefund) || blocked || !actionName || !canRunAction(actionName);
  action.disabled = busy;
  action.dataset.action = actionName;
  action.dataset.busy = String(busy);
  action.textContent = busy ? 'Проверяем…' : actionLabel;
  extra.hidden = !refundCase || !receiptAction || refundUncertain || !canRunAction('receipt');
  extra.disabled = busy;
  extra.textContent = 'Проверить тестовый чек';
  pay.hidden = !canPay || rehearsal;
  if (!pay.hidden) pay.href = payment.link;
  else pay.removeAttribute('href');
  get('rehearsal-pay').hidden = !canPay || !rehearsal;
  get('rehearsal-pay').disabled = busy;
  check.hidden = (!awaiting && !reconcilePayment) || !canRunAction('check');
  check.disabled = busy;
  check.dataset.busy = String(busy && action.hidden);
  check.classList.toggle('secondary', canPay);
  check.classList.toggle('primary', !canPay);
  check.textContent = busy ? 'Проверяем…' : 'Проверить оплату';
  reset.hidden = fullJourney || !journal.length || !canRestart;
  reset.disabled = busy;
  reset.textContent = payment || refund ? 'Сбросить разбор' : 'Начать заново';
  get('test-cards').hidden = !canPay || rehearsal;
  get('decline-card').hidden = order.key !== 'declined';
  const chatReady = !paid && !payment && (fullJourney ? journey?.step === 'accepted' : last?.reason === 'agreed');
  const needsConsent = !paid && !payment && (fullJourney ? journey?.step === 'revised' : last?.paymentApprovalBlocked);
  chatFeedback.dataset.ready = String(chatReady);
  chatFeedback.textContent = chatReady ? 'Цена подтверждена. ' +
    (action.hidden ? 'Для создания ссылки нужен тестовый магазин.' : 'Можно создать ссылку на ' + total + '.') :
    needsConsent ? (fullJourney ? 'Вернитесь в заказ, чтобы принять или отклонить смету.' :
      'Напишите в чате «Подтверждаю смету на ' + total + '» после согласия клиента.') : '';
  chatFeedback.hidden = !chatFeedback.textContent || !chatError.hidden;
  suggestConsent.hidden = !needsConsent || fullJourney;
  suggestConsent.disabled = busy;
  chatNext.hidden = !chatReady || action.hidden;
  chatNext.disabled = busy;
  analyzeMessage.hidden = !chatNext.hidden && !messageInput.value.trim();
}

function apiPath(key) {
  return '/api/order' + (key ? '?case=' + encodeURIComponent(key) : '');
}

async function submit(intent, details = {}) {
  if (busy) return;
  busy = true;
  error.hidden = true;
  chatError.hidden = true;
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
    chatError.hidden = true;
    updateFile(null);
    fileError.hidden = true;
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
  void submit(action.dataset.action, { version: Number(action.dataset.version) });
});
get('review-chat').addEventListener('click', () => void submit('analyze'));
get('decline-estimate').addEventListener('click', () => {
  void submit('decline_estimate', { version: Number(action.dataset.version) });
});
scenarioPicker.addEventListener('change', () => void loadScenario(scenarioPicker.value));
get('confirm-refund').addEventListener('click', () => {
  refundDialog.close();
  void submit('confirm_refund', { confirmationId: refundDialog.dataset.confirmationId });
});
get('attach').addEventListener('click', () => fileInput.click());
removeFile.addEventListener('click', () => {
  updateFile(null);
  fileError.hidden = true;
});
fileInput.addEventListener('change', () => {
  const file = fileInput.files[0];
  if (!file) return;
  fileError.hidden = fileTypes.includes(file.type) && file.size > 0 && file.size <= 1024 * 1024;
  if (fileError.hidden) updateFile(file);
  else {
    updateFile(null);
    fileError.textContent = 'Выберите фото JPG, PNG, WebP или PDF до 1 МБ.';
  }
});
get('rehearsal-pay').addEventListener('click', () => {
  get('checkout-amount').textContent = 'Сумма заказа ' + amount.format(current.order.estimate.total);
  get('checkout-dialog').showModal();
});
for (const button of document.querySelectorAll('[data-checkout]')) {
  button.addEventListener('click', () => {
    get('checkout-dialog').close();
    void submit('simulate_checkout', { outcome: button.dataset.checkout });
  });
}
suggestConsent.addEventListener('click', () => {
  messageInput.value = 'Подтверждаю смету на ' + amount.format(current.order.estimate.total) + '.';
  analyzeMessage.disabled = false;
  messageInput.focus();
});
chatNext.addEventListener('click', () => {
  chat.close();
  action.focus();
});
messageInput.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) {
    event.preventDefault();
    if (!analyzeMessage.disabled) messageForm.requestSubmit();
  }
});
messageInput.addEventListener('input', () => {
  const hasText = Boolean(messageInput.value.trim());
  analyzeMessage.disabled = busy || !hasText;
  analyzeMessage.hidden = !chatNext.hidden && !hasText;
});
messageForm.addEventListener('submit', async event => {
  event.preventDefault();
  const text = messageInput.value.trim();
  if (!text || busy) return;
  const paid = current.payment?.status === 'succeeded';
  const latest = () => (paid ? current.order.afterPayment : current.order.chat)?.at(-1);
  const previousId = latest()?.id;
  const key = current.order.key;
  const file = selectedFile;
  const accepted = await submit('analyze_message', { text });
  const line = latest();
  if (accepted || (line?.id !== previousId && line?.text === text)) {
    if (file && line?.id !== previousId && line?.text === text) {
      try {
        saveAttachment(key, line, await readAttachment(file));
        if (current.order.key === key) render(current);
      } catch {
        fileError.textContent = 'Не удалось прочитать файл. Выберите его заново.';
        fileError.hidden = false;
      }
    }
    if (current.order.key !== key) return;
    messageInput.value = '';
    updateFile(null);
    chatScroll.scrollTop = chatScroll.scrollHeight;
    analyzeMessage.disabled = true;
    analyzeMessage.hidden = !chatNext.hidden;
  }
});
extra.addEventListener('click', () => submit('receipt'));
check.addEventListener('click', () => submit('check'));
reset.addEventListener('click', async () => {
  const key = current.order.key;
  if (await submit('reset')) {
    delete attachments[key];
    try { sessionStorage.setItem(attachmentKey, JSON.stringify(attachments)); } catch { /* Страница продолжит работать. */ }
    updateFile(null);
    render(current);
  }
});

const params = new URLSearchParams(location.search);
const view = params.get('view');
const summary = view === 'summary';
const map = view === 'scenarios';
const link = summary ? 'summary-link' : map || params.has('case') ? 'map-link' : 'catalog-link';
get(link).setAttribute('aria-current', 'page');
if (params.has('case')) {
  await loadScenario(params.get('case'));
  if (!current) {
    get('page-error').textContent = error.textContent;
    get('page-error').hidden = false;
  } else {
    chatScroll.hidden = false;
    agentHistory.hidden = false;
    get('order-tools').hidden = false;
    const panel = params.get('panel');
    if (panel === 'chat' || panel === 'agent') {
      get(`${panel}-button`).focus({ preventScroll: true });
      openPanel(get(`${panel}-panel`));
    }
  }
} else {
  try {
    const response = await fetch(summary ? '/api/summary' : map ? '/api/order' : apiPath('atelier-order'));
    if (!response.ok) throw new Error();
    const data = await response.json();
    renderMode(data);
    if (summary) {
      document.title = 'Сводка заказов — Maestria';
      renderSummary(data);
    }
    else if (map) {
      document.title = 'Карта сценариев — Maestria';
      renderMap(data);
      renderPanelChoices(data.scenarios);
      get('chat-picker').hidden = false;
      get('agent-picker').hidden = false;
    } else renderStorefront(view, data);
    get('order-tools').hidden = !(map || summary);
  } catch {
    get('page-error').textContent = 'Не удалось открыть демо. Обновите страницу.';
    get('page-error').hidden = false;
  }
}
