import test from 'node:test';
import assert from 'node:assert/strict';
import { scenarios } from './scenarios.mjs';
import { newSession } from './agent.mjs';
import { calculateEstimate } from './estimate-calculation.mjs';
import { validateEstimateOffer } from './estimates.mjs';
import { dialogueScenarios } from './estimate-scenarios.mjs';

for (const example of dialogueScenarios) test(example.name, async () => {
  const original = structuredClone(scenarios.find(order => order.key === (example.order ?? 'no-reply')));
  const s = newSession(original);
  s.chat = [...s.chat, ...example.lines.map(([author, text], i) => ({ author, text, id: original.chat.length + i + 1 }))];
  const extract = async () => structuredClone(example.model ?? { items: [], unpriced: [] });
  const draft = await calculateEstimate(s, extract);
  assert.equal(draft.total, example.total);
  assert.equal(s.order.estimate.total, original.estimate.total, 'Расчёт не применяет смету');
  if (example.labels) assert.deepEqual(draft.items.map(([label]) => label), example.labels);
  if (example.missing) assert.equal(draft.unpriced[0].name, example.missing);
  if (example.blocked) {
    assert.equal(draft.canApply, false);
    assert.ok(draft.issues.length);
    assert.throws(() => validateEstimateOffer(s, draft.id));
  } else if (draft.canApply) {
    const applied = newSession(validateEstimateOffer(s, draft.id));
    assert.equal(applied.order.estimate.version, original.estimate.version + 1);
    const again = await calculateEstimate(applied, extract);
    assert.equal(again.total, example.total, 'Повторный расчёт сохраняет применённый результат');
  }
});

test('пропуск неизвестного изделия моделью блокирует пустую смету после отмены', async () => {
  const order = scenarios.find(order => order.key === 'old-estimate');
  const s = newSession(order);
  s.chat = [...s.chat, { id: 4, author: 'Клиент', text: 'Отмените жакет. Добавьте тунику.' },
    { id: 5, author: 'Мастер', text: 'Туника будет стоить 12000' }, { id: 6, author: 'Клиент', text: 'Давайте' }];
  const draft = await calculateEstimate(s, async () => ({ items: [], unpriced: [] }));
  assert.equal(draft.canApply, false);
  assert.ok(draft.issues.length);
  assert.throws(() => validateEstimateOffer(s, draft.id), /распознать|определить/);
});

test('неизвестное изделие только в словах мастера не превращается в применяемый нулевой заказ', async () => {
  const order = scenarios.find(order => order.key === 'old-estimate');
  const s = newSession(order);
  s.chat = [...s.chat, { id: 4, author: 'Клиент', text: 'Уберите жакет' },
    { id: 5, author: 'Мастер', text: 'Фрак будет стоить 12000' }, { id: 6, author: 'Клиент', text: 'Давайте' }];
  const draft = await calculateEstimate(s, async () => ({ items: [], unpriced: [] }));
  assert.equal(draft.canApply, false);
  assert.ok(draft.issues.length);
});
