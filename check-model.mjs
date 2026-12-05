import assert from 'node:assert/strict';
import { createModelClient, newSession, runAgent } from './agent.mjs';
import { scenarios } from './scenarios.mjs';

const decide = createModelClient(process.env.MODEL_URL ?? 'http://127.0.0.1:8087', process.env.MODEL_NAME ?? 'qwen3-4b');
const expected = new Map([
  ['condition', 'condition'], ['old-estimate', 'old_estimate'], ['no-reply', 'missing_consent'],
  ['paid-receipt', 'agreed'], ['declined', 'agreed'], ['partial-refund', 'agreed'],
]);
const noMcp = () => assert.fail('При разборе переписки платёжные операции недоступны');

for (const order of scenarios) {
  const state = await runAgent(newSession(order), { action: 'analyze' }, decide, noMcp);
  assert.equal(state.last.reason, expected.get(order.key), order.label);
  console.log(order.label + ' — ' + state.last.message);
}

const order = scenarios.find(item => item.key === 'partial-refund');
const decision = await decide(order.afterPayment, 'refund');
assert.equal(decision.kind, 'remove_rush', 'Отмена срочности');
assert.equal(decision.evidence, order.afterPayment[0].id);
console.log('Частичный возврат — модель нашла просьбу отменить срочность.');
