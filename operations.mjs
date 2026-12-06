import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { canChangeEstimate, isEstimateConsent, validateEstimateOffer } from './estimates.mjs';

const emptyState = {
  approvedVersion: null, payment: null, paymentAttempt: null, uncertain: false,
  refund: null, refundAttempt: null, refundUncertain: false,
};

export class OperationConflictError extends Error {}

function clearedForNewEstimate(state) {
  return (!state.payment || state.payment.status === 'canceled') && !state.uncertain && !state.refund && !state.refundUncertain;
}

function applyState(session, state, operationEstimate = null) {
  session.operationEstimate = operationEstimate;
  session.operationConflict = Boolean(operationEstimate);
  if (session.operationConflict || session.payment?.id !== state.payment?.id || state.refund || state.refundUncertain) {
    session.refundOffer = null;
  }
  for (const key of Object.keys(emptyState)) session[key] = state[key] ?? emptyState[key];
}

export function openOperationStore(path) {
  if (path !== ':memory:') {
    mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
    closeSync(openSync(path, 'a', 0o600));
  }
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = FULL;
    CREATE TABLE IF NOT EXISTS order_operations (
      order_id TEXT PRIMARY KEY,
      estimate_version INTEGER NOT NULL,
      estimate_total REAL NOT NULL,
      revision INTEGER NOT NULL,
      state TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS order_estimates (
      order_id TEXT PRIMARY KEY,
      payload TEXT NOT NULL
    ) STRICT;
    CREATE TABLE IF NOT EXISTS order_chats (
      session_id TEXT NOT NULL, order_id TEXT NOT NULL,
      estimate_version INTEGER NOT NULL, estimate_total REAL NOT NULL,
      payload TEXT NOT NULL, PRIMARY KEY (session_id, order_id)
    ) STRICT;
  `);
  const read = db.prepare('SELECT estimate_version, estimate_total, revision, state FROM order_operations WHERE order_id = ?');
  const insert = db.prepare(`INSERT INTO order_operations (order_id, estimate_version, estimate_total, revision, state)
    VALUES (?, ?, ?, 1, ?) ON CONFLICT (order_id) DO NOTHING`);
  const update = db.prepare(`UPDATE order_operations SET estimate_version = ?, estimate_total = ?,
    revision = revision + 1, state = ? WHERE order_id = ? AND revision = ?`);
  const revisions = new WeakMap();
  const allOperations = db.prepare('SELECT order_id, state FROM order_operations');
  const readEstimate = db.prepare('SELECT payload FROM order_estimates WHERE order_id = ?');
  const writeEstimate = db.prepare(`INSERT INTO order_estimates (order_id, payload) VALUES (?, ?)
    ON CONFLICT(order_id) DO UPDATE SET payload = excluded.payload`);
  const readChat = db.prepare('SELECT * FROM order_chats WHERE session_id = ? AND order_id = ?');
  const writeChat = db.prepare(`INSERT INTO order_chats VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(session_id, order_id) DO UPDATE SET estimate_version = excluded.estimate_version,
      estimate_total = excluded.estimate_total, payload = excluded.payload`);

  function currentOrder(scenario) {
    const row = readEstimate.get(scenario.id);
    if (!row) return scenario;
    const order = JSON.parse(row.payload);
    order.estimate.items = order.estimate.items.map(([label, value]) => [label.replace(/ · демо$/u, ''), value]);
    // Старые сохранённые сметы ещё не содержат связи строк исходного заказа.
    const labels = new Set(order.estimate.items.map(([label]) => label));
    order.estimate.itemDependencies = Object.fromEntries(Object.entries({
      ...scenario.estimate.itemDependencies, ...order.estimate.itemDependencies,
    }).filter(([child, parent]) => labels.has(child) && labels.has(parent)));
    return order;
  }

  return {
    currentOrder,
    saveChat(sessionId, session) {
      writeChat.run(sessionId, session.order.id, session.order.estimate.version, session.order.estimate.total,
        JSON.stringify({ chat: session.chat, afterPayment: session.afterPayment, masterChat: session.masterChat }));
    },
    restoreChat(sessionId, session) {
      const row = readChat.get(sessionId, session.order.id);
      if (!row || row.estimate_version !== session.order.estimate.version || row.estimate_total !== session.order.estimate.total) return;
      const saved = JSON.parse(row.payload);
      Object.assign(session, saved);
      if (session.chat.length > session.order.chat.length || session.afterPayment.length > (session.order.afterPayment?.length ?? 0)) {
        session.last = { reason: 'missing_consent', paymentApprovalBlocked: true, message: 'Переписка восстановлена. Проверьте актуальную смету.' };
      }
    },
    applyEstimate(session, offerId, consentText, masterReply) {
      const next = validateEstimateOffer(session, offerId);
      if (consentText !== undefined) {
        if (typeof consentText !== 'string' || !isEstimateConsent(consentText, session.estimateOffer)) throw new Error('Нужно согласие на предложенную стоимость.');
        const lines = session.chat;
        const id = Math.max(...lines.map(line => line.id ?? 0), 0) + 1;
        next.chat = [...lines, { id, author: 'Клиент', time: '', text: consentText,
          acceptedEstimateVersion: next.estimate.version, acceptedEstimateTotal: next.estimate.total },
          { id: id + 1, author: 'Мастер', time: '', text: masterReply ?? `Договорились! Добавил в заказ. Общая стоимость — ${new Intl.NumberFormat('ru-RU').format(next.estimate.total)} ₽.` }];
      }
      db.exec('BEGIN IMMEDIATE');
      try {
        const actual = currentOrder(session.order);
        if (actual.estimate.version !== session.order.estimate.version || actual.estimate.total !== session.order.estimate.total) {
          throw new OperationConflictError('Смета уже изменилась в другой вкладке. Обновите карточку.');
        }
        const row = read.get(session.order.id);
        if (row && !canChangeEstimate(JSON.parse(row.state))) {
          throw new OperationConflictError('По смете уже начата платёжная операция. Сначала сверьте её.');
        }
        writeEstimate.run(next.id, JSON.stringify(next));
        db.exec('COMMIT');
        return next;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    restore(session) {
      if (session.busy) return;
      const { id, estimate } = session.order;
      const row = read.get(id);
      revisions.set(session, row?.revision ?? 0);
      const state = row ? JSON.parse(row.state) : emptyState;
      if (row && (row.estimate_version !== estimate.version || row.estimate_total !== estimate.total)) {
        if (clearedForNewEstimate(state)) applyState(session, emptyState);
        else applyState(session, state, { version: row.estimate_version, total: row.estimate_total });
      } else {
        applyState(session, state);
      }
    },

    save(session, { reconciliation = false } = {}) {
      if (session.operationConflict && !reconciliation) throw new OperationConflictError('Сверьте операции по прежней смете.');
      const { id } = session.order;
      const estimate = session.operationEstimate ?? session.order.estimate;
      const revision = revisions.get(session) ?? 0;
      const state = JSON.stringify(Object.fromEntries(Object.keys(emptyState).map(key => [key, session[key]])));
      db.exec('BEGIN IMMEDIATE');
      try {
        if (session.refundUncertain && session.payment?.id) {
          for (const other of allOperations.all()) {
            if (other.order_id === id) continue;
            const saved = JSON.parse(other.state);
            if (saved.payment?.id === session.payment.id && (saved.refundUncertain || (saved.refund && saved.refund.status !== 'canceled'))) {
              throw new OperationConflictError('По этому платежу уже выполняется возврат. Сверьте историю покупок.');
            }
          }
        }
        const actual = currentOrder(session.order);
        if (!reconciliation && (actual.estimate.version !== estimate.version || actual.estimate.total !== estimate.total)) {
          throw new OperationConflictError('Смета изменилась. Обновите карточку перед платёжным действием.');
        }
        const result = revision ? update.run(estimate.version, estimate.total, state, id, revision) :
          insert.run(id, estimate.version, estimate.total, state);
        if (result.changes !== 1) throw new OperationConflictError('Платёжное состояние изменилось. Обновите карточку заказа.');
        db.exec('COMMIT');
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
      revisions.set(session, revision + 1);
      if (session.operationConflict && clearedForNewEstimate(session)) applyState(session, emptyState);
    },

    close() { db.close(); },
  };
}
