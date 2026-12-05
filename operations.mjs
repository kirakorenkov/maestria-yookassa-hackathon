import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

const emptyState = {
  approvedVersion: null, payment: null, paymentAttempt: null, uncertain: false,
  refund: null, refundAttempt: null, refundUncertain: false,
};

export class OperationConflictError extends Error {}

function clearedForNewEstimate(state) {
  return state.payment?.status === 'canceled' && !state.uncertain && !state.refund && !state.refundUncertain;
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
  `);
  const read = db.prepare('SELECT estimate_version, estimate_total, revision, state FROM order_operations WHERE order_id = ?');
  const insert = db.prepare(`INSERT INTO order_operations (order_id, estimate_version, estimate_total, revision, state)
    VALUES (?, ?, ?, 1, ?) ON CONFLICT (order_id) DO NOTHING`);
  const update = db.prepare(`UPDATE order_operations SET estimate_version = ?, estimate_total = ?,
    revision = revision + 1, state = ? WHERE order_id = ? AND revision = ?`);
  const revisions = new WeakMap();

  return {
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
      const result = revision ? update.run(estimate.version, estimate.total, state, id, revision) :
        insert.run(id, estimate.version, estimate.total, state);
      if (result.changes !== 1) throw new OperationConflictError('Платёжное состояние изменилось. Обновите карточку заказа.');
      revisions.set(session, revision + 1);
      if (session.operationConflict && clearedForNewEstimate(session)) applyState(session, emptyState);
    },

    close() { db.close(); },
  };
}
