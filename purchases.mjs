// История магазина содержит только данные операций и позиций, без контактов клиента.
export async function readPages(call, name, args = {}, maxPages = 100) {
  const items = [], seen = new Set();
  let cursor;
  for (let page = 0; page < maxPages; page++) {
    const result = await call(name, { ...args, limit: 100, ...(cursor && { cursor }) });
    if (!Array.isArray(result?.items)) throw new Error('ЮKassa вернула неполную историю.');
    items.push(...result.items);
    if (!result.next_cursor) return items;
    if (typeof result.next_cursor !== 'string' || seen.has(result.next_cursor)) throw new Error('Не удалось получить всю историю ЮKassa.');
    cursor = result.next_cursor; seen.add(cursor);
  }
  throw new Error('История слишком большая. Уточните поиск в магазине.');
}
export function receiptReferences(text) {
  const matches = [...text.matchAll(/(?:чек(?:а|у|е|ом)?|receipt)\s*(?:№|номер|#|:)?\s*([\da-z][\da-z-]{2,80})(?![\da-z-])/giu)];
  const ids = [...text.matchAll(/(?<![\da-z-])ra-[\da-z-]{10,80}(?![\da-z-])/giu)].map(match => match[0]);
  return [...new Set([...matches.map(match => match[1]), ...ids])];
}
export function receiptReference(text) {
  const refs = receiptReferences(text);
  const numbers = refs.filter(ref => /^\d+$/u.test(ref));
  const ids = refs.filter(ref => !/^\d+$/u.test(ref));
  if (numbers.length > 1 || ids.length > 1) throw new Error('Укажите один чек для возврата.');
  return ids[0] ?? numbers[0] ?? null;
}
export function stripReceiptReferences(text) {
  let value = text;
  for (const ref of receiptReferences(text).sort((a, b) => b.length - a.length)) value = value.replaceAll(ref, '');
  return value.replace(/(?:по\s+|из\s+)?(?:чек(?:а|у|е|ом)?|receipt)\s*(?:№|номер|#|:)?/giu, '').trim();
}
export function validateReceiptReferences(receipt, text) {
  const allowed = [receipt.id, String(receipt.fiscal_document_number ?? receipt.number)];
  if (receiptReferences(text).some(ref => !allowed.includes(ref))) throw new Error('Номер и ID относятся к разным чекам. Укажите один исходный чек.');
}
export function receiptOrder(receipt, payment) {
  if (receipt.type !== 'payment' || receipt.status !== 'succeeded' || receipt.payment_id !== payment.id || payment.status !== 'succeeded' || payment.amount?.currency !== 'RUB') throw new Error('Для возврата нужен зарегистрированный чек успешной оплаты в рублях.');
  const raw = receipt.items;
  if (!Array.isArray(raw) || !raw.length) throw new Error('В чеке нет позиций для возврата.');
  const items = raw.map((row, i) => {
    const qty = Number(row.quantity), unit = Number(row.amount?.value), total = unit * qty;
    if (!row.description || row.amount?.currency !== 'RUB' || !Number.isInteger(qty) || qty < 1 || qty > 10 || !Number.isSafeInteger(total) || total <= 0) throw new Error('Нужна ручная сверка состава чека.');
    // Номер строки отличает две позиции с одинаковым названием.
    return { label: `${row.description} [позиция ${i + 1}]`, total, quantity: qty, receiptItem: row };
  });
  const total = items.reduce((sum, row) => sum + row.total, 0);
  if (total.toFixed(2) !== payment.amount.value) throw new Error('Состав чека не совпадает с суммой платежа. Нужна сверка.');
  return { key: `purchase:${receipt.id}`, id: `purchase:${payment.id}`, title: 'Покупка по чеку ' + (receipt.fiscal_document_number ?? receipt.id),
    purchaseReceipt: { id: receipt.id, number: receipt.fiscal_document_number ?? null, paymentId: payment.id, taxSystemCode: receipt.tax_system_code },
    chat: [], afterPayment: [], estimate: { version: 1, total, items: items.map(row => [row.label, row.total]), customItems: items } };
}
export async function findReceipt(call, reference) {
  const receipts = await readPages(call, 'get_receipts');
  const exact = receipts.filter(row => row.id === reference);
  const matches = exact.length ? exact : receipts.filter(row => String(row.fiscal_document_number) === reference);
  if (matches.length !== 1) throw new Error(matches.length ? 'Номер чека неоднозначен. Скопируйте полный ID чека из истории покупок.' : 'Чек не найден в этом магазине. Скопируйте номер или ID из истории покупок.');
  if (matches[0].type !== 'payment') throw new Error('Это чек возврата. Укажите исходный чек покупки.');
  return matches[0];
}
export async function purchaseHistory(call, cursor) {
  const page = await call('get_payments', { limit: 20, ...(cursor && { cursor }) });
  if (!Array.isArray(page?.items)) throw new Error('Не удалось прочитать покупки.');
  const [allReceipts, allRefunds] = await Promise.all([
    readPages(call, 'get_receipts'), readPages(call, 'get_refunds'),
  ]);
  const purchases = page.items.map(payment => {
    const receipts = allReceipts.filter(row => row.payment_id === payment.id);
    const refunds = allRefunds.filter(row => row.payment_id === payment.id);
    const returned = refunds.filter(row => row.status === 'succeeded').reduce((sum, row) => sum + Number(row.amount?.value ?? 0), 0);
    const net = Number(payment.amount?.value) - returned;
    if (!Number.isFinite(returned) || !Number.isFinite(net) || net < 0 || refunds.some(row => row.amount?.currency !== payment.amount?.currency)) {
      return { id: payment.id, status: payment.status, amount: payment.amount, error: 'Суммы возвратов требуют сверки.' };
    }
    return { id: payment.id, status: payment.status, createdAt: payment.created_at ?? null, amount: payment.amount,
      receipts: receipts.filter(row => row.type === 'payment').map(row => ({ id: row.id, number: row.fiscal_document_number ?? null, status: row.status,
        items: (row.items ?? []).map(item => ({ label: item.description, quantity: item.quantity, amount: item.amount })) })),
      refunds: refunds.map(row => ({ id: row.id, status: row.status, amount: row.amount,
        items: receipts.filter(receipt => receipt.type === 'refund' && receipt.refund_id === row.id).flatMap(receipt => (receipt.items ?? []).map(item => ({ label: item.description, quantity: item.quantity }))) })), returned, net };
  });
  return { purchases, nextCursor: page.next_cursor ?? null };
}
