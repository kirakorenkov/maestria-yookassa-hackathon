import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { newSession, runAgent } from './agent.mjs';
import { scenarios } from './scenarios.mjs';
import { openOperationStore } from './operations.mjs';
import { calculateEstimate } from './estimate-calculation.mjs';
import { validateEstimateOffer } from './estimates.mjs';

test('переписка переживает перезапуск хранилища, изолирована по браузеру и не восстанавливает финансовое разрешение', async t => {
  const directory = mkdtempSync(join(tmpdir(), 'maestria-chat-'));
  t.after(() => rmSync(directory, { recursive: true }));
  const path = join(directory, 'store.sqlite');
  const base = scenarios.find(order => order.key === 'old-estimate');
  const before = newSession(base);
  before.chat = [...before.chat, { id: 4, author: 'Клиент', text: 'Уберите жакет' },
    { id: 5, author: 'Мастер', text: 'Джинсы будут стоить 44888' },
    { id: 6, author: 'Клиент', text: 'Дорого' }, { id: 7, author: 'Мастер', text: 'Хорошо давайте за 12000' },
    { id: 8, author: 'Клиент', text: 'Давайте' }];
  before.approvedVersion = 3;
  let store = openOperationStore(path);
  store.saveChat('browser-a', before);
  store.close();
  store = openOperationStore(path);
  try {
    const restored = newSession(base);
    store.restoreChat('browser-a', restored);
    assert.deepEqual(restored.chat, before.chat);
    assert.equal(restored.approvedVersion, null);
    assert.equal(restored.last.paymentApprovalBlocked, true);
    const draft = await calculateEstimate(restored, async () => ({ items: [], unpriced: [] }));
    assert.equal(draft.total, 12000);
    assert.equal(validateEstimateOffer(restored, draft.id).estimate.total, 12000);
    const other = newSession(base);
    store.restoreChat('browser-b', other);
    assert.equal(other.chat.length, base.chat.length);
    const revised = newSession({ ...base, estimate: { ...base.estimate, version: 4 } });
    store.restoreChat('browser-a', revised);
    assert.equal(revised.chat.length, base.chat.length);
  } finally { store.close(); }
});

test('пустой заказ нельзя отправить на оплату', async () => {
  const base = structuredClone(scenarios[0]);
  base.estimate.total = 0; base.estimate.items = [];
  const session = newSession(base);
  await assert.rejects(runAgent(session, { action: 'confirm', version: base.estimate.version },
    () => assert.fail('модель не вызывается'), () => assert.fail('MCP не вызывается')), /Пустой заказ/);
});
