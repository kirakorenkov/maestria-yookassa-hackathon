import { randomUUID } from 'node:crypto';
import { closeSync, mkdirSync, openSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export const models = {
  blazer: { name: 'Шерстяной жакет', from: 12000 },
  skirt: { name: 'Юбка со складками', from: 8000 },
  dress: { name: 'Платье миди', from: 18000 },
};

export function openRequests(path) {
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  closeSync(openSync(path, 'a', 0o600));
  const db = new DatabaseSync(path);
  db.exec(`
    PRAGMA busy_timeout = 5000;
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS atelier_requests (
      id TEXT PRIMARY KEY, buyer TEXT NOT NULL, request_id TEXT NOT NULL,
      model TEXT NOT NULL, note TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'submitted',
      created_at TEXT NOT NULL, quote_total INTEGER, quote_note TEXT, version INTEGER NOT NULL DEFAULT 0,
      UNIQUE(buyer, request_id)
    ) STRICT;
  `);
  const columns = 'id, model, note, status, created_at AS createdAt, quote_total AS total, quote_note AS quoteNote, version';
  const insert = db.prepare(`INSERT INTO atelier_requests (id, buyer, request_id, model, note, created_at)
    VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(buyer, request_id) DO NOTHING`);
  const read = db.prepare(`SELECT ${columns} FROM atelier_requests WHERE buyer = ? AND request_id = ?`);
  const buyerList = db.prepare(`SELECT ${columns} FROM atelier_requests WHERE buyer = ? ORDER BY created_at DESC, id`);
  const list = db.prepare(`SELECT ${columns} FROM atelier_requests ORDER BY created_at DESC, id`);
  const quote = db.prepare(`UPDATE atelier_requests SET quote_total = ?, quote_note = ?, version = version + 1,
    status = 'quoted' WHERE id = ? AND status IN ('submitted', 'quoted', 'revision')`);
  const respond = db.prepare(`UPDATE atelier_requests SET status = ? WHERE buyer = ? AND id = ?
    AND version = ? AND status = 'quoted'`);

  return {
    create(buyer, { requestId, model, note }) {
      insert.run(randomUUID(), buyer, requestId, model, note, new Date().toISOString());
      return read.get(buyer, requestId);
    },
    list(buyer) { return buyer === undefined ? list.all() : buyerList.all(buyer); },
    quote(id, total, note) { return quote.run(total, note, id).changes === 1; },
    respond(buyer, id, version, status) { return respond.run(status, buyer, id, version).changes === 1; },
    close() { db.close(); },
  };
}
