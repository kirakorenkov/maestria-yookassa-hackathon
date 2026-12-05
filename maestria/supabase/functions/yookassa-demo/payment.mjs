export function providerPayment(result, total, expectedId) {
  const statuses = ['pending', 'succeeded', 'canceled', 'waiting_for_capture'];
  if (typeof result?.id !== 'string' || !result.id || (expectedId && expectedId !== result.id) ||
      result.test === false || !statuses.includes(result.status) ||
      result.amount?.currency !== 'RUB' || result.amount?.value !== total.toFixed(2)) {
    throw new Error('Ответ ЮKassa не совпал с тестовой сметой.');
  }
  const url = typeof result.confirmation_url === 'string' ? URL.parse(result.confirmation_url) : null;
  const link = result.status === 'pending' && url?.protocol === 'https:' &&
    !url.username && !url.password && !url.port && ['yookassa.ru', 'yoomoney.ru'].includes(url.hostname) ? url.href : null;
  return { status: result.status, link };
}

export async function runPayment(action, estimate, io) {
  const attempt = await io.find();
  if (attempt) {
    if (attempt.agreed_estimate_id !== estimate.id || !attempt.payment_id) return { status: 'review', link: null };
    return providerPayment(await io.get(attempt.payment_id), estimate.total, attempt.payment_id);
  }
  if (action !== 'create') return { status: 'ready', link: null };

  if (!await io.reserve(estimate.id)) return { status: 'review', link: null };
  // Пока ставили блокировку, мастер мог изменить смету.
  const latest = await io.currentEstimate();
  if (latest?.id !== estimate.id || latest.total !== estimate.total) return { status: 'review', link: null };

  const amount = { value: estimate.total.toFixed(2), currency: 'RUB' };
  const result = await io.create({
    amount,
    description: 'Maestria · тестовый заказ ' + estimate.number,
    receipt: {
      customer: { email: 'buyer@example.com' },
      internet: true,
      tax_system_code: 1,
      items: [{
        description: 'Индивидуальный пошив',
        amount,
        quantity: 1,
        vat_code: 1,
        measure: 'piece',
        payment_subject: 'service',
        payment_mode: 'full_payment',
      }],
    },
  });
  const payment = providerPayment(result, estimate.total);
  await io.remember(result.id);
  return payment;
}
