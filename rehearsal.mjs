import { randomUUID } from 'node:crypto';

export function createRehearsalMcp() {
  const payments = new Map();
  const refunds = new Map();

  function requireRecord(records, id) {
    const record = records.get(id);
    if (!record) throw new Error('В этой репетиции операция не найдена.');
    return record;
  }

  return {
    capabilities: async () => ({ createPayment: true, readPayment: true, receipts: true, createRefund: true, readRefund: true }),
    settle(id, outcome) {
      const payment = requireRecord(payments, id);
      if (payment.status !== 'pending' || !['declined', 'paid'].includes(outcome)) {
        throw new Error('Репетиционный платёж уже обработан.');
      }
      if (outcome === 'paid') payment.status = 'succeeded';
    },
    async callTool(tool, args) {
      switch (tool) {
        case 'create_payment': {
          const id = randomUUID();
          const payment = { id, status: 'pending', amount: args.amount, confirmation_url: 'https://yookassa.ru/' };
          payments.set(id, payment);
          return { ...payment };
        }
        case 'get_payment':
          return { ...requireRecord(payments, args.id) };
        case 'get_receipts': {
          const payment = requireRecord(payments, args.payment_id);
          return { items: payment.status === 'succeeded' ? [{ type: 'payment', payment_id: payment.id, status: 'succeeded' }] : [] };
        }
        case 'get_refunds':
          return { items: [...refunds.values()].filter(refund => refund.payment_id === args.payment_id) };
        case 'create_refund': {
          const id = randomUUID();
          const refund = { id, payment_id: args.payment_id, amount: args.amount, status: 'pending' };
          refunds.set(id, refund);
          return { ...refund };
        }
        case 'get_refund': {
          const refund = requireRecord(refunds, args.id);
          refund.status = 'succeeded';
          return { ...refund };
        }
        default:
          throw new Error('Действие недоступно в режиме репетиции.');
      }
    },
  };
}
