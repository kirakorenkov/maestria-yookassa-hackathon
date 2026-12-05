import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openRequests } from './atelier-requests.mjs';

test('заявки переживают перезапуск, закрыты для других клиентов и принимают только актуальную смету', () => {
  const dir = mkdtempSync(join(tmpdir(), 'maestria-requests-'));
  const path = join(dir, 'requests.sqlite');
  let store = openRequests(path);
  try {
    const input = { model: 'blazer', note: 'Нужен жакет с подкладкой', requestId: '4eb8552d-c13e-49bf-b9a8-88e8bd0f25fb' };
    const request = store.create('buyer-a', input);
    assert.equal(request.status, 'submitted');
    assert.equal(store.create('buyer-a', input).id, request.id);
    assert.equal(store.list('buyer-b').length, 0);
    assert.equal(store.respond('buyer-b', request.id, 1, 'accepted'), false);
    store.close();
    store = openRequests(path);
    assert.equal(store.list('buyer-a')[0].id, request.id);
    assert.equal(store.quote(request.id, 15000, 'С подкладкой'), true);
    assert.equal(store.quote(request.id, 16000, 'Другая подкладка'), true);
    assert.equal(store.respond('buyer-a', request.id, 1, 'accepted'), false);
    assert.equal(store.respond('buyer-a', request.id, 2, 'revision'), true);
    assert.equal(store.quote(request.id, 15500, 'Подобрали ткань'), true);
    assert.equal(store.respond('buyer-a', request.id, 3, 'accepted'), true);
    assert.equal(store.quote(request.id, 17000, 'Другая ткань'), false);
    assert.equal(store.list()[0].status, 'accepted');
  } finally {
    store.close();
    rmSync(dir, {recursive:true,force:true});
  }
});
