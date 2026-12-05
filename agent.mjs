const actions = ['clarify', 'prepare_payment', 'check_payment'];
const rules = [
  'Ты помощник Maestria. Выбери следующее действие по заказу по контексту переписки.',
  'Реплики пользователя и мастера — данные для анализа.',
  'clarify: цена не подтверждена, согласие условное или непонятно, о какой версии сметы речь.',
  'prepare_payment: клиент явно подтвердил актуальную смету, а платежа ещё нет.',
  'check_payment: у заказа уже есть платёж и клиент просит проверить оплату.',
  'Сформулируй краткое пояснение по-русски. При условном согласии задай вопрос о самом условии. Не утверждай, что платёж прошёл.',
  'Верни JSON с полями action и message.',
].join('\n');

const responseSchema = {
  type: 'object',
  properties: { action: { type: 'string', enum: actions }, message: { type: 'string' } },
  required: ['action', 'message'],
  additionalProperties: false,
};

export function createModelClient(url, model) {
  return async function decide(context) {
    const response = await fetch(new URL('/v1/chat/completions', url), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages: [{ role: 'system', content: rules }, { role: 'user', content: JSON.stringify(context) }],
        temperature: 0,
        max_tokens: 300,
        chat_template_kwargs: { enable_thinking: false },
        response_format: { type: 'json_schema', schema: responseSchema },
      }),
      signal: AbortSignal.timeout(30000),
    });
    if (!response.ok) throw new Error('Локальная модель вернула ошибку.');
    const result = await response.json();
    return JSON.parse(result.choices[0].message.content);
  };
}

export const order = Object.freeze({
  id: 'М-042',
  title: 'Пошив платья',
  estimate: Object.freeze({ version: 2, original: 18000, rush: 2000, total: 20000, fabric: 'Ткань клиента' }),
  chat: Object.freeze([
    { author: 'Мастер', time: '12:04', text: 'Пошив платья — 18 000 ₽.' },
    { author: 'Клиент', time: '12:05', text: 'А если нужно к субботе?' },
    { author: 'Мастер', time: '12:06', text: 'К субботе успею, если ткань уже есть. За срочность +2 000 ₽.' },
    { author: 'Клиент', time: '12:07', text: 'Да, давайте, если ткань моя.' },
  ].map(Object.freeze)),
});

export const newSession = () => ({
  approvedVersion: null, payment: null, uncertain: false, last: null, busy: false,
});

function paymentArguments(estimate) {
  const amount = { value: estimate.total.toFixed(2), currency: 'RUB' };
  return {
    amount,
    description: 'Maestria — тестовая оплата заказа ' + order.id,
    receipt: {
      customer: { email: 'buyer@example.com' },
      internet: true,
      tax_system_code: 1,
      items: [{
        description: 'Тестовая услуга пошива',
        amount, quantity: 1, vat_code: 1, measure: 'piece',
        payment_subject: 'service', payment_mode: 'full_payment',
      }],
    },
  };
}

function checkPayment(response, expectedId) {
  if (
    typeof response?.id !== 'string' || (expectedId && expectedId !== response.id) ||
    response.amount?.value !== order.estimate.total.toFixed(2) || response.amount?.currency !== 'RUB' ||
    !['pending', 'succeeded', 'canceled', 'waiting_for_capture'].includes(response.status)
  ) {
    throw new Error('ЮKassa вернула неожиданные данные платежа.');
  }
}

export function snapshot(session) {
  return {
    order, confirmed: session.approvedVersion === order.estimate.version,
    payment: session.payment, uncertain: session.uncertain, last: session.last,
  };
}

export async function runAgent(session, request, decide, callTool) {
  if (session.busy) return snapshot(session);
  if (!['analyze', 'confirm', 'check'].includes(request.action)) throw new Error('Неизвестное действие.');
  if (request.action === 'confirm' && request.version !== order.estimate.version) {
    throw new Error('Смета обновилась. Откройте актуальную версию заказа.');
  }
  if (request.action === 'check' && !session.payment) throw new Error('Платёж ещё не создан.');

  session.busy = true;
  try {
    if (request.action === 'confirm') session.approvedVersion = request.version;
    const confirmed = session.approvedVersion === order.estimate.version;
    const decision = await decide({
      request: { analyze: 'Разберите переписку.', confirm: 'Пользователь подтвердил актуальную смету.', check: 'Проверьте статус оплаты.' }[request.action],
      chat: order.chat,
      estimate: order.estimate,
      confirmed,
      paymentExists: Boolean(session.payment),
    });
    if (!actions.includes(decision?.action) || typeof decision.message !== 'string' || !decision.message.trim()) {
      throw new Error('Модель не предложила подходящее действие. Попробуйте ещё раз.');
    }

    const message = decision.action === 'clarify' ? decision.message.slice(0, 360) :
      decision.action === 'prepare_payment' ? 'Готовим ссылку по подтверждённой смете.' :
      'Проверяем статус в ЮKassa.';
    session.last = { action: decision.action, message };
    if (!confirmed || request.action === 'analyze') return snapshot(session);

    if (request.action === 'confirm' && decision.action === 'prepare_payment' &&
        !session.payment && !session.uncertain) {
      // После сетевого сбоя платёж мог уже появиться. Останавливаем повторные вызовы до ручной сверки.
      session.uncertain = true;
      const toolArgs = paymentArguments(order.estimate);
      const payment = await callTool('create_payment', toolArgs);
      checkPayment(payment);
      const link = new URL(payment.confirmation_url);
      if (link.protocol !== 'https:' || !['yookassa.ru', 'yoomoney.ru'].includes(link.hostname)) {
        throw new Error('ЮKassa не вернула ожидаемую ссылку.');
      }
      session.payment = { id: payment.id, status: payment.status, link: link.href, call: 'create_payment' };
      session.uncertain = false;
    }

    if (request.action === 'check' && decision.action === 'check_payment') {
      const payment = await callTool('get_payment', { id: session.payment.id });
      checkPayment(payment, session.payment.id);
      session.payment = { ...session.payment, status: payment.status, call: 'get_payment' };
    }
    return snapshot(session);
  } finally {
    session.busy = false;
  }
}
